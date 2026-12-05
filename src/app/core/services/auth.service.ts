import { Injectable, computed, effect, inject, signal, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, firstValueFrom, tap, catchError, of, throwError, share, finalize, map } from 'rxjs';
import { Perfil } from '../models';

const API_BASE = '/api';
const LS_TOKEN = 'mp_access_token';
const LS_USER = 'mp_user_cache';

/** TTL do cache de revalidação de sessão (evita /auth/me duplicado a cada navegação). */
const SESSION_REVALIDATE_TTL_MS = 15_000;

export interface AuthResponse {
  accessToken: string;
  /** Presente para clientes API; no browser o refresh vive no cookie httpOnly. */
  refreshToken: string;
  user: { id: number; nome: string; email: string; perfilId: Perfil };
}

export interface RefreshResponse {
  accessToken: string;
  refreshToken: string;
}

export interface UserProfile {
  id: number;
  nome: string;
  email: string;
  sexo: string;
  dtnasc: string;
  telefone: string;
  ende: string;
  cidade: string;
  estado: string;
  bairro: string;
  pais: string;
  cpf: string;
  perfilId: Perfil;
  emailVerificado?: number;
}

/**
 * AuthService — autenticação real via backend (bcrypt + JWT com rotação).
 *
 * v3.3 (auditoria):
 *  - REFRESH TOKEN: vive no cookie httpOnly+SameSite=Strict do servidor (não
 *    é mais persistido em sessionStorage — inacessível a XSS). Mantido em
 *    memória apenas como fallback de envio explícito.
 *  - HIDRATAÇÃO SSR: a sessão é restaurada em um MICROTASK (após o primeiro
 *    render do cliente). Restaurar de forma síncrona no constructor fazia o
 *    primeiro render divergir do HTML do servidor (navbar logado vs anônimo)
 *    → erro NG0500 de hidratação. Guards esperam `waitForRestore()`.
 *  - DEDUP DE /auth/me: `ensureSessionValid()` compartilha a promessa em voo
 *    e cacheia o resultado por 15s — múltiplos guards na mesma navegação
 *    disparam UMA única chamada HTTP (antes: uma por guard = chamadas
 *    duplicadas).
 *  - Rotação automática com mutex (`share()`): uma única renovação simultânea.
 *  - O servidor é a autoridade final — /auth/me revalida o perfil no backend.
 *  - Logout revoga o refresh no servidor (cookie httpOnly) e limpa o estado local.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  // Access token em signal — disponível sincronamente para o interceptor.
  private readonly _accessToken = signal<string | null>(null);
  readonly accessToken = this._accessToken.asReadonly();

  // Refresh token — APENAS em memória (o canônico é o cookie httpOnly).
  private _refreshToken: string | null = null;

  // Cache do perfil do usuário (otimização — não autoritativo).
  private readonly _user = signal<{ id: number; nome: string; email: string; perfilId: Perfil } | null>(null);
  readonly user = this._user.asReadonly();

  readonly isAuthenticated = computed(() => this._user() !== null);
  readonly isAdmin = computed(() => this._user()?.perfilId === Perfil.Administrador);
  readonly isCliente = computed(() => this._user()?.perfilId === Perfil.Usuario);

  /** Promise da restauração pós-render — guards aguardam nela (idempotente). */
  private readonly _restorePromise: Promise<void>;

  /** Promessa /auth/me em voo + timestamp da última validação (dedup). */
  private _revalidateInFlight: Promise<boolean> | null = null;
  private _lastValidatedAt = 0;

  /**
   * Mutex de refresh — compartilha UMA única execução HTTP entre todas as
   * requisições 401 concorrentes. O Observable HTTP do Angular é frio: sem
   * `share()`, cada inscrição dispararia uma requisição /refresh distinta
   * (race que pode rotacionar o token várias vezes e disparar detecção de
   * reuso). `finalize` limpa o estado ao concluir, permitindo renovação posterior.
   */
  private _refresh$: Observable<RefreshResponse> | null = null;

  constructor() {
    // Restauração em MICROTASK: roda APÓS o primeiro render/hidratação do
    // cliente (bootstrap síncrono termina antes das microtasks). O primeiro
    // render do cliente fica idêntico ao do servidor (usuário anônimo) —
    // sem erro NG0500. Guards usam waitForRestore() para não decidirem antes.
    this._restorePromise = this.isBrowser
      ? Promise.resolve().then(() => this.restoreSession())
      : Promise.resolve();

    // Persiste mudanças de access token em sessionStorage (curta duração — 15min;
    // dano limitado se roubado, e necessário para deep-links sem flash de login).
    effect(() => {
      if (!this.isBrowser) return;
      const token = this._accessToken();
      if (token) sessionStorage.setItem(LS_TOKEN, token);
      else sessionStorage.removeItem(LS_TOKEN);
    });
  }

  /** Aguarda a restauração da sessão (pós-hidratação) — usado pelos guards. */
  waitForRestore(): Promise<void> {
    return this._restorePromise;
  }

  /** Restaura sessão do sessionStorage — chamada em microtask (pós-render). */
  private restoreSession(): void {
    const token = sessionStorage.getItem(LS_TOKEN);
    const userRaw = sessionStorage.getItem(LS_USER);
    if (token && userRaw) {
      try {
        this._accessToken.set(token);
        this._user.set(JSON.parse(userRaw));
      } catch {
        sessionStorage.removeItem(LS_TOKEN);
        sessionStorage.removeItem(LS_USER);
      }
    }
    // Migração: remove o refresh token legado do sessionStorage (v3.2).
    // O refresh agora vive no cookie httpOnly — nunca em storage legível.
    sessionStorage.removeItem('mp_refresh_token');
  }

  /** Define a sessão após login/cadastro bem-sucedido. */
  private setSession(resp: AuthResponse): void {
    this._accessToken.set(resp.accessToken);
    // Mantido apenas em memória (fallback); o cookie httpOnly é o canônico.
    this._refreshToken = resp.refreshToken ?? null;
    this._user.set(resp.user);
    if (this.isBrowser) {
      sessionStorage.setItem(LS_USER, JSON.stringify(resp.user));
    }
  }

  /** Login via backend (bcrypt verify). */
  login(email: string, senha: string): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${API_BASE}/auth/login`, { email, senha }).pipe(
      tap((resp) => this.setSession(resp)),
    );
  }

  /** Cadastro via backend (bcrypt hash + e-mail/CPF único). */
  register(data: {
    nome: string; email: string; senha: string; sexo: string; dtnasc: string;
    telefone: string; ende: string; cidade: string; estado: string;
    bairro: string; pais: string; cpf: string;
  }): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${API_BASE}/auth/register`, data).pipe(
      tap((resp) => this.setSession(resp)),
    );
  }

  /**
   * Encerra a sessão no servidor (revoga refresh cookie) e limpa o estado local.
   * @param allDevices se true, revoga sessões em todos os dispositivos.
   *
   * CORREÇÃO (bug do login): só navega para /home quando NÃO já estiver em
   * uma rota de autenticação. Chamado a partir do /login (ou /cadastro),
   * um logout/navigation interceptava o fluxo — o 401 de credenciais
   * erradas ejetava o usuário para a home sem mensagem de erro.
   */
  logout(allDevices = false): void {
    // Avisa o backend para revogar a sessão (cookie httpOnly é enviado
    // automaticamente — server-side invalidation).
    const endpoint = allDevices ? '/auth/logout-all' : '/auth/logout';
    this.http.post(`${API_BASE}${endpoint}`, {}).subscribe({
      error: () => {}, // ignora erro de rede no logout (estado local é limpo de qualquer forma).
    });
    this.clearLocalSession();
    const url = this.router.url.split('?')[0];
    if (url !== '/login' && url !== '/cadastro') {
      void this.router.navigate(['/home']);
    }
  }

  /**
   * Expira a sessão LOCALMENTE (sem revogação no servidor, sem navegação).
   * Usado pelo errorInterceptor quando um 401 em API protegida indica que a
   * renovação falhou — o guard da rota redireciona para /login sozinho.
   */
  expirarSessaoLocal(): void {
    this.clearLocalSession();
  }

  private clearLocalSession(): void {
    this._accessToken.set(null);
    this._refreshToken = null;
    this._user.set(null);
    this._lastValidatedAt = 0;
    if (this.isBrowser) {
      sessionStorage.removeItem(LS_TOKEN);
      sessionStorage.removeItem(LS_USER);
    }
  }

  /** Carrega o perfil completo do backend (autoridade final). */
  loadProfile() {
    return this.http.get<UserProfile>(`${API_BASE}/auth/me`);
  }

  /**
   * Revalida a sessão com o servidor — usado pelos guards em deep-link/refresh.
   *
   * Dedup: (a) se uma validação já está em voo, TODOS os guards da mesma
   * navegação compartilham a MESMA promessa (uma única chamada /auth/me);
   * (b) resultado OK é cacheado por 15s — navegações subsequentes não
   * re-disparam HTTP (o access token vive 15min; revalidar a cada clique
   * era chamada duplicada).
   */
  async ensureSessionValid(): Promise<boolean> {
    await this.waitForRestore();
    if (!this._accessToken()) return false;

    const agora = Date.now();
    if (this._revalidateInFlight) return this._revalidateInFlight;
    if (agora - this._lastValidatedAt < SESSION_REVALIDATE_TTL_MS) return true;

    this._revalidateInFlight = (async () => {
      try {
        const profile = await firstValueFrom(this.http.get<UserProfile>(`${API_BASE}/auth/me`));
        if (!profile) return false;
        this._user.set({
          id: profile.id, nome: profile.nome, email: profile.email, perfilId: profile.perfilId,
        });
        if (this.isBrowser) {
          sessionStorage.setItem(LS_USER, JSON.stringify(this._user()));
        }
        this._lastValidatedAt = Date.now();
        return true;
      } catch {
        // Tenta renovar o token uma vez (cookie httpOnly).
        const refreshed = await this.tryRefresh();
        if (refreshed) {
          this._lastValidatedAt = 0;
          return this.ensureSessionValid();
        }
        this.clearLocalSession();
        return false;
      } finally {
        this._revalidateInFlight = null;
      }
    })();
    return this._revalidateInFlight;
  }

  /**
   * Tenta renovar o access token via refresh token, com UMA única execução
   * compartilhada (share). O refresh token canônico é o cookie httpOnly
   * (enviado automaticamente); o token em memória é incluído no corpo como
   * fallback (compatibilidade com clientes não-browser).
   * Retorna Observable<boolean> (true se renovado).
   */
  tryRefresh(): Observable<boolean> {
    if (!this._refreshToken && !this.isBrowser) {
      this.clearLocalSession();
      return of(false);
    }
    if (!this._refresh$) {
      this._refresh$ = this.buildRefresh$();
    }
    return this._refresh$.pipe(
      map(() => true),
      catchError(() => of(false)),
    );
  }

  private buildRefresh$() {
    const body = this._refreshToken ? { refreshToken: this._refreshToken } : {};
    return this.http.post<RefreshResponse>(`${API_BASE}/auth/refresh`, body).pipe(
      tap((resp) => {
        this._accessToken.set(resp.accessToken);
        this._refreshToken = resp.refreshToken ?? null;
      }),
      catchError((err) => {
        const code = err?.error?.codigo;
        if (code === 'reuse_detected' || err?.status === 401) {
          // Sessão comprometida ou refresh inválido — logout forçado.
          this.clearLocalSession();
        }
        return throwError(() => err);
      }),
      // finalize limpa o estado quando a execução compartilhada termina
      // (sucesso ou erro) — permite uma renovação posterior. Colocado antes
      // de share() para ser disparado pelo término do upstream.
      finalize(() => { this._refresh$ = null; }),
      // share() multicasta: UMA inscrição no HTTP, todos os subscribers
      // compartilham o mesmo resultado (renovação única).
      share(),
    );
  }

  /**
   * Garante que a sessão está carregada — usado pelos guards. Síncrono:
   * o token (se houver) já está disponível após waitForRestore().
   */
  ensureSessionLoaded(): void {
    // Restauração ocorre em microtask no constructor; guards chamam
    // waitForRestore()/ensureSessionValid() que a aguardam.
  }

  /** Atualiza o perfil em cache (após editar dados). */
  updateUserCache(partial: Partial<{ id: number; nome: string; email: string; perfilId: Perfil }>): void {
    const current = this._user();
    if (current) this._user.set({ ...current, ...partial });
  }
}


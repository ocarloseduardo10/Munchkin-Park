import { inject } from '@angular/core';
import { HttpInterceptorFn, HttpErrorResponse } from '@angular/common/http';
import { catchError, throwError } from 'rxjs';

import { ToastService } from '../services/toast.service';
import { AuthService } from '../services/auth.service';

/**
 * errorInterceptor — infra de HTTP: captura falhas de requisição, loga e
 * notifica o usuário via toast. Centraliza o tratamento de erros de API.
 *
 * CORREÇÃO (bug crítico do login): 401 vindo de endpoints de AUTENTICAÇÃO
 * (/auth/login, /auth/register, /auth/refresh) significa "credenciais
 * erradas / sessão recusada", e NÃO "sessão expirada". Antes, QUALQUER 401
 * disparava auth.logout() → router.navigate(['/home']), o que ejetava o
 * usuário da tela de login para a home sem mensagem — o login "não
 * funcionava". Agora:
 *
 *  - 401 em rota de auth: nada aqui (o componente exibe o erro do backend).
 *  - 401 em outra rota: o authInterceptor já tentou renovar e falhou;
 *    limpa a sessão local (sem navegação forçada — o guard redireciona
 *    sozinho para /login com returnUrl) e avisa UMA vez por sessão.
 */
const AUTH_ENDPOINTS = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout'];

let _avisadoSessaoExpirada = false;

export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const toast = inject(ToastService);
  const auth = inject(AuthService);

  // Header opt-out: chamadas de fundo (catálogo da home, etc.) que já tratam
  // erro silenciosamente no subscriber podem pedir para não exibir toast
  // (evita spam de "Não foi possível concluir..." na home quando o backend
  // está temporariamente indisponível). O erro ainda é propagado ao subscriber.
  const silencioso = req.headers.has('X-Skip-Error-Toast');

  return next(req).pipe(
    catchError((error: HttpErrorResponse) => {
      const status = error?.status;

      if (status === 401) {
        const ehRotaAuth = AUTH_ENDPOINTS.some((ep) => req.url.includes(ep));

        if (ehRotaAuth) {
          // Credenciais inválidas / refresh recusado — o componente dono da
          // requisição (login/cadastro) exibe a mensagem do backend.
          // NÃO faz logout nem navega: não há sessão para invalidar aqui.
          return throwError(() => error);
        }

        // 401 em API protegida: renovação falhou — sessão realmente expirada.
        if (!_avisadoSessaoExpirada && !silencioso) {
          _avisadoSessaoExpirada = true;
          toast.erro('Sessão expirada — faça login novamente.');
        }
        // Limpa a sessão SEM navegação: o guard da rota atual já redireciona
        // para /login com returnUrl; navegar aqui quebraria o fluxo em andamento.
        auth.expirarSessaoLocal();
        return throwError(() => error);
      }

      // Reseta o aviso após uma requisição bem-sucedida de login/refresh
      // (nova sessão estabelecida — pode avisar de novo na próxima expiração).
      if (req.url.includes('/auth/login') || req.url.includes('/auth/refresh')) {
        _avisadoSessaoExpirada = false;
      }

      // Chamadas de fundo silenciosas: propagam o erro ao subscriber (que já
      // trata) sem spam de toast na UI.
      if (silencioso) {
        return throwError(() => error);
      }

      // Detecta "resposta inválida": backend devolveu HTML (ex: dev server
      // do Angular servindo index.html para /api/* quando não há proxy/backend)
      // — o HttpClient falha ao parsear JSON. Mensagem clara ajuda o usuário
      // a diagnosticar ("backend/API não disponível") em vez do genérico.
      const erroCorpo = error?.error;
      const parseFalhou =
        (status === 200 || status === 0) &&
        erroCorpo instanceof SyntaxError;
      const naoJson =
        status >= 200 && status < 300 &&
        typeof erroCorpo === 'string' &&
        erroCorpo.length > 0 &&
        !erroCorpo.startsWith('{');

      const mensagem =
        status === 0
          ? 'Sem conexão com o servidor.'
          : parseFalhou || naoJson
            ? 'Backend não disponível — inicie o servidor da API (node dist/munchkin-park/server/server.mjs) ou configure o proxy de /api.'
            : status === 429
            ? (error?.error?.erro ?? 'Muitas tentativas. Aguarde alguns minutos.')
            : status === 403
            ? 'Você não tem permissão para esta ação.'
            : status >= 500
              ? 'Falha no servidor. Tente novamente em instantes.'
              : error?.error?.erro // mensagem do backend (em pt-BR)
                ? error.error.erro
                : 'Não foi possível concluir a requisição.';
      toast.erro(mensagem);
      return throwError(() => error);
    }),
  );
};

import { Injectable, signal, computed, effect, inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  Brinquedo,
  Camiseta,
  Ingresso,
} from '../models';

/* ============================ Sementes (seed) — apenas catálogo público ============================ */
// Usadas APENAS para renderização SSR/pré-render (determinística).
// Após a hidratação, o catálogo é carregado do backend.
// NENHUM usuário, senha ou dado pessoal aqui.

const BRINQUEDOS_SEED: Brinquedo[] = [
  {
    id: 1,
    nome: 'Montanha Russa',
    descricao: 'A estrela do parque. Emoção e velocidade em cada curva — o brinquedo mais procurado pelos adolescentes.',
    img: 'img/imagens/montanhaRussa.jpg',
    ultimaManutencao: '2024-05-14',
    status: 'operante',
    adrenalina: 3,
    tags: ['Adrenalina', 'Família'],
  },
  {
    id: 2,
    nome: 'Castelo Fantasma',
    descricao: 'Uma jornada assombrada pelos corredores do castelo. Suspense e diversão para toda a família.',
    img: 'img/imagens/CasteloFantasma.jpg',
    ultimaManutencao: '2024-05-14',
    status: 'operante',
    adrenalina: 2,
    tags: ['Suspense', 'Família'],
  },
  {
    id: 3,
    nome: 'Carrinho de Bate-bate',
    descricao: 'Diversão garantida entre batidas e risadas. O clássico que nunca sai de moda.',
    img: 'img/imagens/batebate.jpg',
    ultimaManutencao: '2024-05-17',
    status: 'operante',
    adrenalina: 1,
    tags: ['Infantil', 'Família'],
  },
];

const CAMISETAS_SEED: Camiseta[] = [
  {
    id: 1,
    nome: 'Camiseta Feminina',
    precoCentavos: 5000,
    img: 'img/imagens/camifemi.jpg',
    tamanhos: ['P', 'M', 'G', 'GG'],
    descricao: 'Algodão premium com modelagem feminina e estampa exclusiva do parque.',
    destaque: true,
  },
  {
    id: 2,
    nome: 'Camiseta Masculina',
    precoCentavos: 5000,
    img: 'img/imagens/camasc.jpg',
    tamanhos: ['P', 'M', 'G', 'GG'],
    descricao: 'Algodão premium com modelagem masculina e estampa exclusiva do parque.',
    destaque: true,
  },
];

const INGRESSOS_SEED: Ingresso[] = [
  {
    id: 1,
    tipo: 'dia_util',
    nome: 'Ingresso Dia de Semana',
    precoCentavos: 2495,
    validoDias: 'Válido Quarta, Quinta e Sexta',
    img: 'img/imagens/ingressos-semana.jpg',
    pagseguroItemCode: '315B462C39390F3334B4CFB3FDE48EDB',
    descricao: 'Aproveite o parque com menos filas durante a semana, pagando menos.',
  },
  {
    id: 2,
    tipo: 'fim_de_semana',
    nome: 'Ingresso Fim de Semana',
    precoCentavos: 4990,
    validoDias: 'Válido Sábado e Domingo',
    img: 'img/imagens/ingressos-finaldeseman.jpg',
    pagseguroItemCode: 'C9FE8E0CF4F4E49BB47E6FBAAD80E547',
    descricao: 'Curta a energia do fim de semana com toda a estrutura do parque.',
  },
];

const API_BASE = '/api';

/**
 * DataService — catálogo público (brinquedos, camisetas, ingressos).
 *
 * SSR-safe: inicializa com seed determinística (servidor e cliente
 * renderizam o mesmo HTML). Após a hidratação, carrega do backend.
 *
 * NÃO gerencia mais usuários ou senhas — toda a autenticação é via
 * AuthService (backend + JWT). Nenhum dado pessoal é armazenado
 * localmente.
 */
@Injectable({ providedIn: 'root' })
export class DataService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);
  private readonly http = inject(HttpClient);
  private readonly hydrated = signal(false);
  private readonly loaded = signal(false);

  private readonly _brinquedos = signal<Brinquedo[]>(structuredClone(BRINQUEDOS_SEED));
  readonly brinquedos = this._brinquedos.asReadonly();

  private readonly _camisetas = signal<Camiseta[]>(structuredClone(CAMISETAS_SEED));
  readonly camisetas = this._camisetas.asReadonly();

  private readonly _ingressos = signal<Ingresso[]>(structuredClone(INGRESSOS_SEED));
  readonly ingressos = this._ingressos.asReadonly();

  constructor() {
    if (this.isBrowser) {
      let sincronizado = false;
      effect(() => {
        if (sincronizado) return;
        sincronizado = true;
        this.loadFromApi();
      });
    }
  }

  /** Carrega catálogo do backend (apenas no browser, após hidratação). */
  private loadFromApi(): void {
    if (this.loaded()) return;
    this.loaded.set(true);
    this.fetchAll();
  }

  /** Recarrega catálogo do backend (público — usado após mutações admin). */
  reload(): void {
    this.fetchAll();
  }

  private fetchAll(): void {
    // Header X-Skip-Error-Toast: catálogo é carga de fundo — falhas (backend
    // indisponível, etc.) são tratadas silenciosamente pelo subscriber (mantém
    // os dados pré-renderizados/SSR), sem spam de toast na home.
    const silentHeaders = { 'X-Skip-Error-Toast': '1' };
    this.http.get<Brinquedo[]>(`${API_BASE}/brinquedos`, { headers: silentHeaders }).subscribe({
      next: (data) => { if (data && data.length) this._brinquedos.set(this.validateBrinquedos(data)); },
      error: () => {},
    });
    this.http.get<Camiseta[]>(`${API_BASE}/camisetas`, { headers: silentHeaders }).subscribe({
      next: (data) => { if (data && data.length) this._camisetas.set(this.validateCamisetas(data)); },
      error: () => {},
    });
    this.http.get<Ingresso[]>(`${API_BASE}/ingressos`, { headers: silentHeaders }).subscribe({
      next: (data) => { if (data && data.length) this._ingressos.set(this.validateIngressos(data)); },
      error: () => {},
    });
  }

  /* ---- Validação de integridade dos dados (não confia no backend cegamente) ---- */
  private validateBrinquedos(data: unknown[]): Brinquedo[] {
    return data.filter((d): d is Brinquedo => {
      const b = d as Brinquedo;
      return b && typeof b.id === 'number' && typeof b.nome === 'string';
    });
  }

  private validateCamisetas(data: unknown[]): Camiseta[] {
    return data.filter((d): d is Camiseta => {
      const c = d as Camiseta;
      return c && typeof c.id === 'number' && typeof c.nome === 'string' &&
        Number.isInteger(c.precoCentavos) && c.precoCentavos > 0;
    });
  }

  private validateIngressos(data: unknown[]): Ingresso[] {
    return data.filter((d): d is Ingresso => {
      const i = d as Ingresso;
      return i && typeof i.id === 'number' && typeof i.nome === 'string' &&
        Number.isInteger(i.precoCentavos) && i.precoCentavos > 0;
    });
  }

  /* ----------------------------- Brinquedos ----------------------------- */
  getBrinquedo(id: number): Brinquedo | undefined {
    return this._brinquedos().find((b) => b.id === id);
  }

  /* ------------------------------ Camisetas ------------------------------ */
  getCamiseta(id: number): Camiseta | undefined {
    return this._camisetas().find((c) => c.id === id);
  }

  /* ------------------------------ Ingressos ----------------------------- */
  getIngresso(id: number): Ingresso | undefined {
    return this._ingressos().find((i) => i.id === id);
  }
}

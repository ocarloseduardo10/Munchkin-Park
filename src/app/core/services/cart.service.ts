import { Injectable, computed, effect, signal, inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Camiseta, CarrinhoItem, Ingresso, criarItem, criarItemIngresso } from '../models';

const LS_CART = 'mp_carrinho';
const LS_CART_VERSION = 'mp_carrinho_v';
const CURRENT_VERSION = '4'; // versionamento dos dados locais (v4: centavos inteiros)

/**
 * CartService — carrinho de camisetas E ingressos (cliente-side).
 *
 * Persiste em localStorage com versionamento e validação de integridade
 * (v4: preços em centavos inteiros):
 * - Quantidades negativas ou zero são descartadas.
 * - Preços inválidos (não-inteiro, negativo, zero) são descartados (centavos).
 * - Se a versão mudar, o carrinho antigo é resetado.
 * - v3.7: itens têm `tipo` ('camiseta' | 'ingresso'); ingressos carregam
 *   `dataVisita` (data da visita ao parque), camisetas carregam `tamanho`.
 *
 * O checkout é validado no SERVIDOR: preços e estoque são re-verificados
 * no backend (ordersRouter.post('/')). Nunca se confia no preço do navegador.
 */
@Injectable({ providedIn: 'root' })
export class CartService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);
  private readonly hydrated = signal(false);

  private readonly _items = signal<CarrinhoItem[]>([]);

  readonly items = this._items.asReadonly();
  readonly quantidadeTotal = computed(() =>
    this._items().reduce((s, i) => s + i.quantidade, 0),
  );
  /** Subtotal em CENTAVOS inteiros (matemática inteira — sem float). */
  readonly subtotalCentavos = computed(() =>
    this._items().reduce((s, i) => s + i.precoCentavos * i.quantidade, 0),
  );
  readonly vazio = computed(() => this._items().length === 0);

  constructor() {
    effect(() => {
      if (this.isBrowser && this.hydrated()) this.persist(this._items());
    });

    if (this.isBrowser) {
      let sincronizado = false;
      effect(() => {
        if (sincronizado) return;
        sincronizado = true;
        const items = this.load();
        if (items.length) this._items.set(items);
        this.hydrated.set(true);
      });
    }
  }

  /** Carrega e VALIDA o carrinho do localStorage. */
  private load(): CarrinhoItem[] {
    if (typeof localStorage === 'undefined') return [];

    // Versionamento — se a versão mudou, descarta o carrinho antigo.
    const versao = localStorage.getItem(LS_CART_VERSION);
    if (versao !== CURRENT_VERSION) {
      localStorage.removeItem(LS_CART);
      localStorage.setItem(LS_CART_VERSION, CURRENT_VERSION);
      return [];
    }

    const raw = localStorage.getItem(LS_CART);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      // Validação de integridade — descarta itens corrompidos.
      return parsed.filter((i): i is CarrinhoItem => {
        if (!i ||
          typeof i.linhaId !== 'string' ||
          typeof i.produtoId !== 'number' ||
          typeof i.nome !== 'string' ||
          !Number.isInteger(i.precoCentavos) || i.precoCentavos <= 0 ||
          typeof i.quantidade !== 'number' || i.quantidade <= 0 || !isFinite(i.quantidade) ||
          typeof i.img !== 'string') {
          return false;
        }
        // v3.7: valida por tipo — camiseta exige tamanho; ingresso exige dataVisita.
        if (i.tipo === 'ingresso') {
          return typeof i.dataVisita === 'string' && i.dataVisita.length >= 10;
        }
        if (i.tipo === 'camiseta') {
          return typeof i.tamanho === 'string' && i.tamanho.length > 0;
        }
        return false; // tipo desconhecido — descarta
      });
    } catch {
      // JSON corrompido — descarta.
      localStorage.removeItem(LS_CART);
      return [];
    }
  }

  private persist(items: CarrinhoItem[]): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LS_CART, JSON.stringify(items));
    localStorage.setItem(LS_CART_VERSION, CURRENT_VERSION);
  }

  /** Adiciona uma camiseta+tamanho ao carrinho. */
  adicionar(camiseta: Camiseta, tamanho: string, quantidade = 1): void {
    this.adicionarItem(criarItem(camiseta, tamanho, quantidade));
  }

  /** Adiciona um ingresso+data de visita ao carrinho (v3.7). */
  adicionarIngresso(ingresso: Ingresso, dataVisita: string, quantidade = 1): void {
    this.adicionarItem(criarItemIngresso(ingresso, dataVisita, quantidade));
  }

  /** Núcleo comum de inserção — merge por linhaId. */
  private adicionarItem(novo: CarrinhoItem): void {
    // Validação — não aceita quantidade inválida.
    if (novo.quantidade < 1 || !isFinite(novo.quantidade)) return;
    this._items.update((lista) => {
      const existente = lista.find((i) => i.linhaId === novo.linhaId);
      if (existente) {
        return lista.map((i) =>
          i.linhaId === novo.linhaId ? { ...i, quantidade: Math.min(99, i.quantidade + novo.quantidade) } : i,
        );
      }
      return [...lista, novo];
    });
  }

  remover(linhaId: string): void {
    this._items.update((lista) => lista.filter((i) => i.linhaId !== linhaId));
  }

  atualizarQuantidade(linhaId: string, quantidade: number): void {
    // Validação — descarta valores inválidos.
    if (!isFinite(quantidade) || quantidade <= 0) {
      this.remover(linhaId);
      return;
    }
    // Limita a 99 por item (sanity check).
    const q = Math.min(Math.floor(quantidade), 99);
    this._items.update((lista) =>
      lista.map((i) => (i.linhaId === linhaId ? { ...i, quantidade: q } : i)),
    );
  }

  limpar(): void {
    this._items.set([]);
  }
}

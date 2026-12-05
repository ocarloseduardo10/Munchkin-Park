import { Camiseta } from './camiseta.model';
import { Ingresso } from './ingresso.model';

/**
 * Item do carrinho (linha) — v3.7: suporta CAMISETAS e INGRESSOS.
 * `tipo` distingue a linha; ingressos carregam `dataVisita`, camisetas `tamanho`.
 */
export type TipoItemCarrinho = 'camiseta' | 'ingresso';

export interface CarrinhoItem {
  /** id único da linha (`camiseta-{id}-{tamanho}` ou `ingresso-{id}-{data}`). */
  linhaId: string;
  tipo: TipoItemCarrinho;
  /** ID do produto (camiseta ou ingresso). */
  produtoId: number;
  nome: string;
  /** Preço unitário em CENTAVOS inteiros (v3.3 — server é a autoridade). */
  precoCentavos: number;
  img: string;
  /** Camisetas: tamanho escolhido. Ingressos: null. */
  tamanho: string | null;
  /** Ingressos: data de visita escolhida (ISO yyyy-mm-dd). Camisetas: null. */
  dataVisita: string | null;
  quantidade: number;
}

/** Converte um par camiseta+tamanho em item de carrinho. */
export function criarItem(camiseta: Camiseta, tamanho: string, quantidade = 1): CarrinhoItem {
  return {
    linhaId: `camiseta-${camiseta.id}-${tamanho}`,
    tipo: 'camiseta',
    produtoId: camiseta.id,
    nome: camiseta.nome,
    precoCentavos: camiseta.precoCentavos,
    img: camiseta.img,
    tamanho,
    dataVisita: null,
    quantidade,
  };
}

/** Converte ingresso+data de visita em item de carrinho. */
export function criarItemIngresso(ingresso: Ingresso, dataVisita: string, quantidade = 1): CarrinhoItem {
  return {
    linhaId: `ingresso-${ingresso.id}-${dataVisita}`,
    tipo: 'ingresso',
    produtoId: ingresso.id,
    nome: ingresso.nome,
    precoCentavos: ingresso.precoCentavos,
    img: ingresso.img,
    tamanho: null,
    dataVisita,
    quantidade,
  };
}

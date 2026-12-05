/** Camiseta / produto da loja (tabela `camisetas`).
 *  v3.3: preço em CENTAVOS inteiros (R$ 50,00 = 5000). */
export interface Camiseta {
  id: number;
  nome: string;
  precoCentavos: number;
  img: string;
  /** Tamanhos disponíveis. */
  tamanhos: string[];
  /** Descrição curta de marketing. */
  descricao?: string;
  /** Marca/destaque. */
  destaque?: boolean;
}

export type TamanhoCamiseta = 'P' | 'M' | 'G' | 'GG';

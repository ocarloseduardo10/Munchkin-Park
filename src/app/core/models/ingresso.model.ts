/**
 * Ingresso / tipo de bilhete.
 * No site original os preços eram definidos em `ingressos.php` conforme o dia
 * da semana e o checkout era feito via PagSeguro (códigos de item preservados).
 * v3.3: preço em CENTAVOS inteiros (R$ 24,95 = 2495).
 */
export interface Ingresso {
  id: number;
  tipo: 'dia_util' | 'fim_de_semana';
  nome: string;
  precoCentavos: number;
  validoDias: string;
  img: string;
  /** Código de item PagSeguro (checkout/v2/cart.html?action=add&itemCode=). */
  pagseguroItemCode: string;
  descricao?: string;
}

/** Código de checkout PagSeguro do carrinho (checkout/v2/payment.html?code=). */
export const PAGSEGURO_CHECKOUT_CODE = '9EEFC4D26B6B128DD4932FADB107B9B6';
export const PAGSEGURO_CHECKOUT_URL =
  'https://pagseguro.uol.com.br/checkout/v2/payment.html';
export const PAGSEGURO_CART_URL =
  'https://pagseguro.uol.com.br/checkout/v2/cart.html?action=add';

/**
 * Payments — máquina de estados de pedidos + validação financeira de webhooks.
 *
 * Princípios:
 *  - Um pedido NUNCA é marcado como 'pago' apenas porque o webhook diz "approved".
 *    Antes: assinatura HMAC sobre o corpo RAW, conferência de valor/moeda/
 *    provedor/transação contra o pedido, e integridade do event_id.
 *  - Transições de status são controladas (canTransition). Estados terminais
 *    (cancelado, reembolsado, falhou) não recebem pagamento.
 *  - processarPagamento é resumível: cada etapa é idempotente; uma retomada
 *    continua de onde parou (estoque consumido, ingressos emitidos por qtd).
 *
 * Provedor real: a verificação servidor-servidor (consulta de pagamento por API)
 * depende de credenciais do provedor (MP_PAYMENT_PROVIDER + tokens). Sem elas,
 * o sistema valida o payload do webhook + conferência financeira e registra
 * explicitamente que a confirmação NÃO é servidor-servidor (auditoria).
 */

/* ============================ Estados ============================ */
export const PaymentStatus = {
  AGUARDANDO: 'aguardando_pagamento',
  PAGO: 'pago',
  PAGO_SEM_ESTOQUE: 'pago_sem_estoque',
  ENVIADO: 'enviado',
  ENTREGUE: 'entregado',
  CANCELADO: 'cancelado',
  FALHOU: 'falhou',
  REEMBOLSADO: 'reembolsado',
} as const;

/** Estados terminais — não aceitam pagamento. */
const TERMINAL = new Set<string>([
  PaymentStatus.CANCELADO, PaymentStatus.REEMBOLSADO, PaymentStatus.FALHOU,
]);

/**
 * Máquina de transições permitidas (manual/admin + webhook).
 * 'pago' e 'reembolsado' NÃO são alcançáveis via PATCH genérico — exigem
 * endpoints dedicados (confirmar-pagamento / reembolsar) que executam o
 * pipeline financeiro completo.
 */
const TRANSITIONS: Record<string, Set<string>> = {
  [PaymentStatus.AGUARDANDO]: new Set([PaymentStatus.PAGO, PaymentStatus.CANCELADO, PaymentStatus.FALHOU]),
  [PaymentStatus.PAGO]: new Set([PaymentStatus.ENVIADO, PaymentStatus.ENTREGUE, PaymentStatus.CANCELADO, PaymentStatus.REEMBOLSADO, PaymentStatus.PAGO_SEM_ESTOQUE]),
  [PaymentStatus.PAGO_SEM_ESTOQUE]: new Set([PaymentStatus.PAGO, PaymentStatus.REEMBOLSADO]),
  [PaymentStatus.ENVIADO]: new Set([PaymentStatus.ENTREGUE, PaymentStatus.REEMBOLSADO]),
  [PaymentStatus.ENTREGUE]: new Set([PaymentStatus.REEMBOLSADO]),
};

/** True se a transição from->to é permitida pela máquina de estados. */
export function canTransition(from: string | null | undefined, to: string): boolean {
  if (!from) return false;
  if (from === to) return true; // idempotente
  const allowed = TRANSITIONS[from];
  return !!allowed && allowed.has(to);
}

/** True se o status permite iniciar o processamento de pagamento. */
export function isPayableState(status: string): boolean {
  return status === PaymentStatus.AGUARDANDO ||
         status === PaymentStatus.PAGO ||
         status === PaymentStatus.PAGO_SEM_ESTOQUE;
}

export function isTerminal(status: string): boolean {
  return TERMINAL.has(status);
}

/**
 * True se o status representa DINHEIRO EFETIVAMENTE RECEBIDO (venda paga).
 * Usado pelo dashboard: faturamento e mais-vendidos contam APENAS estes.
 *  - pago, pago_sem_estoque (pagamento confirmado), enviado, entregue.
 *  - aguardando_pagamento NÃO conta (pedido ainda não pago).
 *  - reembolsado NÃO conta (dinheiro devolvido — receita líquida).
 *  - cancelado/falhou NÃO contam.
 */
export function isRevenueStatus(status: string): boolean {
  return status === PaymentStatus.PAGO ||
         status === PaymentStatus.PAGO_SEM_ESTOQUE ||
         status === PaymentStatus.ENVIADO ||
         status === PaymentStatus.ENTREGUE;
}

/* ============================ Provedores ============================ */
/** Provedores reconhecidos (whitelist). */
export const ALLOWED_PROVIDERS = ['pagseguro', 'mercadopago', 'stripe', 'pagseguro_test', 'test'] as const;

export function normalizeProvider(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const p = v.trim().toLowerCase();
  return (ALLOWED_PROVIDERS as readonly string[]).includes(p) ? p : null;
}

/* ============================ Validação financeira ============================ */
export interface FinancialPayload {
  transactionId: string | null;
  amountCents: number | null;
  currency: string | null;
  provider: string | null;
}

/**
 * Converte valor numérico do webhook para centavos INTEIROS.
 *  - `amount`/`valor`/`gross_amount` vêm como DECIMAL em BRL (49.90) -> *100.
 *  - `amount_cents` vem já em centavos (4990) -> usado direto (ver webhooks.ts).
 */
export function toCents(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) {
    return Math.round(v * 100);
  }
  if (typeof v === 'string' && /^\d+(\.\d{1,2})?$/.test(v.trim())) {
    return Math.round(parseFloat(v) * 100);
  }
  return null;
}

/** Resultado da conferência financeira do webhook contra o pedido. */
export interface FinancialCheck {
  ok: boolean;
  motivo: string;
}

/**
 * Conferência financeira efetiva: o webhook diz "pago X BRL, transação T,
 * provedor P para o pedido Y". O servidor confere contra o pedido armazenado.
 *
 * Valida:
 *  - valor pago (centavos INTEIROS) == pedido.total_centavos — tolerância 0.
 *    Ambos já estão em centavos: comparação inteira exata, sem float.
 *  - moeda == BRL.
 *  - provedor compatível com o do pedido (quando definido).
 *  - transaction_id presente.
 */
export function validateFinancials(
  pedidoTotalCentavos: number,
  pedidoProvider: string | null,
  payload: FinancialPayload,
): FinancialCheck {
  if (!payload.transactionId) {
    return { ok: false, motivo: 'transaction_id ausente no webhook.' };
  }
  if (payload.amountCents == null || !Number.isInteger(payload.amountCents)) {
    return { ok: false, motivo: 'valor pago ausente ou invalido no webhook.' };
  }
  const expected = pedidoTotalCentavos;
  if (payload.amountCents !== expected) {
    return { ok: false, motivo: `valor divergente: pago ${payload.amountCents}c, esperado ${expected}c.` };
  }
  const currency = (payload.currency ?? 'BRL').toUpperCase();
  if (currency !== 'BRL') {
    return { ok: false, motivo: `moeda invalida: ${currency} (esperado BRL).` };
  }
  if (payload.provider && pedidoProvider && payload.provider !== pedidoProvider &&
      !pedidoProvider.startsWith(payload.provider) && !payload.provider.startsWith(pedidoProvider)) {
    return { ok: false, motivo: `provedor divergente: ${payload.provider} vs pedido ${pedidoProvider}.` };
  }
  return { ok: true, motivo: 'conferencia financeira ok.' };
}

/* ============================ Verificação servidor-servidor ============================ */
/**
 * Verificador de pagamento servidor-servidor.
 *
 * Em produção com credenciais reais (MP_PAYMENT_PROVIDER + MP_PAGSEGURO_TOKEN /
 * MP_MERCADOPAGO_ACCESS_TOKEN / MP_STRIPE_SECRET_KEY), uma implementação concreta
 * consultaria o status da transação diretamente no provedor. Sem credenciais,
 * retorna os dados do webhook (já validados financeiramente) e marca
 * `serverVerified = false` para auditoria — o pagamento real depende de
 * configuração externa, declarado explicitamente.
 */
export interface ServerVerification {
  ok: boolean;
  serverVerified: boolean; // true se confirmado via API do provedor
  motivo: string;
}

export function verifyWithProvider(
  _transactionId: string,
  _expectedCents: number,
): ServerVerification {
  const provider = process.env['MP_PAYMENT_PROVIDER'];
  const hasCred =
    !!process.env['MP_PAGSEGURO_TOKEN'] ||
    !!process.env['MP_MERCADOPAGO_ACCESS_TOKEN'] ||
    !!process.env['MP_STRIPE_SECRET_KEY'];
  if (provider && hasCred) {
    // Ponto de integração real: implementar a chamada HTTP ao provedor conforme
    // seu contrato oficial. Não inventamos a integração — deixamos explícito que
    // ela requer a implementação específica do provedor configurado.
    return {
      ok: true,
      serverVerified: false,
      motivo: `Provedor ${provider} configurado mas integração servidor-servidor requer implementação do contrato oficial.`,
    };
  }
  return {
    ok: true,
    serverVerified: false,
    motivo: 'Sem credenciais de provedor: validação baseada no webhook (assinatura + conferência financeira). Confirmação servidor-servidor pendente.',
  };
}

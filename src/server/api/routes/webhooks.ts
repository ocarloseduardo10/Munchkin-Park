/**
 * Webhooks routes — confirmação de pagamentos via webhook.
 *
 * Pipeline de validação (CRÍTICO — integridade financeira):
 *  1. Assinatura HMAC-SHA256 sobre o corpo RAW (req.rawBody), NÃO sobre
 *     JSON.stringify(req.body). Comparação timing-safe.
 *  2. Extração de event_id, reference (pedidoId), status, transaction_id,
 *     amount (centavos), currency, provedor.
 *  3. Integridade do event_id: se já recebido com payload_hash diferente ->
 *     adulteração/replay -> REJEITA + auditoria (não é duplicata legítima).
 *  4. Idempotência: event_id já processado com sucesso -> 200 sem reprocessar.
 *  5. Anti-replay: transaction_id não pode estar em outro pedido processado.
 *  6. Pipeline financeiro delegado a services/payment-processing (resumível,
 *     idempotente: valida valor/moeda/provedor, transiciona, consome reservas,
 *     emite ingressos por quantidade).
 *
 * NUNCA confia no payload do cliente sem conferir com o banco.
 */
import { Router, Request, Response } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { getDb } from '../db';
import { PedidoRow, WebhookRow, ReservaEstoqueRow } from '../db';
import { auditLog } from '../middleware';
import {
  PaymentStatus, canTransition, normalizeProvider, toCents, type FinancialPayload,
} from '../payments';
import { confirmarPagamento, reembolsarPedido } from '../services/payment-processing';

export const webhooksRouter = Router();

function getWebhookSecret(): string | null {
  const v = process.env['MP_WEBHOOK_SECRET'];
  if (!v) {
    if (process.env['NODE_ENV'] === 'production') {
      return null;
    }
    console.warn('[webhook] AVISO: MP_WEBHOOK_SECRET nao definido — webhook aceito apenas em dev/test.');
    return null;
  }
  return v;
}

/** HMAC-SHA256 sobre o corpo RAW. Comparação timing-safe. */
function verifySignature(rawBody: Buffer, signature: string, secret: string): boolean {
  try {
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function extractSignature(req: Request): string {
  return String(req.headers['x-signature'] ?? req.headers['x-hub-signature-256'] ?? '');
}

/* ============================ Extração robusta do payload ============================ */
function extractEventId(body: unknown): string {
  if (!body || typeof body !== 'object') return '';
  const b = body as Record<string, unknown>;
  return String(b['id'] ?? b['event_id'] ?? '').slice(0, 200);
}

function extractPedidoId(body: unknown): number | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const ref = b['reference'] ?? b['reference_code'] ?? b['pedido_id'] ?? b['order_id'];
  const n = Number(ref);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function extractStatus(body: unknown): string {
  if (!body || typeof body !== 'object') return '';
  const b = body as Record<string, unknown>;
  const s = String(b['status'] ?? b['payment_status'] ?? '').toLowerCase();
  if (['approved', 'paid', 'pago', 'completed', 'success'].includes(s)) return PaymentStatus.PAGO;
  if (['failed', 'canceled', 'cancelled', 'recusado'].includes(s)) return PaymentStatus.FALHOU;
  if (['pending', 'aguardando', 'waiting'].includes(s)) return 'aguardando';
  if (['refunded', 'reembolsado', 'reembolso', 'estornado'].includes(s)) return PaymentStatus.REEMBOLSADO;
  return s;
}

function extractTransactionId(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const t = b['transaction_id'] ?? b['transactionId'] ?? b['payment_id'] ?? b['paymentId'] ?? b['tid'] ?? b['id_transacao'];
  if (t == null) return null;
  const s = String(t).trim();
  return s.length > 0 && s.length <= 200 ? s : null;
}

function extractFinancials(body: unknown): FinancialPayload {
  if (!body || typeof body !== 'object') return { transactionId: null, amountCents: null, currency: null, provider: null };
  const b = body as Record<string, unknown>;
  // amount_cents explícito (inteiro) => centavos diretos. Demais campos (amount,
  // valor, gross_amount) => decimal convertido via toCents. Sem ambiguidade.
  let amountCents: number | null = null;
  if (b['amount_cents'] != null) {
    const ac = Number(b['amount_cents']);
    amountCents = Number.isInteger(ac) ? ac : toCents(b['amount_cents']);
  } else if (b['amount'] != null || b['valor'] != null || b['gross_amount'] != null) {
    amountCents = toCents(b['amount'] ?? b['valor'] ?? b['gross_amount']);
  }
  const currency = b['currency'] ?? b['moeda'] ?? 'BRL';
  return {
    transactionId: extractTransactionId(body),
    amountCents,
    currency: typeof currency === 'string' ? currency.toUpperCase() : 'BRL',
    provider: normalizeProvider(b['provider'] ?? b['provedor']),
  };
}

/** Hash do payload (sobre bytes raw) para integridade do event_id. */
function payloadHash(rawBody: Buffer): string {
  return createHmac('sha256', 'payload-integrity').update(rawBody).digest('hex').slice(0, 64);
}

/** POST /api/webhooks/pagamento */
webhooksRouter.post('/pagamento', async (req: Request, res: Response) => {
  try {
    // 1. Assinatura sobre o corpo RAW.
    const secret = getWebhookSecret();
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
    if (!rawBody || !(rawBody instanceof Buffer)) {
      return res.status(400).json({ erro: 'Corpo raw ausente.' });
    }
    if (!secret) {
      if (process.env['NODE_ENV'] === 'production') {
        return res.status(503).json({ erro: 'Webhook nao configurado.' });
      }
      // dev: aceita sem assinatura (teste local).
    } else {
      const sig = extractSignature(req);
      if (!sig) return res.status(401).json({ erro: 'Assinatura obrigatoria.' });
      if (!verifySignature(rawBody, sig, secret)) {
        return res.status(401).json({ erro: 'Assinatura invalida.' });
      }
    }

    const body = req.body ?? {};
    const eventId = extractEventId(body);
    if (!eventId) return res.status(400).json({ erro: 'event_id obrigatorio.' });
    const pedidoId = extractPedidoId(body);
    if (!pedidoId) return res.status(400).json({ erro: 'pedido_id (reference) invalido.' });
    const status = extractStatus(body);
    if (!status) return res.status(400).json({ erro: 'status invalido.' });

    const fin = extractFinancials(body);
    const hash = payloadHash(rawBody);

    const db = getDb();
    const webhooksCol = db.collection<WebhookRow>('webhooks');

    // 3. Integridade do event_id: mesmo event_id com hash diferente = adulteração.
    const existente = webhooksCol.findOne((w) => w.event_id === eventId);
    if (existente && existente.payload_hash && existente.payload_hash !== hash) {
      auditLog(null, 'webhook_adulteracao',
        `event_id ${eventId.slice(0, 32)} reusado com payload divergente. Rejeitado.`, req.ip);
      return res.status(409).json({ erro: 'Evento adulterado (payload divergente).' });
    }

    // 4. Idempotência: event_id já processado com sucesso.
    if (existente && existente.processado === 1) {
      return res.status(200).json({ ok: true, mensagem: 'Evento ja processado.', idempotente: true });
    }

    // 5. Anti-replay: transaction_id não pode estar em outro pedido processado.
    if (fin.transactionId) {
      const conflito = webhooksCol.findOne(
        (w) => w.transaction_id === fin.transactionId && w.pedido_id !== pedidoId && w.processado === 1,
      );
      if (conflito) {
        auditLog(null, 'webhook_replay_transacao',
          `transaction_id ${fin.transactionId.slice(0, 32)} ja usada no pedido #${conflito.pedido_id}.`, req.ip);
        return res.status(409).json({ erro: 'Transacao ja associada a outro pedido.' });
      }
    }

    // Registra/recria o evento.
    if (existente) {
      webhooksCol.update(existente.id, {
        provedor: fin.provider ?? 'pagseguro', tipo: status, pedido_id: pedidoId,
        status_pagamento: status, payload_hash: hash, processado: 0,
        transaction_id: fin.transactionId, amount_cents: fin.amountCents, currency: fin.currency,
      });
    } else {
      webhooksCol.insertRaw({
        event_id: eventId, provedor: fin.provider ?? 'pagseguro', tipo: status,
        pedido_id: pedidoId, status_pagamento: status, payload_hash: hash, processado: 0,
        transaction_id: fin.transactionId, amount_cents: fin.amountCents, currency: fin.currency,
        criado_em: new Date().toISOString(),
      });
    }

    // 6. Pipeline financeiro (resumível, idempotente).
    if (status === PaymentStatus.PAGO) {
      await confirmarPagamento(pedidoId, eventId, fin);
    } else if (status === PaymentStatus.REEMBOLSADO) {
      await reembolsarPedido(pedidoId, eventId);
    } else if (status === PaymentStatus.FALHOU) {
      const p = db.collection<PedidoRow>('pedidos').findById(pedidoId);
      if (p && canTransition(p.status, PaymentStatus.FALHOU)) {
        db.collection<PedidoRow>('pedidos').update(pedidoId, { status: PaymentStatus.FALHOU });
        db.collection<ReservaEstoqueRow>('reservas_estoque').updateWhere(
          (r) => r.pedido_id === pedidoId && r.status === 'ativa', { status: 'cancelada' },
        );
      }
      auditLog(null, 'webhook_pagamento_falhou', `Pedido #${pedidoId}`, req.ip);
    } else {
      auditLog(null, 'webhook_pagamento_status', `Pedido #${pedidoId} -> ${status}`, req.ip);
    }

    // Marca webhook como processado.
    const wh = webhooksCol.findOne((w) => w.event_id === eventId);
    if (wh) webhooksCol.update(wh.id, { processado: 1 });

    return res.status(200).json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const httpStatus = msg.startsWith('FINANC:') ? 422 : msg.startsWith('STATE:') ? 409 : 500;
    if (httpStatus !== 500) {
      return res.status(httpStatus).json({ erro: msg.replace(/^(FINANC|STATE): /, '') });
    }
    console.error('[webhook/pagamento]', msg);
    return res.status(500).json({ erro: 'Erro ao processar webhook.' });
  }
});

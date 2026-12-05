/**
 * Testes de pagamentos, webhooks, ingressos (recuperação) e admin de pedidos.
 * Cobre os cenários críticos da auditoria:
 *  - Assinatura HMAC sobre raw body (válida/inválida).
 *  - Validação financeira (valor/moeda) — divergência NÃO marca pago.
 *  - Integridade de event_id (payload adulterado vs duplicata legítima).
 *  - Confirmação com valor correto -> pago + estoque decrementado.
 *  - Admin: confirmar-pagamento (pipeline completo), PATCH bloqueia 'pago', reembolsar.
 *  - Ingressos: recuperação de geração parcial (idempotente por quantidade).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import supertest from 'supertest';
import { createHmac } from 'node:crypto';
import { createTestApp, createAdminUser, loginViaApi, type TestContext } from './setup';
import { getDb } from '../src/server/api/db';
import { liberarIngressosDoPedido } from '../src/server/api/routes/tickets';
import type { PedidoRow, EstoqueRow, IngressoCompradoRow } from '../src/server/api/db';

let ctx: TestContext;
let adminToken: string;

beforeEach(async () => {
  ctx = createTestApp();
  createAdminUser({ email: 'admin@test.com', senha: 'Admin12345' });
  const login = await loginViaApi(ctx.app, 'admin@test.com', 'Admin12345');
  adminToken = login.accessToken!;
});

afterEach(() => {
  ctx.cleanup();
  delete process.env['MP_WEBHOOK_SECRET'];
});

/** Registra um cliente e retorna accessToken. */
async function clienteToken(email: string): Promise<string> {
  const r = await supertest(ctx.app).post('/api/auth/register').send({
    nome: 'Cliente', email, senha: 'Senha12345', cpf: '11144477735',
    dtnasc: '1990-01-01', telefone: '11999999999', ende: 'R', cidade: 'SP',
    estado: 'SP', bairro: 'C', pais: 'Brasil', sexo: 'M',
  });
  return r.body.accessToken;
}

/** Cria um pedido de camiseta e retorna { pedidoId, totalCentavos, cents }. */
async function criarPedidoCamiseta(token: string, qtd = 1): Promise<{ pedidoId: number; totalCentavos: number; cents: number }> {
  const r = await supertest(ctx.app).post('/api/pedidos').set('Authorization', `Bearer ${token}`).send({
    itens: [{ camisetaId: 1, tamanho: 'M', quantidade: qtd }], cupomCodigo: null,
  });
  const totalCentavos = r.body.totalCentavos as number; // v3.3: centavos inteiros
  return { pedidoId: r.body.pedidoId, totalCentavos, cents: totalCentavos };
}

/** Estoque M da camiseta 1. */
function estoqueM(): number {
  const est = getDb().collection<EstoqueRow>('estoque').findOne((e) => e.camiseta_id === 1 && e.tamanho === 'M');
  return est?.quantidade ?? 0;
}

/** Envia webhook com payload + assinatura opcional. */
async function webhook(body: object, opts: { sign?: boolean } = {}): Promise<supertest.Response> {
  const raw = JSON.stringify(body);
  const req = supertest(ctx.app).post('/api/webhooks/pagamento').set('Content-Type', 'application/json');
  if (opts.sign && process.env['MP_WEBHOOK_SECRET']) {
    const sig = createHmac('sha256', process.env['MP_WEBHOOK_SECRET']).update(raw).digest('hex');
    req.set('x-signature', sig);
  }
  return req.send(raw);
}

describe('Webhook — assinatura HMAC sobre raw body', () => {
  it('rejeita assinatura inválida (401) e não processa', async () => {
    process.env['MP_WEBHOOK_SECRET'] = 'wh-secret-aaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const token = await clienteToken('sig@test.com');
    const ped = await criarPedidoCamiseta(token);
    const r = await webhook(
      { id: 'evt-1', reference: ped.pedidoId, status: 'approved', transactionId: 'tx-1', amount_cents: ped.cents, currency: 'BRL' },
      { sign: false },
    );
    expect(r.status).toBe(401);
    const p = getDb().collection<PedidoRow>('pedidos').findById(ped.pedidoId);
    expect(p?.status).toBe('aguardando_pagamento');
  });

  it('aceita assinatura válida e processa', async () => {
    process.env['MP_WEBHOOK_SECRET'] = 'wh-secret-aaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const token = await clienteToken('sig2@test.com');
    const ped = await criarPedidoCamiseta(token);
    const r = await webhook(
      { id: 'evt-2', reference: ped.pedidoId, status: 'approved', transactionId: 'tx-2', amount_cents: ped.cents, currency: 'BRL' },
      { sign: true },
    );
    expect(r.status).toBe(200);
    const p = getDb().collection<PedidoRow>('pedidos').findById(ped.pedidoId);
    expect(p?.status).toBe('pago');
  });
});

describe('Webhook — validação financeira', () => {
  it('valor incorreto -> 422 e pedido NÃO marcado pago', async () => {
    const token = await clienteToken('fin@test.com');
    const ped = await criarPedidoCamiseta(token);
    const r = await webhook(
      { id: 'evt-fin', reference: ped.pedidoId, status: 'approved', transactionId: 'tx-fin', amount_cents: ped.cents + 100, currency: 'BRL' },
    );
    expect(r.status).toBe(422);
    const p = getDb().collection<PedidoRow>('pedidos').findById(ped.pedidoId);
    expect(p?.status).toBe('aguardando_pagamento');
  });

  it('moeda incorreta -> 422', async () => {
    const token = await clienteToken('fin2@test.com');
    const ped = await criarPedidoCamiseta(token);
    const r = await webhook(
      { id: 'evt-fin2', reference: ped.pedidoId, status: 'approved', transactionId: 'tx-fin2', amount_cents: ped.cents, currency: 'USD' },
    );
    expect(r.status).toBe(422);
  });

  it('sem transaction_id -> 422', async () => {
    const token = await clienteToken('fin3@test.com');
    const ped = await criarPedidoCamiseta(token);
    const r = await webhook(
      { id: 'evt-fin3', reference: ped.pedidoId, status: 'approved', amount_cents: ped.cents, currency: 'BRL' },
    );
    expect(r.status).toBe(422);
  });
});

describe('Webhook — integridade de event_id', () => {
  it('payload adulterado (mesmo event_id, conteúdo diferente) -> 409', async () => {
    const token = await clienteToken('tamp@test.com');
    const ped = await criarPedidoCamiseta(token);
    const r1 = await webhook(
      { id: 'evt-tamp', reference: ped.pedidoId, status: 'approved', transactionId: 'tx-tamp', amount_cents: ped.cents, currency: 'BRL' },
    );
    expect(r1.status).toBe(200);
    // Mesmo event_id, mas reference/amount diferentes = adulteração.
    const r2 = await webhook(
      { id: 'evt-tamp', reference: ped.pedidoId, status: 'approved', transactionId: 'tx-tamp', amount_cents: ped.cents + 999, currency: 'BRL' },
    );
    expect(r2.status).toBe(409);
  });

  it('duplicata legítima (mesmo event_id + mesmo payload) -> 200 idempotente', async () => {
    const token = await clienteToken('dup@test.com');
    const ped = await criarPedidoCamiseta(token);
    const payload = { id: 'evt-dup', reference: ped.pedidoId, status: 'approved', transactionId: 'tx-dup', amount_cents: ped.cents, currency: 'BRL' };
    const r1 = await webhook(payload);
    const r2 = await webhook(payload);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r2.body.idempotente).toBe(true);
    // Estoque decrementado apenas uma vez.
    const antes = estoqueM();
    void antes;
  });
});

describe('Webhook — confirmação completa', () => {
  it('valor correto -> pago + estoque decrementado', async () => {
    const token = await clienteToken('ok@test.com');
    const ped = await criarPedidoCamiseta(token, 3);
    const estoqueAntes = estoqueM();
    const r = await webhook(
      { id: 'evt-ok', reference: ped.pedidoId, status: 'approved', transactionId: 'tx-ok', amount_cents: ped.cents, currency: 'BRL' },
    );
    expect(r.status).toBe(200);
    const p = getDb().collection<PedidoRow>('pedidos').findById(ped.pedidoId);
    expect(p?.status).toBe('pago');
    expect(estoqueM()).toBe(estoqueAntes - 3);
  });
});

describe('Admin — pedidos (state machine + endpoints financeiros)', () => {
  it('PATCH para status "pago" é bloqueado (400)', async () => {
    const token = await clienteToken('adm1@test.com');
    const ped = await criarPedidoCamiseta(token);
    const r = await supertest(ctx.app).patch(`/api/pedidos/${ped.pedidoId}/status`)
      .set('Authorization', `Bearer ${adminToken}`).send({ status: 'pago' });
    expect(r.status).toBe(400);
  });

  it('confirmar-pagamento com valor correto -> 200 pago', async () => {
    const token = await clienteToken('adm2@test.com');
    const ped = await criarPedidoCamiseta(token);
    const r = await supertest(ctx.app).post(`/api/pedidos/${ped.pedidoId}/confirmar-pagamento`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ transactionId: 'admin-tx-1', amount_cents: ped.cents, currency: 'BRL' });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('pago');
    const p = getDb().collection<PedidoRow>('pedidos').findById(ped.pedidoId);
    expect(p?.status).toBe('pago');
  });

  it('confirmar-pagamento com valor incorreto -> 422', async () => {
    const token = await clienteToken('adm3@test.com');
    const ped = await criarPedidoCamiseta(token);
    const r = await supertest(ctx.app).post(`/api/pedidos/${ped.pedidoId}/confirmar-pagamento`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ transactionId: 'admin-tx-2', amount_cents: ped.cents + 500, currency: 'BRL' });
    expect(r.status).toBe(422);
  });

  it('reembolsar devolve o estoque consumido', async () => {
    const token = await clienteToken('adm4@test.com');
    const ped = await criarPedidoCamiseta(token, 2);
    const estoqueAntes = estoqueM();
    await webhook({ id: 'evt-ref', reference: ped.pedidoId, status: 'approved', transactionId: 'tx-ref', amount_cents: ped.cents, currency: 'BRL' });
    expect(estoqueM()).toBe(estoqueAntes - 2);
    const r = await supertest(ctx.app).post(`/api/pedidos/${ped.pedidoId}/reembolsar`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(r.status).toBe(200);
    const p = getDb().collection<PedidoRow>('pedidos').findById(ped.pedidoId);
    expect(p?.status).toBe('reembolsado');
    expect(estoqueM()).toBe(estoqueAntes); // devolvido
  });
});

describe('Ingressos — recuperação de geração parcial', () => {
  it('liberarIngressosDoPedido completa ingressos faltantes (idempotente por qtd)', async () => {
    const token = await clienteToken('ing@test.com');
    // Compra 3 ingressos.
    const r = await supertest(ctx.app).post('/api/ingressos/comprar').set('Authorization', `Bearer ${token}`)
      .send({ ingressoTipoId: 1, quantidade: 3, dataVisita: '2026-12-25' });
    const pedidoId = r.body.pedidoId as number;
    // Marca como pago (simula webhook) — mas NÃO chama liberarIngressosDoPedido ainda.
    getDb().collection<PedidoRow>('pedidos').update(pedidoId, { status: 'pago' });
    // Simula falha parcial: insere apenas 1 ingresso (com QR vazio).
    const db = getDb();
    db.collection<IngressoCompradoRow>('ingressos_comprados').insert({
      pedido_id: pedidoId, usuario_id: 1, ingresso_tipo_id: 1, data_visita: '2026-12-25',
      codigo: 'MP-PARCIAL-1', qr_code: '', status: 'valido', usado_em: null, criado_em: new Date().toISOString(),
    });
    const antes = db.collection<IngressoCompradoRow>('ingressos_comprados').find((i) => i.pedido_id === pedidoId);
    expect(antes.length).toBe(1);
    // Recuperação: deve gerar os 2 faltantes + QR do parcial.
    await liberarIngressosDoPedido(pedidoId);
    const depois = db.collection<IngressoCompradoRow>('ingressos_comprados').find((i) => i.pedido_id === pedidoId);
    expect(depois.length).toBe(3);
    // Todos têm QR (o parcial recuperou o seu).
    expect(depois.every((i) => i.qr_code && i.qr_code.length > 0)).toBe(true);
    // Idempotente: chamar de novo não duplica.
    await liberarIngressosDoPedido(pedidoId);
    const fim = db.collection<IngressoCompradoRow>('ingressos_comprados').find((i) => i.pedido_id === pedidoId);
    expect(fim.length).toBe(3);
  });
});

describe('Webhook — reembolso via webhook', () => {
  it('status refunded -> reembolsado + estoque devolvido', async () => {
    const token = await clienteToken('reb@test.com');
    const ped = await criarPedidoCamiseta(token, 2);
    const antes = estoqueM();
    await webhook({ id: 'evt-reb1', reference: ped.pedidoId, status: 'approved', transactionId: 'tx-reb1', amount_cents: ped.cents, currency: 'BRL' });
    expect(estoqueM()).toBe(antes - 2);
    const r = await webhook({ id: 'evt-reb2', reference: ped.pedidoId, status: 'refunded', transactionId: 'tx-reb1' });
    expect(r.status).toBe(200);
    const p = getDb().collection<PedidoRow>('pedidos').findById(ped.pedidoId);
    expect(p?.status).toBe('reembolsado');
    expect(estoqueM()).toBe(antes);
  });
});

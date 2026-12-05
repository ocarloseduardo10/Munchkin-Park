/**
 * Testes do DASHBOARD (v3.3.1) — faturamento conta APENAS vendas PAGAS.
 *
 * Regressão do bug relatado: pedido em `aguardando_pagamento` (ainda não pago)
 * aparecia como receita no dashboard ("dava como pago / comprado").
 *
 * Cobre:
 *  - Pedido PENDENTE (aguardando_pagamento) NÃO entra no faturamento (resumo,
 *    gráfico 30 dias) nem em produtos-mais-vendidos.
 *  - Pedido PAGO entra.
 *  - Pedido CANCELADO não entra.
 *  - Pedido PAGO-REEMBOLSADO sai da receita líquida.
 *  - Contadores operacionais (total, aguardando, pagos) corretos.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import supertest from 'supertest';
import { createHmac } from 'node:crypto';
import { createTestApp, createAdminUser, loginViaApi, registerViaApi, type TestContext } from './setup';

let ctx: TestContext;
let adminToken: string;
let userToken: string;

const WEBHOOK_SECRET = 'dashboard-webhook-secret';
const CPF_VALIDO = '11144477735';

beforeEach(async () => {
  ctx = createTestApp();
  process.env['MP_WEBHOOK_SECRET'] = WEBHOOK_SECRET;
  createAdminUser({ email: 'admin-dash@test.com', senha: 'Admin12345' });
  const admin = await loginViaApi(ctx.app, 'admin-dash@test.com', 'Admin12345');
  adminToken = admin.accessToken!;

  const r = await registerViaApi(ctx.app, {
    nome: 'Cliente Dash', email: 'dash@test.com', senha: 'Senha12345',
    sexo: 'M', dtnasc: '1990-01-01', telefone: '11999999999',
    ende: 'R', cidade: 'SP', estado: 'SP', bairro: 'C', pais: 'Brasil', cpf: CPF_VALIDO,
  });
  userToken = r.accessToken!;
});

afterEach(() => {
  ctx.cleanup();
  delete process.env['MP_WEBHOOK_SECRET'];
});

/** Cria um pedido de camiseta e retorna { pedidoId, totalCentavos }. */
async function pedirCamiseta(qtd: number): Promise<{ pedidoId: number; totalCentavos: number }> {
  const r = await supertest(ctx.app)
    .post('/api/pedidos')
    .set('Authorization', `Bearer ${userToken}`)
    .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: qtd }] });
  expect(r.status).toBe(201);
  return { pedidoId: r.body.pedidoId, totalCentavos: r.body.totalCentavos };
}

/** Assina e envia webhook de pagamento aprovado. */
async function webhookAprovado(pedidoId: number, amountCents: number, eventId: string, txId: string) {
  const body = {
    id: eventId, reference: pedidoId, status: 'approved',
    transactionId: txId, amount_cents: amountCents, currency: 'BRL',
  };
  const sig = createHmac('sha256', WEBHOOK_SECRET).update(JSON.stringify(body)).digest('hex');
  return supertest(ctx.app).post('/api/webhooks/pagamento').set('x-signature', sig).send(body);
}

describe('Dashboard — faturamento apenas de vendas PAGAS', () => {
  it('pedido PENDENTE não é faturamento nem mais-vendido (regressão do bug)', async () => {
    // Pedido pendente: 1 camiseta (5000 centavos) — pagamento NÃO realizado.
    const pendente = await pedirCamiseta(1);
    expect(pendente.totalCentavos).toBe(5000);

    const resumo = await supertest(ctx.app).get('/api/dashboard/resumo')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(resumo.status).toBe(200);
    // NÃO entra no faturamento:
    expect(resumo.body.faturamentoHojeCentavos).toBe(0);
    expect(resumo.body.faturamentoMesCentavos).toBe(0);
    // Contadores operacionais corretos:
    expect(resumo.body.pedidosAguardandoPagamento).toBe(1);
    expect(resumo.body.pedidosPagos).toBe(0);
    expect(resumo.body.totalPedidos).toBe(1);

    // Gráfico 30 dias: sem receita registrada.
    const fat = await supertest(ctx.app).get('/api/dashboard/faturamento')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(fat.status).toBe(200);
    expect(fat.body).toEqual([]);

    // Mais vendidos: nada (pedido pendente não é venda).
    const mais = await supertest(ctx.app).get('/api/dashboard/produtos-mais-vendidos')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(mais.status).toBe(200);
    expect(mais.body).toEqual([]);
  });

  it('pedido PAGO entra no faturamento e no mais-vendidos', async () => {
    const pago = await pedirCamiseta(2); // 10000 centavos
    const res = await webhookAprovado(pago.pedidoId, pago.totalCentavos, 'evt-dash-ok', 'tx-dash-ok');
    expect(res.status).toBe(200);

    const resumo = await supertest(ctx.app).get('/api/dashboard/resumo')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(resumo.body.faturamentoHojeCentavos).toBe(10000);
    expect(resumo.body.faturamentoMesCentavos).toBe(10000);
    expect(resumo.body.pedidosPagos).toBe(1);
    expect(resumo.body.pedidosAguardandoPagamento).toBe(0);

    const fat = await supertest(ctx.app).get('/api/dashboard/faturamento')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(fat.body.length).toBe(1);
    expect(fat.body[0].totalCentavos).toBe(10000);
    expect(fat.body[0].pedidos).toBe(1);

    const mais = await supertest(ctx.app).get('/api/dashboard/produtos-mais-vendidos')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(mais.body.length).toBeGreaterThan(0);
    const item = mais.body.find((m: any) => m.quantidade === 2);
    expect(item).toBeTruthy();
    expect(item.receitaCentavos).toBe(10000);
  });

  it('mistura: só o pago conta; pendente/cancelado/reembolsado ficam de fora', async () => {
    // A: pendente (5000) — não conta.
    await pedirCamiseta(1);

    // B: pago (10000) — conta.
    const pago = await pedirCamiseta(2);
    await webhookAprovado(pago.pedidoId, pago.totalCentavos, 'evt-mix-b', 'tx-mix-b');

    // C: cancelado (5000) — não conta.
    const cancelado = await pedirCamiseta(1);
    const resC = await supertest(ctx.app)
      .patch(`/api/pedidos/${cancelado.pedidoId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'cancelado' });
    expect(resC.status).toBe(200);

    // D: pago e depois reembolsado (5000) — sai da receita líquida.
    const reemb = await pedirCamiseta(1);
    await webhookAprovado(reemb.pedidoId, reemb.totalCentavos, 'evt-mix-d', 'tx-mix-d');
    const resD = await supertest(ctx.app)
      .post(`/api/pedidos/${reemb.pedidoId}/reembolsar`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(resD.status).toBe(200);

    const resumo = await supertest(ctx.app).get('/api/dashboard/resumo')
      .set('Authorization', `Bearer ${adminToken}`);
    // ÚNICO faturamento: o pedido pago B (10000). A pendente, C cancelado e
    // D reembolsado NÃO são receita.
    expect(resumo.body.faturamentoHojeCentavos).toBe(10000);
    expect(resumo.body.faturamentoMesCentavos).toBe(10000);
    expect(resumo.body.totalPedidos).toBe(4);
    expect(resumo.body.pedidosAguardandoPagamento).toBe(1);
    expect(resumo.body.pedidosPagos).toBe(1);

    // Gráfico 30 dias: apenas 1 dia com 10000 (o dia tem 4 pedidos criados,
    // mas apenas 1 é venda paga).
    const fat = await supertest(ctx.app).get('/api/dashboard/faturamento')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(fat.body.length).toBe(1);
    expect(fat.body[0].totalCentavos).toBe(10000);
    expect(fat.body[0].pedidos).toBe(1);

    // Mais vendidos: apenas as 2 unidades do pedido pago B.
    const mais = await supertest(ctx.app).get('/api/dashboard/produtos-mais-vendidos')
      .set('Authorization', `Bearer ${adminToken}`);
    const item = mais.body.find((m: any) => m.nome === 'Camiseta Feminina' || m.nome === 'Camiseta Masculina');
    expect(item).toBeTruthy();
    expect(item.quantidade).toBe(2);
    expect(item.receitaCentavos).toBe(10000);
  });

  it('pedido pago_sem_estoque (pagamento confirmado) CONTA como receita', async () => {
    // 1. Pedido com estoque normal (reserva 3 unidades).
    const pedido = await pedirCamiseta(3);

    // 2. Admin zera o estoque físico ANTES da confirmação (shortage).
    const { getDb } = await import('../src/server/api/db');
    const est: any = getDb().collection('estoque').findOne(
      (e: any) => e.camiseta_id === 1 && e.tamanho === 'M',
    );
    getDb().collection<any>('estoque').update(est.id, { quantidade: 0 });

    // 3. Pagamento confirmado -> pago_sem_estoque.
    const res = await webhookAprovado(pedido.pedidoId, pedido.totalCentavos, 'evt-short-dash', 'tx-short-dash');
    expect(res.status).toBe(200);

    const resumo = await supertest(ctx.app).get('/api/dashboard/resumo')
      .set('Authorization', `Bearer ${adminToken}`);
    // Pagamento foi confirmado (dinheiro recebido) — é receita.
    expect(resumo.body.faturamentoHojeCentavos).toBe(pedido.totalCentavos);
    expect(resumo.body.pedidosPagos).toBe(1);
  });

  it('dashboard é negado a usuário comum (403)', async () => {
    const res = await supertest(ctx.app).get('/api/dashboard/resumo')
      .set('Authorization', `Bearer ${userToken}`);
    expect(res.status).toBe(403);
  });
});

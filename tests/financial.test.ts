/**
 * Testes FINANCEIROS — centavos inteiros, cupons, shortage e reembolso (v3.3).
 *
 * Cobre:
 *  - Cálculo em centavos inteiros: ingresso 24,95 × 3 = 7485 (exato, sem float).
 *  - Cupom percentual (arredetondamento inteiro), cupom fixo (centavos),
 *    mínimo subtotal, cupom expirado/inativo.
 *  - Carrinho misto (camiseta + ingresso) com cupom.
 *  - Webhook: valor correto/exato, off-by-one rejeitado (422).
 *  - Shortage (pago_sem_estoque): reserva preservada; restock + re-confirmação
 *    consome o estoque e transiciona para pago.
 *  - Reembolso: devolve estoque, cancela reservas e invalida ingressos.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import supertest from 'supertest';
import { createHmac } from 'node:crypto';
import { createTestApp, createAdminUser, loginViaApi, registerViaApi, type TestContext } from './setup';
import { getDb } from '../src/server/api/db';

let ctx: TestContext;
let adminToken: string;
let userToken: string;

const WEBHOOK_SECRET = 'financial-webhook-secret';
const CPF_VALIDO = '11144477735';

beforeEach(async () => {
  ctx = createTestApp();
  process.env['MP_WEBHOOK_SECRET'] = WEBHOOK_SECRET;
  createAdminUser({ email: 'admin-fin@test.com', senha: 'Admin12345' });
  const admin = await loginViaApi(ctx.app, 'admin-fin@test.com', 'Admin12345');
  adminToken = admin.accessToken!;

  const r = await registerViaApi(ctx.app, {
    nome: 'Cliente Fin', email: 'fin@test.com', senha: 'Senha12345',
    sexo: 'M', dtnasc: '1990-01-01', telefone: '11999999999',
    ende: 'R', cidade: 'SP', estado: 'SP', bairro: 'C', pais: 'Brasil', cpf: CPF_VALIDO,
  });
  userToken = r.accessToken!;
});

afterEach(() => {
  ctx.cleanup();
  delete process.env['MP_WEBHOOK_SECRET'];
});

/** Assina e envia webhook de pagamento aprovado. */
async function webhookAprovado(pedidoId: number, amountCents: number, eventId: string, txId: string) {
  const body = {
    id: eventId, reference: pedidoId, status: 'approved',
    transactionId: txId, amount_cents: amountCents, currency: 'BRL',
  };
  const sig = createHmac('sha256', WEBHOOK_SECRET).update(JSON.stringify(body)).digest('hex');
  return supertest(ctx.app).post('/api/webhooks/pagamento').set('x-signature', sig).send(body);
}

/** Cria um cupom via API admin. */
async function criarCupom(dados: Record<string, unknown>) {
  return supertest(ctx.app).post('/api/cupons')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ ativo: 1, minimoSubtotalCentavos: 0, ...dados });
}

describe('Centavos inteiros — cálculo exato', () => {
  it('ingresso R$ 24,95 × 3 = 7485 centavos (sem erro de float)', async () => {
    const res = await supertest(ctx.app)
      .post('/api/ingressos/comprar')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ ingressoTipoId: 1, quantidade: 3, dataVisita: '2099-01-01' });
    expect(res.status).toBe(201);
    expect(res.body.totalCentavos).toBe(3 * 2495);
    expect(Number.isInteger(res.body.totalCentavos)).toBe(true);
  });

  it('camiseta R$ 50 × 3 = 15000 centavos; subtotalCentavos por item exato', async () => {
    const res = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: 3 }] });
    expect(res.status).toBe(201);
    expect(res.body.totalCentavos).toBe(15000);
    expect(res.body.itens[0].precoUnitarioCentavos).toBe(5000);
    expect(res.body.itens[0].subtotalCentavos).toBe(15000);
  });

  it('carrinho misto: camiseta + ingresso soma em centavos', async () => {
    const res = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        itens: [
          { camisetaId: 1, tamanho: 'P', quantidade: 1 },
          { tipo: 'ingresso', ingressoId: 1, quantidade: 1, dataVisita: '2099-01-01' },
        ],
      });
    expect(res.status).toBe(201);
    // 5000 + 2495 = 7495
    expect(res.body.totalCentavos).toBe(7495);
  });
});

describe('Cupons — regras em centavos', () => {
  it('cupom percentual 10% sobre 10000 = 1000 centavos de desconto', async () => {
    const res = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: 2 }], cupomCodigo: 'MUNCHKIN10' });
    expect(res.status).toBe(201);
    expect(res.body.descontoCentavos).toBe(1000);
    expect(res.body.totalCentavos).toBe(9000);
  });

  it('cupom FIXO em centavos (R$ 15,00 = 1500) subtrai do total', async () => {
    await criarCupom({ codigo: 'FIXO15', tipo: 'fixo', valor: 1500 });
    const res = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: 2 }], cupomCodigo: 'FIXO15' });
    expect(res.status).toBe(201);
    expect(res.body.descontoCentavos).toBe(1500);
    expect(res.body.totalCentavos).toBe(8500);
  });

  it('cupom fixo MAIOR que o total: desconto clampa no total (paga 0)', async () => {
    await criarCupom({ codigo: 'FIXOGIGANTE', tipo: 'fixo', valor: 999999 });
    const res = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: 1 }], cupomCodigo: 'FIXOGIGANTE' });
    expect(res.status).toBe(201);
    expect(res.body.descontoCentavos).toBe(5000);
    expect(res.body.totalCentavos).toBe(0);
  });

  it('percentual com arredetondamento: 7495 * 15% = 1124 (round inteiro)', async () => {
    await criarCupom({ codigo: 'PCT15', tipo: 'percentual', valor: 15 });
    const res = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        itens: [
          { camisetaId: 1, tamanho: 'P', quantidade: 1 },
          { tipo: 'ingresso', ingressoId: 1, quantidade: 1, dataVisita: '2099-01-01' },
        ],
        cupomCodigo: 'PCT15',
      });
    expect(res.status).toBe(201);
    // 7495 * 0.15 = 1124.25 -> round = 1124
    expect(res.body.descontoCentavos).toBe(1124);
    expect(res.body.totalCentavos).toBe(7495 - 1124);
  });

  it('mínimo subtotal em centavos rejeita carrinho abaixo do mínimo', async () => {
    // Mínimo R$ 100,00 = 10000; carrinho de R$ 50 = 5000.
    await criarCupom({ codigo: 'MIN100', tipo: 'percentual', valor: 10, minimoSubtotalCentavos: 10000 });
    const res = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: 1 }], cupomCodigo: 'MIN100' });
    expect(res.status).toBe(400);
    expect(res.body.erro).toMatch(/minimo/i);
  });

  it('cupom EXPIRADO é rejeitado com erro explícito', async () => {
    await criarCupom({ codigo: 'EXPIRADO', tipo: 'percentual', valor: 10, validoAte: '2020-01-01' });
    const res = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: 1 }], cupomCodigo: 'EXPIRADO' });
    expect(res.status).toBe(400);
    expect(res.body.erro).toMatch(/expirado/i);
  });

  it('cupom INATIVO é rejeitado', async () => {
    await criarCupom({ codigo: 'INATIVOC', tipo: 'percentual', valor: 10, ativo: 0 });
    const res = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: 1 }], cupomCodigo: 'INATIVOC' });
    expect(res.status).toBe(400);
  });

  it('webhook do valor COM cupom confere contra total COM desconto', async () => {
    const compra = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: 2 }], cupomCodigo: 'MUNCHKIN10' });
    expect(compra.body.totalCentavos).toBe(9000);

    // Valor SEM desconto (10000) deve ser rejeitado — a conferência é contra
    // o total final do pedido (9000).
    const resErr = await webhookAprovado(compra.body.pedidoId, 10000, 'evt-cup-err', 'tx-cup-err');
    expect(resErr.status).toBe(422);

    const resOk = await webhookAprovado(compra.body.pedidoId, 9000, 'evt-cup-ok', 'tx-cup-ok');
    expect(resOk.status).toBe(200);
    const pedido: any = getDb().collection('pedidos').findById(compra.body.pedidoId);
    expect(pedido.status).toBe('pago');
    expect(pedido.desconto_centavos).toBe(1000);
  });
});

describe('Webhook — conferência financeira exata (centavos)', () => {
  it('off-by-one de 1 centavo é rejeitado (tolerância ZERO)', async () => {
    const compra = await supertest(ctx.app)
      .post('/api/ingressos/comprar')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ ingressoTipoId: 1, quantidade: 1, dataVisita: '2099-01-01' });
    const total = compra.body.totalCentavos as number;

    const res = await webhookAprovado(compra.body.pedidoId, total + 1, 'evt-off1', 'tx-off1');
    expect(res.status).toBe(422);
    const pedido: any = getDb().collection('pedidos').findById(compra.body.pedidoId);
    expect(pedido.status).toBe('aguardando_pagamento'); // NÃO marcado pago
  });

  it('amount decimal (reais) é convertido para centavos corretamente', async () => {
    const compra = await supertest(ctx.app)
      .post('/api/ingressos/comprar')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ ingressoTipoId: 2, quantidade: 1, dataVisita: '2099-01-01' });
    // Ingresso fim de semana = 4990 centavos = 49.90 reais.
    const body = {
      id: 'evt-decimal', reference: compra.body.pedidoId, status: 'approved',
      transactionId: 'tx-decimal', amount: 49.9, currency: 'BRL',
    };
    const sig = createHmac('sha256', WEBHOOK_SECRET).update(JSON.stringify(body)).digest('hex');
    const res = await supertest(ctx.app).post('/api/webhooks/pagamento').set('x-signature', sig).send(body);
    expect(res.status).toBe(200);
    const pedido: any = getDb().collection('pedidos').findById(compra.body.pedidoId);
    expect(pedido.status).toBe('pago');
  });
});

describe('Shortage — pagamento confirmado sem estoque disponível', () => {
  it('reserva preservada; restock + re-confirmação conclui o pedido', async () => {
    // 1. Pedido de 3 camisetas M (estoque 50).
    const compra = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: 3 }] });
    expect(compra.status).toBe(201);
    const pedidoId = compra.body.pedidoId;

    // 2. Admin reduz o estoque físico para 1 (menos que a reserva de 3).
    const est: any = getDb().collection('estoque').findOne(
      (e: any) => e.camiseta_id === 1 && e.tamanho === 'M',
    );
    getDb().collection<any>('estoque').update(est.id, { quantidade: 1 });

    // 3. Pagamento confirmado -> shortage -> pago_sem_estoque, reserva ATIVA.
    const res = await webhookAprovado(pedidoId, 15000, 'evt-short1', 'tx-short1');
    expect(res.status).toBe(200);
    let pedido: any = getDb().collection('pedidos').findById(pedidoId);
    expect(pedido.status).toBe('pago_sem_estoque');
    let reserva: any = getDb().collection('reservas_estoque').findOne(
      (r: any) => r.pedido_id === pedidoId,
    );
    expect(reserva.status).toBe('ativa'); // preservada (retry possível)
    expect((getDb().collection('estoque').findOne((e: any) => e.id === est.id) as any).quantidade).toBe(1);

    // 4. Admin repõe o estoque (5 unidades).
    getDb().collection<any>('estoque').update(est.id, { quantidade: 5 });

    // 5. Re-confirmação manual (admin) -> consome a reserva e conclui.
    const res2 = await supertest(ctx.app)
      .post(`/api/pedidos/${pedidoId}/confirmar-pagamento`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ transactionId: 'tx-short1', amount_cents: 15000, currency: 'BRL' });
    expect(res2.status).toBe(200);
    expect(res2.body.status).toBe('pago');

    pedido = getDb().collection('pedidos').findById(pedidoId);
    reserva = getDb().collection('reservas_estoque').findOne((r: any) => r.pedido_id === pedidoId);
    expect(reserva.status).toBe('consumida');
    // Estoque: 5 - 3 = 2.
    expect((getDb().collection('estoque').findOne((e: any) => e.id === est.id) as any).quantidade).toBe(2);
  });

  it('reembolso de pedido pago devolve estoque e invalida ingressos', async () => {
    // Pedido misto: 2 camisetas + 2 ingressos.
    const compra = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        itens: [
          { camisetaId: 1, tamanho: 'M', quantidade: 2 },
          { tipo: 'ingresso', ingressoId: 1, quantidade: 2, dataVisita: '2099-01-01' },
        ],
      });
    const pedidoId = compra.body.pedidoId;
    // Total = 10000 + 4990 = 14990.
    expect(compra.body.totalCentavos).toBe(14990);

    await webhookAprovado(pedidoId, 14990, 'evt-reb-fin', 'tx-reb-fin');
    let est: any = getDb().collection('estoque').findOne(
      (e: any) => e.camiseta_id === 1 && e.tamanho === 'M',
    );
    expect(est.quantidade).toBe(48); // 50 - 2
    const ingressos = getDb().collection('ingressos_comprados').find(
      (i: any) => i.pedido_id === pedidoId,
    );
    expect(ingressos.length).toBe(2);

    // Reembolso.
    const res = await supertest(ctx.app)
      .post(`/api/pedidos/${pedidoId}/reembolsar`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(res.status).toBe(200);

    est = getDb().collection('estoque').findOne((e: any) => e.camiseta_id === 1 && e.tamanho === 'M');
    expect(est.quantidade).toBe(50); // devolvido
    const invalidos = getDb().collection('ingressos_comprados').find(
      (i: any) => i.pedido_id === pedidoId && i.status === 'reembolsado',
    );
    expect(invalidos.length).toBe(2);
    const pedido: any = getDb().collection('pedidos').findById(pedidoId);
    expect(pedido.status).toBe('reembolsado');
  });

  it('cancelamento libera reservas ativas de volta ao estoque disponível', async () => {
    const compra = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: 5 }] });
    const pedidoId = compra.body.pedidoId;

    // Cancela via admin (status logístico, não financeiro).
    const res = await supertest(ctx.app)
      .patch(`/api/pedidos/${pedidoId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'cancelado' });
    expect(res.status).toBe(200);

    const reserva: any = getDb().collection('reservas_estoque').findOne(
      (r: any) => r.pedido_id === pedidoId,
    );
    expect(reserva.status).toBe('cancelada');
    // Disponibilidade volta a 50.
    const disponivel = (await import('../src/server/api/stock')).disponivelEstoque(1, 'M');
    expect(disponivel).toBe(50);
  });
});

describe('Admin — CRUD com validação de centavos', () => {
  it('POST /camisetas rejeita preço em reais (float) — exige inteiro em centavos', async () => {
    const res = await supertest(ctx.app)
      .post('/api/camisetas')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ nome: 'Teste', preco: 50.5 }); // float — rejeitado
    expect(res.status).toBe(400);
    expect(res.body.erro).toMatch(/centavos/i);
  });

  it('POST /camisetas aceita precoCentavos inteiro e a API devolve centavos', async () => {
    const res = await supertest(ctx.app)
      .post('/api/camisetas')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ nome: 'Camiseta Teste', precoCentavos: 7990, tamanhos: 'P,M', estoque: { P: 3, M: 2 } });
    expect(res.status).toBe(201);

    const lista = await supertest(ctx.app).get('/api/camisetas');
    const criada = lista.body.find((c: any) => c.nome === 'Camiseta Teste');
    expect(criada.precoCentavos).toBe(7990);
    expect(Number.isInteger(criada.precoCentavos)).toBe(true);
  });

  it('POST /ingressos rejeita preço não-inteiro', async () => {
    const res = await supertest(ctx.app)
      .post('/api/ingressos')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ nome: 'Teste', preco: 24.95 }); // float
    expect(res.status).toBe(400);
    expect(res.body.erro).toMatch(/centavos/i);
  });

  it('POST /cupons rejeita valor não-inteiro', async () => {
    const res = await supertest(ctx.app)
      .post('/api/cupons')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ codigo: 'FRAC', tipo: 'fixo', valor: 15.5, minimoSubtotalCentavos: 0 });
    expect(res.status).toBe(400);
  });
});

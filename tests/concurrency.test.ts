/**
 * Testes de CONCORRÊNCIA — Munchkin Park backend (v3.3).
 *
 * Valida que operações simultâneas (Promise.all com supertest) NÃO causam:
 *  - Oversell de estoque (reservas impedem venda além do disponível).
 *  - Duplo decremento de estoque (confirmações duplicadas são idempotentes).
 *  - QR Codes/ingressos duplicados.
 *  - Uso duplo do mesmo ingresso (validação concorrente).
 *  - Dados parciais em rollback de transação.
 *  - Corrupção por escrita concorrente no JsonStore.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import supertest from 'supertest';
import { createHmac } from 'node:crypto';
import { createTestApp, createAdminUser, loginViaApi, registerViaApi, type TestContext } from './setup';
import { getDb } from '../src/server/api/db';
import { liberarIngressosDoPedido } from '../src/server/api/routes/tickets';

let ctx: TestContext;
let adminToken: string;

const WEBHOOK_SECRET = 'concurrency-webhook-secret';

beforeEach(async () => {
  ctx = createTestApp();
  process.env['MP_WEBHOOK_SECRET'] = WEBHOOK_SECRET;
  createAdminUser({ email: 'admin-conc@test.com', senha: 'Admin12345' });
  const login = await loginViaApi(ctx.app, 'admin-conc@test.com', 'Admin12345');
  adminToken = login.accessToken!;
});

afterEach(() => {
  ctx.cleanup();
  delete process.env['MP_WEBHOOK_SECRET'];
});

const CPF_BASE = '11144477735';

/** Gera um CPF válido (dígitos verificadores corretos) a partir de um base único. */
function cpfValido(seed: number): string {
  const base = String(111444777 + seed).padStart(9, '0').slice(0, 9);
  const digitos = base.split('').map(Number);
  let soma = 0;
  for (let i = 0; i < 9; i++) soma += digitos[i]! * (10 - i);
  let d1 = (soma * 10) % 11;
  if (d1 === 10) d1 = 0;
  digitos.push(d1);
  soma = 0;
  for (let i = 0; i < 10; i++) soma += digitos[i]! * (11 - i);
  let d2 = (soma * 10) % 11;
  if (d2 === 10) d2 = 0;
  digitos.push(d2);
  return digitos.join('');
}

/** Registra N usuários e retorna seus tokens. */
async function registrarUsuarios(n: number): Promise<string[]> {
  const tokens: string[] = [];
  for (let i = 0; i < n; i++) {
    const r = await supertest(ctx.app).post('/api/auth/register').send({
      nome: `Cliente ${i}`, email: `conc${i}-${Date.now()}@test.com`, senha: 'Senha12345',
      sexo: 'M', dtnasc: '1990-01-01', telefone: '11999999999',
      ende: 'R', cidade: 'SP', estado: 'SP', bairro: 'C', pais: 'Brasil',
      cpf: i === 0 ? CPF_BASE : cpfValido(i + 1),
    });
    expect(r.status, `registro do usuario ${i} deve ser 201`).toBe(201);
    tokens.push(r.body.accessToken);
  }
  return tokens;
}

/** Assina e envia um webhook de pagamento aprovado. */
async function webhookAprovado(pedidoId: number, amountCents: number, eventId: string, txId: string) {
  const body = {
    id: eventId, reference: pedidoId, status: 'approved',
    transactionId: txId, amount_cents: amountCents, currency: 'BRL',
  };
  const sig = createHmac('sha256', WEBHOOK_SECRET).update(JSON.stringify(body)).digest('hex');
  return supertest(ctx.app).post('/api/webhooks/pagamento').set('x-signature', sig).send(body);
}

describe('Concorrência — reservas de estoque (anti-oversell)', () => {
  it('N compras simultâneas não vendem além do estoque', async () => {
    // Estoque M = 50. 10 compradores × 6 unidades = 60 demandados.
    // Esperado: no máximo 8 pedidos OK (48 unidades), >= 2 rejeitados (409),
    // e a soma das reservas ativas NUNCA excede 50.
    const tokens = await registrarUsuarios(10);
    const pedidos = await Promise.all(
      tokens.map((t) =>
        supertest(ctx.app)
          .post('/api/pedidos')
          .set('Authorization', `Bearer ${t}`)
          .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: 6 }] }),
      ),
    );
    const ok = pedidos.filter((p) => p.status === 201);
    const rejeitados = pedidos.filter((p) => p.status === 409);
    expect(ok.length).toBe(8);
    expect(rejeitados.length).toBe(2);

    // Somatório reservado == 48 <= 50.
    const reservas = getDb().collection('reservas_estoque').find(
      (r: any) => r.camiseta_id === 1 && r.tamanho === 'M' && r.status === 'ativa',
    );
    const totalReservado = reservas.reduce((s: number, r: any) => s + r.quantidade, 0);
    expect(totalReservado).toBe(48);

    // Estoque físico intacto (só reserva; baixa só no pagamento).
    const est: any = getDb().collection('estoque').findOne(
      (e: any) => e.camiseta_id === 1 && e.tamanho === 'M',
    );
    expect(est.quantidade).toBe(50);
  });

  it('compras simultâneas + confirmações simultâneas: estoque baixa exatamente uma vez', async () => {
    // 2 pedidos de 25 unidades cada (total 50 = estoque exato).
    const tokens = await registrarUsuarios(2);
    const criados = await Promise.all(
      tokens.map((t) =>
        supertest(ctx.app)
          .post('/api/pedidos')
          .set('Authorization', `Bearer ${t}`)
          .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: 25 }] }),
      ),
    );
    expect(criados.every((c) => c.status === 201)).toBe(true);

    // Confirma os dois pagamentos em paralelo — cada um com seu event/tx.
    const confirmacoes = await Promise.all([
      webhookAprovado(criados[0]!.body.pedidoId, 25 * 5000, 'evt-c1', 'tx-c1'),
      webhookAprovado(criados[1]!.body.pedidoId, 25 * 5000, 'evt-c2', 'tx-c2'),
    ]);
    expect(confirmacoes.every((c) => c.status === 200)).toBe(true);

    // Estoque 50 - 50 = 0 (cada unidade baixada UMA vez).
    const est: any = getDb().collection('estoque').findOne(
      (e: any) => e.camiseta_id === 1 && e.tamanho === 'M',
    );
    expect(est.quantidade).toBe(0);
  });

  it('redeliveries simultâneos do MESMO webhook são idempotentes', async () => {
    const [token] = await registrarUsuarios(1);
    const compra = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${token}`)
      .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: 4 }] });
    const pedidoId = compra.body.pedidoId;

    // 5 redeliveries concorrentes do mesmo evento (mesmo event_id + payload).
    const body = {
      id: 'evt-redeliver', reference: pedidoId, status: 'approved',
      transactionId: 'tx-redeliver', amount_cents: 4 * 5000, currency: 'BRL',
    };
    const sig = createHmac('sha256', WEBHOOK_SECRET).update(JSON.stringify(body)).digest('hex');
    const respostas = await Promise.all(
      Array.from({ length: 5 }, () =>
        supertest(ctx.app).post('/api/webhooks/pagamento').set('x-signature', sig).send(body),
      ),
    );
    expect(respostas.every((r) => r.status === 200)).toBe(true);

    // Estoque baixou 4 (não 20); reservas consumidas 1x.
    const est: any = getDb().collection('estoque').findOne(
      (e: any) => e.camiseta_id === 1 && e.tamanho === 'M',
    );
    expect(est.quantidade).toBe(46);
  });
});

describe('Concorrência — emissão e validação de ingressos', () => {
  it('ingressos emitidos têm códigos únicos (sem QR duplicado)', async () => {
    const r = await registerViaApi(ctx.app, {
      nome: 'Cliente QR', email: 'qr-uniq@test.com', senha: 'Senha12345',
      sexo: 'M', dtnasc: '1990-01-01', telefone: '11999999999',
      ende: 'R', cidade: 'SP', estado: 'SP', bairro: 'C', pais: 'Brasil', cpf: CPF_BASE,
    });
    const compra = await supertest(ctx.app)
      .post('/api/ingressos/comprar')
      .set('Authorization', `Bearer ${r.accessToken}`)
      .send({ ingressoTipoId: 1, quantidade: 10, dataVisita: '2099-01-01' });
    expect(compra.status).toBe(201);

    await webhookAprovado(compra.body.pedidoId, compra.body.totalCentavos, 'evt-qr-uniq', 'tx-qr-uniq');

    const ingressos = getDb().collection('ingressos_comprados').find(
      (i: any) => i.pedido_id === compra.body.pedidoId,
    );
    expect(ingressos.length).toBe(10);
    const codigos = new Set(ingressos.map((i: any) => i.codigo));
    expect(codigos.size).toBe(10); // nenhum duplicado
    // Todos com QR gerado (data URL PNG).
    for (const i of ingressos) {
      expect(String((i as any).qr_code)).toMatch(/^data:image\/png;base64,/);
    }
  });

  it('duas validações simultâneas do mesmo ingresso: apenas uma vence', async () => {
    const r = await registerViaApi(ctx.app, {
      nome: 'Cliente Val', email: 'val-conc@test.com', senha: 'Senha12345',
      sexo: 'M', dtnasc: '1990-01-01', telefone: '11999999999',
      ende: 'R', cidade: 'SP', estado: 'SP', bairro: 'C', pais: 'Brasil', cpf: CPF_BASE,
    });
    const compra = await supertest(ctx.app)
      .post('/api/ingressos/comprar')
      .set('Authorization', `Bearer ${r.accessToken}`)
      .send({ ingressoTipoId: 1, quantidade: 1, dataVisita: '2099-01-01' });
    await webhookAprovado(compra.body.pedidoId, compra.body.totalCentavos, 'evt-val-c', 'tx-val-c');

    const ingresso: any = getDb().collection('ingressos_comprados').findOne(
      (i: any) => i.pedido_id === compra.body.pedidoId,
    );

    // Duas validações em paralelo com o mesmo código.
    const validacoes = await Promise.all([
      supertest(ctx.app).post('/api/ingressos/validar')
        .set('Authorization', `Bearer ${adminToken}`).send({ codigo: ingresso.codigo }),
      supertest(ctx.app).post('/api/ingressos/validar')
        .set('Authorization', `Bearer ${adminToken}`).send({ codigo: ingresso.codigo }),
    ]);
    const statuses = validacoes.map((v) => v.status).sort();
    expect(statuses).toEqual([200, 409]); // exatamente uma confirmou
  });

  it('emissão reentrante do mesmo pedido não duplica ingressos', async () => {
    const r = await registerViaApi(ctx.app, {
      nome: 'Cliente Emi', email: 'emi-conc@test.com', senha: 'Senha12345',
      sexo: 'M', dtnasc: '1990-01-01', telefone: '11999999999',
      ende: 'R', cidade: 'SP', estado: 'SP', bairro: 'C', pais: 'Brasil', cpf: CPF_BASE,
    });
    const compra = await supertest(ctx.app)
      .post('/api/ingressos/comprar')
      .set('Authorization', `Bearer ${r.accessToken}`)
      .send({ ingressoTipoId: 1, quantidade: 5, dataVisita: '2099-01-01' });
    await webhookAprovado(compra.body.pedidoId, compra.body.totalCentavos, 'evt-emi-c', 'tx-emi-c');

    // Duas emissões concorrentes do mesmo pedido.
    await Promise.all([
      liberarIngressosDoPedido(compra.body.pedidoId),
      liberarIngressosDoPedido(compra.body.pedidoId),
    ]);
    const ingressos = getDb().collection('ingressos_comprados').find(
      (i: any) => i.pedido_id === compra.body.pedidoId,
    );
    expect(ingressos.length).toBe(5);
  });
});

describe('Concorrência — transações e rollback do JsonStore', () => {
  it('rollback de transação não persiste dados parciais', async () => {
    const db = getDb();
    const pedidosAntes = db.collection('pedidos').count();
    const itensAntes = db.collection('pedido_itens').count();
    const reservasAntes = db.collection('reservas_estoque').count();

    let lancou = false;
    try {
      db.tx(() => {
        db.collection('pedidos').insertRaw({
          usuario_id: 1, total_centavos: 999, status: 'aguardando_pagamento',
          pagamento_id: null, pagamento_provedor: 'test', cupom_id: null,
          desconto_centavos: 0, criado_em: new Date().toISOString(),
        });
        db.collection('pedido_itens').insertRaw({
          pedido_id: 999, tipo: 'camiseta', produto_id: 1, nome: 'X',
          preco_unitario_centavos: 100, quantidade: 1, tamanho: 'M',
          subtotal_centavos: 100, data_visita: null,
        });
        // Falha no MEIO da transação — nada deve ser persistido.
        throw new Error('boom no meio da tx');
      });
    } catch {
      lancou = true;
    }
    expect(lancou).toBe(true);
    expect(db.collection('pedidos').count()).toBe(pedidosAntes);
    expect(db.collection('pedido_itens').count()).toBe(itensAntes);
    expect(db.collection('reservas_estoque').count()).toBe(reservasAntes);
  });

  it('tx aninhada: rollback da interna preserva estado', async () => {
    const db = getDb();
    const usuariosAntes = db.collection('usuarios').count();
    // tx externa OK + interna que lança: a EXTERNA decide (commit).
    let resultado: string | null = null;
    try {
      db.tx(() => {
        try {
          db.tx(() => {
            db.collection('usuarios').insertRaw({
              nome: 'Rollback Interno', email: 'x-enc', email_hash: 'x-hash',
              senha_hash: 'x', sexo: 'M', dtnasc: null, telefone: null, ende: null,
              cidade: null, estado: null, bairro: null, pais: 'BR', cpf: null,
              cpf_hash: null, perfil_id: 2, email_verificado: 0, ativo: 1,
              criado_em: new Date().toISOString(), atualizado_em: new Date().toISOString(),
            });
            throw new Error('rollback interno');
          });
        } catch {
          // Capturado: o insert da interna é revertido, a externa continua.
        }
        resultado = 'externa ok';
      });
    } catch {
      resultado = 'externa falhou';
    }
    // A tx externa comitou (sem erro propagado) e o insert interno foi revertido.
    expect(resultado).toBe('externa ok');
    expect(db.collection('usuarios').count()).toBe(usuariosAntes);
  });

  it('muitas escritas concorrentes (intercaladas) não corrompem os arquivos JSON', async () => {
    const tokens = await registrarUsuarios(6);
    const pedidos = await Promise.all(
      tokens.map((t, i) =>
        supertest(ctx.app)
          .post('/api/pedidos')
          .set('Authorization', `Bearer ${t}`)
          .send({
            itens: [
              { camisetaId: i % 2 === 0 ? 1 : 2, tamanho: 'P', quantidade: 1 },
              { tipo: 'ingresso', ingressoId: 1, quantidade: 1, dataVisita: '2099-01-01' },
            ],
          }),
      ),
    );
    expect(pedidos.every((p) => p.status === 201)).toBe(true);

    // Arquivos seguem parseáveis (JSON íntegro) após escritas intercaladas.
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    for (const col of ['pedidos', 'pedido_itens', 'reservas_estoque', 'usuarios']) {
      const raw = readFileSync(join(ctx.dataDir, `${col}.json`), 'utf-8');
      expect(() => JSON.parse(raw)).not.toThrow();
      expect(Array.isArray(JSON.parse(raw))).toBe(true);
    }
  });
});

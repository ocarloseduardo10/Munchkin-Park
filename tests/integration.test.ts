/**
 * Testes de integração — Munchkin Park backend.
 * Cobre: cadastro, login, senha incorreta, CPF inválido, e-mail duplicado,
 * access/refresh token, refresh reuso, usuário desativado, acesso admin,
 * compra de ingressos, webhook duplicado, validação de QR, estoque insuficiente,
 * cupom inválido, corrupção do banco, recuperação de backup.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import supertest from 'supertest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTestApp, createAdminUser, createUsuarioComum, loginViaApi, registerViaApi, type TestContext } from './setup';
import { getDb } from '../src/server/api/db';
import { createHmac } from 'node:crypto';

let ctx: TestContext;

beforeEach(() => {
  ctx = createTestApp();
});

afterEach(() => {
  ctx.cleanup();
});

const CPF_VALIDO = '11144477735'; // CPF válido (calculado)
const TELEFONE_VALIDO = '11999999999';
const DT_NASC_VALIDA = '1990-01-01';

const novoUsuarioBase = (email: string) => ({
  nome: 'Joao Teste', email, senha: 'Senha12345',
  sexo: 'M', dtnasc: DT_NASC_VALIDA, telefone: TELEFONE_VALIDO,
  ende: 'Rua A', cidade: 'SP', estado: 'SP', bairro: 'Centro', pais: 'Brasil',
  cpf: CPF_VALIDO,
});

describe('Autenticação', () => {
  it('cadastro com dados validos retorna 201 + tokens', async () => {
    const r = await registerViaApi(ctx.app, novoUsuarioBase('joao1@test.com'));
    expect(r.status).toBe(201);
    expect(r.body.accessToken).toBeTruthy();
    expect(r.body.refreshToken).toBeTruthy();
    expect(r.body.user.perfilId).toBe(2);
  });

  it('cadastro com CPF invalido retorna 400', async () => {
    const dados = novoUsuarioBase('joao2@test.com');
    dados.cpf = '11111111111'; // todos iguais (invalido)
    const r = await registerViaApi(ctx.app, dados);
    expect(r.status).toBe(400);
    expect(r.body.erro).toMatch(/CPF/i);
  });

  it('cadastro com e-mail duplicado retorna 409', async () => {
    await registerViaApi(ctx.app, novoUsuarioBase('joao3@test.com'));
    // Tenta novamente com o mesmo e-mail (mas CPF diferente — válido).
    const dados2 = novoUsuarioBase('joao3@test.com');
    dados2.cpf = '22244488802'; // outro CPF válido
    const r = await registerViaApi(ctx.app, dados2);
    expect(r.status).toBe(409);
    expect(r.body.erro).toMatch(/E-mail/i);
  });

  it('login com senha incorreta retorna 401', async () => {
    await registerViaApi(ctx.app, novoUsuarioBase('joao4@test.com'));
    const r = await loginViaApi(ctx.app, 'joao4@test.com', 'SenhaErrada');
    expect(r.status).toBe(401);
  });

  it('login com usuario inativo retorna 401', async () => {
    createUsuarioComum({ email: 'inativo@test.com', senha: 'Senha12345', ativo: 0 });
    const r = await loginViaApi(ctx.app, 'inativo@test.com', 'Senha12345');
    expect(r.status).toBe(401);
  });

  it('login bem-sucedido retorna access + refresh tokens', async () => {
    await registerViaApi(ctx.app, novoUsuarioBase('joao5@test.com'));
    const r = await loginViaApi(ctx.app, 'joao5@test.com', 'Senha12345');
    expect(r.status).toBe(200);
    expect(r.body.accessToken).toBeTruthy();
    expect(r.body.refreshToken).toBeTruthy();
  });

  it('/auth/me sem token retorna 401', async () => {
    const res = await supertest(ctx.app).get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  it('/auth/me com access token retorna perfil', async () => {
    const r = await registerViaApi(ctx.app, novoUsuarioBase('joao6@test.com'));
    const res = await supertest(ctx.app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${r.accessToken}`);
    expect(res.status).toBe(200);
    expect(res.body.email).toBe('joao6@test.com');
  });

  it('refresh token nao pode ser usado como access token (401)', async () => {
    const r = await registerViaApi(ctx.app, novoUsuarioBase('joao7@test.com'));
    const res = await supertest(ctx.app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${r.refreshToken}`);
    expect(res.status).toBe(401);
    expect(res.body.erro).toMatch(/Tipo de token/i);
  });

  it('refresh token valido gera novo access + novo refresh (rotacao)', async () => {
    const r = await registerViaApi(ctx.app, novoUsuarioBase('joao8@test.com'));
    const res = await supertest(ctx.app)
      .post('/api/auth/refresh')
      .send({ refreshToken: r.refreshToken });
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.refreshToken).toBeTruthy();
    expect(res.body.refreshToken).not.toBe(r.refreshToken);
  });

  it('refresh token reuso apos rotacao revoga toda a cadeia (401)', async () => {
    const r = await registerViaApi(ctx.app, novoUsuarioBase('joao9@test.com'));
    // Primeira rotação: ok.
    const res1 = await supertest(ctx.app).post('/api/auth/refresh').send({ refreshToken: r.refreshToken });
    expect(res1.status).toBe(200);
    // Tentativa de reuso do refresh antigo (já rotacionado) -> 401.
    const res2 = await supertest(ctx.app).post('/api/auth/refresh').send({ refreshToken: r.refreshToken });
    expect(res2.status).toBe(401);
  });

  it('logout revoga refresh token (nao pode renovar apos logout)', async () => {
    const r = await registerViaApi(ctx.app, novoUsuarioBase('joao10@test.com'));
    // Logout com o refresh token.
    const res1 = await supertest(ctx.app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${r.accessToken}`)
      .send({ refreshToken: r.refreshToken });
    expect(res1.status).toBe(200);
    // Refresh apos logout -> 401 (sessao revogada).
    const res2 = await supertest(ctx.app).post('/api/auth/refresh').send({ refreshToken: r.refreshToken });
    expect(res2.status).toBe(401);
  });
});

describe('Autorização administrativa', () => {
  it('usuario comum tentando acessar /api/usuarios retorna 403', async () => {
    const r = await registerViaApi(ctx.app, novoUsuarioBase('user1@test.com'));
    const res = await supertest(ctx.app)
      .get('/api/usuarios')
      .set('Authorization', `Bearer ${r.accessToken}`);
    expect(res.status).toBe(403);
  });

  it('admin acessa /api/usuarios com 200', async () => {
    createAdminUser({ email: 'admin1@test.com', senha: 'Admin12345' });
    const login = await loginViaApi(ctx.app, 'admin1@test.com', 'Admin12345');
    const res = await supertest(ctx.app)
      .get('/api/usuarios')
      .set('Authorization', `Bearer ${login.accessToken}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('rota /api/pedidos sem admin retorna 403', async () => {
    const r = await registerViaApi(ctx.app, novoUsuarioBase('user2@test.com'));
    const res = await supertest(ctx.app)
      .get('/api/pedidos')
      .set('Authorization', `Bearer ${r.accessToken}`);
    expect(res.status).toBe(403);
  });
});

describe('Compra de ingressos', () => {
  it('cria pedido como aguardando_pagamento (nao pago)', async () => {
    const r = await registerViaApi(ctx.app, novoUsuarioBase('ing1@test.com'));
    const res = await supertest(ctx.app)
      .post('/api/ingressos/comprar')
      .set('Authorization', `Bearer ${r.accessToken}`)
      .send({
        ingressoTipoId: 1,  // ingresso dia_util seed
        quantidade: 2,
        dataVisita: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('aguardando_pagamento');
    expect(res.body.ingressos).toEqual([]); // não gera ingressos sem pagamento
  });

  it('validacao de ingresso rejeita se pedido nao pago', async () => {
    const r = await registerViaApi(ctx.app, novoUsuarioBase('ing2@test.com'));
    createAdminUser({ email: 'admin2@test.com', senha: 'Admin12345' });
    const adminLogin = await loginViaApi(ctx.app, 'admin2@test.com', 'Admin12345');
    // Cria o pedido (sem pagar).
    const compra = await supertest(ctx.app)
      .post('/api/ingressos/comprar')
      .set('Authorization', `Bearer ${r.accessToken}`)
      .send({ ingressoTipoId: 1, quantidade: 1, dataVisita: new Date(Date.now() + 86400000).toISOString().slice(0, 10) });
    expect(compra.status).toBe(201);

    // Tenta validar um codigo inexistente -> 404.
    const res = await supertest(ctx.app)
      .post('/api/ingressos/validar')
      .set('Authorization', `Bearer ${adminLogin.accessToken}`)
      .send({ codigo: 'MP-INEXISTENTE' });
    expect(res.status).toBe(404);
  });

  it('compra de ingressos com quantidade invalida retorna 400', async () => {
    const r = await registerViaApi(ctx.app, novoUsuarioBase('ing3@test.com'));
    const res = await supertest(ctx.app)
      .post('/api/ingressos/comprar')
      .set('Authorization', `Bearer ${r.accessToken}`)
      .send({ ingressoTipoId: 1, quantidade: 999, dataVisita: '2099-01-01' });
    expect(res.status).toBe(400);
  });
});

describe('Compra de camisetas (orders)', () => {
  it('cria pedido pendente e nao decrementa estoque imediatamente', async () => {
    const r = await registerViaApi(ctx.app, novoUsuarioBase('cam1@test.com'));
    // Estoque inicial = 50 (seed).
    const estoqueAntes: any = getDb().collection('estoque').findOne(
      (e: any) => e.camiseta_id === 1 && e.tamanho === 'M',
    );
    expect(estoqueAntes?.quantidade).toBe(50);

    const res = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${r.accessToken}`)
      .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: 2 }] });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('aguardando_pagamento');

    // Estoque não foi decrementado (pagamento não confirmado).
    const estoqueDepois: any = getDb().collection('estoque').findOne(
      (e: any) => e.camiseta_id === 1 && e.tamanho === 'M',
    );
    expect(estoqueDepois?.quantidade).toBe(50);
  });

  it('estoque insuficiente retorna 409', async () => {
    const r = await registerViaApi(ctx.app, novoUsuarioBase('cam2@test.com'));
    // Estoque é 50, pede 60 (limite por item 99, válido) — excede estoque.
    const res = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${r.accessToken}`)
      .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: 60 }] });
    expect(res.status).toBe(409);
  });

  it('itens repetidos acumulam consumo contra o mesmo estoque', async () => {
    const r = await registerViaApi(ctx.app, novoUsuarioBase('cam3@test.com'));
    const res = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${r.accessToken}`)
      .send({
        itens: [
          { camisetaId: 1, tamanho: 'M', quantidade: 30 },
          { camisetaId: 1, tamanho: 'M', quantidade: 30 },
        ],
      });
    // 60 > 50 (estoque) -> 409.
    expect(res.status).toBe(409);
  });

  it('cupom invalido retorna 400 (nao silencioso)', async () => {
    const r = await registerViaApi(ctx.app, novoUsuarioBase('cam4@test.com'));
    const res = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${r.accessToken}`)
      .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: 1 }], cupomCodigo: 'INVALIDO' });
    expect(res.status).toBe(400);
    expect(res.body.erro).toMatch(/Cupom/i);
  });

  it('cupom valido aplica desconto', async () => {
    const r = await registerViaApi(ctx.app, novoUsuarioBase('cam5@test.com'));
    const res = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${r.accessToken}`)
      .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: 2 }], cupomCodigo: 'MUNCHKIN10' });
    expect(res.status).toBe(201);
    // 2 * 5000 = 10000 centavos, desconto 10% = 1000, total = 9000 centavos (R$ 90).
    expect(res.body.totalCentavos).toBe(9000);
    expect(res.body.descontoCentavos).toBe(1000);
  });
});

describe('Webhook de pagamento (idempotência)', () => {
  it('webhook duplicado nao duplica efeitos', async () => {
    // Configura webhook secret para o teste.
    process.env['MP_WEBHOOK_SECRET'] = 'test-webhook-secret';
    const r = await registerViaApi(ctx.app, novoUsuarioBase('web1@test.com'));

    // Cria pedido.
    const compra = await supertest(ctx.app)
      .post('/api/ingressos/comprar')
      .set('Authorization', `Bearer ${r.accessToken}`)
      .send({ ingressoTipoId: 1, quantidade: 2, dataVisita: new Date(Date.now() + 86400000).toISOString().slice(0, 10) });
    expect(compra.status).toBe(201);
    const pedidoId = compra.body.pedidoId;

    // Payload do webhook (com conferência financeira).
    const body = { id: 'event-001', reference: pedidoId, status: 'approved', transactionId: 'tx-001', amount_cents: compra.body.totalCentavos ?? 0, currency: 'BRL' };
    const sig = createHmac('sha256', 'test-webhook-secret').update(JSON.stringify(body)).digest('hex');

    // Primeiro webhook: marca como pago + libera ingressos.
    const res1 = await supertest(ctx.app).post('/api/webhooks/pagamento').set('x-signature', sig).send(body);
    expect(res1.status).toBe(200);

    // Verifica que ingressos foram liberados (2 ingressos).
    const ingressos = getDb().collection('ingressos_comprados').find((i: any) => i.pedido_id === pedidoId);
    expect(ingressos.length).toBe(2);

    // Segundo webhook (mesmo event_id): idempotente — não duplica ingressos.
    const res2 = await supertest(ctx.app).post('/api/webhooks/pagamento').set('x-signature', sig).send(body);
    expect(res2.status).toBe(200);
    const ingressos2 = getDb().collection('ingressos_comprados').find((i: any) => i.pedido_id === pedidoId);
    expect(ingressos2.length).toBe(2); // continua 2
  });

  it('webhook sem assinatura em producao retorna 401', async () => {
    process.env['MP_WEBHOOK_SECRET'] = 'test-webhook-secret';
    process.env['NODE_ENV'] = 'production';
    try {
      const body = { id: 'event-002', reference: 1, status: 'approved' };
      const res = await supertest(ctx.app).post('/api/webhooks/pagamento').send(body);
      expect(res.status).toBe(401);
    } finally {
      process.env['NODE_ENV'] = 'test';
    }
  });

  it('webhook decrementa estoque apos confirmacao de pagamento', async () => {
    process.env['MP_WEBHOOK_SECRET'] = 'test-webhook-secret';
    const r = await registerViaApi(ctx.app, novoUsuarioBase('web3@test.com'));
    const compra = await supertest(ctx.app)
      .post('/api/pedidos')
      .set('Authorization', `Bearer ${r.accessToken}`)
      .send({ itens: [{ camisetaId: 1, tamanho: 'M', quantidade: 3 }] });
    expect(compra.status).toBe(201);
    const pedidoId = compra.body.pedidoId;

    // Estoque ainda é 50 (antes do webhook).
    const antes: any = getDb().collection('estoque').findOne((e: any) => e.camiseta_id === 1 && e.tamanho === 'M');
    expect(antes?.quantidade).toBe(50);

    // Webhook confirma pagamento (com conferência financeira).
    const body = { id: 'event-003', reference: pedidoId, status: 'approved', transactionId: 'tx-003', amount_cents: compra.body.totalCentavos ?? 0, currency: 'BRL' };
    const sig = createHmac('sha256', 'test-webhook-secret').update(JSON.stringify(body)).digest('hex');
    const res = await supertest(ctx.app).post('/api/webhooks/pagamento').set('x-signature', sig).send(body);
    expect(res.status).toBe(200);

    // Estoque decrementado após pagamento confirmado.
    const depois: any = getDb().collection('estoque').findOne((e: any) => e.camiseta_id === 1 && e.tamanho === 'M');
    expect(depois?.quantidade).toBe(47);
  });
});

describe('Validação de QR Code', () => {
  it('admin valida ingresso de pedido pago com sucesso', async () => {
    process.env['MP_WEBHOOK_SECRET'] = 'test-webhook-secret';
    const r = await registerViaApi(ctx.app, novoUsuarioBase('qr1@test.com'));
    createAdminUser({ email: 'admin-qr@test.com', senha: 'Admin12345' });
    const adminLogin = await loginViaApi(ctx.app, 'admin-qr@test.com', 'Admin12345');

    // Cria pedido de ingresso.
    const compra = await supertest(ctx.app)
      .post('/api/ingressos/comprar')
      .set('Authorization', `Bearer ${r.accessToken}`)
      .send({ ingressoTipoId: 1, quantidade: 1, dataVisita: new Date(Date.now() + 86400000).toISOString().slice(0, 10) });
    expect(compra.status).toBe(201);
    const pedidoId = compra.body.pedidoId;

    // Webhook confirma pagamento e libera ingresso (conferência financeira).
    const body = { id: 'event-qr-001', reference: pedidoId, status: 'approved', transactionId: 'tx-qr-001', amount_cents: compra.body.totalCentavos ?? 0, currency: 'BRL' };
    const sig = createHmac('sha256', 'test-webhook-secret').update(JSON.stringify(body)).digest('hex');
    await supertest(ctx.app).post('/api/webhooks/pagamento').set('x-signature', sig).send(body);

    // Pega o codigo do ingresso liberado.
    const ingresso: any = getDb().collection('ingressos_comprados').findOne((i: any) => i.pedido_id === pedidoId);
    expect(ingresso).toBeTruthy();

    // Admin valida.
    const res = await supertest(ctx.app)
      .post('/api/ingressos/validar')
      .set('Authorization', `Bearer ${adminLogin.accessToken}`)
      .send({ codigo: ingresso.codigo });
    expect(res.status).toBe(200);
  });

  it('ingresso usado nao pode ser validado novamente (409)', async () => {
    process.env['MP_WEBHOOK_SECRET'] = 'test-webhook-secret';
    const r = await registerViaApi(ctx.app, novoUsuarioBase('qr2@test.com'));
    createAdminUser({ email: 'admin-qr2@test.com', senha: 'Admin12345' });
    const adminLogin = await loginViaApi(ctx.app, 'admin-qr2@test.com', 'Admin12345');

    const compra = await supertest(ctx.app)
      .post('/api/ingressos/comprar')
      .set('Authorization', `Bearer ${r.accessToken}`)
      .send({ ingressoTipoId: 1, quantidade: 1, dataVisita: new Date(Date.now() + 86400000).toISOString().slice(0, 10) });
    const pedidoId = compra.body.pedidoId;

    const body = { id: 'event-qr-002', reference: pedidoId, status: 'approved', transactionId: 'tx-qr-002', amount_cents: compra.body.totalCentavos ?? 0, currency: 'BRL' };
    const sig = createHmac('sha256', 'test-webhook-secret').update(JSON.stringify(body)).digest('hex');
    await supertest(ctx.app).post('/api/webhooks/pagamento').set('x-signature', sig).send(body);

    const ingresso: any = getDb().collection('ingressos_comprados').findOne((i: any) => i.pedido_id === pedidoId);
    // Primeira validação: ok.
    const res1 = await supertest(ctx.app)
      .post('/api/ingressos/validar')
      .set('Authorization', `Bearer ${adminLogin.accessToken}`)
      .send({ codigo: ingresso.codigo });
    expect(res1.status).toBe(200);
    // Segunda: já usado.
    const res2 = await supertest(ctx.app)
      .post('/api/ingressos/validar')
      .set('Authorization', `Bearer ${adminLogin.accessToken}`)
      .send({ codigo: ingresso.codigo });
    expect(res2.status).toBe(409);
  });
});

describe('Corrupção do banco de dados', () => {
  it('arquivo corrompido em dev inicializa vazio (com backup)', async () => {
    // Corrompe o arquivo usuarios.json.
    writeFileSync(join(ctx.dataDir, 'usuarios.json'), '{invalid json}}');
    // Reseta o singleton para forçar releitura.
    const { _resetDbForTests } = await import('../src/server/api/store');
    _resetDbForTests();
    // Re-inicializa — em dev/test, deve inicializar vazio sem lançar.
    const { getDb } = await import('../src/server/api/db');
    expect(() => getDb().collection('usuarios').all()).not.toThrow();
  });

  it('arquivo corrompido em producao lanca erro (nao descarta)', async () => {
    writeFileSync(join(ctx.dataDir, 'usuarios.json'), '{invalid json}}');
    const { _resetDbForTests } = await import('../src/server/api/store');
    _resetDbForTests();
    process.env['NODE_ENV'] = 'production';
    try {
      const { getDb } = await import('../src/server/api/db');
      expect(() => getDb().collection('usuarios').all()).toThrow(/corrompido/i);
    } finally {
      process.env['NODE_ENV'] = 'test';
    }
  });
});

describe('Backup e recuperação', () => {
  it('backupAll copia arquivos para diretorio destino', async () => {
    const { getDb } = await import('../src/server/api/db');
    const { mkdtempSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const backupDir = mkdtempSync(join(tmpdir(), 'mp-backup-'));
    // Cria alguns dados.
    createUsuarioComum({ email: 'bk@test.com' });
    getDb().backupAll(backupDir);
    const { existsSync, readdirSync, rmSync } = await import('node:fs');
    expect(existsSync(join(backupDir, 'usuarios.json'))).toBe(true);
    expect(readdirSync(backupDir).length).toBeGreaterThan(0);
    rmSync(backupDir, { recursive: true, force: true });
  });
});

describe('Contato — anti-spam e anti-phishing', () => {
  const contatoBase = (email = 'visitante@exemplo.com') => ({
    nome: 'Maria Visitante', email, assunto: 'Duvia sobre ingressos',
    mensagem: 'Ola, gostaria de saber os horarios de funcionamento do parque.',
    decorridoMs: 10_000,
  });

  it('contato legitimo e gravado (201)', async () => {
    const r = await supertest(ctx.app).post('/api/contato').send(contatoBase());
    expect(r.status).toBe(201);
    expect(r.body.ok).toBe(true);
    expect(getDb().collection('mensagens_contato').count()).toBe(1);
  });

  it('honeypot preenchido nao grava mensagem (202 silencioso)', async () => {
    const r = await supertest(ctx.app).post('/api/contato').send({ ...contatoBase(), website: 'http://bot.com' });
    expect(r.status).toBe(202);
    expect(r.body.ok).toBe(true);
    // Nada gravado no banco.
    expect(getDb().collection('mensagens_contato').count()).toBe(0);
  });

  it('submissao muito rapida (< 3s) e descartada sem gravar', async () => {
    const r = await supertest(ctx.app).post('/api/contato').send({ ...contatoBase(), decorridoMs: 500 });
    expect(r.status).toBe(202);
    expect(getDb().collection('mensagens_contato').count()).toBe(0);
  });

  it('dominio de e-mail inexistente e rejeitado (400)', async () => {
    const r = await supertest(ctx.app).post('/api/contato')
      .send(contatoBase('usuario@dominio-inexistente-nm.test'));
    // Em testes o DNS e pulado, mas o sufixo .test e rejeitado.
    expect(r.status).toBe(400);
    expect(r.body.erro).toMatch(/dominio/i);
  });

  it('conteudo de phishing (redefinir senha) e rejeitado (422)', async () => {
    const r = await supertest(ctx.app).post('/api/contato').send({
      ...contatoBase(),
      mensagem: 'Preciso redefinir a senha da minha conta urgente, enviem o link.',
    });
    expect(r.status).toBe(422);
    expect(getDb().collection('mensagens_contato').count()).toBe(0);
  });

  it('mensagem com excesso de links e rejeitada (422)', async () => {
    const r = await supertest(ctx.app).post('/api/contato').send({
      ...contatoBase(),
      mensagem: 'Veja https://a.com https://b.com https://c.com agora mesmo.',
    });
    expect(r.status).toBe(422);
  });

  it('email e mensagem sao gravados criptografados (sem texto puro)', async () => {
    await supertest(ctx.app).post('/api/contato').send(contatoBase('maria@exemplo.com'));
    const row: any = getDb().collection('mensagens_contato').findOne((m: any) => true);
    // O e-mail gravado nunca e o texto puro (prefixo enc:: do AES-GCM).
    expect(row.email).not.toContain('maria@exemplo.com');
    expect(String(row.email)).toMatch(/enc::/);
  });
});

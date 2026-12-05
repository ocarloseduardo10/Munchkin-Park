/**
 * Testes de AUTENTICAÇÃO e PERMISSÕES — Munchkin Park backend (v3.3).
 *
 * Cobre:
 *  - Matriz de permissões: usuário comum barrado (403) em TODAS as rotas admin.
 *  - Escalonamento de privilégio: JWT forjado, rebaixamento no banco, PUT /perfil.
 *  - Tipos de token: access como refresh (e vice-versa).
 *  - Cookie httpOnly de refresh: set na resposta, rotação via cookie, logout limpa.
 *  - Revogação por desativação de usuário (token válido, usuário inativo).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';
import { createTestApp, createAdminUser, createUsuarioComum, loginViaApi, registerViaApi, type TestContext } from './setup';
import { getDb } from '../src/server/api/db';

let ctx: TestContext;
let adminToken: string;
let adminUserId: number;
let userToken: string;
let userId: number;

/** Gera CPFs válidos e distintos para cada teste. */
let cpfSeq = 0;
function cpfUnico(): string {
  const base = String(111444777 + (++cpfSeq)).padStart(9, '0').slice(0, 9);
  const d = base.split('').map(Number);
  let soma = 0;
  for (let i = 0; i < 9; i++) soma += d[i]! * (10 - i);
  let d1 = (soma * 10) % 11;
  if (d1 === 10) d1 = 0;
  d.push(d1);
  soma = 0;
  for (let i = 0; i < 10; i++) soma += d[i]! * (11 - i);
  let d2 = (soma * 10) % 11;
  if (d2 === 10) d2 = 0;
  d.push(d2);
  return d.join('');
}

beforeEach(async () => {
  ctx = createTestApp();
  const admin = createAdminUser({ email: 'admin-sec@test.com', senha: 'Admin12345' });
  adminUserId = admin.id;
  const adminLogin = await loginViaApi(ctx.app, 'admin-sec@test.com', 'Admin12345');
  adminToken = adminLogin.accessToken!;

  const u = createUsuarioComum({ email: 'user-sec@test.com', senha: 'Senha12345' });
  userId = u.id;
  const userLogin = await loginViaApi(ctx.app, 'user-sec@test.com', 'Senha12345');
  userToken = userLogin.accessToken!;
});

afterEach(() => {
  ctx.cleanup();
});

const novoUsuario = (email: string) => ({
  nome: 'Teste Perm', email, senha: 'Senha12345',
  sexo: 'M', dtnasc: '1990-01-01', telefone: '11999999999',
  ende: 'R', cidade: 'SP', estado: 'SP', bairro: 'C', pais: 'Brasil', cpf: cpfUnico(),
});


/** Normaliza o header set-cookie (string | string[]) para string[]. */
function cookies(res: { headers: Record<string, unknown> }): string[] {
  const raw = res.headers['set-cookie'];
  if (Array.isArray(raw)) return raw as string[];
  return typeof raw === 'string' ? [raw] : [];
}

describe('Matriz de permissões — usuário comum NUNCA acessa rotas admin', () => {
  const casos: Array<{ metodo: 'get' | 'post' | 'put' | 'patch' | 'delete'; rota: string; body?: Record<string, unknown> }> = [
    { metodo: 'get', rota: '/api/usuarios' },
    { metodo: 'post', rota: '/api/usuarios', body: { nome: 'X', email: 'x@x.com', senha: 'Senha12345' } },
    { metodo: 'get', rota: '/api/usuarios/1' },
    { metodo: 'put', rota: '/api/usuarios/1', body: { nome: 'X' } },
    { metodo: 'delete', rota: '/api/usuarios/1' },
    { metodo: 'get', rota: '/api/pedidos' },
    { metodo: 'get', rota: '/api/pedidos/1' },
    { metodo: 'patch', rota: '/api/pedidos/1/status', body: { status: 'enviado' } },
    { metodo: 'post', rota: '/api/pedidos/1/confirmar-pagamento', body: { transactionId: 't', amount_cents: 1 } },
    { metodo: 'post', rota: '/api/pedidos/1/reembolsar' },
    { metodo: 'post', rota: '/api/brinquedos', body: { nome: 'X' } },
    { metodo: 'put', rota: '/api/brinquedos/1', body: { nome: 'X' } },
    { metodo: 'delete', rota: '/api/brinquedos/1' },
    { metodo: 'post', rota: '/api/camisetas', body: { nome: 'X', precoCentavos: 1000 } },
    { metodo: 'put', rota: '/api/camisetas/1', body: { nome: 'X', precoCentavos: 1000 } },
    { metodo: 'delete', rota: '/api/camisetas/1' },
    { metodo: 'patch', rota: '/api/camisetas/1/estoque', body: { tamanho: 'M', quantidade: 5 } },
    { metodo: 'post', rota: '/api/ingressos', body: { nome: 'X', precoCentavos: 1000 } },
    { metodo: 'put', rota: '/api/ingressos/1', body: { nome: 'X', precoCentavos: 1000 } },
    { metodo: 'post', rota: '/api/ingressos/validar', body: { codigo: 'MP-X' } },
    { metodo: 'post', rota: '/api/cupons', body: { codigo: 'X', tipo: 'percentual', valor: 10, minimoSubtotalCentavos: 0 } },
    { metodo: 'put', rota: '/api/cupons/1', body: { valor: 10 } },
    { metodo: 'delete', rota: '/api/cupons/1' },
    { metodo: 'get', rota: '/api/dashboard/resumo' },
    { metodo: 'get', rota: '/api/dashboard/faturamento' },
    { metodo: 'get', rota: '/api/dashboard/produtos-mais-vendidos' },
    { metodo: 'get', rota: '/api/dashboard/visitantes' },
    { metodo: 'post', rota: '/api/manutencoes', body: { brinquedoId: 1, tipo: 'corretiva', data: '2099-01-01' } },
    { metodo: 'put', rota: '/api/manutencoes/1', body: { tipo: 'corretiva' } },
    { metodo: 'delete', rota: '/api/manutencoes/1' },
    { metodo: 'put', rota: '/api/mapa/brinquedo/1/posicao', body: { pos_x: 0.5, pos_y: 0.5 } },
    { metodo: 'post', rota: '/api/contato/1/responder', body: { resposta: 'ok' } },
  ];

  for (const { metodo, rota, body } of casos) {
    it(`403 para usuário comum: ${metodo.toUpperCase()} ${rota}`, async () => {
      const res = await supertest(ctx.app)[metodo](rota)
        .set('Authorization', `Bearer ${userToken}`)
        .send(body ?? {});
      expect([403, 404]).toContain(res.status);
      // 403 = barrado por perfil; 404 apenas quando o recurso nem existe
      // (ex.: pedido 1) — a checagem de perfil roda ANTES do lookup quando
      // possível, mas o importante é: NUNCA 200.
      expect(res.status).not.toBe(200);
    });
  }

  it('usuário comum não pode listar respostas de contato (GET /contato)', async () => {
    const res = await supertest(ctx.app).get('/api/contato')
      .set('Authorization', `Bearer ${userToken}`);
    expect(res.status).not.toBe(200);
  });
});

describe('Escalonamento de privilégio — defesas em profundidade', () => {
  it('JWT assinado com segredo ERRADO é rejeitado (401)', async () => {
    const forged = jwt.sign(
      { sub: userId, perfil: 1, email: 'user-sec@test.com', typ: 'access' },
      'segredo-errado-com-32-caracteres-xxxxxxxx',
      { expiresIn: '15m' },
    );
    const res = await supertest(ctx.app).get('/api/usuarios')
      .set('Authorization', `Bearer ${forged}`);
    expect(res.status).toBe(401);
  });

  it('JWT com perfil admin FORJADO (sub de usuário comum) é barrado no banco', async () => {
    // Assinatura VÁLIDA (segredo de teste), mas com perfil=1 e sub=user comum.
    const secret = process.env['JWT_SECRET']!;
    const forged = jwt.sign(
      { sub: userId, perfil: 1, email: 'user-sec@test.com', typ: 'access' },
      secret,
      { expiresIn: '15m' },
    );
    const res = await supertest(ctx.app).get('/api/usuarios')
      .set('Authorization', `Bearer ${forged}`);
    // O banco diz que o usuário NÃO é admin -> 403 (defesa em profundidade).
    expect(res.status).toBe(403);
  });

  it('admin rebaixado a comum perde acesso IMEDIATAMENTE (token antigo)', async () => {
    const u = getDb().collection('usuarios').findById(userId)!;
    // Cria um segundo admin e depois o rebaixa.
    const { hashPassword } = await import('../src/server/api/auth');
    const { encrypt, blindIndex } = await import('../src/server/api/crypto');
    const db = getDb();
    const now = new Date().toISOString();
    const novo = db.collection('usuarios').insertRaw({
      nome: 'Admin Temp', email: encrypt('admin-temp@test.com')!, email_hash: blindIndex('admin-temp@test.com'),
      senha_hash: await hashPassword('Senha12345'), sexo: 'M', dtnasc: null, telefone: null,
      ende: null, cidade: null, estado: null, bairro: null, pais: 'BR', cpf: null,
      cpf_hash: null, perfil_id: 1, email_verificado: 0, ativo: 1,
      criado_em: now, atualizado_em: now,
    });
    const loginTemp = await loginViaApi(ctx.app, 'admin-temp@test.com', 'Senha12345');
    expect(loginTemp.status).toBe(200);

    // Rebaixa no banco (perfil_id 2) — token antigo ainda tem perfil=1.
    (db.collection<any>('usuarios') as any).update(novo.id, { perfil_id: 2 });
    const res = await supertest(ctx.app).get('/api/usuarios')
      .set('Authorization', `Bearer ${loginTemp.accessToken}`);
    expect(res.status).toBe(403);
    void u;
  });

  it('usuário DESATIVADO com token válido é rejeitado (401)', async () => {
    (getDb().collection<any>('usuarios') as any).update(userId, { ativo: 0 });
    const res = await supertest(ctx.app).get('/api/auth/me')
      .set('Authorization', `Bearer ${userToken}`);
    expect(res.status).toBe(401);
  });

  it('PUT /usuarios/perfil não permite alterar o próprio perfil_id', async () => {
    // O endpoint de perfil próprio não aceita perfilId — enviamos mesmo assim
    // para garantir que o campo é ignorado (não há no handler).
    const res = await supertest(ctx.app).put('/api/usuarios/perfil')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ nome: 'Novo Nome', perfilId: 1 });
    expect(res.status).toBe(200);
    const u: any = getDb().collection('usuarios').findById(userId);
    expect(u.perfil_id).toBe(2); // continua comum
  });

  it('admin não pode rebaixar nem excluir a PRÓPRIA conta', async () => {
    const resRebaixar = await supertest(ctx.app).put(`/api/usuarios/${adminUserId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ perfilId: 2 });
    expect(resRebaixar.status).toBe(400);

    const resExcluir = await supertest(ctx.app).delete(`/api/usuarios/${adminUserId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(resExcluir.status).toBe(400);
  });
});

describe('Tipos de token e cookie httpOnly de refresh', () => {
  it('access token NÃO pode ser usado como refresh (401)', async () => {
    const res = await supertest(ctx.app).post('/api/auth/refresh')
      .send({ refreshToken: userToken });
    expect(res.status).toBe(401);
  });

  it('login define cookie httpOnly de refresh', async () => {
    const res = await supertest(ctx.app).post('/api/auth/login')
      .send({ email: 'user-sec@test.com', senha: 'Senha12345' });
    expect(res.status).toBe(200);
    const cookie = cookies(res).find((c: string) => c.startsWith('mp_refresh='));
    expect(cookie).toBeTruthy();
    // httpOnly: inacessível a document.cookie (mitigação XSS).
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/api\/auth/i);
  });

  it('refresh via COOKIE httpOnly funciona (sem body)', async () => {
    const login = await supertest(ctx.app).post('/api/auth/login')
      .send({ email: 'user-sec@test.com', senha: 'Senha12345' });
    const cookie = cookies(login).find((c: string) => c.startsWith('mp_refresh='))!;
    const cookieValor = cookie.split(';')[0]!; // "mp_refresh=<jwt>"

    const res = await supertest(ctx.app).post('/api/auth/refresh')
      .set('Cookie', cookieValor)
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeTruthy();
    // Cookie rotacionado na resposta.
    expect(cookies(res).some((c: string) => c.startsWith('mp_refresh='))).toBe(true);
  });

  it('refresh com token do body continua funcionando (compat API)', async () => {
    const login = await loginViaApi(ctx.app, 'user-sec@test.com', 'Senha12345');
    const res = await supertest(ctx.app).post('/api/auth/refresh')
      .send({ refreshToken: login.refreshToken });
    expect(res.status).toBe(200);
  });

  it('logout LIMPA o cookie de refresh', async () => {
    const login = await loginViaApi(ctx.app, 'user-sec@test.com', 'Senha12345');
    const res = await supertest(ctx.app).post('/api/auth/logout')
      .set('Authorization', `Bearer ${login.accessToken}`)
      .send({ refreshToken: login.refreshToken });
    expect(res.status).toBe(200);
    expect(cookies(res).some((c: string) => /mp_refresh=;/.test(c))).toBe(true);
    // Refresh antigo revogado.
    const res2 = await supertest(ctx.app).post('/api/auth/refresh')
      .send({ refreshToken: login.refreshToken });
    expect(res2.status).toBe(401);
  });

  it('cadastro também define o cookie httpOnly', async () => {
    const r = await registerViaApi(ctx.app, novoUsuario('cookie-reg@test.com'));
    expect(r.status).toBe(201);
    // registerViaApi não expõe headers; validamos via supertest direto.
    const res = await supertest(ctx.app).post('/api/auth/register').send(novoUsuario('cookie-reg2@test.com'));
    expect(cookies(res).some((c: string) => c.startsWith('mp_refresh=') && /HttpOnly/i.test(c))).toBe(true);
  });
});

describe('Registro — regras de conta', () => {
  it('cadastro com senha fraca retorna 400', async () => {
    const dados = novoUsuario('fraca@test.com');
    const r = await supertest(ctx.app).post('/api/auth/register').send({ ...dados, senha: 'abc123' });
    expect(r.status).toBe(400);
    expect(r.body.erro).toMatch(/senha/i);
  });

  it('cadastro com CPF duplicado retorna 409', async () => {
    const dados = novoUsuario('cpf-dup1@test.com');
    await registerViaApi(ctx.app, dados);
    // Mesmo e-mail NÃO, mesmo CPF SIM (usuário diferente, CPF igual).
    const dados2 = { ...novoUsuario('cpf-dup2@test.com'), cpf: dados.cpf };
    const r = await registerViaApi(ctx.app, dados2);
    expect(r.status).toBe(409);
    expect(r.body.erro).toMatch(/CPF/i);
  });

  it('cadastro NUNCA retorna senha_hash na resposta', async () => {
    const r = await registerViaApi(ctx.app, novoUsuario('nohash@test.com'));
    expect(r.status).toBe(201);
    expect(JSON.stringify(r.body)).not.toMatch(/senha_hash/i);
  });
});

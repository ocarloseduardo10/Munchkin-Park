/**
 * Test setup — monta a API Express em isolamento, com JsonStore em diretório
 * temporário. Cada teste usa um diretório único (resets a cada iteração) para
 * evitar poluição entre testes.
 *
 * Fornece helpers:
 *  - createTestApp(): cria app Express + DB temporário.
 *  - registerAndLogin(): registra um usuário e retorna tokens + cookies.
 *  - createAdmin(): cria um admin via seed e retorna tokens.
 */
import { join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import express from 'express';
import type { Express } from 'express';
import { _resetDbForTests } from '../src/server/api/store';
import { getDb, seedIfEmpty } from '../src/server/api/db';
import { hashPassword } from '../src/server/api/auth';
import { encrypt, blindIndex } from '../src/server/api/crypto';
import { apiRouter } from '../src/server/api/index';

export interface TestContext {
  app: Express;
  dataDir: string;
  cleanup: () => void;
}

/** Cria um app Express + DB temporário para um teste. */
export function createTestApp(): TestContext {
  // Segredos de teste — não usar em produção.
  process.env['JWT_SECRET'] = 'test-jwt-secret-with-at-least-32-characters-aaaaaaaaa';
  process.env['MP_ENCRYPTION_KEY'] = 'test-encryption-key-with-at-least-32-characters-bbb';
  process.env['NODE_ENV'] = 'test';
  process.env['MP_DATA_DIR'] = mkdtempSync(join(tmpdir(), 'mp-test-'));

  // Reset singleton do DB.
  _resetDbForTests();

  const app = express();
  // Captura o raw body (verify) — o webhook valida HMAC sobre os bytes originais.
  app.use(express.json({ limit: '1mb', verify: (req: any, _res, buf: Buffer) => { req.rawBody = buf; } }));
  app.use('/api', apiRouter);

  // Inicializa DB + seed (brinquedos, ingressos, etc.).
  getDb();
  seedIfEmpty();

  const dataDir = process.env['MP_DATA_DIR'];

  const cleanup = () => {
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
    _resetDbForTests();
    delete process.env['MP_DATA_DIR'];
  };

  return { app, dataDir, cleanup };
}

/** Cria um usuário admin no DB (diretamente, sem passar pela API). */
export function createAdminUser(opts: { email?: string; senha?: string } = {}): { id: number; email: string; senha: string } {
  const email = (opts.email ?? 'admin@test.com').toLowerCase();
  const senha = opts.senha ?? 'Admin12345';
  const db = getDb();
  const usuarios = db.collection('usuarios');
  const now = new Date().toISOString();
  const novo = usuarios.insertRaw({
    nome: 'Admin Teste',
    email: encrypt(email)!,
    email_hash: blindIndex(email),
    senha_hash: hashPasswordSync(senha),
    sexo: 'M', dtnasc: null, telefone: null, ende: null, cidade: null,
    estado: null, bairro: null, pais: 'Brasil', cpf: null, cpf_hash: null,
    perfil_id: 1, email_verificado: 1, ativo: 1,
    criado_em: now, atualizado_em: now,
  });
  return { id: novo.id, email, senha };
}

import bcrypt from 'bcryptjs';
function hashPasswordSync(s: string): string {
  return bcrypt.hashSync(s, 4); // cost baixo para testes rápidos
}

/** Cria um usuário comum no DB (diretamente). */
export function createUsuarioComum(opts: { email?: string; senha?: string; cpf?: string; ativo?: number } = {}): { id: number; email: string; senha: string; cpf: string } {
  const email = (opts.email ?? 'user@test.com').toLowerCase();
  const senha = opts.senha ?? 'Senha12345';
  const cpf = opts.cpf ?? '11144477735'; // CPF válido (calculado)
  const ativo = opts.ativo ?? 1;
  const db = getDb();
  const usuarios = db.collection('usuarios');
  const now = new Date().toISOString();
  const novo = usuarios.insertRaw({
    nome: 'Usuario Teste',
    email: encrypt(email)!,
    email_hash: blindIndex(email),
    senha_hash: hashPasswordSync(senha),
    sexo: 'M', dtnasc: encrypt('1990-01-01'), telefone: encrypt('(11)9-9999-9999'),
    ende: encrypt('Rua Teste'), cidade: encrypt('Sao Paulo'), estado: encrypt('SP'),
    bairro: encrypt('Centro'), pais: 'Brasil',
    cpf: encrypt(cpf), cpf_hash: blindIndex(cpf),
    perfil_id: 2, email_verificado: 0, ativo,
    criado_em: now, atualizado_em: now,
  });
  return { id: novo.id, email, senha, cpf };
}

/** Registra um usuário via API e retorna tokens. */
export async function registerViaApi(app: Express, dados: any): Promise<{ status: number; body: any; accessToken?: string; refreshToken?: string }> {
  const supertest = (await import('supertest')).default;
  const res = await supertest(app).post('/api/auth/register').send(dados);
  return {
    status: res.status, body: res.body,
    accessToken: res.body?.accessToken, refreshToken: res.body?.refreshToken,
  };
}

/** Login via API. */
export async function loginViaApi(app: Express, email: string, senha: string): Promise<{ status: number; body: any; accessToken?: string; refreshToken?: string }> {
  const supertest = (await import('supertest')).default;
  const res = await supertest(app).post('/api/auth/login').send({ email, senha });
  return {
    status: res.status, body: res.body,
    accessToken: res.body?.accessToken, refreshToken: res.body?.refreshToken,
  };
}

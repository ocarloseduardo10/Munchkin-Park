#!/usr/bin/env node
/**
 * Script de seed — cria um usuário administrador com senha segura.
 * Uso: MP_ADMIN_PASSWORD=... node scripts/seed.mjs
 *
 * NÃO EXISTE senha padrão/demonstração no código: MP_ADMIN_PASSWORD é
 * OBRIGATÓRIA em TODOS os ambientes (16-20 caracteres, com letras e números).
 * Nunca imprime a senha nem a grave em arquivo versionado.
 *
 * - Senha: bcrypt (hash one-way, cost 12).
 * - E-mail: criptografado (AES-256-GCM) + blind index (HMAC) para login.
 * - Admin não possui CPF/telefone/endereço (campos null).
 *
 * IMPORTANTE: use o MESMO MP_ENCRYPTION_KEY / JWT_SECRET do servidor,
 * senão o admin criado aqui não consegue logar pela API (o blind index
 * do login depende da mesma chave).
 */
import bcrypt from 'bcryptjs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { encrypt, blindIndex } from './crypto.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataDir = process.env['MP_DATA_DIR'] ?? join(__dirname, '..', 'data');
mkdirSync(dataDir, { recursive: true });

const usuariosFile = join(dataDir, 'usuarios.json');

// Carrega usuários existentes
let usuarios = [];
if (existsSync(usuariosFile)) {
  try { usuarios = JSON.parse(readFileSync(usuariosFile, 'utf-8')); } catch { usuarios = []; }
}

const email = process.env['MP_ADMIN_EMAIL'] ?? 'admin@munchkin.com';
// NÃO existe senha padrão: MP_ADMIN_PASSWORD é obrigatória em todos os ambientes.
const senha = process.env['MP_ADMIN_PASSWORD'];
if (!senha) {
  console.error('[seed] FATAL: defina MP_ADMIN_PASSWORD (16-20 caracteres, com letras e numeros) para criar o administrador. Nao existe senha padrao.');
  process.exit(1);
}
if (senha.length < 16 || senha.length > 20 || !/[a-zA-Z]/.test(senha) || !/\d/.test(senha)) {
  console.error('[seed] FATAL: MP_ADMIN_PASSWORD deve ter 16-20 caracteres, com letras e numeros.');
  process.exit(1);
}
const senhaFinal = senha;
const nome = process.env['MP_ADMIN_NAME'] ?? 'Administrador';

const emailNorm = email.trim().toLowerCase();
const emailHash = blindIndex(emailNorm);
// Busca por blind index (mesmo método do login na API).
const exist = usuarios.find((u) => u.email_hash === emailHash);
const hash = bcrypt.hashSync(senhaFinal, 12);
const now = new Date().toISOString();

if (exist) {
  console.log(`Admin "${email}" ja existe. Atualizando senha...`);
  exist.senha_hash = hash;
} else {
  const id = usuarios.length ? Math.max(...usuarios.map((u) => u.id)) + 1 : 1;
  usuarios.push({
    id, nome, email: encrypt(emailNorm), email_hash: emailHash, senha_hash: hash,
    sexo: 'M', dtnasc: null, telefone: null, ende: null, cidade: null,
    estado: null, bairro: null, pais: 'Brasil', cpf: null, cpf_hash: null,
    perfil_id: 1, email_verificado: 0, ativo: 1,
    criado_em: now, atualizado_em: now,
  });
}

// Escrita atômica
const tmp = usuariosFile + '.tmp';
writeFileSync(tmp, JSON.stringify(usuarios, null, 0));
renameSync(tmp, usuariosFile);

console.log('========================================');
console.log('  Administrador criado/atualizado');
console.log('========================================');
console.log(`  E-mail: ${email}`);
console.log('  Senha:  definida (nao exibida).');
console.log('========================================');
console.log('  NUNCA faça commit do diretorio data/.');
console.log('  Use o MESMO MP_ENCRYPTION_KEY/JWT_SECRET');
console.log('  do servidor ao rodar seed + start.');
console.log('========================================');

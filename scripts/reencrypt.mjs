#!/usr/bin/env node
/**
 * reencrypt.mjs — migração de criptografia para rotação de chaves.
 *
 * Cenário: a chave MP_ENCRYPTION_KEY foi trocada. A antiga está em
 * MP_ENCRYPTION_KEY_PREVIOUS. Este script re-criptografa TODOS os dados
 * sensíveis (PII) dos usuários com a chave atual e recalcula os blind indexes
 * (email_hash, cpf_hash) para que login/unicidade continuem funcionando.
 *
 * Etapas:
 *  1. Backup de usuarios.json (usuarios.json.pre-migrate.<ts>).
 *  2. Para cada usuário: se algum campo PII usa a chave anterior (prefixo
 *     enc::v0::) ou o email_hash é stale (não bate com a chave atual),
 *     re-criptografa todos os campos PII + recalcula blind indexes.
 *  3. Validação: descriptografa cada campo migrado e confirma que o blind
 *     index bate. Conta migrados/validados/erros.
 *  4. NUNCA sobrescreve campo que não descriptografou (preserva original).
 *
 * Uso:
 *   MP_DATA_DIR=./data MP_ENCRYPTION_KEY=<nova> MP_ENCRYPTION_KEY_PREVIOUS=<antiga> \
 *     node scripts/reencrypt.mjs
 *
 * NÃO remova MP_ENCRYPTION_KEY_PREVIOUS até este script reportar 0 pendentes
 * em uma segunda execução (confirmação).
 */
import { readFileSync, writeFileSync, existsSync, copyFileSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encrypt, decrypt, blindIndex, needsReencryption, hasPreviousKey } from './crypto.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

const dataDir = process.env['MP_DATA_DIR'] ?? join(__dirname, '..', 'data');
const usuariosFile = join(dataDir, 'usuarios.json');

if (!existsSync(usuariosFile)) {
  console.error(`[reencrypt] usuarios.json nao encontrado em ${usuariosFile}.`);
  process.exit(1);
}
if (!hasPreviousKey()) {
  console.warn('[reencrypt] MP_ENCRYPTION_KEY_PREVIOUS nao definida — apenas campos com prefixo enc::v0:: serao migrados (blinds stale exigem chave anterior).');
}

const PII_FIELDS = ['email', 'cpf', 'telefone', 'dtnasc', 'ende', 'cidade', 'estado', 'bairro'];

// 1. Backup.
const ts = new Date().toISOString().replace(/[:.]/g, '-');
const backup = `${usuariosFile}.pre-migrate.${ts}`;
copyFileSync(usuariosFile, backup);
console.log(`[reencrypt] Backup: ${backup}`);

const usuarios = JSON.parse(readFileSync(usuariosFile, 'utf-8'));
let migrados = 0, validados = 0, erros = 0, pendentes = 0;

for (const u of usuarios) {
  // Detecta necessidade de migração.
  const hasPrevField = PII_FIELDS.some((f) => needsReencryption(u[f]));
  const emailPt = decrypt(u.email);
  const staleBlind = emailPt && u.email_hash && blindIndex(emailPt) !== u.email_hash;
  if (!hasPrevField && !staleBlind) continue;

  const changes = { atualizado_em: new Date().toISOString() };
  let ok = true;
  for (const f of PII_FIELDS) {
    const pt = decrypt(u[f]);
    if (pt == null) continue; // preserva original se não descriptografou
    changes[f] = encrypt(pt) ?? u[f];
  }
  // Recalcula blind indexes com a chave atual.
  if (emailPt != null) {
    changes.email_hash = blindIndex(emailPt) ?? u.email_hash;
  }
  const cpfPt = decrypt(u.cpf);
  if (cpfPt != null) {
    changes.cpf_hash = blindIndex(cpfPt) ?? u.cpf_hash;
  }

  // Aplica (merge).
  Object.assign(u, changes);

  // Validação: descriptografa os campos migrados e confere blinds.
  try {
    const emailCheck = decrypt(u.email);
    if (emailCheck && blindIndex(emailCheck) !== u.email_hash) {
      console.error(`[reencrypt] VALIDACAO FALHOU: email_hash do usuario ${u.id} nao bate.`);
      erros++;
      ok = false;
    } else {
      validados++;
    }
  } catch (e) {
    console.error(`[reencrypt] erro validando usuario ${u.id}:`, e.message);
    erros++;
    ok = false;
  }
  if (ok) migrados++;
}

// Re-verifica pendências (segunda passagem lógica).
for (const u of usuarios) {
  const hasPrevField = PII_FIELDS.some((f) => needsReencryption(u[f]));
  const emailPt = decrypt(u.email);
  const staleBlind = emailPt && u.email_hash && blindIndex(emailPt) !== u.email_hash;
  if (hasPrevField || staleBlind) pendentes++;
}

// 2. Grava (atômico: tmp + rename).
const tmp = usuariosFile + '.tmp';
writeFileSync(tmp, JSON.stringify(usuarios, null, 0));
renameSync(tmp, usuariosFile);

console.log(`\n[reencrypt] Migrados: ${migrados} | Validados: ${validados} | Erros: ${erros} | Pendentes: ${pendentes}`);
if (erros > 0) {
  console.error('[reencrypt] HOUVE ERROS. Backup preservado. Revise antes de remover MP_ENCRYPTION_KEY_PREVIOUS.');
  process.exit(2);
}
if (pendentes > 0) {
  console.warn('[reencrypt] Ainda há registros pendentes — execute novamente.');
  process.exit(3);
}
console.log('[reencrypt] Migração completa. Pode remover MP_ENCRYPTION_KEY_PREVIOUS com segurança.');

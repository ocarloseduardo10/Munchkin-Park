/**
 * Crypto migration — re-criptografia lazy + rotação de blind indexes.
 *
 * Resolve a lacuna entre a documentação (lazy re-encryption) e o comportamento
 * real: antes, decrypt() lia com a chave anterior mas NUNCA regravava com a
 * atual. Agora, ao acessar um registro com dados da chave anterior (prefixo
 * `enc::v0::`) ou com blind index da chave anterior, o registro é migrado lazy:
 *  1. Descriptografa cada campo PII (com chave anterior, se necessário).
 *  2. Re-criptografa com a chave atual (AES-256-GCM, novo IV).
 *  3. Recalcula email_hash/cpf_hash com a chave atual (HMAC).
 *  4. Grava o registro atualizado.
 *
 * Login durante a rotação: se o lookup por blindIndex(email) (chave atual)
 * falhar, tenta blindIndexPrevious(email). Se encontrar, migra o registro e
 * prossegue — sem interromper o login do usuário durante a rotação.
 *
 * NUNCA transforma falha de descriptografia em perda silenciosa: se um campo
 * não descriptografar, é preservado (não sobrescrito com null).
 */
import { getDb } from './db';
import { UsuarioRow } from './db';
import {
  decrypt, encrypt, blindIndex, blindIndexPrevious, needsReencryption, hasPreviousKey,
} from './crypto';

/** True se o registro precisa de migração (campo com chave anterior ou blind index stale). */
export function userNeedsMigration(u: UsuarioRow): boolean {
  // Campo criptografado com chave anterior.
  if (needsReencryption(u.email) || needsReencryption(u.cpf) || needsReencryption(u.telefone) ||
      needsReencryption(u.dtnasc) || needsReencryption(u.ende) || needsReencryption(u.cidade) ||
      needsReencryption(u.estado) || needsReencryption(u.bairro)) {
    return true;
  }
  // Blind index da chave anterior: email_hash não bate com chave atual.
  const emailPt = decrypt(u.email);
  if (emailPt && u.email_hash && blindIndex(emailPt) !== u.email_hash) {
    return true;
  }
  return false;
}

/**
 * Migra um usuário: re-criptografa PII com a chave atual + recalcula blind
 * indexes. Idempotente (re-executar não causa dano — re-encrypta com novo IV,
 * mesmo plaintext). Retorna true se migrado, false se não precisava/falhou.
 * NUNCA lança — falhas são logadas e não interrompem o fluxo do usuário.
 */
export function migrateUserIfNeeded(u: UsuarioRow): boolean {
  if (!userNeedsMigration(u)) return false;
  try {
    const emailPt = decrypt(u.email);
    const cpfPt = decrypt(u.cpf);
    const telPt = decrypt(u.telefone);
    const dtnascPt = decrypt(u.dtnasc);
    const endePt = decrypt(u.ende);
    const cidadePt = decrypt(u.cidade);
    const estadoPt = decrypt(u.estado);
    const bairroPt = decrypt(u.bairro);

    // Re-criptografa apenas campos que descriptografaram com sucesso.
    // Preserva o original se decrypt retornou null (corrompido) — não perde dado.
    const changes: Partial<UsuarioRow> = { atualizado_em: new Date().toISOString() };
    if (emailPt != null) {
      changes.email = encrypt(emailPt) ?? u.email;
      changes.email_hash = blindIndex(emailPt) ?? u.email_hash;
    }
    if (cpfPt != null) {
      changes.cpf = encrypt(cpfPt) ?? u.cpf;
      changes.cpf_hash = blindIndex(cpfPt) ?? u.cpf_hash;
    }
    if (telPt != null) changes.telefone = encrypt(telPt) ?? u.telefone;
    if (dtnascPt != null) changes.dtnasc = encrypt(dtnascPt) ?? u.dtnasc;
    if (endePt != null) changes.ende = encrypt(endePt) ?? u.ende;
    if (cidadePt != null) changes.cidade = encrypt(cidadePt) ?? u.cidade;
    if (estadoPt != null) changes.estado = encrypt(estadoPt) ?? u.estado;
    if (bairroPt != null) changes.bairro = encrypt(bairroPt) ?? u.bairro;

    getDb().collection<UsuarioRow>('usuarios').update(u.id, changes);
    return true;
  } catch (e) {
    console.error('[crypto-migration] falha ao migrar usuario', u.id, e instanceof Error ? e.message : e);
    return false;
  }
}

/**
 * Localiza um usuário por e-mail usando a chave anterior ( durante rotação).
 * Retorna o usuário se encontrado via blindIndexPrevious, ou null.
 */
export function findUserByPreviousEmailIndex(email: string): UsuarioRow | null {
  if (!hasPreviousKey()) return null;
  const prevHash = blindIndexPrevious(email.trim().toLowerCase());
  if (!prevHash) return null;
  return getDb().collection<UsuarioRow>('usuarios').findOne((u) => u.email_hash === prevHash) ?? null;
}

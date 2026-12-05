/**
 * Crypto (ESM) — versão JS fiel do src/server/api/crypto.ts para scripts standalone.
 * ALGORITMO, CONSTANTES E COMPORTAMENTO DEVEM SER IDÊNTICOS ao crypto.ts para
 * compatibilidade (seed.mjs cria admin que loga pela API; reencrypt.mjs migra).
 *
 * Inclui: encrypt/decrypt (AES-256-GCM), blindIndex/blindIndexPrevious (HMAC),
 * needsReencryption, rotação via MP_ENCRYPTION_KEY_PREVIOUS.
 */
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
  createHmac,
} from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const ENC_SALT = 'munchkin-park-encryption-salt-v1';
const HMAC_SALT = 'munchkin-park-hmac-salt-v1';
const PREFIX = 'enc::';
const PREFIX_PREV = 'enc::v0::';

function getSecretCurrent() {
  const v = process.env['MP_ENCRYPTION_KEY'];
  if (!v) {
    if (process.env['NODE_ENV'] === 'production') {
      throw new Error('[crypto.mjs] FATAL: MP_ENCRYPTION_KEY nao definido em producao.');
    }
    console.warn('[crypto.mjs] AVISO: MP_ENCRYPTION_KEY ausente — usando chave efemera.');
    return randomBytes(32).toString('hex');
  }
  return v;
}

function getSecretPrevious() {
  const v = process.env['MP_ENCRYPTION_KEY_PREVIOUS'];
  return v && v.length >= 32 ? v : null;
}

let _encKey, _hmacKey, _encKeyPrev, _hmacKeyPrev;
function encKey() {
  return (_encKey ??= scryptSync(getSecretCurrent(), ENC_SALT, 32));
}
function hmacKey() {
  return (_hmacKey ??= scryptSync(getSecretCurrent(), HMAC_SALT, 32));
}
function encKeyPrevious() {
  const prev = getSecretPrevious();
  if (!prev) return null;
  return (_encKeyPrev ??= scryptSync(prev, ENC_SALT, 32));
}
function hmacKeyPrevious() {
  const prev = getSecretPrevious();
  if (!prev) return null;
  return (_hmacKeyPrev ??= scryptSync(prev, HMAC_SALT, 32));
}

/** Criptografa com AES-256-GCM (chave atual). Null/vazio → null. */
export function encrypt(plaintext) {
  if (plaintext == null || plaintext === '') return null;
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, encKey(), iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX + iv.toString('base64') + ':' + tag.toString('base64') + ':' + ct.toString('base64');
}

/** Descriptografa. Texto puro (sem prefixo) → retornado. Fallback para chave
 *  anterior se a atual falhar (rotação). Chave errada/corrompido → null. */
export function decrypt(data) {
  if (data == null || data === '') return null;
  if (typeof data !== 'string') return null;
  if (!data.startsWith(PREFIX) && !data.startsWith(PREFIX_PREV)) return data;
  if (data.startsWith(PREFIX_PREV)) {
    return decryptWith(data.slice(PREFIX_PREV.length), encKeyPrevious());
  }
  // Prefixo atual: tenta chave atual; se falhar e houver anterior, fallback.
  const pt = decryptWith(data.slice(PREFIX.length), encKey());
  if (pt !== null) return pt;
  const prevKey = encKeyPrevious();
  if (prevKey) return decryptWith(data.slice(PREFIX.length), prevKey);
  return null;
}

function decryptWith(payload, key) {
  if (!key) return null;
  const parts = payload.split(':');
  if (parts.length !== 3) return null;
  const [ivB64, tagB64, ctB64] = parts;
  try {
    const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const pt = Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]);
    return pt.toString('utf8');
  } catch {
    return null;
  }
}

/** True se o valor precisa de re-criptografia (dado da chave anterior durante rotação). */
export function needsReencryption(data) {
  if (typeof data !== 'string' || data === '') return false;
  if (data.startsWith(PREFIX_PREV)) return true;
  if (data.startsWith(PREFIX)) {
    return decryptWith(data.slice(PREFIX.length), encKey()) === null;
  }
  return false;
}

/** Índice cego (HMAC-SHA256, chave atual). */
export function blindIndex(value) {
  if (value == null || value === '') return null;
  return createHmac('sha256', hmacKey()).update(value).digest('hex');
}

/** Índice cego com chave anterior (rotação). null se não houver chave anterior. */
export function blindIndexPrevious(value) {
  if (value == null || value === '') return null;
  const prevKey = hmacKeyPrevious();
  if (!prevKey) return null;
  return createHmac('sha256', prevKey).update(value).digest('hex');
}

/** True se a chave anterior está configurada. */
export function hasPreviousKey() {
  return getSecretPrevious() !== null;
}

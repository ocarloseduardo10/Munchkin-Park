/**
 * Crypto — criptografia em repouso para dados sensíveis (PII / LGPD).
 *
 * Estratégia de duas camadas:
 *
 * 1. Senhas -> bcrypt (hash one-way, cost 12) em auth.ts.
 *    NUNCA reversível. Mais seguro que criptografia para senhas.
 *
 * 2. Dados sensíveis (CPF, telefone, endereço, data de nascimento, e-mail)
 *    -> AES-256-GCM (simétrico, autenticado, IV aleatório por registro).
 *    O ciphertext é diferente a cada gravação mesmo para o mesmo texto.
 *
 * 3. Índices cegos (blind indexes) -> HMAC-SHA256 (determinístico).
 *    Permite buscar por e-mail/CPF (login, unicidade) SEM armazená-los
 *    em texto puro. O HMAC não revela o valor original.
 *
 * 4. Rotação de chaves: suportada via MP_ENCRYPTION_KEY_PREVIOUS. Em repouso,
 *    o prefixo `enc::v1::` marca a versão da chave. Se a chave mudar, valores
 *    com prefixo antigo são lidos com a chave anterior e reescritos com a nova
 *    (lazy re-encryption). Sem o prefixo (texto puro legado), é compatível.
 *
 * Em produção, MP_ENCRYPTION_KEY (>=32 chars) é OBRIGATÓRIO. Não há fallback
 * para chave fixa — o servidor falha a inicialização.
 *
 * IMPORTANTE: a chave NAO deve mudar após dados serem gravados sem planejar
 * a rotação via MP_ENCRYPTION_KEY_PREVIOUS (caso contrário, dados criptografados
 * tornam-se indecifráveis e logins por e-mail deixam de funcionar).
 */
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
  createHmac,
} from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // GCM padrão (96 bits)
const ENC_SALT = 'munchkin-park-encryption-salt-v1';
const HMAC_SALT = 'munchkin-park-hmac-salt-v1';
const PREFIX = 'enc::';        // marca valores criptografados atuais (v1)
const PREFIX_PREV = 'enc::v0::'; // marca valores criptografados com chave anterior (rotação)

let _encKey: Buffer | null = null;
let _hmacKey: Buffer | null = null;
let _encKeyPrev: Buffer | null = null;
let _hmacKeyPrev: Buffer | null = null;
let _warned = false;

/** Lê a chave atual — falha em produção se ausente. */
function getSecretCurrent(): string {
  const v = process.env['MP_ENCRYPTION_KEY'];
  if (!v) {
    if (process.env['NODE_ENV'] === 'production') {
      throw new Error(
        '[crypto] FATAL: MP_ENCRYPTION_KEY nao definido em producao. ' +
        'Defina uma chave de 64+ caracteres aleatorios antes de iniciar o servidor.',
      );
    }
    if (!_warned) {
      console.warn(
        '[crypto] AVISO: MP_ENCRYPTION_KEY nao definido — usando chave efemera. ' +
          'Dados criptografados NAO sobreviverao a reinicios. Defina MP_ENCRYPTION_KEY em producao!',
      );
      _warned = true;
    }
    // Em dev apenas: chave efemera aleatoria (NUNCA fixa no código).
    return randomBytes(32).toString('hex');
  }
  if (v.length < 32 && process.env['NODE_ENV'] === 'production') {
    throw new Error('[crypto] FATAL: MP_ENCRYPTION_KEY deve ter no minimo 32 caracteres em producao.');
  }
  if (v.length < 32) {
    console.warn('[crypto] AVISO: MP_ENCRYPTION_KEY com menos de 32 caracteres — inseguro.');
  }
  return v;
}

/** Lê a chave anterior (para rotação) — opcional. */
function getSecretPrevious(): string | null {
  const v = process.env['MP_ENCRYPTION_KEY_PREVIOUS'];
  return v && v.length >= 32 ? v : null;
}

function encKey(): Buffer {
  if (!_encKey) _encKey = scryptSync(getSecretCurrent(), ENC_SALT, 32);
  return _encKey;
}

function hmacKey(): Buffer {
  if (!_hmacKey) _hmacKey = scryptSync(getSecretCurrent(), HMAC_SALT, 32);
  return _hmacKey;
}

function hmacKeyPrevious(): Buffer | null {
  if (_hmacKeyPrev !== null) return _hmacKeyPrev || null;
  const prev = getSecretPrevious();
  if (!prev) {
    _hmacKeyPrev = null as unknown as Buffer;
    return null;
  }
  _hmacKeyPrev = scryptSync(prev, HMAC_SALT, 32);
  return _hmacKeyPrev;
}

function encKeyPrevious(): Buffer | null {
  if (_encKeyPrev !== null) return _encKeyPrev || null;
  const prev = getSecretPrevious();
  if (!prev) {
    _encKeyPrev = null as unknown as Buffer;
    return null;
  }
  _encKeyPrev = scryptSync(prev, ENC_SALT, 32);
  return _encKeyPrev;
}

/**
 * Criptografa um texto com AES-256-GCM (chave atual).
 * Retorna string prefixada `enc::iv:tag:ciphertext` (base64).
 * Null/vazio -> null (preserva ausência de dado).
 */
export function encrypt(plaintext: string | null | undefined): string | null {
  if (plaintext == null || plaintext === '') return null;
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, encKey(), iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX + iv.toString('base64') + ':' + tag.toString('base64') + ':' + ct.toString('base64');
}

/**
 * Descriptografa um valor criptografado.
 *  - Null -> null.
 *  - Texto puro (sem prefixo `enc::`) -> retornado como está (compatibilidade).
 *  - Prefixo atual (`enc::`) -> tenta chave atual; se falhar (dado da chave
 *    anterior durante rotação) e houver chave anterior, tenta-a (fallback).
 *  - Prefixo anterior explícito (`enc::v0::`) -> descriptografa com chave anterior.
 *  - Chave errada / dado corrompido -> null (não lança).
 *
 * O fallback é essencial para a rotação: dados antigos criptografados com a
 * chave anterior continuam legíveis até serem migrados (lazy re-encryption).
 */
export function decrypt(data: string | null | undefined): string | null {
  if (data == null || data === '') return null;
  if (typeof data !== 'string') return null;
  // Texto puro legado (compatibilidade com registros não criptografados).
  if (!data.startsWith(PREFIX) && !data.startsWith(PREFIX_PREV)) return data;

  // Tenta primeiro a chave marcada pelo prefixo.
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

/** Tenta descriptografar o payload (iv:tag:ct) com a chave dada. null se falhar. */
function decryptWith(payload: string, key: Buffer | null): string | null {
  if (!key) return null;
  const parts = payload.split(':');
  if (parts.length !== 3) return null;
  const [ivB64, tagB64, ctB64] = parts;
  try {
    const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const pt = Buffer.concat([
      decipher.update(Buffer.from(ctB64, 'base64')),
      decipher.final(),
    ]);
    return pt.toString('utf8');
  } catch {
    return null; // chave incorreta ou dado adulterado
  }
}

/**
 * Verifica se um valor precisa de re-criptografia (lazy migration):
 *  - Prefixo anterior explícito (`enc::v0::`) -> true.
 *  - Prefixo atual (`enc::`) que NÃO descriptografa com a chave atual (dado da
 *    chave anterior durante rotação) -> true.
 *  - Demais (texto puro, ou cifra válida com a chave atual) -> false.
 */
export function needsReencryption(data: string | null | undefined): boolean {
  if (typeof data !== 'string' || data === '') return false;
  if (data.startsWith(PREFIX_PREV)) return true;
  if (data.startsWith(PREFIX)) {
    // Cifra marcada como atual: se não decifra com a chave atual, é dado antigo.
    return decryptWith(data.slice(PREFIX.length), encKey()) === null;
  }
  return false;
}

/**
 * Índice cego (blind index) — HMAC-SHA256 determinístico.
 * Permite busca/unicidade por e-mail ou CPF sem armazenar o valor em texto puro.
 * Não é reversível e não revela o conteúdo (apenas permite comparação exata).
 *
 * IMPORTANTE: usa a chave atual (não a anterior). Em rotação de chave, é
 * necessário recalcular todos os blind indexes (script de migração).
 */
export function blindIndex(value: string | null | undefined): string | null {
  if (value == null || value === '') return null;
  return createHmac('sha256', hmacKey()).update(value).digest('hex');
}

/**
 * Índice cego com a chave ANTERIOR (rotação). Permite localizar registros cujo
 * blind index ainda foi computado com a chave antiga, para migrá-los lazy.
 * Retorna null se MP_ENCRYPTION_KEY_PREVIOUS não estiver definida.
 */
export function blindIndexPrevious(value: string | null | undefined): string | null {
  if (value == null || value === '') return null;
  const prevKey = hmacKeyPrevious();
  if (!prevKey) return null;
  return createHmac('sha256', prevKey).update(value).digest('hex');
}

/** True se a chave anterior está configurada (rotação ativa). */
export function hasPreviousKey(): boolean {
  return getSecretPrevious() !== null;
}

/**
 * Recriptografa um texto (já descriptografado) com a chave atual.
 * Usado na migração lazy: decrypt(valor_antigo) -> reencrypt(plaintext) -> grava.
 * Retorna null se plaintext for null/vazio.
 */
export function reencrypt(plaintext: string | null | undefined): string | null {
  return encrypt(plaintext);
}

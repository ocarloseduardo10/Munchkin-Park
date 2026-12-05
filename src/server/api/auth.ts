/**
 * Auth — bcrypt (hash de senhas) + JWT (sessões stateless).
 *
 * Melhorias v3.1 (auditoria):
 *  - Access token e refresh token têm `typ` distintos (typ:"access" | "refresh").
 *  - verifyAccessToken / verifyRefreshToken validam o tipo — refresh token NÃO
 *    pode ser usado como Bearer em rotas protegidas.
 *  - Refresh tokens são registrados em `sessoes` (jti + sub) e podem ser
 *    revogados individualmente ou por usuário (logout_all).
 *  - Rotação de refresh token: cada /refresh emite um novo refresh e revoga o
 *    anterior (detecção de reutilização -> revoga toda a cadeia).
 *  - Em produção, JWT_SECRET e MP_ENCRYPTION_KEY são OBRIGATÓRIOS e fortes.
 *
 * Senhas NUNCA são armazenadas em texto puro (bcrypt cost 12, one-way).
 */
import bcrypt from 'bcryptjs';
import jwt, { JwtPayload } from 'jsonwebtoken';
import { randomBytes } from 'node:crypto';
import { getDb } from './db';
import { SessaoRow } from './db';

/* ============================ Secrets (fail-fast em produção) ============================ */
let _cachedJwtSecret: string | null = null;

function readSecret(name: string): string {
  if (name === 'JWT_SECRET' && _cachedJwtSecret !== null) return _cachedJwtSecret;
  const v = process.env[name];
  if (!v) {
    if (process.env['NODE_ENV'] === 'production') {
      throw new Error(
        `[auth] FATAL: ${name} nao definido em producao. Defina ${name} (64+ caracteres aleatorios) antes de iniciar o servidor.`,
      );
    }
    // dev: segredo efemero (cacheado por processo — sessoes sobrevivem a um mesmo processo).
    if (!_devSecretWarned) {
      console.warn(`[auth] AVISO: ${name} nao definido — usando segredo efemero. Defina em producao!`);
      _devSecretWarned = true;
    }
    const generated = randomBytes(32).toString('hex');
    if (name === 'JWT_SECRET') _cachedJwtSecret = generated;
    return generated;
  }
  if (v.length < 32) {
    if (process.env['NODE_ENV'] === 'production') {
      throw new Error(`[auth] FATAL: ${name} deve ter no minimo 32 caracteres em producao.`);
    }
    console.warn(`[auth] AVISO: ${name} com menos de 32 caracteres — inseguro para producao.`);
  }
  if (name === 'JWT_SECRET') _cachedJwtSecret = v;
  return v;
}

let _devSecretWarned = false;

function getJwtSecret(): string {
  return readSecret('JWT_SECRET');
}

/* ============================ TTLs ============================ */
const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL_DAYS = 7;
const REFRESH_TOKEN_TTL_SEC = REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60;

/* ============================ Hash de senha ============================ */
/** Hash de senha com bcrypt (cost factor 12). */
export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 12);
}

/** Verifica senha contra hash bcrypt (timing-safe). */
export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/* ============================ JWT payload ============================ */
// Nota: JwtPayload (jsonwebtoken) tem `sub?: string`, mas usamos number.
// Estendemos sem conflito redeclarando apenas os campos que precisamos.
export interface JwtPayloadTyped {
  sub: number;       // usuario.id
  perfil: number;    // 1=Admin, 2=Usuario
  email: string;
  typ: 'access' | 'refresh';
  jti?: string;      // ID da sessão (refresh token)
}

/* ============================ Sessões (refresh token store) ============================ */
function sessoesCol() {
  return getDb().collection<SessaoRow>('sessoes');
}

/** Cria uma nova sessão persistida (vinculada a um refresh token). */
function createSession(usuarioId: number, jti: string, ip: string | null, userAgent: string | null): void {
  const now = new Date();
  const exp = new Date(now.getTime() + REFRESH_TOKEN_TTL_SEC * 1000);
  sessoesCol().insertRaw({
    jti, usuario_id: usuarioId,
    ip: ip ?? null, user_agent: userAgent ?? null,
    status: 'ativa',
    criado_em: now.toISOString(),
    expira_em: exp.toISOString(),
    revogada_em: null,
    // Detecção de reuso: marcada quando o refresh token é usado após ser rotacionado.
    reusada_em: null,
  });
}

/** Verifica se a sessão existe, está ativa e não expirou. */
function isSessionValid(jti: string, usuarioId: number): boolean {
  const s = sessoesCol().findOne((x) => x.jti === jti);
  if (!s) return false;
  if (s.usuario_id !== usuarioId) return false;
  if (s.status !== 'ativa') return false;
  if (new Date(s.expira_em).getTime() < Date.now()) return false;
  return true;
}

/** Marca a sessão como revogada (logout deste token). */
function revokeSession(jti: string): void {
  sessoesCol().updateWhere((x) => x.jti === jti, {
    status: 'revogada',
    revogada_em: new Date().toISOString(),
  } as Partial<SessaoRow>);
}

/** Revoga TODAS as sessões de um usuário (logout em todos os dispositivos). */
export function revokeAllUserSessions(usuarioId: number): void {
  sessoesCol().updateWhere((x) => x.usuario_id === usuarioId && x.status === 'ativa', {
    status: 'revogada',
    revogada_em: new Date().toISOString(),
  } as Partial<SessaoRow>);
}

/**
 * Revoga TODA a cadeia de sessões de um usuário — disparada quando o refresh
 * token já rotacionado é reapresentado (reuso). Marca `reusada_em` para auditoria.
 */
function revokeUserChain(usuarioId: number): void {
  sessoesCol().updateWhere((x) => x.usuario_id === usuarioId, {
    status: 'revogada',
    revogada_em: new Date().toISOString(),
    reusada_em: new Date().toISOString(),
  } as Partial<SessaoRow>);
}

/* ============================ Emissão de tokens ============================ */
/** Gera access token (curta duração, typ:"access"). */
export function signAccessToken(payload: Omit<JwtPayloadTyped, 'typ' | 'jti'>): string {
  const full: JwtPayloadTyped = { ...payload, typ: 'access' };
  return jwt.sign(full, getJwtSecret(), { expiresIn: ACCESS_TOKEN_TTL });
}

/** Gera refresh token (longa duração, typ:"refresh") + registra a sessão. */
export function signRefreshToken(
  payload: Omit<JwtPayloadTyped, 'typ' | 'jti'>,
  ip: string | null = null,
  userAgent: string | null = null,
): string {
  const jti = randomBytes(16).toString('hex');
  const full: JwtPayloadTyped = { ...payload, typ: 'refresh', jti };
  const token = jwt.sign(full, getJwtSecret(), { expiresIn: `${REFRESH_TOKEN_TTL_DAYS}d` });
  createSession(payload.sub, jti, ip, userAgent);
  return token;
}

/* ============================ Verificação com tipo ============================ */
/** Verifica e decodifica um ACCESS token. Lança se inválido/expirado/tipo errado. */
export function verifyAccessToken(token: string): JwtPayloadTyped {
  const p = jwt.verify(token, getJwtSecret()) as unknown as JwtPayloadTyped;
  if (p.typ !== 'access') {
    throw new Error('Token type mismatch: expected access token.');
  }
  return p;
}

/**
 * Verifica assinatura, expiração e tipo (refresh) do token — SEM checar o
 * estado da sessão. Usada por rotateRefreshToken, que precisa examinar o
 * estado da sessão explicitamente (para detectar reuso de token rotacionado
 * ANTES de rejeitá-lo genericamente).
 */
function verifyRefreshTokenSignature(token: string): JwtPayloadTyped {
  const p = jwt.verify(token, getJwtSecret()) as unknown as JwtPayloadTyped;
  if (p.typ !== 'refresh') {
    throw new Error('Token type mismatch: expected refresh token.');
  }
  if (!p.jti) {
    throw new Error('Refresh token sem jti.');
  }
  return p;
}

/** Verifica e decodifica um REFRESH token (valida sessão ativa). Lança se inválido/expirado/tipo errado. */
export function verifyRefreshToken(token: string): JwtPayloadTyped {
  const p = verifyRefreshTokenSignature(token);
  // jti garantido presente por verifyRefreshTokenSignature (lança se ausente).
  if (!isSessionValid(p.jti!, p.sub)) {
    throw new Error('Sessao revogada ou expirada.');
  }
  return p;
}

/**
 * Rotação de refresh token com detecção de reuso:
 *  1. Valida assinatura/expiração/tipo do refresh (sem checar sessão ainda).
 *  2. Examina o estado da sessão EXPLICITAMENTE:
 *     - status 'rotacionada' -> REUSO: o token já foi rotacionado antes.
 *       Revoga TODA a cadeia de sessões do usuário e lança.
 *     - status 'revogada'    -> sessão revogada (logout). Lança.
 *     - status 'ativa' + não expirada -> válida, prossegue.
 *  3. Marca o jti atual como 'rotacionada' (próximo uso do token antigo
 *     cairá no caso de reuso acima).
 *  4. Emite novo access + novo refresh (nova sessão, novo jti).
 *
 * A ordem é crítica: o estado 'rotacionada' DEVE ser tratado antes da rejeição
 * genérica, senão a revogação da cadeia nunca é disparada.
 */
export function rotateRefreshToken(
  refreshToken: string,
  ip: string | null = null,
  userAgent: string | null = null,
): { accessToken: string; refreshToken: string } {
  // 1. Assinatura/expiração/tipo (sem checar sessão).
  const p = verifyRefreshTokenSignature(refreshToken);

  // 2. Examina estado da sessão explicitamente.
  const s = sessoesCol().findOne((x) => x.jti === p.jti);
  if (!s) {
    // jti não existe no store → token forjado ou sessão expurgada.
    throw new Error('Sessao invalida.');
  }
  if (s.usuario_id !== p.sub) {
    throw new Error('Sessao nao pertence ao usuario.');
  }
  if (new Date(s.expira_em).getTime() < Date.now()) {
    throw new Error('Sessao expirada.');
  }
  if (s.status === 'rotacionada') {
    // REUSO detectado — revoga toda a cadeia e lança.
    revokeUserChain(p.sub);
    throw new Error('Reuso de refresh token detectado. Todas as sessoes foram revogadas.');
  }
  if (s.status === 'revogada') {
    throw new Error('Sessao revogada.');
  }
  if (s.status !== 'ativa') {
    throw new Error('Sessao invalida.');
  }

  // 3. Marca o jti atual como rotacionado (próximo uso = reuso).
  sessoesCol().updateWhere((x) => x.jti === p.jti, {
    status: 'rotacionada',
    revogada_em: new Date().toISOString(),
  } as Partial<SessaoRow>);

  // 4. Emite novo access + novo refresh (nova sessão).
  const payload = { sub: p.sub, perfil: p.perfil, email: p.email };
  return {
    accessToken: signAccessToken(payload),
    refreshToken: signRefreshToken(payload, ip, userAgent),
  };
}

/** Revoga explicitamente um refresh token (logout deste dispositivo). */
export function revokeRefreshToken(token: string): void {
  try {
    const p = jwt.verify(token, getJwtSecret()) as unknown as JwtPayloadTyped;
    if (p.typ === 'refresh' && p.jti) revokeSession(p.jti);
  } catch {
    // Token inválido/expirado — nada a revogar.
  }
}

/** Gera um código de ingresso único (para QR Code). */
export function generateTicketCode(): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rnd = randomBytes(4).toString('hex').toUpperCase();
  return `MP-${ts}-${rnd}`;
}

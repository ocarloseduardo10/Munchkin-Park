/**
 * Auth routes — register, login, me, refresh, logout.
 * - Senhas: bcrypt hash (one-way, cost 12).
 * - PII (email, CPF, telefone, endereço, dtnasc): AES-256-GCM em repouso.
 * - Login/unicidade: blind index (HMAC) — sem texto puro no banco.
 * - Refresh token: rotação + revogação + detecção de reuso.
 * NUNCA retorna senha_hash.
 */
import { Router, Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { getDb } from '../db';
import { UsuarioRow } from '../db';
import {
  hashPassword, verifyPassword,
  signAccessToken, signRefreshToken,
  rotateRefreshToken, revokeRefreshToken, revokeAllUserSessions,
} from '../auth';
import { encrypt, decrypt, blindIndex } from '../crypto';
import { migrateUserIfNeeded, findUserByPreviousEmailIndex } from '../crypto-migration';
import { validarCPF, validarTelefone, formatarTelefone, validarSenha, validarEmail, validarDataNasc, sanitizar } from '../validation';
import { auditLog, AuthRequest, requireAuth } from '../middleware';

export const authRouter = Router();

const isTest = process.env['NODE_ENV'] === 'test';

const authLimiter = isTest
  ? (_req: Request, _res: Response, next: NextFunction) => { next(); }
  : rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 10,
      standardHeaders: true,
      legacyHeaders: false,
      message: { erro: 'Muitas tentativas. Tente novamente em 15 minutos.' },
    });

const now = () => new Date().toISOString();

function getUserAgent(req: Request): string | null {
  const ua = req.headers['user-agent'];
  return ua ? ua.slice(0, 200) : null;
}

/* ============================ Refresh token em cookie httpOnly ============================
 * v3.3: o refresh token (7 dias) também é entregue em cookie httpOnly +
 * SameSite=Strict (inacessível a JavaScript — mitiga roubo por XSS). O token
 * no corpo da resposta é mantido para compatibilidade de clientes API/testes.
 * /auth/refresh aceita o cookie OU o corpo; /auth/logout revoga ambos.
 */
const REFRESH_COOKIE = 'mp_refresh';
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function setRefreshCookie(res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: process.env['NODE_ENV'] === 'production',
    sameSite: 'strict',
    path: '/api/auth',
    maxAge: REFRESH_TTL_MS,
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
}

/** Extrai o refresh token do cookie httpOnly (sem cookie-parser). */
function refreshFromCookie(req: Request): string | null {
  const header = req.headers['cookie'];
  if (!header || typeof header !== 'string') return null;
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === REFRESH_COOKIE) {
      const value = rest.join('=');
      return value.length > 0 ? value : null;
    }
  }
  return null;
}

/* ============================ Register ============================ */
authRouter.post('/register', authLimiter, async (req: Request, res: Response) => {
  try {
    const { nome, email, senha, sexo, dtnasc, telefone, ende, cidade, estado, bairro, pais, cpf } = req.body;

    if (!nome || !sanitizar(nome)) return res.status(400).json({ erro: 'Nome e obrigatorio.' });
    if (!validarEmail(email)) return res.status(400).json({ erro: 'E-mail invalido.' });
    const senhaCheck = validarSenha(senha);
    if (!senhaCheck.ok) return res.status(400).json({ erro: senhaCheck.erro });
    if (!validarCPF(cpf)) return res.status(400).json({ erro: 'CPF invalido.' });
    if (!validarTelefone(telefone)) return res.status(400).json({ erro: 'Telefone invalido.' });
    if (!validarDataNasc(dtnasc)) return res.status(400).json({ erro: 'Data de nascimento invalida.' });

    const db = getDb();
    const usuarios = db.collection<UsuarioRow>('usuarios');
    const emailNorm = email.trim().toLowerCase();
    const cpfLimpo = cpf.replace(/\D/g, '');

    // Blind indexes (HMAC) — permitem unicidade/login sem texto puro no banco.
    const emailHash = blindIndex(emailNorm);
    const cpfHash = blindIndex(cpfLimpo);

    // Unicidade durante rotação de chave: verifica também blind index anterior.
    // Se existir registro com a chave antiga, migra-o e impede duplicação.
    const prevUser = findUserByPreviousEmailIndex(emailNorm);
    if (prevUser) {
      migrateUserIfNeeded(prevUser);
      return res.status(409).json({ erro: 'E-mail ja cadastrado.' });
    }

    if (usuarios.findOne((u) => u.email_hash === emailHash)) {
      return res.status(409).json({ erro: 'E-mail ja cadastrado.' });
    }
    if (cpfLimpo && usuarios.findOne((u) => u.cpf_hash === cpfHash)) {
      return res.status(409).json({ erro: 'CPF ja cadastrado.' });
    }

    const senhaHash = await hashPassword(senha);
    // PII criptografada em repouso (AES-256-GCM).
    const novo = usuarios.insert({
      nome: sanitizar(nome), email: encrypt(emailNorm)!, email_hash: emailHash,
      senha_hash: senhaHash,
      sexo: sexo ?? 'M', dtnasc: encrypt(dtnasc ?? null),
      telefone: encrypt(formatarTelefone(telefone ?? null)),
      ende: encrypt(sanitizar(ende ?? '')), cidade: encrypt(sanitizar(cidade ?? '')),
      estado: encrypt(estado ?? ''), bairro: encrypt(sanitizar(bairro ?? '')),
      pais: pais ?? 'Brasil', cpf: encrypt(cpfLimpo || null), cpf_hash: cpfHash,
      perfil_id: 2, email_verificado: 0, ativo: 1,
      criado_em: now(), atualizado_em: now(),
    });

    auditLog(novo.id, 'registro', 'Novo usuario cadastrado', req.ip);

    const emailDec = decrypt(novo.email) ?? emailNorm;
    const payload = { sub: novo.id, perfil: novo.perfil_id, email: emailDec };
    const refreshToken = signRefreshToken(payload, req.ip, getUserAgent(req));
    setRefreshCookie(res, refreshToken);
    return res.status(201).json({
      accessToken: signAccessToken(payload),
      refreshToken,
      user: { id: novo.id, nome: novo.nome, email: emailDec, perfilId: novo.perfil_id },
    });
  } catch (e) {
    console.error('[auth/register]', e);
    return res.status(500).json({ erro: 'Erro interno ao cadastrar.' });
  }
});

/* ============================ Login ============================ */
const loginLimiter = isTest
  ? (_req: Request, _res: Response, next: NextFunction) => { next(); }
  : rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 5,
      standardHeaders: true,
      legacyHeaders: false,
      message: { erro: 'Muitas tentativas de login. Tente em 15 minutos.' },
    });

authRouter.post('/login', loginLimiter, async (req: Request, res: Response) => {
  try {
    const { email, senha } = req.body;
    if (!email || !senha) return res.status(400).json({ erro: 'E-mail e senha obrigatorios.' });

    const db = getDb();
    // Busca por blind index (HMAC) — e-mail nunca é comparado em texto puro.
    const emailNorm = email.trim().toLowerCase();
    const emailHash = blindIndex(emailNorm);
    let user = db.collection<UsuarioRow>('usuarios').findOne(
      (u) => u.email_hash === emailHash,
    );
    if (!user) {
      // Rotação de chave: tenta localizar via blind index da chave anterior.
      // Se encontrar, migra lazy (re-criptografa + recalcula blind indexes) e
      // re-busca com a chave atual. Login não interrompe durante a rotação.
      const prevUser = findUserByPreviousEmailIndex(emailNorm);
      if (prevUser) {
        migrateUserIfNeeded(prevUser);
        user = db.collection<UsuarioRow>('usuarios').findOne((u) => u.email_hash === emailHash) ?? prevUser;
      }
    }

    if (!user) {
      // Hash dummy para evitar timing attack (mesmo tempo com usuário inexistente).
      await verifyPassword('x', '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinvali');
      return res.status(401).json({ erro: 'Credenciais invalidas.' });
    }

    if (user.ativo === 0) {
      // Usuário existe mas está desativado — não informa qual é o problema (enumeração).
      await verifyPassword('x', '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinvali');
      return res.status(401).json({ erro: 'Credenciais invalidas.' });
    }

    // Migração lazy write-on-read: se o registro ainda usa chave anterior.
    migrateUserIfNeeded(user);

    const ok = await verifyPassword(senha, user.senha_hash);
    if (!ok) return res.status(401).json({ erro: 'Credenciais invalidas.' });

    auditLog(user.id, 'login', 'Login realizado', req.ip);
    const emailDec = decrypt(user.email) ?? '';
    const payload = { sub: user.id, perfil: user.perfil_id, email: emailDec };
    const refreshToken = signRefreshToken(payload, req.ip, getUserAgent(req));
    setRefreshCookie(res, refreshToken);
    return res.json({
      accessToken: signAccessToken(payload),
      refreshToken,
      user: { id: user.id, nome: user.nome, email: emailDec, perfilId: user.perfil_id },
    });
  } catch (e) {
    console.error('[auth/login]', e);
    return res.status(500).json({ erro: 'Erro interno ao autenticar.' });
  }
});

/* ============================ Me (perfil próprio) ============================ */
authRouter.get('/me', requireAuth, (req: AuthRequest, res: Response) => {
  const db = getDb();
  const u = db.collection<UsuarioRow>('usuarios').findById(req.user!.id);
  if (!u) return res.status(404).json({ erro: 'Usuario nao encontrado.' });
  // Migração lazy write-on-read (rotação de chave — não interrompe o fluxo).
  migrateUserIfNeeded(u);
  return res.json({
    id: u.id, nome: u.nome, email: decrypt(u.email), sexo: u.sexo,
    dtnasc: decrypt(u.dtnasc), telefone: decrypt(u.telefone), ende: decrypt(u.ende),
    cidade: decrypt(u.cidade), estado: decrypt(u.estado), bairro: decrypt(u.bairro),
    pais: u.pais, cpf: decrypt(u.cpf), perfilId: u.perfil_id,
    emailVerificado: u.email_verificado,
  });
});

/* ============================ Refresh (rotação) ============================ */
authRouter.post('/refresh', (req: Request, res: Response) => {
  // Aceita o refresh token do cookie httpOnly (browser) OU do corpo (clientes API).
  const bodyToken = req.body?.refreshToken;
  const refreshToken = typeof bodyToken === 'string' && bodyToken.length > 0
    ? bodyToken
    : refreshFromCookie(req);
  if (!refreshToken || typeof refreshToken !== 'string') {
    return res.status(400).json({ erro: 'Refresh token obrigatorio.' });
  }
  try {
    const { accessToken, refreshToken: newRefresh } = rotateRefreshToken(
      refreshToken, req.ip, getUserAgent(req),
    );
    setRefreshCookie(res, newRefresh); // rotaciona o cookie também
    return res.json({ accessToken, refreshToken: newRefresh });
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    if (msg.includes('Reuso de refresh token')) {
      // Reuso detectado — sessões comprometidas; informa o cliente para reautenticar.
      clearRefreshCookie(res);
      return res.status(401).json({ erro: 'Sessao comprometida. Faca login novamente.', codigo: 'reuse_detected' });
    } else {
      clearRefreshCookie(res);
      return res.status(401).json({ erro: 'Refresh token invalido ou expirado.' });
    }
  }
});

/* ============================ Logout (revoga refresh token) ============================ */
authRouter.post('/logout', requireAuth, (req: AuthRequest, res: Response) => {
  // Revoga o refresh token do corpo OU do cookie httpOnly; sem nenhum dos
  // dois, revoga todas as sessões do usuário.
  const bodyToken = req.body?.refreshToken;
  const cookieToken = refreshFromCookie(req);
  if (typeof bodyToken === 'string' && bodyToken.length > 0) {
    revokeRefreshToken(bodyToken);
    if (cookieToken && cookieToken !== bodyToken) revokeRefreshToken(cookieToken);
  } else if (cookieToken) {
    revokeRefreshToken(cookieToken);
  } else {
    revokeAllUserSessions(req.user!.id);
  }
  clearRefreshCookie(res);
  auditLog(req.user!.id, 'logout', 'Logout realizado', req.ip);
  return res.json({ ok: true });
});

/* ============================ Logout all (todos dispositivos) ============================ */
authRouter.post('/logout-all', requireAuth, (req: AuthRequest, res: Response) => {
  revokeAllUserSessions(req.user!.id);
  clearRefreshCookie(res);
  auditLog(req.user!.id, 'logout_all', 'Logout em todos os dispositivos', req.ip);
  return res.json({ ok: true });
});

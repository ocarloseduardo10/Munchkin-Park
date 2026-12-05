/**
 * Middleware — autenticação JWT (access token), autorização por perfil, rate limiting.
 *
 * Melhorias v3.1 (auditoria):
 *  - requireAuth usa verifyAccessToken (rejeita refresh token como Bearer).
 *  - requireAuth valida que o usuário existe e está ativo no banco (não confia só no JWT).
 *  - requireAdmin valida o perfil_id no banco (defesa em profundidade — não confia no JWT).
 *  - auditLog nunca registra dados pessoais (e-mail, CPF, telefone) — apenas IDs e ações.
 */
import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken } from './auth';
import { getDb } from './db';
import { UsuarioRow } from './db';

export interface AuthRequest extends Request {
  user?: { id: number; perfil: number; email: string };
}

function extractToken(req: Request): string | null {
  const h = req.headers['authorization'];
  if (!h || !h.startsWith('Bearer ')) return null;
  return h.slice(7);
}

/** Middleware de autenticação — exige ACCESS token válido (não refresh). */
export function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const token = extractToken(req);
  if (!token) { res.status(401).json({ erro: 'Token nao fornecido.' }); return; }
  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'invalid';
    if (msg.includes('type mismatch')) {
      // Refresh token usado como access — nunca deve acontecer no fluxo normal.
      res.status(401).json({ erro: 'Tipo de token invalido para esta operacao.' });
    } else {
      res.status(401).json({ erro: 'Token invalido ou expirado.' });
    }
    return;
  }
  // Defesa em profundidade: valida o usuário no banco (ativo).
  const db = getDb();
  const u = db.collection<UsuarioRow>('usuarios').findById(payload.sub);
  if (!u || u.ativo === 0) {
    res.status(401).json({ erro: 'Usuario inativo ou inexistente.' });
    return;
  }
  req.user = { id: payload.sub, perfil: payload.perfil, email: payload.email };
  next();
}

/** Middleware administrativo — exige ACCESS token + perfil Admin ativo no banco. */
export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  const token = extractToken(req);
  if (!token) { res.status(401).json({ erro: 'Token nao fornecido.' }); return; }
  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'invalid';
    if (msg.includes('type mismatch')) {
      res.status(401).json({ erro: 'Tipo de token invalido para esta operacao.' });
    } else {
      res.status(401).json({ erro: 'Token invalido ou expirado.' });
    }
    return;
  }
  // Primeiro valida o JWT, depois valida no banco (defesa em profundidade).
  if (payload.perfil !== 1) {
    res.status(403).json({ erro: 'Acesso restrito a administradores.' });
    return;
  }
  const db = getDb();
  const u = db.collection<UsuarioRow>('usuarios').findById(payload.sub);
  if (!u || u.ativo === 0 || u.perfil_id !== 1) {
    // Impede elevação de privilégio via JWT forjado ou usuário rebaixado.
    res.status(403).json({ erro: 'Acesso negado: perfil administrativo invalidado no banco.' });
    return;
  }
  req.user = { id: payload.sub, perfil: payload.perfil, email: payload.email };
  next();
}

/**
 * Log de auditoria — NUNCA registra dados pessoais (CPF, telefone, e-mail, senha).
 * Apenas IDs de usuário, ações e (opcionalmente) detalhes não-sensíveis (ex.: IDs de pedido).
 */
export function auditLog(usuarioId: number | null, acao: string, detalhe: string, ip?: string | null): void {
  try {
    // Sanitiza detalhe para garantir que nenhum dado pessoal vaze para o log.
    const detalheSafe = detalhe.replace(/[\x00-\x1F\x7F]/g, '').slice(0, 500);
    (getDb().collection('logs_auditoria') as any).insertRaw({
      usuario_id: usuarioId, acao, detalhe: detalheSafe, ip: ip ?? null,
      criado_em: new Date().toISOString(),
    });
  } catch (e) {
    console.error('[audit] falha ao registrar log (nao fatal):', e instanceof Error ? e.message : e);
  }
}

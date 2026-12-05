/**
 * Contact routes — formulário de contato com envio real (salva no banco).
 * E-mail e mensagem do remetente são criptografados em repouso (AES-256-GCM).
 *
 * Proteções anti-abuso (anti-spam/anti-phishing):
 *  1. Rate limit (5 mensagens/hora por IP).
 *  2. Honeypot — campo "website" oculto no formulário; bots preenchem,
 *     humanos não. Preenchido -> rejeição silenciosa (202) sem gravar.
 *  3. Tempo mínimo de preenchimento — formulário submetido < 3s após o
 *     carregamento indica automação; rejeitado sem gravar.
 *  4. Verificação de domínio de e-mail — sintaxe E AIAS/DNS MX do domínio
 *     consultado com timeout curto (evita e-mails descartáveis inválidos).
 *  5. Detecção de links/URLs em massa (spam) e pedidos de "redefinição de
 *     senha"/"confirmar conta" via canal errado (phishing típico).
 */
import { Router, Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { getDb } from '../db';
import { MensagemContatoRow } from '../db';
import { encrypt, decrypt } from '../crypto';
import { sanitizar } from '../validation';
import { AuthRequest, requireAdmin, auditLog } from '../middleware';
import { promises as dnsPromises } from 'node:dns';

export const contactRouter = Router();

const isTest = process.env['NODE_ENV'] === 'test';

const contactLimiter = isTest
  ? (_req: Request, _res: Response, next: NextFunction) => { next(); }
  : rateLimit({
      windowMs: 60 * 60 * 1000,
      max: 5,
      standardHeaders: true,
      legacyHeaders: false,
      message: { erro: 'Muitas mensagens enviadas. Tente em 1 hora.' },
    });

/**
 * Verifica o domínio do e-mail: sintaxe + MX/A (DNS) com timeout 3s.
 * Sem MX/A -> domínio inexistente (e-mail forjado — comum em phishing).
 * Em testes, o DNS é pulado (offline) — valida apenas sintaxe.
 */
async function verificarDominioEmail(email: string): Promise<boolean> {
  const dominio = email.split('@')[1]?.toLowerCase() ?? '';
  if (!dominio || dominio.length < 4 || !dominio.includes('.')) return false;
  // Lista curta de sufixos obviamente inválidos (nunca roteáveis na internet).
  if (/\.(test|invalid|example|local)$/i.test(dominio)) return false;
  if (isTest) return true; // testes rodam offline — apenas sintaxe.
  try {
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('dns-timeout')), 3000));
    const mx = await Promise.race([dnsPromises.resolveMx(dominio), timeout]);
    if (Array.isArray(mx) && mx.length > 0) return true;
  } catch { /* sem MX — tenta A */ }
  try {
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('dns-timeout')), 3000));
    await Promise.race([dnsPromises.resolve(dominio), timeout]);
    return true;
  } catch {
    return false;
  }
  return false;
}

/**
 * Heurísticas anti-phishing/anti-spam no conteúdo.
 * Retorna motivo da recusa ou null se aceito.
 */
function analisarConteudo(mensagem: string): string | null {
  const m = mensagem.toLowerCase();
  // Muitos links (spam típico).
  const links = (mensagem.match(/https?:\/\//gi) ?? []).length;
  if (links >= 3) return 'Mensagem recusada: muitos links.';
  // Pedidos de redefinição de senha/verificação de conta via canal público —
  // padrão de phishing (o parque NUNCA pede dados de conta por aqui).
  const phishingPadroes = [
    /(redefinir|recuperar|trocar)\s+(a\s+)?senha/,
    /(esqueci|minha)\s+senha/,
    /verific(a|ar|ação)\s+de\s+conta/,
    /clique\s+(aqui|no\s+link)\s+para\s+(confirmar|validar|ativar)/,
    /(informe|envie)\s+(seus\s+)?(dados\s+)?(do\s+)?cart(a|ão|ões)/,
  ];
  for (const p of phishingPadroes) {
    if (p.test(m)) return 'Mensagem recusada: conteudo suspeito (phishing).';
  }
  return null;
}

contactRouter.post('/', contactLimiter, async (req, res: Response) => {
  const { nome, email, assunto, mensagem, website, decorridoMs } = req.body;
  if (!nome || !sanitizar(nome)) return res.status(400).json({ erro: 'Nome obrigatorio.' });
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ erro: 'E-mail invalido.' });
  if (!assunto || !sanitizar(assunto)) return res.status(400).json({ erro: 'Assunto obrigatorio.' });
  if (!mensagem || mensagem.length < 10) return res.status(400).json({ erro: 'Mensagem muito curta (minimo 10 caracteres).' });

  // Honeypot: campo oculto preenchido = bot. Responde 202 (parece sucesso)
  // sem gravar nada — não dá feedback ao atacante.
  if (typeof website === 'string' && website.trim() !== '') {
    auditLog(null, 'contato_honeypot', 'Bot detectado (honeypot) — nao gravado', req.ip);
    return res.status(202).json({ ok: true, id: 0, message: 'Mensagem recebida com sucesso.' });
  }

  // Tempo mínimo de preenchimento (< 3s = automação). Rejeição silenciosa.
  const decorrido = Number(decorridoMs);
  if (Number.isFinite(decorrido) && decorrido >= 0 && decorrido < 3000) {
    auditLog(null, 'contato_rapido', 'Submissao < 3s — provavel bot (nao gravado)', req.ip);
    return res.status(202).json({ ok: true, id: 0, message: 'Mensagem recebida com sucesso.' });
  }

  // Verificação de domínio do e-mail (MX/A via DNS).
  const dominioOk = await verificarDominioEmail(String(email));
  if (!dominioOk) {
    return res.status(400).json({ erro: 'O dominio do e-mail nao existe (verifique a digitacao).' });
  }

  // Análise anti-phishing do conteúdo.
  const motivo = analisarConteudo(String(mensagem));
  if (motivo) {
    auditLog(null, 'contato_phishing', 'Conteudo suspeito recusado', req.ip);
    return res.status(422).json({ erro: motivo });
  }

  // E-mail e mensagem criptografados em repouso (PII).
  const nova = getDb().collection<MensagemContatoRow>('mensagens_contato').insert({
    nome: sanitizar(nome), email: encrypt(email.trim().toLowerCase())!,
    assunto: sanitizar(assunto), mensagem: encrypt(sanitizar(mensagem).slice(0, 2000))!,
    status: 'recebida', resposta: null, respondido_em: null,
    criado_em: new Date().toISOString(),
  });

  // Log de auditoria NÃO registra o e-mail em texto puro (apenas o ID da mensagem).
  auditLog(null, 'contato', `Mensagem #${nova.id} recebida`, req.ip);
  return res.status(201).json({ ok: true, id: nova.id, message: 'Mensagem recebida com sucesso.' });
});

contactRouter.get('/', requireAdmin, (_req: AuthRequest, res: Response) => {
  const rows = getDb().collection<MensagemContatoRow>('mensagens_contato').all();
  const result = rows.map((r) => ({
    id: r.id, nome: r.nome, email: decrypt(r.email), assunto: r.assunto, mensagem: decrypt(r.mensagem),
    status: r.status, resposta: r.resposta, criadoEm: r.criado_em, respondidoEm: r.respondido_em,
  })).sort((a, b) => (b.criadoEm ?? '').localeCompare(a.criadoEm ?? ''));
  return res.json(result);
});

contactRouter.post('/:id/responder', requireAdmin, (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  const { resposta } = req.body ?? {};
  if (!resposta || typeof resposta !== 'string' || resposta.length < 5 || resposta.length > 2000) {
    return res.status(400).json({ erro: 'Resposta invalida (5-2000 caracteres).' });
  }
  const ok = getDb().collection<MensagemContatoRow>('mensagens_contato').update(id, {
    resposta, status: 'respondida', respondido_em: new Date().toISOString(),
  });
  if (!ok) return res.status(404).json({ erro: 'Mensagem nao encontrada.' });
  auditLog(req.user!.id, 'resposta_contato', `Mensagem ID ${id}`, req.ip);
  return res.json({ ok: true });
});

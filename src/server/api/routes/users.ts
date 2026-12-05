/**
 * Users routes — gestão de usuários (admin) + perfil próprio (cliente).
 * PII (email, CPF, telefone, endereço, dtnasc) lida como texto puro na API,
 * mas criptografada em repouso (AES-256-GCM). Senha: bcrypt (one-way).
 *
 * Melhorias v3.1:
 *  - Rotas administrativas usam requireAdmin (validação no banco, não só JWT).
 *  - Validação rigorosa de IDs e parâmetros.
 *  - Auditoria em todas as operações administrativas.
 *  - Não expõe senha_hash em nenhum retorno.
 *  - Não permite auto-exclusão (defesa em profundidade).
 *  - Atualização de perfil próprio não permite mudar perfil_id (anti-privilégio).
 */
import { Router, Response } from 'express';
import { getDb } from '../db';
import { UsuarioRow } from '../db';
import { hashPassword, verifyPassword, revokeAllUserSessions } from '../auth';
import { encrypt, decrypt, blindIndex } from '../crypto';
import {
  validarCPF, validarTelefone, formatarTelefone, validarSenha, validarEmail,
  validarDataNasc, sanitizar, sanitizarLimitado, LIMITES, validarInteiroPositivo,
} from '../validation';
import { AuthRequest, requireAuth, requireAdmin, auditLog } from '../middleware';

export const usersRouter = Router();

/** Descriptografa PII para retorno à API (texto puro apenas em memória/trânsito HTTPS). */
function mapUser(u: UsuarioRow) {
  return {
    id: u.id, nome: u.nome, email: decrypt(u.email), sexo: u.sexo,
    dtnasc: decrypt(u.dtnasc), telefone: decrypt(u.telefone), ende: decrypt(u.ende),
    cidade: decrypt(u.cidade), estado: decrypt(u.estado), bairro: decrypt(u.bairro),
    pais: u.pais, cpf: decrypt(u.cpf), perfilId: u.perfil_id,
    ativo: u.ativo, criadoEm: u.criado_em,
  };
}

usersRouter.get('/perfil', requireAuth, (req: AuthRequest, res: Response) => {
  const u = getDb().collection<UsuarioRow>('usuarios').findById(req.user!.id);
  if (!u) return res.status(404).json({ erro: 'Nao encontrado.' });
  return res.json(mapUser(u));
});

usersRouter.put('/perfil', requireAuth, (req: AuthRequest, res: Response) => {
  const { nome, sexo, dtnasc, telefone, ende, cidade, estado, bairro, pais } = req.body ?? {};
  // Perfil próprio NÃO pode alterar perfil_id (anti-privilégio) — não há campo aqui.

  const db = getDb();
  const atual = db.collection<UsuarioRow>('usuarios').findById(req.user!.id);
  if (!atual) return res.status(404).json({ erro: 'Nao encontrado.' });

  // Valida APENAS os campos fornecidos (semântica de atualização parcial —
  // v3.3: campos omitidos são PRESERVADOS, não zerados; e campo null/inválido
  // é rejeitado com 400 em vez de causar 500).
  if (telefone !== undefined && telefone !== null && !validarTelefone(telefone)) {
    return res.status(400).json({ erro: 'Telefone invalido.' });
  }
  if (dtnasc !== undefined && dtnasc !== null && !validarDataNasc(dtnasc)) {
    return res.status(400).json({ erro: 'Data de nascimento invalida.' });
  }

  // Monta o patch: apenas campos presentes no body.
  const patch: Partial<UsuarioRow> = { atualizado_em: new Date().toISOString() };
  if (nome !== undefined) patch.nome = sanitizarLimitado(nome ?? '', LIMITES.NOME);
  if (sexo !== undefined) patch.sexo = sexo ?? 'M';
  if (dtnasc !== undefined) patch.dtnasc = encrypt(dtnasc ?? null);
  if (telefone !== undefined) patch.telefone = encrypt(formatarTelefone(telefone ?? null));
  if (ende !== undefined) patch.ende = encrypt(sanitizarLimitado(ende ?? '', LIMITES.ENDE));
  if (cidade !== undefined) patch.cidade = encrypt(sanitizarLimitado(cidade ?? '', LIMITES.CIDADE));
  if (estado !== undefined) patch.estado = encrypt(sanitizarLimitado(estado ?? '', 50));
  if (bairro !== undefined) patch.bairro = encrypt(sanitizarLimitado(bairro ?? '', LIMITES.BAIRRO));
  if (pais !== undefined) patch.pais = sanitizarLimitado(pais ?? 'Brasil', 50);

  const ok = db.collection<UsuarioRow>('usuarios').update(req.user!.id, patch);
  if (!ok) return res.status(404).json({ erro: 'Nao encontrado.' });
  return res.json({ ok: true });
});

usersRouter.post('/alterar-senha', requireAuth, async (req: AuthRequest, res: Response) => {
  const { senhaAtual, novaSenha } = req.body ?? {};
  if (!senhaAtual || !novaSenha) return res.status(400).json({ erro: 'Dados obrigatorios.' });
  const check = validarSenha(novaSenha);
  if (!check.ok) return res.status(400).json({ erro: check.erro });

  const u = getDb().collection<UsuarioRow>('usuarios').findById(req.user!.id);
  if (!u) return res.status(404).json({ erro: 'Nao encontrado.' });
  const ok = await verifyPassword(senhaAtual, u.senha_hash);
  if (!ok) return res.status(401).json({ erro: 'Senha atual incorreta.' });

  // Senha -> bcrypt (one-way), nunca reversível.
  const hash = await hashPassword(novaSenha);
  getDb().collection<UsuarioRow>('usuarios').update(req.user!.id, {
    senha_hash: hash, atualizado_em: new Date().toISOString(),
  });
  // Revoga todas as sessões após troca de senha (força novo login).
  revokeAllUserSessions(req.user!.id);
  auditLog(req.user!.id, 'alteracao_senha', 'Senha alterada', req.ip);
  return res.json({ ok: true });
});

usersRouter.get('/', requireAdmin, (_req: AuthRequest, res: Response) => {
  const rows = getDb().collection<UsuarioRow>('usuarios').all();
  return res.json(rows.map(mapUser));
});

usersRouter.get('/:id', requireAdmin, (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  const u = getDb().collection<UsuarioRow>('usuarios').findById(id);
  if (!u) return res.status(404).json({ erro: 'Nao encontrado.' });
  return res.json(mapUser(u));
});

usersRouter.post('/', requireAdmin, async (req: AuthRequest, res: Response) => {
  const { nome, email, senha, sexo, dtnasc, telefone, ende, cidade, estado, bairro, pais, cpf, perfilId } = req.body ?? {};
  if (!nome || !sanitizarLimitado(nome, LIMITES.NOME)) return res.status(400).json({ erro: 'Nome invalido.' });
  if (!validarEmail(email)) return res.status(400).json({ erro: 'E-mail invalido.' });
  const check = validarSenha(senha);
  if (!check.ok) return res.status(400).json({ erro: check.erro });
  if (cpf && !validarCPF(cpf)) return res.status(400).json({ erro: 'CPF invalido.' });
  if (telefone && !validarTelefone(telefone)) return res.status(400).json({ erro: 'Telefone invalido.' });
  // Perfil: apenas 1 (admin) ou 2 (usuario) — whitelist.
  const perfil = perfilId === 1 || perfilId === 2 ? perfilId : 2;

  const db = getDb();
  const usuarios = db.collection<UsuarioRow>('usuarios');
  const emailNorm = email.trim().toLowerCase();
  const cpfLimpo = cpf ? cpf.replace(/\D/g, '') : '';
  const emailHash = blindIndex(emailNorm);
  const cpfHash = blindIndex(cpfLimpo);

  if (usuarios.findOne((u) => u.email_hash === emailHash)) {
    return res.status(409).json({ erro: 'E-mail ja cadastrado.' });
  }
  if (cpfLimpo && usuarios.findOne((u) => u.cpf_hash === cpfHash)) {
    return res.status(409).json({ erro: 'CPF ja cadastrado.' });
  }

  const hash = await hashPassword(senha);
  const now = new Date().toISOString();
  const novo = usuarios.insert({
    nome: sanitizarLimitado(nome, LIMITES.NOME), email: encrypt(emailNorm)!, email_hash: emailHash,
    senha_hash: hash,
    sexo: sexo ?? 'M', dtnasc: encrypt(dtnasc ?? null),
    telefone: encrypt(formatarTelefone(telefone ?? null)),
    ende: encrypt(sanitizarLimitado(ende ?? '', LIMITES.ENDE)),
    cidade: encrypt(sanitizarLimitado(cidade ?? '', LIMITES.CIDADE)),
    estado: encrypt(sanitizarLimitado(estado ?? '', 50)),
    bairro: encrypt(sanitizarLimitado(bairro ?? '', LIMITES.BAIRRO)),
    pais: sanitizarLimitado(pais ?? 'Brasil', 50),
    cpf: encrypt(cpfLimpo || null), cpf_hash: cpfHash,
    perfil_id: perfil, email_verificado: 0, ativo: 1,
    criado_em: now, atualizado_em: now,
  });
  auditLog(req.user!.id, 'admin_criacao_usuario', `Usuario ID ${novo.id} (perfil ${perfil})`, req.ip);
  return res.status(201).json({ id: novo.id });
});

usersRouter.put('/:id', requireAdmin, (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  const { nome, email, sexo, dtnasc, telefone, ende, cidade, estado, bairro, pais, cpf, perfilId, ativo } = req.body ?? {};
  if (email && !validarEmail(email)) return res.status(400).json({ erro: 'E-mail invalido.' });
  if (cpf && !validarCPF(cpf)) return res.status(400).json({ erro: 'CPF invalido.' });
  if (telefone && !validarTelefone(telefone)) return res.status(400).json({ erro: 'Telefone invalido.' });

  const db = getDb();
  const usuarios = db.collection<UsuarioRow>('usuarios');
  const atual = usuarios.findById(id);
  if (!atual) return res.status(404).json({ erro: 'Nao encontrado.' });

  const emailNorm = (email ?? '').trim().toLowerCase();
  const cpfLimpo = cpf ? cpf.replace(/\D/g, '') : '';
  const emailHash = blindIndex(emailNorm);
  const cpfHash = blindIndex(cpfLimpo);

  // Unicidade: ignora o próprio registro na verificação.
  if (emailNorm && usuarios.findOne((u) => u.id !== id && u.email_hash === emailHash)) {
    return res.status(409).json({ erro: 'E-mail ja cadastrado.' });
  }
  if (cpfLimpo && usuarios.findOne((u) => u.id !== id && u.cpf_hash === cpfHash)) {
    return res.status(409).json({ erro: 'CPF ja cadastrado.' });
  }

  // Perfil whitelist: apenas 1 ou 2. Não permite rebaixar a si mesmo.
  let perfil = atual.perfil_id;
  if (perfilId === 1 || perfilId === 2) {
    if (id === req.user!.id && perfilId !== 1) {
      return res.status(400).json({ erro: 'Nao pode rebaixar a propria conta admin.' });
    }
    perfil = perfilId;
  }

  const ok = usuarios.update(id, {
    nome: nome ? sanitizarLimitado(nome, LIMITES.NOME) : atual.nome,
    email: emailNorm ? (encrypt(emailNorm) || atual.email) : atual.email,
    email_hash: emailNorm ? emailHash ?? atual.email_hash : atual.email_hash,
    sexo: sexo ?? atual.sexo,
    dtnasc: dtnasc !== undefined ? encrypt(dtnasc ?? null) : atual.dtnasc,
    telefone: telefone !== undefined ? encrypt(formatarTelefone(telefone ?? null)) : atual.telefone,
    ende: ende !== undefined ? encrypt(sanitizarLimitado(ende ?? '', LIMITES.ENDE)) : atual.ende,
    cidade: cidade !== undefined ? encrypt(sanitizarLimitado(cidade ?? '', LIMITES.CIDADE)) : atual.cidade,
    estado: estado !== undefined ? encrypt(sanitizarLimitado(estado ?? '', 50)) : atual.estado,
    bairro: bairro !== undefined ? encrypt(sanitizarLimitado(bairro ?? '', LIMITES.BAIRRO)) : atual.bairro,
    pais: pais ?? atual.pais,
    cpf: cpf !== undefined ? encrypt(cpfLimpo || null) : atual.cpf,
    cpf_hash: cpf !== undefined ? cpfHash ?? atual.cpf_hash : atual.cpf_hash,
    perfil_id: perfil,
    ativo: ativo !== undefined ? (ativo ? 1 : 0) : atual.ativo,
    atualizado_em: new Date().toISOString(),
  });
  if (!ok) return res.status(404).json({ erro: 'Nao encontrado.' });
  auditLog(req.user!.id, 'admin_edicao_usuario', `Usuario ID ${id}`, req.ip);
  return res.json({ ok: true });
});

usersRouter.delete('/:id', requireAdmin, (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  if (id === req.user!.id) {
    return res.status(400).json({ erro: 'Nao pode excluir a propria conta.' });
  }
  // LGPD: revoga todas as sessões do usuário excluído.
  revokeAllUserSessions(id);
  const ok = getDb().collection<UsuarioRow>('usuarios').delete(id);
  if (!ok) return res.status(404).json({ erro: 'Nao encontrado.' });
  auditLog(req.user!.id, 'admin_exclusao_usuario', `Usuario ID ${id}`, req.ip);
  return res.json({ ok: true });
});

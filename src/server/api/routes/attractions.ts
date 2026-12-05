/**
 * Attractions routes — CRUD de brinquedos (público leitura, admin escrita).
 */
import { Router, Response } from 'express';
import { getDb } from '../db';
import { BrinquedoRow } from '../db';
import { sanitizar } from '../validation';
import { AuthRequest, requireAdmin, auditLog } from '../middleware';

export const attractionsRouter = Router();

function mapBrinquedo(r: BrinquedoRow) {
  return {
    id: r.id, nome: r.nome, descricao: r.descricao, img: r.img,
    ultimaManutencao: r.ultima_manutencao, status: r.status,
    adrenalina: r.adrenalina, tags: r.tags ? r.tags.split(',').filter(Boolean) : [],
    posX: r.pos_x, posY: r.pos_y,
  };
}

attractionsRouter.get('/', (_req, res: Response) => {
  const rows = getDb().collection<BrinquedoRow>('brinquedos').all();
  return res.json(rows.map(mapBrinquedo));
});

attractionsRouter.get('/:id', (req, res: Response) => {
  const row = getDb().collection<BrinquedoRow>('brinquedos').findById(Number(req.params['id']));
  if (!row) return res.status(404).json({ erro: 'Brinquedo nao encontrado.' });
  return res.json(mapBrinquedo(row));
});

attractionsRouter.post('/', requireAdmin, (req: AuthRequest, res: Response) => {
  const { nome, descricao, img, status, adrenalina, tags, posX, posY, ultimaManutencao } = req.body ?? {};
  if (!nome || !sanitizar(nome)) return res.status(400).json({ erro: 'Nome e obrigatorio.' });
  const statusOk = ['operante', 'manutencao', 'fechado'].includes(status ?? 'operante');
  if (!statusOk) return res.status(400).json({ erro: 'Status invalido.' });
  const now = new Date().toISOString();
  const novo = getDb().collection<BrinquedoRow>('brinquedos').insert({
    nome: sanitizar(nome), descricao: descricao ?? '', img: img ?? '',
    ultima_manutencao: ultimaManutencao ?? null, status: status ?? 'operante',
    adrenalina: adrenalina ?? 1, tags: tags ?? '', pos_x: posX ?? null, pos_y: posY ?? null,
    criado_em: now, atualizado_em: now,
  });
  auditLog(req.user!.id, 'criacao_brinquedo', `Brinquedo ID ${novo.id}`, req.ip);
  return res.status(201).json({ id: novo.id });
});

attractionsRouter.put('/:id', requireAdmin, (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  const { nome, descricao, img, status, adrenalina, tags, posX, posY, ultimaManutencao } = req.body ?? {};
  if (status && !['operante', 'manutencao', 'fechado'].includes(status)) {
    return res.status(400).json({ erro: 'Status invalido.' });
  }
  const ok = getDb().collection<BrinquedoRow>('brinquedos').update(id, {
    nome: sanitizar(nome ?? ''), descricao: descricao ?? '', img: img ?? '',
    ultima_manutencao: ultimaManutencao ?? null, status: status ?? 'operante',
    adrenalina: adrenalina ?? 1, tags: tags ?? '', pos_x: posX ?? null, pos_y: posY ?? null,
    atualizado_em: new Date().toISOString(),
  });
  if (!ok) return res.status(404).json({ erro: 'Nao encontrado.' });
  auditLog(req.user!.id, 'edicao_brinquedo', `Brinquedo ID ${id}`, req.ip);
  return res.json({ ok: true });
});

attractionsRouter.delete('/:id', requireAdmin, (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  const ok = getDb().collection<BrinquedoRow>('brinquedos').delete(id);
  if (!ok) return res.status(404).json({ erro: 'Nao encontrado.' });
  auditLog(req.user!.id, 'exclusao_brinquedo', `Brinquedo ID ${id}`, req.ip);
  return res.json({ ok: true });
});

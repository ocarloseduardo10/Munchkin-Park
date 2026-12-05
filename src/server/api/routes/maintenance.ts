/**
 * Maintenance routes — gestão de manutenção de brinquedos.
 */
import { Router, Response } from 'express';
import { getDb } from '../db';
import { ManutencaoRow, BrinquedoRow } from '../db';
import { sanitizar } from '../validation';
import { AuthRequest, requireAdmin, auditLog } from '../middleware';

export const maintenanceRouter = Router();

function mapManutencao(r: ManutencaoRow, brinquedoNome?: string) {
  return {
    id: r.id, brinquedoId: r.brinquedo_id, brinquedoNome: brinquedoNome ?? '',
    tipo: r.tipo, descricao: r.descricao, responsavel: r.responsavel,
    data: r.data, status: r.status, proximaInspecao: r.proxima_inspecao,
    criadoEm: r.criado_em,
  };
}

maintenanceRouter.get('/', requireAdmin, (req: AuthRequest, res: Response) => {
  const db = getDb();
  const brinquedoId = req.query['brinquedoId'] as string | undefined;
  let rows = db.collection<ManutencaoRow>('manutencoes').all();
  if (brinquedoId) {
    rows = rows.filter((m) => m.brinquedo_id === Number(brinquedoId));
  }
  const brinquedos = db.collection<BrinquedoRow>('brinquedos');
  const result = rows
    .map((m) => mapManutencao(m, brinquedos.findById(m.brinquedo_id)?.nome))
    .sort((a, b) => (b.data ?? '').localeCompare(a.data ?? ''));
  return res.json(result);
});

maintenanceRouter.get('/alertas', requireAdmin, (_req: AuthRequest, res: Response) => {
  const db = getDb();
  const brinquedos = db.collection<BrinquedoRow>('brinquedos').all();
  const manutencoes = db.collection<ManutencaoRow>('manutencoes').all();
  const agora = new Date();
  const limite = new Date();
  limite.setDate(limite.getDate() + 30);

  const result = brinquedos.map((b) => {
    const manutencoesB = manutencoes.filter((m) => m.brinquedo_id === b.id);
    const ultima = manutencoesB[manutencoesB.length - 1];
    return {
      id: b.id, nome: b.nome, ultimaManutencao: b.ultima_manutencao,
      proximaInspecao: ultima?.proxima_inspecao ?? null,
      status: b.status,
    };
  }).filter((b) => {
    if (b.status === 'manutencao') return true;
    if (b.proximaInspecao) {
      const d = new Date(b.proximaInspecao);
      return d <= limite;
    }
    return false;
  }).sort((a, b) => (a.proximaInspecao ?? '').localeCompare(b.proximaInspecao ?? ''));
  void agora;
  return res.json(result);
});

maintenanceRouter.post('/', requireAdmin, (req: AuthRequest, res: Response) => {
  const { brinquedoId, tipo, descricao, responsavel, data, status, proximaInspecao } = req.body ?? {};
  if (!brinquedoId || !Number.isInteger(Number(brinquedoId)) || Number(brinquedoId) < 1) return res.status(400).json({ erro: 'Brinquedo obrigatorio.' });
  const db = getDb();
  const novo = db.collection<ManutencaoRow>('manutencoes').insert({
    brinquedo_id: Number(brinquedoId), tipo: tipo ?? 'preventiva',
    descricao: sanitizar(descricao ?? ''), responsavel: sanitizar(responsavel ?? ''),
    data: data ?? new Date().toISOString().slice(0, 10), status: status ?? 'concluida',
    proxima_inspecao: proximaInspecao ?? null, criado_em: new Date().toISOString(),
  });
  if (status === 'concluida') {
    db.collection<BrinquedoRow>('brinquedos').update(Number(brinquedoId), {
      ultima_manutencao: data ?? new Date().toISOString().slice(0, 10),
      status: 'operante', atualizado_em: new Date().toISOString(),
    });
  }
  auditLog(req.user!.id, 'criacao_manutencao', `Manutencao ID ${novo.id} brinquedo ${brinquedoId}`, req.ip);
  return res.status(201).json({ id: novo.id });
});

maintenanceRouter.put('/:id', requireAdmin, (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  const { tipo, descricao, responsavel, data, status, proximaInspecao } = req.body ?? {};
  const ok = getDb().collection<ManutencaoRow>('manutencoes').update(id, {
    tipo: tipo ?? 'preventiva', descricao: sanitizar(descricao ?? ''),
    responsavel: sanitizar(responsavel ?? ''),
    data: data ?? new Date().toISOString().slice(0, 10), status: status ?? 'concluida',
    proxima_inspecao: proximaInspecao ?? null,
  });
  if (!ok) return res.status(404).json({ erro: 'Nao encontrada.' });
  auditLog(req.user!.id, 'edicao_manutencao', `Manutencao ID ${id}`, req.ip);
  return res.json({ ok: true });
});

maintenanceRouter.delete('/:id', requireAdmin, (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  const ok = getDb().collection<ManutencaoRow>('manutencoes').delete(id);
  if (!ok) return res.status(404).json({ erro: 'Nao encontrada.' });
  auditLog(req.user!.id, 'exclusao_manutencao', `Manutencao ID ${id}`, req.ip);
  return res.json({ ok: true });
});

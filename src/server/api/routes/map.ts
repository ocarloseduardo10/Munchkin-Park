/**
 * Map routes — pontos de interesse do mapa interativo.
 */
import { Router, Response } from 'express';
import { getDb } from '../db';
import { BrinquedoRow } from '../db';
import { AuthRequest, requireAdmin, auditLog } from '../middleware';

export const mapRouter = Router();

mapRouter.get('/', (_req, res: Response) => {
  const db = getDb();
  const brinquedos = db.collection<BrinquedoRow>('brinquedos').find((b) => b.pos_x != null);
  const pontos = [
    ...brinquedos.map((b) => ({
      tipo: 'brinquedo', id: b.id, nome: b.nome, descricao: b.descricao, img: b.img,
      status: b.status, x: b.pos_x, y: b.pos_y,
    })),
    // Infraestrutura — layout v3.7 (zonas: Aventura oeste, Mistério leste,
    // Família centro/sul; praça de alimentação no centro; lago a nordeste).
    { tipo: 'entrada', nome: 'Entrada Principal / Bilheterias', x: 0.50, y: 0.93, status: 'ativo' },
    { tipo: 'entrada', nome: 'Entrada Lateral (Estacionamento)', x: 0.06, y: 0.88, status: 'ativo' },
    { tipo: 'estacionamento', nome: 'Estacionamento', x: 0.03, y: 0.94, status: 'ativo' },
    { tipo: 'banheiro', nome: 'Banheiro — Zona Aventura', x: 0.24, y: 0.40, status: 'ativo' },
    { tipo: 'banheiro', nome: 'Banheiro — Zona Família', x: 0.50, y: 0.58, status: 'ativo' },
    { tipo: 'banheiro', nome: 'Banheiro — Zona Mistério', x: 0.78, y: 0.40, status: 'ativo' },
    { tipo: 'alimentacao', nome: 'Praça de Alimentação', x: 0.50, y: 0.44, status: 'ativo' },
    { tipo: 'alimentacao', nome: 'Lanchinho do Pirata', x: 0.17, y: 0.63, status: 'ativo' },
    { tipo: 'alimentacao', nome: 'Café do Castelo', x: 0.80, y: 0.62, status: 'ativo' },
    { tipo: 'primeiros_socorros', nome: 'Posto de Primeiros Socorros', x: 0.50, y: 0.50, status: 'ativo' },
    { tipo: 'primeiros_socorros', nome: 'Posto Médico — Entrada', x: 0.42, y: 0.90, status: 'ativo' },
    { tipo: 'loja', nome: 'Loja de Lembranças', x: 0.34, y: 0.86, status: 'ativo' },
    { tipo: 'loja', nome: 'Quiosque de Fotos', x: 0.64, y: 0.86, status: 'ativo' },
  ];
  return res.json(pontos);
});

mapRouter.put('/brinquedo/:id/posicao', requireAdmin, (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  const { posX, posY } = req.body ?? {};
  if (typeof posX !== 'number' || typeof posY !== 'number' ||
      posX < 0 || posX > 1 || posY < 0 || posY > 1) {
    return res.status(400).json({ erro: 'Posicao invalida (0-1).' });
  }
  const ok = getDb().collection<BrinquedoRow>('brinquedos').update(id, {
    pos_x: posX, pos_y: posY, atualizado_em: new Date().toISOString(),
  });
  if (!ok) return res.status(404).json({ erro: 'Nao encontrado.' });
  auditLog(req.user!.id, 'edicao_posicao_brinquedo', `Brinquedo ID ${id}`, req.ip);
  return res.json({ ok: true });
});

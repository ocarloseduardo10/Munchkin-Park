/**
 * Products routes — CRUD de camisetas + controle de estoque por tamanho.
 */
import { Router, Response } from 'express';
import { getDb } from '../db';
import { CamisetaRow, EstoqueRow } from '../db';
import { sanitizar, validarCentavos } from '../validation';
import { AuthRequest, requireAdmin, auditLog } from '../middleware';

export const productsRouter = Router();

function mapCamiseta(r: CamisetaRow) {
  return {
    id: r.id, nome: r.nome, precoCentavos: r.preco_centavos, img: r.img,
    tamanhos: r.tamanhos.split(','), descricao: r.descricao,
    destaque: r.destaque === 1,
  };
}

productsRouter.get('/', (_req, res: Response) => {
  const rows = getDb().collection<CamisetaRow>('camisetas').all();
  return res.json(rows.map(mapCamiseta));
});

productsRouter.get('/:id', (req, res: Response) => {
  const id = Number(req.params['id']);
  const row = getDb().collection<CamisetaRow>('camisetas').findById(id);
  if (!row) return res.status(404).json({ erro: 'Produto nao encontrado.' });
  const estoque = getDb().collection<EstoqueRow>('estoque').find((e) => e.camiseta_id === id);
  return res.json({ ...mapCamiseta(row), estoque: estoque.map((e) => ({ tamanho: e.tamanho, quantidade: e.quantidade })) });
});

productsRouter.post('/', requireAdmin, (req: AuthRequest, res: Response) => {
  const { nome, precoCentavos, img, tamanhos, descricao, destaque, estoque } = req.body ?? {};
  if (!nome || !sanitizar(nome)) return res.status(400).json({ erro: 'Nome e obrigatorio.' });
  if (!validarCentavos(precoCentavos)) {
    return res.status(400).json({ erro: 'Preco invalido (inteiro em centavos).' });
  }
  const now = new Date().toISOString();
  const db = getDb();
  const nova = db.collection<CamisetaRow>('camisetas').insert({
    nome: sanitizar(nome), preco_centavos: precoCentavos, img: img ?? '',
    tamanhos: tamanhos ?? 'P,M,G,GG',
    descricao: descricao ?? '', destaque: destaque ? 1 : 0, criado_em: now, atualizado_em: now,
  });
  const estoqueCol = db.collection<EstoqueRow>('estoque');
  for (const t of (tamanhos ?? 'P,M,G,GG').split(',')) {
    const q = estoque?.[t.trim()] ?? 0;
    estoqueCol.insert({ camiseta_id: nova.id, tamanho: t.trim(), quantidade: q });
  }
  auditLog(req.user!.id, 'criacao_camiseta', `Camiseta ID ${nova.id}`, req.ip);
  return res.status(201).json({ id: nova.id });
});

productsRouter.put('/:id', requireAdmin, (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  const { nome, precoCentavos, img, tamanhos, descricao, destaque, estoque } = req.body ?? {};
  const db = getDb();
  if (precoCentavos !== undefined && !validarCentavos(precoCentavos)) {
    return res.status(400).json({ erro: 'Preco invalido (inteiro em centavos).' });
  }
  const atual = db.collection<CamisetaRow>('camisetas').findById(id);
  if (!atual) return res.status(404).json({ erro: 'Nao encontrado.' });
  const ok = db.collection<CamisetaRow>('camisetas').update(id, {
    nome: nome !== undefined ? sanitizar(nome) : atual.nome,
    preco_centavos: precoCentavos ?? atual.preco_centavos,
    img: img ?? atual.img,
    tamanhos: tamanhos ?? atual.tamanhos,
    descricao: descricao ?? atual.descricao,
    destaque: destaque !== undefined ? (destaque ? 1 : 0) : atual.destaque,
    atualizado_em: new Date().toISOString(),
  });
  if (!ok) return res.status(404).json({ erro: 'Nao encontrado.' });
  if (estoque) {
    const estoqueCol = db.collection<EstoqueRow>('estoque');
    for (const [t, q] of Object.entries(estoque)) {
      const exist = estoqueCol.findOne((e) => e.camiseta_id === id && e.tamanho === t);
      if (exist) {
        estoqueCol.update(exist.id, { quantidade: q as number });
      } else {
        estoqueCol.insert({ camiseta_id: id, tamanho: t, quantidade: q as number });
      }
    }
  }
  auditLog(req.user!.id, 'edicao_camiseta', `Camiseta ID ${id}`, req.ip);
  return res.json({ ok: true });
});

productsRouter.delete('/:id', requireAdmin, (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  const ok = getDb().collection<CamisetaRow>('camisetas').delete(id);
  if (!ok) return res.status(404).json({ erro: 'Nao encontrado.' });
  getDb().collection<EstoqueRow>('estoque').deleteWhere((e) => e.camiseta_id === id);
  auditLog(req.user!.id, 'exclusao_camiseta', `Camiseta ID ${id}`, req.ip);
  return res.json({ ok: true });
});

productsRouter.patch('/:id/estoque', requireAdmin, (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  const { tamanho, quantidade } = req.body ?? {};
  if (!tamanho || typeof tamanho !== 'string' || tamanho.length > 10) return res.status(400).json({ erro: 'Tamanho invalido.' });
  if (typeof quantidade !== 'number' || quantidade < 0 || quantidade > 999999) return res.status(400).json({ erro: 'Dados invalidos.' });
  const estoqueCol = getDb().collection<EstoqueRow>('estoque');
  const exist = estoqueCol.findOne((e) => e.camiseta_id === id && e.tamanho === tamanho);
  if (exist) {
    estoqueCol.update(exist.id, { quantidade });
  } else {
    estoqueCol.insert({ camiseta_id: id, tamanho, quantidade });
  }
  auditLog(req.user!.id, 'edicao_estoque', `Camiseta ID ${id} tamanho ${tamanho}`, req.ip);
  return res.json({ ok: true });
});

/**
 * Coupons routes — CRUD administrativo de cupons promocionais.
 * Todas as regras são validadas no servidor; PUT aceita atualização parcial
 * sem apagar campos omitidos nem permitir códigos duplicados.
 */
import { Router, Response } from 'express';
import { getDb } from '../db';
import { CupomRow } from '../db';
import { sanitizarLimitado, LIMITES } from '../validation';
import { AuthRequest, requireAdmin, auditLog } from '../middleware';

export const couponsRouter = Router();

function normalizarCodigo(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const codigo = sanitizarLimitado(value.trim(), LIMITES.CODIGO_CUPOM).toUpperCase();
  return codigo.length > 0 ? codigo : null;
}

function validarCampos(input: {
  tipo: unknown; valor: unknown; minimoSubtotalCentavos: unknown; validoAte: unknown;
}): string | null {
  if (input.tipo !== 'percentual' && input.tipo !== 'fixo') return 'Tipo de cupom invalido.';
  if (typeof input.valor !== 'number' || !Number.isFinite(input.valor) || input.valor <= 0) {
    return 'Valor do cupom deve ser um numero positivo.';
  }
  if (!Number.isInteger(input.valor)) {
    return 'Valor do cupom deve ser inteiro (percentual 1-100 ou centavos).';
  }
  // percentual: 1-100 (%). fixo: centavos (max R$ 999.999,99).
  if (input.tipo === 'percentual' && input.valor > 100) return 'Percentual maximo excedido.';
  if (input.tipo === 'fixo' && input.valor > 99_999_999) return 'Valor fixo maximo excedido.';
  if (typeof input.minimoSubtotalCentavos !== 'number' ||
      !Number.isInteger(input.minimoSubtotalCentavos) || input.minimoSubtotalCentavos < 0) {
    return 'Subtotal minimo invalido (inteiro em centavos).';
  }
  if (input.validoAte !== null &&
      (typeof input.validoAte !== 'string' || Number.isNaN(Date.parse(input.validoAte)))) {
    return 'Data de validade invalida.';
  }
  return null;
}

function mapCupom(r: CupomRow) {
  return {
    id: r.id, codigo: r.codigo, tipo: r.tipo, valor: r.valor,
    minimoSubtotalCentavos: r.minimo_subtotal_centavos, validoAte: r.valido_ate, ativo: r.ativo === 1,
  };
}

couponsRouter.get('/', (_req, res: Response) => {
  const rows = getDb().collection<CupomRow>('cupons').all();
  return res.json(rows.map(mapCupom));
});

couponsRouter.post('/', requireAdmin, (req: AuthRequest, res: Response) => {
  const body = req.body ?? {};
  const codigo = normalizarCodigo(body.codigo);
  const tipo = body.tipo ?? 'percentual';
  const minimoSubtotalCentavos = body.minimoSubtotalCentavos ?? 0;
  const validoAte = body.validoAte ?? null;
  // ativo opcional (default 1) — coerente com PUT, que também o aceita.
  const ativoReq = body.ativo ?? 1;
  if (!codigo) return res.status(400).json({ erro: 'Codigo invalido.' });
  if (ativoReq !== true && ativoReq !== false && ativoReq !== 0 && ativoReq !== 1) {
    return res.status(400).json({ erro: 'Estado ativo invalido.' });
  }

  const erro = validarCampos({ tipo, valor: body.valor, minimoSubtotalCentavos, validoAte });
  if (erro) return res.status(400).json({ erro });

  const cupons = getDb().collection<CupomRow>('cupons');
  if (cupons.findOne((c) => c.codigo === codigo)) {
    return res.status(409).json({ erro: 'Cupom ja existe.' });
  }

  const novo = cupons.insert({
    codigo, tipo, valor: body.valor, minimo_subtotal_centavos: minimoSubtotalCentavos,
    valido_ate: validoAte, ativo: ativoReq ? 1 : 0, criado_em: new Date().toISOString(),
  });
  auditLog(req.user!.id, 'criacao_cupom', `Cupom ID ${novo.id}`, req.ip);
  return res.status(201).json({ id: novo.id });
});

couponsRouter.put('/:id', requireAdmin, (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });

  const cupons = getDb().collection<CupomRow>('cupons');
  const atual = cupons.findById(id);
  if (!atual) return res.status(404).json({ erro: 'Nao encontrado.' });

  const body = req.body ?? {};
  const codigo = body.codigo === undefined ? atual.codigo : normalizarCodigo(body.codigo);
  const tipo = body.tipo === undefined ? atual.tipo : body.tipo;
  const valor = body.valor === undefined ? atual.valor : body.valor;
  const minimoSubtotalCentavos = body.minimoSubtotalCentavos === undefined
    ? atual.minimo_subtotal_centavos : body.minimoSubtotalCentavos;
  const validoAte = body.validoAte === undefined ? atual.valido_ate : body.validoAte;
  const ativo = body.ativo === undefined ? atual.ativo : body.ativo;

  if (!codigo) return res.status(400).json({ erro: 'Codigo invalido.' });
  if (ativo !== true && ativo !== false && ativo !== 0 && ativo !== 1) {
    return res.status(400).json({ erro: 'Estado ativo invalido.' });
  }
  const erro = validarCampos({ tipo, valor, minimoSubtotalCentavos, validoAte });
  if (erro) return res.status(400).json({ erro });
  if (cupons.findOne((c) => c.id !== id && c.codigo === codigo)) {
    return res.status(409).json({ erro: 'Cupom ja existe.' });
  }

  cupons.update(id, {
    codigo, tipo, valor, minimo_subtotal_centavos: minimoSubtotalCentavos, valido_ate: validoAte,
    ativo: ativo ? 1 : 0,
  });
  auditLog(req.user!.id, 'edicao_cupom', `Cupom ID ${id}`, req.ip);
  return res.json({ ok: true });
});

couponsRouter.delete('/:id', requireAdmin, (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  const ok = getDb().collection<CupomRow>('cupons').delete(id);
  if (!ok) return res.status(404).json({ erro: 'Nao encontrado.' });
  auditLog(req.user!.id, 'exclusao_cupom', `Cupom ID ${id}`, req.ip);
  return res.json({ ok: true });
});

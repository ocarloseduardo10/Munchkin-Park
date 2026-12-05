/**
 * Orders routes — checkout de camisetas E ingressos.
 * O servidor valida preços, verifica/disponibiliza estoque e cria o pedido.
 *
 * Melhorias v3.2 (auditoria):
 *  - RESERVA de estoque no checkout: unidades são reservadas (collection
 *    reservas_estoque) com expiração. Disponibilidade = estoque - SUM(reservas
 *    ativas não expiradas). Dois clientes NÃO podem reservar além do estoque.
 *  - Transação realmente atômica (store.ts v3.2): pedido + itens + reservas
 *    são commit ou rollback. Nada é gravado em disco se falhar.
 *  - Pedido NUNCA nasce "pago" — status inicial 'aguardando_pagamento'.
 *  - Estoque é decrementado APENAS na confirmação do pagamento (webhook), que
 *    consome as reservas. Cancelamento/expiração libera as reservas.
 *  - Cupom inválido/expirado retorna erro explícito (não silencioso).
 *  - Desconto nunca ultrapassa o subtotal (clamp em 0).
 *  - Preço vem SEMPRE do servidor.
 *  - Rotas administrativas usam requireAdmin.
 *
 * v3.7: checkout unificado — o carrinho aceita camisetas (tipo 'camiseta',
 * com tamanho) E ingressos (tipo 'ingresso', com dataVisita). Ingressos não
 * usam reserva de estoque (sem limite de unidades por data na v3.7).
 */
import { Router, Response } from 'express';
import { getDb } from '../db';
import {
  CamisetaRow, EstoqueRow, CupomRow, PedidoRow, PedidoItemRow,
  UsuarioRow, ReservaEstoqueRow, IngressoRow,
} from '../db';
import { AuthRequest, requireAuth, requireAdmin, auditLog } from '../middleware';
import { validarInteiroPositivo, validarStatusPedido } from '../validation';
import { disponivelEstoque } from '../stock';
import { confirmarPagamento, reembolsarPedido } from '../services/payment-processing';
import { PaymentStatus, canTransition, toCents, normalizeProvider } from '../payments';

export const ordersRouter = Router();

/** Minutos de validade da reserva de estoque (configurável). */
function minutosReserva(): number {
  const v = parseInt(process.env['MP_RESERVA_MINUTOS'] ?? '15', 10);
  return v > 0 && v <= 1440 ? v : 15;
}

// Reexporta para compatibilidade (outros módulos podem importar daqui).
export { disponivelEstoque };

interface ItemCarrinhoValidado {
  tipo: 'camiseta' | 'ingresso';
  produtoId: number;
  nome: string;
  precoUnitarioCentavos: number;
  quantidade: number;
  tamanho: string | null;
  dataVisita: string | null;
  subtotalCentavos: number;
}

ordersRouter.post('/', requireAuth, (req: AuthRequest, res: Response) => {
  try {
    const { itens, cupomCodigo } = req.body ?? {};
    if (!itens || !Array.isArray(itens) || itens.length === 0) {
      return res.status(400).json({ erro: 'Carrinho vazio.' });
    }
    if (itens.length > 50) {
      return res.status(400).json({ erro: 'Carrinho muito grande (maximo 50 itens).' });
    }

    const db = getDb();
    let totalCentavos = 0;
    let descontoCentavos = 0;
    let cupomId: number | null = null;
    let cupomCodigoUsado: string | null = null;

    const itensValidados: ItemCarrinhoValidado[] = [];
    // Acumula consumo dentro do próprio carrinho (itens repetidos).
    const consumoAcumulado = new Map<string, number>();

    // Passo 1: valida produtos, tamanhos, preços (do servidor, em CENTAVOS
    // inteiros) e disponibilidade. v3.7: item pode ser camiseta
    // {camisetaId, tamanho} ou ingresso {ingressoId, dataVisita} — o tipo vem
    // no campo `tipo` (default 'camiseta').
    for (const item of itens) {
      if (!item || typeof item !== 'object') {
        return res.status(400).json({ erro: 'Item invalido no carrinho.' });
      }
      const tipo = item.tipo === 'ingresso' ? 'ingresso' : 'camiseta';
      const { quantidade } = item;
      if (!validarInteiroPositivo(quantidade, 1, 99)) {
        return res.status(400).json({ erro: 'Quantidade invalida.' });
      }

      if (tipo === 'ingresso') {
        // ---- Ingresso: valida tipo ativo + data de visita ----
        const ingressoId = Number(item.ingressoId);
        if (!validarInteiroPositivo(ingressoId, 1, 99999999)) {
          return res.status(400).json({ erro: 'Ingresso invalido.' });
        }
        const ingresso = db.collection<IngressoRow>('ingressos').findOne(
          (i) => i.id === ingressoId && i.ativo === 1,
        );
        if (!ingresso) {
          return res.status(400).json({ erro: `Ingresso ${ingressoId} nao encontrado.` });
        }
        const dataVisita = typeof item.dataVisita === 'string' ? item.dataVisita : '';
        const dv = new Date(dataVisita);
        const hoje = new Date();
        hoje.setHours(0, 0, 0, 0);
        if (!dataVisita || isNaN(dv.getTime()) || dv < hoje) {
          return res.status(400).json({ erro: 'Data de visita invalida (escolha hoje ou uma data futura).' });
        }
        // Matemática inteira: centavos * quantidade (sem float).
        const subtotalCentavos = ingresso.preco_centavos * quantidade;
        totalCentavos += subtotalCentavos;
        itensValidados.push({
          tipo: 'ingresso', produtoId: ingresso.id, nome: ingresso.nome,
          precoUnitarioCentavos: ingresso.preco_centavos, quantidade, tamanho: null,
          dataVisita: dataVisita.slice(0, 10), subtotalCentavos,
        });
        continue;
      }

      // ---- Camiseta: valida produto, tamanho e estoque ----
      const { camisetaId, tamanho } = item;
      if (!validarInteiroPositivo(camisetaId, 1, 99999999)) {
        return res.status(400).json({ erro: 'Produto invalido.' });
      }
      if (!tamanho || typeof tamanho !== 'string' || tamanho.length > 10) {
        return res.status(400).json({ erro: 'Tamanho invalido.' });
      }

      const prod = db.collection<CamisetaRow>('camisetas').findById(Number(camisetaId));
      if (!prod) return res.status(400).json({ erro: `Produto ${camisetaId} nao encontrado.` });

      const tamanhosOk = prod.tamanhos.split(',').map((t) => t.trim());
      if (!tamanhosOk.includes(tamanho)) {
        return res.status(400).json({ erro: `Tamanho ${tamanho} indisponivel para ${prod.nome}.` });
      }

      const key = `${Number(camisetaId)}|${tamanho}`;
      const jaConsumido = consumoAcumulado.get(key) ?? 0;
      // Disponibilidade real = estoque - reservas ativas de outros pedidos.
      const disp = disponivelEstoque(Number(camisetaId), tamanho) - jaConsumido;
      if (disp < quantidade) {
        const dispReal = Math.max(0, disp);
        return res.status(409).json({
          erro: `Estoque insuficiente para ${prod.nome} tamanho ${tamanho}. Disponivel: ${dispReal}.`,
        });
      }
      consumoAcumulado.set(key, jaConsumido + quantidade);

      // Matemática inteira: centavos * quantidade (sem float).
      const subtotalCentavos = prod.preco_centavos * quantidade;
      totalCentavos += subtotalCentavos;
      itensValidados.push({
        tipo: 'camiseta', produtoId: Number(camisetaId), nome: prod.nome,
        precoUnitarioCentavos: prod.preco_centavos, quantidade, tamanho,
        dataVisita: null, subtotalCentavos,
      });
    }

    // Cupom — erro explícito se código fornecido mas inválido.
    if (cupomCodigo) {
      if (typeof cupomCodigo !== 'string' || cupomCodigo.length > 50) {
        return res.status(400).json({ erro: 'Codigo de cupom invalido.' });
      }
      const cupom = db.collection<CupomRow>('cupons').findOne(
        (c) => c.codigo === cupomCodigo.toUpperCase() && c.ativo === 1,
      );
      if (!cupom) {
        return res.status(400).json({ erro: `Cupom "${cupomCodigo}" invalido ou expirado.` });
      }
      const validoAte = cupom.valido_ate;
      if (validoAte && new Date(validoAte) < new Date()) {
        return res.status(400).json({ erro: `Cupom "${cupomCodigo}" expirado.` });
      }
      if (totalCentavos < cupom.minimo_subtotal_centavos) {
        return res.status(400).json({
          erro: `Cupom requer subtotal minimo de ${(cupom.minimo_subtotal_centavos / 100).toFixed(2)} reais.`,
        });
      }
      cupomId = cupom.id;
      cupomCodigoUsado = cupom.codigo;
      // Matemática inteira em centavos:
      //  - percentual: round(total * valor / 100) — inteiro.
      //  - fixo: valor já está em centavos.
      descontoCentavos = cupom.tipo === 'percentual'
        ? Math.round((totalCentavos * cupom.valor) / 100)
        : cupom.valor;
      if (descontoCentavos > totalCentavos) descontoCentavos = totalCentavos;
      if (descontoCentavos < 0) descontoCentavos = 0;
    }

    const totalFinalCentavos = Math.max(0, totalCentavos - descontoCentavos);

    // Passo 2: TRANSÇÃO atômica — cria pedido + itens + RESERVAS de estoque
    // (reservas apenas para camisetas; ingressos não têm reserva de estoque).
    const now = new Date().toISOString();
    const expiraEm = new Date(Date.now() + minutosReserva() * 60_000).toISOString();
    let pedidoId = 0;
    db.tx(() => {
      const pedidos = db.collection<PedidoRow>('pedidos');
      const pedido = pedidos.insert({
        usuario_id: req.user!.id, total_centavos: totalFinalCentavos,
        status: 'aguardando_pagamento',  // NUNCA nasce pago!
        pagamento_id: null,
        pagamento_provedor: 'pagseguro_test',  // ambiente de testes
        cupom_id: cupomId, desconto_centavos: descontoCentavos, criado_em: now,
      });
      pedidoId = pedido.id;

      const itensCol = db.collection<PedidoItemRow>('pedido_itens');
      const reservasCol = db.collection<ReservaEstoqueRow>('reservas_estoque');
      for (const iv of itensValidados) {
        itensCol.insert({
          pedido_id: pedido.id, tipo: iv.tipo, produto_id: iv.produtoId,
          nome: iv.nome, preco_unitario_centavos: iv.precoUnitarioCentavos,
          quantidade: iv.quantidade,
          tamanho: iv.tamanho, subtotal_centavos: iv.subtotalCentavos,
          data_visita: iv.dataVisita,
        });
        // Reserva as unidades — reduz disponibilidade para outros pedidos.
        // (apenas camisetas — ingressos não consomem estoque físico)
        if (iv.tipo === 'camiseta') {
          reservasCol.insert({
            pedido_id: pedido.id, camiseta_id: iv.produtoId, tamanho: iv.tamanho!,
            quantidade: iv.quantidade, status: 'ativa',
            expira_em: expiraEm, criado_em: now,
          });
        }
      }
    });

    auditLog(req.user!.id, 'criacao_pedido',
      `Pedido #${pedidoId} - Total: ${(totalFinalCentavos / 100).toFixed(2)} BRL${cupomCodigoUsado ? ` Cupom: ${cupomCodigoUsado}` : ''}`,
      req.ip);

    return res.status(201).json({
      pedidoId,
      totalCentavos: totalFinalCentavos,
      descontoCentavos,
      status: 'aguardando_pagamento',
      itens: itensValidados,
      reservaExpiraEm: expiraEm,
      pagamentoUrl: null,  // Em ambiente de testes — integração real via webhook.
      mensagem: 'Pedido criado. Estoque reservado. Aguardando confirmacao de pagamento.',
    });
  } catch (e) {
    console.error('[orders/create]', e instanceof Error ? e.message : e);
    return res.status(500).json({ erro: 'Erro ao processar pedido.' });
  }
});

ordersRouter.get('/meus', requireAuth, (req: AuthRequest, res: Response) => {
  const db = getDb();
  const pedidos = db.collection<PedidoRow>('pedidos').find((p) => p.usuario_id === req.user!.id);
  const itensCol = db.collection<PedidoItemRow>('pedido_itens');
  const result = pedidos.map((p) => ({
    id: p.id, totalCentavos: p.total_centavos, status: p.status,
    descontoCentavos: p.desconto_centavos, criadoEm: p.criado_em,
    itens: itensCol.find((i) => i.pedido_id === p.id).map((i) => ({
      tipo: i.tipo, nome: i.nome, precoUnitarioCentavos: i.preco_unitario_centavos,
      quantidade: i.quantidade,
      tamanho: i.tamanho, dataVisita: i.data_visita, subtotalCentavos: i.subtotal_centavos,
    })),
  })).sort((a, b) => (b.criadoEm ?? '').localeCompare(a.criadoEm ?? ''));
  return res.json(result);
});

ordersRouter.get('/', requireAdmin, (_req: AuthRequest, res: Response) => {
  const db = getDb();
  const pedidos = db.collection<PedidoRow>('pedidos').all();
  const usuarios = db.collection<UsuarioRow>('usuarios');
  const itensCol = db.collection<PedidoItemRow>('pedido_itens');
  const result = pedidos.map((p) => {
    const u = usuarios.findById(p.usuario_id);
    const itens = itensCol.find((i) => i.pedido_id === p.id);
    return {
      id: p.id, usuarioId: p.usuario_id, usuarioNome: u?.nome ?? '',
      // Não expõe e-mail do cliente na lista de pedidos (LGPD).
      totalCentavos: p.total_centavos, status: p.status,
      descontoCentavos: p.desconto_centavos, criadoEm: p.criado_em,
      itens: itens.length,
    };
  }).sort((a, b) => (b.criadoEm ?? '').localeCompare(a.criadoEm ?? ''));
  return res.json(result);
});

ordersRouter.get('/:id/meu', requireAuth, (req: AuthRequest, res: Response) => {
  // Acompanhamento do pedido PELO DONO — mesma forma do detalhe admin, mas
  // restrito ao próprio usuário (404 se não for dele, sem vazar dados).
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  const db = getDb();
  const p = db.collection<PedidoRow>('pedidos').findById(id);
  if (!p || p.usuario_id !== req.user!.id) return res.status(404).json({ erro: 'Nao encontrado.' });
  const itens = db.collection<PedidoItemRow>('pedido_itens').find((i) => i.pedido_id === id);
  const usuario = db.collection<UsuarioRow>('usuarios').findById(p.usuario_id);
  return res.json({
    id: p.id, usuarioNome: usuario?.nome ?? '',
    totalCentavos: p.total_centavos, status: p.status,
    descontoCentavos: p.desconto_centavos, criadoEm: p.criado_em,
    cupomId: p.cupom_id,
    itens: itens.map((i) => ({
      id: i.id, tipo: i.tipo, produtoId: i.produto_id, nome: i.nome,
      precoUnitarioCentavos: i.preco_unitario_centavos, quantidade: i.quantidade,
      tamanho: i.tamanho,
      subtotalCentavos: i.subtotal_centavos, dataVisita: i.data_visita,
    })),
  });
});

ordersRouter.get('/:id', requireAdmin, (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  const db = getDb();
  const p = db.collection<PedidoRow>('pedidos').findById(id);
  if (!p) return res.status(404).json({ erro: 'Nao encontrado.' });
  const u = db.collection<UsuarioRow>('usuarios').findById(p.usuario_id);
  const itens = db.collection<PedidoItemRow>('pedido_itens').find((i) => i.pedido_id === id);
  return res.json({
    id: p.id, usuarioId: p.usuario_id, usuarioNome: u?.nome ?? '',
    totalCentavos: p.total_centavos, status: p.status,
    descontoCentavos: p.desconto_centavos, criadoEm: p.criado_em,
    cupomId: p.cupom_id, pagamentoId: p.pagamento_id, provedor: p.pagamento_provedor,
    itens: itens.map((i) => ({
      id: i.id, tipo: i.tipo, produtoId: i.produto_id, nome: i.nome,
      precoUnitarioCentavos: i.preco_unitario_centavos, quantidade: i.quantidade,
      tamanho: i.tamanho, subtotalCentavos: i.subtotal_centavos,
      dataVisita: i.data_visita,
    })),
  });
});

/**
 * Status financeiros que NÃO podem ser setados via PATCH genérico — exigem
 * endpoints dedicados que executam o pipeline financeiro completo (consumir
 * reservas, baixar estoque, emitir ingressos, auditoria). Impede "pagamento
 * fictício" por alteração administrativa direta.
 */
const FINANCIAL_STATUSES = new Set<string>([
  PaymentStatus.PAGO, PaymentStatus.REEMBOLSADO,
  PaymentStatus.AGUARDANDO, PaymentStatus.PAGO_SEM_ESTOQUE,
]);

/**
 * Alteração de status (admin) — apenas transições NÃO financeiras.
 * Permitido: cancelado (libera reservas), enviado, entregado, falhou.
 * Bloqueado: pago, reembolsado, aguardando_pagamento, pago_sem_estoque
 * (use /confirmar-pagamento ou /reembolsar).
 */
ordersRouter.patch('/:id/status', requireAdmin, (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  const status = validarStatusPedido(req.body?.status);
  if (!status) return res.status(400).json({ erro: 'Status invalido.' });
  if (FINANCIAL_STATUSES.has(status)) {
    return res.status(400).json({
      erro: `Status '${status}' e financeiro. Use /pedidos/${id}/confirmar-pagamento ou /pedidos/${id}/reembolsar.`,
    });
  }
  const db = getDb();
  const atual = db.collection<PedidoRow>('pedidos').findById(id);
  if (!atual) return res.status(404).json({ erro: 'Nao encontrado.' });
  if (!canTransition(atual.status, status)) {
    return res.status(409).json({ erro: `Transicao '${atual.status}' -> '${status}' nao permitida.` });
  }

  try {
    db.tx(() => {
      const ok = db.collection<PedidoRow>('pedidos').update(id, { status });
      if (!ok) throw new Error('NAO_ENCONTRADO');
      // Cancelamento libera reservas ativas (devolve à disponibilidade).
      if (status === PaymentStatus.CANCELADO) {
        db.collection<ReservaEstoqueRow>('reservas_estoque').updateWhere(
          (r) => r.pedido_id === id && r.status === 'ativa',
          { status: 'cancelada' },
        );
      }
    });
  } catch (e) {
    if (e instanceof Error && e.message === 'NAO_ENCONTRADO') {
      return res.status(404).json({ erro: 'Nao encontrado.' });
    }
    console.error('[orders/status]', e instanceof Error ? e.message : e);
    return res.status(500).json({ erro: 'Erro ao alterar status.' });
  }

  auditLog(req.user!.id, 'alteracao_status_pedido', `Pedido #${id} -> ${status}`, req.ip);
  return res.json({ ok: true });
});

/**
 * Confirmação MANUAL de pagamento (admin) — executa o MESMO pipeline do webhook:
 * validação financeira (valor/moeda/provedor), transição para 'pago', consumo de
 * reservas, emissão de ingressos. NÃO é um "pagamento fictício": exige
 * transaction_id e amount conferidos contra o pedido.
 *
 * Uso: quando o provedor não envia webhook ou para reconciliação. Auditado.
 */
ordersRouter.post('/:id/confirmar-pagamento', requireAdmin, async (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  const { transactionId, amount, amount_cents, amountCents, currency, provider } = req.body ?? {};
  if (!transactionId || typeof transactionId !== 'string') {
    return res.status(400).json({ erro: 'transactionId obrigatorio.' });
  }
  const db = getDb();
  const pedido = db.collection<PedidoRow>('pedidos').findById(id);
  if (!pedido) return res.status(404).json({ erro: 'Nao encontrado.' });
  const rawCents = amount_cents ?? amountCents;
  const cents = rawCents != null ? (Number.isInteger(Number(rawCents)) ? Number(rawCents) : toCents(rawCents)) : toCents(amount);
  const eventId = `admin-${req.user!.id}-${Date.now()}-${id}`;
  try {
    const result = await confirmarPagamento(id, eventId, {
      transactionId: String(transactionId).slice(0, 200),
      amountCents: cents,
      currency: (typeof currency === 'string' ? currency : 'BRL').toUpperCase(),
      provider: normalizeProvider(provider),
    });
    auditLog(req.user!.id, 'admin_confirmar_pagamento',
      `Pedido #${id} confirmado manualmente -> ${result.status}`, req.ip);
    return res.json({ ok: true, status: result.status, shortage: result.shortage });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const httpStatus = msg.startsWith('FINANC:') ? 422 : msg.startsWith('STATE:') ? 409 : 500;
    return res.status(httpStatus).json({ erro: msg.replace(/^(FINANC|STATE): /, '') });
  }
});

/**
 * Reembolso MANUAL (admin) — marca 'reembolsado', devolve estoque consumido,
 * invalida ingressos 'valido'. Idempotente. Auditado.
 */
ordersRouter.post('/:id/reembolsar', requireAdmin, async (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  const eventId = `admin-refund-${req.user!.id}-${Date.now()}-${id}`;
  try {
    await reembolsarPedido(id, eventId);
    auditLog(req.user!.id, 'admin_reembolso', `Pedido #${id} reembolsado manualmente`, req.ip);
    return res.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const httpStatus = msg.startsWith('STATE:') ? 409 : 500;
    return res.status(httpStatus).json({ erro: msg.replace(/^STATE: /, '') });
  }
});

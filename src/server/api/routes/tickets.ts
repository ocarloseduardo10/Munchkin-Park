/**
 * Tickets routes — tipos de ingresso + compra (pedido pendente + confirmação via webhook).
 *
 * Melhorias v3.1 (auditoria):
 *  - Pedido NUNCA nasce "pago". Status inicial: 'aguardando_pagamento'.
 *  - Ingressos com QR Code NÃO são gerados no checkout — apenas após o webhook
 *    confirmar pagamento (rota /api/webhooks/pagamento).
 *  - Preço validado no servidor.
 *  - Em ambiente de testes (sem credenciais reais), o admin pode marcar manualmente
 *    como pago via PATCH /pedidos/:id/status (auditado) — mas o fluxo normal
 *    exige confirmação externa autenticada.
 *  - Validação de QR: ingresso só pode ser usado se pedido estiver 'pago'.
 *  - Rotas administrativas usam requireAdmin.
 */
import { Router, Response } from 'express';
import QRCode from 'qrcode';
import { getDb } from '../db';
import { IngressoRow, IngressoCompradoRow, PedidoRow, PedidoItemRow } from '../db';
import type { Collection } from '../store';
import { generateTicketCode } from '../auth';
import { AuthRequest, requireAuth, requireAdmin, auditLog } from '../middleware';
import { validarInteiroPositivo, validarCentavos } from '../validation';

export const ticketsRouter = Router();

function mapIngresso(r: IngressoRow) {
  return {
    id: r.id, tipo: r.tipo, nome: r.nome, precoCentavos: r.preco_centavos,
    validoDias: r.valido_dias, img: r.img, descricao: r.descricao, ativo: r.ativo === 1,
  };
}

ticketsRouter.get('/', (_req, res: Response) => {
  const rows = getDb().collection<IngressoRow>('ingressos').find((i) => i.ativo === 1);
  return res.json(rows.map(mapIngresso));
});

/**
 * Compra ingressos — cria pedido PENDENTE (status 'aguardando_pagamento').
 * NÃO gera ingressos/QR aqui — só após webhook confirmar pagamento.
 */
ticketsRouter.post('/comprar', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { ingressoTipoId, quantidade, dataVisita } = req.body ?? {};
    if (!validarInteiroPositivo(ingressoTipoId, 1, 99999999)) {
      return res.status(400).json({ erro: 'Ingresso invalido.' });
    }
    if (!validarInteiroPositivo(quantidade, 1, 10)) {
      return res.status(400).json({ erro: 'Quantidade invalida (1-10).' });
    }
    if (!dataVisita || typeof dataVisita !== 'string') {
      return res.status(400).json({ erro: 'Data de visita obrigatoria.' });
    }
    const dv = new Date(dataVisita);
    if (isNaN(dv.getTime())) return res.status(400).json({ erro: 'Data de visita invalida.' });
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    if (dv < hoje) return res.status(400).json({ erro: 'Data de visita invalida (passado).' });

    const db = getDb();
    const ingresso = db.collection<IngressoRow>('ingressos').findOne(
      (i) => i.id === Number(ingressoTipoId) && i.ativo === 1,
    );
    if (!ingresso) return res.status(404).json({ erro: 'Tipo de ingresso nao encontrado.' });

    // PREÇO do servidor, não do cliente! Matemática inteira (centavos).
    const totalCentavos = ingresso.preco_centavos * quantidade;

    const now = new Date().toISOString();
    let pedidoId = 0;
    db.tx(() => {
      const pedidos = db.collection<PedidoRow>('pedidos');
      const pedido = pedidos.insert({
        usuario_id: req.user!.id, total_centavos: totalCentavos,
        status: 'aguardando_pagamento',  // NUNCA 'pago'!
        pagamento_id: null,
        pagamento_provedor: 'pagseguro_test',  // ambiente de testes
        cupom_id: null, desconto_centavos: 0, criado_em: now,
      });
      pedidoId = pedido.id;

      db.collection<PedidoItemRow>('pedido_itens').insert({
        pedido_id: pedido.id, tipo: 'ingresso', produto_id: ingresso.id,
        nome: ingresso.nome, preco_unitario_centavos: ingresso.preco_centavos,
        quantidade, subtotal_centavos: totalCentavos,
        tamanho: null,
        data_visita: dataVisita,  // preserva a data escolhida pelo cliente
      });
    });

    auditLog(req.user!.id, 'compra_ingressos_pendente',
      `Pedido #${pedidoId}: ${quantidade}x ${ingresso.nome} - aguardando pagamento`, req.ip);

    return res.status(201).json({
      pedidoId, totalCentavos,
      status: 'aguardando_pagamento',
      mensagem: 'Pedido criado. Ingressos serao liberados apos confirmacao de pagamento.',
      // Em ambiente de testes, o frontend exibe "Aguardando pagamento".
      // Integração real: redireciona para gateway de pagamento e webhook confirma.
      ingressos: [],  // Vazio — gerados após webhook.
    });
  } catch (e) {
    console.error('[tickets/comprar]', e instanceof Error ? e.message : e);
    return res.status(500).json({ erro: 'Erro ao processar compra.' });
  }
});

/**
 * Libera ingressos com QR Code para um pedido — chamado INTERNAMENTE após o
 * webhook confirmar pagamento. Não exposto como rota pública.
 *
 * Idempotente por quantidade e RESUMÍVEL:
 *  - Fase 1 (síncrona, TRANSACIONAL): garante que existam exatamente
 *    `item.quantidade` registros por item de ingresso, com códigos ÚNICOS
 *    (verificação contra a collection + retry — QR Codes duplicados são
 *    impossíveis). Faltantes são inseridos com QR vazio (placeholder).
 *    Síncrono => sem race entre contagem e inserção.
 *  - Fase 2 (assíncrona): gera o QR Code (data URL) para todo registro com
 *    qr_code vazio (inclui os recém-inseridos e quaisquer de uma tentativa
 *    anterior interrompida). Atualiza o registro.
 *  - Lock por pedidoId impede geração duplicada por chamadas concorrentes/
 *    reentrantes (a primeira chamada emite tudo; as demais aguardam/retornam).
 *
 * Uma falha no meio da Fase 2 deixa registros com QR vazio; uma retomada
 * (redelivery do webhook) regenera apenas os QR faltantes — sem duplicar
 * ingressos nem códigos.
 */
const _emittingTickets = new Set<number>();

/**
 * Gera um código de ingresso garantidamente ÚNICO: gera, confere contra a
 * collection e regenera em caso de colisão (improvável, mas defensível —
 * QR Code duplicado permitiria entrada dupla no parque).
 */
function gerarCodigoUnico(ingCompCol: Collection<IngressoCompradoRow>): string {
  for (let tentativa = 0; tentativa < 10; tentativa++) {
    const codigo = generateTicketCode();
    const existe = ingCompCol.findOne((i) => i.codigo === codigo);
    if (!existe) return codigo;
  }
  // Colisão 10x seguidas é estatisticamente impossível — falha explícita.
  throw new Error('Falha ao gerar codigo de ingresso unico.');
}

export async function liberarIngressosDoPedido(pedidoId: number): Promise<void> {
  // Lock reentrante: se já está emitindo para este pedido, a chamada em curso
  // cuidará de completar; retorna (idempotente).
  if (_emittingTickets.has(pedidoId)) return;
  _emittingTickets.add(pedidoId);
  try {
    const db = getDb();
    const pedido = db.collection<PedidoRow>('pedidos').findById(pedidoId);
    if (!pedido) throw new Error('Pedido nao encontrado');
    if (pedido.status !== 'pago') throw new Error('Pedido nao esta pago');

    const itens = db.collection<PedidoItemRow>('pedido_itens')
      .find((i) => i.pedido_id === pedidoId && i.tipo === 'ingresso');
    const ingCompCol = db.collection<IngressoCompradoRow>('ingressos_comprados');
    const ingressosCol = db.collection<IngressoRow>('ingressos');
    const now = new Date().toISOString();

    // Fase 1 (síncrona, TRANSACIONAL): insere placeholders para os slots
    // faltantes de cada item — commit atômico (tudo ou nada).
    db.tx(() => {
      for (const item of itens) {
        const ingresso = ingressosCol.findById(item.produto_id);
        if (!ingresso) continue;
        const dataVisita = item.data_visita ?? new Date().toISOString().slice(0, 10);
        const existentes = ingCompCol.find(
          (i) => i.pedido_id === pedidoId && i.ingresso_tipo_id === ingresso.id,
        );
        const faltam = Math.max(0, item.quantidade - existentes.length);
        for (let k = 0; k < faltam; k++) {
          const codigo = gerarCodigoUnico(ingCompCol);
          // qr_code vazio — preenchido na Fase 2 (resumível).
          ingCompCol.insert({
            pedido_id: pedido.id, usuario_id: pedido.usuario_id, ingresso_tipo_id: ingresso.id,
            data_visita: dataVisita, codigo, qr_code: '', status: 'valido',
            usado_em: null, criado_em: now,
          });
        }
      }
    });

    // Fase 2 (assíncrona): gera QR para registros com qr_code vazio.
    const semQr = ingCompCol.find((i) => i.pedido_id === pedidoId && !i.qr_code);
    for (const rec of semQr) {
      const ingresso = ingressosCol.findById(rec.ingresso_tipo_id);
      const qrData = JSON.stringify({
        codigo: rec.codigo, pedidoId: pedido.id,
        ingressoTipo: ingresso?.tipo ?? '', dataVisita: rec.data_visita,
        usuarioId: pedido.usuario_id,
      });
      const qrCode = await QRCode.toDataURL(qrData, { width: 256, margin: 1 });
      ingCompCol.update(rec.id, { qr_code: qrCode });
    }
  } finally {
    _emittingTickets.delete(pedidoId);
  }
}

ticketsRouter.get('/meus', requireAuth, (req: AuthRequest, res: Response) => {
  const db = getDb();
  const rows = db.collection<IngressoCompradoRow>('ingressos_comprados').find(
    (i) => i.usuario_id === req.user!.id,
  );
  const ingressos = db.collection<IngressoRow>('ingressos');
  const pedidos = db.collection<PedidoRow>('pedidos');
  const result = rows.map((ic) => {
    const ing = ingressos.findById(ic.ingresso_tipo_id);
    const ped = pedidos.findById(ic.pedido_id);
    return {
      id: ic.id, codigo: ic.codigo, qrCode: ic.qr_code, dataVisita: ic.data_visita,
      status: ic.status, usadoEm: ic.usado_em, ingressoNome: ing?.nome ?? '',
      tipo: ing?.tipo ?? '', img: ing?.img ?? '', criadoEm: ic.criado_em,
      pedidoStatus: ped?.status ?? '',
    };
  }).sort((a, b) => (b.criadoEm ?? '').localeCompare(a.criadoEm ?? ''));
  return res.json(result);
});

/**
 * Valida ingresso na entrada do parque.
 *  - Requer admin.
 *  - Ingresso deve existir, estar 'valido' (não usado).
 *  - O pedido do ingresso deve estar 'pago' (defesa em profundidade).
 *  - Marca como 'usado' (impede reutilização).
 */
ticketsRouter.post('/validar', requireAdmin, (req: AuthRequest, res: Response) => {
  const { codigo } = req.body ?? {};
  if (!codigo || typeof codigo !== 'string' || codigo.length > 100) {
    return res.status(400).json({ erro: 'Codigo obrigatorio.' });
  }
  const db = getDb();
  const ing = db.collection<IngressoCompradoRow>('ingressos_comprados').findOne((i) => i.codigo === codigo);
  if (!ing) return res.status(404).json({ erro: 'Ingresso nao encontrado.' });
  if (ing.status === 'usado') {
    return res.status(409).json({ erro: 'Ingresso ja utilizado.', usadoEm: ing.usado_em });
  }
  if (ing.status === 'reembolsado') {
    return res.status(409).json({ erro: 'Ingresso reembolsado.' });
  }
  // Verifica que o pedido está pago (defesa em profundidade).
  const pedido = db.collection<PedidoRow>('pedidos').findById(ing.pedido_id);
  if (!pedido || pedido.status !== 'pago') {
    return res.status(403).json({ erro: 'Ingresso nao liberado: pagamento nao confirmado.' });
  }
  // Validação de uso único ATÔMICA: check-and-set em um único updateWhere.
  // Mesmo sob concorrência (futura), apenas uma chamada transita 'valido'->'usado'.
  const agora = new Date().toISOString();
  const n = db.collection<IngressoCompradoRow>('ingressos_comprados').updateWhere(
    (i) => i.id === ing.id && i.status === 'valido',
    { status: 'usado', usado_em: agora },
  );
  if (n === 0) {
    // Entre o findOne e o update, outra chamada alterou o estado.
    return res.status(409).json({ erro: 'Ingresso ja utilizado.' });
  }
  // Log sem o código completo — apenas hash para auditoria.
  auditLog(req.user!.id, 'validacao_ingresso', `Ingresso ID ${ing.id}`, req.ip);
  return res.json({ ok: true, message: 'Ingresso validado com sucesso.' });
});

ticketsRouter.post('/', requireAdmin, (req: AuthRequest, res: Response) => {
  const { tipo, nome, precoCentavos, validoDias, img, descricao } = req.body ?? {};
  if (!nome || typeof nome !== 'string') return res.status(400).json({ erro: 'Nome obrigatorio.' });
  if (!validarCentavos(precoCentavos)) {
    return res.status(400).json({ erro: 'Preco invalido (inteiro em centavos).' });
  }
  const novo = getDb().collection<IngressoRow>('ingressos').insert({
    tipo: tipo ?? 'dia_util', nome: nome.slice(0, 100), preco_centavos: precoCentavos,
    valido_dias: validoDias ?? '', img: img ?? '', descricao: descricao ?? '', ativo: 1,
  });
  auditLog(req.user!.id, 'criacao_ingresso', `Ingresso ID ${novo.id}`, req.ip);
  return res.status(201).json({ id: novo.id });
});

ticketsRouter.put('/:id', requireAdmin, (req: AuthRequest, res: Response) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ erro: 'ID invalido.' });
  const { tipo, nome, precoCentavos, validoDias, img, descricao, ativo } = req.body ?? {};
  if (typeof nome !== 'string' || !validarCentavos(precoCentavos)) {
    return res.status(400).json({ erro: 'Dados invalidos (preco inteiro em centavos).' });
  }
  const ok = getDb().collection<IngressoRow>('ingressos').update(id, {
    tipo: tipo ?? 'dia_util', nome: nome.slice(0, 100), preco_centavos: precoCentavos,
    valido_dias: validoDias ?? '', img: img ?? '', descricao: descricao ?? '',
    ativo: ativo ? 1 : 0,
  });
  if (!ok) return res.status(404).json({ erro: 'Nao encontrado.' });
  auditLog(req.user!.id, 'edicao_ingresso', `Ingresso ID ${id}`, req.ip);
  return res.json({ ok: true });
});

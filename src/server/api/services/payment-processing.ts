/**
 * Payment processing — pipeline de confirmação/reembolso de pagamentos.
 *
 * Módulo neutro (importado por webhooks e por orders/admin) para evitar
 * dependência circular. Reúne a lógica resumível/idempotente que antes vivia
 * no webhook:
 *  - confirmarPagamento: valida financeiramente, transiciona para 'pago',
 *    consome reservas, emite ingressos por quantidade (resumível).
 *  - reembolsar: marca 'reembolsado', devolve estoque consumido, invalida ingressos.
 *
 * Cada etapa é idempotente; uma retomada (redelivery do webhook ou reprocessamento
 * admin) continua de onde parou sem duplicar operações.
 */
import { getDb } from '../db';
import { PedidoRow, PedidoItemRow, EstoqueRow, ReservaEstoqueRow, IngressoCompradoRow } from '../db';
import { auditLog } from '../middleware';
import { liberarIngressosDoPedido } from '../routes/tickets';
import { disponivelEstoque } from '../stock';
import {
  PaymentStatus, canTransition, isPayableState, isTerminal,
  validateFinancials, verifyWithProvider, type FinancialPayload,
} from '../payments';

/**
 * Confirma pagamento de um pedido — pipeline resumível e idempotente.
 *
 * Etapas:
 *  1. Carrega pedido; rejeita estados terminais.
 *  2. Conferência financeira (valor/moeda/provedor/transaction_id vs pedido).
 *  3. Verificação servidor-servidor (quando há credenciais — documentada).
 *  4. Transição 'aguardando' -> 'pago' (idempotente).
 *  5. Consome reservas ativas + decrementa estoque (idempotente — só 'ativa').
 *  6. Emite ingressos por quantidade (idempotente — só faltantes).
 *  7. Auditoria.
 */
export async function confirmarPagamento(
  pedidoId: number,
  eventId: string,
  fin: FinancialPayload,
): Promise<{ status: string; shortage: boolean }> {
  const db = getDb();
  const pedido = db.collection<PedidoRow>('pedidos').findById(pedidoId);
  if (!pedido) throw new Error('Pedido nao encontrado');

  if (isTerminal(pedido.status)) {
    throw new Error('STATE: Pedido em status terminal — nao pode ser pago.');
  }
  if (!isPayableState(pedido.status)) {
    throw new Error('STATE: Estado atual nao permite processar pagamento.');
  }

  // 2. Conferência financeira efetiva (centavos inteiros vs centavos inteiros).
  const check = validateFinancials(pedido.total_centavos, pedido.pagamento_provedor, fin);
  if (!check.ok) {
    auditLog(pedido.usuario_id, 'pagamento_financeiro_rejeitado',
      `Pedido #${pedidoId}: ${check.motivo} (event ${eventId.slice(0, 16)})`, undefined);
    throw new Error(`FINANC: ${check.motivo}`);
  }

  // 3. Verificação servidor-servidor (documentada).
  if (fin.transactionId) {
    const sv = verifyWithProvider(fin.transactionId, fin.amountCents ?? 0);
    auditLog(pedido.usuario_id, 'pagamento_verificacao_provedor',
      `Pedido #${pedidoId}: serverVerified=${sv.serverVerified}`, undefined);
  }

  // 4-5. Transição + consumo de reservas (atômico em tx).
  let shortage = false;
  db.tx(() => {
    const pedidosCol = db.collection<PedidoRow>('pedidos');
    const atual = pedidosCol.findById(pedidoId);
    if (!atual) throw new Error('Pedido nao encontrado');
    if (isTerminal(atual.status)) throw new Error('STATE: Pedido terminal.');

    if (atual.status === PaymentStatus.AGUARDANDO) {
      if (!canTransition(atual.status, PaymentStatus.PAGO)) {
        throw new Error('STATE: Transicao para pago nao permitida.');
      }
      pedidosCol.update(pedidoId, { status: PaymentStatus.PAGO, pagamento_id: fin.transactionId });
    }

    // 5. Consome reservas ativas (idempotente — só status 'ativa').
    const itens = db.collection<PedidoItemRow>('pedido_itens').find((i) => i.pedido_id === pedidoId);
    const estoqueCol = db.collection<EstoqueRow>('estoque');
    const reservasCol = db.collection<ReservaEstoqueRow>('reservas_estoque');
    for (const item of itens) {
      if (item.tipo !== 'camiseta') continue;
      const reserva = reservasCol.findOne(
        (r) => r.pedido_id === pedidoId && r.camiseta_id === item.produto_id &&
               r.tamanho === item.tamanho && r.status === 'ativa',
      );
      if (!reserva) continue;
      const disp = disponivelEstoque(item.produto_id, reserva.tamanho, reserva.id);
      if (disp >= reserva.quantidade) {
        const est = estoqueCol.findOne(
          (e) => e.camiseta_id === item.produto_id && e.tamanho === reserva.tamanho,
        );
        if (est) {
          estoqueCol.update(est.id, { quantidade: est.quantidade - reserva.quantidade });
        }
        reservasCol.update(reserva.id, { status: 'consumida' });
      } else {
        // SHORTAGE: estoque insuficiente no momento da confirmação.
        // A reserva PERMANECE 'ativa' (unidades continuam cativas — ninguém
        // mais pode comprá-las) com expiração estendida: se o admin repor o
        // estoque e reprocessar (confirmar-pagamento), a reserva ainda existe
        // e o consumo succeede. Antes, a reserva era cancelada — o retry
        // reprocessava sem consumir estoque (pedido pago, itens nunca baixados).
        reservasCol.update(reserva.id, {
          expira_em: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
        });
        shortage = true;
      }
    }
    if (shortage) {
      pedidosCol.update(pedidoId, { status: PaymentStatus.PAGO_SEM_ESTOQUE });
    } else if (atual.status === PaymentStatus.PAGO_SEM_ESTOQUE) {
      // Todas as reservas foram consumidas nesta retomada — pedido OK.
      pedidosCol.update(pedidoId, { status: PaymentStatus.PAGO });
    }
  });

  // 6. Emite ingressos (idempotente por quantidade — só faltantes).
  const finalPedido = db.collection<PedidoRow>('pedidos').findById(pedidoId);
  if (finalPedido && finalPedido.status === PaymentStatus.PAGO) {
    await liberarIngressosDoPedido(pedidoId);
  }

  // 7. Auditoria.
  const statusFinal = db.collection<PedidoRow>('pedidos').findById(pedidoId)?.status ?? '';
  auditLog(pedido.usuario_id, 'pagamento_confirmado',
    `Pedido #${pedidoId} ${statusFinal}${shortage ? ' (com shortage de estoque)' : ''} (event: ${eventId.slice(0, 16)})`,
    undefined);
  return { status: statusFinal, shortage };
}

/**
 * Reembolso — idempotente. Marca 'reembolsado', devolve estoque consumido,
 * invalida ingressos 'valido' do pedido.
 */
export async function reembolsarPedido(pedidoId: number, eventId: string): Promise<void> {
  const db = getDb();
  const pedido = db.collection<PedidoRow>('pedidos').findById(pedidoId);
  if (!pedido) throw new Error('Pedido nao encontrado');
  if (pedido.status === PaymentStatus.REEMBOLSADO) return;
  if (!canTransition(pedido.status, PaymentStatus.REEMBOLSADO)) {
    throw new Error('STATE: Reembolso nao permitido neste estado.');
  }
  db.tx(() => {
    db.collection<PedidoRow>('pedidos').update(pedidoId, { status: PaymentStatus.REEMBOLSADO });
    const estoqueCol = db.collection<EstoqueRow>('estoque');
    const reservasCol = db.collection<ReservaEstoqueRow>('reservas_estoque');
    const consumidas = reservasCol.find((r) => r.pedido_id === pedidoId && r.status === 'consumida');
    for (const r of consumidas) {
      const est = estoqueCol.findOne((e) => e.camiseta_id === r.camiseta_id && e.tamanho === r.tamanho);
      if (est) estoqueCol.update(est.id, { quantidade: est.quantidade + r.quantidade });
      reservasCol.update(r.id, { status: 'cancelada' });
    }
    reservasCol.updateWhere(
      (r) => r.pedido_id === pedidoId && r.status === 'ativa', { status: 'cancelada' },
    );
    db.collection<IngressoCompradoRow>('ingressos_comprados').updateWhere(
      (i) => i.pedido_id === pedidoId && i.status === 'valido', { status: 'reembolsado' },
    );
  });
  auditLog(pedido.usuario_id, 'reembolso',
    `Pedido #${pedidoId} reembolsado (event: ${eventId.slice(0, 16)})`, undefined);
}

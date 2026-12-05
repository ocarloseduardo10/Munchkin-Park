/**
 * Stock — cálculo de disponibilidade de camisetas (reservas ativas).
 *
 * Disponibilidade real = estoque - SUM(reservas ativas NÃO expiradas).
 * Centralizado em módulo neutro para evitar dependência circular entre
 * orders (checkout) e webhooks/payment-processing (confirmação).
 */
import { getDb } from './db';
import { EstoqueRow, ReservaEstoqueRow } from './db';

/**
 * Disponibilidade de um (camisetaId, tamanho).
 * `excludeReservaId` exclui a própria reserva (usado ao consumir no webhook).
 */
export function disponivelEstoque(
  camisetaId: number,
  tamanho: string,
  excludeReservaId: number | null = null,
): number {
  const db = getDb();
  const est = db.collection<EstoqueRow>('estoque').findOne(
    (e) => e.camiseta_id === camisetaId && e.tamanho === tamanho,
  );
  const base = est?.quantidade ?? 0;
  const now = Date.now();
  const reservas = db.collection<ReservaEstoqueRow>('reservas_estoque').find(
    (r) =>
      r.camiseta_id === camisetaId &&
      r.tamanho === tamanho &&
      r.status === 'ativa' &&
      (excludeReservaId === null || r.id !== excludeReservaId) &&
      new Date(r.expira_em).getTime() > now,
  );
  const held = reservas.reduce((s, r) => s + r.quantidade, 0);
  return base - held;
}

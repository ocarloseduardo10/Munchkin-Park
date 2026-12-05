/**
 * Dashboard routes — métricas para o painel administrativo.
 *
 * v3.3.1 (correção): FATURAMENTO E MAIS-VENDIDOS contam APENAS pedidos com
 * pagamento confirmado (isRevenueStatus): pago, pago_sem_estoque, enviado,
 * entregue. Antes o filtro era apenas `status !== 'cancelado'` — pedidos em
 * `aguardando_pagamento` (ainda NÃO pagos), `falhou` e `reembolsados`
 * entravam no faturamento, inflando a receita exibida no admin.
 */
import { Router, Response } from 'express';
import { getDb } from '../db';
import { PedidoRow, IngressoCompradoRow, UsuarioRow, PedidoItemRow, IngressoRow, MensagemContatoRow } from '../db';
import { AuthRequest, requireAdmin } from '../middleware';
import { isRevenueStatus } from '../payments';

export const dashboardRouter = Router();

function isToday(iso: string): boolean {
  return new Date(iso).toDateString() === new Date().toDateString();
}

function isThisMonth(iso: string): boolean {
  const d = new Date(iso);
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
}

dashboardRouter.get('/resumo', requireAdmin, (_req: AuthRequest, res: Response) => {
  const db = getDb();
  const pedidos = db.collection<PedidoRow>('pedidos').all();
  const usuarios = db.collection<UsuarioRow>('usuarios').all();
  const ingressos = db.collection<IngressoCompradoRow>('ingressos_comprados').all();

  // Faturamento somado em CENTAVOS inteiros (sem erro de float) — apenas
  // pedidos PAGOS (dinheiro recebido). Pedidos aguardando pagamento NÃO são
  // receita; reembolsados saem da receita líquida.
  const pedidosPagos = pedidos.filter((p) => isRevenueStatus(p.status));
  const faturamentoHojeCentavos = pedidosPagos.filter((p) => p.criado_em && isToday(p.criado_em))
    .reduce((s, p) => s + p.total_centavos, 0);
  const faturamentoMesCentavos = pedidosPagos.filter((p) => p.criado_em && isThisMonth(p.criado_em))
    .reduce((s, p) => s + p.total_centavos, 0);

  return res.json({
    faturamentoHojeCentavos,
    faturamentoMesCentavos,
    // Contadores operacionais (não são afirmação de receita):
    totalPedidos: pedidos.length, // TODOS os pedidos, incluindo pendentes
    pedidosHoje: pedidos.filter((p) => p.criado_em && isToday(p.criado_em)).length,
    pedidosAguardandoPagamento: pedidos.filter((p) => p.status === 'aguardando_pagamento').length,
    pedidosPagos: pedidosPagos.length,
    totalUsuarios: usuarios.filter((u) => u.perfil_id === 2).length,
    totalIngressosVendidos: ingressos.length, // ingressos só existem pós-pagamento
    ingressosUsados: ingressos.filter((i) => i.status === 'usado').length,
  });
});

dashboardRouter.get('/faturamento', requireAdmin, (_req: AuthRequest, res: Response) => {
  const db = getDb();
  const pedidos = db.collection<PedidoRow>('pedidos').all();
  const trintaDiasAtras = new Date();
  trintaDiasAtras.setDate(trintaDiasAtras.getDate() - 30);

  // Soma em centavos inteiros por dia — APENAS pedidos pagos (venda efetivada).
  const porDia = new Map<string, { totalCentavos: number; pedidos: number }>();
  for (const p of pedidos) {
    if (!isRevenueStatus(p.status) || !p.criado_em) continue;
    const d = new Date(p.criado_em);
    if (d < trintaDiasAtras) continue;
    const key = d.toISOString().slice(0, 10);
    const exist = porDia.get(key) ?? { totalCentavos: 0, pedidos: 0 };
    exist.totalCentavos += p.total_centavos;
    exist.pedidos += 1;
    porDia.set(key, exist);
  }

  const result = Array.from(porDia.entries())
    .map(([data, v]) => ({ data, totalCentavos: v.totalCentavos, pedidos: v.pedidos }))
    .sort((a, b) => a.data.localeCompare(b.data));
  return res.json(result);
});

dashboardRouter.get('/produtos-mais-vendidos', requireAdmin, (_req: AuthRequest, res: Response) => {
  const db = getDb();
  // Só itens de pedidos PAGOS — pedidos pendentes/cancelados/reembolsados
  // não são "vendidos" (antes: todos os itens entravam no ranking).
  const pedidos = db.collection<PedidoRow>('pedidos');
  const pagos = new Set(pedidos.find((p) => isRevenueStatus(p.status)).map((p) => p.id));
  const itens = db.collection<PedidoItemRow>('pedido_itens')
    .find((i) => i.tipo === 'camiseta' && pagos.has(i.pedido_id));
  const porNome = new Map<string, { nome: string; quantidade: number; receitaCentavos: number }>();
  for (const i of itens) {
    const exist = porNome.get(i.nome) ?? { nome: i.nome, quantidade: 0, receitaCentavos: 0 };
    exist.quantidade += i.quantidade;
    exist.receitaCentavos += i.subtotal_centavos;
    porNome.set(i.nome, exist);
  }
  const result = Array.from(porNome.values())
    .sort((a, b) => b.receitaCentavos - a.receitaCentavos)
    .slice(0, 10);
  return res.json(result);
});

dashboardRouter.get('/ingressos-por-tipo', requireAdmin, (_req: AuthRequest, res: Response) => {
  const db = getDb();
  const ingressos = db.collection<IngressoCompradoRow>('ingressos_comprados').all();
  const tipos = db.collection<IngressoRow>('ingressos').all();
  const porTipo = new Map<number, { nome: string; tipo: string; vendidos: number; receitaCentavos: number }>();
  for (const t of tipos) {
    porTipo.set(t.id, { nome: t.nome, tipo: t.tipo, vendidos: 0, receitaCentavos: 0 });
  }
  for (const ic of ingressos) {
    const entry = porTipo.get(ic.ingresso_tipo_id);
    if (entry) {
      entry.vendidos += 1;
      const tipo = tipos.find((t) => t.id === ic.ingresso_tipo_id);
      if (tipo) entry.receitaCentavos += tipo.preco_centavos;
    }
  }
  const result = Array.from(porTipo.values()).sort((a, b) => b.vendidos - a.vendidos);
  return res.json(result);
});

dashboardRouter.get('/visitantes', requireAdmin, (_req: AuthRequest, res: Response) => {
  const db = getDb();
  const ingressos = db.collection<IngressoCompradoRow>('ingressos_comprados').all();
  const trintaDiasAtras = new Date();
  trintaDiasAtras.setDate(trintaDiasAtras.getDate() - 30);
  const porDia = new Map<string, number>();
  for (const ic of ingressos) {
    if (!ic.data_visita) continue;
    const d = new Date(ic.data_visita);
    if (d < trintaDiasAtras) continue;
    const key = ic.data_visita.slice(0, 10);
    porDia.set(key, (porDia.get(key) ?? 0) + 1);
  }
  const result = Array.from(porDia.entries())
    .map(([data, visitantes]) => ({ data, visitantes }))
    .sort((a, b) => a.data.localeCompare(b.data));
  return res.json(result);
});

dashboardRouter.get('/mensagens-pendentes', requireAdmin, (_req: AuthRequest, res: Response) => {
  const c = getDb().collection<MensagemContatoRow>('mensagens_contato').count((m) => m.status === 'recebida');
  return res.json({ pendentes: c });
});

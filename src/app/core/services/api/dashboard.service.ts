import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

const API_BASE = '/api';

export interface DashboardResumo {
  /** Faturamento APENAS de pedidos com pagamento confirmado (centavos). */
  faturamentoHojeCentavos: number;
  faturamentoMesCentavos: number;
  totalPedidos: number;
  pedidosHoje: number;
  /** Pedidos criados mas ainda NAO pagos (aguardando_pagamento). */
  pedidosAguardandoPagamento: number;
  /** Pedidos com pagamento confirmado (pago/pago_sem_estoque/enviado/entregue). */
  pedidosPagos: number;
  totalUsuarios: number;
  totalIngressosVendidos: number;
  ingressosUsados: number;
}

/** v3.3: valores monetários em CENTAVOS inteiros. */
export interface FaturamentoDia {
  data: string;
  totalCentavos: number;
  pedidos: number;
}

export interface ProdutoMaisVendido {
  nome: string;
  quantidade: number;
  receitaCentavos: number;
}

export interface IngressoPorTipo {
  nome: string;
  tipo: string;
  vendidos: number;
  receitaCentavos: number;
}

export interface VisitantesDia {
  data: string;
  visitantes: number;
}

/**
 * DashboardService — métricas para o painel administrativo.
 * Todas as consultas são no servidor; o cliente apenas exibe.
 */
@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly http = inject(HttpClient);

  resumo(): Observable<DashboardResumo> {
    return this.http.get<DashboardResumo>(`${API_BASE}/dashboard/resumo`);
  }

  faturamento(): Observable<FaturamentoDia[]> {
    return this.http.get<FaturamentoDia[]>(`${API_BASE}/dashboard/faturamento`);
  }

  produtosMaisVendidos(): Observable<ProdutoMaisVendido[]> {
    return this.http.get<ProdutoMaisVendido[]>(`${API_BASE}/dashboard/produtos-mais-vendidos`);
  }

  ingressosPorTipo(): Observable<IngressoPorTipo[]> {
    return this.http.get<IngressoPorTipo[]>(`${API_BASE}/dashboard/ingressos-por-tipo`);
  }

  visitantes(): Observable<VisitantesDia[]> {
    return this.http.get<VisitantesDia[]>(`${API_BASE}/dashboard/visitantes`);
  }

  mensagensPendentes(): Observable<{ pendentes: number }> {
    return this.http.get<{ pendentes: number }>(`${API_BASE}/dashboard/mensagens-pendentes`);
  }
}

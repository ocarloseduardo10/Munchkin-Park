import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { CarrinhoItem } from '../../models';

const API_BASE = '/api';

/** v3.3: todos os valores monetários em CENTAVOS inteiros. */
export interface PedidoCriadoItem {
  tipo: 'camiseta' | 'ingresso';
  produtoId: number;
  nome: string;
  precoUnitarioCentavos: number;
  quantidade: number;
  tamanho: string | null;
  dataVisita: string | null;
  subtotalCentavos: number;
}

export interface PedidoCriado {
  pedidoId: number;
  totalCentavos: number;
  descontoCentavos: number;
  status: string;
  itens: PedidoCriadoItem[];
  pagamentoUrl: string | null;
  reservaExpiraEm?: string;
  mensagem?: string;
}

export interface MeuPedidoItem {
  tipo: 'camiseta' | 'ingresso';
  nome: string;
  precoUnitarioCentavos: number;
  quantidade: number;
  tamanho: string | null;
  dataVisita: string | null;
  subtotalCentavos: number;
}

export interface MeuPedido {
  id: number;
  totalCentavos: number;
  status: string;
  descontoCentavos: number;
  criadoEm: string;
  itens: MeuPedidoItem[];
}

export interface PedidoDetalhe {
  id: number;
  usuarioNome: string;
  totalCentavos: number;
  status: string;
  descontoCentavos: number;
  criadoEm: string;
  cupomId: number | null;
  itens: PedidoCriadoItem[];
}

/**
 * OrdersService — checkout e histórico de pedidos.
 * O SERVIDOR valida preços e estoque; o cliente não confia nos preços locais.
 * v3.7: carrinho com camisetas E ingressos; acompanhamento do pedido pelo dono.
 */
@Injectable({ providedIn: 'root' })
export class OrdersService {
  private readonly http = inject(HttpClient);

  /** Envia o carrinho para checkout — servidor valida tudo. */
  checkout(itens: CarrinhoItem[], cupomCodigo?: string): Observable<PedidoCriado> {
    const payload = {
      itens: itens.map((i) =>
        i.tipo === 'ingresso'
          ? { tipo: 'ingresso', ingressoId: i.produtoId, quantidade: i.quantidade, dataVisita: i.dataVisita }
          : { tipo: 'camiseta', camisetaId: i.produtoId, tamanho: i.tamanho, quantidade: i.quantidade },
      ),
      cupomCodigo: cupomCodigo ?? null,
    };
    return this.http.post<PedidoCriado>(`${API_BASE}/pedidos`, payload);
  }

  /** Histórico de pedidos do usuário logado. */
  meusPedidos(): Observable<MeuPedido[]> {
    return this.http.get<MeuPedido[]>(`${API_BASE}/pedidos/meus`);
  }

  /** Detalhe do pedido para acompanhamento (dono do pedido). v3.7 */
  detalheMeu(pedidoId: number): Observable<PedidoDetalhe> {
    return this.http.get<PedidoDetalhe>(`${API_BASE}/pedidos/${pedidoId}/meu`);
  }

  /** Lista todos os pedidos (admin). v3.7 */
  listarAdmin(): Observable<PedidoDetalhe[]> {
    return this.http.get<PedidoDetalhe[]>(`${API_BASE}/pedidos`);
  }

  /** Detalhe de pedido (admin). v3.7 */
  detalheAdmin(pedidoId: number): Observable<PedidoDetalhe> {
    return this.http.get<PedidoDetalhe>(`${API_BASE}/pedidos/${pedidoId}`);
  }

  /** Confirma pagamento manualmente (admin) — executa pipeline financeiro.
   *  v3.3: valor em CENTAVOS inteiros (conferido contra pedido.total_centavos). */
  confirmarPagamento(pedidoId: number, transactionId: string, amountCentavos?: number): Observable<{ ok: boolean; status: string; shortage: boolean }> {
    return this.http.post<{ ok: boolean; status: string; shortage: boolean }>(
      `${API_BASE}/pedidos/${pedidoId}/confirmar-pagamento`,
      { transactionId, amountCentavos: amountCentavos ?? undefined },
    );
  }

  /** Reembolsa pedido (admin). v3.7 */
  reembolsar(pedidoId: number): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean }>(`${API_BASE}/pedidos/${pedidoId}/reembolsar`, {});
  }

  /** Altera status logístico (admin) — nunca financeiro. v3.7 */
  alterarStatus(pedidoId: number, status: string): Observable<{ ok: boolean }> {
    return this.http.patch<{ ok: boolean }>(`${API_BASE}/pedidos/${pedidoId}/status`, { status });
  }
}

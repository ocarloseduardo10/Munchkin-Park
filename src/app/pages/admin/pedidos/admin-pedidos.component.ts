import { ChangeDetectionStrategy, Component, PLATFORM_ID, computed, effect, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { OrdersService, PedidoDetalhe } from '../../../core/services/api/orders.service';
import { ToastService } from '../../../core/services/toast.service';
import { IconComponent, IconName } from '../../../shared/ui/icon/icon.component';
import { RealPipe } from '../../../shared/pipes/real.pipe';
import { DataBrPipe } from '../../../shared/pipes/data-br.pipe';

/**
 * AdminPedidosComponent — gestão de pedidos (v3.7).
 *
 * - Lista TODOS os pedidos com cliente, status e total.
 * - Confirmar pagamento (pipeline financeiro: consome reservas, baixa estoque,
 *   libera ingressos com QR Code) — POST /pedidos/:id/confirmar-pagamento.
 * - Reembolsar (devolve estoque, invalida ingressos).
 * - Cancelar / marcar enviado / entregue (status logístico via PATCH).
 */
@Component({
  selector: 'app-admin-pedidos',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, RealPipe, DataBrPipe],
  templateUrl: './admin-pedidos.component.html',
  styleUrl: './admin-pedidos.component.css',
})
export class AdminPedidosComponent {
  private readonly orders = inject(OrdersService);
  private readonly toast = inject(ToastService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  readonly pedidos = signal<PedidoDetalhe[]>([]);
  readonly carregando = signal(true);
  readonly processando = signal<number | null>(null);
  readonly filtroStatus = signal<'todos' | 'aguardando' | 'pago' | 'outros'>('todos');
  readonly aberto = signal<number | null>(null);

  readonly filtros = [
    { id: 'todos', label: 'Todos' },
    { id: 'aguardando', label: 'Aguardando pagamento' },
    { id: 'pago', label: 'Pagos' },
    { id: 'outros', label: 'Cancelados/Reembolsados' },
  ] as const;

  readonly pedidosFiltrados = computed<PedidoDetalhe[]>(() => {
    const f = this.filtroStatus();
    const lista = this.pedidos();
    switch (f) {
      case 'aguardando': return lista.filter((p) => p.status === 'aguardando_pagamento');
      case 'pago': return lista.filter((p) => p.status === 'pago' || p.status === 'pago_sem_estoque' || p.status === 'enviado' || p.status === 'entregado');
      case 'outros': return lista.filter((p) => p.status === 'cancelado' || p.status === 'reembolsado' || p.status === 'falhou');
      default: return lista;
    }
  });

  constructor() {
    if (this.isBrowser) {
      let init = false;
      effect(() => {
        if (init) return;
        init = true;
        this.carregar();
      });
    }
  }

  carregar(): void {
    this.carregando.set(true);
    this.orders.listarAdmin().subscribe({
      next: (data) => {
        this.pedidos.set(data);
        this.carregando.set(false);
      },
      error: () => {
        this.carregando.set(false);
        this.toast.erro('Erro', 'Não foi possível carregar os pedidos.');
      },
    });
  }

  setFiltro(f: 'todos' | 'aguardando' | 'pago' | 'outros'): void {
    this.filtroStatus.set(f);
  }

  alternar(id: number): void {
    this.aberto.update((a) => (a === id ? null : id));
  }

  /** Confirma pagamento — executa o pipeline financeiro completo no servidor. */
  confirmarPagamento(p: PedidoDetalhe): void {
    this.processando.set(p.id);
    const txId = `admin-manual-${p.id}-${Date.now()}`;
    this.orders.confirmarPagamento(p.id, txId, p.totalCentavos).subscribe({
      next: (resp) => {
        this.processando.set(null);
        this.toast.sucesso(
          'Pagamento confirmado!',
          `Pedido #${p.id} → ${this.rotuloStatus(resp.status)}${resp.shortage ? ' (estoque insuficiente — reembolso sugerido)' : ''}.`,
        );
        this.carregar();
      },
      error: (err) => {
        this.processando.set(null);
        this.toast.erro('Erro', err?.error?.erro ?? 'Não foi possível confirmar o pagamento.');
      },
    });
  }

  reembolsar(p: PedidoDetalhe): void {
    this.processando.set(p.id);
    this.orders.reembolsar(p.id).subscribe({
      next: () => {
        this.processando.set(null);
        this.toast.sucesso('Reembolsado', `Pedido #${p.id} reembolsado — estoque devolvido e ingressos invalidados.`);
        this.carregar();
      },
      error: (err) => {
        this.processando.set(null);
        this.toast.erro('Erro', err?.error?.erro ?? 'Não foi possível reembolsar.');
      },
    });
  }

  /** Status logístico: cancelado / enviado / entregado (nunca financeiro). */
  alterarStatus(p: PedidoDetalhe, status: string): void {
    this.processando.set(p.id);
    this.orders.alterarStatus(p.id, status).subscribe({
      next: () => {
        this.processando.set(null);
        this.toast.sucesso('Status atualizado', `Pedido #${p.id} → ${this.rotuloStatus(status)}.`);
        this.carregar();
      },
      error: (err) => {
        this.processando.set(null);
        this.toast.erro('Erro', err?.error?.erro ?? 'Não foi possível alterar o status.');
      },
    });
  }

  rotuloStatus(status: string): string {
    switch (status) {
      case 'aguardando_pagamento': return 'Aguardando pagamento';
      case 'pago': return 'Pago';
      case 'pago_sem_estoque': return 'Pago sem estoque';
      case 'enviado': return 'Enviado';
      case 'entregado': return 'Entregue';
      case 'cancelado': return 'Cancelado';
      case 'falhou': return 'Falhou';
      case 'reembolsado': return 'Reembolsado';
      default: return status;
    }
  }

  corStatus(status: string): string {
    switch (status) {
      case 'aguardando_pagamento': return 'bg-amber-100 text-amber-700';
      case 'pago': return 'bg-green-100 text-green-700';
      case 'pago_sem_estoque': return 'bg-blue-100 text-blue-700';
      case 'enviado': return 'bg-blue-100 text-blue-700';
      case 'entregado': return 'bg-green-100 text-green-700';
      case 'cancelado': return 'bg-red-100 text-red-700';
      case 'falhou': return 'bg-red-100 text-red-700';
      case 'reembolsado': return 'bg-gray-100 text-gray-600';
      default: return 'bg-gray-100 text-gray-600';
    }
  }

  iconeTipo(tipo: string): IconName {
    return tipo === 'ingresso' ? 'ticket' : 'shirt';
  }
}

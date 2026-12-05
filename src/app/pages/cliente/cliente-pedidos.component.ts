import { ChangeDetectionStrategy, Component, PLATFORM_ID, effect, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { OrdersService, MeuPedido } from '../../core/services/api/orders.service';
import { ToastService } from '../../core/services/toast.service';
import { PageHeroComponent } from '../../shared/ui/page-hero/page-hero.component';
import { IconComponent, IconName } from '../../shared/ui/icon/icon.component';
import { RealPipe } from '../../shared/pipes/real.pipe';
import { DataBrPipe } from '../../shared/pipes/data-br.pipe';

interface Passo {
  chave: string;
  rotulo: string;
  icone: IconName;
}

const PASSOS: Passo[] = [
  { chave: 'aguardando_pagamento', rotulo: 'Aguardando pagamento', icone: 'clock' },
  { chave: 'pago', rotulo: 'Pagamento confirmado', icone: 'check-circle' },
  { chave: 'enviado', rotulo: 'Enviado', icone: 'package' },
  { chave: 'entregado', rotulo: 'Entregue', icone: 'home' },
];

/** Índice do status na timeline (para marcar progresso). */
function indiceStatus(status: string): number {
  switch (status) {
    case 'aguardando_pagamento': return 0;
    case 'pago': return 1;
    case 'pago_sem_estoque': return 1; // pago, aguardando reestoque
    case 'enviado': return 2;
    case 'entregado': return 3;
    default: return -1; // cancelado / falhou / reembolsado — fora da linha feliz
  }
}

@Component({
  selector: 'app-cliente-pedidos',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PageHeroComponent, IconComponent, RealPipe, DataBrPipe],
  templateUrl: './cliente-pedidos.component.html',
  styleUrl: './cliente-pedidos.component.css',
})
export class ClientePedidosComponent {
  private readonly orders = inject(OrdersService);
  private readonly toast = inject(ToastService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  readonly pedidos = signal<MeuPedido[]>([]);
  readonly carregando = signal(true);
  /** Detalhe expandido (acompanhamento) de um pedido. */
  readonly aberto = signal<number | null>(null);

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
    this.orders.meusPedidos().subscribe({
      next: (data) => {
        this.pedidos.set(data);
        this.carregando.set(false);
      },
      error: () => {
        this.carregando.set(false);
        this.toast.erro('Erro', 'Não foi possível carregar seus pedidos.');
      },
    });
  }

  alternar(id: number): void {
    this.aberto.update((a) => (a === id ? null : id));
  }

  /** Rótulo amigável do status. */
  rotuloStatus(status: string): string {
    switch (status) {
      case 'aguardando_pagamento': return 'Aguardando pagamento';
      case 'pago': return 'Pago';
      case 'pago_sem_estoque': return 'Pago — aguardando estoque';
      case 'enviado': return 'Enviado';
      case 'entregado': return 'Entregue';
      case 'cancelado': return 'Cancelado';
      case 'falhou': return 'Falhou';
      case 'reembolsado': return 'Reembolsado';
      default: return status;
    }
  }

  /** Cor do chip de status. */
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

  getPassos(): Passo[] { return PASSOS; }
  indiceStatus(status: string): number { return indiceStatus(status); }

  /** Ícone do item conforme o tipo (camiseta/ingresso). */
  iconeTipo(tipo: string): IconName {
    return tipo === 'ingresso' ? 'ticket' : 'shirt';
  }

  /** Ícone de um passo da timeline: concluído → check; senão o ícone do passo. */
  iconePasso(passo: Passo, indice: number, status: string): IconName {
    return indice <= indiceStatus(status) ? 'check' : passo.icone;
  }
}

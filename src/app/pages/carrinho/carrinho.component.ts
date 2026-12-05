import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink, Router } from '@angular/router';
import { CartService } from '../../core/services/cart.service';
import { OrdersService, PedidoCriado } from '../../core/services/api/orders.service';
import { ToastService } from '../../core/services/toast.service';
import { IconComponent } from '../../shared/ui/icon/icon.component';
import { RealPipe } from '../../shared/pipes/real.pipe';
import { DataBrPipe } from '../../shared/pipes/data-br.pipe';

@Component({
  selector: 'app-carrinho',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, IconComponent, RealPipe, DataBrPipe],
  templateUrl: './carrinho.component.html',
  styleUrl: './carrinho.component.css',
})
export class CarrinhoComponent {
  readonly cart = inject(CartService);
  private readonly orders = inject(OrdersService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly processando = signal(false);
  readonly cupomCodigo = signal('');

  incrementar(linhaId: string): void {
    const item = this.cart.items().find((i) => i.linhaId === linhaId);
    if (item) this.cart.atualizarQuantidade(linhaId, item.quantidade + 1);
  }

  decrementar(linhaId: string): void {
    const item = this.cart.items().find((i) => i.linhaId === linhaId);
    if (item) this.cart.atualizarQuantidade(linhaId, item.quantidade - 1);
  }

  remover(linhaId: string): void {
    this.cart.remover(linhaId);
  }

  limpar(): void {
    this.cart.limpar();
  }

  setCupom(valor: string): void {
    this.cupomCodigo.set(valor.trim().toUpperCase());
  }

  /**
   * CORREÇÃO: checkout envia o carrinho para o backend.
   * O SERVIDOR valida preços, verifica estoque e cria o pedido.
   * O subtotal exibido no cliente é apenas uma estimativa — o total
   * real é calculado e retornado pelo servidor.
   */
  finalizar(): void {
    if (this.cart.vazio()) {
      this.toast.aviso('Carrinho vazio', 'Adicione itens antes de finalizar.');
      return;
    }
    this.processando.set(true);
    this.orders.checkout(this.cart.items(), this.cupomCodigo() || undefined).subscribe({
      next: (resp: PedidoCriado) => {
        this.processando.set(false);
        this.cart.limpar();
        const totalFmt = (resp.totalCentavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
        this.toast.sucesso(
          'Pedido criado!',
          `Total: R$ ${totalFmt}. Aguardando pagamento — acompanhe em Meus Pedidos.`,
        );
        void this.router.navigate(['/cliente/pedidos']);
      },
      error: (err) => {
        this.processando.set(false);
        const msg = err?.error?.erro ?? 'Erro ao finalizar pedido.';
        this.toast.erro('Erro no checkout', msg);
      },
    });
  }
}

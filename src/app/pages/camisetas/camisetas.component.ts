import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DataService } from '../../core/services/data.service';
import { CartService } from '../../core/services/cart.service';
import { ToastService } from '../../core/services/toast.service';
import { AuthService } from '../../core/services/auth.service';
import { PageHeroComponent } from '../../shared/ui/page-hero/page-hero.component';
import { IconComponent } from '../../shared/ui/icon/icon.component';
import { RealPipe } from '../../shared/pipes/real.pipe';
import { Camiseta } from '../../core/models';

@Component({
  selector: 'app-camisetas',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PageHeroComponent, IconComponent, RealPipe],
  templateUrl: './camisetas.component.html',
  styleUrl: './camisetas.component.css',
})
export class CamisetasComponent {
  private readonly data = inject(DataService);
  private readonly cart = inject(CartService);
  private readonly toast = inject(ToastService);
  readonly auth = inject(AuthService);

  readonly camisetas = this.data.camisetas;

  /** Tamanho selecionado por camiseta (id → tamanho). */
  private readonly _selecionado = signal<Record<number, string>>({});

  tamanhoSelecionado(c: Camiseta): string {
    return this._selecionado()[c.id] ?? '';
  }

  selecionar(id: number, tamanho: string): void {
    this._selecionado.update((map) => ({ ...map, [id]: tamanho }));
  }

  adicionar(c: Camiseta): void {
    const tamanho = this.tamanhoSelecionado(c);
    if (!tamanho) {
      this.toast.aviso('Escolha um tamanho', 'Selecione o tamanho antes de adicionar.');
      return;
    }
    this.cart.adicionar(c, tamanho);
    this.toast.sucesso('Adicionado ao carrinho!', `${c.nome} — tamanho ${tamanho}.`);
  }

  readonly totalItens = this.cart.quantidadeTotal;
}

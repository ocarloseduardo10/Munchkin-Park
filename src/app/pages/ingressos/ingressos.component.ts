import { ChangeDetectionStrategy, Component, PLATFORM_ID, computed, inject, signal, effect } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { DataService } from '../../core/services/data.service';
import { CartService } from '../../core/services/cart.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { PageHeroComponent } from '../../shared/ui/page-hero/page-hero.component';
import { IconComponent } from '../../shared/ui/icon/icon.component';
import { RealPipe } from '../../shared/pipes/real.pipe';

@Component({
  selector: 'app-ingressos',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PageHeroComponent, IconComponent, RealPipe],
  templateUrl: './ingressos.component.html',
  styleUrl: './ingressos.component.css',
})
export class IngressosComponent {
  private readonly data = inject(DataService);
  private readonly cart = inject(CartService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  readonly ingressos = this.data.ingressos;

  /**
   * CORREÇÃO: a data é calculada APENAS no browser, após a hidratação.
   * No servidor (pré-render), diaSemana é null (placeholder) para
   * evitar mismatch e data desatualizada.
   * Após hidratação, atualiza com a data real do cliente.
   */
  private readonly _hoje = signal<Date | null>(null);
  readonly diaSemana = computed(() => this._hoje()?.getDay() ?? null);
  readonly nomeDia = computed(() => {
    const d = this.diaSemana();
    if (d === null) return '';
    return ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'][d];
  });

  readonly tipoHoje = computed<'dia_util' | 'fim_de_semana' | null>(() => {
    const d = this.diaSemana();
    if (d === null) return null;
    if (d === 3 || d === 4 || d === 5) return 'dia_util';
    if (d === 0 || d === 6) return 'fim_de_semana';
    return null;
  });

  readonly dataSelecionada = signal<string>('');

  constructor() {
    // Só calcula a data no browser, após hidratação.
    // Isto resolve: (1) data desatualizada no pré-render, (2) mismatch SSR.
    if (this.isBrowser) {
      let init = false;
      effect(() => {
        if (init) return;
        init = true;
        this._hoje.set(new Date());
        // Data padrão = hoje + 1
        const amanha = new Date();
        amanha.setDate(amanha.getDate() + 1);
        this.dataSelecionada.set(amanha.toISOString().slice(0, 10));
      });
    }
  }

  /** Quantidade selecionada para cada ingresso. */
  private readonly _quantidades = signal<Record<number, number>>({});
  readonly quantidades = this._quantidades.asReadonly();

  setQuantidade(id: number, q: number): void {
    this._quantidades.update((m) => ({ ...m, [id]: Math.max(1, Math.min(10, q)) }));
  }

  getQuantidade(id: number): number {
    return this._quantidades()[id] ?? 1;
  }

  setDataVisita(data: string): void {
    this.dataSelecionada.set(data);
  }

  /** v3.7: ingressos vão para o CARRINHO (junto com camisetas) — o checkout
   * único cria o pedido; pagamento/acompanhamento em /meus-pedidos. */
  adicionarAoCarrinho(ingressoId: number): void {
    const ingresso = this.ingressos().find((i) => i.id === ingressoId);
    if (!ingresso) return;
    const q = this.getQuantidade(ingressoId);
    const data = this.dataSelecionada();
    if (!data) {
      this.toast.aviso('Selecione a data', 'Escolha a data da sua visita.');
      return;
    }
    this.cart.adicionarIngresso(ingresso, data, q);
    this.toast.sucesso(
      'Adicionado ao carrinho!',
      `${q}× ${ingresso.nome} — visita em ${this.formatarData(data)}.`,
    );
  }

  private formatarData(iso: string): string {
    const [a, m, d] = iso.split('-');
    return `${d}/${m}/${a}`;
  }
}

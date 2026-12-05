import { ChangeDetectionStrategy, Component, PLATFORM_ID, effect, inject, signal, computed } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { DashboardService, DashboardResumo, FaturamentoDia, ProdutoMaisVendido } from '../../../core/services/api/dashboard.service';
import { RealPipe } from '../../../shared/pipes/real.pipe';
import { IconComponent } from '../../../shared/ui/icon/icon.component';

@Component({
  selector: 'app-admin-dashboard',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RealPipe, IconComponent],
  templateUrl: './admin-dashboard.component.html',
  styleUrl: './admin-dashboard.component.css',
})
export class AdminDashboardComponent {
  private readonly dashboard = inject(DashboardService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  readonly resumo = signal<DashboardResumo | null>(null);
  readonly faturamento = signal<FaturamentoDia[]>([]);
  readonly produtos = signal<ProdutoMaisVendido[]>([]);
  readonly carregando = signal(true);

  readonly maxFaturamentoCentavos = computed(() => {
    const f = this.faturamento();
    return f.length ? Math.max(...f.map((d) => d.totalCentavos)) : 0;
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

  private carregar(): void {
    this.dashboard.resumo().subscribe({ next: (r) => this.resumo.set(r) });
    this.dashboard.faturamento().subscribe({
      next: (f) => { this.faturamento.set(f); this.carregando.set(false); },
      error: () => this.carregando.set(false),
    });
    this.dashboard.produtosMaisVendidos().subscribe({ next: (p) => this.produtos.set(p) });
  }

  formatarData(iso: string): string {
    const d = new Date(iso);
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  }
}

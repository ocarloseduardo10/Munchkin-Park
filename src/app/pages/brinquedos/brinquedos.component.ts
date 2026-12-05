import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DataService } from '../../core/services/data.service';
import { PageHeroComponent } from '../../shared/ui/page-hero/page-hero.component';
import { IconComponent } from '../../shared/ui/icon/icon.component';
import { DataBrPipe } from '../../shared/pipes/data-br.pipe';

@Component({
  selector: 'app-brinquedos',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PageHeroComponent, IconComponent, DataBrPipe],
  templateUrl: './brinquedos.component.html',
  styleUrl: './brinquedos.component.css',
})
export class BrinquedosComponent {
  private readonly data = inject(DataService);

  readonly brinquedos = this.data.brinquedos;

  /** Tags únicas para o filtro. */
  readonly tags = computed(() => {
    const set = new Set<string>();
    this.brinquedos().forEach((b) => b.tags?.forEach((t) => set.add(t)));
    return [...set];
  });

  readonly filtroTag = signal<string | null>(null);

  readonly filtrados = computed(() => {
    const tag = this.filtroTag();
    if (!tag) return this.brinquedos();
    return this.brinquedos().filter((b) => b.tags?.includes(tag));
  });

  /** Vocabulário de outros brinquedos (headline original). */
  readonly outros = [
    'Barca', 'Trem Fantasma', 'Roda Gigante', 'Tapete Voador', 'Casa dos Espelhos',
    'Montanha Russa Invertida', 'RaskaPuska', 'AutoPista', 'Free Fall', 'Big Tower',
    'Império das Águas',
  ];

  filtrar(tag: string): void {
    this.filtroTag.update((atual) => (atual === tag ? null : tag));
  }

  limpar(): void {
    this.filtroTag.set(null);
  }

  statusTexto(status?: string): string {
    switch (status) {
      case 'operante': return 'Operante';
      case 'manutencao': return 'Em manutenção';
      case 'breve': return 'Em breve';
      default: return 'Operante';
    }
  }
}

import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { DataService } from '../../../core/services/data.service';
import { ToastService } from '../../../core/services/toast.service';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { RealPipe } from '../../../shared/pipes/real.pipe';
import { Camiseta } from '../../../core/models';

const API_BASE = '/api';

@Component({
  selector: 'app-admin-camisetas',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, IconComponent, ConfirmDialogComponent, RealPipe],
  templateUrl: './admin-camisetas.component.html',
  styleUrl: './admin-camisetas.component.css',
})
export class AdminCamisetasComponent {
  private readonly data = inject(DataService);
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);

  readonly camisetas = this.data.camisetas;

  readonly busca = signal('');
  readonly filtrados = computed(() => {
    const q = this.busca().trim().toLowerCase();
    if (!q) return this.camisetas();
    return this.camisetas().filter((c) => c.nome.toLowerCase().includes(q));
  });

  readonly alvoRemocao = signal<Camiseta | null>(null);

  readonly mensagemRemocao = computed(() => {
    const a = this.alvoRemocao();
    return a ? `Tem certeza que deseja excluir "${a.nome}"?` : '';
  });

  confirmarRemocao(): void {
    const alvo = this.alvoRemocao();
    if (!alvo) return;
    this.http.delete(`${API_BASE}/camisetas/${alvo.id}`).subscribe({
      next: () => {
        this.alvoRemocao.set(null);
        this.toast.sucesso('Camiseta excluída', `${alvo.nome} foi removida.`);
        this.data.reload();
      },
      error: () => { this.toast.erro('Erro', 'Não foi possível excluir.'); },
    });
  }

  cancelarRemocao(): void {
    this.alvoRemocao.set(null);
  }
}

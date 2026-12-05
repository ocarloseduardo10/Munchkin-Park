import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { DataService } from '../../../core/services/data.service';
import { ToastService } from '../../../core/services/toast.service';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { Brinquedo } from '../../../core/models';

const API_BASE = '/api';

@Component({
  selector: 'app-admin-brinquedos',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, IconComponent, ConfirmDialogComponent],
  templateUrl: './admin-brinquedos.component.html',
  styleUrl: './admin-brinquedos.component.css',
})
export class AdminBrinquedosComponent {
  private readonly data = inject(DataService);
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);

  readonly brinquedos = this.data.brinquedos;

  readonly busca = signal('');
  readonly filtrados = computed(() => {
    const q = this.busca().trim().toLowerCase();
    if (!q) return this.brinquedos();
    return this.brinquedos().filter(
      (b) => b.nome.toLowerCase().includes(q) || b.descricao.toLowerCase().includes(q),
    );
  });

  readonly alvoRemocao = signal<Brinquedo | null>(null);

  readonly mensagemRemocao = computed(() => {
    const a = this.alvoRemocao();
    return a
      ? `Tem certeza que deseja excluir "${a.nome}"? Essa ação não pode ser desfeita.`
      : '';
  });

  confirmarRemocao(): void {
    const alvo = this.alvoRemocao();
    if (!alvo) return;
    this.http.delete(`${API_BASE}/brinquedos/${alvo.id}`).subscribe({
      next: () => {
        this.alvoRemocao.set(null);
        this.toast.sucesso('Brinquedo excluído', `${alvo.nome} foi removido.`);
        this.data.reload();
      },
      error: () => {
        this.toast.erro('Erro', 'Não foi possível excluir.');
      },
    });
  }

  cancelarRemocao(): void {
    this.alvoRemocao.set(null);
  }
}

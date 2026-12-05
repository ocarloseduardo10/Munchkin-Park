import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { DataService } from '../../../core/services/data.service';
import { ToastService } from '../../../core/services/toast.service';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';

interface Manutencao {
  id: number; brinquedo_id: number; tipo: string; descricao: string | null;
  responsavel: string | null; data: string; status: string;
  proxima_inspecao: string | null; criado_em: string;
}

const API_BASE = '/api';

@Component({
  selector: 'app-admin-manutencao',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, ConfirmDialogComponent],
  templateUrl: './admin-manutencao.component.html',
  styleUrl: './admin-manutencao.component.css',
})
export class AdminManutencaoComponent {
  private readonly data = inject(DataService);
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);

  readonly brinquedos = this.data.brinquedos;
  readonly manutencoes = signal<Manutencao[]>([]);
  readonly carregando = signal(true);
  readonly alvoRemocao = signal<Manutencao | null>(null);

  readonly form = signal({
    brinquedoId: 0, tipo: 'preventiva', descricao: '', responsavel: '',
    data: new Date().toISOString().slice(0, 10), status: 'concluida', proximaInspecao: '',
  });
  readonly enviando = signal(false);

  readonly ordenadas = computed(() =>
    [...this.manutencoes()].sort((a, b) => (b.data ?? '').localeCompare(a.data ?? '')),
  );

  nomeBrinquedo(id: number): string {
    return this.brinquedos().find((b) => b.id === id)?.nome ?? `#${id}`;
  }

  constructor() {
    this.carregar();
  }

  private carregar(): void {
    this.carregando.set(true);
    this.http.get<Manutencao[]>(`${API_BASE}/manutencoes`).subscribe({
      next: (lista) => { this.manutencoes.set(lista); this.carregando.set(false); },
      error: () => { this.carregando.set(false); this.toast.erro('Erro', 'Não foi possível carregar manutenções.'); },
    });
  }

  setCampo(campo: 'tipo' | 'descricao' | 'responsavel' | 'data' | 'status' | 'proximaInspecao', v: string): void {
    this.form.update((f) => ({ ...f, [campo]: v }));
  }

  setBrinquedo(v: string): void {
    this.form.update((f) => ({ ...f, brinquedoId: Number(v) }));
  }

  criar(): void {
    const f = this.form();
    if (!f.brinquedoId) { this.toast.erro('Campo obrigatório', 'Selecione um brinquedo.'); return; }
    this.enviando.set(true);
    this.http.post(`${API_BASE}/manutencoes`, {
      brinquedoId: f.brinquedoId, tipo: f.tipo, descricao: f.descricao,
      responsavel: f.responsavel, data: f.data, status: f.status,
      proximaInspecao: f.proximaInspecao || null,
    }).subscribe({
      next: () => {
        this.enviando.set(false);
        this.form.set({
          brinquedoId: 0, tipo: 'preventiva', descricao: '', responsavel: '',
          data: new Date().toISOString().slice(0, 10), status: 'concluida', proximaInspecao: '',
        });
        this.toast.sucesso('Manutenção registrada', 'Registro adicionado.');
        this.carregar();
        this.data.reload();
      },
      error: (e) => {
        this.enviando.set(false);
        this.toast.erro('Erro', e?.error?.erro ?? 'Não foi possível registrar a manutenção.');
      },
    });
  }

  confirmarRemocao(): void {
    const alvo = this.alvoRemocao();
    if (!alvo) return;
    this.http.delete(`${API_BASE}/manutencoes/${alvo.id}`).subscribe({
      next: () => {
        this.alvoRemocao.set(null);
        this.toast.sucesso('Registro excluído', 'Manutenção removida.');
        this.carregar();
      },
      error: () => { this.toast.erro('Erro', 'Não foi possível excluir.'); },
    });
  }

  cancelarRemocao(): void {
    this.alvoRemocao.set(null);
  }
}

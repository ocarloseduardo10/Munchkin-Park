import { ChangeDetectionStrategy, Component, computed, inject, signal, PLATFORM_ID, effect } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { ToastService } from '../../../core/services/toast.service';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { DataBrPipe } from '../../../shared/pipes/data-br.pipe';

const API_BASE = '/api';

interface UsuarioLista {
  id: number;
  nome: string;
  email: string;
  sexo: string;
  dtnasc: string;
  telefone: string;
  ende: string;
  cidade: string;
  estado: string;
  bairro: string;
  pais: string;
  cpf: string;
  perfilId: number;
  ativo: number;
  criadoEm: string;
}

@Component({
  selector: 'app-admin-usuarios',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, IconComponent, ConfirmDialogComponent, DataBrPipe],
  templateUrl: './admin-usuarios.component.html',
  styleUrl: './admin-usuarios.component.css',
})
export class AdminUsuariosComponent {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  readonly _usuarios = signal<UsuarioLista[]>([]);
  readonly usuarios = this._usuarios.asReadonly();

  readonly busca = signal('');
  readonly filtrados = computed(() => {
    const q = this.busca().trim().toLowerCase();
    const lista = this._usuarios().filter((u) => u.perfilId === 2); // apenas clientes
    if (!q) return lista;
    return lista.filter((u) =>
      u.nome.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.cidade.toLowerCase().includes(q),
    );
  });

  readonly alvoRemocao = signal<UsuarioLista | null>(null);

  readonly mensagemRemocao = computed(() => {
    const a = this.alvoRemocao();
    return a ? `Tem certeza que deseja excluir o usuário "${a.nome}"?` : '';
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
    this.http.get<UsuarioLista[]>(`${API_BASE}/usuarios`).subscribe({
      next: (data) => this._usuarios.set(data),
      error: () => {},
    });
  }

  confirmarRemocao(): void {
    const alvo = this.alvoRemocao();
    if (!alvo) return;
    this.http.delete(`${API_BASE}/usuarios/${alvo.id}`).subscribe({
      next: () => {
        this.alvoRemocao.set(null);
        this.toast.sucesso('Usuário excluído', `${alvo.nome} foi removido.`);
        this.carregar();
      },
      error: (err) => {
        const msg = err?.error?.erro ?? 'Erro ao excluir.';
        this.toast.erro('Erro', msg);
      },
    });
  }

  cancelarRemocao(): void {
    this.alvoRemocao.set(null);
  }
}

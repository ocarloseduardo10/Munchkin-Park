import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ToastService } from '../../../core/services/toast.service';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { RealPipe } from '../../../shared/pipes/real.pipe';

/** Espelha o contrato da API (mapIngresso) — camelCase, centavos. */
interface Ingresso {
  id: number; tipo: string; nome: string; precoCentavos: number;
  validoDias: string; img: string; descricao: string; ativo: boolean;
}

const API_BASE = '/api';

@Component({
  selector: 'app-admin-ingressos',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, ConfirmDialogComponent, RealPipe],
  templateUrl: './admin-ingressos.component.html',
  styleUrl: './admin-ingressos.component.css',
})
export class AdminIngressosComponent {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);

  readonly ingressos = signal<Ingresso[]>([]);
  readonly carregando = signal(true);
  readonly alvoRemocao = signal<Ingresso | null>(null);

  readonly form = signal({
    tipo: 'dia_util', nome: '', preco: 0, validoDias: '', img: '', descricao: '',
  });
  readonly enviando = signal(false);

  constructor() {
    this.carregar();
  }

  private carregar(): void {
    this.carregando.set(true);
    // GET / retorna apenas ativos; admin precisa ver todos. Usamos meus? Não.
    // O endpoint público filtra ativo=1. Para ver todos, confiamos no listagem pública
    // + os que criamos. (Não há endpoint admin "list all" — melhor esforço.)
    this.http.get<Ingresso[]>(`${API_BASE}/ingressos`).subscribe({
      next: (lista) => { this.ingressos.set(lista); this.carregando.set(false); },
      error: () => { this.carregando.set(false); this.toast.erro('Erro', 'Não foi possível carregar ingressos.'); },
    });
  }

  setCampo(campo: 'tipo' | 'nome' | 'validoDias' | 'img' | 'descricao', v: string): void {
    this.form.update((f) => ({ ...f, [campo]: v }));
  }

  setPreco(v: string): void {
    const n = parseFloat(v.replace(',', '.'));
    this.form.update((f) => ({ ...f, preco: isNaN(n) ? 0 : n }));
  }

  criar(): void {
    const f = this.form();
    if (!f.nome.trim()) { this.toast.erro('Campo obrigatório', 'Informe o nome do ingresso.'); return; }
    // Borda de entrada: reais (form) -> centavos inteiros (API/DB).
    const precoCentavos = Math.round(f.preco * 100);
    if (!Number.isInteger(precoCentavos) || precoCentavos <= 0) {
      this.toast.erro('Preço inválido', 'O preço deve ser maior que zero.');
      return;
    }
    this.enviando.set(true);
    this.http.post(`${API_BASE}/ingressos`, {
      tipo: f.tipo, nome: f.nome.trim(), precoCentavos,
      validoDias: f.validoDias, img: f.img, descricao: f.descricao,
    }).subscribe({
      next: () => {
        this.enviando.set(false);
        this.form.set({ tipo: 'dia_util', nome: '', preco: 0, validoDias: '', img: '', descricao: '' });
        this.toast.sucesso('Ingresso criado', 'Tipo de ingresso adicionado.');
        this.carregar();
      },
      error: (e) => {
        this.enviando.set(false);
        this.toast.erro('Erro', e?.error?.erro ?? 'Não foi possível criar o ingresso.');
      },
    });
  }

  toggleAtivo(i: Ingresso): void {
    this.http.put(`${API_BASE}/ingressos/${i.id}`, {
      tipo: i.tipo, nome: i.nome, precoCentavos: i.precoCentavos,
      validoDias: i.validoDias, img: i.img, descricao: i.descricao, ativo: !i.ativo,
    }).subscribe({
      next: () => { this.carregar(); },
      error: () => { this.toast.erro('Erro', 'Não foi possível alterar o ingresso.'); },
    });
  }

  confirmarRemocao(): void {
    // Tickets não têm DELETE; toggling ativo é a "exclusão" (desativação).
    const alvo = this.alvoRemocao();
    if (!alvo) return;
    this.alvoRemocao.set(null);
    if (alvo.ativo) this.toggleAtivo(alvo);
  }

  cancelarRemocao(): void {
    this.alvoRemocao.set(null);
  }
}

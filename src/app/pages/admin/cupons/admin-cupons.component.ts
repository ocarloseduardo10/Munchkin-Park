import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ToastService } from '../../../core/services/toast.service';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { RealPipe } from '../../../shared/pipes/real.pipe';

/** Espelha o contrato da API (mapCupom) — camelCase.
 *  valor: percentual inteiro (tipo 'percentual') OU centavos (tipo 'fixo'). */
interface Cupom {
  id: number; codigo: string; tipo: string; valor: number;
  minimoSubtotalCentavos: number; validoAte: string | null; ativo: boolean; criado_em: string;
}

const API_BASE = '/api';

@Component({
  selector: 'app-admin-cupons',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, ConfirmDialogComponent, RealPipe],
  templateUrl: './admin-cupons.component.html',
  styleUrl: './admin-cupons.component.css',
})
export class AdminCuponsComponent {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);

  readonly cupons = signal<Cupom[]>([]);
  readonly carregando = signal(true);
  readonly alvoRemocao = signal<Cupom | null>(null);

  // Formulário de criação.
  readonly form = signal({
    codigo: '', tipo: 'percentual', valor: 10, minimoSubtotal: 0, validoAte: '',
  });
  readonly enviando = signal(false);

  constructor() {
    this.carregar();
  }

  private carregar(): void {
    this.carregando.set(true);
    this.http.get<Cupom[]>(`${API_BASE}/cupons`).subscribe({
      next: (lista) => { this.cupons.set(lista); this.carregando.set(false); },
      error: () => { this.carregando.set(false); this.toast.erro('Erro', 'Não foi possível carregar cupons.'); },
    });
  }

  setCampo(campo: 'codigo' | 'tipo' | 'validoAte', v: string): void {
    this.form.update((f) => ({ ...f, [campo]: v }));
  }

  setNumero(campo: 'valor' | 'minimoSubtotal', v: string): void {
    const n = parseFloat(v.replace(',', '.'));
    this.form.update((f) => ({ ...f, [campo]: isNaN(n) ? 0 : n }));
  }

  criar(): void {
    const f = this.form();
    if (!f.codigo.trim()) { this.toast.erro('Campo obrigatório', 'Informe o código do cupom.'); return; }
    if (f.valor <= 0) { this.toast.erro('Valor inválido', 'O valor deve ser maior que zero.'); return; }
    if (f.tipo === 'percentual' && f.valor > 100) { this.toast.erro('Percentual inválido', 'Máximo 100%.'); return; }
    // Borda de entrada: fixo e mínimo em REAIS no form -> CENTAVOS na API.
    // Percentual permanece inteiro (1-100).
    const valor = f.tipo === 'fixo' ? Math.round(f.valor * 100) : Math.round(f.valor);
    const minimoSubtotalCentavos = Math.round(f.minimoSubtotal * 100);
    this.enviando.set(true);
    this.http.post(`${API_BASE}/cupons`, {
      codigo: f.codigo.trim(), tipo: f.tipo, valor,
      minimoSubtotalCentavos, validoAte: f.validoAte || null,
    }).subscribe({
      next: () => {
        this.enviando.set(false);
        this.form.set({ codigo: '', tipo: 'percentual', valor: 10, minimoSubtotal: 0, validoAte: '' });
        this.toast.sucesso('Cupom criado', 'Cupom adicionado com sucesso.');
        this.carregar();
      },
      error: (e) => {
        this.enviando.set(false);
        this.toast.erro('Erro', e?.error?.erro ?? 'Não foi possível criar o cupom.');
      },
    });
  }

  toggleAtivo(c: Cupom): void {
    this.http.put(`${API_BASE}/cupons/${c.id}`, { ...c, ativo: !c.ativo }).subscribe({
      next: () => { this.carregar(); },
      error: () => { this.toast.erro('Erro', 'Não foi possível alterar o cupom.'); },
    });
  }

  confirmarRemocao(): void {
    const alvo = this.alvoRemocao();
    if (!alvo) return;
    this.http.delete(`${API_BASE}/cupons/${alvo.id}`).subscribe({
      next: () => {
        this.alvoRemocao.set(null);
        this.toast.sucesso('Cupom excluído', `${alvo.codigo} foi removido.`);
        this.carregar();
      },
      error: () => { this.toast.erro('Erro', 'Não foi possível excluir.'); },
    });
  }

  cancelarRemocao(): void {
    this.alvoRemocao.set(null);
  }
}

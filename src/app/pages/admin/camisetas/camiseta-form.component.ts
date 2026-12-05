import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { DataService } from '../../../core/services/data.service';
import { ToastService } from '../../../core/services/toast.service';
import { IconComponent } from '../../../shared/ui/icon/icon.component';

const API_BASE = '/api';

@Component({
  selector: 'app-camiseta-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, IconComponent],
  templateUrl: './camiseta-form.component.html',
  styleUrl: './camiseta-form.component.css',
})
export class CamisetaFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly data = inject(DataService);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly id = input<string | undefined>(undefined);
  readonly editando = computed(() => this.id() !== undefined);
  readonly enviando = signal(false);

  readonly form = this.fb.nonNullable.group({
    nome: ['', [Validators.required, Validators.minLength(2)]],
    preco: [0, [Validators.required, Validators.min(0.01)]],
    img: ['', [Validators.required]],
    tamanhos: ['P, M, G, GG', [Validators.required]],
    descricao: [''],
    destaque: [false],
  });

  constructor() {
    effect(() => {
      const id = this.id();
      if (id === undefined) return;
      const c = this.data.getCamiseta(Number(id));
      if (!c) {
        this.toast.erro('Camiseta não encontrada');
        void this.router.navigate(['/admin/camisetas']);
        return;
      }
      // Exibe em REAIS na edição; a conversão para centavos acontece no submit.
      this.form.patchValue({
        nome: c.nome, preco: c.precoCentavos / 100, img: c.img,
        tamanhos: c.tamanhos.join(', '),
        descricao: c.descricao ?? '', destaque: c.destaque ?? false,
      });
    });
  }

  invalido(campo: keyof typeof this.form.controls): boolean {
    const ctrl = this.form.controls[campo];
    return ctrl.invalid && (ctrl.touched || ctrl.dirty);
  }

  salvar(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.toast.aviso('Revise os campos', 'Preencha os campos obrigatórios.');
      return;
    }
    this.enviando.set(true);
    const v = this.form.getRawValue();
    const tamanhos = v.tamanhos.split(',').map((t) => t.trim()).filter((t) => t.length > 0);
    // Borda de entrada: reais (formulário) -> CENTAVOS inteiros (API/DB).
    const precoCentavos = Math.round(Number(v.preco) * 100);
    if (!Number.isInteger(precoCentavos) || precoCentavos <= 0) {
      this.toast.erro('Preço inválido', 'Informe um preço maior que zero.');
      return;
    }
    const payload = {
      nome: v.nome, precoCentavos, img: v.img,
      tamanhos: tamanhos.join(','), descricao: v.descricao, destaque: v.destaque,
    };

    const id = this.id();
    const obs = id !== undefined
      ? this.http.put(`${API_BASE}/camisetas/${id}`, payload)
      : this.http.post(`${API_BASE}/camisetas`, payload);

    obs.subscribe({
      next: () => {
        this.enviando.set(false);
        this.toast.sucesso(id !== undefined ? 'Camiseta atualizada!' : 'Camiseta cadastrada!');
        this.data.reload();
        void this.router.navigate(['/admin/camisetas']);
      },
      error: () => {
        this.enviando.set(false);
        this.toast.erro('Erro', 'Não foi possível salvar.');
      },
    });
  }
}

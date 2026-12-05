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
import { Brinquedo } from '../../../core/models';

const API_BASE = '/api';

@Component({
  selector: 'app-brinquedo-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, IconComponent],
  templateUrl: './brinquedo-form.component.html',
  styleUrl: './brinquedo-form.component.css',
})
export class BrinquedoFormComponent {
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
    descricao: ['', [Validators.required, Validators.maxLength(255)]],
    img: ['', [Validators.required]],
    status: ['operante', [Validators.required]],
    adrenalina: [1, [Validators.required]],
    tags: [''],
    ultimaManutencao: [''],
  });

  readonly statuses: Brinquedo['status'][] = ['operante', 'manutencao', 'breve'];

  constructor() {
    effect(() => {
      const id = this.id();
      if (id === undefined) return;
      const b = this.data.getBrinquedo(Number(id));
      if (!b) {
        this.toast.erro('Brinquedo não encontrado');
        void this.router.navigate(['/admin/brinquedos']);
        return;
      }
      this.form.patchValue({
        nome: b.nome, descricao: b.descricao, img: b.img,
        status: b.status ?? 'operante', adrenalina: b.adrenalina ?? 1,
        tags: (b.tags ?? []).join(', '), ultimaManutencao: b.ultimaManutencao ?? '',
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
    const tags = v.tags.split(',').map((t) => t.trim()).filter((t) => t.length > 0);
    const payload = {
      nome: v.nome, descricao: v.descricao, img: v.img,
      status: v.status, adrenalina: v.adrenalina, tags: tags.join(','),
      ultimaManutencao: v.ultimaManutencao || null,
    };

    const id = this.id();
    const obs = id !== undefined
      ? this.http.put(`${API_BASE}/brinquedos/${id}`, payload)
      : this.http.post(`${API_BASE}/brinquedos`, payload);

    obs.subscribe({
      next: () => {
        this.enviando.set(false);
        this.toast.sucesso(id !== undefined ? 'Brinquedo atualizado!' : 'Brinquedo cadastrado!');
        this.data.reload();
        void this.router.navigate(['/admin/brinquedos']);
      },
      error: () => {
        this.enviando.set(false);
        this.toast.erro('Erro', 'Não foi possível salvar.');
      },
    });
  }
}

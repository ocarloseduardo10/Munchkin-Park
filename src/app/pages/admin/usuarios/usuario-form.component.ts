import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { ToastService } from '../../../core/services/toast.service';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { ESTADOS_BR, Perfil, PERFIL_LABEL } from '../../../core/models';
import { senhaForteValidator, mascaraCPF, mascaraTelefone } from '../../../shared/validators/password.validator';

const API_BASE = '/api';

/**
 * UsuarioFormComponent — cria (v3.7) OU edita usuário.
 *
 * - Sem `id` (rota /admin/usuarios/novo): POST /api/usuarios — cria usuário
 *   com senha obrigatória (perfil admin ou cliente).
 * - Com `id` (rota /admin/usuarios/:id/editar): PUT — edição; senha opcional.
 */
@Component({
  selector: 'app-usuario-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, IconComponent],
  templateUrl: './usuario-form.component.html',
  styleUrl: './usuario-form.component.css',
})
export class UsuarioFormComponent {
  private readonly fb = inject(FormBuilder);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly id = input<string | undefined>(undefined);
  readonly estados = ESTADOS_BR;
  readonly perfis = [Perfil.Administrador, Perfil.Usuario].map((id_) => ({ id: id_, label: PERFIL_LABEL[id_] }));

  readonly mostrarSenha = signal(false);
  readonly enviando = signal(false);

  readonly form = this.fb.nonNullable.group({
    nome: ['', [Validators.required, Validators.minLength(2)]],
    email: ['', [Validators.required, Validators.email]],
    sexo: ['' as '' | 'M' | 'F', [Validators.required]],
    dtnasc: ['', [Validators.required]],
    telefone: ['', [Validators.required]],
    ende: ['', [Validators.required]],
    cidade: ['', [Validators.required]],
    estado: ['', [Validators.required]],
    bairro: ['', [Validators.required]],
    pais: ['Brasil', [Validators.required]],
    cpf: ['', [Validators.required]],
    senha: [''],
    perfilId: [Perfil.Usuario as Perfil, [Validators.required]],
    ativo: [true],
  });

  constructor() {
    effect(() => {
      const id = this.id();
      if (id === undefined) return; // modo CRIAÇÃO — formulário vem vazio
      this.http.get<Record<string, unknown>>(`${API_BASE}/usuarios`).subscribe({
        next: (all) => {
          const usuarios = all as unknown as Record<string, unknown>[];
          const u = usuarios.find((x) => Number(x['id']) === Number(id));
          if (!u) {
            this.toast.erro('Usuário não encontrado');
            void this.router.navigate(['/admin/usuarios']);
            return;
          }
          this.form.patchValue({
            nome: u['nome'] as string, email: u['email'] as string,
            sexo: u['sexo'] as 'M' | 'F', dtnasc: u['dtnasc'] as string,
            telefone: u['telefone'] as string, ende: u['ende'] as string,
            cidade: u['cidade'] as string, estado: u['estado'] as string,
            bairro: u['bairro'] as string, pais: u['pais'] as string,
            cpf: u['cpf'] as string, perfilId: u['perfilId'] as Perfil,
            ativo: u['ativo'] === 1,
          });
        },
      });
    });
  }

  /** Modo criação (sem id) — senha obrigatória. */
  get criando(): boolean {
    return this.id() === undefined;
  }

  invalido(campo: keyof typeof this.form.controls): boolean {
    const ctrl = this.form.controls[campo];
    return ctrl.invalid && (ctrl.touched || ctrl.dirty);
  }

  alternarSenha(): void {
    this.mostrarSenha.update((v) => !v);
  }

  onCpfInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    input.value = mascaraCPF(input.value);
    this.form.controls.cpf.setValue(input.value);
  }

  onTelefoneInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    input.value = mascaraTelefone(input.value);
    this.form.controls.telefone.setValue(input.value);
  }

  salvar(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.toast.aviso('Revise os campos', 'Preencha os campos obrigatórios.');
      return;
    }
    const v = this.form.getRawValue();

    // Senha: obrigatória na criação, opcional na edição.
    if (!v.senha && this.criando) {
      this.toast.erro('Senha obrigatória', 'Defina uma senha para o novo usuário (letras e números, 8-20 caracteres).');
      return;
    }
    if (v.senha) {
      const check = senhaForteValidator(this.form.controls.senha);
      if (check) {
        this.toast.erro('Senha fraca', 'A senha deve ter letras e números (8-20 caracteres).');
        return;
      }
    }

    this.enviando.set(true);
    const payload: Record<string, unknown> = {
      nome: v.nome, email: v.email, sexo: v.sexo, dtnasc: v.dtnasc,
      telefone: v.telefone, ende: v.ende, cidade: v.cidade, estado: v.estado,
      bairro: v.bairro, pais: v.pais, cpf: v.cpf, perfilId: Number(v.perfilId),
      ativo: v.ativo,
      senha: v.senha || undefined,
    };

    const id = this.id();
    const req$ = id !== undefined
      ? this.http.put(`${API_BASE}/usuarios/${id}`, payload)
      : this.http.post(`${API_BASE}/usuarios`, payload);

    req$.subscribe({
      next: () => {
        this.enviando.set(false);
        this.toast.sucesso(
          id !== undefined ? 'Usuário atualizado!' : 'Usuário criado!',
          id !== undefined ? undefined : 'O usuário já pode fazer login com o e-mail e senha definidos.',
        );
        void this.router.navigate(['/admin/usuarios']);
      },
      error: (err) => {
        this.enviando.set(false);
        const msg = err?.error?.erro ?? 'Erro ao salvar.';
        this.toast.erro('Erro', msg);
      },
    });
  }
}

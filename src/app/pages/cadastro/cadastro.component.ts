import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators, AbstractControl, ValidationErrors } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { IconComponent } from '../../shared/ui/icon/icon.component';
import { ESTADOS_BR, Perfil } from '../../core/models';
import { cpfValidator } from '../../shared/validators/cpf.validator';
import { senhaForteValidator, mascaraCPF, mascaraTelefone } from '../../shared/validators/password.validator';

/** Validador: senha e confirmação iguais. */
function senhasIguais(group: AbstractControl): ValidationErrors | null {
  const senha = group.get('senha')?.value;
  const confirmar = group.get('confirmarSenha')?.value;
  if (!confirmar) return null;
  return senha === confirmar ? null : { senhasDiferentes: true };
}

@Component({
  selector: 'app-cadastro',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, IconComponent],
  templateUrl: './cadastro.component.html',
  styleUrl: './cadastro.component.css',
})
export class CadastroComponent {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly estados = ESTADOS_BR;
  readonly mostrarSenha = signal(false);
  readonly enviando = signal(false);
  readonly erro = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group(
    {
      nome: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(37)]],
      email: ['', [Validators.required, Validators.email, Validators.maxLength(60)]],
      sexo: ['', [Validators.required]],
      dtnasc: ['', [Validators.required]],
      telefone: ['', [Validators.required, Validators.minLength(10)]],
      ende: ['', [Validators.required]],
      cidade: ['', [Validators.required]],
      estado: ['', [Validators.required]],
      bairro: ['', [Validators.required]],
      pais: ['Brasil', [Validators.required]],
      cpf: ['', [Validators.required, cpfValidator]],
      senha: ['', [Validators.required, senhaForteValidator]],
      confirmarSenha: ['', [Validators.required]],
      termos: [false, [Validators.requiredTrue]],
    },
    { validators: senhasIguais },
  );

  invalido(
    campo:
      | 'nome' | 'email' | 'sexo' | 'dtnasc' | 'telefone' | 'ende'
      | 'cidade' | 'estado' | 'bairro' | 'pais' | 'cpf' | 'senha'
      | 'confirmarSenha' | 'termos',
  ): boolean {
    const ctrl = this.form.controls[campo];
    return ctrl.invalid && (ctrl.touched || ctrl.dirty);
  }

  alternarSenha(): void {
    this.mostrarSenha.update((v) => !v);
  }

  /** Aplica máscara de CPF conforme digita. */
  onCpfInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    input.value = mascaraCPF(input.value);
    this.form.controls.cpf.setValue(input.value);
  }

  /** Aplica máscara de telefone conforme digita. */
  onTelefoneInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    input.value = mascaraTelefone(input.value);
    this.form.controls.telefone.setValue(input.value);
  }

  cadastrar(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.toast.aviso('Preencha todos os campos', 'Revise os campos destacados.');
      return;
    }
    this.enviando.set(true);
    this.erro.set(null);

    const v = this.form.getRawValue();
    this.auth.register({
      nome: v.nome,
      email: v.email,
      senha: v.senha,
      sexo: v.sexo as 'M' | 'F',
      dtnasc: v.dtnasc,
      telefone: v.telefone,
      ende: v.ende,
      cidade: v.cidade,
      estado: v.estado,
      bairro: v.bairro,
      pais: v.pais,
      cpf: v.cpf,
    }).subscribe({
      next: () => {
        this.enviando.set(false);
        this.toast.sucesso('Cadastro realizado!', `Bem-vindo, ${v.nome}.`);
        void this.router.navigate(['/cliente']);
      },
      error: (err) => {
        this.enviando.set(false);
        const msg = err?.error?.erro ?? 'Erro ao cadastrar. Tente novamente.';
        this.erro.set(msg);
        // Se for e-mail duplicado, marca o campo.
        if (msg.includes('E-mail')) this.form.controls.email.setErrors({ emailDuplicado: true });
        if (msg.includes('CPF')) this.form.controls.cpf.setErrors({ cpfDuplicado: true });
      },
    });
  }
}

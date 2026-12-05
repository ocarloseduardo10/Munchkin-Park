import { ChangeDetectionStrategy, Component, computed, inject, signal, effect, PLATFORM_ID } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { AuthService, UserProfile } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { IconComponent } from '../../shared/ui/icon/icon.component';
import { ESTADOS_BR, PERFIL_LABEL } from '../../core/models';
import { mascaraCPF, mascaraTelefone, senhaForteValidator } from '../../shared/validators/password.validator';

const API_BASE = '/api';

@Component({
  selector: 'app-cliente-configuracoes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, IconComponent],
  templateUrl: './cliente-configuracoes.component.html',
  styleUrl: './cliente-configuracoes.component.css',
})
export class ClienteConfiguracoesComponent {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  readonly estados = ESTADOS_BR;
  readonly perfilLabel = PERFIL_LABEL;
  readonly user = this.auth.user;

  readonly mostrarSenha = signal(false);
  readonly enviando = signal(false);
  readonly carregando = signal(true);

  readonly form = this.fb.nonNullable.group({
    nome: ['', [Validators.required, Validators.minLength(2)]],
    email: [{ value: '', disabled: true }],
    sexo: ['' as '' | 'M' | 'F', [Validators.required]],
    dtnasc: ['', [Validators.required]],
    telefone: ['', [Validators.required]],
    ende: ['', [Validators.required]],
    cidade: ['', [Validators.required]],
    estado: ['', [Validators.required]],
    bairro: ['', [Validators.required]],
    pais: ['Brasil', [Validators.required]],
    cpf: ['', [Validators.required]],
  });

  readonly senhaForm = this.fb.nonNullable.group({
    senhaAtual: ['', [Validators.required]],
    novaSenha: ['', [Validators.required, senhaForteValidator]],
  });

  constructor() {
    // Carrega o perfil completo do backend após hidratação.
    if (this.isBrowser) {
      let init = false;
      effect(() => {
        if (init) return;
        init = true;
        this.loadProfile();
      });
    }
  }

  private loadProfile(): void {
    this.auth.loadProfile().subscribe({
      next: (u: UserProfile) => {
        this.form.patchValue({
          nome: u.nome, email: u.email, sexo: u.sexo as 'M' | 'F', dtnasc: u.dtnasc,
          telefone: u.telefone, ende: u.ende, cidade: u.cidade, estado: u.estado,
          bairro: u.bairro, pais: u.pais, cpf: u.cpf,
        });
        this.carregando.set(false);
      },
      error: () => {
        this.carregando.set(false);
      },
    });
  }

  invalido(campo: keyof typeof this.form.controls): boolean {
    const ctrl = this.form.controls[campo];
    return ctrl.invalid && (ctrl.touched || ctrl.dirty);
  }

  alternarSenha(): void {
    this.mostrarSenha.update((v) => !v);
  }

  sair(): void {
    this.auth.logout();
  }

  salvar(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.toast.aviso('Revise os campos', 'Alguns campos estão inválidos.');
      return;
    }
    this.enviando.set(true);
    const v = this.form.getRawValue();
    this.http.put(`${API_BASE}/usuarios/perfil`, {
      nome: v.nome, sexo: v.sexo, dtnasc: v.dtnasc, telefone: v.telefone,
      ende: v.ende, cidade: v.cidade, estado: v.estado, bairro: v.bairro, pais: v.pais,
    }).subscribe({
      next: () => {
        this.enviando.set(false);
        this.toast.sucesso('Dados atualizados!', 'Suas informações foram salvas.');
        this.auth.updateUserCache({ nome: v.nome });
      },
      error: () => {
        this.enviando.set(false);
        this.toast.erro('Erro', 'Não foi possível salvar. Tente novamente.');
      },
    });
  }

  alterarSenha(): void {
    if (this.senhaForm.invalid) {
      this.senhaForm.markAllAsTouched();
      return;
    }
    const { senhaAtual, novaSenha } = this.senhaForm.getRawValue();
    this.http.post(`${API_BASE}/usuarios/alterar-senha`, { senhaAtual, novaSenha }).subscribe({
      next: () => {
        this.toast.sucesso('Senha alterada!', 'Sua senha foi atualizada com sucesso.');
        this.senhaForm.reset();
      },
      error: (err) => {
        const msg = err?.error?.erro ?? 'Erro ao alterar senha.';
        this.toast.erro('Erro', msg);
      },
    });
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

  readonly ano = computed(() => new Date().getFullYear());
}

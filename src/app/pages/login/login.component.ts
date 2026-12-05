import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { IconComponent } from '../../shared/ui/icon/icon.component';

@Component({
  selector: 'app-login',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, IconComponent],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css',
})
export class LoginComponent {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  /**
   * Return URL vinda do guard (via withComponentInputBinding).
   * Validada antes do uso: apenas caminhos internos da própria aplicação
   * (começam com "/" e não são URLs absolutas/externas) — evita open redirect.
   */
  readonly returnUrl = input<string>('/home');

  /** Extrai um destino interno seguro a partir do returnUrl. */
  private destinoRetorno(): string | null {
    const url = this.returnUrl();
    if (!url || url === '/home' || url === '/login') return null;
    // Apenas rotas internas relativas — bloqueia "//evil.com", "http://...".
    if (!url.startsWith('/') || url.startsWith('//') || url.includes('://')) return null;
    return url;
  }

  readonly mostrarSenha = signal(false);
  readonly enviando = signal(false);
  readonly erro = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    senha: ['', [Validators.required, Validators.minLength(8), Validators.maxLength(20)]],
  });

  invalido(campo: 'email' | 'senha'): boolean {
    const ctrl = this.form.controls[campo];
    return ctrl.invalid && (ctrl.touched || ctrl.dirty);
  }

  alternarSenha(): void {
    this.mostrarSenha.update((v) => !v);
  }

  entrar(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.enviando.set(true);
    this.erro.set(null);
    const { email, senha } = this.form.getRawValue();

    this.auth.login(email, senha).subscribe({
      next: (resp) => {
        this.enviando.set(false);
        const destino = resp.user.perfilId === 1 /* Admin */
          ? '/admin'
          : this.destinoRetorno() ?? '/cliente';
        this.toast.sucesso(`Bem-vindo, ${resp.user.nome}!`);
        void this.router.navigate([destino]);
      },
      error: (err) => {
        this.enviando.set(false);
        // 429 — rate limit de tentativas (loginLimiter do backend).
        if (err?.status === 429) {
          const msg = err?.error?.erro ?? 'Muitas tentativas de login. Tente novamente em 15 minutos.';
          this.erro.set(msg);
          this.toast.aviso('Aguarde antes de tentar novamente', msg);
          return;
        }
        const msg = err?.error?.erro ?? 'Credenciais invalidas.';
        this.erro.set(msg);
        this.toast.erro('Credenciais invalidas', 'Verifique seu e-mail e senha.');
      },
    });
  }
}

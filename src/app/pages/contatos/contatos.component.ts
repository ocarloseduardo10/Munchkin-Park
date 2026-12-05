import { ChangeDetectionStrategy, Component, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators, AsyncValidatorFn } from '@angular/forms';
import { Observable, of } from 'rxjs';
import { map, delay } from 'rxjs/operators';
import { PageHeroComponent } from '../../shared/ui/page-hero/page-hero.component';
import { IconComponent } from '../../shared/ui/icon/icon.component';
import { ToastService } from '../../core/services/toast.service';
import { ContactService } from '../../core/services/api/contact.service';

/**
 * Verificador de e-mail (front-end, informativo — o backend revalida):
 *  1. Sintaxe completa (domínio com ponto, sem espaços).
 *  2. Domínios descartáveis conhecidos (10minutemail, guerrillamail, ...) —
 *     comum em spam/fraude de contas.
 *  3. TLD suspeito (.zip, .mov, etc.) e typos de provedores (@gmal.com,
 *     @hotmial.com) — sugere a correção.
 *
 * A validação por asyncValidator deixa o campo "pending" e o botão mostra
 * "Verificando e-mail..." enquanto checa — feedback claro ao usuário.
 */
const DOMINIOS_DESCARTAVEIS = new Set([
  '10minutemail.com', 'guerrillamail.com', 'tempmail.com', 'temp-mail.org',
  'yopmail.com', 'mailinator.com', 'throwawaymail.com', 'getnada.com',
  'dispostable.com', 'trashmail.com', 'sharklasers.com', 'grr.la',
]);

const TYPOS_PROVEDORES: Record<string, string> = {
  'gmal.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gnail.com': 'gmail.com',
  'hotmial.com': 'hotmail.com', 'hotmal.com': 'hotmail.com', 'hotmai.com': 'hotmail.com',
  'outlok.com': 'outlook.com', 'outook.com': 'outlook.com',
  'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'yhaoo.com': 'yahoo.com',
  'iclod.com': 'icloud.com', 'icoud.com': 'icloud.com',
  'bol.cm': 'bol.com.br', 'uol.cm': 'uol.com.br',
};

const TLD_SUSPEITOS = new Set(['zip', 'mov', 'top', 'gq', 'cf', 'tk', 'ml', 'ga']);

function analisarEmail(email: string): string | null {
  const [local, dominioRaw] = email.toLowerCase().split('@');
  if (!local || !dominioRaw) return 'E-mail incompleto.';
  const dominio = dominioRaw.split(':')[0]; // não assume scheme
  if (!dominio.includes('.') || dominio.startsWith('.') || dominio.endsWith('.')) {
    return 'O domínio precisa ter um ponto (ex.: exemplo.com).';
  }
  if (/\.\./.test(dominio)) return 'Domínio inválido (dois pontos seguidos).';
  const tld = dominio.split('.').pop() ?? '';
  if (TLD_SUSPEITOS.has(tld)) return `Domínio ".${tld}" não é aceito para contato.`;
  if (DOMINIOS_DESCARTAVEIS.has(dominio)) {
    return 'E-mails temporários/descartáveis não são aceitos.';
  }
  const typo = TYPOS_PROVEDORES[dominio];
  if (typo) return `Você quis dizer "${local}@${typo}"? Confirme o e-mail.`;
  if (local.length > 64) return 'Parte local do e-mail muito longa.';
  return null;
}

/** AsyncValidator: simula verificação de domínio (o servidor faz DNS real). */
const verificadorEmail: AsyncValidatorFn = (control: AbstractControl) => {
  const email = control.value as string | null;
  if (!email) return of(null);
  return of(analisarEmail(email)).pipe(
    delay(400), // pequeno atraso — UX de "verificando"
    map((problema) => (problema ? { emailInvalido: problema } : null)),
  ) as Observable<ValidationErrors | null>;
};

@Component({
  selector: 'app-contatos',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, PageHeroComponent, IconComponent],
  templateUrl: './contatos.component.html',
  styleUrl: './contatos.component.css',
})
export class ContatosComponent {
  private readonly fb = inject(FormBuilder);
  private readonly toast = inject(ToastService);
  private readonly contactService = inject(ContactService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  readonly telefone = '0800 787 9000';
  readonly telefoneLink = 'tel:' + '08007879000';
  readonly email = 'Munchkin_Parque@munchkin.com';
  readonly emailLink = 'mailto:' + 'Munchkin_Parque@munchkin.com';

  readonly enviando = signal(false);

  /** Momento (ms) em que o formulário foi carregado — anti-bot (tempo mínimo 3s). */
  private readonly inicioForm = this.isBrowser ? Date.now() : 0;

  /** Honeypot — campo oculto para bots (humanos nunca o preenchem). */
  readonly website = this.fb.nonNullable.control('');

  readonly form = this.fb.nonNullable.group({
    nome: ['', [Validators.required, Validators.minLength(2)]],
    email: ['', {
      validators: [Validators.required, Validators.email, Validators.maxLength(80)],
      asyncValidators: [verificadorEmail],
    }],
    assunto: ['', [Validators.required, Validators.maxLength(30)]],
    mensagem: ['', [Validators.required, Validators.maxLength(180), Validators.minLength(10)]],
  });

  /** Mensagem de aviso do verificador (do asyncValidator) para exibir sob o campo. */
  readonly avisoEmail = computed<string | null>(() => {
    const erros = this.form.controls.email.errors;
    return erros?.['emailInvalido'] ?? null;
  });

  invalido(campo: 'nome' | 'email' | 'assunto' | 'mensagem'): boolean {
    const ctrl = this.form.controls[campo];
    return ctrl.invalid && (ctrl.touched || ctrl.dirty);
  }

  /**
   * CORREÇÃO: envia a mensagem para o backend (salva no banco).
   * Só mostra sucesso após confirmação do servidor.
   * Envia também: honeypot (website) e tempo de preenchimento (decorridoMs).
   */
  enviar(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.toast.aviso('Preencha os campos corretamente', 'Revise os campos destacados.');
      return;
    }
    this.enviando.set(true);
    const v = this.form.getRawValue();
    this.contactService.enviar({
      ...v,
      website: this.website.value,                       // honeypot
      decorridoMs: this.isBrowser ? Date.now() - this.inicioForm : 60_000,
    }).subscribe({
      next: (resp) => {
        this.enviando.set(false);
        this.toast.sucesso('Mensagem enviada com sucesso!', resp.message ?? 'Aguarde a resposta em seu e-mail.');
        this.form.reset();
      },
      error: (err) => {
        this.enviando.set(false);
        const msg = err?.error?.erro ?? 'Erro ao enviar mensagem. Tente novamente.';
        this.toast.erro('Erro ao enviar', msg);
      },
    });
  }
}

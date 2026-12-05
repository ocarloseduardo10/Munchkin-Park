import { AbstractControl, ValidationErrors } from '@angular/forms';

/**
 * Validador de senha — exige letras E números (8-20 caracteres).
 * Coincide com a regra anunciada na interface do cadastro.
 */
export function senhaForteValidator(control: AbstractControl): ValidationErrors | null {
  const value = control.value as string;
  if (!value) return null;
  if (value.length < 8) return { senhaCurta: true };
  if (value.length > 20) return { senhaLonga: true };
  if (!/[a-zA-Z]/.test(value)) return { senhaSemLetra: true };
  if (!/\d/.test(value)) return { senhaSemNumero: true };
  return null;
}

/** Máscara de CPF: 000.000.000-00 */
export function mascaraCPF(valor: string): string {
  const d = valor.replace(/\D/g, '').slice(0, 11);
  return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
}

/** Máscara de telefone: (00)0-0000-0000 — ex.: (11)9-8765-4321. */
export function mascaraTelefone(valor: string): string {
  const d = valor.replace(/\D/g, '').slice(0, 11);
  if (d.length === 11) return d.replace(/(\d{2})(\d{1})(\d{4})(\d{4})/, '($1)$2-$3-$4');
  if (d.length === 10) return d.replace(/(\d{2})(\d{1})(\d{4})(\d{3})/, '($1)$2-$3-$4');
  if (d.length === 9) return d.replace(/(\d{2})(\d{1})(\d{4})(\d{2})/, '($1)$2-$3-$4');
  if (d.length === 8) return d.replace(/(\d{2})(\d{1})(\d{3})(\d{2})/, '($1)$2-$3-$4');
  if (d.length >= 7) return d.replace(/(\d{2})(\d{1})(\d{3})(\d{1})/, '($1)$2-$3-$4');
  if (d.length >= 3) return d.replace(/(\d{2})(\d+)$/, '($1)$2');
  return d;
}

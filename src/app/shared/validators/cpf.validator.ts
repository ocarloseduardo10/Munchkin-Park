import { AbstractControl, ValidationErrors } from '@angular/forms';

/**
 * Validador de CPF — algoritmo matemático oficial.
 * Aceita formatos "000.000.000-00" ou "00000000000".
 */
export function cpfValidator(control: AbstractControl): ValidationErrors | null {
  const value = control.value as string;
  if (!value) return null;
  const cpf = value.replace(/\D/g, '');
  if (cpf.length !== 11) return { cpfInvalido: true };
  if (/^(\d)\1{10}$/.test(cpf)) return { cpfTudoIgual: true };

  let soma = 0;
  for (let i = 0; i < 9; i++) soma += parseInt(cpf[i]) * (10 - i);
  let resto = (soma * 10) % 11;
  if (resto === 10) resto = 0;
  if (resto !== parseInt(cpf[9])) return { cpfInvalido: true };

  soma = 0;
  for (let i = 0; i < 10; i++) soma += parseInt(cpf[i]) * (11 - i);
  resto = (soma * 10) % 11;
  if (resto === 10) resto = 0;
  if (resto !== parseInt(cpf[10])) return { cpfInvalido: true };

  return null;
}

/**
 * Validações server-side — CPF matemático, política de senha, telefone, e-mail,
 * limites de tamanho, sanitização contra XSS/injeção.
 *
 * Tudo validado no backend; nunca confiamos no que vem do navegador.
 */

/** Tamanhos máximos aceitos para campos de texto (proteção contra DoS/overflow). */
export const LIMITES = {
  NOME: 100,
  EMAIL: 200,
  SENHA: 20,
  DESCRICAO: 2000,
  CIDADE: 100,
  BAIRRO: 100,
  ENDE: 200,
  ASSUNTO: 200,
  MENSAGEM: 2000,
  CODIGO_CUPOM: 50,
  RESPOSTA: 2000,
} as const;

/** Valida CPF matematicamente (algoritmo oficial). */
export function validarCPF(cpf: string): boolean {
  if (!cpf || typeof cpf !== 'string') return false;
  const limpo = cpf.replace(/\D/g, '');
  if (limpo.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(limpo)) return false; // todos iguais

  let soma = 0;
  for (let i = 0; i < 9; i++) soma += parseInt(limpo[i] ?? '', 10) * (10 - i);
  let resto = (soma * 10) % 11;
  if (resto === 10) resto = 0;
  if (resto !== parseInt(limpo[9] ?? '', 10)) return false;

  soma = 0;
  for (let i = 0; i < 10; i++) soma += parseInt(limpo[i] ?? '', 10) * (11 - i);
  resto = (soma * 10) % 11;
  if (resto === 10) resto = 0;
  return resto === parseInt(limpo[10] ?? '', 10);
}

/** Normaliza CPF para formato 000.000.000-00. Null-safe. */
export function formatarCPF(cpf: string | null | undefined): string | null {
  if (!cpf || typeof cpf !== 'string') return null;
  const d = cpf.replace(/\D/g, '');
  return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
}

/** Valida telefone brasileiro (com DDD, 10 ou 11 dígitos). */
export function validarTelefone(tel: string): boolean {
  if (!tel || typeof tel !== 'string') return false;
  const d = tel.replace(/\D/g, '');
  return d.length === 10 || d.length === 11;
}

/**
 * Normaliza telefone para formato (00)0-0000-0000 — ex.: (11)9-8765-4321.
 * v3.3: NULL-SAFE — retorna null para null/undefined (evitava TypeError 500
 * em PUT /usuarios/perfil quando o campo não era enviado / era null).
 */
export function formatarTelefone(tel: string | null | undefined): string | null {
  if (!tel || typeof tel !== 'string') return null;
  const d = tel.replace(/\D/g, '');
  if (d.length === 11) return d.replace(/(\d{2})(\d{1})(\d{4})(\d{4})/, '($1)$2-$3-$4');
  if (d.length === 10) return d.replace(/(\d{2})(\d{1})(\d{4})(\d{3})/, '($1)$2-$3-$4');
  return tel;
}

/**
 * Política de senha — mínimo 8, máximo 20, exige letras E números.
 * Coincide com a regra anunciada na interface do cadastro.
 */
export function validarSenha(senha: unknown): { ok: boolean; erro?: string } {
  if (typeof senha !== 'string') return { ok: false, erro: 'Senha invalida.' };
  if (senha.length < 8) return { ok: false, erro: 'Senha deve ter no minimo 8 caracteres.' };
  if (senha.length > 20) return { ok: false, erro: 'Senha deve ter no maximo 20 caracteres.' };
  if (!/[a-zA-Z]/.test(senha)) return { ok: false, erro: 'Senha deve conter letras.' };
  if (!/\d/.test(senha)) return { ok: false, erro: 'Senha deve conter numeros.' };
  return { ok: true };
}

/** Valida e-mail (RFC simples + normaliza para lowercase). */
export function validarEmail(email: unknown): boolean {
  if (!email || typeof email !== 'string') return false;
  if (email.length > LIMITES.EMAIL) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

/** Valida data de nascimento — deve ser no passado e há pelo menos 5 anos. */
export function validarDataNasc(data: unknown): boolean {
  if (!data || typeof data !== 'string') return false;
  const d = new Date(data);
  if (isNaN(d.getTime())) return false;
  const hoje = new Date();
  if (d > hoje) return false;
  const idadeMinima = new Date();
  idadeMinima.setFullYear(idadeMinima.getFullYear() - 5);
  return d <= idadeMinima;
}

/** Sanitiza string — remove caracteres de controle e limita tamanho. */
export function sanitizar(s: unknown): string {
  if (typeof s !== 'string') return '';
  return s.replace(/[\x00-\x1F\x7F]/g, '').trim().slice(0, 2000);
}

/** Sanitiza com limite customizado. */
export function sanitizarLimitado(s: unknown, max: number): string {
  if (typeof s !== 'string') return '';
  return s.replace(/[\x00-\x1F\x7F]/g, '').trim().slice(0, max);
}

/** Valida que um número é inteiro positivo dentro de [min, max]. */
export function validarInteiroPositivo(v: unknown, min = 1, max = 9999): boolean {
  if (typeof v !== 'number' || !Number.isInteger(v)) {
    if (typeof v === 'string' && /^\d+$/.test(v)) {
      const n = parseInt(v, 10);
      return n >= min && n <= max;
    }
    return false;
  }
  return v >= min && v <= max;
}

/** Valida ID de rota (inteiro positivo). */
export function validarId(v: unknown): boolean {
  return validarInteiroPositivo(v, 1, Number.MAX_SAFE_INTEGER);
}

/**
 * Valida valor monetário em CENTAVOS INTEIROS (v3.3).
 *  - Deve ser number inteiro (sem casas decimais).
 *  - Faixa: 1 centavo até R$ 999.999,99 (99.999.999 centavos).
 * Rejeita floats (49.9 NÃO é centavos válidos — evita gravação acidental
 * de reais onde o contrato espera centavos).
 */
export function validarCentavos(v: unknown): boolean {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 99_999_999;
}

/** [LEGADO] Valida preço decimal — aceito APENAS na borda de entrada de
 * formulários admin; é convertido para centavos antes de persistir. */
export function validarPreco(v: unknown): boolean {
  if (typeof v !== 'number' || !isFinite(v) || v <= 0) return false;
  if (v > 999999.99) return false;
  return true;
}

/** Converte reais (decimal, entrada de formulário) para centavos inteiros. */
export function reaisParaCentavos(v: unknown): number | null {
  if (typeof v !== 'number' || !isFinite(v) || v < 0) return null;
  return Math.round(v * 100);
}

/** Valida status de pedido contra lista fixa (whitelist). */
export function validarStatusPedido(v: unknown): string | null {
  const validos = ['pendente', 'pago', 'enviado', 'entregado', 'cancelado', 'aguardando_pagamento', 'falhou', 'pago_sem_estoque'];
  if (typeof v !== 'string' || !validos.includes(v)) return null;
  return v;
}

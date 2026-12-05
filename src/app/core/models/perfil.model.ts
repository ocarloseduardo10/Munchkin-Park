/**
 * Perfis de usuário (espelha a tabela `perfil` do schema original).
 * 1 = Administrador, 2 = Usuário (cliente).
 *
 * Implementado como objeto const + tipo union (erasable syntax) em vez de
 * `enum`, alinhado ao `erasableSyntaxOnly` do TypeScript 6.0 / Angular 22.
 */
export const Perfil = {
  Administrador: 1,
  Usuario: 2,
} as const;

export type Perfil = (typeof Perfil)[keyof typeof Perfil];

export const PERFIL_LABEL: Record<Perfil, string> = {
  [Perfil.Administrador]: 'Administrador',
  [Perfil.Usuario]: 'Usuário',
};

export const ESTADOS_BR = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS',
  'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC',
  'SP', 'SE', 'TO',
] as const;

export type EstadoBR = (typeof ESTADOS_BR)[number];

import { Perfil } from './perfil.model';

/**
 * Usuário — espelha a tabela `usuario` do schema MySQL original.
 * A senha é mantida apenas para fins da simulação cliente-side (não é uma
 * prática de produção; em um backend real usaríamos bcrypt + JWT).
 */
export interface Usuario {
  id: number;
  nome: string;
  email: string;
  sexo: 'M' | 'F';
  dtnasc: string; // ISO yyyy-mm-dd
  telefone: string;
  ende: string;
  cidade: string;
  estado: string;
  bairro: string;
  pais: string;
  cpf: string;
  senha: string;
  perfilId: Perfil;
}

/** Dados editáveis sem a senha (formulários de perfil/conta). */
export type UsuarioEditavel = Omit<Usuario, 'senha' | 'perfilId'>;

/** Brinquedo / atração do parque (tabela `brinquedos`). */
export interface Brinquedo {
  id: number;
  nome: string;
  descricao: string;
  img: string;
  /** Data do último reparo / manutenção (ISO). */
  ultimaManutencao?: string;
  /** Status operacional exibido no card. */
  status?: 'operante' | 'manutencao' | 'breve';
  /** Etiquetas temáticas para destaque. */
  tags?: string[];
  /** Intensidade (1-3) para o selo de adrenalina. */
  adrenalina?: 1 | 2 | 3;
}

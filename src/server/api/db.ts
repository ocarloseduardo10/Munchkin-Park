/**
 * Database — inicializa o JsonStore e popula dados seed anônimos.
 * (Substitui better-sqlite3 — puro JavaScript, sem compilação nativa.)
 */
import { getDb, JsonDatabase } from './store';
import bcrypt from 'bcryptjs';
import { encrypt, blindIndex } from './crypto';

// Re-exporta o singleton
export { getDb, JsonDatabase };

/* ============================ Tipos das tabelas ============================ */
/**
 * UsuarioRow — campos sensíveis (email, cpf, telefone, ende, cidade, estado,
 * bairro, dtnasc) são armazenados criptografados (AES-256-GCM, prefixo `enc::`).
 * `email_hash` e `cpf_hash` são blind indexes (HMAC) para lookup/unicidade
 * sem texto puro. `senha_hash` é bcrypt (one-way). `nome` e `pais` em texto puro.
 */
export interface UsuarioRow {
  id: number;
  nome: string;
  email: string;            // criptografado (AES-256-GCM)
  email_hash: string | null; // blind index (HMAC) para login/unicidade
  senha_hash: string;        // bcrypt (one-way)
  sexo: string;
  dtnasc: string | null;     // criptografado
  telefone: string | null;   // criptografado
  ende: string | null;       // criptografado
  cidade: string | null;     // criptografado
  estado: string | null;     // criptografado
  bairro: string | null;     // criptografado
  pais: string;
  cpf: string | null;        // criptografado
  cpf_hash: string | null;   // blind index (HMAC) para unicidade
  perfil_id: number;
  email_verificado: number;
  ativo: number;
  criado_em: string;
  atualizado_em: string;
}

export interface BrinquedoRow {
  id: number;
  nome: string;
  descricao: string;
  img: string;
  ultima_manutencao: string | null;
  status: string;
  adrenalina: number;
  tags: string;
  pos_x: number | null;
  pos_y: number | null;
  criado_em: string;
  atualizado_em: string;
}

/**
 * CONVENÇÃO MONETÁRIA (v3.3): TODOS os valores monetários são INTEIROS em
 * CENTAVOS (ex.: R$ 24,95 = 2495). Nunca float — evita erros de arredetondamento
 * (0.1 + 0.2 !== 0.3) em soma de subtotais, descontos e conferência de webhook.
 * A conversão para reais acontece APENAS na exibição (pipe `real` do frontend).
 */
export interface CamisetaRow {
  id: number;
  nome: string;
  preco_centavos: number; // inteiro em centavos
  img: string;
  tamanhos: string;
  descricao: string;
  destaque: number;
  criado_em: string;
  atualizado_em: string;
}

export interface EstoqueRow {
  id: number;
  camiseta_id: number;
  tamanho: string;
  quantidade: number;
}

export interface IngressoRow {
  id: number;
  tipo: string;
  nome: string;
  preco_centavos: number; // inteiro em centavos
  valido_dias: string;
  img: string;
  descricao: string;
  ativo: number;
}

export interface CupomRow {
  id: number;
  codigo: string;
  tipo: string;
  /**
   * tipo 'percentual' -> valor = percentual inteiro (1-100).
   * tipo 'fixo'       -> valor = valor do desconto em CENTAVOS (inteiro).
   */
  valor: number;
  minimo_subtotal_centavos: number; // inteiro em centavos
  valido_ate: string | null;
  ativo: number;
  criado_em: string;
}

export interface PedidoRow {
  id: number;
  usuario_id: number;
  total_centavos: number;    // inteiro em centavos
  status: string;
  pagamento_id: string | null;
  pagamento_provedor: string;
  cupom_id: number | null;
  desconto_centavos: number; // inteiro em centavos
  criado_em: string;
}

export interface PedidoItemRow {
  id: number;
  pedido_id: number;
  tipo: string;
  produto_id: number;
  nome: string;
  preco_unitario_centavos: number; // inteiro em centavos
  quantidade: number;
  tamanho: string | null;
  subtotal_centavos: number;       // inteiro em centavos
  data_visita: string | null; // para ingressos: data escolhida pelo cliente
}

/**
 * ReservaEstoqueRow — reserva de unidades de camiseta durante o checkout.
 * Previne oversell: a disponibilidade = estoque - SUM(reservas ativas não expiradas).
 *  - status 'ativa': reserva vigente (subtrai da disponibilidade).
 *  - status 'consumida': pagamento confirmado, estoque foi decrementado.
 *  - status 'cancelada': pedido cancelado/expirado, unidades devolvidas.
 * expira_em: prazo da reserva (default 15 min). Reservas expiradas são
 * ignoradas na disponibilidade (liberação lazy).
 */
export interface ReservaEstoqueRow {
  id: number;
  pedido_id: number;
  camiseta_id: number;
  tamanho: string;
  quantidade: number;
  status: string;            // 'ativa' | 'consumida' | 'cancelada'
  expira_em: string;         // ISO — após este momento, a reserva é liberada
  criado_em: string;
}

export interface IngressoCompradoRow {
  id: number;
  pedido_id: number;
  usuario_id: number;
  ingresso_tipo_id: number;
  data_visita: string;
  codigo: string;
  qr_code: string;
  status: string;
  usado_em: string | null;
  criado_em: string;
}

export interface MensagemContatoRow {
  id: number;
  nome: string;
  email: string;
  assunto: string;
  mensagem: string;
  status: string;
  resposta: string | null;
  respondido_em: string | null;
  criado_em: string;
}

export interface ManutencaoRow {
  id: number;
  brinquedo_id: number;
  tipo: string;
  descricao: string | null;
  responsavel: string | null;
  data: string;
  status: string;
  proxima_inspecao: string | null;
  criado_em: string;
}

export interface LogAuditoriaRow {
  id: number;
  usuario_id: number | null;
  acao: string;
  detalhe: string | null;
  ip: string | null;
  criado_em: string;
}

/**
 * SessaoRow — registro de refresh token emitido. Permite revogação individual
 * ou por usuário (logout_all), rotação e detecção de reuso. Em produção, esse
 * store permite invalidar sessões sem mudar JWT_SECRET (que invalidaria todos).
 * status: 'ativa' | 'rotacionada' | 'revogada'
 */
export interface SessaoRow {
  id: number;
  jti: string;            // UUID do refresh token (JWT jti)
  usuario_id: number;
  ip: string | null;
  user_agent: string | null;
  status: string;
  criado_em: string;
  expira_em: string;
  revogada_em: string | null;
  reusada_em: string | null;
}

/**
 * WebhookRow — eventos de pagamento recebidos via webhook (idempotência).
 * event_id: ID único enviado pelo provedor (impede duplicação).
 * Validação financeira: amount_cents, currency, transaction_id conferidos
 * contra o pedido antes de qualquer mudança de status.
 */
export interface WebhookRow {
  id: number;
  event_id: string;          // id externo do evento (idempotência)
  provedor: string;
  tipo: string;
  pedido_id: number | null;
  status_pagamento: string;
  payload_hash: string;      // hash do payload p/ integridade (detecta adulteração)
  transaction_id: string | null;  // id da transação no provedor (anti-replay/fraude)
  amount_cents: number | null;    // valor pago em centavos (conferido vs pedido.total)
  currency: string | null;        // moeda (BRL)
  processado: number;        // 1=processado com sucesso, 0=falha
  criado_em: string;
}

/* ============================ Seed (anônimo) ============================ */
export function seedIfEmpty(): void {
  const db = getDb();

  // Admin inicial — NENHUMA senha padrão existe no código. A primeira conta
  // administrativa só é criada a partir de MP_ADMIN_PASSWORD (variável de
  // ambiente). Em produção, senha fraca/ausente aborta o boot (fail-fast).
  // Só cria se NÃO houver nenhum usuário.
  const usuarios = db.collection<UsuarioRow>('usuarios');
  if (usuarios.count() === 0) {
    const emProducao = process.env['NODE_ENV'] === 'production';
    const emailAdmin = (process.env['MP_ADMIN_EMAIL'] ?? 'admin@munchkin.com').trim().toLowerCase();
    const senhaConfigurada = process.env['MP_ADMIN_PASSWORD'];
    if (!senhaConfigurada) {
      if (emProducao) {
        throw new Error(
          '[db] FATAL: usuarios vazio e MP_ADMIN_PASSWORD nao definida em producao. ' +
          'Defina MP_ADMIN_PASSWORD (16-20 caracteres, com letras e numeros) antes de iniciar o servidor.',
        );
      }
      console.warn(
        '[db] AVISO: nenhum usuario e MP_ADMIN_PASSWORD nao definida — conta administrativa NAO criada ' +
        '(o codigo nao contem senha padrao). Defina MP_ADMIN_PASSWORD e rode `npm run db:seed`.',
      );
    } else {
      if (emProducao &&
          (senhaConfigurada.length < 16 || senhaConfigurada.length > 20 ||
           !/[a-zA-Z]/.test(senhaConfigurada) || !/\d/.test(senhaConfigurada))) {
        throw new Error(
          '[db] FATAL: MP_ADMIN_PASSWORD deve ter 16-20 caracteres, com letras e numeros, em producao.',
        );
      }
      const nowAdmin = new Date().toISOString();
      usuarios.insert({
        nome: 'Administrador',
        email: encrypt(emailAdmin),
        email_hash: blindIndex(emailAdmin),
        senha_hash: bcrypt.hashSync(senhaConfigurada, 12),
        sexo: 'M', dtnasc: null, telefone: null, ende: null, cidade: null,
        estado: null, bairro: null, pais: 'Brasil', cpf: null, cpf_hash: null,
        perfil_id: 1, email_verificado: 0, ativo: 1,
        criado_em: nowAdmin, atualizado_em: nowAdmin,
      } as Omit<UsuarioRow, 'id'>);
      console.log(`[db] Conta administrativa inicial criada para ${emailAdmin}. A senha nao sera exibida nos logs.`);
    }
  }

  const brinquedos = db.collection<BrinquedoRow>('brinquedos');
  if (brinquedos.count() > 0) return;

  const now = new Date().toISOString();

  // Brinquedos — layout v3.7 por ZONAS TEMÁTICAS (ver mapa interativo):
  //  · Zona Aventura (oeste): adrenalina — Montanha Russa, Barco Pirata
  //  · Zona Família (centro/sul, perto da entrada): Roda Gigante, Bate-bate
  //  · Zona Mistério (leste): Castelo Fantasma, Casa dos Espelhos
  const brinquedoSeed = [
    { nome: 'Montanha Russa', descricao: 'A estrela do parque. Emocao e velocidade em cada curva.', img: 'img/imagens/montanhaRussa.jpg', ultima_manutencao: '2024-05-14', status: 'operante', adrenalina: 3, tags: 'Adrenalina,Familia', pos_x: 0.22, pos_y: 0.28 },
    { nome: 'Barco Pirata', descricao: 'Embalada pelos sete mares da diversao.', img: 'img/imagens/park00.jpg', ultima_manutencao: '2024-05-22', status: 'manutencao', adrenalina: 2, tags: 'Aventura,Familia', pos_x: 0.13, pos_y: 0.50 },
    { nome: 'Roda Gigante', descricao: 'Vista panoramica de todo o parque.', img: 'img/imagens/park.jpg', ultima_manutencao: '2024-05-20', status: 'operante', adrenalina: 1, tags: 'Familia,Panoramico', pos_x: 0.40, pos_y: 0.68 },
    { nome: 'Carrinho de Bate-bate', descricao: 'Diversao garantida entre batidas e risadas.', img: 'img/imagens/batebate.jpg', ultima_manutencao: '2024-05-17', status: 'operante', adrenalina: 1, tags: 'Infantil,Familia', pos_x: 0.58, pos_y: 0.78 },
    { nome: 'Castelo Fantasma', descricao: 'Uma jornada assombrada pelos corredores do castelo.', img: 'img/imagens/CasteloFantasma.jpg', ultima_manutencao: '2024-05-14', status: 'operante', adrenalina: 2, tags: 'Suspense,Familia', pos_x: 0.72, pos_y: 0.28 },
    { nome: 'Casa dos Espelhos', descricao: 'Perca-se e encontre-se em reflexos infinitos.', img: 'img/imagens/park001.jpg', ultima_manutencao: '2024-04-30', status: 'operante', adrenalina: 1, tags: 'Infantil,Misterio', pos_x: 0.87, pos_y: 0.48 },
  ];
  for (const b of brinquedoSeed) {
    brinquedos.insert({ ...b, criado_em: now, atualizado_em: now } as Omit<BrinquedoRow, 'id'>);
  }

  // Camisetas — preços em CENTAVOS inteiros (R$ 50,00 = 5000)
  const camisetas = db.collection<CamisetaRow>('camisetas');
  camisetas.insert({ nome: 'Camiseta Feminina', preco_centavos: 5000, img: 'img/imagens/camifemi.jpg', tamanhos: 'P,M,G,GG', descricao: 'Algodao premium com modelagem feminina.', destaque: 1, criado_em: now, atualizado_em: now });
  camisetas.insert({ nome: 'Camiseta Masculina', preco_centavos: 5000, img: 'img/imagens/camasc.jpg', tamanhos: 'P,M,G,GG', descricao: 'Algodao premium com modelagem masculina.', destaque: 1, criado_em: now, atualizado_em: now });

  // Estoque
  const estoque = db.collection<EstoqueRow>('estoque');
  for (const cId of [1, 2]) {
    for (const t of ['P', 'M', 'G', 'GG']) {
      estoque.insert({ camiseta_id: cId, tamanho: t, quantidade: 50 });
    }
  }

  // Ingressos — preços em CENTAVOS inteiros (R$ 24,95 = 2495; R$ 49,90 = 4990)
  const ingressos = db.collection<IngressoRow>('ingressos');
  ingressos.insert({ tipo: 'dia_util', nome: 'Ingresso Dia de Semana', preco_centavos: 2495, valido_dias: 'Valido Quarta, Quinta e Sexta', img: 'img/imagens/ingressos-semana.jpg', descricao: 'Aproveite o parque com menos filas.', ativo: 1 });
  ingressos.insert({ tipo: 'fim_de_semana', nome: 'Ingresso Fim de Semana', preco_centavos: 4990, valido_dias: 'Valido Sabado e Domingo', img: 'img/imagens/ingressos-finaldeseman.jpg', descricao: 'Curta a energia do fim de semana.', ativo: 1 });

  // Cupom — percentual (valor=10 => 10%); minimo em centavos
  db.collection<CupomRow>('cupons').insert({ codigo: 'MUNCHKIN10', tipo: 'percentual', valor: 10, minimo_subtotal_centavos: 0, valido_ate: null, ativo: 1, criado_em: now });

  // Manutenção
  db.collection<ManutencaoRow>('manutencoes').insert({ brinquedo_id: 5, tipo: 'corretiva', descricao: 'Troca do motor principal do barco pirata', responsavel: 'Tec. Joao Silva', data: '2024-05-22', status: 'em_andamento', proxima_inspecao: '2024-08-22', criado_em: now });

  console.log('[db] Seed concluido.');
}

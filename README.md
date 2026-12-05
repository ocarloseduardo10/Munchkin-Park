<div align="center">

# 🎢 Munchkin Park

**Sistema web de venda de ingressos e produtos de um parque de diversões**

Angular 22 · SSR · Express 5 · Segurança aplicada (bcrypt, JWT com rotação, AES-256-GCM)

[![Angular](https://img.shields.io/badge/Angular-22.3-dd0031?logo=angular&logoColor=white)](https://angular.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522.16-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)](https://expressjs.com)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-38BDF8?logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Vitest](https://img.shields.io/badge/Vitest-134%20testes-6E9F18?logo=vitest&logoColor=white)](https://vitest.dev)
[![CI](https://github.com/ocarloseduardo10/Munchkin-Park/actions/workflows/ci.yml/badge.svg)](https://github.com/ocarloseduardo10/Munchkin-Park/actions/workflows/ci.yml)
[![Licença](https://img.shields.io/badge/Licen%C3%A7a-MIT-yellow)](./LICENSE)

</div>

> **Projeto acadêmico** desenvolvido como **Trabalho de Conclusão de Curso (TCC)** da
> **Escola Técnica de Ceilândia** — Brasília, Distrito Federal, Brasil.
> Projeto independente e sem fins comerciais: não há patrocínio, endosso ou vínculo
> institucional oficial para além da finalidade acadêmica. "Munchkin Park" é o
> parque fictício do projeto.

---

## 📑 Sumário

1. [Apresentação do projeto](#1-apresentação-do-projeto)
2. [Contextualização acadêmica (TCC)](#2-contextualização-acadêmica-tcc)
3. [Objetivos gerais](#3-objetivos-gerais)
4. [Funcionalidades principais](#4-funcionalidades-principais)
5. [Tecnologias utilizadas](#5-tecnologias-utilizadas)
6. [Arquitetura do sistema](#6-arquitetura-do-sistema)
7. [Estrutura de diretórios](#7-estrutura-de-diretórios)
8. [Requisitos mínimos](#8-requisitos-mínimos)
9. [Instalação e configuração](#9-instalação-e-configuração)
10. [Variáveis de ambiente](#10-variáveis-de-ambiente)
11. [Execução em desenvolvimento](#11-execução-em-desenvolvimento)
12. [Compilação para produção](#12-compilação-para-produção)
13. [Execução do backend e SSR](#13-execução-do-backend-e-ssr)
14. [Testes automatizados](#14-testes-automatizados)
15. [Segurança da aplicação](#15-segurança-da-aplicação)
16. [Banco de dados e persistência](#16-banco-de-dados-e-persistência)
17. [Autenticação e autorização](#17-autenticação-e-autorização)
18. [Integrações e pagamentos](#18-integrações-e-pagamentos)
19. [Diretrizes de contribuição](#19-diretrizes-de-contribuição)
20. [Créditos e referências](#20-créditos-e-referências)
21. [Licença MIT](#21-licença-mit)
22. [Informações acadêmicas](#22-informações-acadêmicas)
23. [Autor](#23-autor)

---

## 1. Apresentação do projeto

O **Munchkin Park** é um sistema web completo para um parque de diversões fictício,
cobrindo todo o ciclo de uma compra: catálogo de atrações e produtos, carrinho,
checkout com cupons de desconto, pedidos com estados financeiros controlados,
emissão de **ingressos digitais com QR Code** e painel administrativo com
dashboard, gestão de estoque, usuários, manutenções e pedidos.

É uma aplicação **full-stack** construída sobre **Angular 22** (zoneless, com SSR e
hidratação) e **Express 5**, em um único processo Node.js. O frontend consome uma
API REST servida pelo próprio servidor SSR; a persistência usa um **banco de dados
em arquivos JSON** (JsonStore) puro JavaScript, com escrita atômica, transações com
rollback, bloqueio de processo e backups automáticos.

A segurança foi tratada como requisito de produto, não como acessório: senhas com
**bcrypt**, sessões com **JWT** (access + refresh com rotação e revogação), dados
pessoais criptografados **em repouso** com **AES-256-GCM** e *blind indexes*
**HMAC-SHA256**, webhooks de pagamento assinados com HMAC e idempotentes, e
**fail-fast** de segredos em produção.

## 2. Contextualização acadêmica (TCC)

Este repositório consolida o **Trabalho de Conclusão de Curso** da
**Escola Técnica de Ceilândia**, localizada em Ceilândia, **Brasília — Distrito
Federal, Brasil**. O projeto foi desenvolvido como produto final do curso técnico,
com os objetivos de demonstrar, na prática, domínio de:

- desenvolvimento web moderno com framework de componente (Angular);
- backend HTTP com Node.js/Express e boas práticas de API REST;
- engenharia de segurança de aplicações (autenticação, criptografia, LGPD);
- persistência de dados e integridade sob concorrência;
- automação de testes de integração e controle de qualidade (TypeScript + Vitest).

O sistema é **acadêmico e independente**: utiliza um parque fictício, dados de
exemplo e não representa um estabelecimento real. Nenhuma instituição, empresa ou
marca citada patrocina ou endossa este projeto.

## 3. Objetivos gerais

- Construir uma aplicação web **completa e funcional**, do catálogo ao ingresso
  digital com validação por QR Code.
- Aplicar **segurança real de ponta a ponta**: hashing de senhas, sessões
  revogáveis, criptografia de PII em repouso, validação server-side e hardening HTTP.
- Garantir **integridade financeira**: preços válidos sempre no servidor,
  aritmética em **centavos inteiros** (sem `float`), webhook idempotente e máquina
  de estados de pedidos.
- Garantir **integridade de dados** sob concorrência (escritas atômicas,
  transações com snapshot/rollback, IDs à prova de colisão).
- Cobrir o sistema com **testes automatizados de integração** reprodutíveis.

## 4. Funcionalidades principais

**Público (visitante)**

- Página inicial, sobre, informações, contatos (com anti-spam: honeypot, tempo
  mínimo de preenchimento, detecção de conteúdo suspeito, limite de links).
- Catálogo de atrações com **mapa interativo** do parque por zonas temáticas.
- Login e cadastro com validação matemática de CPF e senha forte.

**Cliente autenticado**

- Compra de ingressos (dia útil / fim de semana) e camisetas com tamanhos/estoque.
- Carrinho com cupons de desconto (percentual ou fixo, com mínimo de subtotal).
- Checkout validado no servidor; pedido nasce em `aguardando_pagamento`.
- **Meus ingressos**: ingressos digitais com QR Code gerados **apenas após** a
  confirmação de pagamento (webhook assinado).
- Área do cliente: dados cadastrais e troca de senha (revoga sessões).

**Administrador (`/admin`)**

- **Dashboard** com faturamento e mais vendidos computados **apenas de pedidos
  pagos** (pedidos pendentes/cancelados/reembolsados não contam).
- CRUD de brinquedos (com status de manutenção e posição no mapa), camisetas e
  estoque por tamanho, ingressos e cupons.
- Gestão de usuários (criar/editar/excluir, rebaixamento imediato de permissões).
- Gestão de pedidos com **máquina de estados** e endpoints financeiros dedicados
  (`confirmar-pagamento`, `reembolsar`), auditados.
- Registro de manutenções de atrações.

**Transversais**

- SSR + hidratação com 7 rotas pré-renderizadas (SSG) e CSR nas rotas autenticadas.
- Auditoria server-side de ações administrativas **sem registrar dados pessoais**.

## 5. Tecnologias utilizadas

| Tecnologia | Versão | Papel na arquitetura |
|---|---|---|
| **Angular** | 22.3.0 | Framework frontend: componentes standalone, signals, controle de mudanças *zoneless*, rotas com guards e lazy loading. |
| **Angular SSR** (`@angular/ssr`) | 22.3.0 | Server-Side Rendering + hidratação + pré-renderização (SSG) das rotas públicas. |
| **TypeScript** | ~6.0.3 | Linguagem única do frontend e do backend, com verificação estrita (`npm run type-check`). |
| **Node.js** | ≥ 22.16.0 | Runtime único do SSR, da API e dos scripts (`seed`, `reencrypt`, `dev`). |
| **Express** | 5.x | Backend HTTP: API REST, estáticos, webhook de pagamento, Helmet/CSP, rate limiting. |
| **Tailwind CSS** | 4.x | Estilização utilitária via PostCSS (`@tailwindcss/postcss`), tema com design tokens. |
| **RxJS** | 7.8.x | Programação reativa no frontend (HTTP, serviços, compartilhamento de execuções). |
| **JsonStore** (autoral) | — | Persistência em arquivos JSON: escrita atômica, transações, lock de processo, backups. |
| **bcryptjs** | 2.4.x | Hash de senhas (algoritmo bcrypt, cost 12) — one-way. |
| **jsonwebtoken** | 9.x | JWT de acesso (15 min) e refresh (7 dias) com `typ` e `jti`. |
| **Node `crypto`** | nativo | **AES-256-GCM** (PII em repouso), **HMAC-SHA256** (blind indexes e assinatura de webhook), `scrypt` (derivação de chaves), comparadores timing-safe. |
| **Helmet** | 8.x | Cabeçalhos de segurança: CSP, HSTS, X-Frame-Options, Referrer-Policy, Permissions-Policy. |
| **express-rate-limit** | 7.x | Rate limiting por rota (login, cadastro, contato) e global. |
| **qrcode** | 1.5.x | Geração dos QR Codes dos ingressos digitais. |
| **Vitest** | 5.x | Framework de testes (integração com Supertest, ~30 s por execução). |
| **Supertest** | 7.x | Testes HTTP de ponta a ponta contra a API real montada em memória. |

Como elas se conectam: o **navegador** roda o Angular (CSR/hidratação); o **servidor
Node** renderiza as rotas públicas (SSR/SSG), serve os estáticos e expõe a **API
Express** sob `/api`; a **API** aplica autorização, valida entradas, fala com o
**JsonStore** (arquivos JSON no diretório `data/`, nunca versionado) e usa o
**`crypto` nativo** para criptografia e assinaturas. O **Vitest/Supertest** monta a
mesma API com banco temporário para testar tudo sem mocks de comportamento.

## 6. Arquitetura do sistema

```
┌────────────────────────────────────────────────────────────────────┐
│                       Navegador (Cliente)                          │
│   Angular 22 · zoneless · signals · interceptors · guards          │
│   sessionStorage: access token (15 min) + refresh (7 dias)         │
└───────────────┬────────────────────────────────────────────────────┘
                │ HTTP (mesma origem)
┌───────────────▼────────────────────────────────────────────────────┐
│                 Servidor Node.js (Express 5)                       │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │ SSR @angular/ssr — rotas públicas pré-renderizadas (SSG)     │  │
│  └──────────────────────────────────────────────────────────────┘  │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │ API /api/* — autenticação, catálogo, pedidos, webhooks…      │  │
│  │  • Helmet (CSP/HSTS) · CORS explícito · rate limiting        │  │
│  │  • requireAuth / requireAdmin (revalidam no banco)           │  │
│  │  • validation.ts — CPF matemático, limites, whitelist status │  │
│  │  • auth.ts — bcrypt · JWT typ · rotação/revogação de refresh │  │
│  │  • crypto.ts — AES-256-GCM · blind index HMAC-SHA256         │  │
│  │  • payments.ts — máquina de estados + webhook HMAC idempot.  │  │
│  └──────────────────────────────────────────────────────────────┘  │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │ JsonStore (data/*.json) — lock de processo · escrita atômica │  │
│  │  transações com snapshot/rollback · backups automáticos      │  │
│  └──────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────┘
```

Fluxo de uma compra (resumo): carrinho → `POST /api/pedidos` (servidor recalcula
preços, aplica cupom e **reserva estoque por 15 min**) → pedido
`aguardando_pagamento` → provedor chama `POST /api/webhooks/pagamento` (HMAC sobre
o corpo bruto + conferência financeira) → pedido `pago`, estoque decrementado,
**ingressos + QR Code emitidos**. Sem webhook válido, nada é liberado.

## 7. Estrutura de diretórios

```
munchkin-park/
├── src/
│   ├── main.ts / main.server.ts      # bootstrap navegador / servidor (SSR)
│   ├── server.ts                     # Express raiz: SSR + estáticos + /api
│   ├── index.html / styles.css       # shell HTML + Tailwind 4 (design tokens)
│   ├── app/
│   │   ├── app.routes.ts             # rotas + guards + lazy loading
│   │   ├── app.routes.server.ts      # modo de renderização por rota (SSG/CSR)
│   │   ├── core/                     # services (auth, cart, api), models, guards, interceptors
│   │   ├── pages/                    # home, mapa, ingressos, carrinho, cliente…
│   │   │   └── admin/                # dashboard, pedidos, usuários, cupons, etc.
│   │   └── shared/                   # layout (navbar/footer), pipes BR, validators, UI
│   └── server/api/
│       ├── index.ts                  # router /api + rate limits + fail-fast de segredos
│       ├── store.ts                  # JsonStore (atomicidade, transações, lock, backup)
│       ├── db.ts                     # tipos das coleções + seed anônimo do catálogo
│       ├── auth.ts / crypto.ts       # sessões/segredos e criptografia/blind index
│       ├── payments.ts               # pipeline financeiro do pedido (state machine)
│       ├── validation.ts / middleware.ts
│       └── routes/                   # auth, tickets, orders, webhooks, coupons…
├── scripts/                          # dev.mjs · seed.mjs · crypto.mjs · reencrypt.mjs
├── tests/                            # Vitest + Supertest (134 testes, 6 arquivos)
├── public/                           # estáticos servidos ao browser (img/, videos/, favicon)
├── data/                             # banco JSON em runtime — NUNCA versionado
├── dist/                             # build de produção — gerado, ignorado
└── .env.example                      # template de configuração (sem segredos reais)
```

## 8. Requisitos mínimos

| Requisito | Versão | Observação |
|---|---|---|
| Node.js | **≥ 22.16.0** | Exigido pelo Angular 22 (`engines` no `package.json`). |
| npm | ≥ 10 | Incluído no Node. |
| SO | Windows / Linux / macOS | Sem dependências nativas — **não** exige Visual Studio Build Tools. |
| Disco | ~500 MB | `node_modules` + build. |
| Gateway de pagamento | opcional | Integração real exige credenciais do provedor (ver seção 18). |

## 9. Instalação e configuração

```bash
git clone https://github.com/ocarloseduardo10/munchkin-park.git
cd munchkin-park
npm install --legacy-peer-deps   # flag necessária por peer deps do Angular
cp .env.example .env             # nunca faça commit do .env
```

> **Primeiro administrador:** o código **não contém senha padrão**. Defina
> `MP_ADMIN_PASSWORD` (16–20 caracteres, com letras e números) no `.env` e rode
> `npm run db:seed` (detalhes na seção 10). Em produção, segredo ausente/fraco
> **aborta o boot**.

## 10. Variáveis de ambiente

Copie `.env.example` para `.env`. O template contém **apenas placeholders**.

| Variável | Descrição | Padrão |
|---|---|---|
| `NODE_ENV` | `production` ativa fail-fast de segredos | `development` |
| `JWT_SECRET` | Segredo dos JWT (≥ 32 caracteres; 64+ recomendado) | efêmero em dev (com aviso) |
| `MP_ENCRYPTION_KEY` | Chave AES-256-GCM da PII em repouso (≥ 32 caracteres). **Não troque após gravar dados** sem rotação (ver [SECURITY.md](./SECURITY.md)) | efêmero em dev (com aviso) |
| `MP_ENCRYPTION_KEY_PREVIOUS` | Chave anterior, para rotação sem perda de dados | — |
| `MP_WEBHOOK_SECRET` | Segredo HMAC-SHA256 do webhook de pagamento (`openssl rand -hex 32`) | — |
| `MP_ADMIN_EMAIL` | E-mail do administrador inicial | `admin@munchkin.com` |
| `MP_ADMIN_PASSWORD` | Senha do admin inicial — **obrigatória** (16–20, letras e números). Não existe senha padrão | — |
| `MP_RESERVA_MINUTOS` | Validade da reserva de estoque no checkout | `15` |
| `MP_CORS_ORIGINS` | Origens permitidas (vírgula); SSR sempre aceita a mesma origem | — |
| `MP_TRUST_PROXY` | `1` somente atrás de proxy reverso sempre presente | — |
| `MP_DATA_DIR` | Diretório do banco JSON | `./data` |
| `MP_BACKUP_INTERVAL` | Backup automático a cada N escritas (0 desativa) | `50` |
| `PORT` | Porta do servidor (SSR + API) | `4000` |

Gerando segredos fortes:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"   # JWT_SECRET / MP_ENCRYPTION_KEY
openssl rand -hex 32                                                            # MP_WEBHOOK_SECRET
```

## 11. Execução em desenvolvimento

> O app **só funciona com a API no ar** — a página inicial sem backend mostra
> "Não foi possível concluir a requisição". Use uma das opções abaixo.

**Opção A — tudo em um comando (recomendado, com HMR):**

```bash
npm run dev
# → API  http://localhost:4000  |  UI  http://localhost:4200 (proxy /api → :4000)
```

O script `scripts/dev.mjs` roda API e `ng serve` em paralelo (sem shell, seguro
com espaços no caminho da pasta) e faz o build inicial se `dist/` não existir.

**Opção B — build + servidor SSR completo (produção-like):**

```bash
npm run build
npm run serve        # http://localhost:4000
```

**Opção C — só frontend (ajustes visuais):**

```bash
npm start            # ng serve → :4200 (chamadas /api falharão sem backend)
```

## 12. Compilação para produção

```bash
npm run build        # frontend + backend + pré-render (7 rotas estáticas)
# saída em dist/munchkin-park (browser + server)
```

Artefatos: `dist/munchkin-park/browser` (estáticos) e
`dist/munchkin-park/server/server.mjs` (SSR + API em um processo).

## 13. Execução do backend e SSR

Em desenvolvimento, `npm run dev` já sobe backend + SSR (Opção A/B acima).
Em produção:

```bash
NODE_ENV=production \
JWT_SECRET=<64+ chars> \
MP_ENCRYPTION_KEY=<64+ chars> \
MP_WEBHOOK_SECRET=<hex 32> \
MP_ADMIN_EMAIL=admin@suaempresa.com \
MP_ADMIN_PASSWORD=<16-20 chars, letras+numeros> \
MP_DATA_DIR=/var/lib/munchkin-park \
node dist/munchkin-park/server/server.mjs
```

- O boot **falha** em produção se `JWT_SECRET`/`MP_ENCRYPTION_KEY` estiverem
  ausentes/curtos e se a base de usuários estiver vazia sem `MP_ADMIN_PASSWORD`.
- Execute **um único processo** por diretório de dados (PM2 em modo *fork*, nunca
  *cluster*) — o JsonStore mantém lock exclusivo de processo e aborta duplicatas.
- Health check: `GET /api/health`.

## 14. Testes automatizados

```bash
npm run type-check    # tsc --noEmit (tipagem estrita)
npm test              # Vitest + Supertest — suíte completa
npm run test:watch    # modo watch
npm run test:coverage # com cobertura
```

Resultado da suíte atual (Node 24, Linux): **6 arquivos, 134 testes, todos
passando** (~30 s). A suíte monta a API real em memória com banco temporário
(sem `data/` do desenvolvedor) e cobre, entre outros:

| Área | Cenários |
|---|---|
| Autenticação | cadastro, login, senha incorreta, CPF inválido, e-mail duplicado, tipos de token, cookie httpOnly |
| Sessões | rotação de refresh, **detecção de reuso** (revoga a cadeia), logout, logout-all, usuário desativado |
| Autorização | escalonamento de privilégio (6 defesas), admin rebaixado perde acesso com token antigo |
| Financeiro | webhook HMAC sobre corpo bruto, valor/moeda divergentes, **idempotência** de eventos, reembolso, máquina de estados |
| Concorrência | compras simultâneas, estoque não negativo, escritas intercaladas sem corrupção, unicidade de QR Code |
| Dashboard | **faturamento apenas de pedidos pagos** (regressão de bug) |
| Contato | anti-spam: honeypot, tempo mínimo, domínio inexistente, excesso de links |
| Integridade | corrupção de banco → backup `.corrupt.*`, backups automáticos |

> Os testes usam apenas dados fictícios (CPF de teste padrão, e-mails `@test.com`).
> Nenhum resultado deve ser relatado sem execução — os números acima correspondem
> à execução real documentada no processo de publicação (dez/2025).

## 15. Segurança da aplicação

- **Senhas**: bcrypt cost 12; hash dummy em login de usuário inexistente (anti
  timing attack); `senha_hash` nunca sai da API.
- **Sessões**: access 15 min + refresh 7 dias com `typ` separados; refresh não
  serve como access; **rotação** a cada `/refresh` com **detecção de reuso**
  (revoga toda a cadeia); revogação por dispositivo e `logout-all`; interceptor
  com mutex (uma renovação simultânea).
- **PII em repouso (LGPD)**: e-mail, CPF, telefone, endereço e nascimento
  criptografados com **AES-256-GCM** (IV aleatório por registro); **blind indexes
  HMAC-SHA256** para busca/unicidade sem texto puro; rotação de chaves com
  `MP_ENCRYPTION_KEY_PREVIOUS` (lazy re-encryption + script `reencrypt.mjs`).
- **Sem segredos no código**: não há senha padrão nem chave fixa; dev usa segredo
  efêmero com aviso; produção **fail-fast**.
- **Hardening HTTP**: Helmet com CSP (`default-src 'self'`, `img-src 'self' data:`),
  HSTS 1 ano, `frame-ancestors 'none'`; CORS explícito; rate limits (login 5/15min,
  cadastro 10/15min, contato 5/h, global 60/min); JSON limitado a 1 MB.
- **Validação server-side**: CPF matemático, limites por campo, sanitização,
  whitelist de status; preços **sempre** recalculados no servidor; valores
  monetários em **centavos inteiros**.
- **Auditoria**: log de ações administrativas **sem PII** (apenas IDs e ações).
- Detalhes completos, incluindo procedimento de rotação de chaves e roadmap
  (refresh em cookie HttpOnly, CSP com nonce, SQLite): [SECURITY.md](./SECURITY.md).

## 16. Banco de dados e persistência

O **JsonStore** (`src/server/api/store.ts`) é um banco documental em arquivos JSON
escrito em JavaScript puro (sem módulos nativos):

- **Escrita atômica** em todos os commits (`tmp` + `rename`).
- **Transações** (`db.tx`) com snapshot de todas as coleções e rollback em erro.
- **Lock exclusivo de processo** — um segundo processo no mesmo `MP_DATA_DIR`
  aborta o boot (proteção contra corrupção por escrita concorrente).
- **Anti-corrupção**: arquivo inválido vira backup `.corrupt.<ts>`; em produção,
  corrupção **lança erro** (nunca inicializa vazio em silêncio).
- **Backups automáticos** a cada N escritas (`MP_BACKUP_INTERVAL`, padrão 50).
- **IDs à prova de colisão** (`max+1` com verificação de existência).

Coleções: `usuarios`, `brinquedos`, `camisetas`, `estoque`, `ingressos`,
`cupons`, `pedidos`, `ingressos_comprados`, `sessoes`, `webhooks`,
`manutencoes`, `logs_auditoria` (ver tipos em `db.ts`). O seed do **catálogo**
é anônimo (nomes de atrações/produtos fictícios); o seed de **usuários** exige
`MP_ADMIN_PASSWORD`.

## 17. Autenticação e autorização

- Registro/login via `/api/auth/register` e `/api/auth/login` (bcrypt + blind
  index para localizar o usuário sem texto puro).
- Tokens: access (15 min, `typ:"access"`) + refresh (7 dias, `typ:"refresh"`,
  `jti` vinculado a sessão persistida).
- Guardas de rota no frontend (`authGuard`, `adminGuard`) **revalidam a sessão no
  servidor** (`ensureSessionValid`); o servidor revalida usuário e perfil no banco
  a cada requisição protegida (`requireAuth`/`requireAdmin`) — não confia só no JWT.
- Regras testadas: admin rebaixado a comum perde acesso **imediatamente** mesmo
  com access token ainda válido; usuário desativado é bloqueado.
- Frontend guarda tokens em `sessionStorage` (não `localStorage`).

## 18. Integrações e pagamentos

O projeto implementa o **contrato server-side completo de pagamentos**, sem
acoplar a um provedor específico:

- Checkout cria pedido com **reserva de estoque** (15 min, configurável) e status
  `aguardando_pagamento`.
- `POST /api/webhooks/pagamento` valida **HMAC-SHA256 sobre o corpo bruto**
  (`X-Signature`, comparação timing-safe), confere **valor (centavos), moeda
  (BRL), provedor e `transaction_id`** contra o pedido e é **idempotente** por
  `event_id` (duplicata legítima → `200 idempotente:true`; adulteração → `409`).
- Pipeline financeiro dedicado: `confirmar-pagamento` e `reembolsar` (endpoints
  admin) executam decremento/devolução de estoque e emissão/recuperação de
  ingressos; status financeiros não são setáveis pelo PATCH genérico.
- **Para plugar um provedor real** (PagSeguro, Mercado Pago, Stripe): configure
  `MP_WEBHOOK_SECRET` (+ tokens em `MP_PAGSEGURO_TOKEN` etc.) e implemente a
  verificação servidor-servidor no ponto `verifyWithProvider`
  (`src/server/api/payments.ts`) conforme o contrato oficial do provedor.
  Sem provedor configurado, a validação por assinatura + conferência financeira
  permanece ativa (documentada em logs).

## 19. Diretrizes de contribuição

Leia [CONTRIBUTING.md](./CONTRIBUTING.md). Em resumo: fork + branch descritivo;
commits no padrão *Conventional Commits*; mantenha `npm run type-check`,
`npm test` e `npm run build` verdes; novos comportamentos de segurança/financeiro
exigem testes; **nunca** commite segredos, `data/` ou dados pessoais;
vulnerabilidades **não** são reportadas em issues públicas (ver
[SECURITY.md](./SECURITY.md)).

## 20. Créditos e referências

Dependências e licenças individuais estão detalhadas em
[CREDITS.md](./CREDITS.md) — a licença MIT deste projeto **não** se estende às
bibliotecas de terceiros, cada uma sob sua própria licença. Principais bases
oficiais de documentação:

- [Angular](https://angular.dev) · [Angular SSR](https://angular.dev/guide/ssr)
- [Express](https://expressjs.com) · [Helmet](https://helmetjs.github.io) · [express-rate-limit](https://github.com/express-rate-limit/express-rate-limit)
- [Tailwind CSS](https://tailwindcss.com/docs) · [RxJS](https://rxjs.dev)
- [Vitest](https://vitest.dev) · [Supertest](https://github.com/ladjs/supertest)
- [bcrypt.js](https://github.com/dcodeIO/bcrypt.js) · [jsonwebtoken](https://github.com/auth0/node-jsonwebtoken) · [node-qrcode](https://github.com/soldair/node-qrcode)
- [Node.js crypto](https://nodejs.org/docs/latest/api/crypto.html) (AES-256-GCM, HMAC, scrypt)

## 21. Licença MIT

Este projeto é distribuído sob a **Licença MIT** — texto completo no arquivo
[LICENSE](./LICENSE), com copyright `Copyright (c) 2026 ocarloseduardo10`.

Resumo prático (sem valor jurídico — leia o LICENSE): você pode usar, copiar,
modificar, mesclar, publicar, distribuir, sublicenciar e vender cópias do
software, desde que mantenha o aviso de copyright e a permissão acima. O software
é fornecido "como está", sem garantias. Bibliotecas de terceiros seguem suas
próprias licenças (ver [CREDITS.md](./CREDITS.md)).

## 22. Informações acadêmicas

| Item | Informação |
|---|---|
| Instituição | **Escola Técnica de Ceilândia** — Brasília, Distrito Federal, Brasil |
| Natureza | Trabalho de Conclusão de Curso (TCC) — projeto acadêmico |
| Produto | Sistema web de venda de ingressos/produtos de parque de diversões |
| Stack principal | Angular 22.3 · TypeScript · Node.js · Express 5 |
| Autor/criador | [@ocarloseduardo10](https://github.com/ocarloseduardo10) |

> Aviso: projeto acadêmico e independente. A instituição é citada apenas como
> contexto do TCC; **não** há declaração de certificação, patrocínio ou endosso
> institucional ao sistema. Conteúdo, atrações, preços e contatos do site são
> fictícios, e os dados de exemplo são gerados por seed anônimo.

## 23. Autor

Desenvolvido e mantido por **Carlos Eduardo** ([@ocarloseduardo10](https://github.com/ocarloseduardo10)).

- Repositório: <https://github.com/ocarloseduardo10/munchkin-park>
- Issues: <https://github.com/ocarloseduardo10/munchkin-park/issues>
- Vulnerabilidades: canal privado —
  [Security Advisories](https://github.com/ocarloseduardo10/munchkin-park/security/advisories/new)

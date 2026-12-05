# MAPA DO PROJETO — Munchkin Park 3.1

Guia de navegação do código para desenvolvedores. Cada seção aponta o arquivo
responsável e o que ele faz, na ordem em que uma requisição/navegação percorre
o sistema.

```
munchkin-park/
├── src/                        → código-fonte (Angular + Express)
│   ├── server.ts               → servidor Express raiz (SSR + /api)
│   ├── main.ts                 → bootstrap do navegador
│   ├── main.server.ts          → bootstrap do servidor (SSR)
│   ├── index.html              → shell HTML
│   └── styles.css              → Tailwind 4 + tema (design tokens)
├── public/                     → estáticos (img/, videos/, favicon)
├── scripts/                    → seed.mjs, crypto.mjs, reencrypt.mjs
├── tests/                      → Vitest + Supertest (45 casos)
├── data/                       → banco JSON (NÃO comitar)
└── dist/                       → build de produção (gerado)
```

## 1. Rotas do Angular (`src/app/app.routes.ts`)

| Rota | Proteção | Componente | Renderização |
| --- | --- | --- | --- |
| `/` | — | redirect → `/home` | — |
| `/home` | pública | `pages/home/home.component.ts` | Prerender (SSG) |
| `/sobre` | pública | `pages/sobre/sobre.component.ts` | Prerender |
| `/contatos` | pública | `pages/contatos/contatos.component.ts` | Prerender |
| `/info` | pública | `pages/info/info.component.ts` | Prerender |
| `/brinquedos` | pública | `pages/brinquedos/brinquedos.component.ts` | Prerender |
| `/mapa` | pública | `pages/mapa/mapa.component.ts` | CSR |
| `/login` | pública | `pages/login/login.component.ts` | Prerender |
| `/cadastro` | pública | `pages/cadastro/cadastro.component.ts` | Prerender |
| `/camisetas` | **authGuard** | `pages/camisetas/camisetas.component.ts` | CSR |
| `/ingressos` | **authGuard** | `pages/ingressos/ingressos.component.ts` | CSR |
| `/carrinho` | **authGuard** | `pages/carrinho/carrinho.component.ts` | CSR |
| `/meus-ingressos` | **authGuard** | `pages/meus-ingressos/…` | CSR |
| `/cliente` | **authGuard** | `pages/cliente/cliente-configuracoes.component.ts` | CSR |
| `/admin` | **adminGuard** | `pages/admin/admin.component.ts` (shell) | CSR |
| `/admin/dashboard` | adminGuard | `pages/admin/dashboard/…` | CSR |
| `/admin/brinquedos[/:id]` | adminGuard | `pages/admin/brinquedos/…` | CSR |
| `/admin/camisetas[/:id]` | adminGuard | `pages/admin/camisetas/…` | CSR |
| `/admin/usuarios/:id/editar` | adminGuard | `pages/admin/usuarios/…` | CSR |
| `/admin/manutencao` | adminGuard | `pages/admin/manutencao/…` | CSR |
| `/admin/cupons` | adminGuard | `pages/admin/cupons/…` | CSR |
| `/admin/ingressos` | adminGuard | `pages/admin/ingressos/…` | CSR |
| `**` (404) | pública | `pages/not-found/not-found.component.ts` | CSR |

Modos de renderização por rota: `src/app/app.routes.server.ts`
(Prerender nas públicas; CSR nas autenticadas — dependem de sessão).

## 2. Fluxo de autenticação (o caminho completo)

```
Login (login.component.ts)
  → AuthService.login()                src/app/core/services/auth.service.ts
  → POST /api/auth/login               src/server/api/routes/auth.ts
  → bcrypt + blind index (HMAC)       src/server/api/auth.ts
  → { accessToken (15min), refreshToken (7d), user }
  → sessionStorage (mp_access_token / mp_refresh_token / mp_user_cache)
  → redirect: perfilId=1 → /admin | senão returnUrl → /cliente
```

- **Guards**: `src/app/core/guards/auth.guard.ts` (revalida via `/auth/me`),
  `admin.guard.ts` (só perfil_id=1; cliente logado → `/cliente`).
- **Interceptor de token**: `src/app/core/http/auth.interceptor.ts` — anexa
  `Bearer`, e em 401 tenta **uma** renovação via `/auth/refresh` com mutex
  (`share()`) e refaz a requisição original.
- **Interceptor de erros**: `src/app/core/http/error.interceptor.ts` — toast
  ao usuário; em 401 final → logout.
- **Servidor (validação JWT)**: `src/server/api/middleware.ts`
  (`requireAuth`, `requireAdmin`) — revalida usuário no banco (defesa em
  profundidade, cobre rebaixamento/inativação).
- **Sessões/rotação**: `src/server/api/auth.ts` — refresh token com `jti`,
  rotação, detecção de reuso (revoga todas as sessões), logout/logout-all.

## 3. API Express (`src/server.ts` + `src/server/api/index.ts`)

| Endpoint | Arquivo da rota | Proteção |
| --- | --- | --- |
| `POST /api/auth/register` | `routes/auth.ts` | rate limit 10/15min |
| `POST /api/auth/login` | `routes/auth.ts` | rate limit 5/15min |
| `GET /api/auth/me` | `routes/auth.ts` | requireAuth |
| `POST /api/auth/refresh` | `routes/auth.ts` | — (token no body) |
| `POST /api/auth/logout[-all]` | `routes/auth.ts` | requireAuth |
| `GET /api/brinquedos` | `routes/attractions.ts` | pública |
| `GET/PUT /api/camisetas` | `routes/products.ts` | PUT = requireAdmin |
| `GET /api/ingressos` | `routes/tickets.ts` | pública (GET) |
| `POST /api/pedidos` | `routes/orders.ts` | requireAuth |
| `POST /api/contato` | `routes/contact.ts` | rate limit 5/h + anti-spam |
| `GET /api/dashboard` | `routes/dashboard.ts` | requireAdmin |
| `GET/PATCH /api/usuarios` | `routes/users.ts` | requireAdmin |
| `/api/manutencoes` | `routes/maintenance.ts` | requireAdmin |
| `GET /api/mapa` | `routes/map.ts` | pública |
| `/api/cupons` | `routes/coupons.ts` | pública (validação) / admin |
| `POST /api/webhooks` | `routes/webhooks.ts` | assinatura HMAC |

Middleware global (em `index.ts`): CORS explícito, rate limit 60/min,
JSON 1MB com `rawBody` capturado (validação HMAC sobre bytes originais).

## 4. Persistência e criptografia

| Camada | Arquivo | Função |
| --- | --- | --- |
| Store JSON | `api/store.ts` | Collections + transações + backup + atomicidade |
| Tipos/seed | `api/db.ts` | `*Row` de todas as tabelas + seed inicial |
| Cripto PII | `api/crypto.ts` | AES-256-GCM + blind index HMAC + rotação |
| Migração | `api/crypto-migration.ts` | Re-encrypt lazy (chave antiga → nova) |
| Scripts | `scripts/seed.mjs` | Cria admin (bcrypt + blind index) |
| Scripts | `scripts/reencrypt.mjs` | Re-encrypt em lote do banco |

Tabelas (arquivos em `data/`): `usuarios`, `brinquedos`, `camisetas`,
`estoque`, `ingressos`, `cupons`, `pedidos`, `pedidos_itens`,
`reservas_estoque`, `ingressos_comprados`, `mensagens_contato`,
`manutencoes`, `logs_auditoria`, `sessoes`, `webhooks`.

## 5. Pagamentos, estoque e ingressos

| Arquivo | Responsabilidade |
| --- | --- |
| `api/payments.ts` | Verificação de pagamento por provedor (status da integração) |
| `api/services/payment-processing.ts` | Máquina de estados do pedido (pago/cancelado/reembolso) |
| `api/routes/webhooks.ts` | Entrada de webhooks — HMAC sobre raw body + idempotência |
| `api/stock.ts` | Reservas de estoque, expiração, devolução |
| `routes/orders.ts` | Checkout: cria pedido, reserva estoque, ingressos |

Regra inegociável (já implementada): pedido só vira **pago** com assinatura
válida + conferência de valor/moeda/transação; ingressos e consumo de estoque
só após confirmação financeira. Reembolso devolve estoque.

## 6. Frontend — serviços e UI

| Arquivo | Função |
| --- | --- |
| `core/services/auth.service.ts` | Sessão (tokens em signals + sessionStorage) |
| `core/services/cart.service.ts` | Carrinho (signal + persistência) |
| `core/services/data.service.ts` | Catálogo (brinquedos/camisetas/ingressos) |
| `core/services/api/*.ts` | Contato, pedidos, ingressos, dashboard |
| `shared/layout/navbar|footer` | Shell (menu, dropdown do usuário, carrinho) |
| `shared/ui/*` | Icon (SVG inline), toast, confirm-dialog, page-hero |
| `shared/pipes/*` | `real` (moeda), `data-br` (datas) |
| `shared/validators/*` | CPF, senha forte, máscaras |

## 7. Testes (`tests/`)

| Arquivo | Cobre |
| --- | --- |
| `setup.ts` | App de teste isolada, cria admin/usuarios, helpers de login |
| `integration.test.ts` | Auth, CRUDs, autorização, pedidos, estoque, contato |
| `security.test.ts` | Escalonamento de privilégio, tipos de token, cookies httpOnly |
| `payments.test.ts` | Webhooks, assinaturas, reembolsos, QR codes |
| `financial.test.ts` | Consistência financeira (centavos inteiros) |
| `concurrency.test.ts` | Compras simultâneas, estoque, escritas concorrentes |
| `dashboard.test.ts` | Faturamento apenas de pedidos pagos (regressão) |

Total atual: **134 testes** em 6 arquivos. Rodar: `npm test` (Vitest) · `npm run test:coverage`.

## 8. Anti-spam / anti-phishing do formulário de contato

Camada cliente (`contatos.component.ts`): verificador de e-mail assíncrono
(sintaxe, domínios descartáveis, typos como `@gmal.com`, TLD suspeito),
honeypot oculto `website` e tempo mínimo de preenchimento (3s).

Camada servidor (`routes/contact.ts`): honeypot → descarte silencioso (202),
tempo mínimo, **DNS MX/A real do domínio** com timeout, heurísticas de
phishing (pedidos de senha/conta/cartão via canal público) e limite de links,
rate limit 5/h por IP, mensagem e e-mail criptografados em repouso.

## 9. Comandos essenciais

```bash
npm ci                        # instala dependências (Node >= 22.16.0)
npm run type-check             # tsc --noEmit
npm test                      # Vitest (134 testes)
npm run build                 # build SSR + prerender → dist/
node scripts/seed.mjs         # cria admin (defina MP_ADMIN_PASSWORD)
npm run serve:ssr:munchkin-park   # sobe dist/server/server.mjs (porta 4000)
```

Ambiente: copie `.env.example` → `.env` (`JWT_SECRET`,
`MP_ENCRYPTION_KEY`, `MP_WEBHOOK_SECRET`, `MP_DATA_DIR`...). Em produção
(`NODE_ENV=production`) segredos ausentes interrompem o boot (fail-fast).

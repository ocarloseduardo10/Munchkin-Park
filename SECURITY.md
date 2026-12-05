# Security — Munchkin Park v3.1

## Política de segurança e divulgação responsável

Este é um projeto acadêmico (TCC — Escola Técnica de Ceilândia, Brasília/DF),
mantido com esforço de melhor esforço (best-effort). A segurança é tratada
como requisito central do sistema, e vulnerabilidades são levadas a sério.

### Como reportar uma vulnerabilidade

- **NÃO abra issue pública** e não publique detalhes técnicos de exploração
  em discussões abertas.
- Use o canal **privado do GitHub**: aba *Security* →
  [*Report a vulnerability*](https://github.com/ocarloseduardo10/munchkin-park/security/advisories/new)
  (Security Advisory rascunho). Isso mantém os detalhes confidenciais.
- Inclua: descrição do problema, versão/commit afetado, passos de
  reprodução ou proof-of-concept, impacto estimado e sugestão de correção.
- Não teste vulnerabilidades contra sistemas em produção e não acesse
  dados que não sejam seus.

### O que esperar

- Confirmação do recebimento e triagem inicial no melhor esforço.
- Correções prioritárias para falhas de autenticação/autorização,
  pagamento/financeiro e vazamento de dados pessoais (LGPD).
- Crédito ao pesquisador na correção, salvo solicitação de anonimato.

### Orientações para quem opera o projeto (não divulgue credenciais)

- Nunca compartilhe `JWT_SECRET`, `MP_ENCRYPTION_KEY`,
  `MP_WEBHOOK_SECRET` ou `MP_ADMIN_PASSWORD` — nem em prints, logs,
  issues, vídeos de demonstração ou mensagens de suporte.
- O código **não contém senha padrão**: a primeira conta administrativa é
  criada somente a partir de `MP_ADMIN_PASSWORD` (16–20 caracteres, letras
  e números). Em produção, segredo ausente/fraco **aborta o boot**.
- Se suspeitar que uma credencial vazou, **troque-a imediatamente**
  (`JWT_SECRET`/`MP_ENCRYPTION_KEY` exigem procedimento de rotação —
  seção 11 abaixo) e revogue as sessões (`logout-all`).
- Dados de usuários (`data/`) nunca são versionados nem enviados em
  relatórios; para reproduzir um bug, use os fixtures de teste.

---

Este documento descreve as medidas de segurança implementadas e como operá-las.

## 1. Autenticação e Autorização

### JWT com tipos separados
- **Access token**: TTL 15min, payload `typ:"access"`. Usado em `Authorization: Bearer`.
- **Refresh token**: TTL 7 dias, payload `typ:"refresh"` + `jti` (UUID). Usado apenas em `/api/auth/refresh`.
- O middleware `requireAuth` chama `verifyAccessToken()` que **rejeita** refresh tokens usados como access.
- O middleware `requireAdmin` valida adicionalmente `perfil_id=1` no banco (defesa em profundidade).

### Rotação de refresh token
- Cada chamada a `/api/auth/refresh` emite um novo access + novo refresh.
- O refresh anterior é marcado como `rotacionada` (não pode mais ser usado).
- Detecção de reuso: se um refresh rotacionado for reutilizado, **revoga toda a cadeia** de sessões do usuário.
- Implementação: `src/server/api/auth.ts` (`rotateRefreshToken`, `detectReuseAndRevoke`).

### Revogação de sessões
- `POST /api/auth/logout` com `refreshToken` no body: revoga apenas aquela sessão.
- `POST /api/auth/logout-all`: revoga todas as sessões do usuário (todos dispositivos).
- Troca de senha: revoga todas as sessões automaticamente.
- Exclusão de usuário (admin): revoga todas as sessões do usuário excluído.

### Frontend
- `AuthService.tryRefresh()` com mutex: uma única renovação simultânea (evita race condition).
- `authInterceptor` renova automaticamente em 401 e refaz a requisição original.
- `errorInterceptor` não duplica toast em 401 (authInterceptor já tratou).
- Guards `authGuard` e `adminGuard` revalidam no servidor (`ensureSessionValid`).

## 2. Criptografia em repouso (LGPD)

### Dados sensíveis (PII) — AES-256-GCM
- Campos: `email`, `cpf`, `telefone`, `ende`, `cidade`, `estado`, `bairro`, `dtnasc`.
- IV aleatório por registro (96 bits) — ciphertext diferente a cada gravação.
- Tag de autenticação GCM — detecta adulteração.
- Prefixo `enc::` marca valores criptografados (compatível com texto puro legado).

### Blind indexes — HMAC-SHA256
- `email_hash` e `cpf_hash` permitem busca/unicidade sem texto puro no banco.
- Não reversível; não revela o valor original.
- Implementação: `src/server/api/crypto.ts`.

### Rotação de chaves
- `MP_ENCRYPTION_KEY` — chave atual.
- `MP_ENCRYPTION_KEY_PREVIOUS` — chave anterior (opcional).
- Valores com prefixo `enc::v0::` são lidos com a chave anterior (lazy re-encryption).
- Novos valores sempre usam a chave atual (prefixo `enc::`).
- **Atenção**: blind indexes usam apenas a chave atual. Em rotação, é necessário recalcular todos os blind indexes via script de migração.

## 3. Senhas

- **bcrypt** com cost factor 12 (one-way, nunca reversível).
- `senha_hash` nunca é retornado em nenhuma rota da API.
- Hash dummy em login de usuário inexistente (evita timing attack).
- Política de senha: 8-20 caracteres, exige letras E números.
- Troca de senha requer senha atual + revoga todas as sessões.

## 4. Banco de Dados

### Anti-corrupção
- Em caso de erro de parsing, faz backup `.corrupt.<ts>` e NÃO descarta dados.
- Em produção, corrupção **lança erro** (aborta boot).
- Em dev/test, inicializa vazio com aviso (preserva o backup).
- Implementação: `src/server/api/store.ts`.

### Escrita atômica
- Toda escrita usa `tmp + rename` (rename é atômico no POSIX/NTFS).
- Backups automáticos a cada `MP_BACKUP_INTERVAL` escritas (default 50).

### IDs à prova de colisão
- `nextId()` calcula `max(id)+1` e verifica existência (suporta IDs manuais).

### Transações
- `db.tx(fn)`: snapshot de todas as collections antes de `fn`, commit no final.
- Se `fn` lançar, restauração do snapshot (rollback).
- Single-threaded JS: sem concorrência entre transações.
- Para alta concorrência, migrar para SQLite (transações reais).

## 5. Pagamentos

### Status do pedido
- Pedido nunca nasce `pago` — status inicial `aguardando_pagamento`.
- Outros status: `pago`, `enviado`, `entregado`, `cancelado`, `falhou`.
- Admin pode mudar manualmente via `PATCH /api/pedidos/:id/status` (auditado).

### Webhook
- `POST /api/webhooks/pagamento` recebe confirmação do provedor.
- **Assinatura HMAC-SHA256**: header `X-Signature` validado contra `MP_WEBHOOK_SECRET`.
- Em produção, `MP_WEBHOOK_SECRET` é obrigatório.
- Em dev/test, se ausente, aceita sem assinatura (para testes locais).

### Idempotência
- Cada evento tem `event_id` único (do provedor).
- Eventos duplicados NÃO são reprocessados (retorna 200 com `idempotente: true`).
- Implementação: collection `webhooks` com `event_id` + `processado`.

### Liberação de ingressos
- Ingressos com QR Code só são gerados APÓS webhook marcar pedido como `pago`.
- Validação de QR no parque: ingresso só pode ser usado se pedido estiver `pago`.
- Ingresso usado não pode ser reutilizado (status `usado`).

### Estoque
- Estoque decrementado APENAS após confirmação de pagamento (não no checkout).
- Verificação no checkout acumula consumo (mesmo item repetido no carrinho).
- Estoque nunca fica negativo (`Math.max(0, ...)` no webhook).

## 6. Hardening HTTP

### Helmet com CSP
- `default-src 'self'`
- `script-src 'self'`
- `style-src 'self' 'unsafe-inline'` (Angular SSR injeta estilos inline)
- `img-src 'self' data:` (QR codes são data URLs)
- `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`
- HSTS com preload (1 ano)
- Referrer-Policy: `strict-origin-when-cross-origin`

### CORS explícito
- `MP_CORS_ORIGINS` lista origens permitidas (separadas por vírgula).
- Em SSR, mesma origem é sempre permitida.
- `Access-Control-Allow-Credentials: true` + `Vary: Origin`.

### Rate limiting
- Login: 5 req/15min por IP
- Cadastro: 10 req/15min por IP
- Contato: 5 req/hora por IP
- Global: 60 req/min por IP
- Desativado em testes (vitest).

### Validação de entradas
- `src/server/api/validation.ts`: CPF matemático, telefone, e-mail, senha, datas, IDs, preços, status.
- Limites de tamanho por campo (`LIMITES`).
- Sanitização remove caracteres de controle.
- Whitelist de status de pedido.

## 7. Auditoria

- `auditLog(usuarioId, acao, detalhe, ip)` registra em `logs_auditoria`.
- **NUNCA** registra dados pessoais (CPF, telefone, e-mail, senha).
- Detalhe sanitizado (remove controle, limita a 500 chars).
- Em caso de falha ao logar, registra no console mas NÃO propaga (não-fatal).

## 8. Fail-fast em produção

- `assertSecretsInProduction()` em `src/server/api/index.ts`:
  - `NODE_ENV=production` + `JWT_SECRET` ausente/curto → throw.
  - `NODE_ENV=production` + `MP_ENCRYPTION_KEY` ausente/curto → throw.
- Chave efêmera aleatória (em dev) NUNCA fixa no código (eliminada `mp-ephemeral-dev-key-not-for-production-use-0000`).

## 9. Vulnerabilidades mitigadas (auditoria OWASP-style)

| # | Vulnerabilidade | Mitigação |
|---|----------------|-----------|
| A01 | Broken Access Control | `requireAuth` + `requireAdmin` em todas as rotas; validação de propriedade; JWT com typ; defesa em profundidade no banco |
| A02 | Cryptographic Failures | bcrypt + AES-256-GCM + HMAC blind indexes; sem chaves fixas; fail-fast em produção |
| A03 | Injection | Sanitização, validação server-side, JSON parser com limite |
| A04 | Insecure Design | Transações, idempotência, status whitelist |
| A05 | Security Misconfiguration | Helmet CSP, CORS explícito, sem defaults inseguros |
| A07 | Auth Failures | Rotação de refresh, detecção de reuso, revogação |
| A08 | Software/Data Integrity | Webhook com assinatura HMAC, idempotência |
| A09 | Logging Failures | Logs de auditoria sem PII |
| A10 | SSRF | CORS explícito, allowed origins |

## 10. O que ainda falta (roadmap)

- Migrar JsonStore para SQLite com transações reais (recomendado quando o volume crescer).
- Implementar renovação automática de sessão com backoff no frontend (já há mutex; falta backoff exponencial).
- Adicionar CSP nonce-based para eliminar `'unsafe-inline'` em styles.
- Adicionar testes E2E (Playwright) para fluxos completos do usuário.
- Implementar rotação automática de chaves de criptografia (script de migração).

## 11. Rotação de chaves (procedimento)

1. Defina `MP_ENCRYPTION_KEY` com a nova chave.
2. Defina `MP_ENCRYPTION_KEY_PREVIOUS` com a chave antiga.
3. Reinicie o servidor. Dados antigos continuam acessíveis: `decrypt()` faz **fallback** para a chave anterior; login localiza registros via `blindIndexPrevious()` e migra lazy (re-criptografa + recalcula `email_hash`/`cpf_hash` na primeira leitura).
4. Execute o script de migração em lote para re-encriptar TODOS os registros e recalcular blind indexes:
   ```bash
   MP_DATA_DIR=./data MP_ENCRYPTION_KEY=<nova> MP_ENCRYPTION_KEY_PREVIOUS=<antiga> node scripts/reencrypt.mjs
   ```
   O script faz backup, migra com validação (descriptografa + confere blind indexes), conta migrados/erros/pendentes, e é idempotente.
5. Execute novamente até reportar **0 pendentes** (confirmação).
6. Após validar, remova `MP_ENCRYPTION_KEY_PREVIOUS`.

**Atenção**: blind indexes (email_hash, cpf_hash) precisam ser recalculados com a nova chave. A migração lazy (login/`/me`) + o script em lote cobrem isso — login **não interrompe** durante a rotação.

---

## 12. Addendum v3.2 — Medidas adicionais

- **Webhook de pagamento**: assinatura HMAC-SHA256 sobre o **corpo RAW** (`req.rawBody`, capturado via `json({ verify })`), comparação timing-safe. Conferência financeira obrigatória (valor em centavos, moeda BRL, provedor, transaction_id) contra o pedido — divergência rejeita (422) sem marcar pago. Integridade de `event_id` via `payload_hash` (adulteração → 409; duplicata legítima → 200 idempotente). Anti-replay por `transaction_id`.
- **Máquina de estados de pedidos**: transições controladas (`payments.ts canTransition`); status financeiros (`pago`, `reembolsado`) **não** são setáveis via PATCH admin genérico — exigem endpoints dedicados (`/confirmar-pagamento`, `/reembolsar`) que executam o pipeline financeiro completo.
- **CSP global**: Helmet no app Express (`server.ts`) cobre SSR + estáticos + API (antes só `/api`). HSTS, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy.
- **Mutex de refresh real**: `share()` + `finalize()` compartilham UMA execução `/auth/refresh` entre todas as 401 concorrentes (elimina rotação duplicada que dispararia detecção de reuso).
- **Recuperação de ingressos**: `liberarIngressosDoPedido` idempotente por quantidade (placeholders + QR recovery); `/validar` com check-and-set atômico anti-concorrência.

### Hardening futuro recomendado

**Refresh token em cookie HttpOnly** (migração conjunta):
- O access token permanece em memória/sessionStorage (o interceptor precisa lê-lo para anexar `Bearer`; sem BFF não pode ser HttpOnly).
- Migrar o **refresh token** para cookie `HttpOnly; Secure; SameSite=Strict` (backend `res.cookie` em login/register/refresh; `/auth/refresh` lê o cookie, não o body).
- Adicionar proteção CSRF no `/auth/refresh` e `/auth/logout` (double-submit cookie ou token CSRF) — pois o cookie torna esses endpoints cookie-autenticados.
- Adaptar interceptor (não envia refresh no body), logout (backend limpa cookie), SSR (forward de cookies nas requisições server-side).
- Esta migração reduz o risco de roubo do refresh token via XSS, mas exige mudança coordenada backend+frontend+SSR.

**SQLite (migração não-destrutiva)**:
- O JsonStore v3.2 tem transações atômicas reais (testadas), mas é single-threaded (sem concorrência entre transações). Para alta concorrência/throughput financeiro, migrar para SQLite (`better-sqlite3`, transações ACID reais).
- Plano: migrações versionadas, backup antes, importer do JsonStore, validação de contagens/relacionamentos, rollback operacional, teste com cópia realista. Não manter dois bancos graváveis simultaneamente.

**CSP nonce-based**: eliminar `'unsafe-inline'` de `script-src` via nonce per-request (`CSP_NONCE` no `@angular/ssr`). Exige wiring do nonce através do renderer SSR.

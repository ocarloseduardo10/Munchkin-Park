# Contributing — Munchkin Park

Obrigado pelo interesse em contribuir! Este é um projeto acadêmico
(Trabalho de Conclusão de Curso da Escola Técnica de Ceilândia — Brasília/DF),
mantido por [@ocarloseduardo10](https://github.com/ocarloseduardo10).
Contribuições são bem-vindas e seguem as diretrizes abaixo.

## Código de conduta

Seja respeitoso nas discussões. Críticas técnicas são bem-vindas;
comportamento hostil não. Não publique dados pessoais, credenciais ou
conteúdo ofensivo em issues, pull requests ou commits.

## Como configurar o ambiente

```bash
git clone https://github.com/ocarloseduardo10/munchkin-park.git
cd munchkin-park
npm install --legacy-peer-deps
cp .env.example .env        # ajuste as variáveis (não faça commit do .env)
npm run dev                 # API em :4000 + UI em :4200
```

Requisitos: Node.js >= 22.16.0 e npm. Consulte o [README](./README.md)
para detalhes completos de instalação, variáveis de ambiente e execução.

## Regras essenciais

1. **Segurança primeiro**
   - Nunca faça commit de segredos (`.env`, chaves, senhas, tokens).
   - Não existe senha padrão no código: `MP_ADMIN_PASSWORD` é obrigatória
     para criar administradores.
   - Não desative validações server-side, rate limits, Helmet/CSP ou
     verificações de autorização para "facilitar" um teste.
   - Valores monetários são **inteiros em centavos** (`precoCentavos`,
     `totalCentavos`). Não introduza `float` para dinheiro.
2. **Preserve comportamentos auditados**
   - Pedidos nunca nascem `pago`; ingressos/QR só existem após confirmação
     de pagamento (webhook HMAC assinado e idempotente).
   - Dados sensíveis em repouso são criptografados (AES-256-GCM) com blind
     index (HMAC-SHA256). Não armazene PII em texto puro.
3. **Não troque dependências principais** (Angular, TypeScript, Express,
   Vitest) sem justificar compatibilidade no Pull Request.

## Padrões de código

- **TypeScript estrito**: sem `any` implícito; prefira tipos explícitos.
- **Angular**: componentes standalone, signals e a sintaxe moderna de
  templates (`@if`/`@for`). Zoneless change detection.
- **Backend**: rotas sob `src/server/api/routes/`, validação em
  `validation.ts`, autorização via `requireAuth`/`requireAdmin`.
- **Formatação**: siga `.editorconfig` (indentação de 2 espaços, LF).
- **Commits**: use [Conventional Commits](https://www.conventionalcommits.org/pt-br/)
  em português ou inglês, ex.: `fix(api): validar cupom expirado`,
  `docs: atualizar README`, `test: cobrir idempotência do webhook`.

## Testes

Toda contribuição deve manter a suíte verde:

```bash
npm run type-check   # TypeScript sem emit
npm test             # Vitest + Supertest (integração)
npm run build        # build de produção (Angular + SSR)
```

- Novos comportamentos de segurança/financeiros exigem testes novos
  em `tests/` (use os helpers de `tests/setup.ts`).
- Não desative testes existentes; se um teste quebrou, investigue a causa.
- Não invente resultados: relate apenas o que você executou.

## Fluxo de Pull Request

1. Crie um branch descritivo a partir de `main`:
   `git checkout -b fix/minha-correcao`
2. Faça commits pequenos, descritivos e sem arquivos gerados
   (`dist/`, `node_modules/`, `data/` são ignorados pelo `.gitignore`).
3. Verifique antes de abrir o PR:
   ```bash
   git status
   git diff --check
   npm run type-check && npm test
   ```
4. Abra o PR descrevendo: o problema, a solução, os testes executados e
   evidências (logs/saídas). Link issues relacionadas com
   `Closes #<número>`.
5. O PR será revisado; faça `rebase`/`merge` de `main` se solicitado.

## Reportando bugs e vulnerabilidades

- **Bugs comuns**: abra uma [issue](https://github.com/ocarloseduardo10/munchkin-park/issues)
  com passos de reprodução, comportamento esperado/observado e versão do Node.
- **Vulnerabilidades de segurança**: NÃO abra issue pública — siga a
  [política de segurança](./SECURITY.md) (divulgação responsável privada).

## Dúvidas

Abra uma issue com a etiqueta `question` ou consulte o
[MAPA_DO_PROJETO.md](./MAPA_DO_PROJETO.md) para navegar pelo código.

# Créditos e Licenças de Terceiros — Munchkin Park

Este projeto (licença MIT, ver [LICENSE](./LICENSE)) utiliza bibliotecas de
terceiros que mantêm suas próprias licenças. **A licença MIT do projeto não
atribui ao autor direitos sobre código, imagens ou componentes de terceiros.**
As informações abaixo foram coletadas dos arquivos `package.json` das
dependências instaladas (`node_modules`) na data da publicação — consulte o
repositório oficial de cada projeto para o texto legal completo.

## Dependências de produção

| Pacote | Versão instalada | Licença | Projeto oficial |
|---|---|---|---|
| @angular/common | 22.3.0 | MIT | https://github.com/angular/angular |
| @angular/compiler | 22.3.0 | MIT | https://github.com/angular/angular |
| @angular/core | 22.3.0 | MIT | https://github.com/angular/angular |
| @angular/forms | 22.3.0 | MIT | https://github.com/angular/angular |
| @angular/platform-browser | 22.3.0 | MIT | https://github.com/angular/angular |
| @angular/platform-server | 22.3.0 | MIT | https://github.com/angular/angular |
| @angular/router | 22.3.0 | MIT | https://github.com/angular/angular |
| @angular/ssr | 22.3.0 | MIT | https://github.com/angular/angular-cli |
| bcryptjs | 2.4.3 | MIT | https://github.com/dcodeIO/bcrypt.js |
| express | 5.3.0 | MIT | https://expressjs.com |
| express-rate-limit | 7.5.1 | MIT | https://github.com/express-rate-limit/express-rate-limit |
| helmet | 8.3.0 | MIT | https://github.com/helmetjs/helmet |
| jsonwebtoken | 9.0.3 | MIT | https://github.com/auth0/node-jsonwebtoken |
| qrcode | 1.5.4 | MIT | https://github.com/soldair/node-qrcode |
| rxjs | 7.8.2 | Apache-2.0 | https://github.com/reactivex/rxjs |
| tslib | 2.9.1 | 0BSD | https://github.com/Microsoft/tslib |

## Dependências de desenvolvimento

| Pacote | Versão instalada | Licença | Projeto oficial |
|---|---|---|---|
| @angular/build | 22.3.0 | MIT | https://github.com/angular/angular-cli |
| @angular/cli | 22.3.0 | MIT | https://github.com/angular/angular-cli |
| @angular/compiler-cli | 22.3.0 | MIT | https://github.com/angular/angular |
| @tailwindcss/postcss | 4.3.5 | MIT | https://github.com/tailwindlabs/tailwindcss |
| tailwindcss | 4.3.5 | MIT | https://github.com/tailwindlabs/tailwindcss |
| postcss | 8.5.34 | MIT | https://postcss.org |
| supertest | 7.3.2 | MIT | https://github.com/ladjs/supertest |
| typescript | 6.0.3 | Apache-2.0 | https://github.com/microsoft/TypeScript |
| vitest | 5.1.2 | MIT | https://github.com/vitest-dev/vitest |
| @types/bcryptjs · @types/express · @types/jsonwebtoken · @types/node · @types/qrcode · @types/supertest | — | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |

Resumo: MIT (maioria), **Apache-2.0** (rxjs, typescript), **0BSD** (tslib).

## Imagens, ícones e vídeos (`public/`)

Os arquivos de mídia do site (fotos/ilustrações do parque, vídeos da home e
ícones de interface) fazem parte do material do projeto acadêmico. Alguns
arquivos de ícone sob `public/img/` e `public/icones/` foram obtidos em sites
de ícones/recursos gratuitos durante o desenvolvimento (nomes de arquivo
herdam a origem, ex.: `user_icon-icons.com_57997.svg`); **a licença individual
de cada asset não foi catalogada** e deve ser verificada antes de qualquer uso
comercial do conteúdo visual. O código-fonte do sistema não depende desses
arquivos para compilar (apenas para a apresentação visual).

## Referências técnicas

Documentação oficial consultada durante o desenvolvimento:

- Angular — https://angular.dev
- Angular SSR — https://angular.dev/guide/ssr
- Express — https://expressjs.com
- Helmet — https://helmetjs.github.io
- express-rate-limit — https://github.com/express-rate-limit/express-rate-limit
- Tailwind CSS — https://tailwindcss.com/docs
- RxJS — https://rxjs.dev
- Vitest — https://vitest.dev
- Supertest — https://github.com/ladjs/supertest
- bcrypt.js — https://github.com/dcodeIO/bcrypt.js
- jsonwebtoken — https://github.com/auth0/node-jsonwebtoken
- node-qrcode — https://github.com/soldair/node-qrcode
- Node.js `crypto` (AES-256-GCM, HMAC, scrypt) — https://nodejs.org/docs/latest/api/crypto.html
- TypeScript — https://www.typescriptlang.org/docs

## Agradecimentos

- **Escola Técnica de Ceilândia** (Brasília/DF) — contexto acadêmico do TCC.
- Comunidades de Angular, Express, Tailwind CSS e Vitest pela documentação e
  ferramentas open source.

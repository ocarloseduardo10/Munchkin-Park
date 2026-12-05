import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express from 'express';
import helmet from 'helmet';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Define __filename and __dirname for any CommonJS modules that expect them.
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
(globalThis as Record<string, unknown>)['__filename'] ??= __filename;
(globalThis as Record<string, unknown>)['__dirname'] ??= __dirname;

const browserDistFolder = join(__dirname, '../browser');

const app = express();
const angularApp = new AngularNodeAppEngine();

/* ============================ Proxy reverso (rate limiting correto) ============================
 * Em produção atrás de nginx/CDN, o IP do cliente chega em X-Forwarded-For.
 * Sem `trust proxy`, o express-rate-limit limita pelo IP do PROXY (todos os
 * usuários compartilham o mesmo limite). MP_TRUST_PROXY=1 ativa o header
 * (confie apenas se o proxy SEMPRE estiver na frente — senão IPs podem ser
 * forjados para burlar o limite).
 */
if (process.env['MP_TRUST_PROXY'] === '1' || process.env['MP_TRUST_PROXY'] === 'true') {
  app.set('trust proxy', 1);
}

/* ============================ Cabeçalhos de segurança (todas as respostas) ============================
 * Helmet no nível do app (não só em /api) para proteger SSR, arquivos estáticos
 * e a API. CSP compatível com Angular SSR/hidratação (estilos inline injetados
 * pelo Angular em SSR; state transfer usa script inline). Para eliminar
 * 'unsafe-inline' de script via nonce, ver SECURITY.md (hardening futuro).
 */
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"], // Angular SSR: state transfer/hidratação inline
        styleSrc: ["'self'", "'unsafe-inline'"],  // Angular injeta estilos inline em SSR
        imgSrc: ["'self'", 'data:'],              // QR codes são data URLs
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: [],
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: {
      maxAge: 31536000,
      includeSubDomains: true,
      preload: true,
    },
    // Frame protection adicional (frame-ancestors none já na CSP).
    xFrameOptions: { action: 'deny' },
  }),
);

/* ============================ API REST (/api/*) ============================ */
let apiLoadPromise: Promise<void> | null = null;
async function ensureApi(): Promise<void> {
  if (!apiLoadPromise) {
    apiLoadPromise = import('./server/api/index')
      .then(({ apiRouter, inicializarBanco }) => {
        // Inicializa JsonStore + seed ANTES de montar as rotas: nenhuma
        // requisição alcança a API com o banco não preparado.
        inicializarBanco();
        app.use('/api', apiRouter);
      })
      .catch((error: unknown) => {
        // Uma falha transitória de import/configuração não pode deixar a API
        // permanentemente marcada como carregada sem que as rotas tenham sido montadas.
        apiLoadPromise = null;
        throw error;
      });
  }
  await apiLoadPromise;
}

app.use(async (req, _res, next) => {
  if (req.path === '/api' || req.path.startsWith('/api/')) {
    await ensureApi();
  }
  next();
});

/* ============================ Arquivos estáticos ============================ */
app.use(
  express.static(browserDistFolder, {
    maxAge: '1y',
    index: false,
    redirect: false,
    setHeaders: (res, path) => {
      const hasHash = /\.[a-f0-9]{16,}\.(js|css)$/i.test(path) || /-[a-z0-9]{8,}\./i.test(path);
      if (!hasHash) {
        res.setHeader('Cache-Control', 'public, max-age=86400');
      }
    },
  }),
);

/* ============================ SSR (todas as outras rotas) ============================ */
app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  angularApp
    .handle(req)
    .then((response) =>
      response ? writeResponseToNodeResponse(response, res) : next(),
    )
    .catch(next);
});

/* ============================ Erro centralizado (sem stack em produção) ============================ */
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (process.env['NODE_ENV'] === 'production') {
    console.error('[server/error]', err.message);
    res.status(500).send('Erro interno do servidor.');
  } else {
    console.error('[server/error]', err);
    res.status(500).json({ erro: 'Erro interno do servidor.', detalhe: err.message });
  }
});

if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = process.env['PORT'] || 4000;
  void ensureApi().then(() => {
    app.listen(port, (error) => {
      if (error) throw error;
      console.log(`Munchkin Park server listening on http://localhost:${port}`);
      console.log(`API: http://localhost:${port}/api/health`);
    });
  });
}

export const reqHandler = createNodeRequestHandler(app);

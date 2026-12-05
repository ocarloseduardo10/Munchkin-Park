/**
 * API index — monta todos os routers em /api/*.
 * Aplica helmet (com CSP compatível com Angular SSR), CORS explícito, rate
 * limit global e JSON parser com limite de tamanho.
 *
 * Melhorias v3.1 (auditoria):
 *  - Helmet com CSP configurada (não desabilitada).
 *  - CORS com lista explícita de origens permitidas (MP_CORS_ORIGINS).
 *  - JSON parser com limite 1MB (proteção contra payloads grandes).
 *  - Em produção, JWT_SECRET e MP_ENCRYPTION_KEY são obrigatórios (falha no boot).
 */
import { Router, Request, Response, NextFunction, json } from 'express';
import rateLimit from 'express-rate-limit';
import { getDb, seedIfEmpty } from './db';
import { authRouter } from './routes/auth';
import { attractionsRouter } from './routes/attractions';
import { productsRouter } from './routes/products';
import { ticketsRouter } from './routes/tickets';
import { ordersRouter } from './routes/orders';
import { contactRouter } from './routes/contact';
import { dashboardRouter } from './routes/dashboard';
import { usersRouter } from './routes/users';
import { maintenanceRouter } from './routes/maintenance';
import { mapRouter } from './routes/map';
import { couponsRouter } from './routes/coupons';
import { webhooksRouter } from './routes/webhooks';

/* ============================ Fail-fast: segredos em produção ============================ */
function assertSecretsInProduction(): void {
  if (process.env['NODE_ENV'] !== 'production') return;
  const missing: string[] = [];
  if (!process.env['JWT_SECRET'] || process.env['JWT_SECRET'].length < 32) {
    missing.push('JWT_SECRET (>=32 chars)');
  }
  if (!process.env['MP_ENCRYPTION_KEY'] || process.env['MP_ENCRYPTION_KEY'].length < 32) {
    missing.push('MP_ENCRYPTION_KEY (>=32 chars)');
  }
  if (!process.env['MP_WEBHOOK_SECRET'] || process.env['MP_WEBHOOK_SECRET'].length < 32) {
    missing.push('MP_WEBHOOK_SECRET (>=32 chars)');
  }
  if (missing.length > 0) {
    throw new Error(
      `[api] FATAL: variaveis obrigatorias ausentes em producao: ${missing.join(', ')}. ` +
      'Defina-as antes de iniciar o servidor.',
    );
  }
}
assertSecretsInProduction();

export const apiRouter = Router();

/* ============================ CORS explícito ============================ */
const allowedOrigins = (process.env['MP_CORS_ORIGINS'] ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

apiRouter.use((req, res, next) => {
  // Se nenhuma origem for configurada, permite mesma origem (SSR).
  if (allowedOrigins.length === 0) {
    next();
    return;
  }
  const origin = req.headers['origin'];
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

/* ============================ Helmet/CSP — aplicado no nível do servidor (server.ts) ============================ */
// Os cabeçalhos de segurança (CSP, HSTS, X-Frame-Options, etc.) são aplicados
// em server.ts via helmet no app Express, cobrindo SSR + estáticos + API. Não
// duplicamos aqui para evitar conflito de cabeçalhos.

// Rate limit global (60 req/min por IP) — desativado em testes.
const isTest = process.env['NODE_ENV'] === 'test';
if (!isTest) {
  apiRouter.use(rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { erro: 'Muitas requisicoes. Tente em 1 minuto.' },
  }));
}

// JSON parser (limite 1MB — proteção contra payloads grandes / DoS).
// `verify` captura o corpo RAW (bytes originais) em req.rawBody para que o
// webhook valide a assinatura HMAC sobre os bytes exatos recebidos (e não sobre
// JSON.stringify(req.body), que poderia diferir do payload assinado pelo provedor).
apiRouter.use(json({
  limit: '1mb',
  verify: (req: Request, _res, buf: Buffer) => {
    (req as Request & { rawBody?: Buffer }).rawBody = buf;
  },
}));

/* ============================ Inicialização do banco ============================ */
/**
 * Inicializa o JsonStore e executa o seed (idempotente). Chamada pelo
 * servidor (server.ts) no carregamento da API, ANTES de montar as rotas.
 *
 * NÃO é executada em escopo de módulo: importar este arquivo deve ser livre
 * de efeitos colaterais — os testes importam os routers aqui exportados e
 * criam o próprio banco em diretório temporário (tests/setup.ts). A chamada
 * eager anterior fazia qualquer import tocar `<repo>/data`, disputando o
 * lock do JsonStore com outros workers do Vitest e com o servidor em dev.
 */
export function inicializarBanco(): void {
  getDb();
  seedIfEmpty();
}

/* ============================ Rotas ============================ */
apiRouter.use('/auth', authRouter);
apiRouter.use('/brinquedos', attractionsRouter);
apiRouter.use('/camisetas', productsRouter);
apiRouter.use('/ingressos', ticketsRouter);
apiRouter.use('/pedidos', ordersRouter);
apiRouter.use('/contato', contactRouter);
apiRouter.use('/dashboard', dashboardRouter);
apiRouter.use('/usuarios', usersRouter);
apiRouter.use('/manutencoes', maintenanceRouter);
apiRouter.use('/mapa', mapRouter);
apiRouter.use('/cupons', couponsRouter);
apiRouter.use('/webhooks', webhooksRouter);

/* ============================ Health check ============================ */
apiRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

/* ============================ Tratamento de erros ============================ */
apiRouter.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  // Log sem expor dados pessoais (apenas a mensagem, não o stack em produção).
  if (process.env['NODE_ENV'] === 'production') {
    console.error('[api/error]', err.message);
  } else {
    console.error('[api/error]', err);
  }
  res.status(500).json({ erro: 'Erro interno do servidor.' });
});

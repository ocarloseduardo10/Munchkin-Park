#!/usr/bin/env node
/**
 * dev.mjs — roda o backend (API) e o frontend (ng serve) em paralelo,
 * sem dependências extras (sem `concurrently`).
 *
 * - API:    node dist/munchkin-park/server/server.mjs  (porta 4000)
 * - UI:     ng serve (porta 4200) com proxy /api → :4000 (angular.json)
 *
 * Se dist/ ainda não existir, roda `ng build` uma vez antes.
 * Ctrl+C encerra ambos os processos filhos.
 *
 * v3.3.2: todos os filhos são spawnados SEM shell (node + args em array).
 * Antes, no Windows, usava `shell: true` com caminhos SEM aspas — em pastas
 * com espaço no nome (ex.: "munchkin-park-corrigido (1)") o cmd quebrava o
 * caminho no primeiro espaço e a API morria com MODULE_NOT_FOUND (além do
 * aviso DEP0190). Com spawn direto de argv, espaços/parênteses/acentos no
 * caminho do projeto são seguros em qualquer sistema.
 *
 * Uso: npm run dev
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const serverFile = join(root, 'dist', 'munchkin-park', 'server', 'server.mjs');
const ngCli = join(root, 'node_modules', '@angular', 'cli', 'bin', 'ng.js');
const nodeBin = process.execPath; // binário do próprio node — caminho com espaços é seguro (argv, sem shell)

/** Roda `node <args...>` sem shell, com saída prefixada pela tag. */
function run(args, { tag = 'node', env } = {}) {
  const p = spawn(nodeBin, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    cwd: root,
    ...(env ? { env } : {}),
  });
  p.stdout?.on('data', (d) => process.stdout.write(`[${tag}] ${d}`));
  p.stderr?.on('data', (d) => process.stderr.write(`[${tag}] ${d}`));
  p.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      console.error(`[${tag}] saiu com código ${code}`);
    }
  });
  return p;
}

function ensureBuild(cb) {
  if (existsSync(serverFile)) return cb();
  if (!existsSync(ngCli)) {
    console.error('[dev] node_modules ausente — rode `npm ci` antes de `npm run dev`.');
    process.exit(1);
  }
  console.log('[dev] dist/ ausente — executando build inicial...');
  const b = run([ngCli, 'build'], { tag: 'build' });
  b.on('exit', (code) => {
    if (code !== 0) {
      console.error('[dev] build falhou — abortando.');
      process.exit(code ?? 1);
    }
    cb();
  });
}

ensureBuild(() => {
  const env = {
    ...process.env,
    PORT: '4000',
    NODE_ENV: process.env['NODE_ENV'] ?? 'development',
  };
  const api = run([serverFile], { tag: 'api', env });
  const ui = run([ngCli, 'serve', '--port', '4200'], { tag: 'ui' });

  const cleanup = () => {
    try { api.kill('SIGTERM'); } catch {}
    try { ui.kill('SIGTERM'); } catch {}
    process.exit(0);
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
  api.on('exit', cleanup);
  ui.on('exit', cleanup);
});

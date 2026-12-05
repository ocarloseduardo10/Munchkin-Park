import { ApplicationConfig, mergeApplicationConfig } from '@angular/core';
import { provideServerRendering, withRoutes } from '@angular/ssr';

import { appConfig } from './app.config';
import { serverRoutes } from './app.routes.server';

/**
 * Configuração de servidor — estende a config do navegador com
 * `provideServerRendering` + as rotas de servidor (prerender/CSR).
 * Usada por `main.server.ts` (engine de prerender/SSR em build-time).
 */
const serverConfig: ApplicationConfig = {
  providers: [provideServerRendering(withRoutes(serverRoutes))],
};

export const config = mergeApplicationConfig(appConfig, serverConfig);

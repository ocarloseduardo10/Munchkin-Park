import { BootstrapContext, bootstrapApplication } from '@angular/platform-browser';

import { AppComponent } from './app/app.component';
import { config } from './app/app.config.server';

/**
 * Entry point do servidor — bootstrap da aplicação para renderização
 * server-side (prerender/SSR). Exporta uma função de bootstrap padrão que
 * recebe o `BootstrapContext` e é consumida pelo builder (@angular/build)
 * durante o build e pela engine Node em runtime (src/server.ts).
 */
const bootstrap = (context: BootstrapContext): Promise<unknown> =>
  bootstrapApplication(AppComponent, config, context);

export default bootstrap;

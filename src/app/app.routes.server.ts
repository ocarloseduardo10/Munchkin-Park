import { RenderMode, type ServerRoute } from '@angular/ssr';

/**
 * Rotas do servidor — define o modo de renderização de cada rota.
 *
 * - Páginas públicas (home, brinquedos, info, etc.): **Prerender** (SSG).
 *   Geradas em build-time → HTML estático, SEO completo e carregamento
 *   instantâneo no primeiro paint.
 *
 * - Loja, área do cliente e admin: **Client** (CSR). São protegidas por
 *   guards e dependem de estado em localStorage (carrinho/sessão), portanto
 *   renderizam apenas no navegador após a hidratação.
 */
export const serverRoutes: ServerRoute[] = [
  { path: '', renderMode: RenderMode.Prerender },
  { path: 'home', renderMode: RenderMode.Prerender },
  { path: 'sobre', renderMode: RenderMode.Prerender },
  { path: 'contatos', renderMode: RenderMode.Prerender },
  { path: 'info', renderMode: RenderMode.Prerender },
  { path: 'brinquedos', renderMode: RenderMode.Prerender },
  { path: 'login', renderMode: RenderMode.Prerender },
  { path: 'cadastro', renderMode: RenderMode.Prerender },
  // Tudo o mais (loja, cliente, admin, 404): CSR no cliente.
  { path: '**', renderMode: RenderMode.Client },
];

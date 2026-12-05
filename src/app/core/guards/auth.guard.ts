import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

/**
 * Guard de autenticação — verifica sessão local e, se houver token,
 * revalida com o servidor (autoridade final). Redireciona para /login
 * com returnUrl em caso de falha.
 */
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  // Aguarda a restauração pós-hidratação (microtask) antes de decidir —
  // o token do sessionStorage só está disponível depois dela.
  await auth.waitForRestore();
  if (!auth.accessToken()) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }

  // Revalida a sessão com o servidor (async, com dedup/TTL) — servidor é autoridade final.
  const valid = await auth.ensureSessionValid();
  if (valid) return true;

  return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

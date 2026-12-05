import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

/**
 * Guard de administração — apenas Administrador (perfil_id=1).
 * Revalida no servidor — não confia apenas no cache do navegador.
 */
export const adminGuard: CanActivateFn = async (_route, _state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  // Aguarda a restauração pós-hidratação antes de decidir.
  await auth.waitForRestore();
  if (!auth.accessToken()) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: '/admin' } });
  }

  // Revalida a sessão (async, dedup/TTL) — o servidor é a autoridade final:
  // um usuário rebaixado/inativado no banco é barrado AQUI, no cliente.
  const valid = await auth.ensureSessionValid();
  if (!valid) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: '/admin' } });
  }

  if (auth.isAdmin()) return true;

  // Cliente logado tenta acessar admin -> manda para a área do cliente.
  if (auth.isCliente()) return router.createUrlTree(['/cliente']);

  return router.createUrlTree(['/login'], { queryParams: { returnUrl: '/admin' } });
};

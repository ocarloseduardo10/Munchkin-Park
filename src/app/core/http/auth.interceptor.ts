import { inject } from '@angular/core';
import { HttpInterceptorFn, HttpRequest, HttpHandlerFn, HttpErrorResponse } from '@angular/common/http';
import { catchError, switchMap, throwError, from } from 'rxjs';
import { AuthService } from '../services/auth.service';

/**
 * authInterceptor — anexa o access token JWT (Bearer) em todas as
 * requisições /api/* e renova automaticamente quando o access expira (401).
 *
 * Fluxo de renovação:
 *  1. Requisição retorna 401.
 *  2. Se a requisição já era /auth/refresh ou /auth/logout, NÃO tenta renovar
 *     (evita loop infinito).
 *  3. Caso contrário, chama AuthService.tryRefresh() (com mutex — uma única
 *     renovação simultânea). Se sucesso, refaz a requisição original com o
 *     novo token. Se falha, propaga o erro 401.
 *
 * Não interfere em requisições que não sejam da API.
 */
export const authInterceptor: HttpInterceptorFn = (req: HttpRequest<unknown>, next: HttpHandlerFn) => {
  // Apenas para chamadas à API
  if (!req.url.includes('/api/') && !req.url.startsWith('/api/')) {
    return next(req);
  }

  const auth = inject(AuthService);
  const token = auth.accessToken();

  const authReq = token
    ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
    : req;

  return next(authReq).pipe(
    catchError((error: HttpErrorResponse) => {
      // Renovação apenas em 401 e em rotas que NÃO sejam de auth (evita loop).
      const isAuthRoute = req.url.includes('/auth/refresh') || req.url.includes('/auth/logout') || req.url.includes('/auth/login');
      if (error.status === 401 && !isAuthRoute) {
        // Tenta renovar uma vez; se sucesso, refaz a requisição original.
        return auth.tryRefresh().pipe(
          switchMap((ok) => {
            if (!ok) {
              return throwError(() => error);
            }
            const newToken = auth.accessToken();
            const cloned = newToken
              ? req.clone({ setHeaders: { Authorization: `Bearer ${newToken}` } })
              : req;
            return next(cloned);
          }),
        );
      }
      return throwError(() => error);
    }),
  );
};

// Import necessário para o `from` em alguns fluxos (mantido para futuras extensões).
void from;

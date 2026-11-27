import { HttpErrorResponse, type HttpInterceptorFn, type HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { catchError, from, switchMap, throwError } from 'rxjs';
import type { Perfil } from './modelos';
import { SesionService } from './sesion.service';

const SIN_TOKEN = ['/api/auth/ingresar', '/api/auth/renovar'];

function conToken(req: HttpRequest<unknown>, token: string | null) {
  return token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;
}

/** Agrega el token, lo renueva si venció (una sola vez) y lleva al cambio de clave cuando el servidor lo exige. */
export const autenticacionInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/') || SIN_TOKEN.some((u) => req.url.startsWith(u))) return next(req);
  const sesion = inject(SesionService);
  const router = inject(Router);

  return from(sesion.tokenValido()).pipe(
    switchMap((token) =>
      next(conToken(req, token)).pipe(
        catchError((err: unknown) => {
          if (err instanceof HttpErrorResponse && err.status === 401 && token) {
            return from(sesion.renovar()).pipe(switchMap((nuevo) => (nuevo ? next(conToken(req, nuevo)) : throwError(() => err))));
          }
          if (err instanceof HttpErrorResponse && err.status === 403 && (err.error as { codigo?: string })?.codigo === 'cambio_clave_requerido') {
            void router.navigate(['/cambiar-clave']);
          }
          return throwError(() => err);
        }),
      ),
    ),
  );
};

export const autenticadoGuard: CanActivateFn = () => {
  const sesion = inject(SesionService);
  return sesion.autenticado() ? true : inject(Router).createUrlTree(['/ingresar']);
};

export const invitadoGuard: CanActivateFn = () => {
  const sesion = inject(SesionService);
  return sesion.autenticado() ? inject(Router).createUrlTree(['/']) : true;
};

/** Mientras el usuario deba cambiar su clave, solo puede estar en la pantalla de cambio. */
export const claveAlDiaGuard: CanActivateFn = () => {
  const sesion = inject(SesionService);
  return sesion.usuario()?.debeCambiarPassword ? inject(Router).createUrlTree(['/cambiar-clave']) : true;
};

/** Oculta rutas por perfil en Angular. La seguridad real la aplica el servidor (403). */
export const perfilGuard: CanActivateFn = (ruta) => {
  const perfiles = (ruta.data['perfiles'] as Perfil[] | undefined) ?? [];
  const sesion = inject(SesionService);
  return !perfiles.length || sesion.tienePerfil(...perfiles) ? true : inject(Router).createUrlTree(['/inicio']);
};

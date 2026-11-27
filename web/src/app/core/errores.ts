import { HttpErrorResponse } from '@angular/common/http';

/** Mensaje amable a partir de un error de la API. */
export function mensajeDeError(error: unknown, porDefecto = 'Ocurrió un error inesperado. Intente de nuevo.'): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) return 'No hay conexión con el servidor. Revise la red e intente de nuevo.';
    if (error.status === 413) return 'El archivo es demasiado grande.';
    const cuerpo = error.error as { message?: string | string[] } | null;
    const msg = Array.isArray(cuerpo?.message) ? cuerpo.message[0] : cuerpo?.message;
    if (msg && !/^(Internal server error|Bad Request|Forbidden|Unauthorized)$/i.test(msg)) return msg;
    if (error.status === 403) return 'Su perfil no tiene acceso a esta función.';
    if (error.status >= 500) return 'El servidor tuvo un problema. Intente de nuevo en un momento.';
  }
  return porDefecto;
}

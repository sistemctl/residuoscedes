import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { Perfil } from './perfil.js';
import type { UsuarioSesion } from './tipos.js';

export const CLAVE_PUBLICA = 'ruta-publica';
export const CLAVE_PERFILES = 'perfiles-permitidos';
export const CLAVE_SIN_CAMBIO_CLAVE = 'permitir-sin-cambio-clave';

/** Ruta accesible sin iniciar sesión. */
export const Publica = () => SetMetadata(CLAVE_PUBLICA, true);

/** Perfiles que pueden usar la ruta. Sin este decorador, cualquier usuario autenticado. */
export const Perfiles = (...perfiles: Perfil[]) => SetMetadata(CLAVE_PERFILES, perfiles);

/** Ruta usable aunque el usuario deba cambiar su contraseña (ver perfil, cambiar clave, salir). */
export const PermitirSinCambioClave = () => SetMetadata(CLAVE_SIN_CAMBIO_CLAVE, true);

/** Usuario autenticado, cargado desde la BD en cada solicitud (nunca desde el formulario). */
export const UsuarioActual = createParamDecorator((_: unknown, ctx: ExecutionContext): UsuarioSesion => {
  return ctx.switchToHttp().getRequest<Request & { usuario: UsuarioSesion }>().usuario;
});

export interface InfoCliente {
  ip: string;
  dispositivo: string | null;
}

export function infoCliente(req: Request): InfoCliente {
  const ua = req.headers['user-agent'];
  return {
    ip: (req.ip ?? req.socket.remoteAddress ?? 'desconocida').replace(/^::ffff:/, '').slice(0, 45),
    dispositivo: ua ? ua.slice(0, 255) : null,
  };
}

/** IP y navegador/dispositivo de quien hace la solicitud (para auditoría). */
export const Cliente = createParamDecorator((_: unknown, ctx: ExecutionContext): InfoCliente => {
  return infoCliente(ctx.switchToHttp().getRequest<Request>());
});

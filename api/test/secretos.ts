import { randomBytes } from 'node:crypto';

function secretoDePrueba(): string {
  return `Prueba-${randomBytes(32).toString('base64url')}`;
}

export const CLAVE_ADMIN_INICIAL = secretoDePrueba();
export const CLAVE_ADMIN = secretoDePrueba();
export const CLAVE_USUARIO_INICIAL = secretoDePrueba();
export const CLAVE_USUARIO_DEFINITIVA = secretoDePrueba();
export const CLAVE_INCORRECTA = secretoDePrueba();

process.env.ADMIN_CLAVE_INICIAL ??= CLAVE_ADMIN_INICIAL;

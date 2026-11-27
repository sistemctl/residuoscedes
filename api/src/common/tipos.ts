import type { Perfil } from './perfil.js';

/** Usuario autenticado tal como lo ve el resto de la API. */
export interface UsuarioSesion {
  id: number;
  usuario: string;
  nombre: string;
  perfil: Perfil;
  cargo: string | null;
  debeCambiarPassword: boolean;
  /** Sesión (token de renovación) a la que pertenece el token de acceso. */
  sesionId: string;
}

/** Datos del usuario que se devuelven al cliente. */
export interface UsuarioPublico {
  id: number;
  usuario: string;
  nombre: string;
  documento: string | null;
  correo: string | null;
  perfil: Perfil;
  cargo: { id: number; nombre: string } | null;
  tieneFirma: boolean;
  debeCambiarPassword: boolean;
  activo: boolean;
  ultimoIngreso: Date | null;
}

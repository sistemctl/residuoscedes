import type { UsuarioPublico } from '../../common/tipos.js';
import type { Usuario } from '../../entities/index.js';

/** Lo único que sale de la API sobre un usuario (nunca el hash de la contraseña). */
export function aUsuarioPublico(u: Usuario): UsuarioPublico {
  return {
    id: u.id,
    usuario: u.usuario,
    nombre: u.nombre,
    documento: u.documento,
    correo: u.correo,
    perfil: u.perfil,
    cargo: u.cargo ? { id: u.cargo.id, nombre: u.cargo.nombre } : null,
    tieneFirma: !!u.firmaRuta,
    debeCambiarPassword: u.debeCambiarPassword,
    activo: u.activo,
    ultimoIngreso: u.ultimoIngreso,
  };
}

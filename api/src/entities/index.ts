import { Cargo, Clasificacion, Recipiente, Sede } from './catalogos.entity.js';
import { Registro, RegistroDetalle, RegistroFoto } from './registro.entity.js';
import { Auditoria, Consecutivo, IntentoIngreso, Parametro, Respaldo, RespaldoParte, Sesion, Usuario } from './seguridad.entity.js';

export * from './catalogos.entity.js';
export * from './registro.entity.js';
export * from './seguridad.entity.js';

export const ENTIDADES = [
  Auditoria,
  Cargo,
  Clasificacion,
  Consecutivo,
  IntentoIngreso,
  Parametro,
  Recipiente,
  Registro,
  RegistroDetalle,
  RegistroFoto,
  Respaldo,
  RespaldoParte,
  Sede,
  Sesion,
  Usuario,
];

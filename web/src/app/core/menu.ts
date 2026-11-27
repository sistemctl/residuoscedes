import type { NombreIcono } from '../shared/icono';
import type { Perfil } from './modelos';

export interface OpcionMenu {
  ruta: string;
  etiqueta: string;
  icono: NombreIcono;
  perfiles: Perfil[];
  grupo: 'Registro' | 'Información' | 'Administración' | 'Cuenta';
  /** Aparece en la barra inferior del celular. */
  principal?: boolean;
  /** Fase del proyecto en que se construye (mientras tanto muestra "Próximamente"). */
  fase?: number;
}

const TODOS: Perfil[] = ['administrador', 'responsable', 'consulta'];

/** Menú agrupado como en Cuidando La Guajira: Registro, Información y Administración. */
export const MENU: OpcionMenu[] = [
  { ruta: '/inicio', etiqueta: 'Inicio', icono: 'inicio', perfiles: TODOS, grupo: 'Registro', principal: true },
  { ruta: '/nueva-recoleccion', etiqueta: 'Nueva recolección', icono: 'nueva', perfiles: ['administrador', 'responsable'], grupo: 'Registro', principal: true },
  { ruta: '/registros', etiqueta: 'Registros', icono: 'registros', perfiles: ['administrador', 'responsable'], grupo: 'Registro', principal: true },
  { ruta: '/pendientes', etiqueta: 'Pendientes de envío', icono: 'pendientes', perfiles: ['administrador', 'responsable'], grupo: 'Registro' },
  { ruta: '/analitica', etiqueta: 'Analítica', icono: 'analitica', perfiles: ['administrador', 'consulta'], grupo: 'Información', principal: true },
  { ruta: '/reportes', etiqueta: 'Reportes', icono: 'reportes', perfiles: ['administrador', 'consulta'], grupo: 'Información', principal: true },
  { ruta: '/usuarios', etiqueta: 'Usuarios', icono: 'usuarios', perfiles: ['administrador'], grupo: 'Administración' },
  { ruta: '/identidad', etiqueta: 'Identidad institucional', icono: 'identidad', perfiles: ['administrador'], grupo: 'Administración' },
  { ruta: '/configuracion', etiqueta: 'Configuración', icono: 'ajustes', perfiles: ['administrador'], grupo: 'Administración' },
  { ruta: '/auditoria', etiqueta: 'Auditoría y respaldos', icono: 'escudo', perfiles: ['administrador'], grupo: 'Administración' },
  { ruta: '/mi-cuenta', etiqueta: 'Mi cuenta', icono: 'cuenta', perfiles: TODOS, grupo: 'Cuenta' },
];

export function menuPara(perfil: Perfil | null): OpcionMenu[] {
  return perfil ? MENU.filter((o) => o.perfiles.includes(perfil)) : [];
}

export function perfilesDe(ruta: string): Perfil[] {
  return MENU.find((o) => o.ruta === `/${ruta}`)?.perfiles ?? TODOS;
}

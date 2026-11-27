export type Perfil = 'administrador' | 'responsable' | 'consulta';

export const NOMBRE_PERFIL: Record<Perfil, string> = {
  administrador: 'Administrador',
  responsable: 'Responsable',
  consulta: 'Consulta',
};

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
  ultimoIngreso: string | null;
}

export interface RespuestaSesion {
  sesionId: string;
  tokenAcceso: string;
  tokenRenovacion: string;
  accesoExpiraEn: string;
  sesionExpiraEn: string;
  inactividadMin: number;
  usuario: UsuarioPublico;
}

export const TIPOS_LOGO = ['principal', 'secundario', 'icono', 'marcaAgua'] as const;
export type TipoLogo = (typeof TIPOS_LOGO)[number];

export interface Identidad {
  nombreEntidad: string;
  subtitulo: string;
  tituloFormato: string;
  codigoFormato: string;
  versionFormato: string;
  piePagina: string;
  colorPrincipal: string;
  colorAcento: string;
  version: number;
  logos: Record<TipoLogo, string | null>;
  logosPersonalizados: Record<TipoLogo, boolean>;
}

export type TipoResiduo = 'aprovechable' | 'no_aprovechable' | 'peligroso';

export interface Catalogos {
  cargos: { id: number; nombre: string; activo: boolean }[];
  sedes: { id: number; nombre: string; descripcion: string | null; activo: boolean }[];
  recipientes: { id: number; nombre: string; colorFondo: string; colorBorde: string; orden: number; activo: boolean }[];
  clasificaciones: { id: number; nombre: string; tipo: TipoResiduo; descripcion: string | null; recipienteDefectoId: number | null; orden: number; activo: boolean }[];
}

export interface ParametrosRegistro {
  maxFotos: number;
  minutosEdicion: number;
  lineasPorDefecto: { clasificacionId: number; recipienteId: number }[];
}

export interface CatalogosCompletos extends Catalogos {
  parametrosRegistro: ParametrosRegistro;
}

export type Recipiente = Catalogos['recipientes'][number];

export interface RegistroResumen {
  id: number;
  uuid: string;
  consecutivo: number;
  numero: string;
  fechaRegistro: string;
  responsableId: number;
  responsableNombre: string;
  responsableCargo: string | null;
  estado: 'activo' | 'anulado';
  esPrueba: boolean;
  creadoSinConexion: boolean;
  sede: { id: number; nombre: string } | null;
  totalKg: number;
  kgAprovechable: number;
  lineas: number;
  fotos: number;
}

export interface Pagina<T> {
  items: T[];
  total: number;
  pagina: number;
  tamano: number;
}

export interface RegistroDetalle {
  id: number;
  uuid: string;
  consecutivo: number;
  numero: string;
  fechaRegistro: string;
  creadoEn: string;
  actualizadoEn: string;
  estado: 'activo' | 'anulado';
  sede: { id: number; nombre: string } | null;
  responsable: { id: number; nombre: string; cargo: string | null };
  observaciones: string | null;
  ubicacion: { latitud: number; longitud: number; precisionM: number | null } | null;
  detalles: {
    id: number;
    clasificacion: { id: number; nombre: string; tipo: TipoResiduo };
    recipiente: { id: number; nombre: string; colorFondo: string; colorBorde: string };
    fechaPesada: string;
    pesoKg: number;
  }[];
  totales: { totalKg: number; aprovechable: number; noAprovechable: number; peligroso: number };
  fotos: { id: number; ancho: number; alto: number; tamanoBytes: number }[];
  firma: { tiene: boolean; fecha: string | null; hash: string | null; integridadOk: boolean };
  receptor: { nombre: string; documento: string | null; entidad: string | null; tieneFirma: boolean } | null;
  anulacion: { motivo: string | null; fecha: string | null; porId: number | null } | null;
  esPrueba: boolean;
  creadoSinConexion: boolean;
  permisos: { editar: boolean; anular: boolean; editableHasta: string | null };
}

/** Línea del talonario en el formulario. */
export interface LineaForm {
  clave: number;
  clasificacionId: number | null;
  recipienteId: number | null;
  fechaPesada: string;
  peso: string;
}

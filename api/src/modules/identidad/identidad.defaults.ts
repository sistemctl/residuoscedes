export const TIPOS_LOGO = ['principal', 'secundario', 'icono', 'marcaAgua'] as const;
export type TipoLogo = (typeof TIPOS_LOGO)[number];

/** Valor de un logo: nombre de archivo en uploads/identidad, 'defecto' (logo de fábrica) o null (sin logo). */
export type ValorLogo = string | 'defecto' | null;

export interface Identidad {
  nombreEntidad: string;
  subtitulo: string;
  tituloFormato: string;
  codigoFormato: string;
  versionFormato: string;
  piePagina: string;
  /** Verde del talonario: encabezados de tabla en PDF y acento del tema. */
  colorPrincipal: string;
  /** Rojo del talonario: Registro N° y línea bajo el encabezado. */
  colorAcento: string;
  logos: Record<TipoLogo, ValorLogo>;
  /** Aumenta con cada cambio: sirve para invalidar cachés (URL de logos, copia sin conexión). */
  version: number;
}

/** Datos de Clínica CEDES tomados del talonario (TALONARIO_OPCION 2.pdf). */
export const IDENTIDAD_POR_DEFECTO: Identidad = {
  nombreEntidad: 'CLÍNICA CEDES',
  subtitulo: 'CENTRO DIAGNÓSTICO DE ESPECIALISTAS',
  tituloFormato: 'CUADRO DE REGISTRO DE PESO DE RESIDUOS',
  codigoFormato: '',
  versionFormato: '',
  piePagina: 'Clínica CEDES - Talonario Institucional de Registro de Peso de Residuos',
  colorPrincipal: '#007933',
  colorAcento: '#D81D18',
  logos: { principal: 'defecto', secundario: null, icono: 'defecto', marcaAgua: null },
  version: 1,
};

/** Logos que tienen versión de fábrica (los demás se restauran a "sin logo"). */
export const LOGOS_CON_DEFECTO: TipoLogo[] = ['principal', 'icono'];

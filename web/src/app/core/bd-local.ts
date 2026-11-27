import Dexie, { type Table } from 'dexie';

export type EstadoPendiente = 'pendiente' | 'enviando' | 'error' | 'rechazado';

/** Registro guardado en el dispositivo mientras no hay conexión (con sus fotos y firmas). */
export interface Pendiente {
  /** UUID del registro, generado en el dispositivo: el servidor no lo duplica si llega dos veces. */
  uuid: string;
  /** Dueño: solo se envía con la sesión de este usuario (el servidor toma al responsable del token). */
  usuarioId: number;
  /** Número provisional mientras el servidor asigna el oficial (P-001, P-002…). */
  numeroProvisional: string;
  creadoEn: number;
  estado: EstadoPendiente;
  intentos: number;
  ultimoError: string | null;
  /** No reintentar antes de esta hora (espera creciente tras cada fallo). */
  proximoIntento: number;
  datos: Record<string, unknown> & { uuid: string; fechaRegistro: string };
  fotos: Blob[];
  firmaResponsable: Blob | null;
  firmaReceptor: Blob | null;
  resumen: { totalKg: number; lineas: number; fotos: number; sede: string | null };
}

/** Archivos pequeños guardados para usarlos sin conexión (p. ej. la firma registrada). */
export interface Recurso {
  clave: string;
  blob: Blob;
  actualizado: number;
}

class BdLocal extends Dexie {
  pendientes!: Table<Pendiente, string>;
  recursos!: Table<Recurso, string>;

  constructor() {
    super('control-materiales');
    this.version(1).stores({
      pendientes: 'uuid, usuarioId, estado, creadoEn',
      recursos: 'clave',
    });
  }
}

export const bdLocal = new BdLocal();

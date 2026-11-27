/**
 * Acceso seguro a localStorage: en modo privado, con datos del sitio bloqueados o en vistas previas
 * puede no existir o lanzar errores. Nunca debe romper la aplicación.
 */
export const almacen = {
  leer<T>(clave: string): T | null {
    try {
      const v = localStorage.getItem(clave);
      return v ? (JSON.parse(v) as T) : null;
    } catch {
      return null;
    }
  },
  guardar(clave: string, valor: unknown): void {
    try {
      localStorage.setItem(clave, JSON.stringify(valor));
    } catch {
      /* sin almacenamiento: la app sigue funcionando en memoria */
    }
  },
  borrar(clave: string): void {
    try {
      localStorage.removeItem(clave);
    } catch {
      /* nada que hacer */
    }
  },
};

export const CLAVES = {
  sesion: 'cm.sesion',
  actividad: 'cm.actividad',
  identidad: 'cm.identidad',
  tema: 'cm.tema',
  vidrio: 'cm.vidrio',
} as const;

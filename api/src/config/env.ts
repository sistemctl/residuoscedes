import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';

/** Carpeta de la API (la que tiene nest-cli.json), funcione desde src/ o desde dist/. */
function buscarCarpetaApi(desde: string): string {
  let dir = desde;
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, 'nest-cli.json')) || existsSync(join(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  return process.cwd();
}

export const API_DIR = buscarCarpetaApi(import.meta.dirname);
/** Raíz del proyecto (carpeta que contiene api/ y web/). */
export const ROOT_DIR = resolve(API_DIR, '..');

// Carga .env de la raíz del proyecto (o de api/ si se despliega solo la API). Las variables
// ya definidas en el entorno (cPanel, servicio de Windows) tienen prioridad.
for (const archivo of [join(ROOT_DIR, '.env'), join(API_DIR, '.env')]) {
  if (existsSync(archivo)) {
    try {
      process.loadEnvFile(archivo);
    } catch {
      /* archivo ilegible: se usan las variables del entorno */
    }
    break;
  }
}

function requerida(nombre: string): string {
  const valor = process.env[nombre];
  if (!valor) throw new Error(`Falta la variable de entorno ${nombre} (vea .env.example)`);
  return valor;
}

function ruta(valor: string | undefined, porDefecto: string): string {
  if (!valor) return porDefecto;
  return isAbsolute(valor) ? valor : resolve(ROOT_DIR, valor);
}

const esPrueba = process.env.NODE_ENV === 'test';

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  esProduccion: process.env.NODE_ENV === 'production',
  esPrueba,
  puerto: Number(process.env.PORT ?? 3101),
  db: {
    host: process.env.DB_HOST ?? '127.0.0.1',
    puerto: Number(process.env.DB_PORT ?? 3306),
    nombre: esPrueba ? (process.env.DB_NAME_TEST ?? 'control_materiales_test') : (process.env.DB_NAME ?? 'control_materiales'),
    usuario: requerida('DB_USER'),
    clave: requerida('DB_PASSWORD'),
  },
  jwt: {
    accessSecret: requerida('JWT_ACCESS_SECRET'),
    refreshSecret: requerida('JWT_REFRESH_SECRET'),
    /** Vida del token de acceso. */
    accessTtl: process.env.JWT_ACCESS_TTL ?? '15m',
    /** Minutos sin actividad tras los cuales la sesión se cierra (informe: 30 min). */
    inactividadMin: Number(process.env.SESION_INACTIVIDAD_MIN ?? 30),
    /** Duración máxima de una sesión aunque haya actividad. */
    sesionMaxHoras: Number(process.env.SESION_MAX_HORAS ?? 12),
  },
  ingreso: {
    /** Informe: diez intentos fallidos en quince minutos bloquean el ingreso. */
    maxIntentos: Number(process.env.LOGIN_MAX_INTENTOS ?? 10),
    ventanaMin: Number(process.env.LOGIN_VENTANA_MIN ?? 15),
  },
  uploadsDir: ruta(process.env.UPLOADS_DIR, esPrueba ? join(ROOT_DIR, 'uploads-test') : join(ROOT_DIR, 'uploads')),
  webDistDir: ruta(process.env.WEB_DIST_DIR, join(ROOT_DIR, 'web', 'dist', 'web', 'browser')),
  assetsDir: join(API_DIR, 'assets'),
  /** Copias de seguridad en disco (además de las guardadas en la base de datos). */
  backupsDir: ruta(process.env.BACKUPS_DIR, esPrueba ? join(ROOT_DIR, 'backups-test') : join(ROOT_DIR, 'backups')),
  respaldos: {
    /** Hora (Colombia) del respaldo automático diario; vacío o -1 lo desactiva. */
    hora: Number(process.env.RESPALDO_HORA ?? (esPrueba ? -1 : 2)),
    diasRetencion: Number(process.env.RESPALDO_DIAS ?? 30),
  },
  /** HTTPS local opcional (certificado propio): ver scripts/certificado-local.ps1. */
  httpsLocal: {
    cert: process.env.HTTPS_CERT ? ruta(process.env.HTTPS_CERT, '') : null,
    key: process.env.HTTPS_KEY ? ruta(process.env.HTTPS_KEY, '') : null,
    ca: process.env.HTTPS_CA ? ruta(process.env.HTTPS_CA, '') : null,
    puerto: Number(process.env.HTTPS_PORT ?? 3443),
  },
  corsOrigins: (process.env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  /** Activar solo cuando la app se sirve por HTTPS (envía Strict-Transport-Security). */
  https: process.env.HTTPS === 'true',
  trustProxy: process.env.TRUST_PROXY ?? 'loopback',
};

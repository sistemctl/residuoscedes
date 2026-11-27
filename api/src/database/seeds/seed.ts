// Datos iniciales: usuario administrador, identidad de Clínica CEDES y catálogos del talonario.
// Uso: npm run seed   (se puede ejecutar varias veces: no duplica ni sobrescribe lo que ya exista).
import { DataSource, type EntityManager } from 'typeorm';
import { cifrarClave } from '../../common/claves.js';
import { Perfil } from '../../common/perfil.js';
import { Cargo, Clasificacion, Consecutivo, Parametro, Recipiente, Sede, TipoResiduo, Usuario } from '../../entities/index.js';
import { IDENTIDAD_POR_DEFECTO } from '../../modules/identidad/identidad.defaults.js';
import { typeormOptions } from '../typeorm.options.js';

export function obtenerClaveAdminInicial(): string {
  const clave = process.env.ADMIN_CLAVE_INICIAL?.trim();
  if (!clave) throw new Error('Falta ADMIN_CLAVE_INICIAL en el entorno');
  return clave;
}

export const PARAMETROS_REGISTRO_POR_DEFECTO = {
  maxFotos: 10,
  /** Minutos durante los cuales el creador puede editar su registro (el administrador siempre puede). */
  minutosEdicion: 24 * 60,
  /** Líneas precargadas en un registro nuevo (por nombre, se resuelven a id al leerlas). */
  lineasPorDefecto: [
    { clasificacion: 'No Aprovechables (Ordinarios)', recipiente: 'Bolsa negra' },
    { clasificacion: 'Aprovechables / Reciclables', recipiente: 'Cartón' },
  ],
};

async function siNoExiste<T extends object>(m: EntityManager, entidad: new () => T, donde: Partial<T>, datos: Partial<T>): Promise<T> {
  const repo = m.getRepository(entidad);
  const existente = await repo.findOneBy(donde as never);
  if (existente) return existente;
  return repo.save(repo.create({ ...donde, ...datos } as never) as T);
}

export async function sembrar(ds: DataSource, log: (msg: string) => void = console.log) {
  const claveAdminInicial = obtenerClaveAdminInicial();
  await ds.transaction(async (m) => {
    // Recipientes y clasificaciones del talonario (colores tomados del PDF).
    const bolsaNegra = await siNoExiste(m, Recipiente, { nombre: 'Bolsa negra' }, { colorFondo: '#E2E8EF', colorBorde: '#465469', orden: 1 });
    const carton = await siNoExiste(m, Recipiente, { nombre: 'Cartón' }, { colorFondo: '#FDF2C6', colorBorde: '#D87705', orden: 2 });
    await siNoExiste(m, Clasificacion, { nombre: 'No Aprovechables (Ordinarios)' }, { tipo: TipoResiduo.NoAprovechable, recipienteDefectoId: bolsaNegra.id, orden: 1 });
    await siNoExiste(m, Clasificacion, { nombre: 'Aprovechables / Reciclables' }, { tipo: TipoResiduo.Aprovechable, recipienteDefectoId: carton.id, orden: 2 });

    await siNoExiste(m, Sede, { nombre: 'Sede principal' }, { descripcion: 'Sede principal de la institución' });

    for (const nombre of ['Administrador(a) del sistema', 'Coordinador(a) de gestión ambiental', 'Auxiliar de servicios generales', 'Auxiliar de enfermería']) {
      await siNoExiste(m, Cargo, { nombre }, {});
    }
    const cargoAdmin = await m.getRepository(Cargo).findOneByOrFail({ nombre: 'Administrador(a) del sistema' });

    if (!(await m.getRepository(Parametro).existsBy({ clave: 'identidad' }))) {
      await m.getRepository(Parametro).insert({ clave: 'identidad', valor: IDENTIDAD_POR_DEFECTO });
    }
    if (!(await m.getRepository(Parametro).existsBy({ clave: 'registro' }))) {
      await m.getRepository(Parametro).insert({ clave: 'registro', valor: PARAMETROS_REGISTRO_POR_DEFECTO });
    }
    await siNoExiste(m, Consecutivo, { nombre: 'registro' }, { valor: 0 });

    const hayAdmin = await m.getRepository(Usuario).existsBy({ perfil: Perfil.Administrador });
    if (!hayAdmin) {
      await m.getRepository(Usuario).insert({
        usuario: 'admin',
        nombre: 'Administrador del sistema',
        perfil: Perfil.Administrador,
        cargoId: cargoAdmin.id,
        passwordHash: await cifrarClave(claveAdminInicial),
        debeCambiarPassword: true,
      });
      log('Usuario administrador creado: admin (se pedirá cambiar la contraseña al ingresar)');
    }
  });
  log('Datos iniciales verificados.');
}

// Ejecución directa: node dist/database/seeds/seed.js
if (import.meta.filename === process.argv[1]) {
  const ds = new DataSource({ ...typeormOptions, migrationsRun: true });
  await ds.initialize();
  await ds.runMigrations({ transaction: 'each' });
  await sembrar(ds);
  await ds.destroy();
}

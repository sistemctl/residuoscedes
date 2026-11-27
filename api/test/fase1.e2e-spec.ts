// Pruebas de los endpoints críticos de la Fase 1 contra la base control_materiales_test.
// Ejecutar con: npm run test:e2e   (requiere el contenedor MySQL en marcha).
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { rm } from 'node:fs/promises';
import sharp from 'sharp';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configurarApp } from '../src/app.setup.js';
import { env } from '../src/config/env.js';
import { sembrar } from '../src/database/seeds/seed.js';
import { typeormOptions } from '../src/database/typeorm.options.js';
import { CLAVE_ADMIN, CLAVE_ADMIN_INICIAL, CLAVE_INCORRECTA, CLAVE_USUARIO_DEFINITIVA, CLAVE_USUARIO_INICIAL } from './secretos.js';

let app: INestApplication<App>;

async function ingresar(usuario: string, clave: string) {
  return request(app.getHttpServer()).post('/api/auth/ingresar').send({ usuario, clave });
}

async function tokenDe(usuario: string, clave: string) {
  const r = await ingresar(usuario, clave);
  expect(r.status).toBe(200);
  return r.body.tokenAcceso as string;
}

/** Crea un usuario y le cambia la clave inicial, devolviendo su token listo para usar. */
async function crearUsuario(admin: string, usuario: string, perfil: string, nombre = 'Usuario de prueba') {
  const creado = await request(app.getHttpServer())
    .post('/api/usuarios')
    .set('Authorization', `Bearer ${admin}`)
    .send({ usuario, nombre, perfil, clave: CLAVE_USUARIO_INICIAL, cargoId: 3 });
  expect(creado.status).toBe(201);
  const t = await tokenDe(usuario, CLAVE_USUARIO_INICIAL);
  const cambio = await request(app.getHttpServer())
    .post('/api/auth/cambiar-clave')
    .set('Authorization', `Bearer ${t}`)
    .send({ actual: CLAVE_USUARIO_INICIAL, nueva: CLAVE_USUARIO_DEFINITIVA });
  expect(cambio.status).toBe(200);
  return { id: creado.body.id as number, token: cambio.body.tokenAcceso as string };
}

beforeAll(async () => {
  expect(env.db.nombre).toBe('control_materiales_test'); // nunca correr pruebas contra la base real
  const ds = new DataSource({ ...typeormOptions, migrationsRun: false });
  await ds.initialize();
  await ds.dropDatabase();
  await ds.runMigrations({ transaction: 'each' });
  await sembrar(ds, () => undefined);
  await ds.destroy();
  await rm(env.uploadsDir, { recursive: true, force: true });

  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const nest = modulo.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configurarApp(nest);
  await nest.init();
  app = nest as unknown as INestApplication<App>;
});

afterAll(async () => {
  await app?.close();
});

describe('Ingreso y sesiones', () => {
  it('responde igual a una clave incorrecta y a un usuario inexistente', async () => {
    const malaClave = await ingresar('admin', CLAVE_INCORRECTA);
    const noExiste = await ingresar('fantasma', CLAVE_INCORRECTA);
    expect(malaClave.status).toBe(401);
    expect(noExiste.status).toBe(401);
    expect(malaClave.body.message).toBe(noExiste.body.message);
  });

  it('obliga a cambiar la clave inicial y luego invalida el token anterior', async () => {
    const t = await tokenDe('admin', CLAVE_ADMIN_INICIAL);
    const bloqueado = await request(app.getHttpServer()).get('/api/usuarios').set('Authorization', `Bearer ${t}`);
    expect(bloqueado.status).toBe(403);
    expect(bloqueado.body.codigo).toBe('cambio_clave_requerido');

    const debil = await request(app.getHttpServer()).post('/api/auth/cambiar-clave').set('Authorization', `Bearer ${t}`).send({ actual: CLAVE_ADMIN_INICIAL, nueva: 'sinnumeros' });
    expect(debil.status).toBe(400);

    const cambio = await request(app.getHttpServer()).post('/api/auth/cambiar-clave').set('Authorization', `Bearer ${t}`).send({ actual: CLAVE_ADMIN_INICIAL, nueva: CLAVE_ADMIN });
    expect(cambio.status).toBe(200);
    expect(cambio.body.usuario.debeCambiarPassword).toBe(false);

    expect((await request(app.getHttpServer()).get('/api/auth/yo').set('Authorization', `Bearer ${t}`)).status).toBe(401);
    expect((await request(app.getHttpServer()).get('/api/usuarios').set('Authorization', `Bearer ${cambio.body.tokenAcceso}`)).status).toBe(200);
  });

  it('rota el token de renovación y revoca la sesión si se reutiliza', async () => {
    const r = await ingresar('admin', CLAVE_ADMIN);
    const primero = r.body.tokenRenovacion as string;
    const renovado = await request(app.getHttpServer()).post('/api/auth/renovar').send({ tokenRenovacion: primero });
    expect(renovado.status).toBe(200);

    const reuso = await request(app.getHttpServer()).post('/api/auth/renovar').send({ tokenRenovacion: primero });
    expect(reuso.status).toBe(401);
    // El token nuevo de la misma familia también quedó revocado.
    expect((await request(app.getHttpServer()).get('/api/auth/yo').set('Authorization', `Bearer ${renovado.body.tokenAcceso}`)).status).toBe(401);
    expect((await request(app.getHttpServer()).post('/api/auth/renovar').send({ tokenRenovacion: renovado.body.tokenRenovacion })).status).toBe(401);
  });

  it('cierra la sesión al salir', async () => {
    const r = await ingresar('admin', CLAVE_ADMIN);
    const salir = await request(app.getHttpServer()).post('/api/auth/salir').set('Authorization', `Bearer ${r.body.tokenAcceso}`);
    expect(salir.status).toBe(204);
    expect((await request(app.getHttpServer()).get('/api/auth/yo').set('Authorization', `Bearer ${r.body.tokenAcceso}`)).status).toBe(401);
  });

  it('bloquea el ingreso tras 10 intentos fallidos en 15 minutos, aun con la clave correcta', async () => {
    const admin = await tokenDe('admin', CLAVE_ADMIN);
    await crearUsuario(admin, 'bloqueo', 'responsable');
    for (let i = 0; i < 10; i++) expect((await ingresar('bloqueo', `Mala${i}clave`)).status).toBe(401);
    const r = await ingresar('bloqueo', CLAVE_USUARIO_DEFINITIVA);
    expect(r.status).toBe(429);
    expect(r.body.codigo).toBe('ingreso_bloqueado');
  });
});

describe('Usuarios y perfiles', () => {
  it('conserva tildes y eñes (utf8mb4)', async () => {
    const admin = await tokenDe('admin', CLAVE_ADMIN);
    const { id } = await crearUsuario(admin, 'tildes', 'consulta', 'María José Muñoz Peñaranda');
    const lista = await request(app.getHttpServer()).get('/api/usuarios').set('Authorization', `Bearer ${admin}`);
    expect(lista.body.find((u: { id: number }) => u.id === id).nombre).toBe('María José Muñoz Peñaranda');
  });

  it('cierra las sesiones de un usuario al cambiarle el perfil', async () => {
    const admin = await tokenDe('admin', CLAVE_ADMIN);
    const { id, token } = await crearUsuario(admin, 'cambioperfil', 'responsable');
    expect((await request(app.getHttpServer()).get('/api/auth/yo').set('Authorization', `Bearer ${token}`)).status).toBe(200);
    const edit = await request(app.getHttpServer()).patch(`/api/usuarios/${id}`).set('Authorization', `Bearer ${admin}`).send({ perfil: 'consulta' });
    expect(edit.status).toBe(200);
    expect((await request(app.getHttpServer()).get('/api/auth/yo').set('Authorization', `Bearer ${token}`)).status).toBe(401);
  });

  it('solo el administrador administra usuarios', async () => {
    const admin = await tokenDe('admin', CLAVE_ADMIN);
    const { token } = await crearUsuario(admin, 'responsable1', 'responsable');
    expect((await request(app.getHttpServer()).get('/api/usuarios').set('Authorization', `Bearer ${token}`)).status).toBe(403);
    expect((await request(app.getHttpServer()).get('/api/catalogos').set('Authorization', `Bearer ${token}`)).status).toBe(200);
  });
});

describe('Identidad institucional', () => {
  it('es pública para la pantalla de ingreso, con los datos de Clínica CEDES', async () => {
    const r = await request(app.getHttpServer()).get('/api/identidad');
    expect(r.status).toBe(200);
    expect(r.body.nombreEntidad).toBe('CLÍNICA CEDES');
    expect(r.body.colorPrincipal).toBe('#007933');
    const logo = await request(app.getHttpServer()).get(r.body.logos.principal);
    expect(logo.status).toBe(200);
    expect(logo.headers['content-type']).toContain('image/png');
  });

  it('niega cambios a perfiles distintos de administrador (403)', async () => {
    const admin = await tokenDe('admin', CLAVE_ADMIN);
    const consulta = await crearUsuario(admin, 'consulta1', 'consulta');
    const responsable = await crearUsuario(admin, 'responsable2', 'responsable');
    for (const { token } of [consulta, responsable]) {
      const auth = { Authorization: `Bearer ${token}` };
      expect((await request(app.getHttpServer()).put('/api/identidad').set(auth).send({})).status).toBe(403);
      expect((await request(app.getHttpServer()).delete('/api/identidad/logos/principal').set(auth)).status).toBe(403);
      expect((await request(app.getHttpServer()).post('/api/identidad/logos/principal').set(auth).attach('archivo', Buffer.from('x'), 'a.png')).status).toBe(403);
    }
  });

  it('acepta un SVG, lo convierte a PNG (sin scripts) y lo deja en auditoría', async () => {
    const admin = await tokenDe('admin', CLAVE_ADMIN);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="80"><script>alert(1)</script><rect width="200" height="80" fill="#007933"/></svg>');
    const r = await request(app.getHttpServer())
      .post('/api/identidad/logos/secundario')
      .set('Authorization', `Bearer ${admin}`)
      .attach('archivo', svg, { filename: 'aliado.svg', contentType: 'image/svg+xml' });
    expect(r.status).toBe(201);
    expect(r.body.logosPersonalizados.secundario).toBe(true);

    const servido = await request(app.getHttpServer()).get(r.body.logos.secundario).buffer(true);
    expect(servido.headers['content-type']).toContain('image/png');
    expect((await sharp(servido.body as Buffer).metadata()).format).toBe('png');

    const audit = await request(app.getHttpServer()).get('/api/auditoria?accion=identidad.logo_cambiar').set('Authorization', `Bearer ${admin}`);
    expect(audit.body.total).toBeGreaterThan(0);
  });

  it('rechaza archivos que no son imágenes aunque tengan extensión .png', async () => {
    const admin = await tokenDe('admin', CLAVE_ADMIN);
    const r = await request(app.getHttpServer())
      .post('/api/identidad/logos/principal')
      .set('Authorization', `Bearer ${admin}`)
      .attach('archivo', Buffer.from('esto no es una imagen'), { filename: 'falso.png', contentType: 'image/png' });
    expect(r.status).toBe(422);
  });

  it('rechaza imágenes de más de 2 MB', async () => {
    const admin = await tokenDe('admin', CLAVE_ADMIN);
    const grande = await sharp({ create: { width: 3000, height: 3000, channels: 3, noise: { type: 'gaussian', mean: 128, sigma: 60 } } }).png({ compressionLevel: 0 }).toBuffer();
    expect(grande.length).toBeGreaterThan(2 * 1024 * 1024);
    const r = await request(app.getHttpServer())
      .post('/api/identidad/logos/principal')
      .set('Authorization', `Bearer ${admin}`)
      .attach('archivo', grande, { filename: 'grande.png', contentType: 'image/png' });
    expect(r.status).toBe(413);
  });

  it('restaura el logo por defecto y aumenta la versión', async () => {
    const admin = await tokenDe('admin', CLAVE_ADMIN);
    const antes = (await request(app.getHttpServer()).get('/api/identidad')).body.version as number;
    const r = await request(app.getHttpServer()).delete('/api/identidad/logos/secundario').set('Authorization', `Bearer ${admin}`);
    expect(r.status).toBe(200);
    expect(r.body.logos.secundario).toBeNull();
    expect(r.body.version).toBe(antes + 1);
  });
});

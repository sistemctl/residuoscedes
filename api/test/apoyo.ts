// Utilidades comunes de las pruebas e2e (base control_materiales_test, carpeta uploads-test).
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { rm } from 'node:fs/promises';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configurarApp } from '../src/app.setup.js';
import { env } from '../src/config/env.js';
import { sembrar } from '../src/database/seeds/seed.js';
import { typeormOptions } from '../src/database/typeorm.options.js';
import { CLAVE_ADMIN, CLAVE_ADMIN_INICIAL, CLAVE_USUARIO_DEFINITIVA, CLAVE_USUARIO_INICIAL } from './secretos.js';

export { CLAVE_ADMIN, CLAVE_ADMIN_INICIAL } from './secretos.js';

export async function prepararApp(): Promise<INestApplication<App>> {
  if (env.db.nombre !== 'control_materiales_test') throw new Error('Las pruebas solo corren sobre control_materiales_test');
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
  const app = nest as unknown as INestApplication<App>;

  // El administrador cambia la clave inicial.
  const r = await request(app.getHttpServer()).post('/api/auth/ingresar').send({ usuario: 'admin', clave: CLAVE_ADMIN_INICIAL });
  await request(app.getHttpServer()).post('/api/auth/cambiar-clave').set('Authorization', `Bearer ${r.body.tokenAcceso}`).send({ actual: CLAVE_ADMIN_INICIAL, nueva: CLAVE_ADMIN });
  return app;
}

export async function tokenDe(app: INestApplication<App>, usuario: string, clave: string): Promise<string> {
  const r = await request(app.getHttpServer()).post('/api/auth/ingresar').send({ usuario, clave });
  if (r.status !== 200) throw new Error(`No se pudo ingresar como ${usuario}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.tokenAcceso as string;
}

/** Crea un usuario (como admin) y le cambia la clave inicial; devuelve su id y un token listo. */
export async function crearUsuario(app: INestApplication<App>, admin: string, usuario: string, perfil: string, nombre = 'Usuario de prueba') {
  const creado = await request(app.getHttpServer()).post('/api/usuarios').set('Authorization', `Bearer ${admin}`).send({ usuario, nombre, perfil, clave: CLAVE_USUARIO_INICIAL, cargoId: 3 });
  if (creado.status !== 201) throw new Error(`No se pudo crear ${usuario}: ${JSON.stringify(creado.body)}`);
  const t = await tokenDe(app, usuario, CLAVE_USUARIO_INICIAL);
  const cambio = await request(app.getHttpServer()).post('/api/auth/cambiar-clave').set('Authorization', `Bearer ${t}`).send({ actual: CLAVE_USUARIO_INICIAL, nueva: CLAVE_USUARIO_DEFINITIVA });
  return { id: creado.body.id as number, token: cambio.body.tokenAcceso as string };
}

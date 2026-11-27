// Fase 5: configuración de catálogos y parámetros, auditoría y copias de seguridad (con restauración).
import type { INestApplication } from '@nestjs/common';
import mysql from 'mysql2/promise';
import { randomUUID } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import sharp from 'sharp';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { env } from '../src/config/env.js';
import { CLAVE_ADMIN, crearUsuario, prepararApp, tokenDe } from './apoyo.js';

let app: INestApplication<App>;
let admin: string;
let ana: { id: number; token: string };
let FIRMA: Buffer;
let FOTO: Buffer;

const binario = (res: request.Response, cb: (e: Error | null, b: Buffer) => void) => {
  const partes: Buffer[] = [];
  res.on('data', (c: Buffer) => partes.push(c));
  res.on('end', () => cb(null, Buffer.concat(partes)));
};
const como = (token: string) => ({ Authorization: `Bearer ${token}` });

async function registro(token: string, extra: Record<string, unknown> = {}, fotos = 0) {
  const cat = (await request(app.getHttpServer()).get('/api/catalogos').set(como(token))).body;
  let req = request(app.getHttpServer())
    .post('/api/registros')
    .set(como(token))
    .field(
      'datos',
      JSON.stringify({
        uuid: randomUUID(),
        fechaRegistro: new Date().toISOString(),
        detalles: [{ clasificacionId: cat.clasificaciones[0].id, recipienteId: cat.recipientes[0].id, fechaPesada: new Date().toISOString().slice(0, 10), pesoKg: 7.5 }],
        firma: 'nueva',
        ...extra,
      }),
    )
    .attach('firmaResponsable', FIRMA, { filename: 'f.png', contentType: 'image/png' });
  for (let i = 0; i < fotos; i++) req = req.attach('fotos', FOTO, { filename: `f${i}.jpg`, contentType: 'image/jpeg' });
  return req;
}

beforeAll(async () => {
  app = await prepararApp();
  admin = await tokenDe(app, 'admin', CLAVE_ADMIN);
  ana = await crearUsuario(app, admin, 'ana', 'responsable', 'Ana Pérez');
  FIRMA = await sharp({ create: { width: 400, height: 140, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="140"><path d="M20 100 C 120 10, 220 130, 380 30" stroke="black" stroke-width="6" fill="none"/></svg>') }])
    .png()
    .toBuffer();
  FOTO = await sharp({ create: { width: 300, height: 200, channels: 3, background: '#4a7' } }).jpeg().toBuffer();
});

afterAll(async () => {
  await app?.close();
});

describe('Configuración (solo administrador)', () => {
  it('crea y edita catálogos; los nombres repetidos dan 409', async () => {
    const sede = await request(app.getHttpServer()).post('/api/configuracion/catalogos/sedes').set(como(admin)).send({ nombre: 'Urgencias', descripcion: 'Primer piso' });
    expect(sede.status).toBe(201);
    expect((await request(app.getHttpServer()).post('/api/configuracion/catalogos/sedes').set(como(admin)).send({ nombre: 'Urgencias' })).status).toBe(409);

    const bolsa = await request(app.getHttpServer()).post('/api/configuracion/catalogos/recipientes').set(como(admin)).send({ nombre: 'Bolsa roja', colorFondo: '#fde2e1', colorBorde: '#c81e1e' });
    expect(bolsa.status).toBe(201);
    expect(bolsa.body.colorFondo).toBe('#FDE2E1');
    const peligroso = await request(app.getHttpServer())
      .post('/api/configuracion/catalogos/clasificaciones')
      .set(como(admin))
      .send({ nombre: 'Biosanitarios', tipo: 'peligroso', recipienteDefectoId: bolsa.body.id });
    expect(peligroso.status).toBe(201);
    expect((await request(app.getHttpServer()).post('/api/configuracion/catalogos/clasificaciones').set(como(admin)).send({ nombre: 'Sin tipo' })).status).toBe(422);
    expect((await request(app.getHttpServer()).post('/api/configuracion/catalogos/otros').set(como(admin)).send({ nombre: 'x' })).status).toBe(400);

    const todos = await request(app.getHttpServer()).get('/api/configuracion').set(como(admin));
    expect(todos.body.clasificaciones.find((c: { nombre: string }) => c.nombre === 'Biosanitarios')).toMatchObject({ tipo: 'peligroso', usos: 0, activo: true });
  });

  it('un elemento desactivado deja de ofrecerse y no se puede usar en registros nuevos', async () => {
    const sede = await request(app.getHttpServer()).post('/api/configuracion/catalogos/sedes').set(como(admin)).send({ nombre: 'Laboratorio' });
    await request(app.getHttpServer()).patch(`/api/configuracion/catalogos/sedes/${sede.body.id}`).set(como(admin)).send({ activo: false });
    const activos = await request(app.getHttpServer()).get('/api/catalogos').set(como(ana.token));
    expect(activos.body.sedes.some((s: { id: number }) => s.id === sede.body.id)).toBe(false);
    expect((await registro(ana.token, { sedeId: sede.body.id })).status).toBe(422);
  });

  it('los parámetros del registro se aplican (máximo de fotos, líneas sugeridas)', async () => {
    const cat = (await request(app.getHttpServer()).get('/api/catalogos').set(como(ana.token))).body;
    const lineas = [{ clasificacionId: cat.clasificaciones[0].id, recipienteId: cat.recipientes[0].id }];
    const r = await request(app.getHttpServer()).put('/api/configuracion/registro').set(como(admin)).send({ maxFotos: 2, minutosEdicion: 60, lineasPorDefecto: lineas });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ maxFotos: 2, minutosEdicion: 60, lineasPorDefecto: lineas });
    expect((await registro(ana.token, {}, 3)).status).toBe(422);
    expect((await registro(ana.token, {}, 2)).status).toBe(201);
    const malo = await request(app.getHttpServer()).put('/api/configuracion/registro').set(como(admin)).send({ maxFotos: 2, minutosEdicion: 60, lineasPorDefecto: [{ clasificacionId: 999, recipienteId: 1 }] });
    expect(malo.status).toBe(422);
    expect((await request(app.getHttpServer()).put('/api/configuracion/registro').set(como(admin)).send({ maxFotos: 99, minutosEdicion: 60, lineasPorDefecto: [] })).status).toBe(400);
  });

  it('otros perfiles no acceden a la configuración', async () => {
    expect((await request(app.getHttpServer()).get('/api/configuracion').set(como(ana.token))).status).toBe(403);
    expect((await request(app.getHttpServer()).post('/api/configuracion/catalogos/sedes').set(como(ana.token)).send({ nombre: 'X' })).status).toBe(403);
  });
});

describe('Auditoría', () => {
  it('filtra por grupo de acciones, usuario y fecha, y lista las acciones disponibles', async () => {
    const grupo = await request(app.getHttpServer()).get('/api/auditoria?accion=catalogo.').set(como(admin));
    expect(grupo.body.total).toBeGreaterThanOrEqual(4);
    expect(grupo.body.items.every((i: { accion: string }) => i.accion.startsWith('catalogo.'))).toBe(true);
    const deAna = await request(app.getHttpServer()).get(`/api/auditoria?usuarioId=${ana.id}`).set(como(admin));
    expect(deAna.body.items.every((i: { usuarioId: number }) => i.usuarioId === ana.id)).toBe(true);
    const futuro = await request(app.getHttpServer()).get('/api/auditoria?desde=2099-01-01').set(como(admin));
    expect(futuro.body.total).toBe(0);
    const opciones = await request(app.getHttpServer()).get('/api/auditoria/opciones').set(como(admin));
    expect(opciones.body.acciones.map((a: { accion: string }) => a.accion)).toEqual(expect.arrayContaining(['ingreso', 'registro.crear', 'configuracion.registro']));
    expect((await request(app.getHttpServer()).get('/api/auditoria').set(como(ana.token))).status).toBe(403);
  });
});

describe('Copias de seguridad', () => {
  it('genera una copia restaurable: se borran datos, se restaura y vuelven', async () => {
    await registro(ana.token);
    const generada = await request(app.getHttpServer()).post('/api/respaldos').set(como(admin));
    expect(generada.status).toBe(201);
    expect(generada.body).toMatchObject({ tipo: 'manual', exitoso: true });
    const lista = await request(app.getHttpServer()).get('/api/respaldos').set(como(admin));
    expect(lista.body.respaldos[0].id).toBe(generada.body.id);

    const archivo = await request(app.getHttpServer()).get(`/api/respaldos/${generada.body.id}/descargar`).set(como(admin)).buffer(true).parse(binario);
    expect(archivo.headers['content-disposition']).toContain('.sql.gz');
    const sql = gunzipSync(archivo.body as Buffer).toString('utf8');
    expect(sql).toContain('CREATE TABLE `registros`');
    expect(sql).toContain('Ana Pérez'); // utf8mb4 intacto

    const conexion = await mysql.createConnection({ host: env.db.host, port: env.db.puerto, user: env.db.usuario, password: env.db.clave, database: env.db.nombre, multipleStatements: true, charset: 'utf8mb4' });
    try {
      const [[antes]] = (await conexion.query('SELECT COUNT(*) AS n, SUM(d.peso_kg) AS kg FROM registro_detalles d')) as unknown as [{ n: number; kg: string }[]];
      await conexion.query('SET FOREIGN_KEY_CHECKS = 0; DELETE FROM registro_detalles; DELETE FROM registros; DELETE FROM usuarios WHERE usuario = "ana"; SET FOREIGN_KEY_CHECKS = 1;');
      await conexion.query(sql);
      const [[despues]] = (await conexion.query('SELECT COUNT(*) AS n, SUM(d.peso_kg) AS kg FROM registro_detalles d')) as unknown as [{ n: number; kg: string }[]];
      expect(despues).toEqual(antes);
      const [[usuario]] = (await conexion.query('SELECT nombre FROM usuarios WHERE usuario = "ana"')) as unknown as [{ nombre: string }[]];
      expect(usuario.nombre).toBe('Ana Pérez');
    } finally {
      await conexion.end();
    }
    // La sesión de Ana sigue funcionando con los datos restaurados.
    expect((await request(app.getHttpServer()).get('/api/registros').set(como(ana.token))).status).toBe(200);
  });

  it('solo el administrador genera o descarga copias', async () => {
    expect((await request(app.getHttpServer()).post('/api/respaldos').set(como(ana.token))).status).toBe(403);
    expect((await request(app.getHttpServer()).get('/api/respaldos/1/descargar').set(como(ana.token))).status).toBe(403);
  });

  it('sin HTTPS local configurado, no ofrece certificado', async () => {
    expect((await request(app.getHttpServer()).get('/api/certificado-ca')).status).toBe(404);
  });
});

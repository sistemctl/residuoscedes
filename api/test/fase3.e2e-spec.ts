// Fase 3: PWA (manifiesto e íconos dinámicos) y sincronización de registros creados sin conexión.
import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { CLAVE_ADMIN, crearUsuario, prepararApp, tokenDe } from './apoyo.js';

let app: INestApplication<App>;
let admin: string;
let ana: { id: number; token: string };
let luis: { id: number; token: string };
let FIRMA: Buffer;
let catalogos: { clasificaciones: { id: number }[]; recipientes: { id: number }[] };

const binario = (res: request.Response, cb: (e: Error | null, b: Buffer) => void) => {
  const partes: Buffer[] = [];
  res.on('data', (c: Buffer) => partes.push(c));
  res.on('end', () => cb(null, Buffer.concat(partes)));
};

beforeAll(async () => {
  app = await prepararApp();
  admin = await tokenDe(app, 'admin', CLAVE_ADMIN);
  ana = await crearUsuario(app, admin, 'ana', 'responsable', 'Ana Pérez');
  luis = await crearUsuario(app, admin, 'luis', 'responsable', 'Luis Gómez');
  catalogos = (await request(app.getHttpServer()).get('/api/catalogos').set('Authorization', `Bearer ${ana.token}`)).body;
  FIRMA = await sharp({ create: { width: 500, height: 160, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="500" height="160"><path d="M30 120 C 120 10, 220 150, 470 40" stroke="black" stroke-width="6" fill="none"/></svg>') }])
    .png()
    .toBuffer();
});

afterAll(async () => {
  await app?.close();
});

/** Registro diligenciado "hace 3 horas" en el celular sin señal. */
function registroSinConexion(uuid = randomUUID()) {
  return {
    uuid,
    fechaRegistro: new Date(Date.now() - 3 * 3600_000).toISOString(),
    detalles: [{ clasificacionId: catalogos.clasificaciones[0].id, recipienteId: catalogos.recipientes[0].id, fechaPesada: new Date().toISOString().slice(0, 10), pesoKg: 4.5 }],
    firma: 'nueva',
    creadoSinConexion: true,
  };
}

function sincronizar(token: string, datos: object) {
  return request(app.getHttpServer()).post('/api/registros').set('Authorization', `Bearer ${token}`).field('datos', JSON.stringify(datos)).attach('firmaResponsable', FIRMA, { filename: 'f.png', contentType: 'image/png' });
}

describe('PWA', () => {
  it('publica un manifiesto con el nombre y los colores de la identidad institucional', async () => {
    const r = await request(app.getHttpServer()).get('/api/identidad/manifest.webmanifest');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('application/manifest+json');
    const m = JSON.parse(r.text);
    expect(m.name).toContain('CLÍNICA CEDES');
    expect(m.theme_color).toBe('#007933');
    expect(m.display).toBe('standalone');
    expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(['192x192', '512x512', '512x512']);
  });

  it('genera los íconos de 192 y 512 px y rechaza otros tamaños', async () => {
    for (const t of [192, 512]) {
      const r = await request(app.getHttpServer()).get(`/api/identidad/icono/${t}`).buffer(true).parse(binario);
      expect(r.status).toBe(200);
      const meta = await sharp(r.body as Buffer).metadata();
      expect([meta.width, meta.height]).toEqual([t, t]);
    }
    expect((await request(app.getHttpServer()).get('/api/identidad/icono/999')).status).toBe(400);
  });
});

describe('Sincronización de registros creados sin conexión', () => {
  it('conserva la fecha del dispositivo, asigna el N° oficial y queda auditada como sincronización', async () => {
    const datos = registroSinConexion();
    const r = await sincronizar(ana.token, datos);
    expect(r.status).toBe(201);
    expect(r.body.creadoSinConexion).toBe(true);
    expect(new Date(r.body.fechaRegistro).getTime()).toBe(Math.floor(new Date(datos.fechaRegistro).getTime() / 1000) * 1000);
    expect(r.body.numero).toMatch(/^\d{3,}$/);
    const audit = await request(app.getHttpServer()).get('/api/auditoria?accion=registro.sincronizar').set('Authorization', `Bearer ${admin}`);
    expect(audit.body.total).toBe(1);
  });

  it('reintentar el envío (la respuesta se perdió) no duplica ni consume otro número', async () => {
    const datos = registroSinConexion();
    const primero = await sincronizar(ana.token, datos);
    const reintentos = await Promise.all([sincronizar(ana.token, datos), sincronizar(ana.token, datos)]);
    expect(reintentos.every((x) => x.status === 200 && x.body.id === primero.body.id)).toBe(true);
    const siguiente = await sincronizar(ana.token, registroSinConexion());
    expect(siguiente.body.consecutivo).toBe(primero.body.consecutivo + 1);
  });

  it('otro usuario no puede enviar (ni ver) un registro con el mismo uuid', async () => {
    const datos = registroSinConexion();
    await sincronizar(ana.token, datos);
    const r = await sincronizar(luis.token, datos);
    expect(r.status).toBe(409);
  });
});

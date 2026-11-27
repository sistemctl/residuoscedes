// Fase 2: registros de recolección (crear, idempotencia, consecutivo, fotos, firmas, PDF, edición y anulación).
import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { typeormOptions } from '../src/database/typeorm.options.js';
import { CLAVE_ADMIN, crearUsuario, prepararApp, tokenDe } from './apoyo.js';

let app: INestApplication<App>;
let admin: string;
let ana: { id: number; token: string };
let luis: { id: number; token: string };
let consulta: { id: number; token: string };
let catalogos: { clasificaciones: { id: number; nombre: string }[]; recipientes: { id: number; nombre: string }[]; sedes: { id: number }[] };

const hoy = new Date().toISOString().slice(0, 10);
let FOTO: Buffer;
let FIRMA: Buffer;

function datosBase(extra: Record<string, unknown> = {}) {
  const [noApr, apr] = catalogos.clasificaciones;
  const [negra, carton] = catalogos.recipientes;
  return {
    uuid: randomUUID(),
    fechaRegistro: new Date().toISOString(),
    sedeId: catalogos.sedes[0].id,
    observaciones: 'Recolección de prueba',
    detalles: [
      { clasificacionId: noApr.id, recipienteId: negra.id, fechaPesada: hoy, pesoKg: 12.5 },
      { clasificacionId: apr.id, recipienteId: carton.id, fechaPesada: hoy, pesoKg: 7.25 },
    ],
    firma: 'nueva',
    ...extra,
  };
}

function enviar(token: string, datos: Record<string, unknown>, opciones: { fotos?: number; firma?: boolean } = {}) {
  let req = request(app.getHttpServer()).post('/api/registros').set('Authorization', `Bearer ${token}`).field('datos', JSON.stringify(datos));
  for (let i = 0; i < (opciones.fotos ?? 0); i++) req = req.attach('fotos', FOTO, { filename: `foto${i}.jpg`, contentType: 'image/jpeg' });
  if (opciones.firma !== false) req = req.attach('firmaResponsable', FIRMA, { filename: 'firma.png', contentType: 'image/png' });
  return req;
}

beforeAll(async () => {
  app = await prepararApp();
  admin = await tokenDe(app, 'admin', CLAVE_ADMIN);
  ana = await crearUsuario(app, admin, 'ana', 'responsable', 'Ana Pérez');
  luis = await crearUsuario(app, admin, 'luis', 'responsable', 'Luis Gómez');
  consulta = await crearUsuario(app, admin, 'consulta', 'consulta', 'Consulta');
  catalogos = (await request(app.getHttpServer()).get('/api/catalogos').set('Authorization', `Bearer ${ana.token}`)).body;

  FOTO = await sharp({ create: { width: 2400, height: 1800, channels: 3, background: '#4a7' } }).jpeg().toBuffer();
  // Firma: trazo negro sobre fondo transparente, como la que produce el recuadro de firma.
  FIRMA = await sharp({ create: { width: 600, height: 200, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><path d="M40 150 C 120 20, 200 180, 300 80 S 480 60, 560 140" stroke="black" stroke-width="6" fill="none"/></svg>') }])
    .png()
    .toBuffer();
});

afterAll(async () => {
  await app?.close();
});

describe('Crear registros', () => {
  it('crea el registro con consecutivo, responsable del token, fotos y firma', async () => {
    const r = await enviar(ana.token, datosBase(), { fotos: 2 });
    expect(r.status).toBe(201);
    expect(r.body.numero).toBe('001');
    expect(r.body.responsable.nombre).toBe('Ana Pérez');
    expect(r.body.responsable.cargo).toBe('Auxiliar de servicios generales');
    expect(r.body.detalles).toHaveLength(2);
    expect(r.body.totales.totalKg).toBe(19.75);
    expect(r.body.totales.aprovechable).toBe(7.25);
    expect(r.body.fotos).toHaveLength(2);
    expect(r.body.fotos[0].ancho).toBeLessThanOrEqual(1600); // reducida en el servidor
    expect(r.body.firma.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(r.body.firma.integridadOk).toBe(true);
  });

  it('no acepta que el formulario diga quién es el responsable', async () => {
    const r = await enviar(ana.token, datosBase({ responsableId: luis.id }));
    expect(r.status).toBe(400);
  });

  it('es idempotente: reenviar el mismo uuid no duplica', async () => {
    const datos = datosBase();
    const primero = await enviar(ana.token, datos);
    const segundo = await enviar(ana.token, datos);
    expect(primero.status).toBe(201);
    expect(segundo.status).toBe(200);
    expect(segundo.body.id).toBe(primero.body.id);
    expect(segundo.body.consecutivo).toBe(primero.body.consecutivo);
  });

  it('asigna consecutivos únicos aunque lleguen varios a la vez', async () => {
    const respuestas = await Promise.all([1, 2, 3, 4, 5].map(() => enviar(luis.token, datosBase())));
    const numeros = respuestas.map((r) => r.body.consecutivo as number);
    expect(respuestas.every((r) => r.status === 201)).toBe(true);
    expect(new Set(numeros).size).toBe(5);
  });

  it('valida peso, catálogos, fechas y cantidad de fotos', async () => {
    const base = datosBase();
    const conPeso0 = { ...base, uuid: randomUUID(), detalles: [{ ...base.detalles[0], pesoKg: 0 }] };
    expect((await enviar(ana.token, conPeso0)).status).toBe(400);
    const sinLineas = { ...base, uuid: randomUUID(), detalles: [] };
    expect((await enviar(ana.token, sinLineas)).status).toBe(400);
    const claInexistente = { ...base, uuid: randomUUID(), detalles: [{ ...base.detalles[0], clasificacionId: 9999 }] };
    expect((await enviar(ana.token, claInexistente)).status).toBe(422);
    const futura = { ...base, uuid: randomUUID(), detalles: [{ ...base.detalles[0], fechaPesada: '2099-01-01' }] };
    expect((await enviar(ana.token, futura)).status).toBe(422);
    expect((await enviar(ana.token, datosBase(), { fotos: 11 })).status).toBe(422);
    const sinFirma = await enviar(ana.token, datosBase(), { firma: false });
    expect(sinFirma.status).toBe(422);
  });

  it('usa la firma registrada en "Mi cuenta"', async () => {
    const sinFirma = await enviar(luis.token, datosBase({ firma: 'registrada' }), { firma: false });
    expect(sinFirma.status).toBe(422);
    const reg = await request(app.getHttpServer()).put('/api/mi-cuenta/firma').set('Authorization', `Bearer ${luis.token}`).attach('firma', FIRMA, { filename: 'f.png', contentType: 'image/png' });
    expect(reg.status).toBe(200);
    expect(reg.body.tieneFirma).toBe(true);
    const conFirma = await enviar(luis.token, datosBase({ firma: 'registrada' }), { firma: false });
    expect(conFirma.status).toBe(201);
  });

  it('rechaza una firma vacía', async () => {
    const vacia = await sharp({ create: { width: 600, height: 200, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    const r = await request(app.getHttpServer()).post('/api/registros').set('Authorization', `Bearer ${ana.token}`).field('datos', JSON.stringify(datosBase())).attach('firmaResponsable', vacia, { filename: 'f.png', contentType: 'image/png' });
    expect(r.status).toBe(422);
  });
});

describe('Consultar registros', () => {
  it('cada responsable ve solo los suyos; el administrador ve todos', async () => {
    const deAna = await request(app.getHttpServer()).get('/api/registros').set('Authorization', `Bearer ${ana.token}`);
    const deAdmin = await request(app.getHttpServer()).get('/api/registros').set('Authorization', `Bearer ${admin}`);
    expect(deAna.body.items.every((i: { responsableId: number }) => i.responsableId === ana.id)).toBe(true);
    expect(deAdmin.body.total).toBeGreaterThan(deAna.body.total);
    // Aunque pida los de otro, el filtro se ignora.
    const forzado = await request(app.getHttpServer()).get(`/api/registros?responsableId=${luis.id}`).set('Authorization', `Bearer ${ana.token}`);
    expect(forzado.body.items.every((i: { responsableId: number }) => i.responsableId === ana.id)).toBe(true);
    const deLuis = deAdmin.body.items.find((i: { responsableId: number }) => i.responsableId === luis.id);
    expect((await request(app.getHttpServer()).get(`/api/registros/${deLuis.id}`).set('Authorization', `Bearer ${ana.token}`)).status).toBe(404);
    expect((await request(app.getHttpServer()).get(`/api/registros/${deLuis.id}/pdf`).set('Authorization', `Bearer ${ana.token}`)).status).toBe(404);
  });

  it('el perfil Consulta no accede a registros', async () => {
    expect((await request(app.getHttpServer()).get('/api/registros').set('Authorization', `Bearer ${consulta.token}`)).status).toBe(403);
  });

  it('sirve fotos, miniaturas y firmas solo con sesión', async () => {
    const lista = await request(app.getHttpServer()).get('/api/registros?texto=1').set('Authorization', `Bearer ${ana.token}`);
    const reg = await request(app.getHttpServer()).get(`/api/registros/${lista.body.items[0].id}`).set('Authorization', `Bearer ${ana.token}`);
    const foto = reg.body.fotos[0].id;
    const grande = await request(app.getHttpServer()).get(`/api/registros/${reg.body.id}/fotos/${foto}`).set('Authorization', `Bearer ${ana.token}`).buffer(true);
    const mini = await request(app.getHttpServer()).get(`/api/registros/${reg.body.id}/fotos/${foto}?miniatura=1`).set('Authorization', `Bearer ${ana.token}`).buffer(true);
    expect(grande.headers['content-type']).toContain('image/jpeg');
    expect((mini.body as Buffer).length).toBeLessThan((grande.body as Buffer).length);
    expect((await request(app.getHttpServer()).get(`/api/registros/${reg.body.id}/firmas/responsable`).set('Authorization', `Bearer ${ana.token}`)).status).toBe(200);
    expect((await request(app.getHttpServer()).get(`/api/registros/${reg.body.id}/fotos/${foto}`)).status).toBe(401);
  });

  it('genera el PDF con el formato del talonario y, opcionalmente, las fotos', async () => {
    const lista = await request(app.getHttpServer()).get('/api/registros?texto=1').set('Authorization', `Bearer ${ana.token}`);
    const id = lista.body.items[0].id;
    const sinFotos = await request(app.getHttpServer()).get(`/api/registros/${id}/pdf`).set('Authorization', `Bearer ${ana.token}`).buffer(true).parse((res, cb) => {
      const partes: Buffer[] = [];
      res.on('data', (c: Buffer) => partes.push(c));
      res.on('end', () => cb(null, Buffer.concat(partes)));
    });
    const conFotos = await request(app.getHttpServer()).get(`/api/registros/${id}/pdf?fotos=1`).set('Authorization', `Bearer ${ana.token}`).buffer(true).parse((res, cb) => {
      const partes: Buffer[] = [];
      res.on('data', (c: Buffer) => partes.push(c));
      res.on('end', () => cb(null, Buffer.concat(partes)));
    });
    expect(sinFotos.status).toBe(200);
    expect(sinFotos.headers['content-type']).toContain('application/pdf');
    expect((sinFotos.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect((conFotos.body as Buffer).length).toBeGreaterThan((sinFotos.body as Buffer).length);
  });
});

describe('Editar y anular', () => {
  it('el creador edita dentro del plazo; cambia la huella y queda en auditoría', async () => {
    const creado = await enviar(ana.token, datosBase());
    const nuevo = { ...creado.body.detalles[0], clasificacionId: creado.body.detalles[0].clasificacion.id, recipienteId: creado.body.detalles[0].recipiente.id, pesoKg: 30 };
    const r = await request(app.getHttpServer())
      .patch(`/api/registros/${creado.body.id}`)
      .set('Authorization', `Bearer ${ana.token}`)
      .send({ detalles: [{ clasificacionId: nuevo.clasificacionId, recipienteId: nuevo.recipienteId, fechaPesada: hoy, pesoKg: 30 }], motivo: 'Corrección del peso' });
    expect(r.status).toBe(200);
    expect(r.body.totales.totalKg).toBe(30);
    expect(r.body.firma.hash).not.toBe(creado.body.firma.hash);
    const audit = await request(app.getHttpServer()).get('/api/auditoria?accion=registro.editar').set('Authorization', `Bearer ${admin}`);
    expect(audit.body.total).toBeGreaterThan(0);
  });

  it('fuera del plazo solo el administrador puede editar', async () => {
    const creado = await enviar(ana.token, datosBase());
    const ds = new DataSource({ ...typeormOptions, migrationsRun: false });
    await ds.initialize();
    await ds.query('UPDATE registros SET creado_en = DATE_SUB(NOW(6), INTERVAL 3 DAY) WHERE id = ?', [creado.body.id]);
    await ds.destroy();
    const porAna = await request(app.getHttpServer()).patch(`/api/registros/${creado.body.id}`).set('Authorization', `Bearer ${ana.token}`).send({ observaciones: 'tarde' });
    expect(porAna.status).toBe(403);
    const porAdmin = await request(app.getHttpServer()).patch(`/api/registros/${creado.body.id}`).set('Authorization', `Bearer ${admin}`).send({ observaciones: 'Corregido por administración' });
    expect(porAdmin.status).toBe(200);
  });

  it('anula con motivo (sin borrar) y después no permite editar', async () => {
    const creado = await enviar(ana.token, datosBase());
    expect((await request(app.getHttpServer()).post(`/api/registros/${creado.body.id}/anular`).set('Authorization', `Bearer ${ana.token}`).send({ motivo: 'no' })).status).toBe(400);
    const r = await request(app.getHttpServer()).post(`/api/registros/${creado.body.id}/anular`).set('Authorization', `Bearer ${ana.token}`).send({ motivo: 'Registro duplicado por error' });
    expect(r.status).toBe(200);
    expect(r.body.estado).toBe('anulado');
    expect(r.body.anulacion.motivo).toBe('Registro duplicado por error');
    expect((await request(app.getHttpServer()).patch(`/api/registros/${creado.body.id}`).set('Authorization', `Bearer ${admin}`).send({ observaciones: 'x' })).status).toBe(422);
    const pdf = await request(app.getHttpServer()).get(`/api/registros/${creado.body.id}/pdf`).set('Authorization', `Bearer ${ana.token}`);
    expect(pdf.status).toBe(200);
  });

  it('detecta si el contenido se altera directamente en la base de datos', async () => {
    const creado = await enviar(ana.token, datosBase());
    const ds = new DataSource({ ...typeormOptions, migrationsRun: false });
    await ds.initialize();
    await ds.query('UPDATE registro_detalles SET peso_kg = 1 WHERE registro_id = ?', [creado.body.id]);
    await ds.destroy();
    const r = await request(app.getHttpServer()).get(`/api/registros/${creado.body.id}`).set('Authorization', `Bearer ${ana.token}`);
    expect(r.body.firma.integridadOk).toBe(false);
  });
});

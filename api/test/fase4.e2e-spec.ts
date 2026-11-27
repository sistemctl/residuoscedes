// Fase 4: analítica y reportes. Datos conocidos para verificar que las cuentas cuadran.
import type { INestApplication } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { CLAVE_ADMIN, crearUsuario, prepararApp, tokenDe } from './apoyo.js';

let app: INestApplication<App>;
let admin: string;
let ana: { id: number; token: string };
let luis: { id: number; token: string };
let consulta: { id: number; token: string };
let NO_APR: number;
let APR: number;
let BOLSA: number;
let CARTON: number;
let FIRMA: Buffer;

const binario = (res: request.Response, cb: (e: Error | null, b: Buffer) => void) => {
  const partes: Buffer[] = [];
  res.on('data', (c: Buffer) => partes.push(c));
  res.on('end', () => cb(null, Buffer.concat(partes)));
};

async function crear(token: string, lineas: [number, number, string, number][], extra: Record<string, unknown> = {}) {
  const datos = {
    uuid: randomUUID(),
    fechaRegistro: `${lineas[0][2]}T15:00:00.000Z`,
    detalles: lineas.map(([clasificacionId, recipienteId, fechaPesada, pesoKg]) => ({ clasificacionId, recipienteId, fechaPesada, pesoKg })),
    firma: 'nueva',
    ...extra,
  };
  const r = await request(app.getHttpServer()).post('/api/registros').set('Authorization', `Bearer ${token}`).field('datos', JSON.stringify(datos)).attach('firmaResponsable', FIRMA, { filename: 'f.png', contentType: 'image/png' });
  if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  return r.body as { id: number };
}

const get = (url: string, token = consulta.token) => request(app.getHttpServer()).get(url).set('Authorization', `Bearer ${token}`);

beforeAll(async () => {
  app = await prepararApp();
  admin = await tokenDe(app, 'admin', CLAVE_ADMIN);
  ana = await crearUsuario(app, admin, 'ana', 'responsable', 'Ana Pérez');
  luis = await crearUsuario(app, admin, 'luis', 'responsable', 'Luis Gómez');
  consulta = await crearUsuario(app, admin, 'consulta', 'consulta', 'Auditora');
  const cat = (await get('/api/catalogos', ana.token)).body;
  NO_APR = cat.clasificaciones.find((c: { tipo: string }) => c.tipo === 'no_aprovechable').id;
  APR = cat.clasificaciones.find((c: { tipo: string }) => c.tipo === 'aprovechable').id;
  BOLSA = cat.recipientes[0].id;
  CARTON = cat.recipientes[1].id;
  FIRMA = await sharp({ create: { width: 400, height: 140, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="140"><path d="M20 100 C 120 10, 220 130, 380 30" stroke="black" stroke-width="6" fill="none"/></svg>') }])
    .png()
    .toBuffer();

  await crear(ana.token, [[NO_APR, BOLSA, '2026-11-10', 10], [APR, CARTON, '2026-11-10', 5]]);
  await crear(ana.token, [[APR, CARTON, '2026-11-12', 20]]);
  await crear(luis.token, [[NO_APR, BOLSA, '2026-10-20', 8]]);
  // Estos dos NO deben contar: uno anulado y otro marcado como prueba.
  const anulado = await crear(ana.token, [[NO_APR, BOLSA, '2026-11-11', 100]]);
  await request(app.getHttpServer()).post(`/api/registros/${anulado.id}/anular`).set('Authorization', `Bearer ${admin}`).send({ motivo: 'Duplicado en pruebas' });
  await crear(admin, [[NO_APR, BOLSA, '2026-11-11', 50]], { esPrueba: true });
});

afterAll(async () => {
  await app?.close();
});

describe('Analítica', () => {
  it('calcula los indicadores del periodo sin anulados ni registros de prueba', async () => {
    const r = await get('/api/analitica/resumen?desde=2026-11-01&hasta=2026-11-30&agrupacion=dia');
    expect(r.status).toBe(200);
    expect(r.body.kpis).toMatchObject({ totalKg: 35, registros: 2, aprovechableKg: 25, noAprovechableKg: 10, peligrosoKg: 0, porcentajeAprovechamiento: 71.4, promedioPorRegistroKg: 17.5 });
    // Periodo anterior de igual largo (2 al 31 de octubre): 8 kg → +337,5 %
    expect(r.body.comparativo.kpis.totalKg).toBe(8);
    expect(r.body.comparativo.variacionTotalPct).toBe(337.5);
    // Serie diaria completa, con los días sin datos en cero
    expect(r.body.serie).toHaveLength(30);
    expect(r.body.serie.find((s: { periodo: string }) => s.periodo === '2026-11-10')).toMatchObject({ total: 15, aprovechable: 5, noAprovechable: 10 });
    expect(r.body.serie.find((s: { periodo: string }) => s.periodo === '2026-11-11').total).toBe(0);
    expect(r.body.porResponsable).toEqual([expect.objectContaining({ nombre: 'Ana Pérez', kg: 35, registros: 2 })]);
    expect(r.body.porClasificacion[0]).toMatchObject({ id: APR, kg: 25 });
    expect(r.body.anual.actual[9]).toBe(8); // octubre
    expect(r.body.anual.actual[10]).toBe(35); // noviembre
    expect(r.body.anual.actual[11]).toBeNull(); // diciembre aún no llega
  });

  it('aplica los filtros de clasificación, recipiente y responsable', async () => {
    const porClas = await get(`/api/analitica/resumen?desde=2026-10-01&hasta=2026-11-30&clasificacionId=${APR}`);
    expect(porClas.body.kpis.totalKg).toBe(25);
    const porRec = await get(`/api/analitica/resumen?desde=2026-10-01&hasta=2026-11-30&recipienteId=${BOLSA}`);
    expect(porRec.body.kpis.totalKg).toBe(18);
    const porResp = await get(`/api/analitica/resumen?desde=2026-10-01&hasta=2026-11-30&responsableId=${luis.id}`);
    expect(porResp.body.kpis).toMatchObject({ totalKg: 8, registros: 1 });
  });

  it('agrupa por semana y por mes, y rechaza rangos invertidos', async () => {
    const mes = await get('/api/analitica/resumen?desde=2026-10-01&hasta=2026-11-30&agrupacion=mes');
    expect(mes.body.serie.map((s: { periodo: string; total: number }) => [s.periodo, s.total])).toEqual([
      ['2026-10-01', 8],
      ['2026-11-01', 35],
    ]);
    const semana = await get('/api/analitica/resumen?desde=2026-11-09&hasta=2026-11-15&agrupacion=semana');
    expect(semana.body.serie).toEqual([expect.objectContaining({ periodo: '2026-11-09', total: 35 })]);
    expect((await get('/api/analitica/resumen?desde=2026-11-30&hasta=2026-11-01')).status).toBe(400);
  });

  it('consolida por mes y clasificación', async () => {
    const r = await get('/api/analitica/mensual?anio=2026');
    expect(r.body.total).toBe(43);
    expect(r.body.totalesMes[9]).toBe(8);
    expect(r.body.totalesMes[10]).toBe(35);
    expect(r.body.porcentajeMes[10]).toBe(71.4);
  });

  it('el perfil Responsable no accede a analítica ni reportes', async () => {
    expect((await get('/api/analitica/resumen', ana.token)).status).toBe(403);
    expect((await get('/api/reportes/consolidado.pdf', ana.token)).status).toBe(403);
    expect((await get('/api/analitica/resumen', admin)).status).toBe(200);
  });
});

describe('Reportes', () => {
  it('genera el Excel con resumen, detalle y consolidado mensual', async () => {
    const r = await get('/api/reportes/consolidado.xlsx?desde=2026-11-01&hasta=2026-11-30').buffer(true).parse(binario);
    expect(r.status).toBe(200);
    expect(r.headers['content-disposition']).toContain('.xlsx');
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(r.body as unknown as ExcelJS.Buffer);
    expect(libro.worksheets.map((h) => h.name)).toEqual(['Resumen', 'Detalle', 'Mensual 2026']);
    const detalle = libro.getWorksheet('Detalle')!;
    expect(detalle.rowCount).toBe(1 + 3 + 1); // encabezado + 3 líneas + total
    expect(detalle.getRow(2).getCell(5).value).toBe('Ana Pérez');
    expect(libro.getWorksheet('Resumen')!.getCell('B1').value).toBe('CLÍNICA CEDES');
  });

  it('genera el PDF consolidado (con firmas y fotos) y el mensual, y los audita', async () => {
    const pdf = await get('/api/reportes/consolidado.pdf?desde=2026-10-01&hasta=2026-11-30&firmas=true&fotos=true').buffer(true).parse(binario);
    expect(pdf.status).toBe(200);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const mensual = await get('/api/reportes/mensual.pdf?anio=2026').buffer(true).parse(binario);
    expect((mensual.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const xls = await get('/api/reportes/mensual.xlsx?anio=2026').buffer(true).parse(binario);
    expect(xls.status).toBe(200);
    const audit = await get('/api/auditoria?accion=reporte.pdf', admin);
    expect(audit.body.total).toBe(2);
  });
});

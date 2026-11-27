import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import ExcelJS from 'exceljs';
import { readFile } from 'node:fs/promises';
import { DataSource } from 'typeorm';
import { leerArchivo } from '../../common/archivos.js';
import { BORDE_TABLA, celdaEncabezado, disenoTabla, FILA_ALTERNA, fechaCorta, fechaHora, fondoPagina, generarPdf, kg, oscurecer, pct, piePagina, TENUE, TEXTO, type Nodo } from '../../common/pdf.js';
import { TipoResiduo } from '../../entities/index.js';
import type { Identidad } from '../identidad/identidad.defaults.js';
import { IdentidadService } from '../identidad/identidad.service.js';
import { numeroRegistro } from '../registros/registros.service.js';
import type { FiltrosAnaliticaDto, OpcionesReportePdfDto } from './analitica.dto.js';
import { AnaliticaService, type FiltrosNormalizados } from './analitica.service.js';

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const NOMBRE_TIPO: Record<TipoResiduo, string> = { aprovechable: 'Aprovechable', no_aprovechable: 'No aprovechable', peligroso: 'Peligroso' };
const MAX_FOTOS_ANEXO = 120;

interface RegistroReporte {
  id: number;
  consecutivo: number;
  fechaRegistro: Date;
  sede: string;
  responsable: string;
  cargo: string | null;
  kg: number;
  aprovechable: number;
  firmaRuta: string | null;
  creadoSinConexion: boolean;
}

/** Reportes en PDF y Excel. Los totales salen de consultas agregadas en la base de datos. */
@Injectable()
export class ReportesService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly analitica: AnaliticaService,
    private readonly identidad: IdentidadService,
  ) {}

  // ------------------------------------------------------------- consultas
  private whereDetalle(f: FiltrosNormalizados) {
    const c = ["r.estado = 'activo'", 'r.es_prueba = 0', 'd.fecha_pesada BETWEEN ? AND ?'];
    const p: unknown[] = [f.desde, f.hasta];
    if (f.sedeId) (c.push('r.sede_id = ?'), p.push(f.sedeId));
    if (f.clasificacionId) (c.push('d.clasificacion_id = ?'), p.push(f.clasificacionId));
    if (f.recipienteId) (c.push('d.recipiente_id = ?'), p.push(f.recipienteId));
    if (f.responsableId) (c.push('r.responsable_id = ?'), p.push(f.responsableId));
    return { sql: `WHERE ${c.join(' AND ')}`, params: p };
  }

  private async registros(f: FiltrosNormalizados): Promise<RegistroReporte[]> {
    const w = this.whereDetalle(f);
    const filas: Record<string, unknown>[] = await this.ds.query(
      `SELECT r.id, r.consecutivo, r.fecha_registro AS fechaRegistro, COALESCE(s.nombre, 'Sin especificar') AS sede,
              r.responsable_nombre AS responsable, r.responsable_cargo AS cargo, r.firma_ruta AS firmaRuta, r.creado_sin_conexion AS sinConexion,
              SUM(d.peso_kg) AS kg, COALESCE(SUM(CASE WHEN c.tipo = 'aprovechable' THEN d.peso_kg END), 0) AS aprovechable
         FROM registro_detalles d
         JOIN registros r ON r.id = d.registro_id
         JOIN clasificaciones c ON c.id = d.clasificacion_id
         LEFT JOIN sedes s ON s.id = r.sede_id
       ${w.sql}
       GROUP BY r.id, r.consecutivo, r.fecha_registro, s.nombre, r.responsable_nombre, r.responsable_cargo, r.firma_ruta, r.creado_sin_conexion
       ORDER BY r.consecutivo`,
      w.params,
    );
    return filas.map((x) => ({
      id: Number(x['id']),
      consecutivo: Number(x['consecutivo']),
      fechaRegistro: new Date(x['fechaRegistro'] as string),
      sede: String(x['sede']),
      responsable: String(x['responsable']),
      cargo: (x['cargo'] as string | null) ?? null,
      kg: Number(x['kg']),
      aprovechable: Number(x['aprovechable']),
      firmaRuta: (x['firmaRuta'] as string | null) ?? null,
      creadoSinConexion: !!Number(x['sinConexion']),
    }));
  }

  private async lineas(f: FiltrosNormalizados) {
    const w = this.whereDetalle(f);
    return this.ds.query(
      `SELECT r.consecutivo, r.fecha_registro AS fechaRegistro, DATE_FORMAT(d.fecha_pesada, '%Y-%m-%d') AS fechaPesada,
              COALESCE(s.nombre, 'Sin especificar') AS sede, r.responsable_nombre AS responsable, r.responsable_cargo AS cargo,
              c.nombre AS clasificacion, c.tipo, rc.nombre AS recipiente, d.peso_kg AS pesoKg, r.creado_sin_conexion AS sinConexion,
              r.receptor_nombre AS receptor, r.observaciones
         FROM registro_detalles d
         JOIN registros r ON r.id = d.registro_id
         JOIN clasificaciones c ON c.id = d.clasificacion_id
         JOIN recipientes rc ON rc.id = d.recipiente_id
         LEFT JOIN sedes s ON s.id = r.sede_id
       ${w.sql}
       ORDER BY r.consecutivo, d.orden`,
      w.params,
    ) as Promise<Record<string, unknown>[]>;
  }

  /** Descripción legible de los filtros aplicados (va en el encabezado del reporte). */
  private async describirFiltros(f: FiltrosNormalizados): Promise<string> {
    const nombre = async (tabla: string, id?: number) => (id ? ((await this.ds.query(`SELECT nombre FROM ${tabla} WHERE id = ?`, [id]))[0]?.nombre ?? `#${id}`) : null);
    const partes = [
      `Periodo: ${fechaCorta(f.desde)} a ${fechaCorta(f.hasta)}`,
      (await nombre('sedes', f.sedeId)) && `Sede/área: ${await nombre('sedes', f.sedeId)}`,
      (await nombre('clasificaciones', f.clasificacionId)) && `Clasificación: ${await nombre('clasificaciones', f.clasificacionId)}`,
      (await nombre('recipientes', f.recipienteId)) && `Recipiente: ${await nombre('recipientes', f.recipienteId)}`,
      (await nombre('usuarios', f.responsableId)) && `Responsable: ${await nombre('usuarios', f.responsableId)}`,
    ];
    return partes.filter(Boolean).join('  ·  ');
  }

  private async logo(tipo: 'principal' | 'secundario' | 'marcaAgua', id: Identidad): Promise<Buffer | null> {
    if (!id.logos[tipo]) return null;
    try {
      return await readFile(await this.identidad.rutaLogo(tipo));
    } catch {
      return null;
    }
  }

  // ----------------------------------------------------------------- Excel
  async excel(filtros: FiltrosAnaliticaDto, generadoPor: string): Promise<Buffer> {
    const f = this.analitica.normalizar(filtros);
    const [id, resumen, lineas, descripcion] = await Promise.all([this.identidad.obtener(), this.analitica.resumen(filtros), this.lineas(f), this.describirFiltros(f)]);
    const mensual = await this.analitica.mensualPorClasificacion(Number(f.hasta.slice(0, 4)), f.sedeId);
    const libro = new ExcelJS.Workbook();
    libro.creator = 'Control de Recolección de Materiales';
    libro.company = id.nombreEntidad;
    libro.created = new Date();
    const principal = id.colorPrincipal.replace('#', 'FF');
    const blanco = 'FFFFFFFF';
    const encabezado = (fila: ExcelJS.Row) => {
      fila.eachCell((c) => {
        c.font = { bold: true, color: { argb: blanco } };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: principal } };
        c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      });
      fila.height = 22;
    };
    const kgFmt = '#,##0.00';

    // Hoja Resumen
    const hr = libro.addWorksheet('Resumen', { views: [{ showGridLines: false }] });
    hr.columns = [{ width: 38 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 18 }];
    const logo = await this.logo('principal', id);
    if (logo) hr.addImage(libro.addImage({ buffer: logo as unknown as ExcelJS.Buffer, extension: 'png' }), { tl: { col: 0, row: 0 }, ext: { width: 64, height: 64 } });
    hr.getCell('B1').value = id.nombreEntidad;
    hr.getCell('B1').font = { bold: true, size: 14, color: { argb: principal } };
    hr.getCell('B2').value = id.subtitulo;
    hr.getCell('B3').value = 'Reporte de generación de residuos';
    hr.getCell('B3').font = { bold: true, size: 12 };
    hr.getCell('B4').value = descripcion;
    hr.getCell('B5').value = `Generado el ${fechaHora(new Date())} por ${generadoPor}. Excluye registros anulados y de prueba.`;
    hr.getCell('B5').font = { italic: true, color: { argb: 'FF64748B' } };
    hr.addRow([]);
    hr.addRow([]);
    const k = resumen.kpis;
    encabezado(hr.addRow(['Indicador', 'Valor']));
    for (const [n, v, fmt] of [
      ['Total generado (kg)', k.totalKg, kgFmt],
      ['Registros', k.registros, '0'],
      ['Aprovechables (kg)', k.aprovechableKg, kgFmt],
      ['No aprovechables (kg)', k.noAprovechableKg, kgFmt],
      ['Peligrosos (kg)', k.peligrosoKg, kgFmt],
      ['% de aprovechamiento', k.porcentajeAprovechamiento / 100, '0.0%'],
      ['Promedio diario (kg)', k.promedioDiarioKg, kgFmt],
      ['Promedio por registro (kg)', k.promedioPorRegistroKg, kgFmt],
    ] as const) {
      const fila = hr.addRow([n, v]);
      fila.getCell(2).numFmt = fmt;
    }
    const tabla = (titulo: string, columnas: string[], filas: (string | number)[][], formatos: (string | null)[]) => {
      hr.addRow([]);
      hr.addRow([titulo]).getCell(1).font = { bold: true, size: 12 };
      encabezado(hr.addRow(columnas));
      for (const f2 of filas) {
        const fila = hr.addRow(f2);
        formatos.forEach((fmt, i) => fmt && (fila.getCell(i + 1).numFmt = fmt));
      }
    };
    const total = k.totalKg || 1;
    tabla('Por clasificación', ['Clasificación', 'Tipo', 'Kg', '% del total', 'Registros'], resumen.porClasificacion.map((c) => [c.nombre, NOMBRE_TIPO[c.tipo], c.kg, c.kg / total, c.registros]), [null, null, kgFmt, '0.0%', '0']);
    tabla('Por color / recipiente', ['Recipiente', 'Kg', '% del total'], resumen.porRecipiente.map((c) => [c.nombre, c.kg, c.kg / total]), [null, kgFmt, '0.0%']);
    tabla('Por sede / área', ['Sede / área', 'Kg', '% aprovechamiento', 'Registros'], resumen.porSede.map((c) => [c.nombre, c.kg, c.porcentajeAprovechamiento / 100, c.registros]), [null, kgFmt, '0.0%', '0']);
    tabla('Por responsable', ['Responsable', 'Kg', '% aprovechamiento', 'Registros'], resumen.porResponsable.map((c) => [c.nombre, c.kg, c.porcentajeAprovechamiento / 100, c.registros]), [null, kgFmt, '0.0%', '0']);

    // Hoja Detalle (una fila por línea del talonario)
    const hd = libro.addWorksheet('Detalle', { views: [{ state: 'frozen', ySplit: 1 }] });
    hd.columns = [
      { header: 'Registro N°', key: 'n', width: 12 },
      { header: 'Fecha registro', key: 'fr', width: 20 },
      { header: 'Fecha pesada', key: 'fp', width: 14 },
      { header: 'Sede / área', key: 'sede', width: 22 },
      { header: 'Responsable', key: 'resp', width: 26 },
      { header: 'Cargo', key: 'cargo', width: 26 },
      { header: 'Clasificación', key: 'clas', width: 30 },
      { header: 'Tipo', key: 'tipo', width: 16 },
      { header: 'Color / recipiente', key: 'rec', width: 18 },
      { header: 'Peso kg', key: 'kg', width: 12, style: { numFmt: kgFmt } },
      { header: 'Recibe', key: 'recibe', width: 24 },
      { header: 'Sin conexión', key: 'sc', width: 12 },
      { header: 'Observaciones', key: 'obs', width: 40 },
    ];
    encabezado(hd.getRow(1));
    for (const l of lineas) {
      hd.addRow({
        n: numeroRegistro(Number(l['consecutivo'])),
        fr: new Date(l['fechaRegistro'] as string),
        fp: new Date(`${l['fechaPesada']}T12:00:00Z`),
        sede: l['sede'],
        resp: l['responsable'],
        cargo: l['cargo'] ?? '',
        clas: l['clasificacion'],
        tipo: NOMBRE_TIPO[l['tipo'] as TipoResiduo],
        rec: l['recipiente'],
        kg: Number(l['pesoKg']),
        recibe: l['receptor'] ?? '',
        sc: Number(l['sinConexion']) ? 'Sí' : 'No',
        obs: l['observaciones'] ?? '',
      });
    }
    hd.getColumn('fr').numFmt = 'dd/mm/yyyy hh:mm';
    hd.getColumn('fp').numFmt = 'dd/mm/yyyy';
    if (lineas.length) hd.autoFilter = { from: 'A1', to: `M${lineas.length + 1}` };
    const totalFila = hd.addRow({ n: 'TOTAL', kg: { formula: `SUM(J2:J${lineas.length + 1})`, result: k.totalKg } });
    totalFila.font = { bold: true };

    this.hojaMensual(libro, mensual, encabezado, kgFmt);
    return Buffer.from(await libro.xlsx.writeBuffer());
  }

  private hojaMensual(libro: ExcelJS.Workbook, m: Awaited<ReturnType<AnaliticaService['mensualPorClasificacion']>>, encabezado: (f: ExcelJS.Row) => void, kgFmt: string) {
    const h = libro.addWorksheet(`Mensual ${m.anio}`, { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] });
    h.columns = [{ width: 34 }, ...MESES.map(() => ({ width: 11 })), { width: 13 }];
    encabezado(h.addRow(['Clasificación', ...MESES, 'Total']));
    for (const c of m.clasificaciones) {
      const fila = h.addRow([c.nombre, ...c.meses, c.total]);
      for (let i = 2; i <= 14; i++) fila.getCell(i).numFmt = kgFmt;
    }
    const tot = h.addRow(['Total', ...m.totalesMes, m.total]);
    tot.font = { bold: true };
    for (let i = 2; i <= 14; i++) tot.getCell(i).numFmt = kgFmt;
    const por = h.addRow(['% de aprovechamiento', ...m.porcentajeMes.map((p) => (p === null ? null : p / 100)), m.porcentajeAprovechamiento / 100]);
    for (let i = 2; i <= 14; i++) por.getCell(i).numFmt = '0.0%';
  }

  async excelMensual(anio: number, sedeId: number | undefined): Promise<Buffer> {
    const [id, m] = await Promise.all([this.identidad.obtener(), this.analitica.mensualPorClasificacion(anio, sedeId)]);
    const libro = new ExcelJS.Workbook();
    libro.company = id.nombreEntidad;
    const principal = id.colorPrincipal.replace('#', 'FF');
    this.hojaMensual(
      libro,
      m,
      (fila) =>
        fila.eachCell((c) => {
          c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
          c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: principal } };
          c.alignment = { horizontal: 'center' };
        }),
      '#,##0.00',
    );
    return Buffer.from(await libro.xlsx.writeBuffer());
  }

  // ------------------------------------------------------------------- PDF
  private async encabezadoPdf(id: Identidad, titulo: string, recuadro: { etiqueta: string; valor: string }, imagenes: Record<string, Buffer>, ancho: number) {
    const [logo, logo2, marca] = await Promise.all([this.logo('principal', id), this.logo('secundario', id), this.logo('marcaAgua', id)]);
    if (logo) imagenes['principal'] = logo;
    if (logo2) imagenes['secundario'] = logo2;
    if (marca) imagenes['marcaAgua'] = marca;
    const acento = id.colorAcento;
    const nodo: Nodo[] = [
      {
        columns: [
          logo ? { image: 'principal', fit: [54, 54], width: 58 } : { text: '', width: 0 },
          {
            width: '*',
            margin: [6, 2, 0, 0],
            stack: [
              { text: id.nombreEntidad, bold: true, fontSize: 13, color: oscurecer(id.colorPrincipal) },
              id.subtitulo ? { text: id.subtitulo, bold: true, fontSize: 7, color: '#334155' } : '',
              { text: titulo, bold: true, fontSize: 12.5, color: id.colorPrincipal, margin: [0, 5, 0, 0] },
            ],
          },
          logo2 ? { image: 'secundario', fit: [80, 46], width: 'auto', margin: [0, 4, 8, 0] } : { text: '', width: 0 },
          {
            width: 'auto',
            table: { body: [[{ stack: [{ text: recuadro.etiqueta, fontSize: 6.5, bold: true }, { text: recuadro.valor, fontSize: 11, bold: true }], color: acento, alignment: 'center', fillColor: '#FEF5F5', margin: [10, 3, 10, 3] }]] },
            layout: { hLineColor: () => acento, vLineColor: () => acento },
          },
        ],
        columnGap: 4,
      },
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: ancho, y2: 0, lineWidth: 1.5, lineColor: acento }], margin: [0, 6, 0, 6] },
    ];
    return { nodo, hayMarca: !!marca };
  }

  private tablaSimple(principal: string, columnas: { titulo: string; ancho: string | number; derecha?: boolean }[], filas: (string | number)[][], totales?: (string | number)[]): Nodo {
    const cuerpo: Nodo[] = [columnas.map((c) => celdaEncabezado(c.titulo, principal))];
    filas.forEach((f, i) => cuerpo.push(f.map((v, j) => ({ text: String(v), fontSize: 8, alignment: columnas[j].derecha ? 'right' : 'left', fillColor: i % 2 ? FILA_ALTERNA : null, margin: [3, 3, 3, 3] }))));
    if (totales) cuerpo.push(totales.map((v, j) => ({ text: String(v), bold: true, fontSize: 8, alignment: columnas[j].derecha ? 'right' : 'left', margin: [3, 4, 3, 4] })));
    return { table: { headerRows: 1, widths: columnas.map((c) => c.ancho), body: cuerpo }, layout: disenoTabla, margin: [0, 0, 0, 10] };
  }

  async pdfConsolidado(opciones: OpcionesReportePdfDto, generadoPor: string): Promise<Buffer> {
    const f = this.analitica.normalizar(opciones);
    const [id, resumen, registros, descripcion] = await Promise.all([this.identidad.obtener(), this.analitica.resumen(opciones), this.registros(f), this.describirFiltros(f)]);
    const imagenes: Record<string, Buffer> = {};
    const p = id.colorPrincipal;
    const { nodo: encabezado, hayMarca } = await this.encabezadoPdf(id, 'REPORTE CONSOLIDADO DE GENERACIÓN DE RESIDUOS', { etiqueta: 'PERIODO', valor: `${fechaCorta(f.desde)} – ${fechaCorta(f.hasta)}` }, imagenes, 540);
    const k = resumen.kpis;
    const total = k.totalKg || 1;

    const caja = (etiqueta: string, valor: string, nota?: string) => ({
      table: { widths: ['*'], body: [[{ stack: [{ text: etiqueta.toUpperCase(), fontSize: 6.5, bold: true, color: TENUE }, { text: valor, fontSize: 13, bold: true, color: TEXTO }, nota ? { text: nota, fontSize: 6.5, color: TENUE } : ''], margin: [6, 5, 6, 5] }]] },
      layout: { hLineColor: () => BORDE_TABLA, vLineColor: () => BORDE_TABLA },
    });
    const varTxt = resumen.comparativo.variacionTotalPct === null ? 'sin datos del periodo anterior' : `${resumen.comparativo.variacionTotalPct > 0 ? '+' : ''}${pct(resumen.comparativo.variacionTotalPct)} vs periodo anterior`;
    const contenido: Nodo[] = [
      ...encabezado,
      { text: descripcion, fontSize: 8, color: '#475569', margin: [0, 0, 0, 2] },
      { text: 'Excluye registros anulados y de prueba. Los kg se cuentan por la fecha de cada pesada.', fontSize: 7, italics: true, color: TENUE, margin: [0, 0, 0, 8] },
      {
        columns: [caja('Total generado', `${kg(k.totalKg)} kg`, varTxt), caja('Registros', String(k.registros)), caja('Aprovechamiento', pct(k.porcentajeAprovechamiento), `${kg(k.aprovechableKg)} kg aprovechables`), caja('Promedio diario', `${kg(k.promedioDiarioKg)} kg`, `${kg(k.promedioPorRegistroKg)} kg por registro`)],
        columnGap: 6,
        margin: [0, 0, 0, 10],
      },
      { text: 'Por clasificación', bold: true, fontSize: 10, color: oscurecer(p), margin: [0, 0, 0, 4] },
      this.tablaSimple(
        p,
        [{ titulo: 'CLASIFICACIÓN', ancho: '*' }, { titulo: 'TIPO', ancho: 80 }, { titulo: 'KG', ancho: 70, derecha: true }, { titulo: '% DEL TOTAL', ancho: 60, derecha: true }, { titulo: 'REGISTROS', ancho: 55, derecha: true }],
        resumen.porClasificacion.map((c) => [c.nombre, NOMBRE_TIPO[c.tipo], kg(c.kg), pct(Math.round((c.kg / total) * 1000) / 10), c.registros]),
        ['Total', '', kg(k.totalKg), '100 %', k.registros],
      ),
      {
        columns: [
          { width: '*', stack: [{ text: 'Por color / recipiente', bold: true, fontSize: 10, color: oscurecer(p), margin: [0, 0, 0, 4] }, this.tablaSimple(p, [{ titulo: 'RECIPIENTE', ancho: '*' }, { titulo: 'KG', ancho: 60, derecha: true }], resumen.porRecipiente.map((c) => [c.nombre, kg(c.kg)]))] },
          { width: '*', stack: [{ text: 'Por sede / área', bold: true, fontSize: 10, color: oscurecer(p), margin: [0, 0, 0, 4] }, this.tablaSimple(p, [{ titulo: 'SEDE / ÁREA', ancho: '*' }, { titulo: 'KG', ancho: 60, derecha: true }, { titulo: '% APROV.', ancho: 45, derecha: true }], resumen.porSede.map((c) => [c.nombre, kg(c.kg), pct(c.porcentajeAprovechamiento)]))] },
        ],
        columnGap: 12,
      },
      { text: 'Por responsable', bold: true, fontSize: 10, color: oscurecer(p), margin: [0, 0, 0, 4] },
      this.tablaSimple(
        p,
        [{ titulo: 'RESPONSABLE', ancho: '*' }, { titulo: 'REGISTROS', ancho: 60, derecha: true }, { titulo: 'KG', ancho: 70, derecha: true }, { titulo: '% APROV.', ancho: 55, derecha: true }],
        resumen.porResponsable.map((c) => [c.nombre, c.registros, kg(c.kg), pct(c.porcentajeAprovechamiento)]),
      ),
    ];

    // Listado de registros (con firma del responsable si se pidió)
    if (opciones.firmas) for (const r of registros) if (r.firmaRuta) {
      const firma = await leerArchivo(r.firmaRuta);
      if (firma) imagenes[`firma${r.id}`] = firma;
    }
    const cuerpo: Nodo[] = [
      [celdaEncabezado('N°', p), celdaEncabezado('FECHA', p), celdaEncabezado('SEDE / ÁREA', p), celdaEncabezado('RESPONSABLE', p), celdaEncabezado('KG', p), celdaEncabezado('% APROV.', p), ...(opciones.firmas ? [celdaEncabezado('FIRMA', p)] : [])],
      ...registros.map((r, i) => {
        const fondo = i % 2 ? FILA_ALTERNA : null;
        return [
          { text: numeroRegistro(r.consecutivo) + (r.creadoSinConexion ? '*' : ''), fontSize: 8, bold: true, fillColor: fondo, margin: [2, 4, 2, 4] },
          { text: fechaHora(r.fechaRegistro), fontSize: 7.5, fillColor: fondo, margin: [2, 4, 2, 4] },
          { text: r.sede, fontSize: 7.5, fillColor: fondo, margin: [2, 4, 2, 4] },
          { text: [r.responsable, r.cargo ? { text: `\n${r.cargo}`, color: TENUE, fontSize: 6.5 } : ''], fontSize: 7.5, fillColor: fondo, margin: [2, 3, 2, 3] },
          { text: kg(r.kg), fontSize: 8, alignment: 'right', fillColor: fondo, margin: [2, 4, 2, 4] },
          { text: pct(r.kg ? Math.round((r.aprovechable / r.kg) * 1000) / 10 : 0), fontSize: 7.5, alignment: 'right', fillColor: fondo, margin: [2, 4, 2, 4] },
          ...(opciones.firmas ? [imagenes[`firma${r.id}`] ? { image: `firma${r.id}`, fit: [70, 20], alignment: 'center', fillColor: fondo, margin: [0, 1, 0, 1] } : { text: '', fillColor: fondo }] : []),
        ];
      }),
    ];
    contenido.push(
      { text: `Registros del periodo (${registros.length})`, bold: true, fontSize: 10, color: oscurecer(p), margin: [0, 4, 0, 4], pageBreak: registros.length > 8 ? 'before' : undefined },
      registros.length
        ? { table: { headerRows: 1, widths: [30, 88, '*', '*', 48, 40, ...(opciones.firmas ? [72] : [])], body: cuerpo, dontBreakRows: true }, layout: disenoTabla }
        : { text: 'No hay registros con estos filtros.', fontSize: 8, color: TENUE },
      registros.some((r) => r.creadoSinConexion) ? { text: '* Registro diligenciado sin conexión y sincronizado después.', fontSize: 6.5, color: TENUE, margin: [0, 3, 0, 0] } : '',
    );

    // Bloque de firmas del reporte
    const linea = { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 200, y2: 0, lineWidth: 0.8, lineColor: TEXTO }] };
    contenido.push({
      columns: [
        { width: '*', stack: [{ text: ' ', margin: [0, 30, 0, 0] }, linea, { text: 'ELABORADO POR', bold: true, fontSize: 7.5, margin: [0, 3, 0, 0] }, { text: generadoPor, fontSize: 8 }] },
        { width: '*', stack: [{ text: ' ', margin: [0, 30, 0, 0] }, linea, { text: 'REVISADO POR', bold: true, fontSize: 7.5, margin: [0, 3, 0, 0] }, { text: 'Nombre y cargo', fontSize: 8, color: TENUE }] },
      ],
      columnGap: 40,
      margin: [0, 24, 0, 0],
      unbreakable: true,
    });

    // Anexo de fotos (miniaturas), opcional
    if (opciones.fotos && registros.length) {
      const fotos: { registro: number; orden: number; ruta: string }[] = await this.ds.query(
        `SELECT r.consecutivo AS registro, f.orden, f.miniatura_ruta AS ruta FROM registro_fotos f JOIN registros r ON r.id = f.registro_id WHERE f.registro_id IN (${registros.map(() => '?').join(',')}) ORDER BY r.consecutivo, f.orden LIMIT ${MAX_FOTOS_ANEXO + 1}`,
        registros.map((r) => r.id),
      );
      const celdas: Nodo[] = [];
      for (const [i, foto] of fotos.slice(0, MAX_FOTOS_ANEXO).entries()) {
        const datos = await leerArchivo(foto.ruta);
        if (!datos) continue;
        imagenes[`foto${i}`] = datos;
        celdas.push({ stack: [{ image: `foto${i}`, fit: [125, 125], alignment: 'center' }, { text: `Registro N° ${numeroRegistro(Number(foto.registro))} · foto ${Number(foto.orden) + 1}`, fontSize: 6.5, color: TENUE, alignment: 'center', margin: [0, 2, 0, 8] }] });
      }
      if (celdas.length) {
        while (celdas.length % 4) celdas.push({ text: '' });
        const filas: Nodo[] = [];
        for (let i = 0; i < celdas.length; i += 4) filas.push(celdas.slice(i, i + 4));
        contenido.push(
          { text: 'Anexo fotográfico', bold: true, fontSize: 12, color: p, pageBreak: 'before', margin: [0, 0, 0, 2] },
          { text: fotos.length > MAX_FOTOS_ANEXO ? `Se muestran las primeras ${MAX_FOTOS_ANEXO} fotos del periodo.` : `${celdas.filter((c) => typeof c === 'object' && 'stack' in c).length} fotos de evidencia.`, fontSize: 7.5, color: TENUE, margin: [0, 0, 0, 8] },
          { table: { widths: ['*', '*', '*', '*'], body: filas, dontBreakRows: true }, layout: 'noBorders' },
        );
      }
    }

    return generarPdf({
      pageSize: 'LETTER',
      pageMargins: [36, 36, 36, 46],
      info: { title: `Reporte consolidado ${f.desde} a ${f.hasta}`, author: id.nombreEntidad, creator: 'Control de Recolección de Materiales' },
      defaultStyle: { font: 'Roboto', fontSize: 9, color: TEXTO },
      images: imagenes,
      background: fondoPagina(oscurecer(p), hayMarca),
      footer: piePagina(id.piePagina, `Generado el ${fechaHora(new Date())} por ${generadoPor}`),
      content: contenido,
    });
  }

  async pdfMensual(anio: number, sedeId: number | undefined, generadoPor: string): Promise<Buffer> {
    const [id, m] = await Promise.all([this.identidad.obtener(), this.analitica.mensualPorClasificacion(anio, sedeId)]);
    const sede = sedeId ? ((await this.ds.query('SELECT nombre FROM sedes WHERE id = ?', [sedeId]))[0]?.nombre ?? '') : 'Todas las sedes / áreas';
    const imagenes: Record<string, Buffer> = {};
    const p = id.colorPrincipal;
    const { nodo: encabezado, hayMarca } = await this.encabezadoPdf(id, 'CONSOLIDADO MENSUAL DE GENERACIÓN DE RESIDUOS POR CLASIFICACIÓN', { etiqueta: 'AÑO', valor: String(anio) }, imagenes, 712);
    const celda = (v: string, extra: Record<string, unknown> = {}) => ({ text: v, fontSize: 7, alignment: 'right', margin: [1, 3, 1, 3], ...extra });
    const cuerpo: Nodo[] = [
      [celdaEncabezado('CLASIFICACIÓN', p, 'left'), ...MESES.map((x) => celdaEncabezado(x.toUpperCase(), p)), celdaEncabezado('TOTAL KG', p)],
      ...m.clasificaciones.map((c, i) => [
        { text: [c.nombre, { text: `\n${NOMBRE_TIPO[c.tipo]}`, fontSize: 6, color: TENUE }], fontSize: 7.5, bold: true, fillColor: i % 2 ? FILA_ALTERNA : null, margin: [2, 3, 2, 3] },
        ...c.meses.map((v) => celda(v ? kg(v) : '–', { fillColor: i % 2 ? FILA_ALTERNA : null })),
        celda(kg(c.total), { bold: true, fillColor: i % 2 ? FILA_ALTERNA : null }),
      ]),
      [{ text: 'TOTAL', bold: true, fontSize: 7.5, margin: [2, 4, 2, 4] }, ...m.totalesMes.map((v) => celda(v ? kg(v) : '–', { bold: true })), celda(kg(m.total), { bold: true })],
      [{ text: '% APROVECHAMIENTO', bold: true, fontSize: 7, color: oscurecer(p), margin: [2, 4, 2, 4] }, ...m.porcentajeMes.map((v) => celda(pct(v), { color: oscurecer(p) })), celda(pct(m.porcentajeAprovechamiento), { bold: true, color: oscurecer(p) })],
    ];
    const linea = { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 200, y2: 0, lineWidth: 0.8, lineColor: TEXTO }] };
    return generarPdf({
      pageSize: 'LETTER',
      pageOrientation: 'landscape',
      pageMargins: [36, 36, 36, 46],
      info: { title: `Consolidado mensual ${anio}`, author: id.nombreEntidad, creator: 'Control de Recolección de Materiales' },
      defaultStyle: { font: 'Roboto', fontSize: 8, color: TEXTO },
      images: imagenes,
      background: fondoPagina(oscurecer(p), hayMarca),
      footer: piePagina(id.piePagina, `Generado el ${fechaHora(new Date())} por ${generadoPor}`),
      content: [
        ...encabezado,
        { text: `${sede}  ·  Kilogramos por mes según la fecha de cada pesada. Excluye registros anulados y de prueba.`, fontSize: 8, color: '#475569', margin: [0, 0, 0, 8] },
        m.clasificaciones.length
          ? { table: { headerRows: 1, widths: ['*', ...MESES.map(() => 40), 52], body: cuerpo }, layout: disenoTabla }
          : { text: `No hay pesadas registradas en ${anio}.`, color: TENUE },
        {
          columns: [
            { width: '*', stack: [{ text: ' ', margin: [0, 30, 0, 0] }, linea, { text: 'ELABORADO POR', bold: true, fontSize: 7.5, margin: [0, 3, 0, 0] }, { text: generadoPor, fontSize: 8 }] },
            { width: '*', stack: [{ text: ' ', margin: [0, 30, 0, 0] }, linea, { text: 'REVISADO POR', bold: true, fontSize: 7.5, margin: [0, 3, 0, 0] }, { text: 'Nombre y cargo', fontSize: 8, color: TENUE }] },
          ],
          columnGap: 60,
          margin: [0, 20, 0, 0],
          unbreakable: true,
        },
      ],
    });
  }
}

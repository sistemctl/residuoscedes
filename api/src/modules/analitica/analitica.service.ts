import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TipoResiduo } from '../../entities/index.js';
import type { Agrupacion, FiltrosAnaliticaDto } from './analitica.dto.js';

const DIA = 86_400_000;
const r2 = (n: unknown) => Math.round(Number(n ?? 0) * 100) / 100;

/** Fecha local (Colombia, UTC-5) en AAAA-MM-DD. */
export function hoyColombia(): string {
  return new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
}
const sumarDias = (iso: string, dias: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + dias * DIA).toISOString().slice(0, 10);
const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / DIA) + 1;

export interface Periodo {
  desde: string;
  hasta: string;
  dias: number;
}

export interface FiltrosNormalizados extends Periodo {
  sedeId?: number;
  clasificacionId?: number;
  recipienteId?: number;
  responsableId?: number;
  agrupacion: Agrupacion;
}

const EXPRESION_PERIODO: Record<Agrupacion, string> = {
  dia: "DATE_FORMAT(d.fecha_pesada, '%Y-%m-%d')",
  semana: "DATE_FORMAT(DATE_SUB(d.fecha_pesada, INTERVAL WEEKDAY(d.fecha_pesada) DAY), '%Y-%m-%d')",
  mes: "DATE_FORMAT(d.fecha_pesada, '%Y-%m-01')",
  anio: "DATE_FORMAT(d.fecha_pesada, '%Y-01-01')",
};

/** Columnas de suma por tipo de residuo (para SELECT). */
const SUMAS = `
  COALESCE(SUM(d.peso_kg), 0) AS total,
  COALESCE(SUM(CASE WHEN c.tipo = '${TipoResiduo.Aprovechable}' THEN d.peso_kg END), 0) AS aprovechable,
  COALESCE(SUM(CASE WHEN c.tipo = '${TipoResiduo.NoAprovechable}' THEN d.peso_kg END), 0) AS noAprovechable,
  COALESCE(SUM(CASE WHEN c.tipo = '${TipoResiduo.Peligroso}' THEN d.peso_kg END), 0) AS peligroso,
  COUNT(DISTINCT r.id) AS registros`;

const DESDE_TABLAS = `
  FROM registro_detalles d
  JOIN registros r ON r.id = d.registro_id
  JOIN clasificaciones c ON c.id = d.clasificacion_id`;

/**
 * Analítica de generación de residuos. Todo se calcula en la base de datos con consultas agregadas
 * (nunca en el navegador). Se cuentan los kg por la fecha de cada pesada (columna "Fecha" del talonario)
 * y se excluyen los registros anulados y los marcados como prueba.
 */
@Injectable()
export class AnaliticaService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  normalizar(f: FiltrosAnaliticaDto): FiltrosNormalizados {
    const hoy = hoyColombia();
    const hasta = f.hasta ?? hoy;
    const desde = f.desde ?? `${hasta.slice(0, 7)}-01`;
    if (desde > hasta) throw new BadRequestException('La fecha inicial no puede ser posterior a la final');
    const dias = diasEntre(desde, hasta);
    if (dias > 3700) throw new BadRequestException('El periodo máximo es de 10 años');
    const agrupacion = f.agrupacion ?? (dias <= 31 ? 'dia' : dias <= 120 ? 'semana' : dias <= 800 ? 'mes' : 'anio');
    return { desde, hasta, dias, agrupacion, sedeId: f.sedeId, clasificacionId: f.clasificacionId, recipienteId: f.recipienteId, responsableId: f.responsableId };
  }

  /** WHERE común con parámetros (consultas parametrizadas: nunca se concatenan valores). */
  private where(f: Omit<FiltrosNormalizados, 'agrupacion' | 'dias'>, extra?: { desde: string; hasta: string }) {
    const condiciones = ["r.estado = 'activo'", 'r.es_prueba = 0', 'd.fecha_pesada BETWEEN ? AND ?'];
    const params: unknown[] = [extra?.desde ?? f.desde, extra?.hasta ?? f.hasta];
    if (f.sedeId) (condiciones.push('r.sede_id = ?'), params.push(f.sedeId));
    if (f.clasificacionId) (condiciones.push('d.clasificacion_id = ?'), params.push(f.clasificacionId));
    if (f.recipienteId) (condiciones.push('d.recipiente_id = ?'), params.push(f.recipienteId));
    if (f.responsableId) (condiciones.push('r.responsable_id = ?'), params.push(f.responsableId));
    return { sql: `WHERE ${condiciones.join(' AND ')}`, params };
  }

  private async totales(f: FiltrosNormalizados, periodo: Periodo) {
    const w = this.where(f, periodo);
    const [fila] = await this.ds.query(`SELECT ${SUMAS} ${DESDE_TABLAS} ${w.sql}`, w.params);
    const total = r2(fila.total);
    const registros = Number(fila.registros);
    // El promedio diario usa los días transcurridos del periodo (no los futuros).
    const diasTranscurridos = Math.max(1, diasEntre(periodo.desde, periodo.hasta < hoyColombia() ? periodo.hasta : hoyColombia()));
    return {
      totalKg: total,
      registros,
      aprovechableKg: r2(fila.aprovechable),
      noAprovechableKg: r2(fila.noAprovechable),
      peligrosoKg: r2(fila.peligroso),
      porcentajeAprovechamiento: total ? Math.round((Number(fila.aprovechable) / total) * 1000) / 10 : 0,
      promedioDiarioKg: r2(total / diasTranscurridos),
      promedioPorRegistroKg: registros ? r2(total / registros) : 0,
    };
  }

  async resumen(filtros: FiltrosAnaliticaDto) {
    const f = this.normalizar(filtros);
    const anterior: Periodo = { desde: sumarDias(f.desde, -f.dias), hasta: sumarDias(f.desde, -1), dias: f.dias };
    const [kpis, kpisAnterior, serie, porClasificacion, porRecipiente, porSede, porResponsable, anual] = await Promise.all([
      this.totales(f, f),
      this.totales(f, anterior),
      this.serie(f),
      this.porClasificacion(f),
      this.porRecipiente(f),
      this.porSede(f),
      this.porResponsable(f),
      this.anioContraAnio(f),
    ]);
    const variacion = (actual: number, previo: number) => (previo ? Math.round(((actual - previo) / previo) * 1000) / 10 : null);
    return {
      periodo: { desde: f.desde, hasta: f.hasta, dias: f.dias, agrupacion: f.agrupacion },
      kpis,
      comparativo: {
        periodoAnterior: anterior,
        kpis: kpisAnterior,
        variacionTotalPct: variacion(kpis.totalKg, kpisAnterior.totalKg),
        variacionRegistrosPct: variacion(kpis.registros, kpisAnterior.registros),
        diferenciaAprovechamientoPts: kpisAnterior.totalKg ? Math.round((kpis.porcentajeAprovechamiento - kpisAnterior.porcentajeAprovechamiento) * 10) / 10 : null,
      },
      serie,
      porClasificacion,
      porRecipiente,
      porSede,
      porResponsable,
      anual,
    };
  }

  /** Serie de tiempo por tipo de residuo, con los periodos vacíos rellenados en cero. */
  private async serie(f: FiltrosNormalizados) {
    const w = this.where(f);
    const exp = EXPRESION_PERIODO[f.agrupacion];
    const filas: Record<string, unknown>[] = await this.ds.query(`SELECT ${exp} AS periodo, ${SUMAS} ${DESDE_TABLAS} ${w.sql} GROUP BY periodo ORDER BY periodo`, w.params);
    const porPeriodo = new Map(filas.map((x) => [String(x['periodo']), x]));
    const salida = [];
    for (const p of this.periodos(f)) {
      const x = porPeriodo.get(p);
      salida.push({
        periodo: p,
        total: r2(x?.['total']),
        aprovechable: r2(x?.['aprovechable']),
        noAprovechable: r2(x?.['noAprovechable']),
        peligroso: r2(x?.['peligroso']),
        registros: Number(x?.['registros'] ?? 0),
      });
    }
    return salida;
  }

  /** Inicio de cada periodo entre desde y hasta según la agrupación. */
  private periodos(f: FiltrosNormalizados): string[] {
    const lista: string[] = [];
    let actual: string;
    if (f.agrupacion === 'dia') actual = f.desde;
    else if (f.agrupacion === 'semana') {
      const dow = (new Date(`${f.desde}T00:00:00Z`).getUTCDay() + 6) % 7; // lunes = 0
      actual = sumarDias(f.desde, -dow);
    } else if (f.agrupacion === 'mes') actual = `${f.desde.slice(0, 7)}-01`;
    else actual = `${f.desde.slice(0, 4)}-01-01`;
    while (actual <= f.hasta && lista.length < 2000) {
      lista.push(actual);
      if (f.agrupacion === 'dia') actual = sumarDias(actual, 1);
      else if (f.agrupacion === 'semana') actual = sumarDias(actual, 7);
      else if (f.agrupacion === 'mes') {
        const [a, m] = actual.split('-').map(Number);
        actual = m === 12 ? `${a + 1}-01-01` : `${a}-${String(m + 1).padStart(2, '0')}-01`;
      } else actual = `${Number(actual.slice(0, 4)) + 1}-01-01`;
    }
    return lista;
  }

  private async porClasificacion(f: FiltrosNormalizados) {
    const w = this.where(f);
    const filas: Record<string, unknown>[] = await this.ds.query(
      `SELECT c.id, c.nombre, c.tipo, c.orden, COALESCE(SUM(d.peso_kg), 0) AS kg, COUNT(DISTINCT r.id) AS registros ${DESDE_TABLAS} ${w.sql} GROUP BY c.id, c.nombre, c.tipo, c.orden ORDER BY kg DESC`,
      w.params,
    );
    return filas.map((x) => ({ id: Number(x['id']), nombre: String(x['nombre']), tipo: x['tipo'] as TipoResiduo, kg: r2(x['kg']), registros: Number(x['registros']) }));
  }

  private async porRecipiente(f: FiltrosNormalizados) {
    const w = this.where(f);
    const filas: Record<string, unknown>[] = await this.ds.query(
      `SELECT rc.id, rc.nombre, rc.color_fondo AS colorFondo, rc.color_borde AS colorBorde, COALESCE(SUM(d.peso_kg), 0) AS kg ${DESDE_TABLAS} JOIN recipientes rc ON rc.id = d.recipiente_id ${w.sql} GROUP BY rc.id, rc.nombre, rc.color_fondo, rc.color_borde ORDER BY kg DESC`,
      w.params,
    );
    return filas.map((x) => ({ id: Number(x['id']), nombre: String(x['nombre']), colorFondo: x['colorFondo'], colorBorde: x['colorBorde'], kg: r2(x['kg']) }));
  }

  private async porSede(f: FiltrosNormalizados) {
    const w = this.where(f);
    const filas: Record<string, unknown>[] = await this.ds.query(
      `SELECT s.id, COALESCE(s.nombre, 'Sin especificar') AS nombre, ${SUMAS} ${DESDE_TABLAS} LEFT JOIN sedes s ON s.id = r.sede_id ${w.sql} GROUP BY s.id, s.nombre ORDER BY total DESC`,
      w.params,
    );
    return filas.map((x) => this.fila(x));
  }

  private async porResponsable(f: FiltrosNormalizados) {
    const w = this.where(f);
    const filas: Record<string, unknown>[] = await this.ds.query(
      `SELECT u.id, u.nombre, ${SUMAS} ${DESDE_TABLAS} JOIN usuarios u ON u.id = r.responsable_id ${w.sql} GROUP BY u.id, u.nombre ORDER BY total DESC`,
      w.params,
    );
    return filas.map((x) => this.fila(x));
  }

  private fila(x: Record<string, unknown>) {
    const total = r2(x['total']);
    return {
      id: x['id'] === null ? null : Number(x['id']),
      nombre: String(x['nombre']),
      kg: total,
      aprovechable: r2(x['aprovechable']),
      registros: Number(x['registros']),
      porcentajeAprovechamiento: total ? Math.round((Number(x['aprovechable']) / total) * 1000) / 10 : 0,
    };
  }

  /** Año del periodo contra el año anterior, mes a mes (mismos filtros, sin el rango de fechas). */
  private async anioContraAnio(f: FiltrosNormalizados) {
    const anio = Number(f.hasta.slice(0, 4));
    const w = this.where(f, { desde: `${anio - 1}-01-01`, hasta: `${anio}-12-31` });
    const filas: Record<string, unknown>[] = await this.ds.query(
      `SELECT YEAR(d.fecha_pesada) AS anio, MONTH(d.fecha_pesada) AS mes, COALESCE(SUM(d.peso_kg), 0) AS kg ${DESDE_TABLAS} ${w.sql} GROUP BY anio, mes`,
      w.params,
    );
    const mes = (a: number) => Array.from({ length: 12 }, (_, i) => r2(filas.find((x) => Number(x['anio']) === a && Number(x['mes']) === i + 1)?.['kg']));
    const mesActual = Number(hoyColombia().slice(0, 4)) === anio ? Number(hoyColombia().slice(5, 7)) : 12;
    return { anio, actual: mes(anio).map((v, i) => (i < mesActual ? v : null)), anterior: mes(anio - 1) };
  }

  /** Consolidado mensual por clasificación de un año (soporte para el plan de gestión de residuos). */
  async mensualPorClasificacion(anio: number, sedeId?: number) {
    const w = this.where({ desde: `${anio}-01-01`, hasta: `${anio}-12-31`, sedeId });
    const [filas, clasificaciones]: [Record<string, unknown>[], Record<string, unknown>[]] = await Promise.all([
      this.ds.query(`SELECT c.id, MONTH(d.fecha_pesada) AS mes, COALESCE(SUM(d.peso_kg), 0) AS kg ${DESDE_TABLAS} ${w.sql} GROUP BY c.id, mes`, w.params),
      this.ds.query('SELECT id, nombre, tipo FROM clasificaciones ORDER BY orden, nombre'),
    ]);
    const conDatos = new Set(filas.map((x) => Number(x['id'])));
    const lineas = clasificaciones
      .filter((c) => conDatos.has(Number(c['id'])))
      .map((c) => {
        const meses = Array.from({ length: 12 }, (_, i) => r2(filas.find((x) => Number(x['id']) === Number(c['id']) && Number(x['mes']) === i + 1)?.['kg']));
        return { id: Number(c['id']), nombre: String(c['nombre']), tipo: c['tipo'] as TipoResiduo, meses, total: r2(meses.reduce((s, v) => s + v, 0)) };
      });
    const totalesMes = Array.from({ length: 12 }, (_, i) => r2(lineas.reduce((s, l) => s + l.meses[i], 0)));
    const aprovechableMes = Array.from({ length: 12 }, (_, i) => r2(lineas.filter((l) => l.tipo === TipoResiduo.Aprovechable).reduce((s, l) => s + l.meses[i], 0)));
    const total = r2(totalesMes.reduce((s, v) => s + v, 0));
    const aprovechable = r2(aprovechableMes.reduce((s, v) => s + v, 0));
    return {
      anio,
      clasificaciones: lineas,
      totalesMes,
      porcentajeMes: totalesMes.map((t, i) => (t ? Math.round((aprovechableMes[i] / t) * 1000) / 10 : null)),
      total,
      porcentajeAprovechamiento: total ? Math.round((aprovechable / total) * 1000) / 10 : 0,
    };
  }

  /** Opciones para los filtros: responsables con registros y años con datos. */
  async opciones() {
    const [responsables, anios] = await Promise.all([
      this.ds.query("SELECT DISTINCT u.id, u.nombre FROM registros r JOIN usuarios u ON u.id = r.responsable_id WHERE r.es_prueba = 0 ORDER BY u.nombre"),
      this.ds.query('SELECT DISTINCT YEAR(fecha_pesada) AS anio FROM registro_detalles ORDER BY anio DESC'),
    ]);
    const lista = (anios as { anio: number }[]).map((a) => Number(a.anio));
    const actual = Number(hoyColombia().slice(0, 4));
    return {
      responsables: (responsables as { id: number; nombre: string }[]).map((r) => ({ id: Number(r.id), nombre: r.nombre })),
      anios: lista.includes(actual) ? lista : [actual, ...lista],
    };
  }
}

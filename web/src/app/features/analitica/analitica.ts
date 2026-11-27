import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import type { ChartConfiguration, ScriptableContext } from 'chart.js';
import { firstValueFrom } from 'rxjs';
import { mensajeDeError } from '../../core/errores';
import type { TipoResiduo } from '../../core/modelos';
import { formatoKg as fmtKgCorto } from '../../core/utilidades';
import { ejeCompacto, etiquetasDeValor, formatoKg, Grafica, type TokensGrafica } from '../../shared/grafica';
import { Icono } from '../../shared/icono';
import { FiltrosAnalitica, FiltrosService } from './filtros';

type Agrupacion = 'dia' | 'semana' | 'mes' | 'anio';
interface Kpis {
  totalKg: number;
  registros: number;
  aprovechableKg: number;
  noAprovechableKg: number;
  peligrosoKg: number;
  porcentajeAprovechamiento: number;
  promedioDiarioKg: number;
  promedioPorRegistroKg: number;
}
interface FilaRanking {
  id: number | null;
  nombre: string;
  kg: number;
  aprovechable: number;
  registros: number;
  porcentajeAprovechamiento: number;
}
export interface Resumen {
  periodo: { desde: string; hasta: string; dias: number; agrupacion: Agrupacion };
  kpis: Kpis;
  comparativo: { periodoAnterior: { desde: string; hasta: string }; kpis: Kpis; variacionTotalPct: number | null; variacionRegistrosPct: number | null; diferenciaAprovechamientoPts: number | null };
  serie: { periodo: string; total: number; aprovechable: number; noAprovechable: number; peligroso: number; registros: number }[];
  porClasificacion: { id: number; nombre: string; tipo: TipoResiduo; kg: number; registros: number }[];
  porRecipiente: { id: number; nombre: string; colorFondo: string; colorBorde: string; kg: number }[];
  porSede: FilaRanking[];
  porResponsable: FilaRanking[];
  anual: { anio: number; actual: (number | null)[]; anterior: number[] };
}

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const NOMBRE_TIPO: Record<TipoResiduo, string> = { no_aprovechable: 'No aprovechables', aprovechable: 'Aprovechables', peligroso: 'Peligrosos' };
const CLAVE_SERIE: Record<TipoResiduo, 'noAprovechable' | 'aprovechable' | 'peligroso'> = { no_aprovechable: 'noAprovechable', aprovechable: 'aprovechable', peligroso: 'peligroso' };

function etiquetaPeriodo(p: string, a: Agrupacion) {
  const [y, m, d] = p.split('-').map(Number);
  if (a === 'anio') return String(y);
  if (a === 'mes') return `${MESES[m - 1]} ${y}`;
  return `${a === 'semana' ? 'Sem. ' : ''}${d} ${MESES[m - 1].toLowerCase()}`;
}

/** Recorta etiquetas largas del eje según el ancho de la pantalla (nunca se cortan por el borde). */
function recortar(texto: string) {
  const max = window.innerWidth < 600 ? 16 : window.innerWidth < 1100 ? 24 : 32;
  return texto.length > max ? `${texto.slice(0, max - 1).trimEnd()}…` : texto;
}

/** Ejes y rejilla discretos (hairline, sin guiones), según la guía de visualización. */
function ejes(t: TokensGrafica, horizontal = false) {
  const valor = { beginAtZero: true, grid: { color: t.rejilla, drawTicks: false }, border: { display: false }, ticks: { color: t.textoSuave, padding: 8, callback: (v: string | number) => ejeCompacto(Number(v)) } };
  const categoria = { grid: { display: false }, border: { color: t.eje }, ticks: { color: t.textoSuave, autoSkip: true, maxRotation: 0 } };
  return horizontal ? { x: valor, y: { ...categoria, ticks: { ...categoria.ticks, autoSkip: false } } } : { x: categoria, y: valor };
}

const tooltipKg = (t: TokensGrafica) => ({
  backgroundColor: t.superficie,
  titleColor: t.texto,
  bodyColor: t.texto,
  footerColor: t.texto,
  borderColor: t.eje,
  borderWidth: 1,
  padding: 10,
  boxPadding: 4,
  usePointStyle: true,
  callbacks: { label: (c: { dataset: { label?: string }; parsed: { x: number; y: number } }, ) => ` ${c.dataset.label ?? ''}: ${formatoKg(c.parsed.y ?? c.parsed.x)}` },
});

@Component({
  selector: 'app-analitica',
  imports: [FiltrosAnalitica, Grafica, Icono, DatePipe, DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './analitica.html',
  styleUrl: './analitica.scss',
})
export class Analitica {
  private readonly http = inject(HttpClient);
  protected readonly filtros = inject(FiltrosService);
  protected readonly datos = signal<Resumen | null>(null);
  protected readonly cargando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly agrupacion = signal<Agrupacion | null>(null);
  protected readonly tablas = signal<Record<string, boolean>>({});
  protected readonly fmt = fmtKgCorto;
  protected readonly nombreTipo = NOMBRE_TIPO;
  protected readonly meses = MESES;

  constructor() {
    effect(() => {
      const params = this.filtros.params();
      const agrupacion = this.agrupacion();
      untracked(() => void this.cargar(agrupacion ? params.set('agrupacion', agrupacion) : params));
    });
  }

  private async cargar(params: import('@angular/common/http').HttpParams) {
    this.cargando.set(true);
    this.error.set(null);
    try {
      this.datos.set(await firstValueFrom(this.http.get<Resumen>('/api/analitica/resumen', { params })));
    } catch (e) {
      this.error.set(mensajeDeError(e));
    } finally {
      this.cargando.set(false);
    }
  }

  protected alternarTabla(clave: string) {
    this.tablas.update((t) => ({ ...t, [clave]: !t[clave] }));
  }

  protected imprimir() {
    window.print();
  }

  // ------------------------------------------------------------ indicadores
  protected readonly composicion = computed(() => {
    const k = this.datos()?.kpis;
    if (!k?.totalKg) return [];
    return (['no_aprovechable', 'aprovechable', 'peligroso'] as TipoResiduo[])
      .map((tipo) => ({ tipo, kg: tipo === 'aprovechable' ? k.aprovechableKg : tipo === 'peligroso' ? k.peligrosoKg : k.noAprovechableKg }))
      .filter((s) => s.kg > 0)
      .map((s) => ({ ...s, pct: Math.round((s.kg / k.totalKg) * 1000) / 10 }));
  });

  /** Variación: sube/baja y si eso es bueno (más aprovechamiento) o malo (más residuos). */
  protected delta(valor: number | null, subirEsBueno: boolean, unidad = '%') {
    if (valor === null) return null;
    const signo = valor > 0 ? '+' : '';
    return { texto: `${signo}${valor.toLocaleString('es-CO', { maximumFractionDigits: 1 })}${unidad === '%' ? ' %' : ' pts'}`, bueno: valor === 0 ? null : valor > 0 === subirEsBueno, sube: valor > 0, igual: valor === 0 };
  }

  // ---------------------------------------------------------------- gráficas
  protected readonly hayPeligrosos = computed(() => (this.datos()?.kpis.peligrosoKg ?? 0) > 0);
  protected readonly tiposLeyenda = computed<TipoResiduo[]>(() => ['no_aprovechable', 'aprovechable', ...(this.hayPeligrosos() ? ['peligroso' as const] : [])]);

  protected readonly evolucion = computed(() => {
    const d = this.datos();
    const peligrosos = this.hayPeligrosos();
    return (t: TokensGrafica): ChartConfiguration => {
      const serie = d?.serie ?? [];
      const tipos: { clave: 'noAprovechable' | 'aprovechable' | 'peligroso'; nombre: string; color: string }[] = [
        { clave: 'noAprovechable', nombre: 'No aprovechables', color: t.noAprovechable },
        { clave: 'aprovechable', nombre: 'Aprovechables', color: t.aprovechable },
        ...(peligrosos ? [{ clave: 'peligroso' as const, nombre: 'Peligrosos', color: t.peligroso }] : []),
      ];
      // Esquinas redondeadas solo en el extremo superior de la pila (el segmento más alto con valor).
      const esTope = (ctx: ScriptableContext<'bar'>) => tipos.slice(ctx.datasetIndex + 1).every((x) => !serie[ctx.dataIndex]?.[x.clave]);
      return {
        type: 'bar',
        data: {
          labels: serie.map((s) => etiquetaPeriodo(s.periodo, d!.periodo.agrupacion)),
          datasets: tipos.map((x, i) => ({
            label: x.nombre,
            data: serie.map((s) => s[x.clave]),
            backgroundColor: x.color,
            maxBarThickness: 24,
            borderRadius: (ctx: ScriptableContext<'bar'>) => (esTope(ctx) ? { topLeft: 4, topRight: 4 } : 0),
            borderSkipped: false,
            // Separación de 2 px entre segmentos apilados, en el color de la superficie.
            borderColor: t.superficie,
            borderWidth: i === 0 ? 0 : { top: 0, bottom: 2, left: 0, right: 0 },
          })),
        },
        options: {
          interaction: { mode: 'index', intersect: false },
          scales: { x: { ...ejes(t).x, stacked: true }, y: { ...ejes(t).y, stacked: true } },
          plugins: {
            legend: { position: 'top', align: 'start', labels: { usePointStyle: true, pointStyle: 'rectRounded', color: t.texto, boxWidth: 10, padding: 14 } },
            tooltip: { ...tooltipKg(t), callbacks: { ...tooltipKg(t).callbacks, footer: (items) => `Total: ${formatoKg(items.reduce((s, i) => s + Number(i.parsed.y), 0))}` } },
          },
        },
      } as ChartConfiguration;
    };
  });

  private barrasHorizontales(etiquetas: string[], valores: number[], colores: string[] | null, t: TokensGrafica): ChartConfiguration {
    return {
      type: 'bar',
      data: { labels: etiquetas, datasets: [{ label: 'Kg', data: valores, backgroundColor: colores ?? t.unica, borderRadius: 4, borderSkipped: 'start', maxBarThickness: 20 }] },
      options: {
        indexAxis: 'y',
        layout: { padding: { right: 72 } },
        scales: { ...ejes(t, true), y: { ...ejes(t, true).y, ticks: { ...ejes(t, true).y.ticks, callback: (_v: unknown, i: number) => recortar(etiquetas[i]) } } },
        plugins: {
          legend: { display: false },
          // El nombre completo va en la información emergente (y en Ver tabla) cuando la etiqueta se recorta.
          tooltip: { ...tooltipKg(t), callbacks: { title: (items) => etiquetas[items[0]?.dataIndex ?? 0], label: (c) => ` ${formatoKg(Number(c.parsed.x))}` } },
          etiquetasDeValor: { activo: true, color: t.texto, formato: (n: number) => formatoKg(n) },
        },
      },
      plugins: [etiquetasDeValor],
    } as ChartConfiguration;
  }

  protected readonly graficaClasificacion = computed(() => {
    const filas = this.datos()?.porClasificacion ?? [];
    return (t: TokensGrafica) => {
      const color: Record<TipoResiduo, string> = { no_aprovechable: t.noAprovechable, aprovechable: t.aprovechable, peligroso: t.peligroso };
      return this.barrasHorizontales(filas.map((f) => f.nombre), filas.map((f) => f.kg), filas.map((f) => color[f.tipo]), t);
    };
  });
  protected readonly graficaRecipiente = computed(() => {
    const filas = this.datos()?.porRecipiente ?? [];
    return (t: TokensGrafica) => this.barrasHorizontales(filas.map((f) => f.nombre), filas.map((f) => f.kg), null, t);
  });
  protected readonly graficaSede = computed(() => {
    const filas = (this.datos()?.porSede ?? []).slice(0, 10);
    return (t: TokensGrafica) => this.barrasHorizontales(filas.map((f) => f.nombre), filas.map((f) => f.kg), null, t);
  });
  protected readonly graficaResponsable = computed(() => {
    const filas = (this.datos()?.porResponsable ?? []).slice(0, 10);
    return (t: TokensGrafica) => this.barrasHorizontales(filas.map((f) => f.nombre), filas.map((f) => f.kg), null, t);
  });
  protected altoBarras(n: number) {
    return Math.max(120, n * 40 + 40);
  }

  protected readonly graficaAnual = computed(() => {
    const a = this.datos()?.anual;
    return (t: TokensGrafica): ChartConfiguration =>
      ({
        type: 'line',
        data: {
          labels: MESES,
          datasets: [
            { label: String(a?.anio ?? ''), data: a?.actual ?? [], borderColor: t.unica, backgroundColor: t.unica, borderWidth: 2, pointRadius: 4, pointBorderColor: t.superficie, pointBorderWidth: 2, pointHoverRadius: 6, spanGaps: false },
            { label: String((a?.anio ?? 0) - 1), data: a?.anterior ?? [], borderColor: t.anterior, backgroundColor: t.anterior, borderWidth: 2, pointRadius: 4, pointBorderColor: t.superficie, pointBorderWidth: 2, pointHoverRadius: 6 },
          ],
        },
        options: {
          interaction: { mode: 'index', intersect: false },
          scales: ejes(t),
          plugins: {
            legend: { position: 'top', align: 'start', labels: { usePointStyle: true, pointStyle: 'circle', color: t.texto, boxWidth: 8, padding: 14 } },
            tooltip: tooltipKg(t),
          },
        },
      }) as ChartConfiguration;
  });

  protected etiqueta(p: string) {
    return etiquetaPeriodo(p, this.datos()?.periodo.agrupacion ?? 'dia');
  }

  protected claveSerie(tipo: TipoResiduo) {
    return CLAVE_SERIE[tipo];
  }
}

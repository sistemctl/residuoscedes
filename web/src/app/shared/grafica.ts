import { afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, effect, ElementRef, inject, input, signal, untracked, viewChild } from '@angular/core';
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
  type ChartConfiguration,
  type Plugin,
} from 'chart.js';

Chart.register(BarController, BarElement, LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Legend);

/** Colores de la gráfica leídos de los tokens CSS (cambian con el tema claro/oscuro). */
export interface TokensGrafica {
  texto: string;
  textoSuave: string;
  rejilla: string;
  eje: string;
  superficie: string;
  noAprovechable: string;
  aprovechable: string;
  peligroso: string;
  unica: string;
  anterior: string;
}

function leerTokens(): TokensGrafica {
  const s = getComputedStyle(document.documentElement);
  const v = (n: string) => s.getPropertyValue(n).trim();
  // color-mix() no lo entiende el canvas: se resuelve pintándolo en un elemento.
  const resolver = (valor: string) => {
    if (!valor.startsWith('color-mix') && !valor.startsWith('var(')) return valor;
    const e = document.createElement('span');
    e.style.color = valor;
    document.body.appendChild(e);
    const c = getComputedStyle(e).color;
    e.remove();
    return c;
  };
  return {
    texto: v('--texto'),
    textoSuave: v('--texto-suave'),
    rejilla: v('--grafica-rejilla'),
    eje: v('--grafica-eje'),
    superficie: v('--grafica-superficie'),
    noAprovechable: v('--serie-no-aprovechable'),
    aprovechable: v('--serie-aprovechable'),
    peligroso: v('--serie-peligroso'),
    unica: resolver(v('--serie-unica')),
    anterior: v('--serie-anterior'),
  };
}

export const formatoKg = (n: number) => `${n.toLocaleString('es-CO', { maximumFractionDigits: 2 })} kg`;
/** Ticks de eje: números limpios, compactos desde 10.000 (10 mil). */
export const ejeCompacto = (n: number) => (Math.abs(n) >= 10_000 ? `${(n / 1000).toLocaleString('es-CO', { maximumFractionDigits: 1 })} mil` : n.toLocaleString('es-CO'));

/** Valor al final de cada barra (etiqueta directa, en tinta de texto, no del color de la serie). */
export const etiquetasDeValor: Plugin<'bar'> = {
  id: 'etiquetasDeValor',
  afterDatasetsDraw(chart, _args, opciones: { activo?: boolean; color?: string; formato?: (n: number) => string }) {
    if (!opciones?.activo) return;
    const { ctx } = chart;
    const horizontal = chart.options.indexAxis === 'y';
    ctx.save();
    ctx.font = '600 12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = opciones.color ?? '#333';
    chart.getDatasetMeta(0).data.forEach((barra, i) => {
      const valor = Number(chart.data.datasets[0].data[i] ?? 0);
      const texto = (opciones.formato ?? String)(valor);
      const { x, y } = barra.tooltipPosition(false);
      if (horizontal) {
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(texto, (x ?? 0) + 6, y ?? 0);
      } else {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(texto, x ?? 0, (y ?? 0) - 4);
      }
    });
    ctx.restore();
  },
};

const sinMovimiento = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Gráfica Chart.js. Recibe una función que arma la configuración con los colores del tema actual,
 * y se vuelve a dibujar cuando cambian los datos o el tema.
 */
@Component({
  selector: 'app-grafica',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="lienzo" [style.height.px]="alto()"><canvas #lienzo role="img" [attr.aria-label]="descripcion()"></canvas></div>`,
  styles: `
    .lienzo {
      position: relative;
      width: 100%;
    }
  `,
})
export class Grafica {
  readonly configuracion = input.required<(t: TokensGrafica) => ChartConfiguration>();
  readonly alto = input(280);
  /** Texto alternativo: qué muestra la gráfica (los datos completos están en "Ver tabla"). */
  readonly descripcion = input('');
  private readonly lienzo = viewChild.required<ElementRef<HTMLCanvasElement>>('lienzo');
  private grafica: Chart | null = null;
  private readonly tema = signal(0);
  private readonly lista = signal(false);

  constructor() {
    const destruir = inject(DestroyRef);
    afterNextRender(() => {
      this.lista.set(true);
      // Cambio de tema (botón de la app o del sistema): se vuelven a leer los colores.
      const observador = new MutationObserver(() => this.tema.update((n) => n + 1));
      observador.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] });
      const media = window.matchMedia('(prefers-color-scheme: dark)');
      const alCambiar = () => this.tema.update((n) => n + 1);
      media.addEventListener('change', alCambiar);
      destruir.onDestroy(() => {
        observador.disconnect();
        media.removeEventListener('change', alCambiar);
        this.grafica?.destroy();
      });
    });
    effect(() => {
      const armar = this.configuracion();
      this.tema();
      if (!this.lista()) return;
      untracked(() => this.dibujar(armar));
    });
  }

  private dibujar(armar: (t: TokensGrafica) => ChartConfiguration) {
    const t = leerTokens();
    const config = armar(t);
    Chart.defaults.font.family = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    Chart.defaults.color = t.textoSuave;
    config.options = { ...config.options, responsive: true, maintainAspectRatio: false, animation: sinMovimiento() ? false : { duration: 300 } };
    this.grafica?.destroy();
    this.grafica = new Chart(this.lienzo().nativeElement, config);
  }
}

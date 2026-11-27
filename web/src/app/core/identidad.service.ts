import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { almacen, CLAVES } from './almacen';
import type { Identidad } from './modelos';

export const NOMBRE_APP = 'Control de Recolección de Materiales';

const POR_DEFECTO: Identidad = {
  nombreEntidad: 'CLÍNICA CEDES',
  subtitulo: 'CENTRO DIAGNÓSTICO DE ESPECIALISTAS',
  tituloFormato: 'CUADRO DE REGISTRO DE PESO DE RESIDUOS',
  codigoFormato: '',
  versionFormato: '',
  piePagina: '',
  colorPrincipal: '#007933',
  colorAcento: '#D81D18',
  version: 0,
  logos: { principal: '/api/identidad/logos/principal', secundario: null, icono: '/api/identidad/logos/icono', marcaAgua: null },
  logosPersonalizados: { principal: false, secundario: false, icono: false, marcaAgua: false },
};

/** Luminancia relativa (WCAG) de un color #RRGGBB. */
function luminancia(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** Texto blanco o casi negro sobre el color principal, el que dé más contraste. */
export function textoSobre(hex: string) {
  const l = luminancia(hex);
  return (l + 0.05) / 0.05 > 1.05 / (l + 0.05) ? '#0b1a12' : '#ffffff';
}

/**
 * Identidad institucional: nombre, colores y logos configurados por el administrador.
 * Se lee de la API (sin recompilar) y se guarda en el dispositivo para el modo sin conexión.
 */
@Injectable({ providedIn: 'root' })
export class IdentidadService {
  private readonly http = inject(HttpClient);
  readonly identidad = signal<Identidad>(almacen.leer<Identidad>(CLAVES.identidad) ?? POR_DEFECTO);
  readonly nombre = computed(() => this.identidad().nombreEntidad);

  constructor() {
    this.aplicar(this.identidad());
  }

  async cargar() {
    try {
      this.establecer(await firstValueFrom(this.http.get<Identidad>('/api/identidad')));
    } catch {
      /* sin conexión: se usa la copia local */
    }
  }

  establecer(id: Identidad) {
    this.identidad.set(id);
    almacen.guardar(CLAVES.identidad, id);
    this.aplicar(id);
  }

  private aplicar(id: Identidad) {
    const raiz = document.documentElement.style;
    raiz.setProperty('--principal', id.colorPrincipal);
    raiz.setProperty('--acento', id.colorAcento);
    raiz.setProperty('--sobre-principal', textoSobre(id.colorPrincipal));
    document.title = `${NOMBRE_APP} · ${id.nombreEntidad}`;

    let icono = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!icono) {
      icono = document.createElement('link');
      icono.rel = 'icon';
      document.head.appendChild(icono);
    }
    if (id.logos.icono) {
      icono.type = 'image/png';
      icono.href = id.logos.icono;
    }
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', id.colorPrincipal);
  }
}

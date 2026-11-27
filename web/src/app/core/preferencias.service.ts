import { Injectable, signal } from '@angular/core';
import { almacen, CLAVES } from './almacen';

export type Tema = 'sistema' | 'claro' | 'oscuro';
export type ModoVidrio = 'auto' | 'on' | 'off';

/** Equipos con poca memoria o pocos núcleos: el desenfoque del vidrio es costoso, se apaga. */
function equipoModesto(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return (nav.deviceMemory ?? 8) <= 2 || (navigator.hardwareConcurrency ?? 8) <= 2;
}

@Injectable({ providedIn: 'root' })
export class PreferenciasService {
  readonly tema = signal<Tema>(almacen.leer<Tema>(CLAVES.tema) ?? 'sistema');
  readonly vidrio = signal<ModoVidrio>(almacen.leer<ModoVidrio>(CLAVES.vidrio) ?? 'auto');

  constructor() {
    this.aplicar();
  }

  cambiarTema(t: Tema) {
    this.tema.set(t);
    almacen.guardar(CLAVES.tema, t);
    this.aplicar();
  }

  cambiarVidrio(v: ModoVidrio) {
    this.vidrio.set(v);
    almacen.guardar(CLAVES.vidrio, v);
    this.aplicar();
  }

  private aplicar() {
    const html = document.documentElement;
    const t = this.tema();
    if (t === 'sistema') html.removeAttribute('data-theme');
    else html.setAttribute('data-theme', t === 'oscuro' ? 'dark' : 'light');

    const v = this.vidrio();
    const efectivo = v === 'auto' ? (equipoModesto() ? 'off' : null) : v;
    if (efectivo) html.setAttribute('data-vidrio', efectivo);
    else html.removeAttribute('data-vidrio');
  }
}

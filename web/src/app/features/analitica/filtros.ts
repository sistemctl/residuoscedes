import { HttpClient, HttpParams } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CatalogosService } from '../../core/catalogos.service';
import { hoyLocal } from '../../core/utilidades';
import { Icono } from '../../shared/icono';

export type Preset = 'mes' | 'mesAnterior' | 'dias30' | 'dias90' | 'anio' | 'anioAnterior' | 'personalizado';

export interface Filtros {
  preset: Preset;
  desde: string;
  hasta: string;
  sedeId: string;
  clasificacionId: string;
  recipienteId: string;
  responsableId: string;
}

const PRESETS: { id: Preset; nombre: string }[] = [
  { id: 'mes', nombre: 'Este mes' },
  { id: 'mesAnterior', nombre: 'Mes anterior' },
  { id: 'dias30', nombre: 'Últimos 30 días' },
  { id: 'dias90', nombre: 'Últimos 90 días' },
  { id: 'anio', nombre: 'Este año' },
  { id: 'anioAnterior', nombre: 'Año anterior' },
  { id: 'personalizado', nombre: 'Rango personalizado' },
];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function rangoDe(preset: Preset): { desde: string; hasta: string } {
  const hoy = new Date();
  const a = hoy.getFullYear();
  const m = hoy.getMonth();
  switch (preset) {
    case 'mesAnterior':
      return { desde: iso(new Date(a, m - 1, 1)), hasta: iso(new Date(a, m, 0)) };
    case 'dias30':
      return { desde: iso(new Date(a, m, hoy.getDate() - 29)), hasta: hoyLocal() };
    case 'dias90':
      return { desde: iso(new Date(a, m, hoy.getDate() - 89)), hasta: hoyLocal() };
    case 'anio':
      return { desde: `${a}-01-01`, hasta: hoyLocal() };
    case 'anioAnterior':
      return { desde: `${a - 1}-01-01`, hasta: `${a - 1}-12-31` };
    default:
      return { desde: iso(new Date(a, m, 1)), hasta: hoyLocal() };
  }
}

const CLAVE = 'cm.filtros-analitica';

/** Filtros compartidos entre Analítica y Reportes (se recuerdan durante la sesión del navegador). */
@Injectable({ providedIn: 'root' })
export class FiltrosService {
  private readonly http = inject(HttpClient);
  readonly filtros = signal<Filtros>(this.leer());
  readonly responsables = signal<{ id: number; nombre: string }[]>([]);
  readonly anios = signal<number[]>([new Date().getFullYear()]);
  readonly presets = PRESETS;
  readonly params = computed(() => {
    let p = new HttpParams();
    for (const [k, v] of Object.entries(this.filtros())) if (k !== 'preset' && v) p = p.set(k, v);
    return p;
  });
  readonly activos = computed(() => ['sedeId', 'clasificacionId', 'recipienteId', 'responsableId'].filter((k) => this.filtros()[k as keyof Filtros]).length);

  private leer(): Filtros {
    try {
      const g = JSON.parse(sessionStorage.getItem(CLAVE) ?? 'null') as Filtros | null;
      if (g) return g.preset === 'personalizado' ? g : { ...g, ...rangoDe(g.preset) };
    } catch {
      /* sin almacenamiento */
    }
    return { preset: 'mes', ...rangoDe('mes'), sedeId: '', clasificacionId: '', recipienteId: '', responsableId: '' };
  }

  cambiar(cambios: Partial<Filtros>) {
    const nuevo = { ...this.filtros(), ...cambios };
    if (cambios.preset && cambios.preset !== 'personalizado') Object.assign(nuevo, rangoDe(cambios.preset));
    if (cambios.desde || cambios.hasta) nuevo.preset = 'personalizado';
    this.filtros.set(nuevo);
    try {
      sessionStorage.setItem(CLAVE, JSON.stringify(nuevo));
    } catch {
      /* sin almacenamiento */
    }
  }

  limpiar() {
    this.cambiar({ sedeId: '', clasificacionId: '', recipienteId: '', responsableId: '' });
  }

  async cargarOpciones() {
    try {
      const o = await firstValueFrom(this.http.get<{ responsables: { id: number; nombre: string }[]; anios: number[] }>('/api/analitica/opciones'));
      this.responsables.set(o.responsables);
      this.anios.set(o.anios);
    } catch {
      /* se queda con lo que haya */
    }
  }
}

/** Barra de filtros globales: periodo, sede/área, clasificación, recipiente y responsable. */
@Component({
  selector: 'app-filtros-analitica',
  imports: [Icono],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="tarjeta barra" aria-label="Filtros">
      <div class="campo">
        <label for="f-periodo">Periodo</label>
        <select id="f-periodo" class="control" (change)="s.cambiar({ preset: $any($event.target).value })">
          @for (p of s.presets; track p.id) {
            <option [value]="p.id" [selected]="p.id === f().preset">{{ p.nombre }}</option>
          }
        </select>
      </div>
      <div class="campo">
        <label for="f-desde">Desde</label>
        <input id="f-desde" type="date" class="control" [value]="f().desde" [max]="f().hasta" (change)="$any($event.target).value && s.cambiar({ desde: $any($event.target).value })" />
      </div>
      <div class="campo">
        <label for="f-hasta">Hasta</label>
        <input id="f-hasta" type="date" class="control" [value]="f().hasta" [min]="f().desde" (change)="$any($event.target).value && s.cambiar({ hasta: $any($event.target).value })" />
      </div>
      <div class="campo">
        <label for="f-sede">Sede / área</label>
        <select id="f-sede" class="control" (change)="s.cambiar({ sedeId: $any($event.target).value })">
          <option value="" [selected]="!f().sedeId">Todas</option>
          @for (x of catalogos.sedes(); track x.id) {
            <option [value]="x.id" [selected]="'' + x.id === f().sedeId">{{ x.nombre }}</option>
          }
        </select>
      </div>
      <div class="campo">
        <label for="f-clas">Clasificación</label>
        <select id="f-clas" class="control" (change)="s.cambiar({ clasificacionId: $any($event.target).value })">
          <option value="" [selected]="!f().clasificacionId">Todas</option>
          @for (x of catalogos.clasificaciones(); track x.id) {
            <option [value]="x.id" [selected]="'' + x.id === f().clasificacionId">{{ x.nombre }}</option>
          }
        </select>
      </div>
      <div class="campo">
        <label for="f-rec">Color / recipiente</label>
        <select id="f-rec" class="control" (change)="s.cambiar({ recipienteId: $any($event.target).value })">
          <option value="" [selected]="!f().recipienteId">Todos</option>
          @for (x of catalogos.recipientes(); track x.id) {
            <option [value]="x.id" [selected]="'' + x.id === f().recipienteId">{{ x.nombre }}</option>
          }
        </select>
      </div>
      <div class="campo">
        <label for="f-resp">Responsable</label>
        <select id="f-resp" class="control" (change)="s.cambiar({ responsableId: $any($event.target).value })">
          <option value="" [selected]="!f().responsableId">Todos</option>
          @for (x of s.responsables(); track x.id) {
            <option [value]="x.id" [selected]="'' + x.id === f().responsableId">{{ x.nombre }}</option>
          }
        </select>
      </div>
      @if (s.activos()) {
        <button type="button" class="boton boton-fantasma limpiar" (click)="s.limpiar()"><app-icono nombre="restaurar" [tamano]="18" /> Quitar filtros ({{ s.activos() }})</button>
      }
    </section>
  `,
  styles: `
    .barra {
      display: grid;
      gap: 0.75rem;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 150px), 1fr));
      align-items: end;
    }
    .campo label {
      font-size: 0.8rem;
    }
    .control {
      min-height: 44px;
      padding-top: 0.45rem;
      padding-bottom: 0.45rem;
    }
    .limpiar {
      min-height: 44px;
    }
  `,
})
export class FiltrosAnalitica {
  protected readonly s = inject(FiltrosService);
  protected readonly catalogos = inject(CatalogosService);
  protected readonly f = this.s.filtros;

  constructor() {
    void this.catalogos.cargar();
    void this.s.cargarOpciones();
  }
}

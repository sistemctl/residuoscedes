import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { almacen } from './almacen';
import type { CatalogosCompletos } from './modelos';

const CLAVE = 'cm.catalogos';

/** Catálogos y parámetros del registro. Se guardan en el dispositivo (base para el modo sin conexión). */
@Injectable({ providedIn: 'root' })
export class CatalogosService {
  private readonly http = inject(HttpClient);
  readonly datos = signal<CatalogosCompletos | null>(almacen.leer<CatalogosCompletos>(CLAVE));
  readonly cargando = signal(false);

  readonly clasificaciones = computed(() => this.datos()?.clasificaciones ?? []);
  readonly recipientes = computed(() => this.datos()?.recipientes ?? []);
  readonly sedes = computed(() => this.datos()?.sedes ?? []);
  readonly parametros = computed(() => this.datos()?.parametrosRegistro ?? { maxFotos: 10, minutosEdicion: 1440, lineasPorDefecto: [] });

  /** Trae la versión del servidor; si no hay red, se queda con la copia local. */
  async cargar(): Promise<CatalogosCompletos | null> {
    this.cargando.set(true);
    try {
      const d = await firstValueFrom(this.http.get<CatalogosCompletos>('/api/catalogos'));
      this.datos.set(d);
      almacen.guardar(CLAVE, d);
    } catch {
      /* sin conexión: copia local */
    } finally {
      this.cargando.set(false);
    }
    return this.datos();
  }

  recipiente(id: number | null) {
    return this.recipientes().find((r) => r.id === id) ?? null;
  }

  clasificacion(id: number | null) {
    return this.clasificaciones().find((c) => c.id === id) ?? null;
  }
}

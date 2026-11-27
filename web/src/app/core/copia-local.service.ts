import { HttpClient } from '@angular/common/http';
import { effect, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { bdLocal } from './bd-local';
import { CatalogosService } from './catalogos.service';
import { ConexionService } from './conexion.service';
import { IdentidadService } from './identidad.service';
import { SesionService } from './sesion.service';

/**
 * Mantiene al día, sin que el usuario haga nada, lo necesario para registrar sin conexión:
 * catálogos, parámetros, identidad institucional y la firma registrada.
 */
@Injectable({ providedIn: 'root' })
export class CopiaLocalService {
  private readonly http = inject(HttpClient);
  private readonly sesion = inject(SesionService);
  private readonly conexion = inject(ConexionService);
  private readonly catalogos = inject(CatalogosService);
  private readonly identidad = inject(IdentidadService);
  readonly actualizadaEn = signal<Date | null>(null);

  constructor() {
    effect(() => {
      const u = this.sesion.usuario();
      if (u && !u.debeCambiarPassword && this.conexion.enLinea()) void this.actualizar();
    });
  }

  async actualizar(): Promise<boolean> {
    const u = this.sesion.usuario();
    if (!u) return false;
    try {
      await Promise.all([this.catalogos.cargar(), this.identidad.cargar()]);
      if (u.tieneFirma && u.perfil !== 'consulta') {
        const firma = await firstValueFrom(this.http.get('/api/mi-cuenta/firma', { responseType: 'blob' }));
        await bdLocal.recursos.put({ clave: `privado:firma-${u.id}`, blob: firma, actualizado: Date.now() });
      }
      // Pide al navegador no borrar estos datos aunque falte espacio (si lo permite).
      await navigator.storage?.persist?.().catch(() => false);
      this.actualizadaEn.set(new Date());
      return true;
    } catch {
      return false;
    }
  }
}

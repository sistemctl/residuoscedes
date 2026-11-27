import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AvisosService } from '../../core/avisos.service';
import { CatalogosService } from '../../core/catalogos.service';
import { mensajeDeError } from '../../core/errores';
import { abrirArchivo, formatoKg } from '../../core/utilidades';
import { Icono } from '../../shared/icono';
import type { Resumen } from '../analitica/analitica';
import { FiltrosAnalitica, FiltrosService } from '../analitica/filtros';

@Component({
  selector: 'app-reportes',
  imports: [FiltrosAnalitica, Icono, DatePipe, DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reportes.html',
  styleUrl: './reportes.scss',
})
export class Reportes {
  private readonly http = inject(HttpClient);
  private readonly avisos = inject(AvisosService);
  protected readonly filtros = inject(FiltrosService);
  protected readonly catalogos = inject(CatalogosService);
  protected readonly fmt = formatoKg;

  protected readonly resumen = signal<Resumen | null>(null);
  protected readonly conFirmas = signal(true);
  protected readonly conFotos = signal(false);
  protected readonly anio = signal(new Date().getFullYear());
  protected readonly sedeMensual = signal('');
  /** Qué descarga está en curso (para el indicador del botón). */
  protected readonly descargando = signal<string | null>(null);

  constructor() {
    effect(() => {
      const params = this.filtros.params();
      untracked(() =>
        firstValueFrom(this.http.get<Resumen>('/api/analitica/resumen', { params }))
          .then((r) => this.resumen.set(r))
          .catch(() => this.resumen.set(null)),
      );
    });
  }

  private async descargar(clave: string, url: string, nombre: string) {
    this.descargando.set(clave);
    try {
      await abrirArchivo(this.http, url, nombre);
      this.avisos.exito('Reporte generado.');
    } catch (e) {
      this.avisos.error(mensajeDeError(e, 'No se pudo generar el reporte.'));
    } finally {
      this.descargando.set(null);
    }
  }

  protected pdfConsolidado() {
    const f = this.filtros.filtros();
    const p = this.filtros.params().set('firmas', this.conFirmas()).set('fotos', this.conFotos());
    void this.descargar('pdf', `/api/reportes/consolidado.pdf?${p.toString()}`, `Reporte-residuos-${f.desde}-a-${f.hasta}.pdf`);
  }

  protected excelConsolidado() {
    const f = this.filtros.filtros();
    void this.descargar('excel', `/api/reportes/consolidado.xlsx?${this.filtros.params().toString()}`, `Reporte-residuos-${f.desde}-a-${f.hasta}.xlsx`);
  }

  protected mensual(formato: 'pdf' | 'xlsx') {
    const sede = this.sedeMensual() ? `&sedeId=${this.sedeMensual()}` : '';
    void this.descargar(`mensual-${formato}`, `/api/reportes/mensual.${formato}?anio=${this.anio()}${sede}`, `Consolidado-mensual-${this.anio()}.${formato}`);
  }
}

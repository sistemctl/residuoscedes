import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AvisosService } from '../../core/avisos.service';
import type { EstadoPendiente, Pendiente } from '../../core/bd-local';
import { ConexionService } from '../../core/conexion.service';
import { CopiaLocalService } from '../../core/copia-local.service';
import { SincronizacionService } from '../../core/sincronizacion.service';
import { formatoKg } from '../../core/utilidades';
import { Icono } from '../../shared/icono';

const ESTADOS: Record<EstadoPendiente, { texto: string; clase: string }> = {
  pendiente: { texto: 'En espera', clase: 'chip-neutro' },
  enviando: { texto: 'Enviando…', clase: '' },
  error: { texto: 'Reintentará', clase: 'chip-alerta' },
  rechazado: { texto: 'Requiere atención', clase: 'chip-error' },
};

@Component({
  selector: 'app-pendientes',
  imports: [DatePipe, Icono, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pendientes.html',
  styleUrl: './pendientes.scss',
})
export class Pendientes {
  private readonly avisos = inject(AvisosService);
  private readonly copiaLocal = inject(CopiaLocalService);
  protected readonly conexion = inject(ConexionService);
  protected readonly sync = inject(SincronizacionService);
  protected readonly estados = ESTADOS;
  protected readonly fmtKg = formatoKg;
  protected readonly preparando = signal(false);
  protected readonly preparadoEn = signal<Date | null>(null);
  protected readonly paraDescartar = signal<Pendiente | null>(null);
  protected readonly espacio = signal<{ usado: number; total: number } | null>(null);
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');

  constructor() {
    void this.sync.recargar();
    void this.medirEspacio();
  }

  protected async sincronizarAhora() {
    if (!(await this.conexion.verificar())) {
      this.avisos.info('Sigue sin conexión con el servidor. Se enviarán solos cuando vuelva.');
      return;
    }
    await this.sync.sincronizar(true);
    if (!this.sync.cantidad()) this.avisos.exito('Todo está enviado.');
  }

  /** Como en Cuidando La Guajira: actualizar la copia local antes de ir a una zona sin cobertura. */
  protected async preparar() {
    this.preparando.set(true);
    try {
      if (!(await this.conexion.verificar())) throw new Error('Necesita conexión para actualizar la copia local.');
      if (!(await this.copiaLocal.actualizar())) throw new Error('No se pudo actualizar la copia local.');
      this.preparadoEn.set(new Date());
      this.avisos.exito('Listo: catálogos, identidad y su firma quedaron guardados para trabajar sin conexión.');
      await this.medirEspacio();
    } catch (e) {
      this.avisos.error((e as Error).message || 'No se pudo actualizar la copia local.');
    } finally {
      this.preparando.set(false);
    }
  }

  protected pedirDescartar(p: Pendiente) {
    this.paraDescartar.set(p);
    this.dialogo().nativeElement.showModal();
  }

  protected async descartar() {
    const p = this.paraDescartar();
    if (!p) return;
    await this.sync.descartar(p.uuid);
    this.dialogo().nativeElement.close();
    this.avisos.info(`${p.numeroProvisional} descartado.`);
  }

  private async medirEspacio() {
    const e = await navigator.storage?.estimate?.().catch(() => null);
    if (e?.quota) this.espacio.set({ usado: e.usage ?? 0, total: e.quota });
  }

  protected mb(bytes: number) {
    return (bytes / 1024 / 1024).toLocaleString('es-CO', { maximumFractionDigits: 1 });
  }
}

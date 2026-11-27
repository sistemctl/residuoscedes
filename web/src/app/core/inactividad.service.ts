import { DestroyRef, effect, inject, Injectable, signal } from '@angular/core';
import { almacen, CLAVES } from './almacen';
import { SesionService } from './sesion.service';

const EVENTOS = ['pointerdown', 'keydown', 'scroll', 'touchstart', 'wheel'] as const;

/**
 * Cierre de sesión por inactividad (informe: 30 minutos, con aviso un minuto antes).
 * La última actividad se comparte entre pestañas por localStorage.
 */
@Injectable({ providedIn: 'root' })
export class InactividadService {
  private readonly sesion = inject(SesionService);
  /** Segundos que faltan para cerrar la sesión, cuando ya se está avisando; si no, null. */
  readonly avisoSegundos = signal<number | null>(null);

  private ultimaEscritura = 0;
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private readonly alActividad = () => this.registrarActividad();

  constructor() {
    effect(() => (this.sesion.autenticado() ? this.iniciar() : this.detener()));
    inject(DestroyRef).onDestroy(() => this.detener());
  }

  /** "Seguir trabajando" en el aviso. */
  continuar() {
    this.registrarActividad(true);
    this.avisoSegundos.set(null);
  }

  private iniciar() {
    if (this.temporizador) return;
    this.registrarActividad(true);
    EVENTOS.forEach((e) => window.addEventListener(e, this.alActividad, { passive: true }));
    this.temporizador = setInterval(() => this.revisar(), 1000);
  }

  private detener() {
    EVENTOS.forEach((e) => window.removeEventListener(e, this.alActividad));
    if (this.temporizador) clearInterval(this.temporizador);
    this.temporizador = null;
    this.avisoSegundos.set(null);
  }

  private registrarActividad(forzar = false) {
    // Con el aviso abierto, solo el botón "Seguir trabajando" cuenta como actividad.
    if (!forzar && this.avisoSegundos() !== null) return;
    const ahora = Date.now();
    if (!forzar && ahora - this.ultimaEscritura < 5000) return;
    this.ultimaEscritura = ahora;
    almacen.guardar(CLAVES.actividad, ahora);
  }

  private revisar() {
    const ultima = almacen.leer<number>(CLAVES.actividad) ?? Date.now();
    const limite = this.sesion.inactividadMin() * 60_000;
    const restante = Math.ceil((ultima + limite - Date.now()) / 1000);
    if (restante <= 0) {
      this.detener();
      void this.sesion.salir('inactividad');
    } else if (restante <= 60) {
      this.avisoSegundos.set(restante);
    } else if (this.avisoSegundos() !== null) {
      this.avisoSegundos.set(null); // otra pestaña registró actividad
    }
  }
}

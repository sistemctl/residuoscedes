import { computed, Injectable, signal } from '@angular/core';

/**
 * Estado de la conexión con el servidor. navigator.onLine no basta: puede haber Wi-Fi sin
 * llegar al servidor, así que además se consulta /api/salud.
 */
@Injectable({ providedIn: 'root' })
export class ConexionService {
  private readonly red = signal(navigator.onLine);
  private readonly servidorOk = signal(true);
  /** Hay red y el servidor responde. */
  readonly enLinea = computed(() => this.red() && this.servidorOk());
  private verificando: Promise<boolean> | null = null;
  private temporizador: ReturnType<typeof setInterval> | null = null;

  constructor() {
    window.addEventListener('online', () => {
      this.red.set(true);
      void this.verificar();
    });
    window.addEventListener('offline', () => this.red.set(false));
    // Mientras se crea que no hay servidor, se revisa cada 20 s para notar cuando vuelva.
    this.temporizador = setInterval(() => {
      if (!this.enLinea()) void this.verificar();
    }, 20_000);
    void this.verificar();
  }

  /** Comprueba si el servidor responde (una sola consulta aunque la pidan varios). */
  verificar(): Promise<boolean> {
    this.verificando ??= (async () => {
      try {
        const control = new AbortController();
        const espera = setTimeout(() => control.abort(), 5000);
        const r = await fetch('/api/salud', { cache: 'no-store', signal: control.signal });
        clearTimeout(espera);
        this.servidorOk.set(r.ok);
        if (r.ok) this.red.set(true);
      } catch {
        this.servidorOk.set(false);
      } finally {
        this.verificando = null;
      }
      return this.enLinea();
    })();
    return this.verificando;
  }

  /** Una solicitud falló por red (estado 0): se marca sin conexión hasta la próxima verificación. */
  marcarSinConexion() {
    this.servidorOk.set(false);
  }
}

import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { almacen } from './almacen';
import { AvisosService } from './avisos.service';
import { bdLocal, type Pendiente } from './bd-local';
import { ConexionService } from './conexion.service';
import { mensajeDeError } from './errores';
import type { RegistroDetalle } from './modelos';
import { SesionService } from './sesion.service';

/** Todo lo que hace falta para crear un registro (en línea o más tarde). */
export interface PaqueteRegistro {
  datos: Record<string, unknown> & { uuid: string; fechaRegistro: string };
  fotos: Blob[];
  firmaResponsable: Blob | null;
  firmaReceptor: Blob | null;
  resumen: Pendiente['resumen'];
}

export type ResultadoGuardado = { tipo: 'enviado'; registro: RegistroDetalle } | { tipo: 'pendiente'; pendiente: Pendiente; motivo: string };

const CLAVE_PROVISIONAL = 'cm.provisional';
const ESPERA_MAX = 10 * 60_000;

/** Errores que no se arreglan reintentando (datos inválidos, conflicto): necesitan atención. */
function esRechazoDefinitivo(e: unknown) {
  return e instanceof HttpErrorResponse && [400, 403, 404, 409, 413, 422].includes(e.status);
}
/** La solicitud no llegó o el servidor no pudo atenderla: se guarda y se reintenta. */
function esFalloDeRed(e: unknown) {
  return !(e instanceof HttpErrorResponse) || e.status === 0 || e.status === 408 || e.status === 429 || e.status >= 500;
}

/**
 * Cola de registros creados sin conexión (IndexedDB). Se envían solos al recuperar la conexión,
 * de uno en uno, con reintentos y espera creciente. El envío es idempotente (uuid).
 */
@Injectable({ providedIn: 'root' })
export class SincronizacionService {
  private readonly http = inject(HttpClient);
  private readonly sesion = inject(SesionService);
  private readonly conexion = inject(ConexionService);
  private readonly avisos = inject(AvisosService);

  /** Pendientes del usuario actual. */
  readonly pendientes = signal<Pendiente[]>([]);
  readonly cantidad = computed(() => this.pendientes().length);
  readonly conProblema = computed(() => this.pendientes().filter((p) => p.estado === 'rechazado').length);
  readonly sincronizando = signal(false);
  readonly ultimaSincronizacion = signal<Date | null>(null);
  private enCurso: Promise<void> | null = null;

  constructor() {
    // Al iniciar sesión o volver la conexión: cargar la cola y enviar lo pendiente.
    effect(() => {
      const u = this.sesion.usuario();
      const enLinea = this.conexion.enLinea();
      void this.recargar().then(() => {
        if (u && enLinea && !u.debeCambiarPassword) void this.sincronizar();
      });
    });
    // Revisión periódica por si quedaron reintentos programados.
    setInterval(() => {
      if (this.cantidad() && this.conexion.enLinea()) void this.sincronizar();
    }, 60_000);
  }

  async recargar() {
    const u = this.sesion.usuario();
    try {
      this.pendientes.set(u ? await bdLocal.pendientes.where('usuarioId').equals(u.id).sortBy('creadoEn') : []);
    } catch {
      this.pendientes.set([]); // IndexedDB no disponible (modo privado muy restrictivo)
    }
  }

  /** Envía el registro; si no hay conexión (o se cae en el intento) lo guarda en el dispositivo. */
  async guardar(paquete: PaqueteRegistro): Promise<ResultadoGuardado> {
    if (this.conexion.enLinea()) {
      try {
        return { tipo: 'enviado', registro: await this.enviar(paquete) };
      } catch (e) {
        if (!esFalloDeRed(e)) throw e;
        this.conexion.marcarSinConexion();
        return { tipo: 'pendiente', pendiente: await this.encolar(paquete), motivo: 'Se perdió la conexión al enviar.' };
      }
    }
    return { tipo: 'pendiente', pendiente: await this.encolar(paquete), motivo: 'No hay conexión con el servidor.' };
  }

  private enviar(p: PaqueteRegistro): Promise<RegistroDetalle> {
    const f = new FormData();
    f.append('datos', JSON.stringify(p.datos));
    p.fotos.forEach((b, i) => f.append('fotos', b, `foto-${i + 1}.jpg`));
    if (p.firmaResponsable) f.append('firmaResponsable', p.firmaResponsable, 'firma.png');
    if (p.firmaReceptor) f.append('firmaReceptor', p.firmaReceptor, 'firma-receptor.png');
    // Con mala señal un envío puede quedarse colgado: se corta y se reintenta (el uuid evita duplicados).
    return firstValueFrom(this.http.post<RegistroDetalle>('/api/registros', f).pipe(timeout(120_000)));
  }

  private async encolar(p: PaqueteRegistro): Promise<Pendiente> {
    const u = this.sesion.usuario();
    if (!u) throw new Error('Debe iniciar sesión');
    const n = (almacen.leer<number>(CLAVE_PROVISIONAL) ?? 0) + 1;
    almacen.guardar(CLAVE_PROVISIONAL, n);
    const pendiente: Pendiente = {
      uuid: p.datos.uuid,
      usuarioId: u.id,
      numeroProvisional: `P-${String(n).padStart(3, '0')}`,
      creadoEn: Date.now(),
      estado: 'pendiente',
      intentos: 0,
      ultimoError: null,
      proximoIntento: 0,
      datos: { ...p.datos, creadoSinConexion: true },
      fotos: p.fotos,
      firmaResponsable: p.firmaResponsable,
      firmaReceptor: p.firmaReceptor,
      resumen: p.resumen,
    };
    try {
      await bdLocal.pendientes.put(pendiente);
    } catch {
      throw new Error('No hay espacio en el dispositivo para guardar el registro. Libere espacio o conéctese a internet.');
    }
    await this.recargar();
    return pendiente;
  }

  /** Envía la cola. "forzar" ignora la espera entre reintentos (botón "Sincronizar ahora"). */
  sincronizar(forzar = false): Promise<void> {
    this.enCurso ??= this.procesar(forzar).finally(() => (this.enCurso = null));
    return this.enCurso;
  }

  private async procesar(forzar: boolean) {
    const u = this.sesion.usuario();
    if (!u) return;
    await this.recargar();
    const cola = this.pendientes().filter((p) => p.estado !== 'rechazado' && (forzar || p.proximoIntento <= Date.now()));
    if (!cola.length) return;
    if (!(await this.conexion.verificar())) return;

    this.sincronizando.set(true);
    let enviados = 0;
    try {
      for (const p of cola) {
        if (this.sesion.usuario()?.id !== p.usuarioId) break; // cambió la sesión
        await bdLocal.pendientes.update(p.uuid, { estado: 'enviando' });
        await this.recargar();
        try {
          const r = await this.enviar(p);
          await bdLocal.pendientes.delete(p.uuid);
          enviados++;
          this.avisos.exito(`${p.numeroProvisional} enviado: ahora es el Registro N° ${r.numero}.`);
        } catch (e) {
          const intentos = p.intentos + 1;
          if (esRechazoDefinitivo(e)) {
            await bdLocal.pendientes.update(p.uuid, { estado: 'rechazado', intentos, ultimoError: mensajeDeError(e) });
          } else {
            const espera = Math.min(15_000 * 2 ** (intentos - 1), ESPERA_MAX);
            await bdLocal.pendientes.update(p.uuid, { estado: 'error', intentos, ultimoError: mensajeDeError(e, 'No se pudo enviar. Se reintentará.'), proximoIntento: Date.now() + espera });
            if (esFalloDeRed(e)) {
              if (e instanceof HttpErrorResponse && e.status === 0) this.conexion.marcarSinConexion();
              break; // sin red: no tiene sentido seguir con el resto
            }
          }
        }
      }
    } finally {
      // Lo que quedó "enviando" por un corte se devuelve a la cola.
      await bdLocal.pendientes.where('estado').equals('enviando').modify({ estado: 'error' });
      await this.recargar();
      this.sincronizando.set(false);
      if (enviados) this.ultimaSincronizacion.set(new Date());
    }
  }

  async reintentar(uuid: string) {
    await bdLocal.pendientes.update(uuid, { estado: 'pendiente', proximoIntento: 0 });
    await this.recargar();
    await this.sincronizar(true);
  }

  async descartar(uuid: string) {
    await bdLocal.pendientes.delete(uuid);
    await this.recargar();
  }
}

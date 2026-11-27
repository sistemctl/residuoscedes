import { DatePipe, JsonPipe } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AvisosService } from '../../core/avisos.service';
import { mensajeDeError } from '../../core/errores';
import type { Pagina } from '../../core/modelos';
import { abrirArchivo } from '../../core/utilidades';
import { Icono } from '../../shared/icono';

interface EventoAuditoria {
  id: string;
  usuarioId: number | null;
  usuarioNombre: string | null;
  accion: string;
  entidad: string | null;
  entidadId: string | null;
  detalle: unknown;
  ip: string | null;
  dispositivo: string | null;
  fecha: string;
}

interface Respaldo {
  id: number;
  tipo: 'automatico' | 'manual';
  nombreArchivo: string;
  tamanoBytes: number;
  tablas: number;
  filas: number;
  duracionMs: number | null;
  exitoso: boolean;
  mensaje: string | null;
  creadoEn: string;
}

/** Nombres legibles de las acciones auditadas. */
export const ACCIONES: Record<string, string> = {
  ingreso: 'Ingreso',
  'ingreso.fallido': 'Ingreso fallido',
  salida: 'Cierre de sesión',
  'sesion.token_reutilizado': 'Sesión revocada (token reutilizado)',
  'usuario.crear': 'Usuario creado',
  'usuario.editar': 'Usuario editado',
  'usuario.restablecer_clave': 'Contraseña restablecida',
  'usuario.cambio_clave': 'Cambio de contraseña',
  'usuario.firma_registrar': 'Firma registrada',
  'usuario.firma_quitar': 'Firma quitada',
  'registro.crear': 'Registro creado',
  'registro.sincronizar': 'Registro sincronizado (sin conexión)',
  'registro.editar': 'Registro editado',
  'registro.anular': 'Registro anulado',
  'registro.pdf': 'PDF de registro',
  'reporte.pdf': 'Reporte PDF',
  'reporte.excel': 'Reporte Excel',
  'identidad.actualizar': 'Identidad: textos o colores',
  'identidad.logo_cambiar': 'Identidad: logo cambiado',
  'identidad.logo_restaurar': 'Identidad: logo restaurado',
  'catalogo.crear': 'Catálogo: elemento creado',
  'catalogo.editar': 'Catálogo: elemento editado',
  'configuracion.registro': 'Parámetros del registro',
  'respaldo.generar': 'Copia de seguridad generada',
  'respaldo.descargar': 'Copia de seguridad descargada',
  'respaldo.error': 'Copia de seguridad fallida',
};

const GRUPOS = [
  { valor: '', nombre: 'Todas las acciones' },
  { valor: 'ingreso', nombre: 'Ingresos exitosos' },
  { valor: 'ingreso.fallido', nombre: 'Ingresos fallidos' },
  { valor: 'registro.', nombre: 'Registros (crear, sincronizar, editar, anular, PDF)' },
  { valor: 'reporte.', nombre: 'Reportes descargados' },
  { valor: 'usuario.', nombre: 'Usuarios y contraseñas' },
  { valor: 'identidad.', nombre: 'Identidad institucional' },
  { valor: 'catalogo.', nombre: 'Catálogos' },
  { valor: 'configuracion.', nombre: 'Parámetros' },
  { valor: 'respaldo.', nombre: 'Copias de seguridad' },
];

@Component({
  selector: 'app-auditoria',
  imports: [DatePipe, JsonPipe, Icono],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './auditoria.html',
  styleUrl: './auditoria.scss',
})
export class AuditoriaPagina {
  private readonly http = inject(HttpClient);
  private readonly avisos = inject(AvisosService);
  protected readonly grupos = GRUPOS;
  protected readonly acciones = ACCIONES;

  // Respaldos
  protected readonly respaldos = signal<Respaldo[] | null>(null);
  protected readonly configuracion = signal<{ horaAutomatica: number | null; diasRetencion: number } | null>(null);
  protected readonly generando = signal(false);
  protected readonly descargando = signal<number | null>(null);
  protected readonly ultimo = computed(() => this.respaldos()?.find((r) => r.exitoso) ?? null);

  // Auditoría
  protected readonly filtro = signal({ desde: '', hasta: '', accion: '', usuarioId: '', texto: '' });
  protected readonly usuarios = signal<{ id: number; nombre: string }[]>([]);
  protected readonly eventos = signal<EventoAuditoria[]>([]);
  protected readonly total = signal(0);
  protected readonly pagina = signal(1);
  protected readonly cargando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly abierto = signal<string | null>(null);
  protected readonly paginas = computed(() => Math.max(1, Math.ceil(this.total() / 50)));
  private espera: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    void this.cargarRespaldos();
    void this.buscar();
    firstValueFrom(this.http.get<{ usuarios: { id: number; nombre: string }[] }>('/api/auditoria/opciones'))
      .then((o) => this.usuarios.set(o.usuarios))
      .catch(() => undefined);
  }

  // ---------------------------------------------------------------- respaldos
  protected async cargarRespaldos() {
    try {
      const r = await firstValueFrom(this.http.get<{ configuracion: { horaAutomatica: number | null; diasRetencion: number }; respaldos: Respaldo[] }>('/api/respaldos'));
      this.respaldos.set(r.respaldos);
      this.configuracion.set(r.configuracion);
    } catch (e) {
      this.avisos.error(mensajeDeError(e));
    }
  }

  protected async generar() {
    this.generando.set(true);
    try {
      const r = await firstValueFrom(this.http.post<Respaldo>('/api/respaldos', {}));
      this.avisos.exito(`Copia generada: ${this.tamano(r.tamanoBytes)}, ${r.filas.toLocaleString('es-CO')} filas.`);
      await Promise.all([this.cargarRespaldos(), this.buscar()]);
    } catch (e) {
      this.avisos.error(mensajeDeError(e, 'No se pudo generar la copia.'));
      await this.cargarRespaldos();
    } finally {
      this.generando.set(false);
    }
  }

  protected async descargar(r: Respaldo) {
    this.descargando.set(r.id);
    try {
      await abrirArchivo(this.http, `/api/respaldos/${r.id}/descargar`, r.nombreArchivo);
    } catch (e) {
      this.avisos.error(mensajeDeError(e));
    } finally {
      this.descargando.set(null);
    }
  }

  protected tamano(bytes: number) {
    return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toLocaleString('es-CO', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  // ---------------------------------------------------------------- auditoría
  protected cambiar(campo: 'desde' | 'hasta' | 'accion' | 'usuarioId' | 'texto', valor: string) {
    this.filtro.update((f) => ({ ...f, [campo]: valor }));
    if (this.espera) clearTimeout(this.espera);
    this.espera = setTimeout(() => this.buscar(), campo === 'texto' ? 400 : 0);
  }

  protected async buscar(pagina = 1) {
    this.cargando.set(true);
    this.error.set(null);
    let params = new HttpParams().set('pagina', pagina).set('tamano', 50);
    for (const [k, v] of Object.entries(this.filtro())) if (v) params = params.set(k, v);
    try {
      const r = await firstValueFrom(this.http.get<Pagina<EventoAuditoria>>('/api/auditoria', { params }));
      this.eventos.set(r.items);
      this.total.set(r.total);
      this.pagina.set(pagina);
    } catch (e) {
      this.error.set(mensajeDeError(e));
    } finally {
      this.cargando.set(false);
    }
  }

  protected nombreAccion(a: string) {
    return ACCIONES[a] ?? a;
  }

  protected claseAccion(a: string) {
    if (a.endsWith('fallido') || a.endsWith('error') || a.includes('reutilizado') || a.endsWith('anular')) return 'chip-error';
    if (a.startsWith('respaldo') || a.startsWith('reporte') || a.endsWith('pdf')) return 'chip-neutro';
    return '';
  }

  /** Navegador y sistema operativo, abreviados a partir del User-Agent. */
  protected dispositivo(ua: string | null) {
    if (!ua) return '';
    const so = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
    const nav = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /node|undici|supertest/i.test(ua) ? 'Sistema' : 'Otro';
    return [nav, so].filter(Boolean).join(' · ');
  }
}

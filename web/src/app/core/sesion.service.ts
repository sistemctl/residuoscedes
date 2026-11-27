import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { almacen, CLAVES } from './almacen';
import { bdLocal } from './bd-local';
import type { Perfil, RespuestaSesion, UsuarioPublico } from './modelos';

export type MotivoSalida = 'manual' | 'inactividad' | 'expirada';

interface DatosSesion {
  tokenAcceso: string;
  tokenRenovacion: string;
  accesoExpiraEn: string;
  sesionExpiraEn: string;
  inactividadMin: number;
  usuario: UsuarioPublico;
}

@Injectable({ providedIn: 'root' })
export class SesionService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  private datos: DatosSesion | null = almacen.leer<DatosSesion>(CLAVES.sesion);
  private renovando: Promise<string | null> | null = null;

  readonly usuario = signal<UsuarioPublico | null>(this.datos?.usuario ?? null);
  readonly autenticado = computed(() => this.usuario() !== null);
  readonly perfil = computed<Perfil | null>(() => this.usuario()?.perfil ?? null);
  readonly inactividadMin = signal(this.datos?.inactividadMin ?? 30);

  constructor() {
    // Varias pestañas: comparten la sesión. Si otra pestaña sale o renueva, esta se entera.
    window.addEventListener('storage', (e) => {
      if (e.key !== CLAVES.sesion) return;
      this.datos = almacen.leer<DatosSesion>(CLAVES.sesion);
      this.usuario.set(this.datos?.usuario ?? null);
      if (!this.datos) void this.router.navigate(['/ingresar']);
    });
  }

  async ingresar(usuario: string, clave: string): Promise<UsuarioPublico> {
    const r = await firstValueFrom(this.http.post<RespuestaSesion>('/api/auth/ingresar', { usuario, clave }));
    this.guardar(r);
    almacen.guardar(CLAVES.actividad, Date.now());
    return r.usuario;
  }

  /** Token de acceso vigente; lo renueva si está por vencer. */
  async tokenValido(): Promise<string | null> {
    if (!this.datos) return null;
    const restante = new Date(this.datos.accesoExpiraEn).getTime() - Date.now();
    if (restante > 30_000) return this.datos.tokenAcceso;
    return this.renovar();
  }

  /** Renovación única aunque varias solicitudes la pidan a la vez. */
  renovar(): Promise<string | null> {
    this.renovando ??= this.renovarAhora().finally(() => (this.renovando = null));
    return this.renovando;
  }

  private async renovarAhora(): Promise<string | null> {
    const actual = this.datos;
    if (!actual) return null;
    try {
      const r = await firstValueFrom(this.http.post<RespuestaSesion>('/api/auth/renovar', { tokenRenovacion: actual.tokenRenovacion }));
      this.guardar(r);
      return r.tokenAcceso;
    } catch (e) {
      // Otra pestaña pudo renovar primero (el token que teníamos ya se usó): tomar el suyo.
      const enAlmacen = almacen.leer<DatosSesion>(CLAVES.sesion);
      if (enAlmacen && enAlmacen.tokenRenovacion !== actual.tokenRenovacion) {
        this.datos = enAlmacen;
        this.usuario.set(enAlmacen.usuario);
        return enAlmacen.tokenAcceso;
      }
      const sinRed = (e as { status?: number }).status === 0;
      if (!sinRed) this.cerrarLocal('expirada');
      return null;
    }
  }

  async salir(motivo: MotivoSalida = 'manual') {
    const token = this.datos?.tokenAcceso;
    this.cerrarLocal(motivo);
    if (token) {
      // Se avisa al servidor para revocar la sesión; si no hay red, el token vence solo.
      fetch('/api/auth/salir', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, keepalive: true }).catch(() => undefined);
    }
  }

  /** Borra del dispositivo la sesión y los datos personales (informe, numeral 7.g). */
  cerrarLocal(motivo: MotivoSalida) {
    this.datos = null;
    almacen.borrar(CLAVES.sesion);
    almacen.borrar(CLAVES.actividad);
    // Copias locales de datos personales (firma). Los registros pendientes de envío se conservan.
    bdLocal.recursos.where('clave').startsWith('privado:').delete().catch(() => undefined);
    this.usuario.set(null);
    void this.router.navigate(['/ingresar'], { queryParams: motivo === 'manual' ? {} : { motivo } });
  }

  guardar(r: RespuestaSesion) {
    this.datos = {
      tokenAcceso: r.tokenAcceso,
      tokenRenovacion: r.tokenRenovacion,
      accesoExpiraEn: r.accesoExpiraEn,
      sesionExpiraEn: r.sesionExpiraEn,
      inactividadMin: r.inactividadMin,
      usuario: r.usuario,
    };
    almacen.guardar(CLAVES.sesion, this.datos);
    this.usuario.set(r.usuario);
    this.inactividadMin.set(r.inactividadMin);
  }

  actualizarUsuario(u: UsuarioPublico) {
    if (!this.datos) return;
    this.datos = { ...this.datos, usuario: u };
    almacen.guardar(CLAVES.sesion, this.datos);
    this.usuario.set(u);
  }

  tienePerfil(...perfiles: Perfil[]) {
    const p = this.perfil();
    return !!p && perfiles.includes(p);
  }
}

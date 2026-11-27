import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { SwUpdate } from '@angular/service-worker';
import { ConexionService } from '../core/conexion.service';
import { CopiaLocalService } from '../core/copia-local.service';
import { SincronizacionService } from '../core/sincronizacion.service';
import { filter, map } from 'rxjs';
import { IdentidadService, NOMBRE_APP } from '../core/identidad.service';
import { InactividadService } from '../core/inactividad.service';
import { menuPara, type OpcionMenu } from '../core/menu';
import { NOMBRE_PERFIL } from '../core/modelos';
import { PreferenciasService, type Tema } from '../core/preferencias.service';
import { SesionService } from '../core/sesion.service';
import { Icono } from '../shared/icono';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icono],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Shell {
  protected readonly sesion = inject(SesionService);
  protected readonly identidad = inject(IdentidadService);
  protected readonly inactividad = inject(InactividadService);
  protected readonly preferencias = inject(PreferenciasService);
  protected readonly conexion = inject(ConexionService);
  protected readonly sync = inject(SincronizacionService);
  // Se crea con el layout: guarda la copia local en cuanto hay sesión y conexión.
  private readonly copiaLocal = inject(CopiaLocalService);
  private readonly router = inject(Router);
  private readonly sw = inject(SwUpdate);
  /** Hay una versión nueva de la app descargada (Service Worker). */
  protected readonly actualizacion = signal(false);

  protected readonly nombreApp = NOMBRE_APP;
  protected readonly nombrePerfil = NOMBRE_PERFIL;
  protected readonly menuAbierto = signal(false);
  private readonly hoja = viewChild<ElementRef<HTMLDialogElement>>('hoja');
  private readonly aviso = viewChild<ElementRef<HTMLDialogElement>>('avisoInactividad');

  protected readonly opciones = computed(() => menuPara(this.sesion.perfil()));
  protected readonly grupos = computed(() => {
    const g = new Map<string, OpcionMenu[]>();
    for (const o of this.opciones()) g.set(o.grupo, [...(g.get(o.grupo) ?? []), o]);
    return [...g.entries()].map(([nombre, items]) => ({ nombre, items }));
  });
  /** Barra inferior del celular: hasta 4 accesos + "Menú". */
  protected readonly principales = computed(() => this.opciones().filter((o) => o.principal).slice(0, 4));
  protected readonly iniciales = computed(() =>
    (this.sesion.usuario()?.nombre ?? '?')
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0])
      .join('')
      .toUpperCase(),
  );

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );
  protected readonly tituloActual = computed(() => this.opciones().find((o) => this.url().startsWith(o.ruta))?.etiqueta ?? '');

  constructor() {
    void this.identidad.cargar();
    if (this.sw.isEnabled) {
      this.sw.versionUpdates.pipe(filter((e) => e.type === 'VERSION_READY')).subscribe(() => this.actualizacion.set(true));
    }
    effect(() => {
      const d = this.aviso()?.nativeElement;
      if (!d) return;
      if (this.inactividad.avisoSegundos() !== null && !d.open) d.showModal();
      if (this.inactividad.avisoSegundos() === null && d.open) d.close();
    });
    // Al navegar se cierra la hoja de menú del celular.
    effect(() => {
      this.url();
      this.cerrarMenu();
    });
  }

  protected abrirMenu() {
    this.hoja()?.nativeElement.showModal();
    this.menuAbierto.set(true);
  }

  protected cerrarMenu() {
    this.hoja()?.nativeElement.close();
    this.menuAbierto.set(false);
  }

  protected cambiarTema(t: Tema) {
    this.preferencias.cambiarTema(t);
  }

  protected salir() {
    const n = this.sync.cantidad();
    if (n && !confirm(`Tiene ${n} registro(s) sin enviar. Se conservarán en este dispositivo y se enviarán cuando vuelva a ingresar con su usuario. ¿Cerrar sesión?`)) return;
    void this.sesion.salir();
  }

  protected actualizar() {
    document.location.reload();
  }
}

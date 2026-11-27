import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AvisosService } from '../../core/avisos.service';
import { IdentidadService } from '../../core/identidad.service';
import { SesionService } from '../../core/sesion.service';
import { FormCambiarClave } from '../../shared/form-cambiar-clave';
import { Icono } from '../../shared/icono';

/** Cambio obligatorio en el primer ingreso o tras un restablecimiento por el administrador. */
@Component({
  selector: 'app-cambiar-clave',
  imports: [FormCambiarClave, Icono],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="contenedor">
      <section class="tarjeta panel" aria-labelledby="titulo">
        <header class="cabecera">
          @if (identidad.identidad().logos.principal; as logo) {
            <img [src]="logo" alt="" width="56" height="56" />
          }
          <div>
            <h1 id="titulo">Cree su contraseña</h1>
            <p class="tenue">Hola, {{ sesion.usuario()?.nombre }}. Por seguridad, cambie la contraseña que le asignaron antes de continuar.</p>
          </div>
        </header>
        <app-form-cambiar-clave (cambiada)="listo()" />
        <button type="button" class="boton boton-fantasma" (click)="sesion.salir()"><app-icono nombre="salir" /> Salir</button>
      </section>
    </main>
  `,
  styles: `
    .contenedor {
      min-height: 100dvh;
      display: grid;
      place-items: center;
      padding: 24px 16px;
    }
    .panel {
      width: min(520px, 100%);
      display: grid;
      gap: 1.25rem;
      border-radius: var(--radio-xl);
    }
    .cabecera {
      display: flex;
      gap: 1rem;
      align-items: flex-start;
    }
    .cabecera img {
      border-radius: 50%;
      background: #fff;
      object-fit: contain;
      flex-shrink: 0;
    }
    .cabecera p {
      margin: 0;
    }
    .boton-fantasma {
      justify-self: start;
    }
  `,
})
export class CambiarClavePagina {
  protected readonly sesion = inject(SesionService);
  protected readonly identidad = inject(IdentidadService);
  private readonly router = inject(Router);
  private readonly avisos = inject(AvisosService);

  protected listo() {
    this.avisos.exito('Contraseña actualizada. Ya puede usar el sistema.');
    void this.router.navigateByUrl('/inicio');
  }
}

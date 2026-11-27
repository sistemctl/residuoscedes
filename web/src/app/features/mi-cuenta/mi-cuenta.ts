import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { AvisosService } from '../../core/avisos.service';
import { NOMBRE_PERFIL } from '../../core/modelos';
import { PreferenciasService } from '../../core/preferencias.service';
import { SesionService } from '../../core/sesion.service';
import { FormCambiarClave } from '../../shared/form-cambiar-clave';
import { MiFirma } from './mi-firma';
import { Icono } from '../../shared/icono';

@Component({
  selector: 'app-mi-cuenta',
  imports: [FormCambiarClave, Icono, DatePipe, MiFirma],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="pagina">
      <header class="pagina-encabezado">
        <div>
          <h1>Mi cuenta</h1>
          <p class="tenue">Sus datos, contraseña y preferencias de este dispositivo.</p>
        </div>
      </header>

      <div class="columnas">
        <section class="tarjeta" aria-labelledby="t-datos">
          <h2 id="t-datos">Mis datos</h2>
          @if (sesion.usuario(); as u) {
            <dl class="datos">
              <dt>Nombre</dt>
              <dd>{{ u.nombre }}</dd>
              <dt>Usuario</dt>
              <dd>{{ u.usuario }}</dd>
              <dt>Cargo</dt>
              <dd>{{ u.cargo?.nombre ?? 'Sin cargo asignado' }}</dd>
              <dt>Perfil</dt>
              <dd><span class="chip">{{ nombrePerfil[u.perfil] }}</span></dd>
              @if (u.ultimoIngreso) {
                <dt>Último ingreso</dt>
                <dd>{{ u.ultimoIngreso | date: 'd MMM y, h:mm a' }}</dd>
              }
            </dl>
            <p class="ayuda">El nombre y el cargo aparecen en el pie de cada registro. Si hay un error, pídale al administrador que lo corrija.</p>
          }
        </section>

        <section class="tarjeta" aria-labelledby="t-firma">
          <h2 id="t-firma">Mi firma</h2>
          <app-mi-firma />
        </section>

        <section class="tarjeta" aria-labelledby="t-clave">
          <h2 id="t-clave">Cambiar contraseña</h2>
          <app-form-cambiar-clave (cambiada)="avisos.exito('Contraseña actualizada. Sus otras sesiones se cerraron.')" />
        </section>

        <section class="tarjeta" aria-labelledby="t-pref">
          <h2 id="t-pref">Apariencia</h2>
          <div class="campo">
            <span class="etiqueta" id="l-tema">Tema</span>
            <div class="segmentado" role="group" aria-labelledby="l-tema">
              <button type="button" [attr.aria-pressed]="pref.tema() === 'claro'" (click)="pref.cambiarTema('claro')"><app-icono nombre="sol" [tamano]="18" />Claro</button>
              <button type="button" [attr.aria-pressed]="pref.tema() === 'oscuro'" (click)="pref.cambiarTema('oscuro')"><app-icono nombre="luna" [tamano]="18" />Oscuro</button>
              <button type="button" [attr.aria-pressed]="pref.tema() === 'sistema'" (click)="pref.cambiarTema('sistema')"><app-icono nombre="monitor" [tamano]="18" />Automático</button>
            </div>
          </div>
          <div class="campo">
            <span class="etiqueta" id="l-vidrio">Efecto de vidrio (transparencias)</span>
            <div class="segmentado" role="group" aria-labelledby="l-vidrio">
              <button type="button" [attr.aria-pressed]="pref.vidrio() === 'auto'" (click)="pref.cambiarVidrio('auto')">Automático</button>
              <button type="button" [attr.aria-pressed]="pref.vidrio() === 'on'" (click)="pref.cambiarVidrio('on')">Activado</button>
              <button type="button" [attr.aria-pressed]="pref.vidrio() === 'off'" (click)="pref.cambiarVidrio('off')">Desactivado</button>
            </div>
            <span class="ayuda">Desactívelo si el celular se siente lento. En automático se apaga en equipos de gama baja.</span>
          </div>
        </section>
      </div>
    </div>
  `,
  styles: `
    .columnas {
      display: grid;
      gap: 1rem;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
      align-items: start;
    }
    .tarjeta {
      display: grid;
      gap: 1rem;
    }
    .tarjeta h2 {
      margin: 0;
    }
    .datos {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 0.5rem 1rem;
      margin: 0;
    }
    .datos dt {
      color: var(--texto-suave);
      font-size: 0.9rem;
    }
    .datos dd {
      margin: 0;
      font-weight: 600;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .segmentado {
      flex-wrap: wrap;
      border-radius: var(--radio);
    }
  `,
})
export class MiCuenta {
  protected readonly sesion = inject(SesionService);
  protected readonly pref = inject(PreferenciasService);
  protected readonly avisos = inject(AvisosService);
  protected readonly nombrePerfil = NOMBRE_PERFIL;
}

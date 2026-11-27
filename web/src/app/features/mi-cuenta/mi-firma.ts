import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AvisosService } from '../../core/avisos.service';
import { mensajeDeError } from '../../core/errores';
import type { UsuarioPublico } from '../../core/modelos';
import { SesionService } from '../../core/sesion.service';
import { FirmaPad } from '../../shared/firma-pad';
import { Icono } from '../../shared/icono';
import { ImagenApi } from '../../shared/imagen-api';

/** Firma registrada una vez y reutilizada en cada registro. */
@Component({
  selector: 'app-mi-firma',
  imports: [FirmaPad, Icono, ImagenApi],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (sesion.usuario()?.tieneFirma && !editando()) {
      <div class="firma-actual">
        <app-imagen-api [src]="'/api/mi-cuenta/firma?v=' + version()" alt="Mi firma registrada" ajuste="contain" [copiaLocal]="'privado:firma-' + sesion.usuario()?.id" />
      </div>
      <p class="ayuda">Se usa en cada registro cuando elige "Usar mi firma registrada".</p>
      <div class="acciones">
        <button type="button" class="boton boton-fantasma" (click)="quitar()" [disabled]="guardando()"><app-icono nombre="cerrar" /> Quitar</button>
        <button type="button" class="boton" (click)="editando.set(true)"><app-icono nombre="editar" /> Cambiar firma</button>
      </div>
    } @else {
      <app-firma-pad #pad etiqueta="Dibuje su firma con el dedo o el mouse" (cambio)="hayTrazo.set($event)" />
      <div class="acciones">
        <label class="boton boton-fantasma">
          <app-icono nombre="subir" /> Subir imagen
          <input type="file" class="oculto-visual" accept="image/png,image/jpeg" (change)="subir($event)" />
        </label>
        @if (sesion.usuario()?.tieneFirma) {
          <button type="button" class="boton" (click)="editando.set(false)">Cancelar</button>
        }
        <button type="button" class="boton boton-primario" (click)="guardarDibujo()" [disabled]="!hayTrazo() || guardando()">
          @if (guardando()) {
            <span class="cargando" aria-hidden="true"></span>
          } @else {
            <app-icono nombre="check" />
          }
          Guardar firma
        </button>
      </div>
      <p class="ayuda">Si sube una foto de su firma, use papel blanco y buena luz (PNG o JPG, máx. 2 MB).</p>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 0.75rem;
    }
    .firma-actual {
      height: 150px;
      padding: 0.75rem;
      border-radius: var(--radio);
      background: #fff;
      border: 1px solid var(--linea);
    }
    .firma-actual app-imagen-api {
      height: 100%;
    }
    .acciones label:focus-within {
      outline: 3px solid color-mix(in srgb, var(--principal) 70%, white);
    }
    .ayuda {
      margin: 0;
    }
  `,
})
export class MiFirma {
  private readonly http = inject(HttpClient);
  private readonly avisos = inject(AvisosService);
  protected readonly sesion = inject(SesionService);
  protected readonly editando = signal(false);
  protected readonly hayTrazo = signal(false);
  protected readonly guardando = signal(false);
  protected readonly version = signal(Date.now());
  private readonly pad = viewChild<FirmaPad>('pad');

  protected async guardarDibujo() {
    const png = await this.pad()?.aPng();
    if (!png) return;
    await this.enviar(png, 'firma.png');
  }

  protected async subir(evento: Event) {
    const input = evento.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) {
      this.avisos.error('La imagen supera 2 MB.');
      return;
    }
    await this.enviar(f, f.name);
  }

  private async enviar(blob: Blob, nombre: string) {
    this.guardando.set(true);
    try {
      const datos = new FormData();
      datos.append('firma', blob, nombre);
      const u = await firstValueFrom(this.http.put<UsuarioPublico>('/api/mi-cuenta/firma', datos));
      this.sesion.actualizarUsuario(u);
      this.version.set(Date.now());
      this.editando.set(false);
      this.avisos.exito('Firma guardada. Se usará en sus próximos registros.');
    } catch (e) {
      this.avisos.error(mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected async quitar() {
    this.guardando.set(true);
    try {
      const u = await firstValueFrom(this.http.delete<UsuarioPublico>('/api/mi-cuenta/firma'));
      this.sesion.actualizarUsuario(u);
      this.avisos.info('Firma quitada. Los registros anteriores conservan la firma con la que se hicieron.');
    } catch (e) {
      this.avisos.error(mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }
}

import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { bdLocal } from '../core/bd-local';

/**
 * Imagen protegida (foto, firma): un <img> no puede enviar el token, así que se descarga
 * con la sesión y se muestra desde memoria.
 */
@Component({
  selector: 'app-imagen-api',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (url()) {
      <img [src]="url()" [alt]="alt()" [style.object-fit]="ajuste()" loading="lazy" />
    } @else if (error()) {
      <span class="estado">No disponible</span>
    } @else {
      <span class="estado"><span class="cargando" aria-hidden="true"></span></span>
    }
  `,
  styles: `
    :host {
      display: grid;
      place-items: center;
      overflow: hidden;
    }
    img {
      width: 100%;
      height: 100%;
      display: block;
    }
    .estado {
      font-size: 0.8rem;
      color: var(--texto-tenue);
    }
  `,
})
export class ImagenApi {
  private readonly http = inject(HttpClient);
  readonly src = input.required<string>();
  readonly alt = input('');
  readonly ajuste = input<'cover' | 'contain'>('cover');
  /** Si se indica, la imagen se guarda en el dispositivo y se muestra sin conexión (claves 'privado:' se borran al salir). */
  readonly copiaLocal = input<string | null>(null);
  protected readonly url = signal<string | null>(null);
  protected readonly error = signal(false);

  constructor() {
    effect(() => {
      const src = this.src();
      // untracked: leer url() aquí la volvería dependencia y cada carga dispararía otra descarga.
      untracked(() => {
        this.liberar();
        this.error.set(false);
      });
      const clave = untracked(() => this.copiaLocal());
      firstValueFrom(this.http.get(src, { responseType: 'blob' }))
        .then((b) => {
          this.url.set(URL.createObjectURL(b));
          if (clave) bdLocal.recursos.put({ clave, blob: b, actualizado: Date.now() }).catch(() => undefined);
        })
        .catch(async () => {
          const guardada = clave ? await bdLocal.recursos.get(clave).catch(() => undefined) : undefined;
          if (guardada) this.url.set(URL.createObjectURL(guardada.blob));
          else this.error.set(true);
        });
    });
    inject(DestroyRef).onDestroy(() => this.liberar());
  }

  private liberar() {
    const u = this.url();
    if (u) URL.revokeObjectURL(u);
    this.url.set(null);
  }
}

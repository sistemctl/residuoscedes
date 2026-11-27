import { afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import SignaturePad from 'signature_pad';
import { Icono } from './icono';

/** Recuadro para firmar con el dedo o el mouse (signature_pad). Entrega un PNG transparente. */
@Component({
  selector: 'app-firma-pad',
  imports: [Icono],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="marco" [class.vacio]="vacio()">
      <canvas #lienzo [attr.aria-label]="etiqueta()" role="img"></canvas>
      @if (vacio()) {
        <span class="indicacion" aria-hidden="true"><app-icono nombre="editar" [tamano]="18" /> Firme aquí</span>
      }
      <span class="linea" aria-hidden="true"></span>
    </div>
    <div class="acciones-firma">
      <span class="ayuda">{{ etiqueta() }}</span>
      <button type="button" class="boton boton-pequeno boton-fantasma" (click)="limpiar()" [disabled]="vacio()"><app-icono nombre="restaurar" [tamano]="16" /> Borrar</button>
    </div>
  `,
  styles: `
    :host {
      display: grid;
      gap: 0.35rem;
    }
    .marco {
      position: relative;
      height: 200px;
      border-radius: var(--radio);
      border: 2px dashed var(--principal-borde);
      background: #fff;
      overflow: hidden;
      touch-action: none;
    }
    canvas {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      cursor: crosshair;
    }
    .indicacion {
      position: absolute;
      inset: 0;
      display: grid;
      place-content: center;
      grid-auto-flow: column;
      gap: 0.4rem;
      align-items: center;
      color: #8a9a91;
      font-weight: 600;
      pointer-events: none;
    }
    .linea {
      position: absolute;
      left: 10%;
      right: 10%;
      bottom: 42px;
      border-bottom: 1.5px solid #c5d0ca;
      pointer-events: none;
    }
    .acciones-firma {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
    }
  `,
})
export class FirmaPad {
  readonly etiqueta = input('Firma');
  readonly cambio = output<boolean>();
  protected readonly vacio = signal(true);
  private readonly lienzo = viewChild.required<ElementRef<HTMLCanvasElement>>('lienzo');
  private pad: SignaturePad | null = null;

  constructor() {
    const destruir = inject(DestroyRef);
    afterNextRender(() => {
      const canvas = this.lienzo().nativeElement;
      this.pad = new SignaturePad(canvas, { penColor: '#0b1a12', minWidth: 0.8, maxWidth: 2.6, backgroundColor: 'rgba(0,0,0,0)' });
      this.pad.addEventListener('endStroke', () => {
        this.vacio.set(this.pad!.isEmpty());
        this.cambio.emit(!this.vacio());
      });
      // Ajusta la resolución a la pantalla (nítido en celulares) y conserva el trazo al rotar.
      const ajustar = () => {
        // Oculto (otro paso del formulario): no se toca, o el lienzo quedaría en 0×0 y se perdería la firma.
        if (!canvas.offsetWidth || !canvas.offsetHeight) return;
        const datos = this.pad!.toData();
        const ratio = Math.max(window.devicePixelRatio || 1, 1);
        canvas.width = canvas.offsetWidth * ratio;
        canvas.height = canvas.offsetHeight * ratio;
        canvas.getContext('2d')!.scale(ratio, ratio);
        this.pad!.clear();
        this.pad!.fromData(datos);
      };
      const observador = new ResizeObserver(() => ajustar());
      observador.observe(canvas);
      destruir.onDestroy(() => {
        observador.disconnect();
        this.pad?.off();
      });
    });
  }

  limpiar() {
    this.pad?.clear();
    this.vacio.set(true);
    this.cambio.emit(false);
  }

  estaVacio() {
    return !this.pad || this.pad.isEmpty();
  }

  /** PNG con fondo transparente, o null si no hay firma. */
  async aPng(): Promise<Blob | null> {
    if (!this.pad || this.pad.isEmpty()) return null;
    const canvas = this.lienzo().nativeElement;
    return new Promise((ok) => canvas.toBlob((b) => ok(b), 'image/png'));
  }
}

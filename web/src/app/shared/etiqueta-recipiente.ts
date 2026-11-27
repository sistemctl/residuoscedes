import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Etiqueta de color/recipiente igual a la del talonario (Bolsa negra, Cartón…). */
@Component({
  selector: 'app-etiqueta-recipiente',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span [style.background]="fondo()" [style.border-color]="borde()" [style.color]="borde()">{{ nombre() }}</span>`,
  styles: `
    span {
      display: inline-block;
      padding: 0.1rem 0.7rem;
      border: 1.5px solid;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 800;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      white-space: nowrap;
      filter: saturate(1.1);
    }
  `,
})
export class EtiquetaRecipiente {
  readonly nombre = input.required<string>();
  readonly fondo = input('#E2E8EF');
  readonly borde = input('#465469');
}

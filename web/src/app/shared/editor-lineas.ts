import { ChangeDetectionStrategy, Component, computed, inject, input, model } from '@angular/core';
import { CatalogosService } from '../core/catalogos.service';
import type { LineaForm } from '../core/modelos';
import { formatoKg, hoyLocal, leerPeso } from '../core/utilidades';
import { EtiquetaRecipiente } from './etiqueta-recipiente';
import { Icono } from './icono';

let siguienteClave = 1;
export function nuevaLinea(clasificacionId: number | null = null, recipienteId: number | null = null): LineaForm {
  return { clave: siguienteClave++, clasificacionId, recipienteId, fechaPesada: hoyLocal(), peso: '' };
}

/** Error de una línea, o null si está completa. */
export function errorLinea(l: LineaForm): string | null {
  if (!l.clasificacionId) return 'Seleccione la clasificación';
  if (!l.recipienteId) return 'Seleccione el color / recipiente';
  if (!l.fechaPesada) return 'Indique la fecha';
  if (l.fechaPesada > hoyLocal()) return 'La fecha no puede ser futura';
  if (!l.peso.trim()) return 'Escriba el peso';
  if (leerPeso(l.peso) === null) return 'Peso no válido (ej. 12,5)';
  return null;
}

/** Filas del talonario: Clasificación | Color/Recipiente | Fecha | Peso kg. */
@Component({
  selector: 'app-editor-lineas',
  imports: [Icono, EtiquetaRecipiente],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol class="lineas">
      @for (l of lineas(); track l.clave; let i = $index) {
        <li class="linea" [class.con-error]="mostrarErrores() && error(l)">
          <div class="cabecera-linea">
            <span class="numero">{{ i + 1 }}</span>
            @if (catalogos.recipiente(l.recipienteId); as r) {
              <app-etiqueta-recipiente [nombre]="r.nombre" [fondo]="r.colorFondo" [borde]="r.colorBorde" />
            }
            <button type="button" class="boton boton-fantasma boton-icono quitar" (click)="quitar(l.clave)" [disabled]="lineas().length <= 1" [attr.aria-label]="'Quitar línea ' + (i + 1)" title="Quitar línea">
              <app-icono nombre="cerrar" [tamano]="18" />
            </button>
          </div>
          <div class="campos">
            <div class="campo clasif">
              <label [for]="'cla-' + l.clave">Clasificación de residuos</label>
              <select class="control" [id]="'cla-' + l.clave" [value]="l.clasificacionId ?? ''" (change)="cambiarClasificacion(l.clave, $any($event.target).value)">
                <option value="" disabled>Seleccione…</option>
                @for (c of catalogos.clasificaciones(); track c.id) {
                  <option [value]="c.id" [selected]="c.id === l.clasificacionId">{{ c.nombre }}</option>
                }
              </select>
            </div>
            <div class="campo">
              <label [for]="'rec-' + l.clave">Color / recipiente</label>
              <select class="control" [id]="'rec-' + l.clave" (change)="actualizar(l.clave, { recipienteId: +$any($event.target).value || null })">
                <option value="" disabled [selected]="!l.recipienteId">Seleccione…</option>
                @for (r of catalogos.recipientes(); track r.id) {
                  <option [value]="r.id" [selected]="r.id === l.recipienteId">{{ r.nombre }}</option>
                }
              </select>
            </div>
            <div class="campo">
              <label [for]="'fec-' + l.clave">Fecha</label>
              <input class="control" type="date" [id]="'fec-' + l.clave" [value]="l.fechaPesada" [max]="hoy" (change)="actualizar(l.clave, { fechaPesada: $any($event.target).value })" />
            </div>
            <div class="campo peso">
              <label [for]="'pes-' + l.clave">Peso</label>
              <div class="con-unidad">
                <input class="control" [id]="'pes-' + l.clave" inputmode="decimal" autocomplete="off" placeholder="0,00" [value]="l.peso" (input)="actualizar(l.clave, { peso: $any($event.target).value })" />
                <span>kg</span>
              </div>
            </div>
          </div>
          @if (mostrarErrores() && error(l); as e) {
            <span class="error-campo" role="alert">{{ e }}</span>
          }
        </li>
      }
    </ol>
    <div class="pie-lineas">
      <button type="button" class="boton" (click)="agregar()" [disabled]="lineas().length >= 50"><app-icono nombre="mas" /> Agregar material</button>
      <div class="total" aria-live="polite">
        <span>Total</span>
        <strong>{{ total() }} kg</strong>
      </div>
    </div>
  `,
  styles: `
    .lineas {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 0.75rem;
    }
    .linea {
      display: grid;
      gap: 0.6rem;
      padding: 0.9rem;
      border-radius: var(--radio-l);
      border: 1px solid var(--linea);
      background: var(--vidrio-fuerte);
    }
    .linea.con-error {
      border-color: var(--error);
    }
    .cabecera-linea {
      display: flex;
      align-items: center;
      gap: 0.6rem;
    }
    .numero {
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: var(--principal);
      color: var(--sobre-principal);
      font-weight: 700;
      font-size: 0.85rem;
    }
    .quitar {
      margin-left: auto;
      width: 40px;
      min-height: 40px;
    }
    .campos {
      display: grid;
      gap: 0.75rem;
      grid-template-columns: 1fr 1fr;
    }
    .clasif {
      grid-column: 1 / -1;
    }
    @media (min-width: 900px) {
      .campos {
        grid-template-columns: 2fr 1.4fr 1.1fr 1fr;
      }
      .clasif {
        grid-column: auto;
      }
    }
    .con-unidad {
      position: relative;
    }
    .con-unidad .control {
      padding-right: 2.6rem;
      font-weight: 700;
      font-size: 1.1rem;
      text-align: right;
    }
    .con-unidad span {
      position: absolute;
      right: 0.9rem;
      top: 50%;
      transform: translateY(-50%);
      color: var(--texto-tenue);
      font-weight: 600;
    }
    .pie-lineas {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      align-items: center;
      justify-content: space-between;
      margin-top: 0.75rem;
    }
    .total {
      display: flex;
      align-items: baseline;
      gap: 0.6rem;
      padding: 0.5rem 1rem;
      border-radius: 999px;
      background: var(--principal-suave);
    }
    .total span {
      font-weight: 600;
      color: var(--texto-suave);
    }
    .total strong {
      font-size: 1.3rem;
      color: var(--principal-fuerte);
    }
  `,
})
export class EditorLineas {
  protected readonly catalogos = inject(CatalogosService);
  readonly lineas = model.required<LineaForm[]>();
  readonly mostrarErrores = input(false);
  protected readonly hoy = hoyLocal();

  protected readonly total = computed(() => formatoKg(this.lineas().reduce((s, l) => s + (leerPeso(l.peso) ?? 0), 0)));
  protected readonly error = errorLinea;

  protected actualizar(clave: number, cambios: Partial<LineaForm>) {
    this.lineas.update((ls) => ls.map((l) => (l.clave === clave ? { ...l, ...cambios } : l)));
  }

  /** Al elegir la clasificación se propone su recipiente habitual (No aprovechables → Bolsa negra…). */
  protected cambiarClasificacion(clave: number, valor: string) {
    const id = Number(valor) || null;
    const c = this.catalogos.clasificacion(id);
    this.actualizar(clave, { clasificacionId: id, ...(c?.recipienteDefectoId ? { recipienteId: c.recipienteDefectoId } : {}) });
  }

  protected agregar() {
    this.lineas.update((ls) => [...ls, nuevaLinea()]);
    // Lleva el foco a la nueva línea para seguir escribiendo.
    setTimeout(() => document.getElementById(`cla-${this.lineas().at(-1)?.clave}`)?.focus(), 50);
  }

  protected quitar(clave: number) {
    this.lineas.update((ls) => (ls.length > 1 ? ls.filter((l) => l.clave !== clave) : ls));
  }
}

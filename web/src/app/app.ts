import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AvisosService } from './core/avisos.service';
import { PreferenciasService } from './core/preferencias.service';
import { Icono } from './shared/icono';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Icono],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <router-outlet />
    <div class="avisos" aria-live="polite" aria-atomic="false">
      @for (a of avisos.avisos(); track a.id) {
        <div class="aviso-flotante vidrio" [class]="'aviso-flotante vidrio ' + a.tipo" role="status">
          <app-icono [nombre]="a.tipo === 'exito' ? 'check' : a.tipo === 'error' ? 'alerta' : 'info'" />
          <span>{{ a.texto }}</span>
          <button type="button" (click)="avisos.cerrar(a.id)" aria-label="Cerrar aviso"><app-icono nombre="cerrar" [tamano]="16" /></button>
        </div>
      }
    </div>
  `,
  styles: `
    .avisos {
      position: fixed;
      z-index: 100;
      top: calc(12px + env(safe-area-inset-top));
      left: 50%;
      transform: translateX(-50%);
      width: min(440px, calc(100vw - 32px));
      display: grid;
      gap: 8px;
      pointer-events: none;
    }
    .aviso-flotante {
      pointer-events: auto;
      display: flex;
      align-items: center;
      gap: 0.6rem;
      padding: 0.75rem 0.75rem 0.75rem 1rem;
      border-radius: var(--radio);
      background-color: var(--vidrio-fuerte);
      box-shadow: var(--sombra-alta);
      font-size: 0.94rem;
      font-weight: 500;
      animation: aparecer 200ms ease both;
    }
    .aviso-flotante span {
      flex: 1;
    }
    .exito app-icono {
      color: var(--exito);
    }
    .error app-icono {
      color: var(--error);
    }
    .info app-icono {
      color: var(--info);
    }
    button {
      border: 0;
      background: none;
      color: var(--texto-suave);
      cursor: pointer;
      padding: 6px;
      border-radius: 50%;
    }
  `,
})
export class App {
  protected readonly avisos = inject(AvisosService);
  // Aplica tema y modo de vidrio desde el arranque.
  private readonly preferencias = inject(PreferenciasService);
}

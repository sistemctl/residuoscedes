import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icono, type NombreIcono } from '../../shared/icono';

const QUE_INCLUYE: Record<number, string> = {
  2: 'Formulario de recolección con varios materiales, fotos, firma, responsable automático y PDF con el formato del talonario.',
  3: 'Funcionamiento sin conexión: los registros se guardan en el dispositivo y se envían solos al volver la señal.',
  4: 'Analítica con indicadores y gráficas, y reportes en PDF y Excel.',
};

/** Pantalla de un módulo que se construye en una fase posterior. */
@Component({
  selector: 'app-proximamente',
  imports: [RouterLink, Icono],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="pagina">
      <section class="tarjeta contenido">
        <span class="icono"><app-icono [nombre]="icono()" [tamano]="32" /></span>
        <h1>{{ titulo() }}</h1>
        <span class="chip">Fase {{ fase() }} del proyecto</span>
        <p class="tenue">{{ incluye[fase()] }}</p>
        <a class="boton" routerLink="/inicio"><app-icono nombre="inicio" /> Volver al inicio</a>
      </section>
    </div>
  `,
  styles: `
    .contenido {
      display: grid;
      justify-items: center;
      text-align: center;
      gap: 0.75rem;
      padding: 3rem 1.5rem;
    }
    .contenido p {
      max-width: 46ch;
    }
    .icono {
      display: grid;
      place-items: center;
      width: 72px;
      height: 72px;
      border-radius: 50%;
      background: var(--principal-suave);
      color: var(--principal-fuerte);
    }
    h1 {
      margin: 0;
    }
  `,
})
export class Proximamente {
  readonly titulo = input('');
  readonly fase = input(2);
  readonly icono = input<NombreIcono>('info');
  protected readonly incluye = QUE_INCLUYE;
}

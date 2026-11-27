import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IdentidadService } from '../../core/identidad.service';
import { menuPara } from '../../core/menu';
import { NOMBRE_PERFIL } from '../../core/modelos';
import { SesionService } from '../../core/sesion.service';
import { Icono } from '../../shared/icono';

const DESCRIPCION: Record<string, string> = {
  '/nueva-recoleccion': 'Registre el peso de los residuos con fotos y firma.',
  '/registros': 'Consulte, descargue en PDF o anule registros.',
  '/pendientes': 'Registros guardados sin conexión, por enviar.',
  '/analitica': 'Indicadores, % de aprovechamiento y gráficas.',
  '/reportes': 'Descargue reportes en PDF y Excel.',
  '/usuarios': 'Cree usuarios, asigne perfiles y cargos.',
  '/identidad': 'Nombre, colores y logos de la institución.',
  '/mi-cuenta': 'Su contraseña, firma y preferencias.',
  '/configuracion': 'Clasificaciones, recipientes, sedes, cargos y parámetros.',
  '/auditoria': 'Acciones registradas y copias de seguridad.',
};

@Component({
  selector: 'app-inicio',
  imports: [RouterLink, DatePipe, Icono],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="pagina">
      <section class="tarjeta bienvenida">
        <div>
          <p class="fecha">{{ hoy | date: "EEEE d 'de' MMMM 'de' y" }}</p>
          <h1>{{ saludo() }}, {{ primerNombre() }}</h1>
          <p class="tenue">
            {{ nombrePerfil[sesion.usuario()!.perfil] }}{{ sesion.usuario()?.cargo ? ' · ' + sesion.usuario()?.cargo?.nombre : '' }} ·
            {{ identidad.nombre() }}
          </p>
        </div>
        <app-icono nombre="hoja" [tamano]="56" class="decoracion" />
      </section>

      <section aria-labelledby="titulo-accesos">
        <h2 id="titulo-accesos" class="oculto-visual">Accesos</h2>
        <div class="accesos">
          @for (o of accesos(); track o.ruta) {
            <a class="tarjeta acceso" [routerLink]="o.ruta">
              <span class="icono-acceso"><app-icono [nombre]="o.icono" [tamano]="24" /></span>
              <span class="texto-acceso">
                <strong>{{ o.etiqueta }}</strong>
                <span>{{ descripcion[o.ruta] }}</span>
              </span>
              @if (o.fase) {
                <span class="chip chip-neutro">Fase {{ o.fase }}</span>
              } @else {
                <app-icono nombre="flecha" class="flecha" />
              }
            </a>
          }
        </div>
      </section>
    </div>
  `,
  styles: `
    .bienvenida {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      overflow: hidden;
    }
    .bienvenida h1 {
      margin: 0.15rem 0 0.35rem;
    }
    .bienvenida p {
      margin: 0;
    }
    .fecha::first-letter {
      text-transform: uppercase;
    }
    .fecha {
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--principal-fuerte);
    }
    .decoracion {
      color: var(--principal);
      opacity: 0.35;
    }
    .accesos {
      display: grid;
      gap: 0.75rem;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
    }
    .acceso {
      display: flex;
      align-items: center;
      gap: 0.9rem;
      color: inherit;
      text-decoration: none;
      transition:
        transform var(--transicion),
        box-shadow var(--transicion);
    }
    .acceso:hover {
      transform: translateY(-2px);
      box-shadow: var(--sombra-alta);
    }
    .icono-acceso {
      display: grid;
      place-items: center;
      width: 48px;
      height: 48px;
      border-radius: var(--radio);
      background: var(--principal-suave);
      color: var(--principal-fuerte);
      flex-shrink: 0;
    }
    .texto-acceso {
      flex: 1;
      display: grid;
      gap: 0.1rem;
      min-width: 0;
    }
    .texto-acceso span {
      font-size: 0.86rem;
      color: var(--texto-suave);
    }
    .flecha {
      color: var(--texto-tenue);
    }
  `,
})
export class Inicio {
  protected readonly sesion = inject(SesionService);
  protected readonly identidad = inject(IdentidadService);
  protected readonly nombrePerfil = NOMBRE_PERFIL;
  protected readonly descripcion = DESCRIPCION;
  protected readonly hoy = new Date();

  protected readonly accesos = computed(() => menuPara(this.sesion.perfil()).filter((o) => o.ruta !== '/inicio'));
  protected readonly primerNombre = computed(() => (this.sesion.usuario()?.nombre ?? '').split(/\s+/)[0]);
  protected readonly saludo = computed(() => {
    const h = this.hoy.getHours();
    return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
  });
}

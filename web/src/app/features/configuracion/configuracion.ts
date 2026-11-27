import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AvisosService } from '../../core/avisos.service';
import { CatalogosService } from '../../core/catalogos.service';
import { mensajeDeError } from '../../core/errores';
import type { ParametrosRegistro, TipoResiduo } from '../../core/modelos';
import { EtiquetaRecipiente } from '../../shared/etiqueta-recipiente';
import { Icono } from '../../shared/icono';

type Pestana = 'clasificaciones' | 'recipientes' | 'sedes' | 'cargos' | 'parametros';
type TipoCatalogo = Exclude<Pestana, 'parametros'>;

interface Elemento {
  id: number;
  nombre: string;
  activo: boolean;
  usos: number;
  descripcion?: string | null;
  colorFondo?: string;
  colorBorde?: string;
  orden?: number;
  tipo?: TipoResiduo;
  recipienteDefectoId?: number | null;
}

interface Configuracion {
  cargos: Elemento[];
  sedes: Elemento[];
  recipientes: Elemento[];
  clasificaciones: Elemento[];
  parametrosRegistro: ParametrosRegistro;
}

const PESTANAS: { id: Pestana; titulo: string; singular: string; ayuda: string }[] = [
  { id: 'clasificaciones', titulo: 'Clasificaciones', singular: 'clasificación', ayuda: 'Tipos de residuo del talonario. El tipo (aprovechable, no aprovechable o peligroso) alimenta la analítica.' },
  { id: 'recipientes', titulo: 'Colores / recipientes', singular: 'recipiente', ayuda: 'Bolsas o recipientes, con los colores de su etiqueta.' },
  { id: 'sedes', titulo: 'Sedes / áreas', singular: 'sede o área', ayuda: 'Lugares de generación de residuos.' },
  { id: 'cargos', titulo: 'Cargos', singular: 'cargo', ayuda: 'Aparecen junto al nombre en el pie de cada registro.' },
  { id: 'parametros', titulo: 'Parámetros', singular: '', ayuda: 'Reglas del formulario de recolección.' },
];

export const NOMBRE_TIPO: Record<TipoResiduo, string> = { aprovechable: 'Aprovechable', no_aprovechable: 'No aprovechable', peligroso: 'Peligroso' };

@Component({
  selector: 'app-configuracion',
  imports: [Icono, EtiquetaRecipiente],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './configuracion.html',
  styleUrl: './configuracion.scss',
})
export class ConfiguracionPagina {
  private readonly http = inject(HttpClient);
  private readonly avisos = inject(AvisosService);
  private readonly catalogos = inject(CatalogosService);
  protected readonly pestanas = PESTANAS;
  protected readonly nombreTipo = NOMBRE_TIPO;
  protected readonly tipos: TipoResiduo[] = ['no_aprovechable', 'aprovechable', 'peligroso'];

  protected readonly pestana = signal<Pestana>('clasificaciones');
  protected readonly datos = signal<Configuracion | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly info = computed(() => PESTANAS.find((p) => p.id === this.pestana())!);
  protected readonly lista = computed(() => {
    const p = this.pestana();
    return p === 'parametros' ? [] : (this.datos()?.[p] ?? []);
  });
  protected readonly recipientesActivos = computed(() => (this.datos()?.recipientes ?? []).filter((r) => r.activo));
  protected readonly clasificacionesActivas = computed(() => (this.datos()?.clasificaciones ?? []).filter((c) => c.activo));

  // Edición de un elemento
  protected readonly editando = signal<Elemento | null>(null);
  protected readonly borrador = signal<Partial<Elemento>>({});
  protected readonly guardando = signal(false);
  protected readonly errorDialogo = signal<string | null>(null);
  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');

  // Parámetros
  protected readonly parametros = signal<ParametrosRegistro>({ maxFotos: 10, minutosEdicion: 1440, lineasPorDefecto: [] });

  constructor() {
    void this.cargar();
  }

  protected async cargar() {
    this.error.set(null);
    try {
      const d = await firstValueFrom(this.http.get<Configuracion>('/api/configuracion'));
      this.datos.set(d);
      this.parametros.set(structuredClone(d.parametrosRegistro));
    } catch (e) {
      this.error.set(mensajeDeError(e));
    }
  }

  protected recipiente(id: number | null | undefined) {
    return this.datos()?.recipientes.find((r) => r.id === id) ?? null;
  }
  protected clasificacion(id: number) {
    return this.datos()?.clasificaciones.find((c) => c.id === id) ?? null;
  }

  protected nuevo() {
    const base: Partial<Elemento> = { nombre: '', activo: true };
    if (this.pestana() === 'recipientes') Object.assign(base, { colorFondo: '#E2E8EF', colorBorde: '#465469', orden: (this.datos()?.recipientes.length ?? 0) + 1 });
    if (this.pestana() === 'clasificaciones') Object.assign(base, { tipo: 'aprovechable', recipienteDefectoId: null, orden: (this.datos()?.clasificaciones.length ?? 0) + 1, descripcion: '' });
    if (this.pestana() === 'sedes') base.descripcion = '';
    this.editando.set(null);
    this.borrador.set(base);
    this.errorDialogo.set(null);
    this.dialogo().nativeElement.showModal();
  }

  protected editar(e: Elemento) {
    this.editando.set(e);
    this.borrador.set({ ...e, descripcion: e.descripcion ?? '' });
    this.errorDialogo.set(null);
    this.dialogo().nativeElement.showModal();
  }

  protected cambiar<K extends keyof Elemento>(campo: K, valor: Elemento[K]) {
    this.borrador.update((b) => ({ ...b, [campo]: valor }));
  }

  protected async guardar() {
    const tipo = this.pestana() as TipoCatalogo;
    const b = this.borrador();
    if (!b.nombre?.trim() || b.nombre.trim().length < 2) {
      this.errorDialogo.set('Escriba el nombre (mínimo 2 caracteres).');
      return;
    }
    const cuerpo: Record<string, unknown> = { nombre: b.nombre.trim(), activo: b.activo };
    if (tipo === 'sedes' || tipo === 'clasificaciones') cuerpo['descripcion'] = b.descripcion?.trim() || null;
    if (tipo === 'recipientes') Object.assign(cuerpo, { colorFondo: b.colorFondo, colorBorde: b.colorBorde, orden: Number(b.orden ?? 0) });
    if (tipo === 'clasificaciones') Object.assign(cuerpo, { tipo: b.tipo, recipienteDefectoId: b.recipienteDefectoId ?? null, orden: Number(b.orden ?? 0) });
    this.guardando.set(true);
    try {
      const actual = this.editando();
      if (actual) await firstValueFrom(this.http.patch(`/api/configuracion/catalogos/${tipo}/${actual.id}`, cuerpo));
      else await firstValueFrom(this.http.post(`/api/configuracion/catalogos/${tipo}`, cuerpo));
      this.dialogo().nativeElement.close();
      this.avisos.exito(actual ? 'Cambios guardados.' : `Se agregó "${cuerpo['nombre']}".`);
      await Promise.all([this.cargar(), this.catalogos.cargar()]);
    } catch (e) {
      this.errorDialogo.set(mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected async alternarActivo(e: Elemento) {
    try {
      await firstValueFrom(this.http.patch(`/api/configuracion/catalogos/${this.pestana()}/${e.id}`, { activo: !e.activo }));
      this.avisos.info(e.activo ? `"${e.nombre}" quedó inactivo: ya no aparece en los formularios.` : `"${e.nombre}" está activo de nuevo.`);
      await Promise.all([this.cargar(), this.catalogos.cargar()]);
    } catch (err) {
      this.avisos.error(mensajeDeError(err));
    }
  }

  // ------------------------------------------------------------ parámetros
  protected cambiarParametro(campo: 'maxFotos' | 'minutosEdicion', valor: number) {
    this.parametros.update((p) => ({ ...p, [campo]: valor }));
  }
  protected agregarLinea() {
    const c = this.clasificacionesActivas()[0];
    if (!c) return;
    this.parametros.update((p) => ({ ...p, lineasPorDefecto: [...p.lineasPorDefecto, { clasificacionId: c.id, recipienteId: c.recipienteDefectoId ?? this.recipientesActivos()[0]?.id }] }));
  }
  protected cambiarLinea(i: number, campo: 'clasificacionId' | 'recipienteId', valor: number) {
    this.parametros.update((p) => {
      const lineas = p.lineasPorDefecto.map((l, j) => {
        if (j !== i) return l;
        const nueva = { ...l, [campo]: valor };
        // Al cambiar la clasificación se propone su recipiente habitual.
        if (campo === 'clasificacionId') nueva.recipienteId = this.clasificacion(valor)?.recipienteDefectoId ?? l.recipienteId;
        return nueva;
      });
      return { ...p, lineasPorDefecto: lineas };
    });
  }
  protected quitarLinea(i: number) {
    this.parametros.update((p) => ({ ...p, lineasPorDefecto: p.lineasPorDefecto.filter((_, j) => j !== i) }));
  }

  protected async guardarParametros() {
    this.guardando.set(true);
    try {
      const r = await firstValueFrom(this.http.put<ParametrosRegistro>('/api/configuracion/registro', this.parametros()));
      this.parametros.set(r);
      this.avisos.exito('Parámetros guardados. Se aplican en los próximos registros.');
      await this.catalogos.cargar();
    } catch (e) {
      this.avisos.error(mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected horasEdicion() {
    const m = this.parametros().minutosEdicion;
    return m < 60 ? `${m} minutos` : m % 60 ? `${(m / 60).toLocaleString('es-CO', { maximumFractionDigits: 1 })} horas` : `${m / 60} hora(s)`;
  }
}

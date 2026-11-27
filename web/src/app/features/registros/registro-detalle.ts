import { DatePipe, DecimalPipe, LowerCasePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AvisosService } from '../../core/avisos.service';
import { CatalogosService } from '../../core/catalogos.service';
import { mensajeDeError } from '../../core/errores';
import { IdentidadService } from '../../core/identidad.service';
import type { LineaForm, RegistroDetalle } from '../../core/modelos';
import { abrirArchivo, fechaCorta, formatoKg, leerPeso } from '../../core/utilidades';
import { EditorLineas, errorLinea, nuevaLinea } from '../../shared/editor-lineas';
import { EtiquetaRecipiente } from '../../shared/etiqueta-recipiente';
import { Icono } from '../../shared/icono';
import { ImagenApi } from '../../shared/imagen-api';

@Component({
  selector: 'app-registro-detalle',
  imports: [RouterLink, DatePipe, DecimalPipe, LowerCasePipe, Icono, ImagenApi, EtiquetaRecipiente, EditorLineas],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './registro-detalle.html',
  styleUrl: './registro-detalle.scss',
})
export class RegistroDetallePagina {
  private readonly http = inject(HttpClient);
  private readonly avisos = inject(AvisosService);
  protected readonly catalogos = inject(CatalogosService);
  protected readonly identidad = inject(IdentidadService);
  protected readonly fmtKg = formatoKg;
  protected readonly fechaCorta = fechaCorta;

  /** :id de la ruta. */
  readonly id = input.required<string>();
  protected readonly registro = signal<RegistroDetalle | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly descargando = signal(false);
  protected readonly fotoAbierta = signal<number | null>(null);
  protected readonly base = computed(() => `/api/registros/${this.id()}`);
  protected readonly porcentaje = computed(() => {
    const t = this.registro()?.totales;
    return t?.totalKg ? Math.round((t.aprovechable / t.totalKg) * 1000) / 10 : 0;
  });

  // Edición
  protected readonly lineas = signal<LineaForm[]>([]);
  protected readonly sedeId = signal<number | null>(null);
  protected readonly observaciones = signal('');
  protected readonly motivoEdicion = signal('');
  protected readonly mostrarErrores = signal(false);
  protected readonly guardando = signal(false);
  protected readonly errorDialogo = signal<string | null>(null);
  protected readonly motivoAnulacion = signal('');
  private readonly dialogoEditar = viewChild.required<ElementRef<HTMLDialogElement>>('dialogoEditar');
  private readonly dialogoAnular = viewChild.required<ElementRef<HTMLDialogElement>>('dialogoAnular');
  private readonly dialogoFoto = viewChild.required<ElementRef<HTMLDialogElement>>('dialogoFoto');

  constructor() {
    void this.catalogos.cargar();
    effect(() => void this.cargar(this.id()));
  }

  private async cargar(id: string) {
    this.error.set(null);
    try {
      this.registro.set(await firstValueFrom(this.http.get<RegistroDetalle>(`/api/registros/${id}`)));
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No se pudo cargar el registro.'));
    }
  }

  protected async pdf(conFotos: boolean) {
    const r = this.registro();
    if (!r) return;
    this.descargando.set(true);
    try {
      await abrirArchivo(this.http, `${this.base()}/pdf${conFotos ? '?fotos=1' : ''}`, `Registro-${r.numero}${conFotos ? '-con-fotos' : ''}.pdf`);
    } catch (e) {
      this.avisos.error(mensajeDeError(e));
    } finally {
      this.descargando.set(false);
    }
  }

  protected verFoto(id: number) {
    this.fotoAbierta.set(id);
    this.dialogoFoto().nativeElement.showModal();
  }

  protected moverFoto(paso: number) {
    const fotos = this.registro()?.fotos ?? [];
    const i = fotos.findIndex((f) => f.id === this.fotoAbierta());
    const siguiente = fotos[(i + paso + fotos.length) % fotos.length];
    if (siguiente) this.fotoAbierta.set(siguiente.id);
  }

  protected numeroFoto() {
    return (this.registro()?.fotos.findIndex((f) => f.id === this.fotoAbierta()) ?? 0) + 1;
  }

  // ---------------------------------------------------------------- editar
  protected abrirEdicion() {
    const r = this.registro();
    if (!r) return;
    this.lineas.set(r.detalles.map((d) => ({ ...nuevaLinea(d.clasificacion.id, d.recipiente.id), fechaPesada: d.fechaPesada, peso: String(d.pesoKg).replace('.', ',') })));
    this.sedeId.set(r.sede?.id ?? null);
    this.observaciones.set(r.observaciones ?? '');
    this.motivoEdicion.set('');
    this.mostrarErrores.set(false);
    this.errorDialogo.set(null);
    this.dialogoEditar().nativeElement.showModal();
  }

  protected async guardarEdicion() {
    const conError = this.lineas().find((l) => errorLinea(l));
    if (conError) {
      this.mostrarErrores.set(true);
      this.errorDialogo.set(errorLinea(conError));
      return;
    }
    this.guardando.set(true);
    this.errorDialogo.set(null);
    try {
      const r = await firstValueFrom(
        this.http.patch<RegistroDetalle>(this.base(), {
          sedeId: this.sedeId(),
          observaciones: this.observaciones().trim() || null,
          detalles: this.lineas().map((l) => ({ clasificacionId: l.clasificacionId, recipienteId: l.recipienteId, fechaPesada: l.fechaPesada, pesoKg: leerPeso(l.peso) })),
          motivo: this.motivoEdicion().trim() || null,
        }),
      );
      this.registro.set(r);
      this.dialogoEditar().nativeElement.close();
      this.avisos.exito('Registro actualizado. El cambio quedó en la auditoría.');
    } catch (e) {
      this.errorDialogo.set(mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  // ---------------------------------------------------------------- anular
  protected abrirAnulacion() {
    this.motivoAnulacion.set('');
    this.errorDialogo.set(null);
    this.dialogoAnular().nativeElement.showModal();
  }

  protected async anular() {
    if (this.motivoAnulacion().trim().length < 5) {
      this.errorDialogo.set('Explique el motivo (mínimo 5 caracteres).');
      return;
    }
    this.guardando.set(true);
    try {
      const r = await firstValueFrom(this.http.post<RegistroDetalle>(`${this.base()}/anular`, { motivo: this.motivoAnulacion().trim() }));
      this.registro.set(r);
      this.dialogoAnular().nativeElement.close();
      this.avisos.exito(`Registro N° ${r.numero} anulado.`);
    } catch (e) {
      this.errorDialogo.set(mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }
}

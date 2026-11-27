import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AvisosService } from '../../core/avisos.service';
import { mensajeDeError } from '../../core/errores';
import { IdentidadService, textoSobre } from '../../core/identidad.service';
import type { Identidad, TipoLogo } from '../../core/modelos';
import { Icono } from '../../shared/icono';

const HEX = /^#[0-9A-Fa-f]{6}$/;
const MAX_BYTES = 2 * 1024 * 1024;
const TIPOS_IMAGEN = ['image/png', 'image/jpeg', 'image/svg+xml'];

interface InfoLogo {
  tipo: TipoLogo;
  titulo: string;
  uso: string;
  ajuste: string;
  tieneDefecto: boolean;
}

const LOGOS: InfoLogo[] = [
  { tipo: 'principal', titulo: 'Logo principal', uso: 'Encabezado de PDF y reportes, pantalla de ingreso y menú.', ajuste: 'Se ajusta a máx. 1024 px conservando la proporción.', tieneDefecto: true },
  { tipo: 'secundario', titulo: 'Logo secundario', uso: 'Opcional. Aliado o gestora ambiental, a la derecha del encabezado.', ajuste: 'Se ajusta a máx. 1024 px conservando la proporción.', tieneDefecto: false },
  { tipo: 'icono', titulo: 'Ícono de la app', uso: 'Pestaña del navegador e ícono al instalar la app en el celular.', ajuste: 'Se ajusta a un cuadrado de 512 × 512 px con fondo transparente.', tieneDefecto: true },
  { tipo: 'marcaAgua', titulo: 'Marca de agua', uso: 'Opcional. Imagen tenue de fondo en los PDF.', ajuste: 'Se ajusta a máx. 1600 px conservando la proporción.', tieneDefecto: false },
];

@Component({
  selector: 'app-identidad',
  imports: [ReactiveFormsModule, Icono],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './identidad.html',
  styleUrl: './identidad.scss',
})
export class IdentidadPagina {
  private readonly http = inject(HttpClient);
  private readonly avisos = inject(AvisosService);
  protected readonly servicio = inject(IdentidadService);
  protected readonly logos = LOGOS;

  protected readonly guardando = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    nombreEntidad: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
    subtitulo: ['', Validators.maxLength(160)],
    tituloFormato: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(160)]],
    codigoFormato: ['', Validators.maxLength(40)],
    versionFormato: ['', Validators.maxLength(20)],
    piePagina: ['', Validators.maxLength(250)],
    colorPrincipal: ['', [Validators.required, Validators.pattern(HEX)]],
    colorAcento: ['', [Validators.required, Validators.pattern(HEX)]],
  });
  /** Valores en vivo para la vista previa (aún sin guardar). */
  protected readonly vista = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  protected readonly colorPrincipal = computed(() => (HEX.test(this.vista().colorPrincipal ?? '') ? this.vista().colorPrincipal! : this.servicio.identidad().colorPrincipal));
  protected readonly colorAcento = computed(() => (HEX.test(this.vista().colorAcento ?? '') ? this.vista().colorAcento! : this.servicio.identidad().colorAcento));
  protected readonly textoPrincipal = computed(() => textoSobre(this.colorPrincipal()));

  // Carga de un logo: archivo elegido, vista previa y opciones de ajuste.
  protected readonly logoEnCurso = signal<InfoLogo | null>(null);
  protected readonly archivo = signal<File | null>(null);
  protected readonly previa = signal<string | null>(null);
  protected readonly recortarBordes = signal(false);
  protected readonly subiendo = signal(false);
  protected readonly errorLogo = signal<string | null>(null);
  protected readonly paraRestaurar = signal<InfoLogo | null>(null);
  private readonly dialogoLogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogoLogo');
  private readonly dialogoRestaurar = viewChild.required<ElementRef<HTMLDialogElement>>('dialogoRestaurar');

  constructor() {
    this.rellenar(this.servicio.identidad());
    void this.servicio.cargar().then(() => this.rellenar(this.servicio.identidad()));
    inject(DestroyRef).onDestroy(() => this.liberarPrevia());
  }

  private rellenar(id: Identidad) {
    const { nombreEntidad, subtitulo, tituloFormato, codigoFormato, versionFormato, piePagina, colorPrincipal, colorAcento } = id;
    this.form.reset({ nombreEntidad, subtitulo, tituloFormato, codigoFormato, versionFormato, piePagina, colorPrincipal, colorAcento });
  }

  protected colorDesdeSelector(control: 'colorPrincipal' | 'colorAcento', valor: string) {
    this.form.controls[control].setValue(valor.toUpperCase());
    this.form.controls[control].markAsDirty();
  }

  protected restaurarColores() {
    this.form.patchValue({ colorPrincipal: '#007933', colorAcento: '#D81D18' });
    this.form.markAsDirty();
  }

  protected descartar() {
    this.rellenar(this.servicio.identidad());
  }

  protected async guardar() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set('Revise los campos marcados.');
      return;
    }
    this.guardando.set(true);
    this.error.set(null);
    try {
      const r = await firstValueFrom(this.http.put<Identidad>('/api/identidad', this.form.getRawValue()));
      this.servicio.establecer(r);
      this.rellenar(r);
      this.avisos.exito('Identidad institucional actualizada.');
    } catch (e) {
      this.error.set(mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  // ------------------------------ Logos ------------------------------
  protected elegirArchivo(info: InfoLogo, evento: Event) {
    const input = evento.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = ''; // permite volver a elegir el mismo archivo
    if (!f) return;
    const esSvg = f.type === 'image/svg+xml' || /\.svg$/i.test(f.name);
    if (!TIPOS_IMAGEN.includes(f.type) && !esSvg && !/\.(png|jpe?g)$/i.test(f.name)) {
      this.avisos.error('Formato no permitido. Use PNG, JPG o SVG.');
      return;
    }
    if (f.size > MAX_BYTES) {
      this.avisos.error(`La imagen pesa ${(f.size / 1024 / 1024).toFixed(1)} MB. El máximo es 2 MB.`);
      return;
    }
    this.liberarPrevia();
    this.logoEnCurso.set(info);
    this.archivo.set(f);
    this.previa.set(URL.createObjectURL(f));
    this.recortarBordes.set(false);
    this.errorLogo.set(null);
    this.dialogoLogo().nativeElement.showModal();
  }

  protected cancelarLogo() {
    this.dialogoLogo().nativeElement.close();
    this.liberarPrevia();
  }

  protected async subirLogo() {
    const info = this.logoEnCurso();
    const f = this.archivo();
    if (!info || !f) return;
    this.subiendo.set(true);
    this.errorLogo.set(null);
    const datos = new FormData();
    datos.append('archivo', f, f.name);
    datos.append('recortarBordes', String(this.recortarBordes()));
    try {
      const r = await firstValueFrom(this.http.post<Identidad>(`/api/identidad/logos/${info.tipo}`, datos));
      this.servicio.establecer(r);
      this.avisos.exito(`${info.titulo} actualizado.`);
      this.dialogoLogo().nativeElement.close();
      this.liberarPrevia();
    } catch (e) {
      this.errorLogo.set(mensajeDeError(e));
    } finally {
      this.subiendo.set(false);
    }
  }

  protected pedirRestaurar(info: InfoLogo) {
    this.paraRestaurar.set(info);
    this.dialogoRestaurar().nativeElement.showModal();
  }

  protected async restaurar() {
    const info = this.paraRestaurar();
    if (!info) return;
    this.subiendo.set(true);
    try {
      const r = await firstValueFrom(this.http.delete<Identidad>(`/api/identidad/logos/${info.tipo}`));
      this.servicio.establecer(r);
      this.avisos.exito(info.tieneDefecto ? `${info.titulo}: se restauró el de Clínica CEDES.` : `${info.titulo}: se quitó.`);
      this.dialogoRestaurar().nativeElement.close();
    } catch (e) {
      this.avisos.error(mensajeDeError(e));
    } finally {
      this.subiendo.set(false);
    }
  }

  protected cerrarRestaurar() {
    this.dialogoRestaurar().nativeElement.close();
  }

  private liberarPrevia() {
    const p = this.previa();
    if (p) URL.revokeObjectURL(p);
    this.previa.set(null);
    this.archivo.set(null);
  }
}

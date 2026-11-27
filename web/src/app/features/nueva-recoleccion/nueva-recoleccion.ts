import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AvisosService } from '../../core/avisos.service';
import { CatalogosService } from '../../core/catalogos.service';
import { mensajeDeError } from '../../core/errores';
import type { LineaForm, RegistroDetalle, UsuarioPublico } from '../../core/modelos';
import type { Pendiente } from '../../core/bd-local';
import { ConexionService } from '../../core/conexion.service';
import { SesionService } from '../../core/sesion.service';
import { SincronizacionService } from '../../core/sincronizacion.service';
import { abrirArchivo, comprimirFoto, formatoKg, leerPeso, uuid } from '../../core/utilidades';
import { EditorLineas, errorLinea, nuevaLinea } from '../../shared/editor-lineas';
import { EtiquetaRecipiente } from '../../shared/etiqueta-recipiente';
import { FirmaPad } from '../../shared/firma-pad';
import { Icono, type NombreIcono } from '../../shared/icono';
import { ImagenApi } from '../../shared/imagen-api';

interface FotoLocal {
  id: number;
  blob: Blob;
  url: string;
  nombre: string;
}

const PASOS: { titulo: string; icono: NombreIcono }[] = [
  { titulo: 'Lugar', icono: 'inicio' },
  { titulo: 'Materiales y peso', icono: 'registros' },
  { titulo: 'Fotos', icono: 'identidad' },
  { titulo: 'Firma', icono: 'editar' },
  { titulo: 'Confirmar', icono: 'check' },
];

@Component({
  selector: 'app-nueva-recoleccion',
  imports: [EditorLineas, FirmaPad, Icono, ImagenApi, EtiquetaRecipiente, RouterLink, DatePipe, DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './nueva-recoleccion.html',
  styleUrl: './nueva-recoleccion.scss',
})
export class NuevaRecoleccion {
  private readonly http = inject(HttpClient);
  private readonly avisos = inject(AvisosService);
  private readonly router = inject(Router);
  protected readonly catalogos = inject(CatalogosService);
  protected readonly sesion = inject(SesionService);
  protected readonly conexion = inject(ConexionService);
  private readonly sincronizacion = inject(SincronizacionService);

  protected readonly pasos = PASOS;
  protected readonly paso = signal(0);
  protected readonly mostrarErrores = signal(false);
  protected readonly fmtKg = formatoKg;
  protected readonly leerPeso = leerPeso;

  // Paso 1: lugar
  private registroId = uuid();
  protected readonly fechaRegistro = signal(new Date());
  protected readonly sedeId = signal<number | null>(null);
  protected readonly observaciones = signal('');
  protected readonly ubicacion = signal<{ latitud: number; longitud: number; precisionM: number } | null>(null);
  protected readonly ubicando = signal(false);
  protected readonly ubicacionError = signal<string | null>(null);
  protected readonly puedeUbicar = 'geolocation' in navigator && window.isSecureContext;

  // Paso 2: materiales
  protected readonly lineas = signal<LineaForm[]>([nuevaLinea()]);
  protected readonly totales = computed(() => {
    let total = 0;
    let aprovechable = 0;
    for (const l of this.lineas()) {
      const kg = leerPeso(l.peso) ?? 0;
      total += kg;
      if (this.catalogos.clasificacion(l.clasificacionId)?.tipo === 'aprovechable') aprovechable += kg;
    }
    return { total, aprovechable, porcentaje: total ? Math.round((aprovechable / total) * 1000) / 10 : 0 };
  });

  // Paso 3: fotos
  protected readonly fotos = signal<FotoLocal[]>([]);
  protected readonly procesandoFotos = signal(false);
  protected readonly maxFotos = computed(() => this.catalogos.parametros().maxFotos);
  private siguienteFoto = 1;

  // Paso 4: firmas
  protected readonly modoFirma = signal<'registrada' | 'nueva'>(this.sesion.usuario()?.tieneFirma ? 'registrada' : 'nueva');
  protected readonly hayFirmaNueva = signal(false);
  protected readonly guardarComoMiFirma = signal(!this.sesion.usuario()?.tieneFirma);
  protected readonly conReceptor = signal(false);
  protected readonly receptor = signal({ nombre: '', documento: '', entidad: '' });
  protected readonly hayFirmaReceptor = signal(false);
  private readonly padResponsable = viewChild<FirmaPad>('padResponsable');
  private readonly padReceptor = viewChild<FirmaPad>('padReceptor');

  // Paso 5
  protected readonly esPrueba = signal(false);
  protected readonly enviando = signal(false);
  protected readonly errorEnvio = signal<string | null>(null);
  protected readonly resultado = signal<RegistroDetalle | null>(null);
  /** Guardado en el dispositivo (sin conexión): se enviará solo. */
  protected readonly pendiente = signal<{ registro: Pendiente; motivo: string } | null>(null);

  protected readonly esAdmin = computed(() => this.sesion.perfil() === 'administrador');

  constructor() {
    void this.catalogos.cargar().then((c) => {
      // Líneas sugeridas por la configuración (por defecto: No aprovechables–Bolsa negra y Aprovechables–Cartón).
      const sugeridas = c?.parametrosRegistro.lineasPorDefecto ?? [];
      if (sugeridas.length && this.lineas().every((l) => !l.clasificacionId && !l.peso)) {
        this.lineas.set(sugeridas.map((s) => nuevaLinea(s.clasificacionId, s.recipienteId)));
      }
      if (!this.sedeId() && c?.sedes.length === 1) this.sedeId.set(c.sedes[0].id);
    });
    // Si la firma registrada se perdió, se pide firmar en el momento.
    if (this.sesion.usuario()?.tieneFirma === false) this.modoFirma.set('nueva');
    inject(DestroyRef).onDestroy(() => this.fotos().forEach((f) => URL.revokeObjectURL(f.url)));
  }

  // ------------------------------------------------------------ navegación
  protected errorDelPaso(i: number): string | null {
    if (i === 1) {
      const conError = this.lineas().findIndex((l) => errorLinea(l));
      if (conError >= 0) return `Línea ${conError + 1}: ${errorLinea(this.lineas()[conError])}`;
    }
    if (i === 3) {
      if (this.modoFirma() === 'nueva' && !this.hayFirmaNueva()) return 'Falta la firma del responsable';
      if (this.conReceptor() && this.receptor().nombre.trim().length < 3) return 'Escriba el nombre de quien recibe el material';
    }
    return null;
  }

  protected siguiente() {
    const error = this.errorDelPaso(this.paso());
    if (error) {
      this.mostrarErrores.set(true);
      this.avisos.error(error);
      return;
    }
    this.mostrarErrores.set(false);
    this.irA(this.paso() + 1);
  }

  protected irA(i: number) {
    // Solo se puede saltar hacia adelante si los pasos intermedios están completos.
    for (let p = this.paso(); p < i; p++) {
      const e = this.errorDelPaso(p);
      if (e) {
        this.paso.set(p);
        this.mostrarErrores.set(true);
        this.avisos.error(e);
        return;
      }
    }
    this.paso.set(Math.max(0, Math.min(i, PASOS.length - 1)));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---------------------------------------------------------------- lugar
  protected ubicar() {
    if (!this.puedeUbicar) return;
    this.ubicando.set(true);
    this.ubicacionError.set(null);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        this.ubicacion.set({ latitud: p.coords.latitude, longitud: p.coords.longitude, precisionM: Math.round(p.coords.accuracy) });
        this.ubicando.set(false);
      },
      (e) => {
        this.ubicacionError.set(e.code === e.PERMISSION_DENIED ? 'Permiso de ubicación denegado. Puede continuar sin ubicación.' : 'No se pudo obtener la ubicación.');
        this.ubicando.set(false);
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  }

  // ---------------------------------------------------------------- fotos
  protected async agregarFotos(evento: Event) {
    const input = evento.target as HTMLInputElement;
    const archivos = [...(input.files ?? [])];
    input.value = '';
    const libres = this.maxFotos() - this.fotos().length;
    if (archivos.length > libres) this.avisos.info(`Solo se agregan ${Math.max(libres, 0)} foto(s): el máximo es ${this.maxFotos()}.`);
    this.procesandoFotos.set(true);
    for (const archivo of archivos.slice(0, Math.max(libres, 0))) {
      try {
        const blob = await comprimirFoto(archivo);
        this.fotos.update((l) => [...l, { id: this.siguienteFoto++, blob, url: URL.createObjectURL(blob), nombre: archivo.name }]);
      } catch (e) {
        this.avisos.error((e as Error).message);
      }
    }
    this.procesandoFotos.set(false);
  }

  protected quitarFoto(id: number) {
    const f = this.fotos().find((x) => x.id === id);
    if (f) URL.revokeObjectURL(f.url);
    this.fotos.update((l) => l.filter((x) => x.id !== id));
  }

  protected tamanoFotos() {
    return (this.fotos().reduce((s, f) => s + f.blob.size, 0) / 1024 / 1024).toFixed(1);
  }

  // --------------------------------------------------------------- receptor
  protected cambiarReceptor(campo: 'nombre' | 'documento' | 'entidad', valor: string) {
    this.receptor.update((r) => ({ ...r, [campo]: valor }));
  }

  // ---------------------------------------------------------------- guardar
  protected async guardar() {
    for (let p = 0; p < PASOS.length - 1; p++) {
      const e = this.errorDelPaso(p);
      if (e) {
        this.paso.set(p);
        this.mostrarErrores.set(true);
        this.avisos.error(e);
        return;
      }
    }
    this.enviando.set(true);
    this.errorEnvio.set(null);
    try {
      const datos = {
        uuid: this.registroId,
        fechaRegistro: this.fechaRegistro().toISOString(),
        sedeId: this.sedeId(),
        observaciones: this.observaciones().trim() || null,
        ...(this.ubicacion() ?? {}),
        detalles: this.lineas().map((l) => ({ clasificacionId: l.clasificacionId, recipienteId: l.recipienteId, fechaPesada: l.fechaPesada, pesoKg: leerPeso(l.peso) })),
        firma: this.modoFirma(),
        guardarComoMiFirma: this.modoFirma() === 'nueva' && this.guardarComoMiFirma(),
        receptor: this.conReceptor() ? { nombre: this.receptor().nombre.trim(), documento: this.receptor().documento.trim() || null, entidad: this.receptor().entidad.trim() || null } : null,
        ...(this.esAdmin() ? { esPrueba: this.esPrueba() } : {}),
      };
      let firmaResponsable: Blob | null = null;
      if (this.modoFirma() === 'nueva') {
        firmaResponsable = (await this.padResponsable()?.aPng()) ?? null;
        if (!firmaResponsable) throw new Error('Falta la firma del responsable');
      }
      const firmaReceptor = this.conReceptor() ? ((await this.padReceptor()?.aPng()) ?? null) : null;
      // Mismo uuid en cada intento: si la red falla después de guardar, reintentar no duplica.
      const r = await this.sincronizacion.guardar({
        datos,
        fotos: this.fotos().map((f) => f.blob),
        firmaResponsable,
        firmaReceptor,
        resumen: {
          totalKg: Math.round(this.totales().total * 100) / 100,
          lineas: this.lineas().length,
          fotos: this.fotos().length,
          sede: this.catalogos.sedes().find((s) => s.id === this.sedeId())?.nombre ?? null,
        },
      });
      if (r.tipo === 'enviado') this.resultado.set(r.registro);
      else this.pendiente.set({ registro: r.pendiente, motivo: r.motivo });
      if (r.tipo === 'enviado' && datos.guardarComoMiFirma) {
        const yo = await firstValueFrom(this.http.get<UsuarioPublico>('/api/auth/yo')).catch(() => null);
        if (yo) this.sesion.actualizarUsuario(yo);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      this.errorEnvio.set(e instanceof HttpErrorResponse ? mensajeDeError(e) : (e as Error).message);
    } finally {
      this.enviando.set(false);
    }
  }

  protected async descargarPdf(conFotos: boolean) {
    const r = this.resultado();
    if (!r) return;
    try {
      await abrirArchivo(this.http, `/api/registros/${r.id}/pdf${conFotos ? '?fotos=1' : ''}`, `Registro-${r.numero}.pdf`);
    } catch (e) {
      this.avisos.error(mensajeDeError(e));
    }
  }

  /** Empieza un registro nuevo desde cero. */
  protected otro() {
    this.fotos().forEach((f) => URL.revokeObjectURL(f.url));
    void this.router.navigateByUrl('/inicio', { skipLocationChange: true }).then(() => this.router.navigate(['/nueva-recoleccion']));
  }

  /** Para el aviso al salir con datos sin guardar. */
  tieneCambios(): boolean {
    if (this.resultado() || this.pendiente()) return false;
    return this.fotos().length > 0 || this.hayFirmaNueva() || this.lineas().some((l) => l.peso.trim() !== '') || this.observaciones().trim() !== '';
  }
}

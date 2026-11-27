import { DatePipe } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { CatalogosService } from '../../core/catalogos.service';
import { mensajeDeError } from '../../core/errores';
import type { Pagina, RegistroResumen, UsuarioPublico } from '../../core/modelos';
import { SesionService } from '../../core/sesion.service';
import { formatoKg } from '../../core/utilidades';
import { Icono } from '../../shared/icono';

interface Filtros {
  texto: string;
  desde: string;
  hasta: string;
  sedeId: string;
  clasificacionId: string;
  estado: string;
  responsableId: string;
}
const VACIOS: Filtros = { texto: '', desde: '', hasta: '', sedeId: '', clasificacionId: '', estado: '', responsableId: '' };

@Component({
  selector: 'app-registros',
  imports: [RouterLink, DatePipe, Icono],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './registros.html',
  styleUrl: './registros.scss',
})
export class Registros {
  private readonly http = inject(HttpClient);
  protected readonly catalogos = inject(CatalogosService);
  protected readonly sesion = inject(SesionService);
  protected readonly fmtKg = formatoKg;

  protected readonly esAdmin = computed(() => this.sesion.perfil() === 'administrador');
  protected readonly filtros = signal<Filtros>({ ...VACIOS });
  protected readonly verFiltros = signal(false);
  protected readonly items = signal<RegistroResumen[]>([]);
  protected readonly total = signal(0);
  protected readonly pagina = signal(1);
  protected readonly cargando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly responsables = signal<UsuarioPublico[]>([]);
  protected readonly hayMas = computed(() => this.items().length < this.total());
  protected readonly filtrosActivos = computed(() => Object.entries(this.filtros()).filter(([k, v]) => k !== 'texto' && v).length);
  private busqueda: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    void this.catalogos.cargar();
    void this.buscar();
    if (this.esAdmin()) {
      firstValueFrom(this.http.get<UsuarioPublico[]>('/api/usuarios'))
        .then((u) => this.responsables.set(u.filter((x) => x.perfil !== 'consulta')))
        .catch(() => undefined);
    }
  }

  protected cambiar(campo: keyof Filtros, valor: string) {
    this.filtros.update((f) => ({ ...f, [campo]: valor }));
    if (campo === 'texto') {
      // Espera a que termine de escribir.
      if (this.busqueda) clearTimeout(this.busqueda);
      this.busqueda = setTimeout(() => this.buscar(), 350);
    } else {
      void this.buscar();
    }
  }

  protected limpiar() {
    this.filtros.set({ ...VACIOS });
    void this.buscar();
  }

  protected async buscar(mas = false) {
    this.cargando.set(true);
    this.error.set(null);
    const pagina = mas ? this.pagina() + 1 : 1;
    let params = new HttpParams().set('pagina', pagina).set('tamano', 20);
    for (const [k, v] of Object.entries(this.filtros())) if (v) params = params.set(k, v.trim());
    try {
      const r = await firstValueFrom(this.http.get<Pagina<RegistroResumen>>('/api/registros', { params }));
      this.items.update((l) => (mas ? [...l, ...r.items] : r.items));
      this.total.set(r.total);
      this.pagina.set(pagina);
    } catch (e) {
      this.error.set(mensajeDeError(e));
    } finally {
      this.cargando.set(false);
    }
  }

  protected porcentaje(r: RegistroResumen) {
    return r.totalKg ? Math.round((r.kgAprovechable / r.totalKg) * 100) : 0;
  }
}

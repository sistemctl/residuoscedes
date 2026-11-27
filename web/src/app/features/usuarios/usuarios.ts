import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AvisosService } from '../../core/avisos.service';
import { mensajeDeError } from '../../core/errores';
import { NOMBRE_PERFIL, type Catalogos, type Perfil, type UsuarioPublico } from '../../core/modelos';
import { SesionService } from '../../core/sesion.service';
import { REGLA_CLAVE } from '../../shared/form-cambiar-clave';
import { Icono } from '../../shared/icono';

const DESCRIPCION_PERFIL: Record<Perfil, string> = {
  administrador: 'Todo: usuarios, identidad, catálogos, auditoría, registros y reportes.',
  responsable: 'Crea registros, toma fotos, firma y ve sus propios registros.',
  consulta: 'Solo analítica y reportes.',
};

@Component({
  selector: 'app-usuarios',
  imports: [ReactiveFormsModule, Icono, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './usuarios.html',
  styleUrl: './usuarios.scss',
})
export class Usuarios {
  private readonly http = inject(HttpClient);
  private readonly avisos = inject(AvisosService);
  protected readonly sesion = inject(SesionService);
  private readonly fb = inject(FormBuilder).nonNullable;

  protected readonly nombrePerfil = NOMBRE_PERFIL;
  protected readonly descripcionPerfil = DESCRIPCION_PERFIL;
  protected readonly perfiles: Perfil[] = ['administrador', 'responsable', 'consulta'];

  protected readonly usuarios = signal<UsuarioPublico[] | null>(null);
  protected readonly cargos = signal<Catalogos['cargos']>([]);
  protected readonly filtro = signal('');
  protected readonly errorCarga = signal<string | null>(null);
  protected readonly filtrados = computed(() => {
    const f = this.filtro().trim().toLowerCase();
    const lista = this.usuarios() ?? [];
    return f ? lista.filter((u) => `${u.nombre} ${u.usuario} ${u.cargo?.nombre ?? ''}`.toLowerCase().includes(f)) : lista;
  });

  /** Usuario en edición (null = nuevo). */
  protected readonly editando = signal<UsuarioPublico | null>(null);
  protected readonly paraClave = signal<UsuarioPublico | null>(null);
  protected readonly guardando = signal(false);
  protected readonly errorForm = signal<string | null>(null);

  private readonly dialogo = viewChild.required<ElementRef<HTMLDialogElement>>('dialogo');
  private readonly dialogoClave = viewChild.required<ElementRef<HTMLDialogElement>>('dialogoClave');

  protected readonly form = this.fb.group({
    usuario: ['', [Validators.required, Validators.pattern(/^[a-z0-9._-]{3,50}$/)]],
    nombre: ['', [Validators.required, Validators.maxLength(120)]],
    documento: ['', Validators.maxLength(20)],
    correo: ['', [Validators.email, Validators.maxLength(120)]],
    cargoId: [null as number | null],
    perfil: ['responsable' as Perfil, Validators.required],
    clave: ['', [Validators.required, Validators.pattern(REGLA_CLAVE)]],
    activo: [true],
  });
  protected readonly formClave = this.fb.group({ clave: ['', [Validators.required, Validators.pattern(REGLA_CLAVE)]] });

  constructor() {
    void this.cargar();
  }

  protected async cargar() {
    this.errorCarga.set(null);
    try {
      const [usuarios, catalogos] = await Promise.all([
        firstValueFrom(this.http.get<UsuarioPublico[]>('/api/usuarios')),
        firstValueFrom(this.http.get<Catalogos>('/api/catalogos')),
      ]);
      this.usuarios.set(usuarios);
      this.cargos.set(catalogos.cargos);
    } catch (e) {
      this.errorCarga.set(mensajeDeError(e));
    }
  }

  protected nuevo() {
    this.editando.set(null);
    this.errorForm.set(null);
    this.form.reset({ perfil: 'responsable', activo: true, cargoId: null });
    this.form.controls.usuario.enable();
    this.form.controls.clave.enable();
    this.dialogo().nativeElement.showModal();
  }

  protected editar(u: UsuarioPublico) {
    this.editando.set(u);
    this.errorForm.set(null);
    this.form.reset({
      usuario: u.usuario,
      nombre: u.nombre,
      documento: u.documento ?? '',
      correo: u.correo ?? '',
      cargoId: u.cargo?.id ?? null,
      perfil: u.perfil,
      clave: '',
      activo: u.activo,
    });
    this.form.controls.usuario.disable(); // el usuario de ingreso no cambia
    this.form.controls.clave.disable(); // se restablece aparte
    this.dialogo().nativeElement.showModal();
  }

  protected cerrar() {
    this.dialogo().nativeElement.close();
  }

  protected async guardar() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.errorForm.set('Revise los campos marcados.');
      return;
    }
    this.guardando.set(true);
    this.errorForm.set(null);
    const v = this.form.getRawValue();
    const datos = { nombre: v.nombre.trim(), documento: v.documento.trim() || null, correo: v.correo.trim() || null, cargoId: v.cargoId ? Number(v.cargoId) : null, perfil: v.perfil };
    try {
      const actual = this.editando();
      if (actual) {
        const r = await firstValueFrom(this.http.patch<UsuarioPublico>(`/api/usuarios/${actual.id}`, { ...datos, activo: v.activo }));
        this.usuarios.update((l) => l?.map((u) => (u.id === r.id ? r : u)) ?? null);
        this.avisos.exito(`Se actualizó a ${r.nombre}.`);
      } else {
        const r = await firstValueFrom(this.http.post<UsuarioPublico>('/api/usuarios', { ...datos, usuario: v.usuario.trim().toLowerCase(), clave: v.clave }));
        this.usuarios.update((l) => [...(l ?? []), r]);
        this.avisos.exito(`Usuario creado. ${r.nombre} deberá cambiar la contraseña al ingresar.`);
      }
      this.cerrar();
    } catch (e) {
      this.errorForm.set(mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected restablecer(u: UsuarioPublico) {
    this.paraClave.set(u);
    this.errorForm.set(null);
    this.formClave.reset();
    this.dialogoClave().nativeElement.showModal();
  }

  protected async guardarClave() {
    const u = this.paraClave();
    if (!u || this.formClave.invalid) {
      this.formClave.markAllAsTouched();
      return;
    }
    this.guardando.set(true);
    try {
      await firstValueFrom(this.http.post(`/api/usuarios/${u.id}/restablecer-clave`, this.formClave.getRawValue()));
      this.usuarios.update((l) => l?.map((x) => (x.id === u.id ? { ...x, debeCambiarPassword: true } : x)) ?? null);
      this.avisos.exito(`Contraseña restablecida. ${u.nombre} deberá cambiarla al ingresar.`);
      this.dialogoClave().nativeElement.close();
    } catch (e) {
      this.errorForm.set(mensajeDeError(e));
    } finally {
      this.guardando.set(false);
    }
  }

  protected cerrarClave() {
    this.dialogoClave().nativeElement.close();
  }

  protected esYo(u: UsuarioPublico) {
    return u.id === this.sesion.usuario()?.id;
  }
}

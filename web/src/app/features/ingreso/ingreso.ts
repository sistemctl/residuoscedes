import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { mensajeDeError } from '../../core/errores';
import { IdentidadService, NOMBRE_APP } from '../../core/identidad.service';
import { SesionService } from '../../core/sesion.service';
import { Icono } from '../../shared/icono';

@Component({
  selector: 'app-ingreso',
  imports: [ReactiveFormsModule, Icono],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ingreso.html',
  styleUrl: './ingreso.scss',
})
export class Ingreso {
  private readonly sesion = inject(SesionService);
  private readonly router = inject(Router);
  protected readonly identidad = inject(IdentidadService);
  protected readonly nombreApp = NOMBRE_APP;

  /** ?motivo=inactividad | expirada (viene de un cierre automático). */
  readonly motivo = input<string>();

  protected readonly enviando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly verClave = signal(false);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    usuario: ['', [Validators.required, Validators.maxLength(50)]],
    clave: ['', [Validators.required, Validators.maxLength(128)]],
  });

  constructor() {
    void this.identidad.cargar();
  }

  protected async ingresar() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.enviando.set(true);
    this.error.set(null);
    try {
      const { usuario, clave } = this.form.getRawValue();
      const u = await this.sesion.ingresar(usuario.trim(), clave);
      await this.router.navigateByUrl(u.debeCambiarPassword ? '/cambiar-clave' : '/inicio');
    } catch (e) {
      this.error.set(mensajeDeError(e, 'No fue posible ingresar. Intente de nuevo.'));
      this.form.controls.clave.reset();
    } finally {
      this.enviando.set(false);
    }
  }
}

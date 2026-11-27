import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, Validators, type ValidationErrors } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { mensajeDeError } from '../core/errores';
import type { RespuestaSesion } from '../core/modelos';
import { SesionService } from '../core/sesion.service';
import { Icono } from './icono';

/** Misma regla que el servidor (informe): 8 a 64 caracteres, con letras y números. */
export const REGLA_CLAVE = /^(?=.*[A-Za-zÁÉÍÓÚÑáéíóúñ])(?=.*\d).{8,64}$/;

function coinciden(g: AbstractControl): ValidationErrors | null {
  return g.get('nueva')?.value === g.get('confirmar')?.value ? null : { noCoinciden: true };
}

@Component({
  selector: 'app-form-cambiar-clave',
  imports: [ReactiveFormsModule, Icono],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form [formGroup]="form" (ngSubmit)="guardar()" novalidate class="formulario">
      <div class="campo">
        <label for="actual">Contraseña actual</label>
        <input id="actual" class="control" type="password" formControlName="actual" autocomplete="current-password" />
      </div>
      <div class="campo">
        <label for="nueva">Nueva contraseña</label>
        <input id="nueva" class="control" [type]="ver() ? 'text' : 'password'" formControlName="nueva" autocomplete="new-password" aria-describedby="reglas" />
        <ul id="reglas" class="reglas">
          <li [class.ok]="largo()"><app-icono [nombre]="largo() ? 'check' : 'info'" [tamano]="14" /> Entre 8 y 64 caracteres</li>
          <li [class.ok]="letras()"><app-icono [nombre]="letras() ? 'check' : 'info'" [tamano]="14" /> Al menos una letra</li>
          <li [class.ok]="numeros()"><app-icono [nombre]="numeros() ? 'check' : 'info'" [tamano]="14" /> Al menos un número</li>
        </ul>
      </div>
      <div class="campo">
        <label for="confirmar">Confirmar nueva contraseña</label>
        <input id="confirmar" class="control" [type]="ver() ? 'text' : 'password'" formControlName="confirmar" autocomplete="new-password" />
        @if (form.errors?.['noCoinciden'] && form.controls.confirmar.touched) {
          <span class="error-campo">Las contraseñas no coinciden</span>
        }
      </div>
      <label class="interruptor pequeno"><input type="checkbox" [checked]="ver()" (change)="ver.set(!ver())" /> Mostrar contraseñas</label>

      @if (error()) {
        <div class="aviso aviso-error" role="alert"><app-icono nombre="alerta" /> {{ error() }}</div>
      }
      <div class="acciones">
        <button type="submit" class="boton boton-primario" [disabled]="enviando()">
          @if (enviando()) {
            <span class="cargando" aria-hidden="true"></span>
          } @else {
            <app-icono nombre="llave" />
          }
          Cambiar contraseña
        </button>
      </div>
      <p class="ayuda">Al cambiarla se cerrarán sus sesiones abiertas en otros equipos.</p>
    </form>
  `,
  styles: `
    .formulario {
      display: grid;
      gap: 1rem;
    }
    .reglas {
      list-style: none;
      margin: 0.25rem 0 0;
      padding: 0;
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem 1rem;
      font-size: 0.82rem;
      color: var(--texto-tenue);
    }
    .reglas li {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
    }
    .reglas li.ok {
      color: var(--exito);
      font-weight: 600;
    }
    .ayuda {
      margin: 0;
      text-align: right;
    }
  `,
})
export class FormCambiarClave {
  private readonly http = inject(HttpClient);
  private readonly sesion = inject(SesionService);
  readonly cambiada = output<void>();

  protected readonly enviando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly ver = signal(false);

  protected readonly form = inject(FormBuilder).nonNullable.group(
    {
      actual: ['', Validators.required],
      nueva: ['', [Validators.required, Validators.pattern(REGLA_CLAVE)]],
      confirmar: ['', Validators.required],
    },
    { validators: coinciden },
  );

  private readonly nueva = toSignal(this.form.controls.nueva.valueChanges, { initialValue: '' });
  protected readonly largo = computed(() => this.nueva().length >= 8 && this.nueva().length <= 64);
  protected readonly letras = computed(() => /[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(this.nueva()));
  protected readonly numeros = computed(() => /\d/.test(this.nueva()));

  protected async guardar() {
    this.error.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      if (this.form.controls.actual.invalid) this.error.set('Escriba su contraseña actual.');
      else if (this.form.controls.nueva.invalid) this.error.set('La nueva contraseña no cumple las reglas.');
      return;
    }
    this.enviando.set(true);
    try {
      const { actual, nueva } = this.form.getRawValue();
      const r = await firstValueFrom(this.http.post<RespuestaSesion>('/api/auth/cambiar-clave', { actual, nueva }));
      this.sesion.guardar(r);
      this.form.reset();
      this.cambiada.emit();
    } catch (e) {
      this.error.set(mensajeDeError(e));
    } finally {
      this.enviando.set(false);
    }
  }
}

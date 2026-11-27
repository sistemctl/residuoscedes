import { Routes, type CanDeactivateFn } from '@angular/router';
import { autenticadoGuard, claveAlDiaGuard, invitadoGuard, perfilGuard } from './core/auth';
import { MENU, perfilesDe } from './core/menu';
import { Shell } from './layout/shell';

/** Pregunta antes de salir de un formulario con datos sin guardar. */
const sinCambiosPendientes: CanDeactivateFn<{ tieneCambios(): boolean }> = (c) =>
  !c.tieneCambios() || confirm('Tiene un registro sin guardar. ¿Salir y descartarlo?');

/** Pantallas de fases siguientes: por ahora muestran "Próximamente". */
const proximamente = MENU.filter((o) => o.fase).map((o) => ({
  path: o.ruta.slice(1),
  canActivate: [perfilGuard],
  data: { perfiles: o.perfiles, titulo: o.etiqueta, fase: o.fase, icono: o.icono },
  loadComponent: () => import('./features/proximamente/proximamente').then((m) => m.Proximamente),
}));

export const routes: Routes = [
  {
    path: 'ingresar',
    canActivate: [invitadoGuard],
    loadComponent: () => import('./features/ingreso/ingreso').then((m) => m.Ingreso),
  },
  {
    path: 'cambiar-clave',
    canActivate: [autenticadoGuard],
    loadComponent: () => import('./features/cambiar-clave/cambiar-clave').then((m) => m.CambiarClavePagina),
  },
  {
    path: '',
    component: Shell,
    canActivate: [autenticadoGuard, claveAlDiaGuard],
    canActivateChild: [perfilGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'inicio' },
      { path: 'inicio', loadComponent: () => import('./features/inicio/inicio').then((m) => m.Inicio) },
      { path: 'mi-cuenta', loadComponent: () => import('./features/mi-cuenta/mi-cuenta').then((m) => m.MiCuenta) },
      {
        path: 'usuarios',
        data: { perfiles: perfilesDe('usuarios') },
        loadComponent: () => import('./features/usuarios/usuarios').then((m) => m.Usuarios),
      },
      {
        path: 'identidad',
        data: { perfiles: perfilesDe('identidad') },
        loadComponent: () => import('./features/identidad/identidad').then((m) => m.IdentidadPagina),
      },
      {
        path: 'nueva-recoleccion',
        data: { perfiles: perfilesDe('nueva-recoleccion') },
        canDeactivate: [sinCambiosPendientes],
        loadComponent: () => import('./features/nueva-recoleccion/nueva-recoleccion').then((m) => m.NuevaRecoleccion),
      },
      {
        path: 'registros',
        data: { perfiles: perfilesDe('registros') },
        loadComponent: () => import('./features/registros/registros').then((m) => m.Registros),
      },
      {
        path: 'registros/:id',
        data: { perfiles: perfilesDe('registros') },
        loadComponent: () => import('./features/registros/registro-detalle').then((m) => m.RegistroDetallePagina),
      },
      {
        path: 'pendientes',
        data: { perfiles: perfilesDe('pendientes') },
        loadComponent: () => import('./features/pendientes/pendientes').then((m) => m.Pendientes),
      },
      {
        path: 'analitica',
        data: { perfiles: perfilesDe('analitica') },
        loadComponent: () => import('./features/analitica/analitica').then((m) => m.Analitica),
      },
      {
        path: 'reportes',
        data: { perfiles: perfilesDe('reportes') },
        loadComponent: () => import('./features/reportes/reportes').then((m) => m.Reportes),
      },
      {
        path: 'configuracion',
        data: { perfiles: perfilesDe('configuracion') },
        loadComponent: () => import('./features/configuracion/configuracion').then((m) => m.ConfiguracionPagina),
      },
      {
        path: 'auditoria',
        data: { perfiles: perfilesDe('auditoria') },
        loadComponent: () => import('./features/auditoria/auditoria').then((m) => m.AuditoriaPagina),
      },
      ...proximamente,
    ],
  },
  { path: '**', redirectTo: '' },
];

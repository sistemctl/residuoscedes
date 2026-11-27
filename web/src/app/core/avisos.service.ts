import { Injectable, signal } from '@angular/core';

export interface Aviso {
  id: number;
  tipo: 'exito' | 'error' | 'info';
  texto: string;
}

/** Mensajes breves (toasts) en la esquina de la pantalla. */
@Injectable({ providedIn: 'root' })
export class AvisosService {
  readonly avisos = signal<Aviso[]>([]);
  private siguiente = 1;

  exito(texto: string) {
    this.mostrar('exito', texto);
  }
  error(texto: string) {
    this.mostrar('error', texto, 7000);
  }
  info(texto: string) {
    this.mostrar('info', texto);
  }

  cerrar(id: number) {
    this.avisos.update((l) => l.filter((a) => a.id !== id));
  }

  private mostrar(tipo: Aviso['tipo'], texto: string, ms = 4500) {
    const id = this.siguiente++;
    this.avisos.update((l) => [...l.slice(-3), { id, tipo, texto }]);
    setTimeout(() => this.cerrar(id), ms);
  }
}

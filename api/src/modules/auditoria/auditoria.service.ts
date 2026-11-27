import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { InfoCliente } from '../../common/decorators.js';
import { Auditoria } from '../../entities/index.js';

export interface EventoAuditoria {
  accion: string;
  usuario?: { id: number; nombre: string } | null;
  entidad?: string;
  entidadId?: string | number;
  detalle?: object;
  cliente?: InfoCliente;
}

export interface FiltroAuditoria {
  desde?: string;
  hasta?: string;
  accion?: string;
  usuarioId?: number;
  texto?: string;
  pagina: number;
  tamano: number;
}

@Injectable()
export class AuditoriaService {
  private readonly logger = new Logger(AuditoriaService.name);

  constructor(@InjectRepository(Auditoria) private readonly repo: Repository<Auditoria>) {}

  /** Registra la acción. Un fallo al auditar se informa en el log pero no tumba la operación. */
  async registrar(e: EventoAuditoria): Promise<void> {
    try {
      await this.repo.insert({
        accion: e.accion,
        usuarioId: e.usuario?.id ?? null,
        usuarioNombre: e.usuario?.nombre ?? null,
        entidad: e.entidad ?? null,
        entidadId: e.entidadId !== undefined ? String(e.entidadId) : null,
        detalle: e.detalle ?? null,
        ip: e.cliente?.ip ?? null,
        dispositivo: e.cliente?.dispositivo ?? null,
      });
    } catch (error) {
      this.logger.error(`No se pudo registrar la auditoría "${e.accion}"`, error as Error);
    }
  }

  async listar(f: FiltroAuditoria) {
    const q = this.repo.createQueryBuilder('a');
    // Fechas en hora de Colombia (UTC-5): el día completo local.
    if (f.desde) q.andWhere('a.fecha >= :desde', { desde: new Date(`${f.desde}T05:00:00Z`) });
    if (f.hasta) q.andWhere('a.fecha < :hasta', { hasta: new Date(Date.parse(`${f.hasta}T05:00:00Z`) + 86_400_000) });
    if (f.accion) {
      if (f.accion.endsWith('.')) q.andWhere('a.accion LIKE :acc', { acc: `${f.accion.replace(/[%_]/g, '\\$&')}%` });
      else q.andWhere('a.accion = :acc', { acc: f.accion });
    }
    if (f.usuarioId) q.andWhere('a.usuario_id = :u', { u: f.usuarioId });
    if (f.texto) q.andWhere('(a.usuario_nombre LIKE :t OR a.ip LIKE :t OR a.entidad_id = :exacto)', { t: `%${f.texto.replace(/[%_]/g, '\\$&')}%`, exacto: f.texto });
    const [items, total] = await q
      .orderBy('a.fecha', 'DESC')
      .addOrderBy('a.id', 'DESC')
      .skip((f.pagina - 1) * f.tamano)
      .take(f.tamano)
      .getManyAndCount();
    return { items, total, pagina: f.pagina, tamano: f.tamano };
  }
}

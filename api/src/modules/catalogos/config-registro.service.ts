import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Clasificacion, Recipiente } from '../../entities/index.js';
import { ParametrosService } from '../parametros/parametros.service.js';

interface ParametrosRegistroGuardados {
  maxFotos: number;
  minutosEdicion: number;
  /** Por nombre (seed) o por id (cuando se configuren desde la app). */
  lineasPorDefecto: { clasificacion?: string; recipiente?: string; clasificacionId?: number; recipienteId?: number }[];
}

export interface ParametrosRegistro {
  maxFotos: number;
  minutosEdicion: number;
  lineasPorDefecto: { clasificacionId: number; recipienteId: number }[];
}

const POR_DEFECTO: ParametrosRegistroGuardados = { maxFotos: 10, minutosEdicion: 1440, lineasPorDefecto: [] };

@Injectable()
export class ConfigRegistroService {
  constructor(
    private readonly parametros: ParametrosService,
    @InjectRepository(Clasificacion) private readonly clasificaciones: Repository<Clasificacion>,
    @InjectRepository(Recipiente) private readonly recipientes: Repository<Recipiente>,
  ) {}

  async obtener(): Promise<ParametrosRegistro> {
    const p = await this.parametros.obtener<ParametrosRegistroGuardados>('registro', POR_DEFECTO);
    const [clas, recs] = await Promise.all([this.clasificaciones.find({ where: { activo: true } }), this.recipientes.find({ where: { activo: true } })]);
    const lineas = (p.lineasPorDefecto ?? [])
      .map((l) => {
        const c = clas.find((x) => x.id === l.clasificacionId || x.nombre === l.clasificacion);
        const r = recs.find((x) => x.id === l.recipienteId || x.nombre === l.recipiente) ?? recs.find((x) => x.id === c?.recipienteDefectoId);
        return c && r ? { clasificacionId: c.id, recipienteId: r.id } : null;
      })
      .filter((l): l is { clasificacionId: number; recipienteId: number } => l !== null);
    return {
      maxFotos: Math.min(Math.max(Number(p.maxFotos) || 10, 0), 30),
      minutosEdicion: Math.max(Number(p.minutosEdicion) || 0, 0),
      lineasPorDefecto: lineas,
    };
  }
}

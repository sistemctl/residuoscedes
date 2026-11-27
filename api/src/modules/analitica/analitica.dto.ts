import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

export const AGRUPACIONES = ['dia', 'semana', 'mes', 'anio'] as const;
export type Agrupacion = (typeof AGRUPACIONES)[number];

const aBooleano = ({ value }: { value: unknown }) => value === true || value === 'true' || value === '1';

/** Filtros globales de analítica y reportes (todos opcionales). */
export class FiltrosAnaliticaDto {
  /** Por defecto: desde el primer día del mes actual. */
  @IsOptional() @IsDateString({ strict: true }, { message: 'Fecha inicial no válida (AAAA-MM-DD)' }) desde?: string;
  /** Por defecto: hoy. */
  @IsOptional() @IsDateString({ strict: true }, { message: 'Fecha final no válida (AAAA-MM-DD)' }) hasta?: string;
  @IsOptional() @Type(() => Number) @IsInt() sedeId?: number;
  @IsOptional() @Type(() => Number) @IsInt() clasificacionId?: number;
  @IsOptional() @Type(() => Number) @IsInt() recipienteId?: number;
  @IsOptional() @Type(() => Number) @IsInt() responsableId?: number;
  /** Agrupación de la serie de tiempo; si se omite se elige según el largo del periodo. */
  @IsOptional() @IsIn(AGRUPACIONES) agrupacion?: Agrupacion;
}

export class OpcionesReportePdfDto extends FiltrosAnaliticaDto {
  /** Incluir la firma del responsable en el listado de registros. */
  @IsOptional() @Transform(aBooleano) @IsBoolean() firmas?: boolean;
  /** Incluir un anexo con las fotos de evidencia (miniaturas). */
  @IsOptional() @Transform(aBooleano) @IsBoolean() fotos?: boolean;
}

export class AnioDto {
  @Type(() => Number) @IsInt({ message: 'Indique el año' }) @Min(2000) @Max(2100) anio: number;
  @IsOptional() @Type(() => Number) @IsInt() sedeId?: number;
}

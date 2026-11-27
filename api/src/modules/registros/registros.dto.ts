import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { EstadoRegistro } from '../../entities/index.js';

const recortar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const vacioANull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);

export class LineaDto {
  @IsInt({ message: 'Seleccione la clasificación de cada línea' }) clasificacionId: number;
  @IsInt({ message: 'Seleccione el color / recipiente de cada línea' }) recipienteId: number;
  @IsDateString({ strict: true }, { message: 'La fecha de cada pesada debe tener el formato AAAA-MM-DD' })
  @Transform(({ value }) => (typeof value === 'string' ? value.slice(0, 10) : value))
  fechaPesada: string;
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'El peso debe ser un número con máximo 2 decimales' })
  @Min(0.01, { message: 'El peso de cada línea debe ser mayor que 0' })
  @Max(99_999_999.99, { message: 'El peso es demasiado grande' })
  pesoKg: number;
}

export class ReceptorDto {
  @Transform(recortar) @IsString() @MinLength(3, { message: 'Escriba el nombre de quien recibe' }) @MaxLength(120) nombre: string;
  @IsOptional() @Transform(vacioANull) @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(20) documento?: string | null;
  @IsOptional() @Transform(vacioANull) @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(120) entidad?: string | null;
}

/** Datos del registro (campo "datos" del formulario multipart; las fotos y firmas van como archivos). */
export class CrearRegistroDto {
  /** Generado en el dispositivo: si se reenvía, no se duplica. */
  @IsUUID('all', { message: 'Identificador del registro no válido' }) uuid: string;
  @IsISO8601({ strict: true }, { message: 'Fecha del registro no válida' }) fechaRegistro: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() sedeId?: number | null;
  @IsOptional() @Transform(vacioANull) @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(2000) observaciones?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsLatitude() latitud?: number | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsLongitude() longitud?: number | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() @Min(0) @Max(100_000) precisionM?: number | null;

  @ValidateNested({ each: true })
  @Type(() => LineaDto)
  @ArrayMinSize(1, { message: 'Agregue al menos un material con su peso' })
  @ArrayMaxSize(50, { message: 'Máximo 50 líneas por registro' })
  detalles: LineaDto[];

  /** 'registrada': usa la firma de "Mi cuenta"; 'nueva': viene el archivo firmaResponsable. */
  @IsIn(['registrada', 'nueva'], { message: 'Indique cómo firma el responsable' }) firma: 'registrada' | 'nueva';
  @IsOptional() @IsBoolean() guardarComoMiFirma?: boolean;

  @IsOptional() @ValidateIf((_, v) => v !== null) @ValidateNested() @Type(() => ReceptorDto) receptor?: ReceptorDto | null;

  @IsOptional() @IsBoolean() esPrueba?: boolean;
  @IsOptional() @IsBoolean() creadoSinConexion?: boolean;
}

export class EditarRegistroDto {
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() sedeId?: number | null;
  @IsOptional() @Transform(vacioANull) @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(2000) observaciones?: string | null;
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => LineaDto)
  @ArrayMinSize(1, { message: 'Debe quedar al menos un material' })
  @ArrayMaxSize(50)
  detalles?: LineaDto[];
  @IsOptional() @ValidateIf((_, v) => v !== null) @ValidateNested() @Type(() => ReceptorDto) receptor?: ReceptorDto | null;
  @IsOptional() @IsBoolean() esPrueba?: boolean;
  /** Motivo del cambio (queda en la auditoría). */
  @IsOptional() @Transform(vacioANull) @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(255) motivo?: string | null;
}

export class AnularRegistroDto {
  @Transform(recortar) @IsString() @MinLength(5, { message: 'Explique el motivo de la anulación (mínimo 5 caracteres)' }) @MaxLength(255) motivo: string;
}

export class FiltroRegistrosDto {
  @IsOptional() @IsDateString({ strict: true }) desde?: string;
  @IsOptional() @IsDateString({ strict: true }) hasta?: string;
  @IsOptional() @Type(() => Number) @IsInt() sedeId?: number;
  @IsOptional() @Type(() => Number) @IsInt() clasificacionId?: number;
  @IsOptional() @Type(() => Number) @IsInt() recipienteId?: number;
  @IsOptional() @Type(() => Number) @IsInt() responsableId?: number;
  @IsOptional() @IsEnum(EstadoRegistro) estado?: EstadoRegistro;
  /** Busca por Registro N°, responsable u observaciones. */
  @IsOptional() @Transform(recortar) @IsString() @MaxLength(100) texto?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) pagina = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) tamano = 20;
}

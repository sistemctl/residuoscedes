import { Controller, Get, Global, Module, Query } from '@nestjs/common';
import { InjectDataSource, TypeOrmModule } from '@nestjs/typeorm';
import { Transform, Type } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { DataSource } from 'typeorm';
import { Perfiles } from '../../common/decorators.js';
import { Perfil } from '../../common/perfil.js';
import { Auditoria } from '../../entities/index.js';
import { AuditoriaService } from './auditoria.service.js';

class FiltroAuditoriaDto {
  @IsOptional() @IsDateString({ strict: true }) desde?: string;
  @IsOptional() @IsDateString({ strict: true }) hasta?: string;
  /** Acción exacta (registro.crear) o grupo con punto final (registro.). */
  @IsOptional() @IsString() @MaxLength(60) accion?: string;
  @IsOptional() @Type(() => Number) @IsInt() usuarioId?: number;
  /** Busca en el usuario, la IP o el identificador del elemento afectado. */
  @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MaxLength(80) texto?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) pagina = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) tamano = 50;
}

@Controller('auditoria')
@Perfiles(Perfil.Administrador)
class AuditoriaController {
  constructor(
    private readonly auditoria: AuditoriaService,
    @InjectDataSource() private readonly ds: DataSource,
  ) {}

  @Get()
  listar(@Query() f: FiltroAuditoriaDto) {
    return this.auditoria.listar(f);
  }

  /** Acciones distintas registradas y usuarios que aparecen (para los filtros). */
  @Get('opciones')
  async opciones() {
    const [acciones, usuarios] = await Promise.all([
      this.ds.query('SELECT accion, COUNT(*) AS veces FROM auditoria GROUP BY accion ORDER BY accion'),
      this.ds.query('SELECT DISTINCT usuario_id AS id, usuario_nombre AS nombre FROM auditoria WHERE usuario_id IS NOT NULL ORDER BY usuario_nombre'),
    ]);
    return {
      acciones: (acciones as { accion: string; veces: string }[]).map((a) => ({ accion: a.accion, veces: Number(a.veces) })),
      usuarios: (usuarios as { id: number; nombre: string }[]).filter((u, i, l) => l.findIndex((x) => x.id === u.id) === i),
    };
  }
}

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([Auditoria])],
  controllers: [AuditoriaController],
  providers: [AuditoriaService],
  exports: [AuditoriaService],
})
export class AuditoriaModule {}

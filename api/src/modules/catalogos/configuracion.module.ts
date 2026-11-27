import { Body, ConflictException, Controller, Get, Injectable, Module, NotFoundException, Param, ParseEnumPipe, ParseIntPipe, Patch, Post, Put, UnprocessableEntityException } from '@nestjs/common';
import { InjectDataSource, TypeOrmModule } from '@nestjs/typeorm';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsBoolean, IsEnum, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { DataSource, QueryFailedError, type EntityTarget, type ObjectLiteral } from 'typeorm';
import { Cliente, Perfiles, UsuarioActual, type InfoCliente } from '../../common/decorators.js';
import { Perfil } from '../../common/perfil.js';
import type { UsuarioSesion } from '../../common/tipos.js';
import { Cargo, Clasificacion, Recipiente, Sede, TipoResiduo } from '../../entities/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { ParametrosService } from '../parametros/parametros.service.js';
import { CatalogosModule } from './catalogos.module.js';
import { ConfigRegistroService } from './config-registro.service.js';

const recortar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const vacioANull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);
const HEX = /^#[0-9A-Fa-f]{6}$/;

const TIPOS = { cargos: 'cargos', sedes: 'sedes', recipientes: 'recipientes', clasificaciones: 'clasificaciones' } as const;
type TipoCatalogo = keyof typeof TIPOS;
const ENTIDAD: Record<TipoCatalogo, EntityTarget<ObjectLiteral>> = { cargos: Cargo, sedes: Sede, recipientes: Recipiente, clasificaciones: Clasificacion };

/** Un solo DTO con los campos posibles; cada catálogo usa los suyos (los demás se ignoran). */
class ElementoCatalogoDto {
  @IsOptional() @Transform(recortar) @IsString() @MinLength(2, { message: 'El nombre debe tener al menos 2 caracteres' }) @MaxLength(120) nombre?: string;
  @IsOptional() @Transform(vacioANull) @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(255) descripcion?: string | null;
  @IsOptional() @IsBoolean() activo?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(999) orden?: number;
  // Recipientes
  @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.toUpperCase() : value)) @Matches(HEX, { message: 'Color de fondo no válido (#RRGGBB)' }) colorFondo?: string;
  @IsOptional() @Transform(({ value }) => (typeof value === 'string' ? value.toUpperCase() : value)) @Matches(HEX, { message: 'Color de borde no válido (#RRGGBB)' }) colorBorde?: string;
  // Clasificaciones
  @IsOptional() @IsEnum(TipoResiduo, { message: 'Tipo no válido: aprovechable, no aprovechable o peligroso' }) tipo?: TipoResiduo;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() recipienteDefectoId?: number | null;
}

const CAMPOS: Record<TipoCatalogo, (keyof ElementoCatalogoDto)[]> = {
  cargos: ['nombre', 'activo'],
  sedes: ['nombre', 'descripcion', 'activo'],
  recipientes: ['nombre', 'colorFondo', 'colorBorde', 'orden', 'activo'],
  clasificaciones: ['nombre', 'tipo', 'descripcion', 'recipienteDefectoId', 'orden', 'activo'],
};

class LineaDefectoDto {
  @IsInt() clasificacionId: number;
  @IsInt() recipienteId: number;
}

class ParametrosRegistroDto {
  @Type(() => Number) @IsInt() @Min(0, { message: 'El máximo de fotos va de 0 a 30' }) @Max(30, { message: 'El máximo de fotos va de 0 a 30' }) maxFotos: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(10_080, { message: 'El plazo de edición máximo es 7 días (10.080 minutos)' }) minutosEdicion: number;
  @ValidateNested({ each: true }) @Type(() => LineaDefectoDto) @ArrayMaxSize(10, { message: 'Máximo 10 líneas sugeridas' }) lineasPorDefecto: LineaDefectoDto[];
}

@Injectable()
class ConfiguracionService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly parametros: ParametrosService,
    private readonly configRegistro: ConfigRegistroService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** Todos los catálogos, con los inactivos y cuántas veces se ha usado cada elemento. */
  async todos() {
    const [cargos, sedes, recipientes, clasificaciones] = await Promise.all([
      this.ds.query('SELECT c.*, (SELECT COUNT(*) FROM usuarios u WHERE u.cargo_id = c.id) AS usos FROM cargos c ORDER BY c.activo DESC, c.nombre'),
      this.ds.query('SELECT s.*, (SELECT COUNT(*) FROM registros r WHERE r.sede_id = s.id) AS usos FROM sedes s ORDER BY s.activo DESC, s.nombre'),
      this.ds.query('SELECT x.*, (SELECT COUNT(*) FROM registro_detalles d WHERE d.recipiente_id = x.id) AS usos FROM recipientes x ORDER BY x.activo DESC, x.orden, x.nombre'),
      this.ds.query('SELECT x.*, (SELECT COUNT(*) FROM registro_detalles d WHERE d.clasificacion_id = x.id) AS usos FROM clasificaciones x ORDER BY x.activo DESC, x.orden, x.nombre'),
    ]);
    const normalizar = (filas: Record<string, unknown>[]) =>
      filas.map((f) => {
        const salida: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(f)) salida[k.replace(/_([a-z])/g, (_, l: string) => l.toUpperCase())] = k === 'activo' ? !!Number(v) : ['usos', 'orden', 'id', 'recipiente_defecto_id'].includes(k) && v !== null ? Number(v) : v;
        return salida;
      });
    return { cargos: normalizar(cargos), sedes: normalizar(sedes), recipientes: normalizar(recipientes), clasificaciones: normalizar(clasificaciones), parametrosRegistro: await this.configRegistro.obtener() };
  }

  private datos(tipo: TipoCatalogo, dto: ElementoCatalogoDto) {
    const salida: Record<string, unknown> = {};
    for (const campo of CAMPOS[tipo]) if (dto[campo] !== undefined) salida[campo] = dto[campo];
    return salida;
  }

  private async validar(tipo: TipoCatalogo, datos: Record<string, unknown>) {
    if (tipo === 'clasificaciones' && datos['recipienteDefectoId']) {
      if (!(await this.ds.getRepository(Recipiente).existsBy({ id: datos['recipienteDefectoId'] as number }))) throw new UnprocessableEntityException('El recipiente por defecto no existe');
    }
  }

  async crear(tipo: TipoCatalogo, dto: ElementoCatalogoDto, u: UsuarioSesion, cliente: InfoCliente) {
    const datos = this.datos(tipo, dto);
    if (!datos['nombre']) throw new UnprocessableEntityException('Escriba el nombre');
    if (tipo === 'clasificaciones' && !datos['tipo']) throw new UnprocessableEntityException('Indique si es aprovechable, no aprovechable o peligroso');
    await this.validar(tipo, datos);
    const id = await this.guardando(datos['nombre'] as string, async () => (await this.ds.getRepository(ENTIDAD[tipo]).insert(datos)).identifiers[0].id as number);
    await this.auditoria.registrar({ accion: 'catalogo.crear', usuario: u, entidad: tipo, entidadId: id, detalle: datos, cliente });
    return this.ds.getRepository(ENTIDAD[tipo]).findOneBy({ id });
  }

  async editar(tipo: TipoCatalogo, id: number, dto: ElementoCatalogoDto, u: UsuarioSesion, cliente: InfoCliente) {
    const repo = this.ds.getRepository(ENTIDAD[tipo]);
    const antes = await repo.findOneBy({ id });
    if (!antes) throw new NotFoundException('Elemento no encontrado');
    const datos = this.datos(tipo, dto);
    await this.validar(tipo, datos);
    if (Object.keys(datos).length) await this.guardando((datos['nombre'] as string) ?? antes['nombre'], () => repo.update(id, datos));
    await this.auditoria.registrar({ accion: 'catalogo.editar', usuario: u, entidad: tipo, entidadId: id, detalle: { antes, cambios: datos }, cliente });
    return repo.findOneBy({ id });
  }

  private async guardando<T>(nombre: string, accion: () => Promise<T>): Promise<T> {
    try {
      return await accion();
    } catch (e) {
      if (e instanceof QueryFailedError && (e as QueryFailedError & { driverError?: { code?: string } }).driverError?.code === 'ER_DUP_ENTRY') throw new ConflictException(`Ya existe "${nombre}"`);
      throw e;
    }
  }

  async guardarParametros(dto: ParametrosRegistroDto, u: UsuarioSesion, cliente: InfoCliente) {
    const antes = await this.configRegistro.obtener();
    for (const l of dto.lineasPorDefecto) {
      const [c, r] = await Promise.all([this.ds.getRepository(Clasificacion).existsBy({ id: l.clasificacionId, activo: true }), this.ds.getRepository(Recipiente).existsBy({ id: l.recipienteId, activo: true })]);
      if (!c || !r) throw new UnprocessableEntityException('Una línea sugerida usa una clasificación o un recipiente inexistente o inactivo');
    }
    const valor = { maxFotos: dto.maxFotos, minutosEdicion: dto.minutosEdicion, lineasPorDefecto: dto.lineasPorDefecto.map((l) => ({ clasificacionId: l.clasificacionId, recipienteId: l.recipienteId })) };
    await this.parametros.guardar('registro', valor, u.id);
    await this.auditoria.registrar({ accion: 'configuracion.registro', usuario: u, entidad: 'parametros', entidadId: 'registro', detalle: { antes, despues: valor }, cliente });
    return this.configRegistro.obtener();
  }
}

const tipoPipe = new ParseEnumPipe(TIPOS);

/** Configuración del programa sin modificar el código fuente (solo administrador). */
@Controller('configuracion')
@Perfiles(Perfil.Administrador)
class ConfiguracionController {
  constructor(private readonly servicio: ConfiguracionService) {}

  @Get()
  todos() {
    return this.servicio.todos();
  }

  @Post('catalogos/:tipo')
  crear(@Param('tipo', tipoPipe) tipo: TipoCatalogo, @Body() dto: ElementoCatalogoDto, @UsuarioActual() u: UsuarioSesion, @Cliente() c: InfoCliente) {
    return this.servicio.crear(tipo, dto, u, c);
  }

  @Patch('catalogos/:tipo/:id')
  editar(@Param('tipo', tipoPipe) tipo: TipoCatalogo, @Param('id', ParseIntPipe) id: number, @Body() dto: ElementoCatalogoDto, @UsuarioActual() u: UsuarioSesion, @Cliente() c: InfoCliente) {
    return this.servicio.editar(tipo, id, dto, u, c);
  }

  @Put('registro')
  parametros(@Body() dto: ParametrosRegistroDto, @UsuarioActual() u: UsuarioSesion, @Cliente() c: InfoCliente) {
    return this.servicio.guardarParametros(dto, u, c);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Cargo, Sede, Recipiente, Clasificacion]), CatalogosModule],
  controllers: [ConfiguracionController],
  providers: [ConfiguracionService],
})
export class ConfiguracionModule {}

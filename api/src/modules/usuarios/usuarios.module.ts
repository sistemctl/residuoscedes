import { Body, ConflictException, Controller, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseIntPipe, Patch, Post, UnprocessableEntityException } from '@nestjs/common';
import { InjectDataSource, InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { cifrarClave, MENSAJE_REGLA_CLAVE, REGLA_CLAVE } from '../../common/claves.js';
import { Cliente, Perfiles, UsuarioActual, type InfoCliente } from '../../common/decorators.js';
import { Perfil } from '../../common/perfil.js';
import type { UsuarioSesion } from '../../common/tipos.js';
import { Cargo, Usuario } from '../../entities/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { aUsuarioPublico } from './usuario-publico.js';

const recortar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const vacioANull = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? null : typeof value === 'string' ? value.trim() : value);

class CrearUsuarioDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @Matches(/^[a-z0-9._-]{3,50}$/, { message: 'El usuario debe tener de 3 a 50 caracteres: letras minúsculas, números, punto, guion o guion bajo' })
  usuario: string;
  @Transform(recortar) @IsString() @IsNotEmpty({ message: 'Escriba el nombre completo' }) @MaxLength(120) nombre: string;
  @IsOptional() @Transform(vacioANull) @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(20) documento?: string | null;
  @IsOptional() @Transform(vacioANull) @ValidateIf((_, v) => v !== null) @IsEmail({}, { message: 'Correo no válido' }) @MaxLength(120) correo?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() cargoId?: number | null;
  @IsEnum(Perfil, { message: 'Perfil no válido' }) perfil: Perfil;
  @IsString() @Matches(REGLA_CLAVE, { message: MENSAJE_REGLA_CLAVE }) clave: string;
}

class EditarUsuarioDto {
  @IsOptional() @Transform(recortar) @IsString() @IsNotEmpty() @MaxLength(120) nombre?: string;
  @IsOptional() @Transform(vacioANull) @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(20) documento?: string | null;
  @IsOptional() @Transform(vacioANull) @ValidateIf((_, v) => v !== null) @IsEmail({}, { message: 'Correo no válido' }) @MaxLength(120) correo?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() cargoId?: number | null;
  @IsOptional() @IsEnum(Perfil, { message: 'Perfil no válido' }) perfil?: Perfil;
  @IsOptional() @IsBoolean() activo?: boolean;
}

class RestablecerClaveDto {
  @IsString() @Matches(REGLA_CLAVE, { message: MENSAJE_REGLA_CLAVE }) clave: string;
}

@Injectable()
class UsuariosService {
  constructor(
    @InjectRepository(Usuario) private readonly usuarios: Repository<Usuario>,
    @InjectRepository(Cargo) private readonly cargos: Repository<Cargo>,
    @InjectDataSource() private readonly ds: DataSource,
    private readonly auth: AuthService,
    private readonly auditoria: AuditoriaService,
  ) {}

  async listar() {
    const lista = await this.usuarios.find({ relations: { cargo: true }, order: { activo: 'DESC', nombre: 'ASC' } });
    return lista.map(aUsuarioPublico);
  }

  async crear(dto: CrearUsuarioDto, admin: UsuarioSesion, cliente: InfoCliente) {
    await this.validarCargo(dto.cargoId);
    try {
      const { identifiers } = await this.usuarios.insert({
        usuario: dto.usuario,
        nombre: dto.nombre,
        documento: dto.documento ?? null,
        correo: dto.correo ?? null,
        cargoId: dto.cargoId ?? null,
        perfil: dto.perfil,
        passwordHash: await cifrarClave(dto.clave),
        debeCambiarPassword: true,
      });
      const id = identifiers[0].id as number;
      await this.auditoria.registrar({ accion: 'usuario.crear', usuario: admin, entidad: 'usuario', entidadId: id, detalle: { usuario: dto.usuario, perfil: dto.perfil }, cliente });
      return this.obtener(id);
    } catch (e) {
      if (e instanceof QueryFailedError && (e as QueryFailedError & { driverError?: { code?: string } }).driverError?.code === 'ER_DUP_ENTRY') {
        throw new ConflictException(`El usuario "${dto.usuario}" ya existe`);
      }
      throw e;
    }
  }

  async editar(id: number, dto: EditarUsuarioDto, admin: UsuarioSesion, cliente: InfoCliente) {
    const antes = await this.usuarios.findOne({ where: { id }, relations: { cargo: true } });
    if (!antes) throw new NotFoundException('Usuario no encontrado');
    if (id === admin.id && (dto.activo === false || (dto.perfil && dto.perfil !== Perfil.Administrador))) {
      throw new UnprocessableEntityException('No puede desactivarse ni quitarse el perfil de administrador a sí mismo');
    }
    await this.validarCargo(dto.cargoId);
    const cambios: Partial<Usuario> = {};
    for (const k of ['nombre', 'documento', 'correo', 'cargoId', 'perfil', 'activo'] as const) {
      if (dto[k] !== undefined) (cambios as Record<string, unknown>)[k] = dto[k];
    }
    const cierraSesiones = (dto.perfil !== undefined && dto.perfil !== antes.perfil) || dto.activo === false;
    await this.ds.transaction(async (m) => {
      if (Object.keys(cambios).length) await m.getRepository(Usuario).update(id, cambios);
      // Informe: al cambiar el perfil o desactivar, se cierran sus sesiones abiertas.
      if (cierraSesiones) await this.auth.cerrarSesionesDe(id, m);
    });
    await this.auditoria.registrar({ accion: 'usuario.editar', usuario: admin, entidad: 'usuario', entidadId: id, detalle: cambios, cliente });
    return this.obtener(id);
  }

  async restablecerClave(id: number, clave: string, admin: UsuarioSesion, cliente: InfoCliente) {
    const existe = await this.usuarios.existsBy({ id });
    if (!existe) throw new NotFoundException('Usuario no encontrado');
    await this.ds.transaction(async (m) => {
      await m.getRepository(Usuario).update(id, { passwordHash: await cifrarClave(clave), debeCambiarPassword: true });
      await this.auth.cerrarSesionesDe(id, m);
    });
    await this.auditoria.registrar({ accion: 'usuario.restablecer_clave', usuario: admin, entidad: 'usuario', entidadId: id, cliente });
  }

  private async obtener(id: number) {
    return aUsuarioPublico(await this.usuarios.findOneOrFail({ where: { id }, relations: { cargo: true } }));
  }

  private async validarCargo(cargoId: number | null | undefined) {
    if (cargoId && !(await this.cargos.existsBy({ id: cargoId }))) throw new UnprocessableEntityException('El cargo seleccionado no existe');
  }
}

@Controller('usuarios')
@Perfiles(Perfil.Administrador)
class UsuariosController {
  constructor(private readonly servicio: UsuariosService) {}

  @Get()
  listar() {
    return this.servicio.listar();
  }

  @Post()
  crear(@Body() dto: CrearUsuarioDto, @UsuarioActual() admin: UsuarioSesion, @Cliente() cliente: InfoCliente) {
    return this.servicio.crear(dto, admin, cliente);
  }

  @Patch(':id')
  editar(@Param('id', ParseIntPipe) id: number, @Body() dto: EditarUsuarioDto, @UsuarioActual() admin: UsuarioSesion, @Cliente() cliente: InfoCliente) {
    return this.servicio.editar(id, dto, admin, cliente);
  }

  @Post(':id/restablecer-clave')
  @HttpCode(204)
  async restablecer(@Param('id', ParseIntPipe) id: number, @Body() dto: RestablecerClaveDto, @UsuarioActual() admin: UsuarioSesion, @Cliente() cliente: InfoCliente) {
    await this.servicio.restablecerClave(id, dto.clave, admin, cliente);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Usuario, Cargo]), AuthModule],
  controllers: [UsuariosController],
  providers: [UsuariosService],
})
export class UsuariosModule {}

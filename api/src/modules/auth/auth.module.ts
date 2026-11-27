import { Body, Controller, Get, HttpCode, Module, Post } from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Throttle } from '@nestjs/throttler';
import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import { Repository } from 'typeorm';
import { MENSAJE_REGLA_CLAVE, REGLA_CLAVE } from '../../common/claves.js';
import { Cliente, PermitirSinCambioClave, Publica, UsuarioActual, type InfoCliente } from '../../common/decorators.js';
import type { UsuarioSesion } from '../../common/tipos.js';
import { IntentoIngreso, Sesion, Usuario } from '../../entities/index.js';
import { env } from '../../config/env.js';
import { aUsuarioPublico } from '../usuarios/usuario-publico.js';
import { AuthService } from './auth.service.js';

class IngresoDto {
  @IsString() @IsNotEmpty({ message: 'Escriba su usuario' }) @MaxLength(50) usuario: string;
  @IsString() @IsNotEmpty({ message: 'Escriba su contraseña' }) @MaxLength(128) clave: string;
}

class RenovarDto {
  @IsString() @IsNotEmpty() @MaxLength(200) tokenRenovacion: string;
}

class CambiarClaveDto {
  @IsString() @IsNotEmpty({ message: 'Escriba su contraseña actual' }) @MaxLength(128) actual: string;
  @IsString() @Matches(REGLA_CLAVE, { message: MENSAJE_REGLA_CLAVE }) nueva: string;
}

@Controller('auth')
class AuthController {
  constructor(
    private readonly auth: AuthService,
    @InjectRepository(Usuario) private readonly usuarios: Repository<Usuario>,
  ) {}

  @Publica()
  @Post('ingresar')
  @HttpCode(200)
  @Throttle({ default: { limit: env.esPrueba ? 1000 : 20, ttl: 60_000 } })
  ingresar(@Body() dto: IngresoDto, @Cliente() cliente: InfoCliente) {
    return this.auth.ingresar(dto.usuario, dto.clave, cliente);
  }

  @Publica()
  @Post('renovar')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  renovar(@Body() dto: RenovarDto, @Cliente() cliente: InfoCliente) {
    return this.auth.renovar(dto.tokenRenovacion, cliente);
  }

  @Post('salir')
  @HttpCode(204)
  @PermitirSinCambioClave()
  async salir(@UsuarioActual() usuario: UsuarioSesion, @Cliente() cliente: InfoCliente) {
    await this.auth.salir(usuario, cliente);
  }

  @Get('yo')
  @PermitirSinCambioClave()
  async yo(@UsuarioActual() u: UsuarioSesion) {
    const usuario = await this.usuarios.findOneOrFail({ where: { id: u.id }, relations: { cargo: true } });
    return aUsuarioPublico(usuario);
  }

  @Post('cambiar-clave')
  @HttpCode(200)
  @PermitirSinCambioClave()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  cambiarClave(@UsuarioActual() u: UsuarioSesion, @Body() dto: CambiarClaveDto, @Cliente() cliente: InfoCliente) {
    return this.auth.cambiarClave(u, dto.actual, dto.nueva, cliente);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Usuario, Sesion, IntentoIngreso])],
  controllers: [AuthController],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}

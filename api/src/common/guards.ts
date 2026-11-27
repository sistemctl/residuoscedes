import { ForbiddenException, Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import type { Request } from 'express';
import { IsNull, Repository } from 'typeorm';
import { Sesion, Usuario } from '../entities/index.js';
import { CLAVE_PERFILES, CLAVE_PUBLICA, CLAVE_SIN_CAMBIO_CLAVE } from './decorators.js';
import type { Perfil } from './perfil.js';
import type { UsuarioSesion } from './tipos.js';

export interface ClaimsAcceso {
  sub: string;
  sid: string;
  ver: number;
}

/**
 * Guard global: toda ruta exige token de acceso salvo las marcadas con @Publica().
 * Carga el usuario desde la BD en cada solicitud, de modo que desactivarlo, cambiar su perfil
 * o su contraseña, o cerrar la sesión, tiene efecto inmediato.
 */
@Injectable()
export class AutenticacionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    @InjectRepository(Usuario) private readonly usuarios: Repository<Usuario>,
    @InjectRepository(Sesion) private readonly sesiones: Repository<Sesion>,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const objetivos = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(CLAVE_PUBLICA, objetivos)) return true;

    const req = ctx.switchToHttp().getRequest<Request & { usuario?: UsuarioSesion }>();
    const cabecera = req.headers.authorization;
    if (!cabecera?.startsWith('Bearer ')) throw new UnauthorizedException('Debe iniciar sesión');

    let claims: ClaimsAcceso;
    try {
      claims = await this.jwt.verifyAsync<ClaimsAcceso>(cabecera.slice(7));
    } catch {
      throw new UnauthorizedException('La sesión expiró, vuelva a ingresar');
    }

    const [usuario, sesion] = await Promise.all([
      this.usuarios.findOne({ where: { id: Number(claims.sub) }, relations: { cargo: true } }),
      this.sesiones.findOne({ where: { id: claims.sid, revocadaEn: IsNull() }, select: { id: true } }),
    ]);
    if (!usuario || !usuario.activo || usuario.versionToken !== claims.ver || !sesion) {
      throw new UnauthorizedException('La sesión ya no es válida, vuelva a ingresar');
    }

    req.usuario = {
      id: usuario.id,
      usuario: usuario.usuario,
      nombre: usuario.nombre,
      perfil: usuario.perfil,
      cargo: usuario.cargo?.nombre ?? null,
      debeCambiarPassword: usuario.debeCambiarPassword,
      sesionId: claims.sid,
    };

    if (usuario.debeCambiarPassword && !this.reflector.getAllAndOverride<boolean>(CLAVE_SIN_CAMBIO_CLAVE, objetivos)) {
      throw new ForbiddenException({ message: 'Debe cambiar su contraseña antes de continuar', codigo: 'cambio_clave_requerido' });
    }
    return true;
  }
}

/** Verifica el perfil en el servidor (el menú de Angular solo oculta opciones; la seguridad está aquí). */
@Injectable()
export class PerfilesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const permitidos = this.reflector.getAllAndOverride<Perfil[] | undefined>(CLAVE_PERFILES, [ctx.getHandler(), ctx.getClass()]);
    if (!permitidos?.length) return true;
    const usuario = ctx.switchToHttp().getRequest<Request & { usuario?: UsuarioSesion }>().usuario;
    if (!usuario) return true; // ruta pública
    if (!permitidos.includes(usuario.perfil)) throw new ForbiddenException('Su perfil no tiene acceso a esta función');
    return true;
  }
}

import { HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { DataSource, IsNull, LessThan, MoreThan, Repository, type EntityManager } from 'typeorm';
import { verificarClave, cifrarClave } from '../../common/claves.js';
import type { InfoCliente } from '../../common/decorators.js';
import type { ClaimsAcceso } from '../../common/guards.js';
import type { UsuarioSesion } from '../../common/tipos.js';
import { env } from '../../config/env.js';
import { IntentoIngreso, Sesion, Usuario } from '../../entities/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { aUsuarioPublico } from '../usuarios/usuario-publico.js';

const MIN = 60_000;

@Injectable()
export class AuthService {
  constructor(
    private readonly jwt: JwtService,
    private readonly auditoria: AuditoriaService,
    @InjectDataSource() private readonly ds: DataSource,
    @InjectRepository(Usuario) private readonly usuarios: Repository<Usuario>,
    @InjectRepository(Sesion) private readonly sesiones: Repository<Sesion>,
    @InjectRepository(IntentoIngreso) private readonly intentos: Repository<IntentoIngreso>,
  ) {}

  async ingresar(usuarioTexto: string, clave: string, cliente: InfoCliente) {
    const usuarioNorm = usuarioTexto.trim().toLowerCase().slice(0, 50);
    await this.verificarBloqueo(usuarioNorm, cliente.ip);

    const usuario = await this.usuarios
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .leftJoinAndSelect('u.cargo', 'cargo')
      .where('u.usuario = :u', { u: usuarioNorm })
      .getOne();

    // Se verifica la clave siempre (contra un hash ficticio si no hay usuario): igual tiempo y misma respuesta.
    const claveOk = await verificarClave(clave, usuario?.passwordHash);
    if (!usuario || !claveOk || !usuario.activo) {
      await this.intentos.insert({ usuario: usuarioNorm, ip: cliente.ip, exitoso: false });
      await this.auditoria.registrar({
        accion: 'ingreso.fallido',
        usuario: usuario ? { id: usuario.id, nombre: usuario.nombre } : null,
        detalle: { usuario: usuarioNorm, motivo: usuario && claveOk && !usuario.activo ? 'inactivo' : 'credenciales' },
        cliente,
      });
      throw new UnauthorizedException('Usuario o contraseña incorrectos');
    }

    await this.intentos.delete({ usuario: usuarioNorm, ip: cliente.ip, exitoso: false });
    await this.intentos.insert({ usuario: usuarioNorm, ip: cliente.ip, exitoso: true });
    await this.usuarios.update(usuario.id, { ultimoIngreso: new Date() });
    await this.limpiarAntiguos();

    const tokens = await this.abrirSesion(usuario, cliente, randomUUID(), new Date(Date.now() + env.jwt.sesionMaxHoras * 60 * MIN));
    await this.auditoria.registrar({ accion: 'ingreso', usuario: { id: usuario.id, nombre: usuario.nombre }, cliente });
    return { ...tokens, usuario: aUsuarioPublico(usuario) };
  }

  /** Rota el token de renovación. Si se presenta uno ya usado, se revoca toda la familia (posible robo). */
  async renovar(tokenRenovacion: string, cliente: InfoCliente) {
    const [sid, secreto] = tokenRenovacion.split('.');
    if (!sid || !secreto) throw new UnauthorizedException('Sesión no válida');

    const resultado = await this.ds.transaction(async (m) => {
      const sesion = await m.getRepository(Sesion).findOne({ where: { id: sid }, lock: { mode: 'pessimistic_write' } });
      if (!sesion || !this.hashIgual(sesion.tokenHash, this.hmac(secreto))) return { error: 'Sesión no válida' } as const;

      if (sesion.revocadaEn) {
        if (sesion.reemplazadaPor) {
          await this.revocarFamilia(m, sesion.familia);
          return { error: 'Sesión no válida', reuso: sesion } as const;
        }
        return { error: 'La sesión fue cerrada' } as const;
      }

      const ahora = Date.now();
      // Respaldo del control de inactividad del cliente: 30 min sin renovar + vida del token de acceso.
      const limiteInactividad = sesion.ultimoUsoEn.getTime() + (env.jwt.inactividadMin + 15) * MIN;
      if (sesion.expiraEn.getTime() < ahora || limiteInactividad < ahora) {
        await m.getRepository(Sesion).update(sesion.id, { revocadaEn: new Date() });
        return { error: 'La sesión expiró, vuelva a ingresar' } as const;
      }

      const usuario = await m.getRepository(Usuario).findOne({ where: { id: sesion.usuarioId }, relations: { cargo: true } });
      if (!usuario?.activo) {
        await m.getRepository(Sesion).update(sesion.id, { revocadaEn: new Date() });
        return { error: 'Sesión no válida' } as const;
      }

      const tokens = await this.abrirSesion(usuario, cliente, sesion.familia, sesion.expiraEn, m);
      await m.getRepository(Sesion).update(sesion.id, { revocadaEn: new Date(), reemplazadaPor: tokens.sesionId });
      return { tokens, usuario } as const;
    });

    if ('error' in resultado) {
      if ('reuso' in resultado && resultado.reuso) {
        await this.auditoria.registrar({
          accion: 'sesion.token_reutilizado',
          usuario: { id: resultado.reuso.usuarioId, nombre: '' },
          entidad: 'sesion',
          entidadId: resultado.reuso.familia,
          cliente,
        });
      }
      throw new UnauthorizedException(resultado.error);
    }
    return { ...resultado.tokens, usuario: aUsuarioPublico(resultado.usuario) };
  }

  async salir(usuario: UsuarioSesion, cliente: InfoCliente) {
    const sesion = await this.sesiones.findOneBy({ id: usuario.sesionId });
    if (sesion) await this.revocarFamilia(this.ds.manager, sesion.familia);
    await this.auditoria.registrar({ accion: 'salida', usuario, cliente });
  }

  async cambiarClave(u: UsuarioSesion, actual: string, nueva: string, cliente: InfoCliente) {
    const usuario = await this.usuarios
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .leftJoinAndSelect('u.cargo', 'cargo')
      .where('u.id = :id', { id: u.id })
      .getOneOrFail();
    if (!(await verificarClave(actual, usuario.passwordHash))) {
      throw new HttpException({ message: 'La contraseña actual no es correcta', codigo: 'clave_actual_incorrecta' }, HttpStatus.UNPROCESSABLE_ENTITY);
    }
    if (await verificarClave(nueva, usuario.passwordHash)) {
      throw new HttpException('La nueva contraseña debe ser distinta de la actual', HttpStatus.UNPROCESSABLE_ENTITY);
    }

    // Informe: al cambiar la contraseña se cierran las sesiones abiertas en otros equipos.
    const resultado = await this.ds.transaction(async (m) => {
      await m.getRepository(Usuario).update(usuario.id, {
        passwordHash: await cifrarClave(nueva),
        debeCambiarPassword: false,
        versionToken: () => 'version_token + 1',
      });
      await m.getRepository(Sesion).update({ usuarioId: usuario.id, revocadaEn: IsNull() }, { revocadaEn: new Date() });
      const actualizado = await m.getRepository(Usuario).findOneOrFail({ where: { id: usuario.id }, relations: { cargo: true } });
      const tokens = await this.abrirSesion(actualizado, cliente, randomUUID(), new Date(Date.now() + env.jwt.sesionMaxHoras * 60 * MIN), m);
      return { ...tokens, usuario: aUsuarioPublico(actualizado) };
    });
    await this.auditoria.registrar({ accion: 'usuario.cambio_clave', usuario: u, entidad: 'usuario', entidadId: u.id, cliente });
    return resultado;
  }

  /** Cierra todas las sesiones de un usuario (cambio de perfil, desactivación, clave restablecida). */
  async cerrarSesionesDe(usuarioId: number, m: EntityManager = this.ds.manager) {
    await m.getRepository(Usuario).update(usuarioId, { versionToken: () => 'version_token + 1' });
    await m.getRepository(Sesion).update({ usuarioId, revocadaEn: IsNull() }, { revocadaEn: new Date() });
  }

  private async abrirSesion(usuario: Usuario, cliente: InfoCliente, familia: string, expiraEn: Date, m: EntityManager = this.ds.manager) {
    const sesionId = randomUUID();
    const secreto = randomBytes(32).toString('base64url');
    const ahora = new Date();
    await m.getRepository(Sesion).insert({
      id: sesionId,
      usuarioId: usuario.id,
      familia,
      tokenHash: this.hmac(secreto),
      expiraEn,
      ultimoUsoEn: ahora,
      ip: cliente.ip,
      dispositivo: cliente.dispositivo,
    });
    const claims: ClaimsAcceso = { sub: String(usuario.id), sid: sesionId, ver: usuario.versionToken };
    const tokenAcceso = await this.jwt.signAsync(claims);
    const { exp } = this.jwt.decode<{ exp: number }>(tokenAcceso);
    return {
      sesionId,
      tokenAcceso,
      tokenRenovacion: `${sesionId}.${secreto}`,
      accesoExpiraEn: new Date(exp * 1000).toISOString(),
      sesionExpiraEn: expiraEn.toISOString(),
      inactividadMin: env.jwt.inactividadMin,
    };
  }

  private async verificarBloqueo(usuario: string, ip: string) {
    const desde = new Date(Date.now() - env.ingreso.ventanaMin * MIN);
    const fallidos = await this.intentos.find({
      where: { usuario, ip, exitoso: false, fecha: MoreThan(desde) },
      order: { fecha: 'ASC' },
      select: { fecha: true },
    });
    if (fallidos.length >= env.ingreso.maxIntentos) {
      const desbloqueo = fallidos[fallidos.length - env.ingreso.maxIntentos].fecha.getTime() + env.ingreso.ventanaMin * MIN;
      const minutos = Math.max(1, Math.ceil((desbloqueo - Date.now()) / MIN));
      throw new HttpException(
        { message: `Ingreso bloqueado temporalmente por intentos fallidos. Intente de nuevo en ${minutos} minuto(s).`, codigo: 'ingreso_bloqueado' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async revocarFamilia(m: EntityManager, familia: string) {
    await m.getRepository(Sesion).update({ familia, revocadaEn: IsNull() }, { revocadaEn: new Date() });
  }

  /** Borra intentos y sesiones viejas para que las tablas no crezcan sin límite. */
  private async limpiarAntiguos() {
    const hace7Dias = new Date(Date.now() - 7 * 24 * 60 * MIN);
    await this.intentos.delete({ fecha: LessThan(hace7Dias) });
    await this.sesiones.delete({ expiraEn: LessThan(hace7Dias) });
  }

  private hmac(secreto: string) {
    return createHmac('sha256', env.jwt.refreshSecret).update(secreto).digest('hex');
  }

  private hashIgual(a: string, b: string) {
    const ba = Buffer.from(a);
    const bb = Buffer.from(b);
    return ba.length === bb.length && timingSafeEqual(ba, bb);
  }
}

import { Controller, Get, Module, NotFoundException, Res, ServiceUnavailableException } from '@nestjs/common';
import type { Response } from 'express';
import { existsSync } from 'node:fs';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { InjectDataSource, TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Publica } from './common/decorators.js';
import { AutenticacionGuard, PerfilesGuard } from './common/guards.js';
import { env } from './config/env.js';
import { typeormOptions } from './database/typeorm.options.js';
import { Sesion, Usuario } from './entities/index.js';
import { AnaliticaModule } from './modules/analitica/analitica.module.js';
import { AuditoriaModule } from './modules/auditoria/auditoria.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CatalogosModule } from './modules/catalogos/catalogos.module.js';
import { ConfiguracionModule } from './modules/catalogos/configuracion.module.js';
import { RespaldosModule } from './modules/respaldos/respaldos.module.js';
import { CuentaModule } from './modules/cuenta/cuenta.module.js';
import { IdentidadModule } from './modules/identidad/identidad.module.js';
import { ParametrosModule } from './modules/parametros/parametros.service.js';
import { RegistrosModule } from './modules/registros/registros.module.js';
import { UsuariosModule } from './modules/usuarios/usuarios.module.js';

@Controller('salud')
class SaludController {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  /** Verifica el servidor y la conexión con la base de datos (para monitoreo). */
  @Publica()
  @Get()
  async salud() {
    try {
      await this.ds.query('SELECT 1');
    } catch {
      throw new ServiceUnavailableException({ estado: 'error', baseDatos: 'sin conexión' });
    }
    return { estado: 'ok', baseDatos: 'ok', hora: new Date().toISOString() };
  }
}

/** Certificado de la autoridad local (HTTPS en la red Wi-Fi): se instala una vez en cada celular. */
@Controller('certificado-ca')
class CertificadoController {
  @Publica()
  @Get()
  descargar(@Res() res: Response) {
    const ruta = env.httpsLocal.ca;
    if (!ruta || !existsSync(ruta)) throw new NotFoundException('HTTPS local no está configurado en este servidor');
    res.setHeader('Content-Disposition', 'attachment; filename="control-materiales-ca.crt"');
    res.type('application/x-x509-ca-cert').sendFile(ruta);
  }
}

@Module({
  imports: [
    // Si la base aún no está lista (Docker arrancando con Windows), reintenta hasta ~5 minutos.
    TypeOrmModule.forRoot({ ...typeormOptions, autoLoadEntities: false, retryAttempts: env.esPrueba ? 2 : 60, retryDelay: 5000 }),
    TypeOrmModule.forFeature([Usuario, Sesion]),
    JwtModule.register({
      global: true,
      secret: env.jwt.accessSecret,
      signOptions: { expiresIn: env.jwt.accessTtl as `${number}m`, algorithm: 'HS256' },
      verifyOptions: { algorithms: ['HS256'] },
    }),
    // Límite general por IP; el ingreso tiene uno más estricto (ver AuthController).
    ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: env.esPrueba ? 10_000 : 600 }] }),
    AuditoriaModule,
    ParametrosModule,
    AuthModule,
    UsuariosModule,
    CatalogosModule,
    IdentidadModule,
    CuentaModule,
    RegistrosModule,
    AnaliticaModule,
    ConfiguracionModule,
    RespaldosModule,
  ],
  controllers: [SaludController, CertificadoController],
  providers: [
    // Orden: límite de solicitudes → autenticación → perfil.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AutenticacionGuard },
    { provide: APP_GUARD, useClass: PerfilesGuard },
  ],
})
export class AppModule {}

import { Controller, Get, Module, Param, ParseIntPipe, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Cliente, Perfiles, UsuarioActual, type InfoCliente } from '../../common/decorators.js';
import { Perfil } from '../../common/perfil.js';
import type { UsuarioSesion } from '../../common/tipos.js';
import { env } from '../../config/env.js';
import { TipoRespaldo } from '../../entities/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { RespaldosService } from './respaldos.service.js';

@Controller('respaldos')
@Perfiles(Perfil.Administrador)
class RespaldosController {
  constructor(
    private readonly respaldos: RespaldosService,
    private readonly auditoria: AuditoriaService,
  ) {}

  @Get()
  async listar() {
    const lista = await this.respaldos.listar();
    return {
      configuracion: { horaAutomatica: env.respaldos.hora >= 0 ? env.respaldos.hora : null, diasRetencion: env.respaldos.diasRetencion },
      respaldos: lista.map((r) => ({ ...r, tamanoBytes: Number(r.tamanoBytes) })),
    };
  }

  @Post()
  async generar(@UsuarioActual() u: UsuarioSesion) {
    const r = await this.respaldos.generar(TipoRespaldo.Manual, u);
    return { ...r, tamanoBytes: Number(r.tamanoBytes) };
  }

  @Get(':id/descargar')
  async descargar(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioSesion, @Cliente() cliente: InfoCliente, @Res() res: Response) {
    const { respaldo, datos } = await this.respaldos.contenido(id);
    await this.auditoria.registrar({ accion: 'respaldo.descargar', usuario: u, entidad: 'respaldo', entidadId: id, cliente });
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', `attachment; filename="${respaldo.nombreArchivo}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(datos);
  }
}

@Module({
  controllers: [RespaldosController],
  providers: [RespaldosService],
})
export class RespaldosModule {}

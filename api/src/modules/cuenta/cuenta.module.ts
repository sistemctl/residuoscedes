import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Injectable, Module, NotFoundException, Put, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import type { Response } from 'express';
import { randomBytes } from 'node:crypto';
import { Repository } from 'typeorm';
import { guardarArchivo, procesarFirma, rutaAbsoluta } from '../../common/archivos.js';
import { Cliente, UsuarioActual, type InfoCliente } from '../../common/decorators.js';
import type { UsuarioSesion } from '../../common/tipos.js';
import { Usuario } from '../../entities/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { aUsuarioPublico } from '../usuarios/usuario-publico.js';

/** Firma registrada una vez en "Mi cuenta" y reutilizada en cada registro. */
@Injectable()
export class FirmaUsuarioService {
  constructor(
    @InjectRepository(Usuario) private readonly usuarios: Repository<Usuario>,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** Guarda una firma ya procesada (PNG) como la firma del usuario. El archivo anterior se conserva. */
  async guardar(usuarioId: number, png: Buffer) {
    const relativa = `firmas/usuario-${usuarioId}-${Date.now()}-${randomBytes(3).toString('hex')}.png`;
    await guardarArchivo(relativa, png);
    await this.usuarios.update(usuarioId, { firmaRuta: relativa, firmaFecha: new Date() });
    return relativa;
  }

  async registrar(u: UsuarioSesion, archivo: Buffer, cliente: InfoCliente) {
    const relativa = await this.guardar(u.id, await procesarFirma(archivo));
    await this.auditoria.registrar({ accion: 'usuario.firma_registrar', usuario: u, entidad: 'usuario', entidadId: u.id, detalle: { archivo: relativa }, cliente });
    return aUsuarioPublico(await this.usuarios.findOneOrFail({ where: { id: u.id }, relations: { cargo: true } }));
  }

  async quitar(u: UsuarioSesion, cliente: InfoCliente) {
    await this.usuarios.update(u.id, { firmaRuta: null, firmaFecha: null });
    await this.auditoria.registrar({ accion: 'usuario.firma_quitar', usuario: u, entidad: 'usuario', entidadId: u.id, cliente });
    return aUsuarioPublico(await this.usuarios.findOneOrFail({ where: { id: u.id }, relations: { cargo: true } }));
  }

  async ruta(usuarioId: number): Promise<string | null> {
    const u = await this.usuarios.findOne({ where: { id: usuarioId }, select: { id: true, firmaRuta: true } });
    return u?.firmaRuta ?? null;
  }
}

@Controller('mi-cuenta')
class CuentaController {
  constructor(private readonly firmas: FirmaUsuarioService) {}

  @Get('firma')
  async verFirma(@UsuarioActual() u: UsuarioSesion, @Res() res: Response) {
    const ruta = await this.firmas.ruta(u.id);
    if (!ruta) throw new NotFoundException('No tiene firma registrada');
    res.setHeader('Cache-Control', 'private, no-cache');
    res.type('png').sendFile(rutaAbsoluta(ruta));
  }

  @Put('firma')
  @UseInterceptors(FileInterceptor('firma', { limits: { fileSize: 2 * 1024 * 1024, files: 1 } }))
  registrar(@UploadedFile() archivo: Express.Multer.File | undefined, @Body() _b: object, @UsuarioActual() u: UsuarioSesion, @Cliente() cliente: InfoCliente) {
    if (!archivo?.buffer?.length) throw new BadRequestException('Dibuje o seleccione su firma');
    return this.firmas.registrar(u, archivo.buffer, cliente);
  }

  @Delete('firma')
  @HttpCode(200)
  quitar(@UsuarioActual() u: UsuarioSesion, @Cliente() cliente: InfoCliente) {
    return this.firmas.quitar(u, cliente);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Usuario])],
  controllers: [CuentaController],
  providers: [FirmaUsuarioService],
  exports: [FirmaUsuarioService],
})
export class CuentaModule {}

import { Body, Controller, Get, HttpCode, Module, Param, ParseEnumPipe, ParseIntPipe, Patch, Post, Query, Res, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Response } from 'express';
import { rutaAbsoluta } from '../../common/archivos.js';
import { Cliente, Perfiles, UsuarioActual, type InfoCliente } from '../../common/decorators.js';
import { Perfil } from '../../common/perfil.js';
import type { UsuarioSesion } from '../../common/tipos.js';
import { Registro, RegistroFoto } from '../../entities/index.js';
import { CatalogosModule } from '../catalogos/catalogos.module.js';
import { CuentaModule } from '../cuenta/cuenta.module.js';
import { IdentidadModule } from '../identidad/identidad.module.js';
import { RegistroPdfService } from './registro-pdf.js';
import { AnularRegistroDto, EditarRegistroDto, FiltroRegistrosDto } from './registros.dto.js';
import { RegistrosService } from './registros.service.js';

type ArchivosSubidos = { fotos?: Express.Multer.File[]; firmaResponsable?: Express.Multer.File[]; firmaReceptor?: Express.Multer.File[] };

/** Registros de recolección. El perfil Consulta no accede (solo analítica y reportes). */
@Controller('registros')
@Perfiles(Perfil.Administrador, Perfil.Responsable)
class RegistrosController {
  constructor(
    private readonly registros: RegistrosService,
    private readonly pdf: RegistroPdfService,
  ) {}

  /**
   * Crea un registro: multipart con "datos" (JSON), "fotos" (0..N), "firmaResponsable" y "firmaReceptor".
   * El responsable es siempre el usuario del token, nunca lo que diga el formulario.
   * Idempotente por uuid: 201 si se creó, 200 si ya existía.
   */
  @Post()
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'fotos', maxCount: 30 },
        { name: 'firmaResponsable', maxCount: 1 },
        { name: 'firmaReceptor', maxCount: 1 },
      ],
      { limits: { fileSize: 12 * 1024 * 1024, files: 32, fieldSize: 256 * 1024 } },
    ),
  )
  async crear(
    @Body('datos') datosTexto: string | undefined,
    @UploadedFiles() archivos: ArchivosSubidos | undefined,
    @UsuarioActual() u: UsuarioSesion,
    @Cliente() cliente: InfoCliente,
    @Res({ passthrough: true }) res: Response,
  ) {
    const dto = await this.registros.validarDatos(datosTexto);
    const { creado, registro } = await this.registros.crear(
      dto,
      { fotos: (archivos?.fotos ?? []).map((f) => f.buffer), firmaResponsable: archivos?.firmaResponsable?.[0]?.buffer, firmaReceptor: archivos?.firmaReceptor?.[0]?.buffer },
      u,
      cliente,
    );
    res.status(creado ? 201 : 200);
    return registro;
  }

  @Get()
  listar(@Query() f: FiltroRegistrosDto, @UsuarioActual() u: UsuarioSesion) {
    return this.registros.listar(f, u);
  }

  @Get(':id')
  detalle(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioSesion) {
    return this.registros.detalle(id, u);
  }

  @Patch(':id')
  editar(@Param('id', ParseIntPipe) id: number, @Body() dto: EditarRegistroDto, @UsuarioActual() u: UsuarioSesion, @Cliente() cliente: InfoCliente) {
    return this.registros.editar(id, dto, u, cliente);
  }

  @Post(':id/anular')
  @HttpCode(200)
  anular(@Param('id', ParseIntPipe) id: number, @Body() dto: AnularRegistroDto, @UsuarioActual() u: UsuarioSesion, @Cliente() cliente: InfoCliente) {
    return this.registros.anular(id, dto, u, cliente);
  }

  @Get(':id/fotos/:fotoId')
  async foto(@Param('id', ParseIntPipe) id: number, @Param('fotoId', ParseIntPipe) fotoId: number, @Query('miniatura') miniatura: string | undefined, @UsuarioActual() u: UsuarioSesion, @Res() res: Response) {
    const ruta = await this.registros.rutaFoto(id, fotoId, miniatura === '1' || miniatura === 'true', u);
    res.setHeader('Cache-Control', 'private, max-age=86400, immutable');
    res.type('jpeg').sendFile(rutaAbsoluta(ruta));
  }

  @Get(':id/firmas/:tipo')
  async firma(@Param('id', ParseIntPipe) id: number, @Param('tipo', new ParseEnumPipe({ responsable: 'responsable', receptor: 'receptor' })) tipo: 'responsable' | 'receptor', @UsuarioActual() u: UsuarioSesion, @Res() res: Response) {
    const ruta = await this.registros.rutaFirma(id, tipo, u);
    res.setHeader('Cache-Control', 'private, max-age=86400, immutable');
    res.type('png').sendFile(rutaAbsoluta(ruta));
  }

  /** PDF con el formato del talonario; ?fotos=1 agrega el anexo fotográfico. */
  @Get(':id/pdf')
  async descargarPdf(@Param('id', ParseIntPipe) id: number, @Query('fotos') fotos: string | undefined, @UsuarioActual() u: UsuarioSesion, @Cliente() cliente: InfoCliente, @Res() res: Response) {
    const incluirFotos = fotos === '1' || fotos === 'true';
    const { detalle, archivos } = await this.registros.paraPdf(id, u);
    const pdf = await this.pdf.generar(detalle, archivos, { incluirFotos, generadoPor: u.nombre });
    await this.registros.auditarExporte(id, incluirFotos, u, cliente);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="Registro-${detalle.numero}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(pdf);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Registro, RegistroFoto]), CatalogosModule, CuentaModule, IdentidadModule],
  controllers: [RegistrosController],
  providers: [RegistrosService, RegistroPdfService],
})
export class RegistrosModule {}

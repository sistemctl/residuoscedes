import { BadRequestException, Body, Controller, Delete, Get, Module, Param, ParseEnumPipe, Post, Put, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { Response } from 'express';
import { Cliente, Perfiles, Publica, UsuarioActual, type InfoCliente } from '../../common/decorators.js';
import { Perfil } from '../../common/perfil.js';
import type { UsuarioSesion } from '../../common/tipos.js';
import { TIPOS_LOGO, type TipoLogo } from './identidad.defaults.js';
import { IdentidadService } from './identidad.service.js';

const MAX_BYTES = 2 * 1024 * 1024;
const HEX = /^#[0-9A-Fa-f]{6}$/;
const recortar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class TextosIdentidadDto {
  @Transform(recortar) @IsString() @MinLength(2, { message: 'Escriba el nombre de la entidad' }) @MaxLength(120) nombreEntidad: string;
  @Transform(recortar) @IsString() @MaxLength(160) subtitulo: string;
  @Transform(recortar) @IsString() @MinLength(3, { message: 'Escriba el título del formato' }) @MaxLength(160) tituloFormato: string;
  @Transform(recortar) @IsString() @MaxLength(40) codigoFormato: string;
  @Transform(recortar) @IsString() @MaxLength(20) versionFormato: string;
  @Transform(recortar) @IsString() @MaxLength(250) piePagina: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(HEX, { message: 'El color principal debe tener el formato #RRGGBB' })
  colorPrincipal: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(HEX, { message: 'El color de acento debe tener el formato #RRGGBB' })
  colorAcento: string;
}

class SubirLogoDto {
  @IsOptional() @IsString() recortarBordes?: string;
}

const tipoPipe = new ParseEnumPipe(Object.fromEntries(TIPOS_LOGO.map((t) => [t, t])), {
  exceptionFactory: () => new BadRequestException(`Tipo de logo no válido (${TIPOS_LOGO.join(', ')})`),
});

@Controller('identidad')
class IdentidadController {
  constructor(private readonly identidad: IdentidadService) {}

  /** Pública: la usa la pantalla de ingreso y se guarda en el dispositivo para el modo sin conexión. */
  @Publica()
  @Get()
  obtener() {
    return this.identidad.publica();
  }

  @Publica()
  @Get('logos/:tipo')
  async logo(@Param('tipo', tipoPipe) tipo: TipoLogo, @Res() res: Response) {
    const ruta = await this.identidad.rutaLogo(tipo);
    // La URL lleva ?v=<versión>, así que se puede cachear; al cambiar el logo cambia la URL.
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type('png').sendFile(ruta);
  }

  /** Manifiesto de la PWA: nombre, colores e ícono configurados (sin recompilar). */
  @Publica()
  @Get('manifest.webmanifest')
  async manifiesto(@Res() res: Response) {
    const id = await this.identidad.obtener();
    const icono = (t: number, proposito: string) => ({ src: `/api/identidad/icono/${t}?v=${id.version}`, sizes: `${t}x${t}`, type: 'image/png', purpose: proposito });
    res.setHeader('Cache-Control', 'no-cache');
    res.type('application/manifest+json').send(
      JSON.stringify({
        name: `Control de Recolección de Materiales · ${id.nombreEntidad}`,
        short_name: 'Recolección',
        description: `${id.tituloFormato} – ${id.nombreEntidad}`,
        lang: 'es-CO',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#EEF5F0',
        theme_color: id.colorPrincipal,
        icons: [icono(192, 'any'), icono(512, 'any'), icono(512, 'maskable')],
      }),
    );
  }

  @Publica()
  @Get('icono/:tam')
  async icono(@Param('tam', new ParseEnumPipe({ a: '192', b: '512' })) tam: string, @Res() res: Response) {
    const png = await this.identidad.icono(Number(tam) as 192 | 512);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.type('png').send(png);
  }

  @Put()
  @Perfiles(Perfil.Administrador)
  actualizar(@Body() dto: TextosIdentidadDto, @UsuarioActual() admin: UsuarioSesion, @Cliente() cliente: InfoCliente) {
    return this.identidad.actualizarTextos({ ...dto }, admin, cliente);
  }

  @Post('logos/:tipo')
  @Perfiles(Perfil.Administrador)
  @UseInterceptors(FileInterceptor('archivo', { limits: { fileSize: MAX_BYTES, files: 1 } }))
  subir(
    @Param('tipo', tipoPipe) tipo: TipoLogo,
    @UploadedFile() archivo: Express.Multer.File | undefined,
    @Body() dto: SubirLogoDto,
    @UsuarioActual() admin: UsuarioSesion,
    @Cliente() cliente: InfoCliente,
  ) {
    if (!archivo?.buffer?.length) throw new BadRequestException('Seleccione una imagen PNG, JPG o SVG');
    return this.identidad.subirLogo(tipo, archivo.buffer, dto.recortarBordes === 'true', admin, cliente);
  }

  @Delete('logos/:tipo')
  @Perfiles(Perfil.Administrador)
  restaurar(@Param('tipo', tipoPipe) tipo: TipoLogo, @UsuarioActual() admin: UsuarioSesion, @Cliente() cliente: InfoCliente) {
    return this.identidad.restaurarLogo(tipo, admin, cliente);
  }
}

@Module({
  controllers: [IdentidadController],
  providers: [IdentidadService],
  exports: [IdentidadService],
})
export class IdentidadModule {}

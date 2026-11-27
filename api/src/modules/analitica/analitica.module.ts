import { Controller, Get, Module, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Cliente, Perfiles, UsuarioActual, type InfoCliente } from '../../common/decorators.js';
import { Perfil } from '../../common/perfil.js';
import type { UsuarioSesion } from '../../common/tipos.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { IdentidadModule } from '../identidad/identidad.module.js';
import { AnioDto, FiltrosAnaliticaDto, OpcionesReportePdfDto } from './analitica.dto.js';
import { AnaliticaService } from './analitica.service.js';
import { ReportesService } from './reportes.service.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Analítica: perfiles Administrador y Consulta (como en Cuidando La Guajira). */
@Controller('analitica')
@Perfiles(Perfil.Administrador, Perfil.Consulta)
class AnaliticaController {
  constructor(private readonly analitica: AnaliticaService) {}

  @Get('resumen')
  resumen(@Query() f: FiltrosAnaliticaDto) {
    return this.analitica.resumen(f);
  }

  @Get('mensual')
  mensual(@Query() q: AnioDto) {
    return this.analitica.mensualPorClasificacion(q.anio, q.sedeId);
  }

  @Get('opciones')
  opciones() {
    return this.analitica.opciones();
  }
}

/** Reportes descargables (PDF y Excel). Cada descarga queda en la auditoría. */
@Controller('reportes')
@Perfiles(Perfil.Administrador, Perfil.Consulta)
class ReportesController {
  constructor(
    private readonly reportes: ReportesService,
    private readonly auditoria: AuditoriaService,
  ) {}

  private enviar(res: Response, datos: Buffer, tipo: string, nombre: string) {
    res.setHeader('Content-Type', tipo);
    res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(datos);
  }

  @Get('consolidado.xlsx')
  async excel(@Query() f: FiltrosAnaliticaDto, @UsuarioActual() u: UsuarioSesion, @Cliente() cliente: InfoCliente, @Res() res: Response) {
    const datos = await this.reportes.excel(f, u.nombre);
    await this.auditoria.registrar({ accion: 'reporte.excel', usuario: u, entidad: 'reporte', entidadId: 'consolidado', detalle: { ...f }, cliente });
    this.enviar(res, datos, XLSX, `Reporte-residuos-${f.desde ?? 'mes'}-${f.hasta ?? 'actual'}.xlsx`);
  }

  @Get('consolidado.pdf')
  async pdf(@Query() o: OpcionesReportePdfDto, @UsuarioActual() u: UsuarioSesion, @Cliente() cliente: InfoCliente, @Res() res: Response) {
    const datos = await this.reportes.pdfConsolidado(o, u.nombre);
    await this.auditoria.registrar({ accion: 'reporte.pdf', usuario: u, entidad: 'reporte', entidadId: 'consolidado', detalle: { ...o }, cliente });
    this.enviar(res, datos, 'application/pdf', `Reporte-residuos-${o.desde ?? 'mes'}-${o.hasta ?? 'actual'}.pdf`);
  }

  @Get('mensual.pdf')
  async mensualPdf(@Query() q: AnioDto, @UsuarioActual() u: UsuarioSesion, @Cliente() cliente: InfoCliente, @Res() res: Response) {
    const datos = await this.reportes.pdfMensual(q.anio, q.sedeId, u.nombre);
    await this.auditoria.registrar({ accion: 'reporte.pdf', usuario: u, entidad: 'reporte', entidadId: 'mensual', detalle: { ...q }, cliente });
    this.enviar(res, datos, 'application/pdf', `Consolidado-mensual-${q.anio}.pdf`);
  }

  @Get('mensual.xlsx')
  async mensualExcel(@Query() q: AnioDto, @UsuarioActual() u: UsuarioSesion, @Cliente() cliente: InfoCliente, @Res() res: Response) {
    const datos = await this.reportes.excelMensual(q.anio, q.sedeId);
    await this.auditoria.registrar({ accion: 'reporte.excel', usuario: u, entidad: 'reporte', entidadId: 'mensual', detalle: { ...q }, cliente });
    this.enviar(res, datos, XLSX, `Consolidado-mensual-${q.anio}.xlsx`);
  }
}

@Module({
  imports: [IdentidadModule],
  controllers: [AnaliticaController, ReportesController],
  providers: [AnaliticaService, ReportesService],
})
export class AnaliticaModule {}

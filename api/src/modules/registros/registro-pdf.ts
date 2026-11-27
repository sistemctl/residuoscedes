import { Injectable } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { leerArchivo } from '../../common/archivos.js';
import { BORDE_TABLA, FILA_ALTERNA, fechaCorta, fechaHora, fondoPagina, generarPdf, kg, oscurecer, piePagina, TENUE, TEXTO, textoSobre, type Nodo } from '../../common/pdf.js';
import { IdentidadService } from '../identidad/identidad.service.js';
import type { RegistrosService } from './registros.service.js';

type Detalle = Awaited<ReturnType<RegistrosService['detalle']>>;

/** PDF del registro con la misma apariencia del talonario (TALONARIO_OPCION 2.pdf). */
@Injectable()
export class RegistroPdfService {
  constructor(private readonly identidad: IdentidadService) {}

  async generar(r: Detalle, archivos: { firma: string | null; firmaReceptor: string | null; fotos: string[] }, opciones: { incluirFotos: boolean; generadoPor: string }): Promise<Buffer> {
    const id = await this.identidad.obtener();
    const principal = id.colorPrincipal;
    const oscuro = oscurecer(principal);
    const acento = id.colorAcento;

    // El logo vigente al momento de generar queda incrustado en el PDF.
    const imagenes: Record<string, Buffer> = {};
    const cargarLogo = async (tipo: 'principal' | 'secundario' | 'marcaAgua') => {
      if (!id.logos[tipo]) return false;
      try {
        imagenes[tipo] = await readFile(await this.identidad.rutaLogo(tipo));
        return true;
      } catch {
        return false;
      }
    };
    const [hayLogo, hayLogo2, hayMarca] = await Promise.all([cargarLogo('principal'), cargarLogo('secundario'), cargarLogo('marcaAgua')]);
    const firma = archivos.firma ? await leerArchivo(archivos.firma) : null;
    const firmaReceptor = archivos.firmaReceptor ? await leerArchivo(archivos.firmaReceptor) : null;
    if (firma) imagenes['firma'] = firma;
    if (firmaReceptor) imagenes['firmaReceptor'] = firmaReceptor;

    const anulado = r.estado === 'anulado';

    // ----------------------------------------------------------- encabezado
    const cajaNumero: Nodo = {
      table: { body: [[{ stack: [{ text: 'REGISTRO N°', fontSize: 6.5, bold: true }, { text: r.numero, fontSize: 15, bold: true }], color: acento, alignment: 'center', fillColor: '#FEF5F5', margin: [10, 3, 10, 3] }]] },
      layout: { hLineColor: () => acento, vLineColor: () => acento, hLineWidth: () => 1, vLineWidth: () => 1 },
    };
    const encabezado: Nodo = {
      columns: [
        hayLogo ? { image: 'principal', fit: [54, 54], width: 58 } : { text: '', width: 0 },
        {
          width: '*',
          margin: [6, 2, 0, 0],
          stack: [
            { text: id.nombreEntidad, bold: true, fontSize: 13, color: oscuro },
            id.subtitulo ? { text: id.subtitulo, bold: true, fontSize: 7, color: '#334155' } : '',
            { text: id.tituloFormato, bold: true, fontSize: 12.5, color: principal, margin: [0, 5, 0, 0] },
          ],
        },
        hayLogo2 ? { image: 'secundario', fit: [80, 46], width: 'auto', margin: [0, 4, 8, 0] } : { text: '', width: 0 },
        { width: 'auto', stack: [cajaNumero] },
      ],
      columnGap: 4,
    };
    const lineaAcento: Nodo = { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 540, y2: 0, lineWidth: 1.5, lineColor: acento }], margin: [0, 6, 0, 4] };
    const codigo = [id.codigoFormato && `Código: ${id.codigoFormato}`, id.versionFormato && `Versión: ${id.versionFormato}`].filter(Boolean).join('   ·   ');

    // ------------------------------------------------------------- datos
    const dato = (etiqueta: string, valor: string) => ({ stack: [{ text: etiqueta.toUpperCase(), fontSize: 6.5, bold: true, color: TENUE }, { text: valor, fontSize: 9, color: TEXTO }] });
    const datos: Nodo = {
      columns: [
        dato('Fecha del registro', fechaHora(r.fechaRegistro)),
        dato('Sede / área', r.sede?.nombre ?? 'No especificada'),
        dato('Estado', anulado ? 'ANULADO' : r.esPrueba ? 'Activo (prueba)' : 'Activo'),
        dato('Ubicación', r.ubicacion ? `${r.ubicacion.latitud.toFixed(5)}, ${r.ubicacion.longitud.toFixed(5)}` : 'No registrada'),
      ],
      columnGap: 10,
      margin: [0, 2, 0, 8],
    };

    // ----------------------------------------------------- tabla principal
    const cab = (t: string) => ({ text: t, bold: true, fontSize: 7, color: textoSobre(principal), fillColor: principal, alignment: 'center', margin: [2, 5, 2, 5] });
    const etiquetaRecipiente = (d: Detalle['detalles'][number]) => ({
      columns: [
        { width: '*', text: '' },
        {
          width: 'auto',
          table: { body: [[{ text: d.recipiente.nombre.toUpperCase(), fontSize: 6.5, bold: true, color: d.recipiente.colorBorde, fillColor: d.recipiente.colorFondo, margin: [6, 1, 6, 1] }]] },
          layout: { hLineColor: () => d.recipiente.colorBorde, vLineColor: () => d.recipiente.colorBorde, hLineWidth: () => 0.75, vLineWidth: () => 0.75 },
        },
        { width: '*', text: '' },
      ],
    });
    const filas: Nodo[] = r.detalles.map((d, i) => {
      const fondo = i % 2 ? FILA_ALTERNA : '#FFFFFF';
      return [
        { text: d.clasificacion.nombre, bold: true, fontSize: 8.5, color: TEXTO, fillColor: fondo, margin: [4, 7, 2, 7] },
        { ...etiquetaRecipiente(d), fillColor: fondo, margin: [0, 6, 0, 0] },
        { text: fechaCorta(d.fechaPesada), fontSize: 8.5, alignment: 'center', fillColor: fondo, margin: [0, 7, 0, 0] },
        { text: kg(d.pesoKg), fontSize: 9, bold: true, alignment: 'right', fillColor: fondo, margin: [0, 7, 6, 0] },
        firma ? { image: 'firma', fit: [86, 24], alignment: 'center', fillColor: fondo, margin: [0, 2, 0, 2] } : { text: '', fillColor: fondo },
      ];
    });
    const tabla: Nodo = {
      table: {
        headerRows: 1,
        widths: ['*', 98, 62, 62, 100],
        body: [
          [cab('CLASIFICACIÓN DE RESIDUOS'), cab('COLOR / RECIPIENTE'), cab('FECHA'), cab('PESO KG'), cab('FIRMA RESPONSABLE')],
          ...filas,
          [
            { text: 'TOTAL', colSpan: 3, alignment: 'right', bold: true, fontSize: 8.5, margin: [0, 5, 6, 5], color: oscuro },
            '',
            '',
            { text: kg(r.totales.totalKg), bold: true, fontSize: 10, alignment: 'right', margin: [0, 5, 6, 5], color: oscuro },
            { text: 'kg', fontSize: 8, margin: [0, 6, 0, 0], color: TENUE },
          ],
        ],
      },
      layout: { hLineColor: () => BORDE_TABLA, vLineColor: () => BORDE_TABLA, hLineWidth: () => 0.75, vLineWidth: () => 0.75 },
    };
    const pct = r.totales.totalKg ? Math.round((r.totales.aprovechable / r.totales.totalKg) * 1000) / 10 : 0;
    const resumen: Nodo = {
      text: [
        { text: 'Aprovechables: ', bold: true },
        `${kg(r.totales.aprovechable)} kg (${pct.toLocaleString('es-CO')} %)    `,
        { text: 'No aprovechables: ', bold: true },
        `${kg(r.totales.noAprovechable)} kg`,
        ...(r.totales.peligroso ? ['    ', { text: 'Peligrosos: ', bold: true }, `${kg(r.totales.peligroso)} kg`] : []),
      ],
      fontSize: 8,
      color: '#334155',
      margin: [0, 6, 0, 0],
    };

    // ------------------------------------------------------------ firmas
    const lineaFirma = { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 200, y2: 0, lineWidth: 0.8, lineColor: TEXTO }], alignment: 'center' };
    const bloqueFirma = (imagen: string | null, titulo: string, lineas: string[]) => ({
      width: '*',
      alignment: 'center',
      stack: [
        imagen ? { image: imagen, fit: [190, 58], alignment: 'center' } : { text: ' ', margin: [0, 0, 0, 50] },
        { columns: [{ width: '*', text: '' }, { width: 200, ...lineaFirma }, { width: '*', text: '' }] },
        { text: titulo, bold: true, fontSize: 7.5, margin: [0, 3, 0, 1] },
        ...lineas.filter(Boolean).map((l) => ({ text: l, fontSize: 8, color: '#334155' })),
      ],
    });
    const firmas: Nodo = {
      columns: [
        bloqueFirma(firma ? 'firma' : null, 'FIRMA DEL RESPONSABLE DEL REGISTRO', [r.responsable.nombre, r.responsable.cargo ?? 'Sin cargo registrado']),
        ...(r.receptor
          ? [bloqueFirma(firmaReceptor ? 'firmaReceptor' : null, 'RECIBE (OPERADOR / GESTOR EXTERNO)', [r.receptor.nombre, r.receptor.documento ? `Doc. ${r.receptor.documento}` : '', r.receptor.entidad ?? ''])]
          : []),
      ],
      columnGap: 20,
      margin: [0, 22, 0, 0],
      unbreakable: true,
    };

    const integridad: Nodo = {
      text: [
        r.firma.fecha ? `Firmado electrónicamente el ${fechaHora(r.firma.fecha)}  ·  ` : '',
        r.firma.hash ? `Huella SHA-256 del contenido: ${r.firma.hash}` : '',
        r.firma.hash && !r.firma.integridadOk ? '  (el contenido cambió después de firmar: ver auditoría)' : '',
      ],
      fontSize: 6.5,
      color: TENUE,
      margin: [0, 14, 0, 0],
    };

    const contenido: Nodo[] = [encabezado, lineaAcento];
    if (codigo) contenido.push({ text: codigo, fontSize: 7, color: '#475569', alignment: 'right', margin: [0, 0, 0, 4] });
    if (anulado) {
      contenido.push({
        table: { widths: ['*'], body: [[{ text: [{ text: 'REGISTRO ANULADO', bold: true }, `  ·  ${fechaHora(r.anulacion!.fecha!)}  ·  Motivo: ${r.anulacion!.motivo}`], color: acento, fontSize: 8.5, fillColor: '#FEF2F2', margin: [8, 5, 8, 5] }]] },
        layout: { hLineColor: () => acento, vLineColor: () => acento },
        margin: [0, 0, 0, 8],
      });
    }
    contenido.push(datos, tabla, resumen);
    if (r.observaciones) contenido.push({ stack: [{ text: 'OBSERVACIONES', fontSize: 6.5, bold: true, color: TENUE }, { text: r.observaciones, fontSize: 8.5 }], margin: [0, 10, 0, 0] });
    contenido.push(firmas, integridad);

    // ----------------------------------------------------- anexo de fotos
    if (opciones.incluirFotos && archivos.fotos.length) {
      const celdas: Nodo[] = [];
      for (const [i, ruta] of archivos.fotos.entries()) {
        const datosFoto = await leerArchivo(ruta);
        if (!datosFoto) continue;
        imagenes[`foto${i}`] = datosFoto;
        celdas.push({ stack: [{ image: `foto${i}`, fit: [262, 220], alignment: 'center' }, { text: `Foto ${i + 1}`, fontSize: 7.5, color: TENUE, alignment: 'center', margin: [0, 3, 0, 10] }] });
      }
      if (celdas.length) {
        if (celdas.length % 2) celdas.push({ text: '' });
        const filasFotos: Nodo[] = [];
        for (let i = 0; i < celdas.length; i += 2) filasFotos.push([celdas[i], celdas[i + 1]]);
        contenido.push(
          { text: `Anexo fotográfico · Registro N° ${r.numero}`, bold: true, fontSize: 12, color: principal, pageBreak: 'before', margin: [0, 0, 0, 4] },
          { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 540, y2: 0, lineWidth: 1.5, lineColor: acento }], margin: [0, 0, 0, 10] },
          { table: { widths: ['*', '*'], body: filasFotos, dontBreakRows: true }, layout: 'noBorders' },
        );
      }
    }

    const generado = `Generado el ${fechaHora(new Date())} por ${opciones.generadoPor}`;
    const documento = {
      pageSize: 'LETTER',
      pageMargins: [36, 36, 36, 46],
      info: { title: `Registro N° ${r.numero} - ${id.tituloFormato}`, author: id.nombreEntidad, subject: id.tituloFormato, creator: 'Control de Recolección de Materiales' },
      defaultStyle: { font: 'Roboto', fontSize: 9, color: TEXTO },
      images: imagenes,
      // Marco redondeado como el talonario y marca de agua opcional.
      background: fondoPagina(oscuro, hayMarca),
      watermark: anulado ? { text: 'ANULADO', color: acento, opacity: 0.12, bold: true, angle: -35 } : undefined,
      footer: piePagina(id.piePagina, generado),
      content: contenido,
    };
    return generarPdf(documento);
  }
}

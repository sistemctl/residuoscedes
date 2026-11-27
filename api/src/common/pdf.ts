import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import pdfmake from 'pdfmake';

// pdfmake no publica tipos para 0.3: los nodos del documento son objetos planos.
export type Nodo = Record<string, unknown> | string | Nodo[];

const DIR_FUENTES = join(dirname(createRequire(import.meta.url).resolve('pdfmake/package.json')), 'fonts', 'Roboto');
pdfmake.setFonts({
  Roboto: {
    normal: join(DIR_FUENTES, 'Roboto-Regular.ttf'),
    bold: join(DIR_FUENTES, 'Roboto-Medium.ttf'),
    italics: join(DIR_FUENTES, 'Roboto-Italic.ttf'),
    bolditalics: join(DIR_FUENTES, 'Roboto-MediumItalic.ttf'),
  },
});
// Nunca descargar recursos externos; del disco solo se leen las fuentes (las imágenes se pasan como Buffer).
pdfmake.setUrlAccessPolicy(() => false);
pdfmake.setLocalAccessPolicy((ruta: string) => resolve(ruta).startsWith(resolve(DIR_FUENTES)));

export const BORDE_TABLA = '#CAD4E1';
export const FILA_ALTERNA = '#F8F9FB';
export const TEXTO = '#1E293B';
export const TENUE = '#64748B';

/** Mezcla un color con negro (como color-mix de CSS) para el verde oscuro del borde. */
export function oscurecer(hex: string, proporcion = 0.78) {
  const v = [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * proporcion));
  return `#${v.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

/** Texto blanco o casi negro sobre un color, el que dé más contraste. */
export function textoSobre(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (l + 0.05) / 0.05 > 1.05 / (l + 0.05) ? '#0B1A12' : '#FFFFFF';
}

export const kg = (n: number) => n.toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const pct = (n: number | null) => (n === null ? '—' : `${n.toLocaleString('es-CO', { maximumFractionDigits: 1 })} %`);
export const fechaCorta = (iso: string) => {
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
};
export const fechaHora = (f: Date | string) =>
  new Date(f).toLocaleString('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });

/** Celda de encabezado de tabla con el color principal (como el talonario). */
export function celdaEncabezado(texto: string, principal: string, alineacion = 'center') {
  return { text: texto, bold: true, fontSize: 7, color: textoSobre(principal), fillColor: principal, alignment: alineacion, margin: [3, 5, 3, 5] };
}

export const disenoTabla = { hLineColor: () => BORDE_TABLA, vLineColor: () => BORDE_TABLA, hLineWidth: () => 0.75, vLineWidth: () => 0.75 };

/** Marco redondeado de la página (y marca de agua opcional), como el talonario. */
export function fondoPagina(colorMarco: string, hayMarcaAgua: boolean) {
  return (_pagina: number, tam: { width: number; height: number }) => [
    ...(hayMarcaAgua ? [{ image: 'marcaAgua', fit: [380, 380], opacity: 0.07, absolutePosition: { x: (tam.width - 380) / 2, y: (tam.height - 380) / 2 } }] : []),
    { canvas: [{ type: 'rect', x: 22, y: 22, w: tam.width - 44, h: tam.height - 64, r: 12, lineWidth: 1.5, lineColor: colorMarco }] },
  ];
}

export function piePagina(textoPie: string, generado: string) {
  return (pagina: number, total: number) => ({
    columns: [{ text: [textoPie ? `${textoPie}  ·  ` : '', generado], width: '*' }, { text: `Página ${pagina} de ${total}`, width: 'auto' }],
    fontSize: 6.5,
    color: TENUE,
    margin: [36, 16, 36, 0],
  });
}

export function generarPdf(documento: Record<string, unknown>): Promise<Buffer> {
  return pdfmake.createPdf(documento).getBuffer();
}

import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

/** Fecha local del dispositivo en formato AAAA-MM-DD (no UTC: en Colombia a las 8 p. m. ya sería "mañana"). */
export function hoyLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Acepta "12,5", "12.5" o "1.234,56" y devuelve el número, o null si no es válido. */
export function leerPeso(texto: string): number | null {
  let t = (texto ?? '').trim().replace(/\s/g, '');
  if (!t) return null;
  if (t.includes(',') && t.includes('.')) t = t.replace(/\./g, '').replace(',', '.');
  else t = t.replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 && n < 100_000_000 ? n : null;
}

export function formatoKg(n: number): string {
  return n.toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fechaCorta(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

/**
 * Reduce una foto en el navegador antes de enviarla (máx. ~1600 px, JPEG calidad 0.75):
 * ahorra datos móviles y tiempo de envío. Respeta la orientación EXIF.
 */
export async function comprimirFoto(archivo: File, maximo = 1600, calidad = 0.75): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(archivo, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(`No se pudo leer "${archivo.name}". Use una foto JPG o PNG.`);
  }
  const escala = Math.min(1, maximo / Math.max(bitmap.width, bitmap.height));
  const ancho = Math.round(bitmap.width * escala);
  const alto = Math.round(bitmap.height * escala);
  const lienzo = document.createElement('canvas');
  lienzo.width = ancho;
  lienzo.height = alto;
  const ctx = lienzo.getContext('2d');
  if (!ctx) throw new Error('El navegador no permite procesar imágenes');
  ctx.drawImage(bitmap, 0, 0, ancho, alto);
  bitmap.close();
  return new Promise((ok, mal) => lienzo.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo comprimir la foto'))), 'image/jpeg', calidad));
}

/** Descarga un archivo protegido (PDF) con la sesión y lo abre o lo guarda. */
export async function abrirArchivo(http: HttpClient, url: string, nombre: string) {
  const blob = await firstValueFrom(http.get(url, { responseType: 'blob' }));
  const enlace = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = enlace;
  a.download = nombre;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(enlace), 60_000);
}

export function uuid(): string {
  if (crypto.randomUUID) return crypto.randomUUID();
  // Navegadores sin randomUUID (contexto HTTP no seguro): versión 4 con getRandomValues.
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

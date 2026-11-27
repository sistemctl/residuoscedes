import { NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import sharp from 'sharp';
import { env } from '../config/env.js';

/**
 * Archivos subidos (fotos, firmas). Viven en uploads/, fuera de la carpeta pública,
 * y solo se entregan por endpoints autenticados. En la BD se guarda la ruta relativa.
 */
export function rutaAbsoluta(relativa: string): string {
  const base = resolve(env.uploadsDir);
  const ruta = resolve(base, relativa);
  if (!ruta.startsWith(base + sep)) throw new NotFoundException('Archivo no disponible');
  return ruta;
}

export async function guardarArchivo(relativa: string, datos: Buffer) {
  const ruta = rutaAbsoluta(relativa);
  await mkdir(dirname(ruta), { recursive: true });
  await writeFile(ruta, datos);
}

export async function leerArchivo(relativa: string): Promise<Buffer | null> {
  const ruta = rutaAbsoluta(relativa);
  return existsSync(ruta) ? readFile(ruta) : null;
}

export async function borrarCarpeta(relativa: string) {
  await rm(rutaAbsoluta(relativa), { recursive: true, force: true });
}

export function sha256(datos: Buffer | string) {
  return createHash('sha256').update(datos).digest('hex');
}

const FORMATOS_FOTO = new Set(['jpeg', 'png', 'webp']);

async function formatoDe(entrada: Buffer): Promise<{ formato?: string; ancho: number; alto: number }> {
  try {
    const m = await sharp(entrada, { limitInputPixels: 80_000_000 }).metadata();
    return { formato: m.format, ancho: m.width ?? 0, alto: m.height ?? 0 };
  } catch {
    return { ancho: 0, alto: 0 };
  }
}

/**
 * Foto de evidencia: se valida por contenido y se vuelve a codificar (máx. 1600 px, JPEG).
 * Al recodificar se eliminan los metadatos EXIF (incluida la ubicación de la galería).
 */
export async function procesarFoto(entrada: Buffer) {
  const { formato } = await formatoDe(entrada);
  if (!formato || !FORMATOS_FOTO.has(formato)) {
    throw new UnprocessableEntityException('Una de las fotos no es una imagen válida (JPG, PNG o WEBP)');
  }
  const base = sharp(entrada, { limitInputPixels: 80_000_000 }).rotate();
  const { data: foto, info } = await base
    .clone()
    .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  const miniatura = await base.clone().resize(360, 360, { fit: 'cover' }).jpeg({ quality: 70 }).toBuffer();
  return { foto, miniatura, ancho: info.width, alto: info.height };
}

/** Firma dibujada (PNG transparente) o subida: se recortan los márgenes vacíos y se limita el tamaño. */
export async function procesarFirma(entrada: Buffer): Promise<Buffer> {
  const { formato } = await formatoDe(entrada);
  if (!formato || !FORMATOS_FOTO.has(formato)) throw new UnprocessableEntityException('La firma no es una imagen válida (PNG o JPG)');
  // Sobre fondo blanco, una firma sin trazos es una imagen de un solo tono.
  // (stats() mide la imagen de entrada, por eso primero se materializa la versión aplanada)
  const plana = await sharp(entrada).flatten({ background: '#ffffff' }).greyscale().png().toBuffer();
  const { channels } = await sharp(plana).stats();
  if (channels[0].max - channels[0].min < 40) throw new UnprocessableEntityException('La firma está vacía. Firme dentro del recuadro.');
  let salida: { data: Buffer; info: { width: number; height: number } };
  try {
    salida = await sharp(entrada)
      .trim({ threshold: 10 })
      .resize(900, 360, { fit: 'inside', withoutEnlargement: true })
      .png({ compressionLevel: 9 })
      .toBuffer({ resolveWithObject: true });
  } catch {
    // trim falla si la imagen es de un solo color: firma vacía
    throw new UnprocessableEntityException('La firma está vacía. Firme dentro del recuadro.');
  }
  if (salida.info.width < 20 || salida.info.height < 8) throw new UnprocessableEntityException('La firma está vacía o es demasiado pequeña.');
  return salida.data;
}

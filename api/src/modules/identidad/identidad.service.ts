import { Injectable, Logger, NotFoundException, UnprocessableEntityException, type OnModuleInit } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import type { InfoCliente } from '../../common/decorators.js';
import type { UsuarioSesion } from '../../common/tipos.js';
import { env } from '../../config/env.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { ParametrosService } from '../parametros/parametros.service.js';
import { IDENTIDAD_POR_DEFECTO, LOGOS_CON_DEFECTO, TIPOS_LOGO, type Identidad, type TipoLogo } from './identidad.defaults.js';

const CLAVE = 'identidad';
const FORMATOS_PERMITIDOS = new Set(['png', 'jpeg', 'svg']);
const NOMBRE_ARCHIVO_SEGURO = /^[A-Za-z0-9._-]+$/;

export type TextosIdentidad = Omit<Identidad, 'logos' | 'version'>;

@Injectable()
export class IdentidadService implements OnModuleInit {
  private readonly logger = new Logger(IdentidadService.name);
  readonly carpeta = join(env.uploadsDir, 'identidad');

  constructor(
    private readonly parametros: ParametrosService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** Genera los logos de fábrica (Clínica CEDES) a partir de assets/, si aún no existen. */
  async onModuleInit() {
    await mkdir(this.carpeta, { recursive: true });
    const origen = join(env.assetsDir, 'identidad', 'logo-cedes.jpg');
    if (!existsSync(origen)) {
      this.logger.warn(`No se encontró el logo por defecto en ${origen}`);
      return;
    }
    for (const tipo of LOGOS_CON_DEFECTO) {
      const destino = this.rutaDefecto(tipo);
      if (!existsSync(destino)) await writeFile(destino, await this.procesar(tipo, await sharp(origen).toBuffer(), false));
    }
  }

  obtener(): Promise<Identidad> {
    return this.parametros.obtener<Identidad>(CLAVE, IDENTIDAD_POR_DEFECTO);
  }

  /** Lo que ven todos (también la pantalla de ingreso, antes de autenticarse). */
  async publica() {
    const id = await this.obtener();
    const logos = Object.fromEntries(
      TIPOS_LOGO.map((t) => [t, id.logos[t] ? `/api/identidad/logos/${t}?v=${id.version}` : null]),
    ) as Record<TipoLogo, string | null>;
    const { logos: _l, ...resto } = id;
    return { ...resto, logos, logosPersonalizados: Object.fromEntries(TIPOS_LOGO.map((t) => [t, !!id.logos[t] && id.logos[t] !== 'defecto'])) };
  }

  async actualizarTextos(textos: TextosIdentidad, admin: UsuarioSesion, cliente: InfoCliente) {
    const antes = await this.obtener();
    const cambios = Object.fromEntries(
      Object.entries(textos).filter(([k, v]) => (antes as unknown as Record<string, unknown>)[k] !== v),
    );
    if (Object.keys(cambios).length) {
      await this.parametros.guardar(CLAVE, { ...antes, ...textos, version: antes.version + 1 }, admin.id);
      await this.auditoria.registrar({ accion: 'identidad.actualizar', usuario: admin, entidad: 'identidad', detalle: { cambios }, cliente });
    }
    return this.publica();
  }

  async subirLogo(tipo: TipoLogo, archivo: Buffer, recortarBordes: boolean, admin: UsuarioSesion, cliente: InfoCliente) {
    const png = await this.procesar(tipo, archivo, recortarBordes);
    // Nombre nuevo en cada cambio: los archivos anteriores se conservan (historial y PDF ya generados).
    const nombre = `${tipo}-${Date.now()}-${randomBytes(4).toString('hex')}.png`;
    await writeFile(join(this.carpeta, nombre), png);
    const antes = await this.obtener();
    await this.parametros.guardar(CLAVE, { ...antes, logos: { ...antes.logos, [tipo]: nombre }, version: antes.version + 1 }, admin.id);
    await this.auditoria.registrar({
      accion: 'identidad.logo_cambiar',
      usuario: admin,
      entidad: 'identidad',
      entidadId: tipo,
      detalle: { tipo, anterior: antes.logos[tipo], nuevo: nombre, recortarBordes },
      cliente,
    });
    return this.publica();
  }

  async restaurarLogo(tipo: TipoLogo, admin: UsuarioSesion, cliente: InfoCliente) {
    const antes = await this.obtener();
    const nuevo = LOGOS_CON_DEFECTO.includes(tipo) ? 'defecto' : null;
    await this.parametros.guardar(CLAVE, { ...antes, logos: { ...antes.logos, [tipo]: nuevo }, version: antes.version + 1 }, admin.id);
    await this.auditoria.registrar({
      accion: 'identidad.logo_restaurar',
      usuario: admin,
      entidad: 'identidad',
      entidadId: tipo,
      detalle: { tipo, anterior: antes.logos[tipo], nuevo },
      cliente,
    });
    return this.publica();
  }

  /** Ruta en disco del logo vigente de un tipo. */
  async rutaLogo(tipo: TipoLogo): Promise<string> {
    const valor = (await this.obtener()).logos[tipo];
    if (!valor) throw new NotFoundException('No hay logo configurado');
    if (valor === 'defecto') return this.rutaDefecto(tipo);
    if (!NOMBRE_ARCHIVO_SEGURO.test(valor)) throw new NotFoundException('Logo no disponible');
    const ruta = join(this.carpeta, valor);
    if (!existsSync(ruta)) throw new NotFoundException('Logo no disponible');
    return ruta;
  }

  private readonly iconos = new Map<string, Buffer>();

  /** Ícono de la app en 192 o 512 px (PWA, pantalla de inicio del celular), con fondo blanco y margen seguro. */
  async icono(tamano: 192 | 512): Promise<Buffer> {
    const id = await this.obtener();
    const clave = `${id.version}-${tamano}`;
    const guardado = this.iconos.get(clave);
    if (guardado) return guardado;
    const interior = Math.round(tamano * 0.8);
    const logo = await sharp(await this.rutaLogo('icono')).resize(interior, interior, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 1 } }).toBuffer();
    const png = await sharp({ create: { width: tamano, height: tamano, channels: 4, background: '#ffffff' } }).composite([{ input: logo, gravity: 'center' }]).png().toBuffer();
    this.iconos.clear();
    this.iconos.set(clave, png);
    return png;
  }

  private rutaDefecto(tipo: TipoLogo) {
    return join(this.carpeta, `defecto-${tipo}.png`);
  }

  /**
   * Valida por contenido (no por extensión) y normaliza a PNG. Los SVG se convierten a PNG:
   * así nunca se sirve un SVG con scripts y los PDF/Excel siempre reciben una imagen raster.
   */
  async procesar(tipo: TipoLogo, entrada: Buffer, recortarBordes: boolean): Promise<Buffer> {
    let formato: string | undefined;
    let ancho = 0;
    let alto = 0;
    try {
      const meta = await sharp(entrada, { limitInputPixels: 50_000_000 }).metadata();
      formato = meta.format;
      ancho = meta.width ?? 0;
      alto = meta.height ?? 0;
    } catch {
      formato = undefined;
    }
    if (!formato || !FORMATOS_PERMITIDOS.has(formato)) {
      throw new UnprocessableEntityException('El archivo no es una imagen PNG, JPG o SVG válida');
    }
    if (ancho < 16 || alto < 16) throw new UnprocessableEntityException('La imagen es demasiado pequeña (mínimo 16 × 16 píxeles)');

    let img = sharp(entrada, { density: formato === 'svg' ? 300 : undefined, limitInputPixels: 50_000_000 }).rotate();
    if (recortarBordes) img = img.trim({ threshold: 12 });
    if (tipo === 'icono') {
      img = img.resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } });
    } else {
      const max = tipo === 'marcaAgua' ? 1600 : 1024;
      img = img.resize(max, max, { fit: 'inside', withoutEnlargement: true });
    }
    try {
      return await img.png({ compressionLevel: 9 }).toBuffer();
    } catch {
      throw new UnprocessableEntityException('No se pudo procesar la imagen');
    }
  }
}

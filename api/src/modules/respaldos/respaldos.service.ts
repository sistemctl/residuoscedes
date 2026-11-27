import { Injectable, Logger, NotFoundException, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import mysql from 'mysql2';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gzip as gzipCb } from 'node:zlib';
import { DataSource, LessThan } from 'typeorm';
import { env } from '../../config/env.js';
import { Respaldo, RespaldoParte, TipoRespaldo } from '../../entities/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';

const gzip = promisify(gzipCb);
/** Tamaño de cada parte guardada en la base (debe ser menor que max_allowed_packet del servidor MySQL). */
const TAMANO_PARTE = 4 * 1024 * 1024;
const LOTE = 500;
/** Tablas cuya estructura se respalda pero no su contenido (las propias copias). */
const SIN_DATOS = new Set(['respaldos', 'respaldo_partes']);

const fechaBogota = (d = new Date()) => new Date(d.getTime() - 5 * 3600_000);

function escapar(valor: unknown): string {
  if (valor === null || valor === undefined) return 'NULL';
  if (Buffer.isBuffer(valor)) return `X'${valor.toString('hex')}'`;
  if (valor instanceof Date) return mysql.escape(valor, true, 'Z');
  if (typeof valor === 'object') return mysql.escape(JSON.stringify(valor)); // columnas JSON
  return mysql.escape(valor as string | number | boolean);
}

/**
 * Copias de seguridad de la base de datos, como en Cuidando La Guajira: diarias a las 2:00 a. m.
 * (hora de Colombia), en formato .sql.gz, guardadas dentro de la misma base (y en la carpeta backups/),
 * conservadas 30 días y descargables. El volcado se hace con consultas (no requiere mysqldump),
 * así funciona igual en Docker, en Windows y en un hosting cPanel.
 */
@Injectable()
export class RespaldosService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(RespaldosService.name);
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private enCurso: Promise<Respaldo> | null = null;

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly auditoria: AuditoriaService,
  ) {}

  onModuleInit() {
    if (env.respaldos.hora < 0 || env.respaldos.hora > 23) return;
    this.temporizador = setInterval(() => void this.revisarProgramado(), 60_000);
  }

  onApplicationShutdown() {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  /** Cada minuto: si ya pasó la hora programada y hoy no hay copia automática, se genera. */
  private async revisarProgramado() {
    const ahora = fechaBogota();
    if (ahora.getUTCHours() < env.respaldos.hora || this.enCurso) return;
    const inicioDia = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate()) + 5 * 3600_000);
    const yaHay = await this.ds
      .getRepository(Respaldo)
      .createQueryBuilder('r')
      .where('r.tipo = :t AND r.exitoso = 1 AND r.creado_en >= :d', { t: TipoRespaldo.Automatico, d: inicioDia })
      .getExists();
    if (yaHay) return;
    try {
      await this.generar(TipoRespaldo.Automatico, null);
      await this.limpiarAntiguos();
    } catch (e) {
      this.logger.error('Falló el respaldo automático', e as Error);
    }
  }

  /** Genera una copia (una sola a la vez). */
  generar(tipo: TipoRespaldo, usuario: { id: number; nombre: string } | null): Promise<Respaldo> {
    this.enCurso ??= this.generarAhora(tipo, usuario).finally(() => (this.enCurso = null));
    return this.enCurso;
  }

  private async generarAhora(tipo: TipoRespaldo, usuario: { id: number; nombre: string } | null): Promise<Respaldo> {
    const inicio = Date.now();
    const f = fechaBogota();
    const sello = f.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
    const nombreArchivo = `respaldo-${env.db.nombre}-${sello}.sql.gz`;
    const repo = this.ds.getRepository(Respaldo);
    try {
      const { sql, tablas, filas } = await this.volcar();
      const comprimido = await gzip(Buffer.from(sql, 'utf8'), { level: 9 });
      const sha = createHash('sha256').update(comprimido).digest('hex');
      const respaldo = await this.ds.transaction(async (m) => {
        const r = await m.getRepository(Respaldo).save({ tipo, nombreArchivo, tamanoBytes: String(comprimido.length), sha256: sha, tablas, filas, duracionMs: Date.now() - inicio, exitoso: true, creadoPorId: usuario?.id ?? null });
        for (let i = 0, orden = 0; i < comprimido.length; i += TAMANO_PARTE, orden++) {
          await m.getRepository(RespaldoParte).insert({ respaldoId: r.id, orden, datos: comprimido.subarray(i, i + TAMANO_PARTE) });
        }
        return r;
      });
      // Copia también en disco, para llevarla fuera del servidor (USB, nube…).
      try {
        await mkdir(env.backupsDir, { recursive: true });
        await writeFile(join(env.backupsDir, nombreArchivo), comprimido);
      } catch (e) {
        this.logger.warn(`No se pudo escribir la copia en ${env.backupsDir}: ${(e as Error).message}`);
      }
      await this.auditoria.registrar({ accion: 'respaldo.generar', usuario, entidad: 'respaldo', entidadId: respaldo.id, detalle: { tipo, tamanoBytes: comprimido.length, tablas, filas } });
      this.logger.log(`Respaldo ${nombreArchivo}: ${tablas} tablas, ${filas} filas, ${(comprimido.length / 1024).toFixed(0)} KB`);
      return respaldo;
    } catch (e) {
      const mensaje = (e as Error).message.slice(0, 500);
      const r = await repo.save({ tipo, nombreArchivo, exitoso: false, mensaje, duracionMs: Date.now() - inicio, creadoPorId: usuario?.id ?? null });
      await this.auditoria.registrar({ accion: 'respaldo.error', usuario, entidad: 'respaldo', entidadId: r.id, detalle: { mensaje } });
      throw e;
    }
  }

  /** Volcado SQL completo: estructura y datos de todas las tablas, restaurable con el cliente mysql o phpMyAdmin. */
  async volcar(): Promise<{ sql: string; tablas: number; filas: number }> {
    const partes: string[] = [
      `-- Copia de seguridad de ${env.db.nombre} (Control de Recolección de Materiales)`,
      `-- Generada: ${new Date().toISOString()}`,
      '-- Restaurar: gunzip -c archivo.sql.gz | mysql -u usuario -p base   (o importarlo en phpMyAdmin)',
      'SET NAMES utf8mb4;',
      "SET time_zone = '+00:00';",
      'SET FOREIGN_KEY_CHECKS = 0;',
      'SET UNIQUE_CHECKS = 0;',
      '',
    ];
    const tablas: string[] = (await this.ds.query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'")).map((f: Record<string, string>) => Object.values(f)[0]);
    let filas = 0;
    for (const tabla of tablas) {
      const [{ 'Create Table': crear }] = await this.ds.query(`SHOW CREATE TABLE \`${tabla}\``);
      partes.push(`-- Tabla ${tabla}`, `DROP TABLE IF EXISTS \`${tabla}\`;`, `${crear};`, '');
      if (SIN_DATOS.has(tabla)) continue;
      for (let desde = 0; ; desde += LOTE) {
        const lote: Record<string, unknown>[] = await this.ds.query(`SELECT * FROM \`${tabla}\` LIMIT ${LOTE} OFFSET ${desde}`);
        if (!lote.length) break;
        const columnas = Object.keys(lote[0]).map((c) => `\`${c}\``).join(', ');
        const valores = lote.map((fila) => `(${Object.values(fila).map(escapar).join(', ')})`);
        partes.push(`INSERT INTO \`${tabla}\` (${columnas}) VALUES\n${valores.join(',\n')};`);
        filas += lote.length;
        if (lote.length < LOTE) break;
      }
      partes.push('');
    }
    partes.push('SET FOREIGN_KEY_CHECKS = 1;', 'SET UNIQUE_CHECKS = 1;', '');
    return { sql: partes.join('\n'), tablas: tablas.length, filas };
  }

  listar() {
    return this.ds.getRepository(Respaldo).find({ order: { creadoEn: 'DESC' }, take: 100 });
  }

  /** Contenido .sql.gz completo de una copia. */
  async contenido(id: number): Promise<{ respaldo: Respaldo; datos: Buffer }> {
    const respaldo = await this.ds.getRepository(Respaldo).findOneBy({ id, exitoso: true });
    if (!respaldo) throw new NotFoundException('Copia de seguridad no encontrada');
    const partes = await this.ds.getRepository(RespaldoParte).find({ where: { respaldoId: id }, order: { orden: 'ASC' } });
    return { respaldo, datos: Buffer.concat(partes.map((p) => p.datos)) };
  }

  /** Conserva las copias de los últimos N días (en la base y en disco). */
  async limpiarAntiguos() {
    const limite = new Date(Date.now() - env.respaldos.diasRetencion * 86_400_000);
    const { affected } = await this.ds.getRepository(Respaldo).delete({ creadoEn: LessThan(limite) });
    if (existsSync(env.backupsDir)) {
      for (const archivo of await readdir(env.backupsDir)) {
        const m = /^respaldo-.+-(\d{8})-\d{4}\.sql\.gz$/.exec(archivo);
        if (!m) continue;
        const fecha = new Date(`${m[1].slice(0, 4)}-${m[1].slice(4, 6)}-${m[1].slice(6, 8)}T00:00:00Z`);
        if (fecha < limite) await rm(join(env.backupsDir, archivo), { force: true });
      }
    }
    if (affected) this.logger.log(`Se eliminaron ${affected} copia(s) con más de ${env.respaldos.diasRetencion} días`);
  }
}

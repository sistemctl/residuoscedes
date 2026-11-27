import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { validate, type ValidationError } from 'class-validator';
import { DataSource, In, QueryFailedError, Repository, type EntityManager } from 'typeorm';
import { borrarCarpeta, guardarArchivo, leerArchivo, procesarFirma, procesarFoto, sha256 } from '../../common/archivos.js';
import type { InfoCliente } from '../../common/decorators.js';
import { Perfil } from '../../common/perfil.js';
import type { UsuarioSesion } from '../../common/tipos.js';
import { Clasificacion, Consecutivo, EstadoRegistro, Recipiente, Registro, RegistroDetalle, RegistroFoto, Sede, TipoResiduo, Usuario } from '../../entities/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { ConfigRegistroService } from '../catalogos/config-registro.service.js';
import { FirmaUsuarioService } from '../cuenta/cuenta.module.js';
import { AnularRegistroDto, CrearRegistroDto, EditarRegistroDto, FiltroRegistrosDto, LineaDto } from './registros.dto.js';

export interface ArchivosRegistro {
  fotos: Buffer[];
  firmaResponsable?: Buffer;
  firmaReceptor?: Buffer;
}

const MIN = 60_000;

function primerMensaje(errores: ValidationError[]): string {
  for (const e of errores) {
    if (e.constraints) return Object.values(e.constraints)[0];
    if (e.children?.length) return primerMensaje(e.children);
  }
  return 'Datos del registro no válidos';
}

/** Formato del talonario: 001, 002… */
export const numeroRegistro = (n: number) => String(n).padStart(3, '0');

@Injectable()
export class RegistrosService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @InjectRepository(Registro) private readonly registros: Repository<Registro>,
    @InjectRepository(RegistroFoto) private readonly fotos: Repository<RegistroFoto>,
    private readonly config: ConfigRegistroService,
    private readonly firmasUsuario: FirmaUsuarioService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** El campo "datos" llega como texto JSON dentro del formulario multipart. */
  async validarDatos(texto: string | undefined): Promise<CrearRegistroDto> {
    let plano: unknown;
    try {
      plano = JSON.parse(texto ?? '');
    } catch {
      throw new BadRequestException('Faltan los datos del registro');
    }
    const dto = plainToInstance(CrearRegistroDto, plano);
    const errores = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    if (errores.length) throw new BadRequestException(primerMensaje(errores));
    return dto;
  }

  // ------------------------------------------------------------------ crear
  /** Crea el registro. Si el UUID ya existe (reenvío desde el dispositivo), devuelve el existente sin duplicar. */
  async crear(dto: CrearRegistroDto, archivos: ArchivosRegistro, u: UsuarioSesion, cliente: InfoCliente): Promise<{ creado: boolean; registro: Awaited<ReturnType<RegistrosService['detalle']>> }> {
    const existente = await this.registros.findOne({ where: { uuid: dto.uuid }, select: { id: true, responsableId: true } });
    if (existente) return this.respuestaExistente(existente, u);

    const parametros = await this.config.obtener();
    if (archivos.fotos.length > parametros.maxFotos) throw new UnprocessableEntityException(`Máximo ${parametros.maxFotos} fotos por registro`);
    if (dto.esPrueba && u.perfil !== Perfil.Administrador) dto.esPrueba = false;
    await this.validarCatalogos(this.ds.manager, dto.sedeId, dto.detalles);
    this.validarFechas(dto.detalles, dto.fechaRegistro);

    // Firma del responsable: la registrada en "Mi cuenta" o una dibujada en el momento.
    let firmaPng: Buffer;
    if (dto.firma === 'registrada') {
      const ruta = await this.firmasUsuario.ruta(u.id);
      const guardada = ruta ? await leerArchivo(ruta) : null;
      if (!guardada) throw new UnprocessableEntityException('No tiene una firma registrada en "Mi cuenta". Firme en el momento.');
      firmaPng = guardada;
    } else {
      if (!archivos.firmaResponsable) throw new UnprocessableEntityException('Falta la firma del responsable');
      firmaPng = await procesarFirma(archivos.firmaResponsable);
    }
    const firmaReceptorPng = dto.receptor && archivos.firmaReceptor ? await procesarFirma(archivos.firmaReceptor) : null;
    const fotos = [];
    for (const f of archivos.fotos) fotos.push(await procesarFoto(f)); // en serie: menos memoria en el servidor

    const usuario = await this.ds.getRepository(Usuario).findOneOrFail({ where: { id: u.id }, relations: { cargo: true } });
    // MySQL guarda DATETIME sin milisegundos: se trunca antes de calcular la huella para que coincida al leerla.
    const fecha = new Date(Math.floor(new Date(dto.fechaRegistro).getTime() / 1000) * 1000);
    const carpeta = `registros/${fecha.getUTCFullYear()}/${String(fecha.getUTCMonth() + 1).padStart(2, '0')}/${dto.uuid}`;
    const rutaFirma = `${carpeta}/firma-responsable.png`;
    const rutaFirmaReceptor = firmaReceptorPng ? `${carpeta}/firma-receptor.png` : null;

    try {
      await guardarArchivo(rutaFirma, firmaPng);
      if (rutaFirmaReceptor && firmaReceptorPng) await guardarArchivo(rutaFirmaReceptor, firmaReceptorPng);
      const fotosGuardadas: Array<Omit<RegistroFoto, 'id' | 'registroId' | 'registro' | 'creadoEn'>> = [];
      for (const [i, f] of fotos.entries()) {
        const ruta = `${carpeta}/foto-${i + 1}.jpg`;
        const miniaturaRuta = `${carpeta}/miniatura-${i + 1}.jpg`;
        await guardarArchivo(ruta, f.foto);
        await guardarArchivo(miniaturaRuta, f.miniatura);
        fotosGuardadas.push({ ruta, miniaturaRuta, mime: 'image/jpeg', tamanoBytes: f.foto.length, ancho: f.ancho, alto: f.alto, sha256: sha256(f.foto), orden: i });
      }

      const ahora = new Date();
      const id = await this.ds.transaction(async (m) => {
        const consecutivo = await this.siguienteConsecutivo(m);
        const registro = m.getRepository(Registro).create({
          uuid: dto.uuid,
          consecutivo,
          sedeId: dto.sedeId ?? null,
          responsableId: usuario.id,
          responsableNombre: usuario.nombre,
          responsableCargo: usuario.cargo?.nombre ?? null,
          fechaRegistro: fecha,
          observaciones: dto.observaciones ?? null,
          latitud: dto.latitud != null ? String(dto.latitud) : null,
          longitud: dto.longitud != null ? String(dto.longitud) : null,
          precisionM: dto.precisionM ?? null,
          firmaRuta: rutaFirma,
          firmaFecha: ahora,
          receptorNombre: dto.receptor?.nombre ?? null,
          receptorDocumento: dto.receptor?.documento ?? null,
          receptorEntidad: dto.receptor?.entidad ?? null,
          receptorFirmaRuta: rutaFirmaReceptor,
          receptorFirmaFecha: rutaFirmaReceptor ? ahora : null,
          esPrueba: !!dto.esPrueba,
          creadoSinConexion: !!dto.creadoSinConexion,
          dispositivo: cliente.dispositivo,
          detalles: dto.detalles.map((d, i) => this.crearLinea(m, d, i, usuario.id, rutaFirma)),
        });
        const guardado = await m.getRepository(Registro).save(registro);
        if (fotosGuardadas.length) await m.getRepository(RegistroFoto).insert(fotosGuardadas.map((f) => ({ ...f, registroId: guardado.id })));
        await m.getRepository(Registro).update(guardado.id, { firmaHash: this.hashContenido(guardado, dto.detalles, fotosGuardadas.map((f) => f.sha256)) });
        return guardado.id;
      });

      if (dto.firma === 'nueva' && dto.guardarComoMiFirma) await this.firmasUsuario.guardar(u.id, firmaPng);
      await this.auditoria.registrar({
        // Los creados sin conexión llegan después: queda registrada la sincronización.
        accion: dto.creadoSinConexion ? 'registro.sincronizar' : 'registro.crear',
        usuario: u,
        entidad: 'registro',
        entidadId: id,
        detalle: { uuid: dto.uuid, fechaRegistro: dto.fechaRegistro, lineas: dto.detalles.length, fotos: fotos.length, sinConexion: !!dto.creadoSinConexion },
        cliente,
      });
      return { creado: true, registro: await this.detalle(id, u) };
    } catch (e) {
      await borrarCarpeta(carpeta);
      // Dos envíos simultáneos del mismo registro: el segundo devuelve el primero.
      if (e instanceof QueryFailedError && (e as QueryFailedError & { driverError?: { code?: string } }).driverError?.code === 'ER_DUP_ENTRY') {
        const ya = await this.registros.findOne({ where: { uuid: dto.uuid }, select: { id: true, responsableId: true } });
        if (ya) return this.respuestaExistente(ya, u);
      }
      throw e;
    }
  }

  private async respuestaExistente(r: { id: number; responsableId: number }, u: UsuarioSesion) {
    if (r.responsableId !== u.id) throw new ConflictException('El identificador del registro ya está en uso');
    return { creado: false, registro: await this.detalle(r.id, u) };
  }

  private crearLinea(m: EntityManager, d: LineaDto, orden: number, responsableId: number, firmaRuta: string) {
    return m.getRepository(RegistroDetalle).create({
      clasificacionId: d.clasificacionId,
      recipienteId: d.recipienteId,
      fechaPesada: d.fechaPesada,
      pesoKg: d.pesoKg.toFixed(2),
      responsableId,
      firmaRuta,
      orden,
    });
  }

  /** Registro N° oficial: contador con bloqueo de fila, sin huecos ni duplicados aunque lleguen registros a la vez. */
  private async siguienteConsecutivo(m: EntityManager): Promise<number> {
    const repo = m.getRepository(Consecutivo);
    let fila = await repo.findOne({ where: { nombre: 'registro' }, lock: { mode: 'pessimistic_write' } });
    if (!fila) {
      await repo.insert({ nombre: 'registro', valor: 0 });
      fila = await repo.findOneOrFail({ where: { nombre: 'registro' }, lock: { mode: 'pessimistic_write' } });
    }
    const valor = fila.valor + 1;
    await repo.update({ nombre: 'registro' }, { valor });
    return valor;
  }

  /** SHA-256 del contenido firmado: si alguien altera el registro en la BD, el hash deja de coincidir. */
  hashContenido(r: Pick<Registro, 'uuid' | 'consecutivo' | 'fechaRegistro' | 'responsableId' | 'sedeId'>, detalles: LineaDto[], fotosSha: string[]) {
    const contenido = {
      uuid: r.uuid,
      consecutivo: r.consecutivo,
      fechaRegistro: new Date(r.fechaRegistro).toISOString(),
      responsableId: r.responsableId,
      sedeId: r.sedeId ?? null,
      detalles: detalles.map((d) => [d.clasificacionId, d.recipienteId, d.fechaPesada, Number(d.pesoKg).toFixed(2)]),
      fotos: fotosSha,
    };
    return sha256(JSON.stringify(contenido));
  }

  private async validarCatalogos(m: EntityManager, sedeId: number | null | undefined, detalles: LineaDto[]) {
    if (sedeId && !(await m.getRepository(Sede).existsBy({ id: sedeId, activo: true }))) throw new UnprocessableEntityException('La sede o área seleccionada no existe o está inactiva');
    const idsC = [...new Set(detalles.map((d) => d.clasificacionId))];
    const idsR = [...new Set(detalles.map((d) => d.recipienteId))];
    const [nc, nr] = await Promise.all([m.getRepository(Clasificacion).countBy({ id: In(idsC), activo: true }), m.getRepository(Recipiente).countBy({ id: In(idsR), activo: true })]);
    if (nc !== idsC.length) throw new UnprocessableEntityException('Una de las clasificaciones no existe o está inactiva');
    if (nr !== idsR.length) throw new UnprocessableEntityException('Uno de los recipientes no existe o está inactivo');
  }

  private validarFechas(detalles: LineaDto[], fechaRegistro?: string) {
    const manana = new Date(Date.now() + 24 * 60 * MIN).toISOString().slice(0, 10);
    if (detalles.some((d) => d.fechaPesada > manana)) throw new UnprocessableEntityException('La fecha de una pesada no puede ser futura');
    if (fechaRegistro && new Date(fechaRegistro).getTime() > Date.now() + 10 * MIN) throw new UnprocessableEntityException('La fecha del registro no puede ser futura');
  }

  // ------------------------------------------------------------- consultar
  async listar(f: FiltroRegistrosDto, u: UsuarioSesion) {
    const q = this.registros
      .createQueryBuilder('r')
      .leftJoin('r.sede', 's')
      .select([
        'r.id AS id',
        'r.uuid AS uuid',
        'r.consecutivo AS consecutivo',
        'r.fecha_registro AS fechaRegistro',
        'r.responsable_id AS responsableId',
        'r.responsable_nombre AS responsableNombre',
        'r.responsable_cargo AS responsableCargo',
        'r.estado AS estado',
        'r.es_prueba AS esPrueba',
        'r.creado_sin_conexion AS creadoSinConexion',
        's.id AS sedeId',
        's.nombre AS sedeNombre',
      ])
      .addSelect((sq) => sq.select('COALESCE(SUM(d.peso_kg), 0)').from(RegistroDetalle, 'd').where('d.registro_id = r.id'), 'totalKg')
      .addSelect(
        (sq) => sq.select('COALESCE(SUM(d.peso_kg), 0)').from(RegistroDetalle, 'd').innerJoin(Clasificacion, 'c', 'c.id = d.clasificacion_id').where('d.registro_id = r.id').andWhere('c.tipo = :apr', { apr: TipoResiduo.Aprovechable }),
        'kgAprovechable',
      )
      .addSelect((sq) => sq.select('COUNT(*)').from(RegistroDetalle, 'd').where('d.registro_id = r.id'), 'lineas')
      .addSelect((sq) => sq.select('COUNT(*)').from(RegistroFoto, 'fo').where('fo.registro_id = r.id'), 'fotos');

    // El responsable solo ve sus propios registros, diga lo que diga el filtro.
    if (u.perfil !== Perfil.Administrador) q.andWhere('r.responsable_id = :yo', { yo: u.id });
    else if (f.responsableId) q.andWhere('r.responsable_id = :resp', { resp: f.responsableId });
    if (f.desde) q.andWhere('r.fecha_registro >= :desde', { desde: `${f.desde} 00:00:00` });
    if (f.hasta) q.andWhere('r.fecha_registro <= :hasta', { hasta: `${f.hasta} 23:59:59` });
    if (f.sedeId) q.andWhere('r.sede_id = :sede', { sede: f.sedeId });
    if (f.estado) q.andWhere('r.estado = :estado', { estado: f.estado });
    if (f.clasificacionId) q.andWhere('EXISTS (SELECT 1 FROM registro_detalles dc WHERE dc.registro_id = r.id AND dc.clasificacion_id = :cla)', { cla: f.clasificacionId });
    if (f.recipienteId) q.andWhere('EXISTS (SELECT 1 FROM registro_detalles dr WHERE dr.registro_id = r.id AND dr.recipiente_id = :rec)', { rec: f.recipienteId });
    if (f.texto) {
      const numero = /^\d+$/.test(f.texto) ? Number(f.texto) : -1;
      q.andWhere('(r.consecutivo = :num OR r.responsable_nombre LIKE :txt OR r.observaciones LIKE :txt OR r.receptor_nombre LIKE :txt)', { num: numero, txt: `%${f.texto.replace(/[%_]/g, '\\$&')}%` });
    }

    const total = await q.clone().getCount();
    const filas = await q
      .orderBy('r.consecutivo', 'DESC')
      .offset((f.pagina - 1) * f.tamano)
      .limit(f.tamano)
      .getRawMany<Record<string, unknown>>();
    const items = filas.map((x) => ({
      id: Number(x['id']),
      uuid: x['uuid'] as string,
      consecutivo: Number(x['consecutivo']),
      numero: numeroRegistro(Number(x['consecutivo'])),
      fechaRegistro: x['fechaRegistro'],
      responsableId: Number(x['responsableId']),
      responsableNombre: x['responsableNombre'],
      responsableCargo: x['responsableCargo'],
      estado: x['estado'],
      esPrueba: !!Number(x['esPrueba']),
      creadoSinConexion: !!Number(x['creadoSinConexion']),
      sede: x['sedeId'] ? { id: Number(x['sedeId']), nombre: x['sedeNombre'] } : null,
      totalKg: Number(x['totalKg']),
      kgAprovechable: Number(x['kgAprovechable']),
      lineas: Number(x['lineas']),
      fotos: Number(x['fotos']),
    }));
    return { items, total, pagina: f.pagina, tamano: f.tamano };
  }

  /** Carga un registro respetando la propiedad: a un responsable, el de otro "no existe" (404). */
  async cargar(id: number, u: UsuarioSesion, relaciones = true): Promise<Registro> {
    const r = await this.registros.findOne({
      where: { id },
      relations: relaciones ? { sede: true, detalles: { clasificacion: true, recipiente: true }, fotos: true } : {},
      order: relaciones ? { detalles: { orden: 'ASC' }, fotos: { orden: 'ASC' } } : undefined,
    });
    if (!r || (u.perfil !== Perfil.Administrador && r.responsableId !== u.id)) throw new NotFoundException('Registro no encontrado');
    return r;
  }

  async detalle(id: number, u: UsuarioSesion) {
    const r = await this.cargar(id, u);
    const { minutosEdicion } = await this.config.obtener();
    const editableHasta = new Date(r.creadoEn.getTime() + minutosEdicion * MIN);
    const esAdmin = u.perfil === Perfil.Administrador;
    const dentroDelPlazo = r.responsableId === u.id && editableHasta.getTime() > Date.now();
    const activo = r.estado === EstadoRegistro.Activo;
    const fotosSha = r.fotos.map((f) => f.sha256);
    const integridadOk = !!r.firmaHash && r.firmaHash === this.hashContenido(r, r.detalles.map((d) => ({ ...d, pesoKg: Number(d.pesoKg) })), fotosSha);
    const totales = { totalKg: 0, aprovechable: 0, noAprovechable: 0, peligroso: 0 };
    for (const d of r.detalles) {
      const kg = Number(d.pesoKg);
      totales.totalKg += kg;
      if (d.clasificacion.tipo === TipoResiduo.Aprovechable) totales.aprovechable += kg;
      else if (d.clasificacion.tipo === TipoResiduo.Peligroso) totales.peligroso += kg;
      else totales.noAprovechable += kg;
    }
    return {
      id: r.id,
      uuid: r.uuid,
      consecutivo: r.consecutivo,
      numero: numeroRegistro(r.consecutivo),
      fechaRegistro: r.fechaRegistro,
      creadoEn: r.creadoEn,
      actualizadoEn: r.actualizadoEn,
      estado: r.estado,
      sede: r.sede ? { id: r.sede.id, nombre: r.sede.nombre } : null,
      responsable: { id: r.responsableId, nombre: r.responsableNombre, cargo: r.responsableCargo },
      observaciones: r.observaciones,
      ubicacion: r.latitud && r.longitud ? { latitud: Number(r.latitud), longitud: Number(r.longitud), precisionM: r.precisionM } : null,
      detalles: r.detalles.map((d) => ({
        id: d.id,
        clasificacion: { id: d.clasificacion.id, nombre: d.clasificacion.nombre, tipo: d.clasificacion.tipo },
        recipiente: { id: d.recipiente.id, nombre: d.recipiente.nombre, colorFondo: d.recipiente.colorFondo, colorBorde: d.recipiente.colorBorde },
        fechaPesada: d.fechaPesada,
        pesoKg: Number(d.pesoKg),
      })),
      totales: Object.fromEntries(Object.entries(totales).map(([k, v]) => [k, Math.round(v * 100) / 100])) as typeof totales,
      fotos: r.fotos.map((f) => ({ id: f.id, ancho: f.ancho, alto: f.alto, tamanoBytes: f.tamanoBytes })),
      firma: { tiene: !!r.firmaRuta, fecha: r.firmaFecha, hash: r.firmaHash, integridadOk },
      receptor: r.receptorNombre ? { nombre: r.receptorNombre, documento: r.receptorDocumento, entidad: r.receptorEntidad, tieneFirma: !!r.receptorFirmaRuta } : null,
      anulacion: r.estado === EstadoRegistro.Anulado ? { motivo: r.anuladoMotivo, fecha: r.anuladoEn, porId: r.anuladoPorId } : null,
      esPrueba: r.esPrueba,
      creadoSinConexion: r.creadoSinConexion,
      permisos: {
        editar: activo && (esAdmin || dentroDelPlazo),
        anular: activo && (esAdmin || dentroDelPlazo),
        editableHasta: esAdmin ? null : editableHasta,
      },
    };
  }

  // ------------------------------------------------------- editar y anular
  private async verificarPermiso(r: Registro, u: UsuarioSesion, accion: 'editar' | 'anular') {
    if (r.estado !== EstadoRegistro.Activo) throw new UnprocessableEntityException('El registro está anulado y no se puede modificar');
    if (u.perfil === Perfil.Administrador) return;
    const { minutosEdicion } = await this.config.obtener();
    if (r.responsableId !== u.id || r.creadoEn.getTime() + minutosEdicion * MIN < Date.now()) {
      throw new ForbiddenException(`El plazo para ${accion} este registro ya venció. Solicítelo al administrador.`);
    }
  }

  async editar(id: number, dto: EditarRegistroDto, u: UsuarioSesion, cliente: InfoCliente) {
    const r = await this.cargar(id, u);
    await this.verificarPermiso(r, u, 'editar');
    const antes = await this.detalle(id, u);
    const sedeId = dto.sedeId !== undefined ? dto.sedeId : r.sedeId;
    const detalles = dto.detalles ?? r.detalles.map((d) => ({ clasificacionId: d.clasificacionId, recipienteId: d.recipienteId, fechaPesada: d.fechaPesada, pesoKg: Number(d.pesoKg) }));
    await this.validarCatalogos(this.ds.manager, dto.sedeId, dto.detalles ?? []);
    if (dto.detalles) this.validarFechas(dto.detalles);

    await this.ds.transaction(async (m) => {
      const cambios: Partial<Registro> = { sedeId };
      if (dto.observaciones !== undefined) cambios.observaciones = dto.observaciones;
      if (dto.esPrueba !== undefined && u.perfil === Perfil.Administrador) cambios.esPrueba = dto.esPrueba;
      if (dto.receptor !== undefined) {
        cambios.receptorNombre = dto.receptor?.nombre ?? null;
        cambios.receptorDocumento = dto.receptor?.documento ?? null;
        cambios.receptorEntidad = dto.receptor?.entidad ?? null;
        if (!dto.receptor) {
          cambios.receptorFirmaRuta = null;
          cambios.receptorFirmaFecha = null;
        }
      }
      if (dto.detalles) {
        await m.getRepository(RegistroDetalle).delete({ registroId: r.id });
        // La firma de cada línea es la del responsable del registro (quien pesó y firmó).
        await m.getRepository(RegistroDetalle).save(dto.detalles.map((d, i) => ({ ...this.crearLinea(m, d, i, r.responsableId, r.firmaRuta ?? ''), registroId: r.id, firmaRuta: r.firmaRuta })));
      }
      cambios.firmaHash = this.hashContenido({ ...r, sedeId }, detalles, r.fotos.map((f) => f.sha256));
      await m.getRepository(Registro).update(r.id, cambios);
    });

    const despues = await this.detalle(id, u);
    await this.auditoria.registrar({
      accion: 'registro.editar',
      usuario: u,
      entidad: 'registro',
      entidadId: id,
      detalle: {
        motivo: dto.motivo ?? null,
        antes: { sede: antes.sede, observaciones: antes.observaciones, detalles: antes.detalles, receptor: antes.receptor, hash: antes.firma.hash },
        despues: { sede: despues.sede, observaciones: despues.observaciones, detalles: despues.detalles, receptor: despues.receptor, hash: despues.firma.hash },
      },
      cliente,
    });
    return despues;
  }

  /** Anulación con motivo: nunca se borra físicamente. */
  async anular(id: number, dto: AnularRegistroDto, u: UsuarioSesion, cliente: InfoCliente) {
    const r = await this.cargar(id, u, false);
    await this.verificarPermiso(r, u, 'anular');
    const { affected } = await this.registros.update({ id, estado: EstadoRegistro.Activo }, { estado: EstadoRegistro.Anulado, anuladoMotivo: dto.motivo, anuladoPorId: u.id, anuladoEn: new Date() });
    if (!affected) throw new UnprocessableEntityException('El registro ya estaba anulado');
    await this.auditoria.registrar({ accion: 'registro.anular', usuario: u, entidad: 'registro', entidadId: id, detalle: { motivo: dto.motivo }, cliente });
    return this.detalle(id, u);
  }

  // -------------------------------------------------------------- archivos
  async rutaFoto(id: number, fotoId: number, miniatura: boolean, u: UsuarioSesion) {
    await this.cargar(id, u, false);
    const f = await this.fotos.findOneBy({ id: fotoId, registroId: id });
    if (!f) throw new NotFoundException('Foto no encontrada');
    return miniatura ? f.miniaturaRuta : f.ruta;
  }

  async rutaFirma(id: number, tipo: 'responsable' | 'receptor', u: UsuarioSesion) {
    const r = await this.cargar(id, u, false);
    const ruta = tipo === 'responsable' ? r.firmaRuta : r.receptorFirmaRuta;
    if (!ruta) throw new NotFoundException('Firma no disponible');
    return ruta;
  }

  /** Detalle y rutas de archivos para generar el PDF (respeta la propiedad del registro). */
  async paraPdf(id: number, u: UsuarioSesion) {
    const r = await this.cargar(id, u);
    return {
      detalle: await this.detalle(id, u),
      archivos: { firma: r.firmaRuta, firmaReceptor: r.receptorFirmaRuta, fotos: r.fotos.map((f) => f.ruta) },
    };
  }

  async auditarExporte(id: number, conFotos: boolean, u: UsuarioSesion, cliente: InfoCliente) {
    await this.auditoria.registrar({ accion: 'registro.pdf', usuario: u, entidad: 'registro', entidadId: id, detalle: { conFotos }, cliente });
  }
}

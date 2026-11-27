import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Clasificacion, Recipiente, Sede } from './catalogos.entity.js';
import { Usuario } from './seguridad.entity.js';

export enum EstadoRegistro {
  Activo = 'activo',
  Anulado = 'anulado',
}

/** Encabezado del "Cuadro de registro de peso de residuos". */
@Entity('registros')
@Index(['fechaRegistro', 'estado'])
export class Registro {
  @PrimaryGeneratedColumn() id: number;
  /** UUID generado en el dispositivo: hace idempotente la sincronización. */
  @Column({ type: 'char', length: 36, unique: true }) uuid: string;
  /** Registro N° oficial, asignado por el servidor. */
  @Column({ type: 'int', unsigned: true, unique: true }) consecutivo: number;
  @Index()
  @Column({ type: 'int', nullable: true }) sedeId: number | null;
  @ManyToOne(() => Sede, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'sede_id' })
  sede: Sede | null;
  @Index()
  @Column() responsableId: number;
  @ManyToOne(() => Usuario, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'responsable_id' })
  responsable: Usuario;
  /** Nombre y cargo del responsable al momento del registro (pie del talonario). */
  @Column({ length: 120 }) responsableNombre: string;
  @Column({ type: 'varchar', length: 100, nullable: true }) responsableCargo: string | null;
  /** Fecha y hora en que se diligenció en el dispositivo (puede ser anterior a la sincronización). */
  @Column({ type: 'datetime' }) fechaRegistro: Date;
  @Column({ type: 'text', nullable: true }) observaciones: string | null;
  @Column({ type: 'enum', enum: EstadoRegistro, default: EstadoRegistro.Activo }) estado: EstadoRegistro;
  @Column({ type: 'decimal', precision: 10, scale: 7, nullable: true }) latitud: string | null;
  @Column({ type: 'decimal', precision: 10, scale: 7, nullable: true }) longitud: string | null;
  @Column({ type: 'int', nullable: true }) precisionM: number | null;
  /** Firma del responsable del registro. */
  @Column({ type: 'varchar', length: 255, nullable: true }) firmaRuta: string | null;
  @Column({ type: 'datetime', nullable: true }) firmaFecha: Date | null;
  /** SHA-256 del contenido firmado (encabezado + detalle). */
  @Column({ type: 'char', length: 64, nullable: true }) firmaHash: string | null;
  /** Quien recibe el material (operador / gestor externo). Opcional. */
  @Column({ type: 'varchar', length: 120, nullable: true }) receptorNombre: string | null;
  @Column({ type: 'varchar', length: 20, nullable: true }) receptorDocumento: string | null;
  @Column({ type: 'varchar', length: 120, nullable: true }) receptorEntidad: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true }) receptorFirmaRuta: string | null;
  @Column({ type: 'datetime', nullable: true }) receptorFirmaFecha: Date | null;
  @Column({ type: 'varchar', length: 255, nullable: true }) anuladoMotivo: string | null;
  @Column({ type: 'int', nullable: true }) anuladoPorId: number | null;
  @Column({ type: 'datetime', nullable: true }) anuladoEn: Date | null;
  /** Registros de prueba: excluidos de analítica y reportes. */
  @Column({ default: false }) esPrueba: boolean;
  @Column({ default: false }) creadoSinConexion: boolean;
  @Column({ type: 'varchar', length: 255, nullable: true }) dispositivo: string | null;
  @CreateDateColumn() creadoEn: Date;
  @UpdateDateColumn() actualizadoEn: Date;
  @OneToMany(() => RegistroDetalle, (d) => d.registro, { cascade: ['insert'] }) detalles: RegistroDetalle[];
  @OneToMany(() => RegistroFoto, (f) => f.registro) fotos: RegistroFoto[];
}

/** Fila del talonario: Clasificación | Color/Recipiente | Fecha | Peso kg | Firma responsable. */
@Entity('registro_detalles')
@Index(['fechaPesada', 'clasificacionId'])
export class RegistroDetalle {
  @PrimaryGeneratedColumn() id: number;
  @Column() registroId: number;
  @ManyToOne(() => Registro, (r) => r.detalles, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'registro_id' })
  registro: Registro;
  @Column() clasificacionId: number;
  @ManyToOne(() => Clasificacion, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'clasificacion_id' })
  clasificacion: Clasificacion;
  @Index()
  @Column() recipienteId: number;
  @ManyToOne(() => Recipiente, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'recipiente_id' })
  recipiente: Recipiente;
  // utc: true → se lee tal cual está en la BD (sin esto, en Colombia UTC-5 se mostraba un día antes).
  @Column({ type: 'date', utc: true }) fechaPesada: string;
  @Column({ type: 'decimal', precision: 10, scale: 2 }) pesoKg: string;
  @Column() responsableId: number;
  @ManyToOne(() => Usuario, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'responsable_id' })
  responsable: Usuario;
  @Column({ type: 'varchar', length: 255, nullable: true }) firmaRuta: string | null;
  @Column({ type: 'smallint', default: 0 }) orden: number;
}

@Entity('registro_fotos')
export class RegistroFoto {
  @PrimaryGeneratedColumn() id: number;
  @Column() registroId: number;
  @ManyToOne(() => Registro, (r) => r.fotos, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'registro_id' })
  registro: Registro;
  @Column({ length: 255 }) ruta: string;
  @Column({ length: 255 }) miniaturaRuta: string;
  @Column({ length: 40 }) mime: string;
  @Column({ type: 'int', unsigned: true }) tamanoBytes: number;
  @Column({ type: 'smallint', unsigned: true }) ancho: number;
  @Column({ type: 'smallint', unsigned: true }) alto: number;
  @Column({ type: 'char', length: 64 }) sha256: string;
  @Column({ type: 'smallint', default: 0 }) orden: number;
  @CreateDateColumn() creadoEn: Date;
}

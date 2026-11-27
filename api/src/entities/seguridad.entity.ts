import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Perfil } from '../common/perfil.js';
import { Cargo } from './catalogos.entity.js';

@Entity('usuarios')
export class Usuario {
  @PrimaryGeneratedColumn() id: number;
  @Column({ length: 50, unique: true }) usuario: string;
  @Column({ length: 120 }) nombre: string;
  @Column({ type: 'varchar', length: 20, nullable: true }) documento: string | null;
  @Column({ type: 'varchar', length: 120, nullable: true }) correo: string | null;
  @Column({ type: 'int', nullable: true }) cargoId: number | null;
  @ManyToOne(() => Cargo, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'cargo_id' })
  cargo: Cargo | null;
  @Column({ type: 'enum', enum: Perfil }) perfil: Perfil;
  /** Nunca se selecciona por defecto, para que no salga en respuestas ni registros. */
  @Column({ type: 'char', length: 60, select: false }) passwordHash: string;
  /** Firma registrada en "Mi cuenta" (PNG en uploads/firmas). */
  @Column({ type: 'varchar', length: 255, nullable: true }) firmaRuta: string | null;
  @Column({ type: 'datetime', nullable: true }) firmaFecha: Date | null;
  @Column({ default: true }) activo: boolean;
  /** Obliga a cambiar la contraseña en el siguiente ingreso (usuario nuevo o clave restablecida). */
  @Column({ default: true }) debeCambiarPassword: boolean;
  /** Se incrementa al cambiar contraseña o perfil, o al desactivar: invalida los tokens ya emitidos. */
  @Column({ type: 'int', default: 0 }) versionToken: number;
  @Column({ type: 'datetime', nullable: true }) ultimoIngreso: Date | null;
  @CreateDateColumn() creadoEn: Date;
  @UpdateDateColumn() actualizadoEn: Date;
}

/** Sesión abierta (token de renovación rotativo). Solo se guarda el HMAC del secreto. */
@Entity('sesiones')
@Index(['usuarioId', 'revocadaEn'])
export class Sesion {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column() usuarioId: number;
  @ManyToOne(() => Usuario, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'usuario_id' })
  usuario: Usuario;
  /** Las rotaciones de un mismo ingreso comparten familia; si se reutiliza un token, se revoca la familia. */
  @Index()
  @Column({ type: 'char', length: 36 }) familia: string;
  @Column({ type: 'char', length: 64 }) tokenHash: string;
  @Column({ type: 'datetime' }) expiraEn: Date;
  @Column({ type: 'datetime' }) ultimoUsoEn: Date;
  @Column({ type: 'datetime', nullable: true }) revocadaEn: Date | null;
  @Column({ type: 'char', length: 36, nullable: true }) reemplazadaPor: string | null;
  @Column({ type: 'varchar', length: 45, nullable: true }) ip: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true }) dispositivo: string | null;
  @CreateDateColumn() creadoEn: Date;
}

/** Intentos de ingreso, para bloquear tras 10 fallos en 15 minutos (usuario + IP). */
@Entity('intentos_ingreso')
@Index(['usuario', 'ip', 'fecha'])
export class IntentoIngreso {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Column({ length: 50 }) usuario: string;
  @Column({ length: 45 }) ip: string;
  @Column() exitoso: boolean;
  @CreateDateColumn() fecha: Date;
}

@Entity('auditoria')
export class Auditoria {
  @PrimaryGeneratedColumn({ type: 'bigint' }) id: string;
  @Index()
  @Column({ type: 'int', nullable: true }) usuarioId: number | null;
  /** Copia del nombre: la auditoría se conserva aunque el usuario cambie. */
  @Column({ type: 'varchar', length: 120, nullable: true }) usuarioNombre: string | null;
  @Index()
  @Column({ length: 60 }) accion: string;
  @Column({ type: 'varchar', length: 60, nullable: true }) entidad: string | null;
  @Column({ type: 'varchar', length: 60, nullable: true }) entidadId: string | null;
  @Column({ type: 'json', nullable: true }) detalle: object | null;
  @Column({ type: 'varchar', length: 45, nullable: true }) ip: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true }) dispositivo: string | null;
  @Index()
  @CreateDateColumn({ precision: 3, default: () => 'CURRENT_TIMESTAMP(3)' }) fecha: Date;
}

/** Configuración del programa (identidad institucional, límites, líneas por defecto...). */
@Entity('parametros')
export class Parametro {
  @PrimaryColumn({ length: 80 }) clave: string;
  @Column({ type: 'json' }) valor: object;
  @Column({ type: 'int', nullable: true }) actualizadoPorId: number | null;
  @UpdateDateColumn() actualizadoEn: Date;
}

/** Contadores oficiales (Registro N°). Se incrementan con bloqueo de fila dentro de una transacción. */
@Entity('consecutivos')
export class Consecutivo {
  @PrimaryColumn({ length: 40 }) nombre: string;
  @Column({ type: 'int', unsigned: true, default: 0 }) valor: number;
}

export enum TipoRespaldo {
  Automatico = 'automatico',
  Manual = 'manual',
}

/** Copia de seguridad de la base de datos (como Cuidando La Guajira: guardada en la misma base, en partes). */
@Entity('respaldos')
export class Respaldo {
  @PrimaryGeneratedColumn() id: number;
  @Column({ type: 'enum', enum: TipoRespaldo }) tipo: TipoRespaldo;
  @Column({ length: 120 }) nombreArchivo: string;
  @Column({ type: 'bigint', unsigned: true, default: 0 }) tamanoBytes: string;
  @Column({ type: 'char', length: 64, nullable: true }) sha256: string | null;
  @Column({ type: 'int', default: 0 }) tablas: number;
  @Column({ type: 'int', default: 0 }) filas: number;
  @Column({ type: 'int', nullable: true }) duracionMs: number | null;
  @Column({ default: true }) exitoso: boolean;
  @Column({ type: 'varchar', length: 500, nullable: true }) mensaje: string | null;
  @Column({ type: 'int', nullable: true }) creadoPorId: number | null;
  @Index()
  @CreateDateColumn() creadoEn: Date;
}

/** Contenido de cada copia (gzip), partido en bloques para no superar max_allowed_packet. */
@Entity('respaldo_partes')
@Index(['respaldoId', 'orden'], { unique: true })
export class RespaldoParte {
  @PrimaryGeneratedColumn() id: number;
  @Column() respaldoId: number;
  @ManyToOne(() => Respaldo, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'respaldo_id' })
  respaldo: Respaldo;
  @Column({ type: 'int' }) orden: number;
  @Column({ type: 'longblob' }) datos: Buffer;
}

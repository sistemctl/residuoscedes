import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';

@Entity('cargos')
export class Cargo {
  @PrimaryGeneratedColumn() id: number;
  @Column({ length: 100, unique: true }) nombre: string;
  @Column({ default: true }) activo: boolean;
}

/** Sede o área de generación de residuos. */
@Entity('sedes')
export class Sede {
  @PrimaryGeneratedColumn() id: number;
  @Column({ length: 120, unique: true }) nombre: string;
  @Column({ type: 'varchar', length: 255, nullable: true }) descripcion: string | null;
  @Column({ default: true }) activo: boolean;
}

/** Color / recipiente del talonario (Bolsa negra, Cartón, Bolsa verde...). */
@Entity('recipientes')
export class Recipiente {
  @PrimaryGeneratedColumn() id: number;
  @Column({ length: 80, unique: true }) nombre: string;
  /** Color de fondo de la etiqueta, #RRGGBB. */
  @Column({ type: 'char', length: 7, default: '#E2E8EF' }) colorFondo: string;
  /** Color de borde y texto de la etiqueta, #RRGGBB. */
  @Column({ type: 'char', length: 7, default: '#465469' }) colorBorde: string;
  @Column({ type: 'smallint', default: 0 }) orden: number;
  @Column({ default: true }) activo: boolean;
}

export enum TipoResiduo {
  Aprovechable = 'aprovechable',
  NoAprovechable = 'no_aprovechable',
  Peligroso = 'peligroso',
}

@Entity('clasificaciones')
export class Clasificacion {
  @PrimaryGeneratedColumn() id: number;
  @Column({ length: 120, unique: true }) nombre: string;
  @Index()
  @Column({ type: 'enum', enum: TipoResiduo }) tipo: TipoResiduo;
  @Column({ type: 'varchar', length: 255, nullable: true }) descripcion: string | null;
  @Column({ type: 'int', nullable: true }) recipienteDefectoId: number | null;
  @ManyToOne(() => Recipiente, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'recipiente_defecto_id' })
  recipienteDefecto: Recipiente | null;
  @Column({ type: 'smallint', default: 0 }) orden: number;
  @Column({ default: true }) activo: boolean;
}

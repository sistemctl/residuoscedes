import type { DataSourceOptions } from 'typeorm';
import { env } from '../config/env.js';
import { ENTIDADES } from '../entities/index.js';
import { MIGRACIONES } from './migrations/index.js';
import { SnakeNamingStrategy } from './naming.strategy.js';

export const typeormOptions: DataSourceOptions = {
  type: 'mysql',
  host: env.db.host,
  port: env.db.puerto,
  username: env.db.usuario,
  password: env.db.clave,
  database: env.db.nombre,
  charset: 'utf8mb4_unicode_ci',
  timezone: 'Z', // fechas en UTC, como Cuidando La Guajira
  entities: ENTIDADES,
  namingStrategy: new SnakeNamingStrategy(),
  // La estructura solo cambia por migraciones (nunca synchronize con datos reales).
  synchronize: false,
  migrations: MIGRACIONES,
  migrationsTableName: 'migraciones',
  migrationsRun: true,
  migrationsTransactionMode: 'each',
  bigNumberStrings: true,
  supportBigNumbers: true,
};

// DataSource para el CLI de TypeORM (generar y ejecutar migraciones). Ver scripts "migracion:*" en package.json.
import { DataSource } from 'typeorm';
import { typeormOptions } from './typeorm.options.js';

export default new DataSource({ ...typeormOptions, migrationsRun: false });

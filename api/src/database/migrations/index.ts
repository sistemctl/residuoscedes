// Lista de migraciones en orden. Al generar una nueva (npm run migracion:generar -- src/database/migrations/Nombre),
// agréguela aquí.
import { Inicial1764252000000 } from './1764252000000-Inicial.js';
import { Respaldos1764270000000 } from './1764270000000-Respaldos.js';

export const MIGRACIONES = [Inicial1764252000000, Respaldos1764270000000];

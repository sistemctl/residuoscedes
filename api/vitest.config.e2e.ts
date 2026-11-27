import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Base de datos y carpeta de archivos separadas: los datos de prueba nunca se mezclan con los reales.
    env: { NODE_ENV: 'test', BCRYPT_COSTO: '4' },
    fileParallelism: false,
    // En Windows los procesos hijos (pool 'forks') de Vitest se cierran de forma intermitente con esta suite;
    // con hilos es estable. El servidor real no se ve afectado (probado con carga).
    pool: 'threads',
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});

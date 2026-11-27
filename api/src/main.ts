import { env } from './config/env.js';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { AppModule } from './app.module.js';
import { configurarApp } from './app.setup.js';

/** En producción la misma API publica la aplicación Angular (un solo puerto: 3101). */
function servirAplicacionWeb(app: NestExpressApplication, logger: Logger) {
  const dir = env.webDistDir;
  const index = join(dir, 'index.html');
  if (!existsSync(index)) {
    logger.warn(`No se encontró la aplicación web compilada en ${dir} (en desarrollo use "npm start" en web/).`);
    return;
  }
  app.useStaticAssets(dir, {
    index: false,
    setHeaders: (res, ruta) => {
      // Archivos con hash en el nombre: caché larga. index.html, ngsw.json y el manifiesto: siempre frescos.
      if (/\.[0-9a-z]{8,}\.(js|css|woff2?)$/i.test(ruta)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      else res.setHeader('Cache-Control', 'no-cache');
    },
  });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path === '/api' || !req.accepts('html')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(index);
  });
  logger.log(`Aplicación web servida desde ${dir}`);
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  const logger = new Logger('Inicio');
  configurarApp(app);
  servirAplicacionWeb(app, logger);
  app.enableShutdownHooks();
  await app.listen(env.puerto, '0.0.0.0');
  // HTTPS local opcional, en paralelo: necesario en los celulares para el modo sin conexión (Service Worker) y la ubicación.
  const { cert, key, puerto } = env.httpsLocal;
  if (cert && key) {
    if (existsSync(cert) && existsSync(key)) {
      createServer({ cert: readFileSync(cert), key: readFileSync(key) }, app.getHttpAdapter().getInstance()).listen(puerto, '0.0.0.0', () => logger.log(`HTTPS local en https://<IP-del-servidor>:${puerto}`));
    } else {
      logger.warn(`No se encontraron los archivos del certificado HTTPS (${cert}, ${key}); solo se sirve HTTP.`);
    }
  }
  logger.log(`Control de Recolección de Materiales escuchando en http://localhost:${env.puerto} (BD: ${env.db.nombre})`);
}

await bootstrap();

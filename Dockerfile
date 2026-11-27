# syntax=docker/dockerfile:1
# =============================================================================
#  Control de Recolección de Materiales — imagen de producción
#  Un solo proceso Node.js sirve la API y la aplicación Angular (puerto 3101),
#  igual que en Windows y en cPanel.
#
#  Construir:  docker build -t control-materiales .
#  Usar con:   docker compose -f docker-compose.prod.yml up -d   (ver README)
# =============================================================================

# Versión fija: la misma de desarrollo (Node 24.15.0, npm 11.12.1).
ARG NODE_IMAGE=node:24.15.0-bookworm-slim

# ---------------------------------------------------------------- web (Angular)
FROM ${NODE_IMAGE} AS web
WORKDIR /src/web
ENV NG_CLI_ANALYTICS=false
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npx ng build --configuration production

# ------------------------------------------------------------------ API (Nest)
FROM ${NODE_IMAGE} AS api
WORKDIR /src/api
COPY api/package.json api/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY api/ ./
RUN npx nest build

# Dependencias de producción, instaladas en Linux: así sharp trae sus binarios de Linux
# (los node_modules de Windows no sirven aquí; .dockerignore impide copiarlos).
FROM ${NODE_IMAGE} AS deps
WORKDIR /src/api
COPY api/package.json api/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# ---------------------------------------------------------------------- final
FROM ${NODE_IMAGE} AS final
ENV NODE_ENV=production \
    PORT=3101 \
    TZ=UTC
WORKDIR /app

# Fuentes para dibujar el texto de los logos SVG (sharp/librsvg). La imagen slim no trae ninguna:
# sin esto, un logo SVG con letras se convertía en cuadritos. DejaVu cubre tildes y eñes.
RUN apt-get update \
 && apt-get install -y --no-install-recommends fontconfig fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/*

# Misma estructura que el proyecto: /app/api (API) y /app/web/dist/web/browser (web).
# La API ubica todo a partir de /app/api/package.json.
# El código queda de root (solo lectura para la app): aunque se explotara una falla, no se puede alterar.
COPY api/package.json ./api/package.json
COPY api/assets ./api/assets
COPY --from=deps /src/api/node_modules ./api/node_modules
COPY --from=api /src/api/dist ./api/dist
COPY --from=web /src/web/dist/web/browser ./web/dist/web/browser

# Datos que deben sobrevivir a las actualizaciones: van en volúmenes (ver docker-compose.prod.yml).
RUN mkdir -p /app/uploads /app/backups && chown -R node:node /app/uploads /app/backups
VOLUME ["/app/uploads", "/app/backups"]

# Sin privilegios de administrador dentro del contenedor.
USER node
EXPOSE 3101

# Verifica la app y su conexión con la base de datos.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3101)+'/api/salud').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Node directamente (no npm): recibe las señales de parada y cierra limpio.
CMD ["node", "api/dist/main.js"]

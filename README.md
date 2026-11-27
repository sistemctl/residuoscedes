# Control de Recolección de Materiales

Aplicación web que digitaliza el **Cuadro de Registro de Peso de Residuos** (talonario institucional de Clínica CEDES). Permite registrar, pesar, evidenciar con fotos y firmas, y analizar los residuos generados y entregados.

Sigue la arquitectura del sistema **Cuidando La Guajira** (ver *Informe Sistema de informacion Cuidando La Guajira.pdf*), pero es un proyecto independiente: carpeta, base de datos y puertos propios.

| Capa | Tecnología |
|---|---|
| Lenguaje | TypeScript |
| Aplicación web | Angular 22 (componentes standalone, sin zone.js) |
| Servidor | NestJS 12 sobre Express y Node.js 24 |
| Acceso a datos | TypeORM 1.1 + mysql2, con migraciones |
| Base de datos | MySQL 8.4 en Docker (`control_materiales`, utf8mb4, fechas en UTC) |
| Autenticación | JWT (acceso 15 min + renovación rotativa) y bcrypt |
| Validación | class-validator y class-transformer |
| Sin conexión | Service Worker de Angular (PWA) + IndexedDB (Dexie 4) |
| Imágenes | sharp (validación por contenido, fotos JPEG ≤1600 px sin EXIF, miniaturas) |
| Firma en pantalla | signature_pad |
| PDF | pdfmake 0.3 (formato del talonario) |
| Excel | ExcelJS |
| Gráficas | Chart.js 4 |

| Uso | Puerto |
|---|---|
| API y aplicación compilada (producción local) | **3101** |
| Angular en desarrollo | **4301** |
| MySQL (solo este equipo, 127.0.0.1) | 3306 |
| Cuidando La Guajira (no se toca) | 3000 |

---

## Estado del proyecto

| Fase | Contenido | Estado |
|---|---|---|
| 1 | Estructura, BD + migraciones + seed, ingreso, perfiles, diseño Liquid Glass, identidad institucional | ✅ Lista |
| 2 | Formulario de recolección, fotos, firma, PDF del registro | ✅ Lista |
| 3 | Funcionamiento sin conexión (PWA + IndexedDB + sincronización) | ✅ Lista |
| 4 | Analítica y reportes PDF/Excel | ✅ Lista |
| 5 | Auditoría, configuración, respaldos, servicio de Windows, HTTPS local y despliegue | ✅ Lista |

---

## Requisitos (Windows)

| Programa | Versión | Instalación |
|---|---|---|
| Node.js | 24 LTS (o 22) | <https://nodejs.org> o `winget install OpenJS.NodeJS.LTS` |
| Docker Desktop | reciente | `winget install Docker.DockerDesktop` |
| Git | reciente | `winget install Git.Git` |
| Angular CLI (opcional) | 22 | `npm install -g @angular/cli@22` |

En Docker Desktop active **Settings → General → "Start Docker Desktop when you sign in"** para que la base de datos arranque sola con Windows.

## Instalación paso a paso

```powershell
cd C:\Proyectos\CR_

# 1. Variables de entorno: copie el ejemplo y cambie TODAS las claves
copy .env.example .env
#    Genere cada clave JWT con:
#    node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"

# 2. Dependencias de la API y de la web
npm run instalar

# 3. Base de datos (crea el contenedor cm-mysql y las bases control_materiales y control_materiales_test)
npm run bd

# 4. Tablas (migraciones) y datos iniciales (Clínica CEDES, catálogos del talonario, usuario admin)
npm run seed
```

El seed se puede ejecutar varias veces: no duplica ni sobrescribe lo que ya exista.

## Credenciales iniciales

Antes de ejecutar el seed, define `ADMIN_CLAVE_INICIAL` en `.env`. No se incluye ninguna contraseña en el repositorio.

> ⚠️ En el primer ingreso el sistema **obliga a cambiar esta contraseña**. Hágalo antes de dar acceso a otras personas.

## Ejecutar en desarrollo

Dos consolas:

```powershell
npm run dev:api    # API en http://localhost:3101 (se recarga al guardar)
npm run dev:web    # Angular en http://localhost:4301 (redirige /api a la 3101)
```

Abra <http://localhost:4301>.

## Compilar y ejecutar en producción local

```powershell
npm run build      # compila Angular y la API
npm start          # un solo proceso en http://localhost:3101 (API + aplicación)
```

La API sirve también la aplicación Angular compilada (`web/dist/web/browser`), igual que Cuidando La Guajira. Así funciona con un solo puerto, lo que también sirve para publicarla en un hosting Node.js con cPanel.

## Instalación en Windows con arranque automático (Fase 5)

La aplicación queda como **servicio de Windows** (`ControlMateriales`):
- arranca sola al encender el equipo, sin ventanas de consola;
- se reinicia sola si se detiene;
- si la base de datos aún no está lista (Docker iniciando), reintenta durante unos 5 minutos.

```powershell
npm run servicio:instalar     # compila e instala (Windows pide permiso de administrador)
npm run servicio:reiniciar    # después de actualizar el código: npm run build y luego esto
npm run servicio:quitar       # desinstalar
```

- Los registros del servicio quedan en `scripts\daemon\`.
- También se puede administrar desde *Servicios* de Windows (`services.msc`) → **ControlMateriales**.
- **Docker Desktop:** active *Settings → General → "Start Docker Desktop when you sign in"*. El contenedor `cm-mysql` arranca solo con Docker (`restart: unless-stopped`).
- **Importante:** Docker Desktop arranca cuando **un usuario inicia sesión** en Windows. En el equipo servidor, deje configurado el inicio de sesión automático, o inicie sesión después de cada reinicio.

## Copias de seguridad (Fase 5)

Hay dos niveles de copia.

1. **Dentro de la aplicación** (como Cuidando La Guajira; módulo *Auditoría y respaldos*):
   - copia automática diaria a las **2:00 a. m. (hora de Colombia)**, en formato `.sql.gz`;
   - se guarda dentro de la misma base de datos y en la carpeta `backups\`;
   - se conservan **30 días**;
   - se puede generar y descargar en cualquier momento.
   
   Variables: `RESPALDO_HORA` (−1 la desactiva), `RESPALDO_DIAS`, `BACKUPS_DIR`.
2. **Copia externa con el Programador de tareas** (`scripts\respaldo.ps1`):
   - hace `mysqldump` dentro del contenedor y además copia la carpeta `uploads\` (fotos, firmas, logos), que **no** está en la base de datos;
   - lo ideal es apuntarla a otro disco, una USB o una carpeta sincronizada en la nube:
   ```powershell
   npm run respaldo                                   # probarla ahora
   pwsh -File scripts\instalar-tarea-respaldo.ps1 -Hora 02:30 -Destino "D:\Respaldos\ControlMateriales"
   pwsh -File scripts\instalar-tarea-respaldo.ps1 -Quitar
   ```
   Deja un registro en `<Destino>\respaldo.log`.

### Restaurar una copia

```powershell
# 1. Detener la app:   npm run servicio:quitar   (o cerrar npm start)
# 2. Restaurar la base (Git Bash):
gunzip -c respaldo-control_materiales-AAAAMMDD-HHMM.sql.gz | docker exec -i cm-mysql mysql --default-character-set=utf8mb4 -ucm_app -p control_materiales
# 3. Restaurar las fotos: copiar <Destino>\uploads sobre C:\Proyectos\CR_\uploads
# 4. Volver a iniciar:   npm run servicio:instalar
```

En cPanel: phpMyAdmin → la base → *Importar* → el archivo `.sql.gz`. La restauración completa está cubierta por las pruebas automáticas: se borran datos, se restaura la copia y se comprueba que vuelven.

## HTTPS en la red local (opcional, recomendado para celulares)

Por `http://IP:3101` los celulares registran sin conexión mientras la app está abierta. Pero el navegador **solo** permite abrir la app sin red (Service Worker), instalarla y usar la **ubicación GPS** por **HTTPS**. Para tenerlo en la red Wi-Fi, como Cuidando La Guajira:

```powershell
npm run https:certificado       # crea certs\ (autoridad local + certificado del equipo) y lo agrega a .env
npm run servicio:reiniciar      # o reiniciar npm start
# Firewall (PowerShell como administrador):
New-NetFirewallRule -DisplayName "Control de Materiales HTTPS (3443)" -Direction Inbound -Protocol TCP -LocalPort 3443 -Action Allow -Profile Private
```

En **cada celular**, una sola vez:
1. Abra `http://IP-del-servidor:3101/api/certificado-ca` y descargue el certificado.
2. Instálelo:
   - **Android:** *Ajustes → Seguridad → Más ajustes → Cifrado y credenciales → Instalar certificado → Certificado de CA*.
   - **iPhone:** abra el perfil descargado en *Ajustes*, instálelo y luego vaya a *Ajustes → General → Información → Configuración de confianza de certificados* y active la confianza.
3. Desde entonces entre por **`https://IP-del-servidor:3443`**. Ahí puede instalar la app con *Agregar a pantalla de inicio*.

Tenga en cuenta:
- La app sigue respondiendo también por HTTP en el puerto 3101, para los computadores.
- Si cambia la IP del servidor, vuelva a ejecutar `npm run https:certificado`. La autoridad local se conserva, así que no hay que reinstalar nada en los celulares.
- **El archivo `certs\ca.key` nunca debe salir del equipo.**

## Publicar en un hosting cPanel (GoDaddy u otro con "Setup Node.js App")

1. En el equipo de desarrollo, ejecute `npm run empaquetar:cpanel`. Genera `deploy\control-materiales-AAAAMMDD-HHMM.zip`, con la API compilada, la web y `api\app.cjs`.
2. En cPanel → **MySQL Databases**:
   - cree la base y el usuario;
   - asígnele **todos los privilegios** sobre esa base;
   - use cotejamiento `utf8mb4_unicode_ci`.
3. Suba el zip con el **Administrador de archivos** y descomprímalo, por ejemplo en `/home/usuario/control-materiales`.
4. En **Setup Node.js App → Create Application**:
   - Node.js 22 o superior;
   - Application mode `Production`;
   - Application root `control-materiales/api`;
   - Application URL: el dominio o subdominio;
   - Application startup file: **`app.cjs`**.
5. En la misma pantalla:
   - pulse **Run NPM Install**;
   - agregue las variables de entorno: `DB_HOST=localhost`, `DB_PORT=3306`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (genérelas como dice `.env.example`), `HTTPS=true` y `TRUST_PROXY=1`.
6. **Datos iniciales:** en la *Terminal* de cPanel, active el entorno con el comando que muestra Setup Node.js App y ejecute `cd ~/control-materiales/api && npm run seed`. Al arrancar, la app crea las tablas sola con las migraciones.
7. **Restart** de la aplicación. El certificado del dominio (AutoSSL) da HTTPS, así que el modo sin conexión, la instalación y el GPS funcionan completos en los celulares.
8. **Para actualizar:** genere un zip nuevo, reemplace `api/dist`, `api/package*.json` y `web/dist`, pulse *Run NPM Install* y luego *Restart*. **No borre** `uploads/` ni `backups/`.

Las copias automáticas de la aplicación también funcionan en cPanel: no necesitan `mysqldump`. Descárguelas cada tanto desde *Auditoría y respaldos* o con el *Backup* de cPanel.

## Entrar desde celulares y otros equipos (Wi-Fi)

1. Averigüe la IP del servidor: `ipconfig` → "Adaptador de LAN inalámbrica Wi-Fi" → *Dirección IPv4* (por ejemplo `192.168.1.17`).
2. Permita el puerto 3101 en el firewall (una sola vez, en PowerShell **como administrador**):
   ```powershell
   New-NetFirewallRule -DisplayName "Control de Materiales (3101)" -Direction Inbound -Protocol TCP -LocalPort 3101 -Action Allow -Profile Private
   ```
3. Desde el celular, conectado a la misma red Wi-Fi, abra `http://192.168.1.17:3101`.

La base de datos **no** queda expuesta a la red: solo escucha en `127.0.0.1`.

## Producción con Docker (aplicación + base de datos)

Alternativa a Node instalado en Windows y a cPanel: todo corre en contenedores, ideal para un servidor **Linux** con Docker Engine.

| Archivo | Para qué |
|---|---|
| `Dockerfile` | Imagen de la aplicación: Angular y la API se compilan **dentro** de Linux; las dependencias se instalan ahí (así `sharp` tiene sus binarios de Linux). Node 24.15.0 fijo, usuario sin privilegios, código de solo lectura, fuentes para los logos SVG y healthcheck `/api/salud`. |
| `.dockerignore` | Deja fuera `node_modules` de Windows, `.env`, `certs`, `uploads`, `backups` y lo que no hace falta en producción. |
| `docker-compose.prod.yml` | Aplicación (puerto 3101) + MySQL 8.4.13 (sin puertos publicados) + volúmenes para **base de datos, fotos/firmas/logos y copias**. |

```bash
# 1. .env con claves propias (copie .env.example). DB_HOST no importa: el compose usa "mysql".
docker compose -f docker-compose.prod.yml up -d --build                 # construir y arrancar
docker compose -f docker-compose.prod.yml run --rm app node api/dist/database/seeds/seed.js   # solo la 1.ª vez
docker compose -f docker-compose.prod.yml ps                             # ambos deben estar "healthy"
docker compose -f docker-compose.prod.yml logs -f app

# Actualizar a una versión nueva (los datos se conservan en los volúmenes)
git pull && docker compose -f docker-compose.prod.yml up -d --build
```

> ⚠ **Nunca** use `docker compose ... down -v`: la `-v` **borra los volúmenes** con la base de datos, las fotos y las copias.

**Importante:**

- **No use los dos compose a la vez en el mismo equipo.** `docker-compose.yml` es la base de datos de desarrollo y `docker-compose.prod.yml` es todo en producción. Los dos usan el contenedor `cm-mysql` y el mismo volumen de la base.
- **HTTPS:** ponga delante un proxy con certificado (Caddy, Nginx o Traefik), con `HTTPS=true` y `TRUST_PROXY` con la IP o la subred del proxy. Sin HTTPS no funcionan en los celulares el modo sin conexión, la instalación de la app ni el GPS.
- **IP real de los usuarios:** el bloqueo de ingreso, los límites de solicitudes y la auditoría trabajan por IP.
  - Con Docker Engine en Linux, sin proxy, la app ve la IP real.
  - Con **Docker Desktop en Windows** (verificado), todas las conexiones llegan como la IP interna de Docker (p. ej. `172.19.0.1`). Por eso, en Windows es preferible la instalación como servicio, o poner un proxy delante y configurar `TRUST_PROXY`.
- **Una sola copia de la app:** no levante réplicas. Las migraciones corren al arrancar.
- **Copias de seguridad:**
  - las automáticas de la app quedan en el volumen `cm_backups`;
  - para la base desde el servidor: `docker exec cm-mysql sh -c 'mysqldump --single-transaction --no-tablespaces -u cm_app -p control_materiales' | gzip > respaldo.sql.gz`;
  - para las fotos: copie el volumen `cm_uploads` (p. ej. con `docker run --rm -v control-materiales_cm_uploads:/datos -v $PWD:/destino alpine tar czf /destino/uploads.tgz -C /datos .`).

## Pruebas automáticas

```powershell
npm test
```

Corren contra la base separada `control_materiales_test` y la carpeta `uploads-test/`, así que nunca tocan los datos reales. Son 49 pruebas en cinco grupos:
- **Ingreso y sesiones:** bloqueo tras 10 intentos, renovación y reuso de tokens, cierre de sesiones.
- **Permisos por perfil** e **identidad institucional:** logos SVG convertidos a PNG, archivos falsos, más de 2 MB, tildes y eñes.
- **Registros:** consecutivo sin duplicados, idempotencia, fotos, firmas, PDF, edición, anulación, integridad y sincronización sin conexión.
- **Analítica y reportes:** cuentas verificadas con datos conocidos.
- **Configuración, auditoría y copias de seguridad,** incluida la restauración completa.

No ejecute dos `npm test` al mismo tiempo: usan la misma base de pruebas.

## Perfiles

| Perfil | Puede |
|---|---|
| Administrador | Todo: usuarios, identidad institucional, catálogos, auditoría, registros, analítica y reportes |
| Responsable (recolector) | Crear registros, tomar fotos, firmar y ver sus propios registros |
| Consulta | Solo analítica y reportes |

Los permisos se verifican **en el servidor** en cada solicitud: aunque alguien conozca la dirección de una pantalla, recibe 403.

## Registro de recolección (Fase 2)

- **Formulario en 5 pasos:** Lugar → Materiales y peso → Fotos → Firma → Confirmar.
- **Líneas como el talonario:** clasificación, color o recipiente, fecha y peso en kg. Se precargan las líneas sugeridas (No aprovechables–Bolsa negra y Aprovechables–Cartón) y se pueden agregar o quitar.
- **Responsable automático:** el nombre y el cargo los pone el servidor desde la sesión, nunca desde el formulario.
- **Fotos:** con la cámara (`capture="environment"`, funciona sin HTTPS) o desde la galería. Se reducen en el celular (~1600 px, JPEG 0,75) y el servidor las vuelve a procesar y les quita los metadatos.
- **Firma del responsable:** la registrada una vez en *Mi cuenta* o una dibujada en el momento. La firma de quien recibe el material es opcional.
- **Registro N° oficial:** lo asigna el servidor con un contador bloqueado, sin huecos ni duplicados.
- **Sin duplicados:** cada registro lleva un UUID generado en el dispositivo; si se reenvía, no se duplica (base del modo sin conexión de la Fase 3).
- **Integridad:** se guarda una huella SHA-256 del contenido firmado, y el detalle avisa si alguien alteró los datos directamente en la BD.
- **Edición y anulación:** las hace el creador dentro del plazo configurable (por defecto 24 h) o el administrador en cualquier momento. La anulación pide un motivo y no borra nada. Todo queda en la auditoría.
- **PDF:** misma apariencia del talonario, con marca *ANULADO* cuando corresponde, marca de agua opcional y anexo fotográfico opcional.
- **Ubicación (opcional):** el navegador solo la permite por HTTPS o en el mismo equipo (`localhost`).

## Funcionamiento sin conexión (Fase 3)

- **Registros sin red:** si no hay conexión con el servidor, el registro se guarda en el dispositivo (IndexedDB), con sus fotos y firmas, y un **N° provisional** (P-001…). El oficial lo asigna el servidor al sincronizar.
- **Sincronización automática:** se envía al volver la conexión y también con el botón *Sincronizar ahora*.
  - Si falla, reintenta con espera creciente (15 s, 30 s… hasta 10 min).
  - Lo que el servidor rechaza (datos no válidos) queda marcado *Requiere atención*, con el motivo, para reintentarlo o descartarlo.
  - El envío es **idempotente** (UUID del dispositivo): reenviar no duplica.
- **Indicador:** muestra *En línea* o *Sin conexión*, el número de pendientes en la barra y en el menú, y una franja de aviso mientras no hay red.
- **Copia local automática:** al entrar con red se guardan los catálogos, la identidad institucional y la firma registrada. *Pendientes de envío → Preparar para trabajar sin conexión* la fuerza antes de salir a campo.
- **Cierre de sesión:** se borran la sesión y la copia de la firma, pero **se conservan los registros pendientes**. Se avisa antes de salir y se envían cuando el mismo usuario vuelva a ingresar. Ningún otro usuario los ve ni los envía.
- **App instalable (PWA):** tiene Service Worker y un manifiesto con el nombre y el ícono de la *Identidad institucional*. Permite abrir la app sin red y avisa cuando hay una versión nueva.

> **Importante:** el navegador solo activa el Service Worker (abrir la app sin red, instalarla) por **HTTPS** o en `localhost`. Por `http://IP:3101` desde un celular, los registros sin conexión **sí funcionan** mientras la app esté abierta (todas las pantallas se precargan), pero si se recarga la página sin red no abrirá. En producción con dominio y certificado (cPanel) o con HTTPS local (Fase 5) funciona completo.
>
> Sin conexión no se puede iniciar sesión. El cierre por inactividad (30 min) sigue activo; los pendientes no se pierden, pero hay que volver a ingresar con red para enviarlos.

## Analítica y reportes (Fase 4)

Perfiles **Administrador** y **Consulta**. Todo se calcula en el servidor con consultas SQL agregadas. Los kg se cuentan por la **fecha de cada pesada** y se excluyen los registros anulados y los marcados como prueba.

- **Filtros globales**, compartidos entre Analítica y Reportes: periodo (este mes, mes anterior, últimos 30 o 90 días, este año, año anterior o rango personalizado), sede/área, clasificación, color/recipiente y responsable.
- **Indicadores:**
  - total en kg, registros, kg aprovechables, no aprovechables y peligrosos, y **% de aprovechamiento**;
  - promedio diario y por registro;
  - variación frente al periodo anterior de igual duración.
- **Gráficas** (Chart.js), cada una con su botón *Ver tabla*:
  - composición por tipo de residuo;
  - evolución por día, semana, mes o año;
  - kg por clasificación y por recipiente;
  - ranking de sedes/áreas y de responsables;
  - comparativo del año contra el anterior.
- **Colores de las gráficas:** se comprobaron con un validador de contraste y de daltonismo, en modo claro y oscuro.
- **Reportes:**
  - **PDF consolidado:** encabezado institucional, indicadores, totales, listado de registros con la firma del responsable, anexo opcional de fotos y bloque "Elaborado por / Revisado por".
  - **Excel:** hojas *Resumen*, *Detalle* (una fila por pesada, con autofiltro) y *Mensual*.
  - **Consolidado mensual por clasificación** de un año, en PDF horizontal y en Excel, como soporte del plan de gestión de residuos.
- **Auditoría:** cada descarga queda registrada con usuario, IP y filtros.

> Las pruebas automáticas usan una sola base (`control_materiales_test`): no ejecute `npm test` dos veces al mismo tiempo.

## Configuración y auditoría (Fase 5)

- **Configuración** (solo administrador), sin tocar el código:
  - clasificaciones (con su tipo: aprovechable, no aprovechable o peligroso), colores/recipientes (con los colores de su etiqueta), sedes/áreas y cargos;
  - los elementos usados no se borran: se **desactivan** y dejan de ofrecerse en los formularios;
  - **parámetros del registro:** máximo de fotos, plazo para editar o anular, y líneas sugeridas.
- **Auditoría y respaldos** (solo administrador):
  - registro de cada acción con usuario, fecha y hora, IP y dispositivo;
  - filtros por fechas, tipo de acción, usuario y texto, y detalle de cada cambio (antes y después);
  - copias de seguridad: estado, generación y descarga.

## Seguridad implementada (Fase 1)

- **Contraseñas:** cifradas con bcrypt. Mínimo 8 caracteres, con letras y números. Cambio obligatorio en el primer ingreso o después de que el administrador la restablezca.
- **Bloqueo de ingreso:** tras **10 intentos fallidos en 15 minutos** (por usuario + IP). Una clave incorrecta y un usuario inexistente reciben la misma respuesta, en el mismo tiempo.
- **Inactividad:** la sesión se cierra a los **30 minutos sin actividad**, con aviso un minuto antes.
- **Cierre de sesiones:** al cambiar la contraseña o el perfil, o al desactivar un usuario, se cierran sus sesiones en otros equipos. Al salir se borra la sesión del dispositivo.
- **Renovación de sesión:** el token de renovación es rotativo. Si se reutiliza uno, se revocan todas las sesiones de ese ingreso.
- **Cabeceras y límites:** cabeceras OWASP (CSP, X-Frame-Options, X-Content-Type-Options; HSTS cuando se use HTTPS) y límite de solicitudes por IP.
- **Validación:** se validan todos los datos que llegan a la API. Las imágenes se revisan por su contenido, no por la extensión, y los SVG se convierten a PNG.
- **Auditoría:** queda registrado quién hizo qué, cuándo, desde qué IP y con qué dispositivo: ingresos, salidas, usuarios e identidad.

## Estructura

```
CR_/
├── api/                  NestJS
│   ├── assets/identidad/ logo por defecto (Clínica CEDES)
│   ├── src/
│   │   ├── common/       guards, decoradores, perfiles, contraseñas
│   │   ├── config/       variables de entorno
│   │   ├── database/     opciones TypeORM, migraciones, seed
│   │   ├── entities/     tablas
│   │   └── modules/      auth, usuarios, catalogos, identidad, parametros, auditoria, cuenta,
│   │                     registros, analitica (y reportes), respaldos
│   └── test/             pruebas e2e
├── web/                  Angular
│   └── src/app/
│       ├── core/         sesión, interceptor, guards, identidad, inactividad, preferencias
│       ├── layout/       menú lateral / barra inferior
│       ├── shared/       íconos, formulario de contraseña
│       └── features/     ingreso, inicio, usuarios, identidad, mi-cuenta…
├── scripts/              servicio de Windows, respaldo externo, tarea programada, HTTPS local, paquete cPanel
├── docker/mysql/init/    creación de la base de pruebas
├── uploads/              fotos, firmas y logos (fuera de Git, servidos por la API)
├── backups/              copias de seguridad .sql.gz (fuera de Git)
├── certs/                certificados del HTTPS local (fuera de Git)
├── docker-compose.yml
└── .env.example
```

## Base de datos

- **Migraciones:** al arrancar, la API aplica sola las migraciones pendientes.
- **Migración nueva:** `npm --prefix api run migracion:generar -- src/database/migrations/Nombre`. Agréguela después a `api/src/database/migrations/index.ts`.
- **Revertir la última:** `npm --prefix api run migracion:revertir`.
- **Consola MySQL:** `docker exec -it cm-mysql mysql --default-character-set=utf8mb4 -ucm_app -p control_materiales`. Sin `--default-character-set=utf8mb4` la consola usa Latin-1 y las tildes que se escriban a mano quedan dañadas.

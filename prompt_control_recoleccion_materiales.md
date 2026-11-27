# PROMPT – Sistema de Control y Recolección de Materiales

> Adjunta junto con este prompt: **(1)** `Informe Sistema de informacion Cuidando La Guajira.pdf` y **(2)** `TALONARIO_OPCION 2.pdf`.
> **Nota:** en este equipo NO está el código fuente de Cuidando La Guajira. La referencia de arquitectura es únicamente el informe técnico en PDF.

---

## Rol y objetivo

Actúa como desarrollador full-stack senior. Vas a construir desde cero una aplicación web **nueva e independiente** llamada **"Control de Recolección de Materiales"** que digitaliza el **"Cuadro de Registro de Peso de Residuos"** (talonario institucional adjunto, actualmente de **Clínica CEDES – Centro Diagnóstico de Especialistas**). Sirve para registrar, pesar, evidenciar con fotos y firmas, y analizar los residuos/materiales generados y entregados (aprovechables y no aprovechables). El nombre y los logos de la entidad **no van fijos en el código**: los configura el administrador (ver módulo 6).

Debe seguir **la misma arquitectura y tecnologías** descritas en el informe técnico de **Cuidando La Guajira** (PDF adjunto; el código fuente no está disponible en este equipo). Es un proyecto totalmente independiente: carpeta propia, base de datos propia y puertos propios, para que más adelante pueda convivir en el mismo servidor sin afectar a Cuidando La Guajira (que usa el puerto 3000).

Responde siempre en **español**.

---

## Paso 0 – Antes de escribir código (obligatorio)

1. Lee los dos PDF.
2. Entrégame un resumen corto de:
   - Stack que describe el informe de Cuidando La Guajira (Angular, backend Node.js, ORM, librerías de gráficas, PDF y Excel, autenticación) y la estructura de carpetas que vas a usar.
   - Todos los campos del talonario (`TALONARIO_OPCION 2.pdf`) y cómo los vas a mapear a la base de datos.
   - Qué tengo instalado en este equipo (Node.js, npm, Angular CLI, MySQL o MariaDB/XAMPP, Git) y qué falta instalar, con los comandos para Windows.
3. Propón el modelo de datos (diagrama o tablas) y espera mi confirmación solo si encuentras contradicciones importantes; si no, continúa.

**Regla:** si el informe técnico indica una tecnología distinta a la de la tabla siguiente, **manda el informe**, no este prompt.

---

## Stack (según el informe de Cuidando La Guajira)

| Capa | Tecnología |
|---|---|
| Frontend | Angular (versión LTS estable actual) + TypeScript, componentes standalone |
| Backend | Node.js + NestJS (o el framework que indique el informe) |
| ORM | TypeORM con migraciones |
| Base de datos | MySQL 8 / MariaDB – base nueva `control_materiales` |
| Autenticación | JWT (access + refresh) + bcrypt |
| Offline | PWA (Service Worker de Angular) + IndexedDB (Dexie.js) |
| Firma | `signature_pad` |
| Gráficas | Chart.js |
| Reportes | PDF (pdfmake o PDFKit) y Excel (ExcelJS) |
| Imágenes | Compresión en el cliente (máx. ~1600 px, JPEG calidad 0.75) y miniaturas en el servidor (`sharp`) |

### Puertos y entorno local (Windows)
- Frontend dev: **4301** · API: **3101** · MySQL: el existente (3306) con **base y usuario MySQL propios**.
- Cuidando La Guajira usa el puerto **3000**: no tocarlo.
- En producción local, la API debe **servir también el build de Angular** (un solo puerto, 3101) para que otros equipos y celulares de la red Wi-Fi entren por `http://IP-del-servidor:3101`. Esto también facilita publicarlo después en un hosting Node.js (cPanel/GoDaddy), donde no se pueden usar varios puertos.
- Variables en `.env` (con `.env.example` documentado). Nunca subir `.env` a Git.

---

## Módulos y funcionalidades

### 1. Autenticación y perfiles
- Login con usuario y contraseña.
- Al autenticarse, el campo **Responsable** de cada registro se llena **automáticamente** con el nombre del usuario (no editable). El backend toma el usuario **desde el JWT**, nunca desde lo que mande el formulario.
- Perfiles:
  - **Administrador:** todo.
  - **Responsable (recolector):** crea registros, toma fotos, firma, ve sus propios registros.
  - **Consulta:** solo analítica y reportes.
- Cambio de contraseña, bloqueo tras intentos fallidos, cierre de sesión por inactividad.

### 2. Firma del responsable
- Cada usuario puede **registrar su firma una vez en "Mi cuenta"** (dibujarla en pantalla o subir imagen PNG) y el sistema la reutiliza en cada registro; además, opción de **firmar en el momento** en el formulario.
- Agregar también **firma de quien recibe el material** (operador/gestor externo que recoge los residuos), opcional, en el mismo formulario.
- Guardar firmas como PNG en disco (no en BLOB) con ruta en la BD, fecha y hash SHA-256 del registro firmado.
- Las firmas aparecen en el PDF de cada registro y en los reportes.

### 3. Nueva recolección (formulario basado en el talonario)

**Estructura real del talonario (`TALONARIO_OPCION 2.pdf`):**
- Encabezado: logo de la entidad, nombre ("CLÍNICA CEDES"), subtítulo ("CENTRO DIAGNÓSTICO DE ESPECIALISTAS"), título "CUADRO DE REGISTRO DE PESO DE RESIDUOS" y **Registro N°** consecutivo (001, 002, 003…).
- Tabla de 6 filas con columnas: **Clasificación de residuos | Color / Recipiente | Fecha | Peso kg | Firma responsable**.
  - Filas alternas: *No Aprovechables (Ordinarios)* → **Bolsa negra**, y *Aprovechables / Reciclables* → **Cartón**.
- Pie: **Firma del responsable del registro – Nombre y Cargo**.

**Modelo en la app:**
- **Encabezado del registro** (`registro`): consecutivo (Registro N°), fecha/hora de creación, responsable del registro (usuario autenticado, con **nombre y cargo** tomados de su perfil), sede/área de generación (opcional, catálogo configurable), observaciones, estado, firma del responsable del registro.
- **Detalle** (`registro_detalle`, N líneas por registro, como las filas del talonario): clasificación, color/recipiente, **fecha de la pesada**, **peso en kg (decimal 10,2)**, responsable de esa pesada (auto, usuario autenticado) y su firma.
- Al crear un registro, precargar las líneas sugeridas según la configuración (por defecto: No aprovechables–Bolsa negra y Aprovechables–Cartón), permitiendo agregar o quitar líneas.
- **Clasificaciones y colores/recipientes 100 % configurables** desde catálogos (no quemados en el código), para poder agregar después, por ejemplo: orgánicos aprovechables (bolsa verde), aprovechables (bolsa blanca), y si la clínica lo requiere, residuos peligrosos (biosanitarios, cortopunzantes, químicos – bolsa roja/guardián). Cada clasificación con un indicador *aprovechable / no aprovechable / peligroso* para la analítica.
- El campo **Cargo** debe existir en el perfil del usuario porque el talonario lo exige junto al nombre.
- **Fotos:** tomar una o varias con la cámara del celular y/o adjuntar desde galería; vista previa, eliminar antes de guardar, máximo configurable (p. ej. 10). Usar `<input type="file" accept="image/*" capture="environment" multiple>` como método principal (funciona aunque no haya HTTPS).
- Geolocalización (lat/long) opcional si el dispositivo la permite.
- Validaciones claras y mensajes amables.

### 4. Funcionamiento sin conexión (offline-first)
- Si no hay red, el registro, sus fotos y firmas se guardan en **IndexedDB** con un **UUID generado en el cliente** y estado "pendiente".
- Indicador visible: en línea / sin conexión / N registros pendientes.
- Sincronización automática al recuperar la conexión y botón "Sincronizar ahora". Debe ser **idempotente** (si se reenvía el mismo UUID no se duplica).
- El **consecutivo oficial lo asigna el servidor** al sincronizar; mientras tanto se muestra un número provisional.
- Catálogos (clasificaciones, recipientes, sedes/áreas) y la identidad institucional (logos) cacheados localmente para poder llenar el formulario offline.
- Manejar errores de sincronización con reintentos y mostrar cuáles fallaron.

### 5. Registros y evidencias
- Listado con búsqueda y filtros, detalle con galería de fotos, descarga del PDF individual del registro **con la misma apariencia del talonario** (encabezado con logo y Registro N°, tabla Clasificación | Color/Recipiente | Fecha | Peso kg | Firma, y firma del responsable con nombre y cargo al pie), más una página anexa opcional con las fotos.
- Edición solo por administrador o por el creador dentro de un tiempo configurable; anulación con motivo (no borrado físico).

### 6. Catálogos / Configuración
- Catálogos: clasificaciones de residuos, colores/recipientes, sedes/áreas de generación, cargos.
- Parámetros: máximo de fotos, tiempo permitido de edición, líneas sugeridas por defecto en un registro nuevo.

#### 6.1 Identidad institucional y logos (SOLO administrador)
- Pantalla **"Identidad institucional"** accesible únicamente al perfil **Administrador** (protegida en el menú, en la ruta de Angular con guard **y en el backend** por rol; los demás perfiles reciben 403).
- Parámetros editables:
  - Nombre de la entidad (ej. "CLÍNICA CEDES") y subtítulo (ej. "CENTRO DIAGNÓSTICO DE ESPECIALISTAS").
  - Título del formato (ej. "CUADRO DE REGISTRO DE PESO DE RESIDUOS"), código/versión del formato y texto del pie de página.
  - **Logo principal** (encabezado de reportes, PDF y pantalla de login), **logo secundario** opcional (ej. logo de un aliado o de la gestora ambiental, a la derecha del encabezado), **logo/ícono para la app** (favicon e ícono de la PWA) y **marca de agua** opcional para PDF.
  - Color principal institucional (por defecto el verde del talonario), usado en encabezados de tablas de los PDF y como acento del tema.
- Carga de imágenes: PNG, JPG o SVG, máx. 2 MB, con vista previa, recorte/ajuste y botón "Restaurar logo por defecto".
- Los cambios se aplican de inmediato en login, barra superior, PDF y Excel, **sin recompilar** la aplicación (la configuración se lee desde la API y se cachea también para el modo sin conexión).
- Guardar el historial de cambios de logos en auditoría (quién lo cambió y cuándo). Los PDF ya generados conservan el logo vigente al momento de generarlos.
- Seed inicial con los datos y el logo de Clínica CEDES tomados del talonario.

### 7. Analítica (dashboard)
Filtros globales: fecha, rango de fechas, sede/área, clasificación, color/recipiente, responsable.
- KPIs: total kg, # registros, kg aprovechables vs no aprovechables (y peligrosos si se configuran), **% de aprovechamiento**, promedio kg diario y por registro.
- Gráficas: evolución diaria/semanal/mensual/anual, kg por clasificación, por recipiente, por sede/área, por responsable, comparativo entre periodos (mes actual vs anterior, año vs año).
- Ranking de responsables y sedes/áreas.
- Reporte mensual consolidado de generación de residuos por clasificación (útil como soporte para el plan de gestión de residuos de la institución).

### 8. Reportes
- Por fecha, rango de fechas y cualquier combinación de los filtros anteriores.
- **PDF** (con logo, encabezado, totales, firmas y opcionalmente fotos) y **Excel** (datos + hoja de resumen).
- Los cálculos de reportes se hacen en el **servidor** (consultas SQL agregadas), no en el navegador.

### 9. Auditoría
- Registrar quién, qué, cuándo, IP y dispositivo: login, creación, edición, anulación, sincronización, exportes.

---

## Diseño – estilo "Liquid Glass" (inspirado en iOS 26)
- Paneles translúcidos (`backdrop-filter: blur()` + bordes suaves + sombras ligeras), fondo con degradado verde/ambiental, esquinas redondeadas, animaciones discretas.
- Modo claro y oscuro.
- **Mobile-first**: botones grandes, formulario por pasos (1. Lugar → 2. Materiales y peso → 3. Fotos → 4. Firma → 5. Confirmar), barra de navegación inferior en celular y menú lateral en escritorio.
- **Legibilidad primero:** contraste mínimo AA sobre el vidrio; respetar `prefers-reduced-transparency` y `prefers-reduced-motion`; **fallback sin blur** para celulares de gama baja (el blur es costoso).
- Crear un sistema de diseño con variables CSS (tokens) reutilizables.

---

## Seguridad y calidad
- Contraseñas con bcrypt, JWT con expiración, validación de datos en backend (DTOs), consultas parametrizadas, límite de tamaño y tipo de archivos (solo imágenes reales, validar por contenido, no solo extensión), CORS restringido, rate limit en login.
- Fotos y firmas guardadas en `uploads/` fuera de la carpeta pública, servidas por endpoint autenticado.
- Migraciones de base de datos y **seed** con: usuario admin inicial, identidad institucional de Clínica CEDES, clasificaciones (No aprovechables – Ordinarios; Aprovechables – Reciclables) y recipientes (Bolsa negra; Cartón) del talonario.
- Script de **backup** de MySQL (`mysqldump`) programable con el Programador de tareas de Windows.
- Pruebas básicas de los endpoints críticos (login, crear registro, sincronización idempotente, reportes).
- Los datos de prueba no deben mezclarse con datos reales (marcar registros de prueba o usar una base separada).

---

## Entregables y forma de trabajo
Trabaja **por fases**, y al final de cada una dime qué quedó listo y cómo probarlo:

1. **Fase 1:** Estructura del proyecto, BD + migraciones + seed, login, perfiles, layout Liquid Glass, pantalla de Identidad institucional (logos) solo para administrador.
2. **Fase 2:** Formulario de recolección con varios materiales, fotos múltiples, firma, responsable automático, PDF individual.
3. **Fase 3:** Offline (PWA + IndexedDB + sincronización).
4. **Fase 4:** Analítica y reportes PDF/Excel.
5. **Fase 5:** Auditoría, configuración, backup, instalación en Windows con arranque automático (servicio con PM2 o NSSM, sin abrir ventanas de consola) y guía de despliegue.

Incluye un `README.md` en español con: requisitos, instalación paso a paso en Windows, cómo crear la BD, cómo ejecutar en desarrollo, cómo compilar y ejecutar en producción local, cómo entrar desde celulares en la red Wi-Fi, y credenciales iniciales (con la instrucción de cambiarlas).

Usa Git desde el inicio con commits pequeños y descriptivos por fase.

**Comienza ahora con el Paso 0.**

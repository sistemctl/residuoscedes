<#
.SYNOPSIS
  Copia de seguridad externa: base de datos (mysqldump dentro del contenedor Docker) y archivos
  subidos (fotos, firmas, logos). Pensado para el Programador de tareas de Windows
  (ver scripts/instalar-tarea-respaldo.ps1).

.DESCRIPTION
  Complementa las copias automáticas que hace la aplicación dentro de la base de datos:
  - Base de datos: backups\bd-control_materiales-AAAAMMDD-HHMM.sql.gz (mysqldump, consistente).
  - Archivos: espejo de la carpeta uploads\ en <Destino>\uploads (robocopy /MIR: solo copia lo nuevo).
  - Conserva las copias de la base de los últimos -Dias días.
  Use -Destino para guardar en otro disco, una USB o una carpeta sincronizada (OneDrive, Google Drive).

.EXAMPLE
  pwsh -File scripts\respaldo.ps1
  pwsh -File scripts\respaldo.ps1 -Destino "D:\Respaldos\ControlMateriales" -Dias 60
#>
param(
  [string]$Destino = (Join-Path $PSScriptRoot '..\backups'),
  [int]$Dias = 30,
  [string]$Contenedor = 'cm-mysql'
)
$ErrorActionPreference = 'Stop'
$raiz = Resolve-Path (Join-Path $PSScriptRoot '..')
New-Item -ItemType Directory -Force $Destino | Out-Null
$Destino = (Resolve-Path $Destino).Path
$bitacora = Join-Path $Destino 'respaldo.log'
function Escribir([string]$m) { $l = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $m"; Write-Output $l; Add-Content -Path $bitacora -Value $l -Encoding utf8 }

try {
  # Credenciales desde .env (nunca escritas en este script).
  $vars = @{}
  Get-Content (Join-Path $raiz '.env') -Encoding utf8 | Where-Object { $_ -match '^\s*([A-Z_]+)\s*=\s*(.*)\s*$' } | ForEach-Object { $vars[$Matches[1]] = $Matches[2] }
  $bd = if ($vars.DB_NAME) { $vars.DB_NAME } else { 'control_materiales' }
  $usuario = $vars.DB_USER
  if (-not $usuario -or -not $vars.DB_PASSWORD) { throw 'Faltan DB_USER o DB_PASSWORD en .env' }

  $sello = Get-Date -Format 'yyyyMMdd-HHmm'
  $nombre = "bd-$bd-$sello.sql.gz"
  $temporal = "/tmp/$nombre"

  # 1. Base de datos: mysqldump + gzip dentro del contenedor (evita problemas de codificación en Windows).
  docker exec -e "MYSQL_PWD=$($vars.DB_PASSWORD)" $Contenedor sh -c "mysqldump --single-transaction --no-tablespaces --default-character-set=utf8mb4 --routines -u $usuario $bd | gzip -9 > $temporal"
  if ($LASTEXITCODE -ne 0) { throw "mysqldump falló (código $LASTEXITCODE). ¿Está Docker Desktop abierto y el contenedor $Contenedor en marcha?" }
  docker cp "${Contenedor}:$temporal" (Join-Path $Destino $nombre) | Out-Null
  docker exec $Contenedor rm -f $temporal | Out-Null
  $tamano = [math]::Round((Get-Item (Join-Path $Destino $nombre)).Length / 1KB)
  Escribir "Base de datos: $nombre ($tamano KB)"

  # 2. Archivos subidos (fotos, firmas, logos): espejo incremental.
  $uploads = Join-Path $raiz 'uploads'
  if (Test-Path $uploads) {
    robocopy $uploads (Join-Path $Destino 'uploads') /MIR /R:2 /W:5 /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy falló (código $LASTEXITCODE)" }
    $archivos = (Get-ChildItem (Join-Path $Destino 'uploads') -Recurse -File).Count
    Escribir "Archivos subidos: $archivos en $Destino\uploads"
  }

  # 3. Retención
  $limite = (Get-Date).AddDays(-$Dias)
  Get-ChildItem $Destino -Filter 'bd-*.sql.gz' | Where-Object { $_.LastWriteTime -lt $limite } | ForEach-Object {
    Remove-Item $_.FullName -Force
    Escribir "Eliminada por antigüedad: $($_.Name)"
  }
  Escribir 'Respaldo terminado correctamente.'
  exit 0
} catch {
  Escribir "ERROR: $($_.Exception.Message)"
  exit 1
}

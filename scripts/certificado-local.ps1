<#
.SYNOPSIS
  Crea una autoridad certificadora (CA) local y un certificado HTTPS para este equipo, y los configura en .env.

.DESCRIPTION
  Sin HTTPS, el navegador del celular no permite el modo sin conexión (Service Worker) ni la ubicación GPS.
  Este script crea (con OpenSSL, incluido en Git para Windows):
    certs\ca.crt / ca.key           autoridad local (válida 10 años). ca.key NUNCA debe salir de este equipo.
    certs\servidor.crt / .key       certificado del servidor para localhost, el nombre del equipo y sus IP.
  y agrega HTTPS_CERT, HTTPS_KEY, HTTPS_CA y HTTPS_PORT a .env. Luego:
    1. Reinicie la aplicación (npm run servicio:reiniciar, o npm start).
    2. Abra el puerto 3443 en el firewall (ver README).
    3. En cada celular abra http://IP:3101/api/certificado-ca, instale el certificado y entre por https://IP:3443.
  Si cambia la IP del equipo, vuelva a ejecutarlo (la CA se conserva: no hay que reinstalarla en los celulares).

.EXAMPLE
  pwsh -File scripts\certificado-local.ps1
  pwsh -File scripts\certificado-local.ps1 -IPs 192.168.1.17,10.0.0.5
#>
param(
  [string[]]$IPs = @(),
  [int]$Puerto = 3443
)
$ErrorActionPreference = 'Stop'
$raiz = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$dir = Join-Path $raiz 'certs'
New-Item -ItemType Directory -Force $dir | Out-Null

$openssl = (Get-Command openssl -ErrorAction SilentlyContinue)?.Source
if (-not $openssl) { $openssl = @('C:\Program Files\Git\usr\bin\openssl.exe', 'C:\Program Files (x86)\Git\usr\bin\openssl.exe') | Where-Object { Test-Path $_ } | Select-Object -First 1 }
if (-not $openssl) { throw 'No se encontró OpenSSL. Instale Git para Windows (winget install Git.Git).' }

if (-not $IPs.Count) {
  # Solo adaptadores con puerta de enlace (Wi-Fi, Ethernet de la red real); se omiten los virtuales (WSL, Hyper-V).
  $IPs = @(Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | ForEach-Object { $_.IPv4Address.IPAddress })
  if (-not $IPs.Count) { $IPs = @(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.PrefixOrigin -in 'Dhcp', 'Manual' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -ExpandProperty IPAddress) }
}
$nombres = @('localhost', $env:COMPUTERNAME.ToLower())
$alt = (@($nombres | ForEach-Object { "DNS:$_" }) + @('IP:127.0.0.1') + @($IPs | ForEach-Object { "IP:$_" })) -join ','

Push-Location $dir
try {
  if (-not (Test-Path 'ca.key')) {
    & $openssl genrsa -out ca.key 4096 2>$null
    & $openssl req -x509 -new -key ca.key -sha256 -days 3650 -out ca.crt -subj '/CN=Control de Materiales - CA local/O=Control de Recoleccion de Materiales'
    Write-Output 'Autoridad local creada (certs\ca.crt).'
  } else {
    Write-Output 'Se reutiliza la autoridad local existente (certs\ca.crt).'
  }
  @"
basicConstraints=CA:FALSE
keyUsage=digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=$alt
"@ | Set-Content -Encoding ascii servidor.ext
  & $openssl genrsa -out servidor.key 2048 2>$null
  & $openssl req -new -key servidor.key -out servidor.csr -subj "/CN=$($env:COMPUTERNAME.ToLower())"
  # 825 días: máximo que aceptan iPhone y macOS.
  & $openssl x509 -req -in servidor.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out servidor.crt -days 825 -sha256 -extfile servidor.ext 2>$null
  Remove-Item servidor.csr, servidor.ext -ErrorAction SilentlyContinue
  if (-not (Test-Path 'servidor.crt')) { throw 'No se pudo crear el certificado del servidor.' }
} finally {
  Pop-Location
}

# Actualiza .env (reemplaza o agrega las variables HTTPS_*)
$env_ = Join-Path $raiz '.env'
# [string[]]: aunque .env tenga un solo renglón, se trata como lista (si no, PowerShell uniría las líneas con espacios).
[string[]]$lineas = if (Test-Path $env_) { Get-Content $env_ -Encoding utf8 | Where-Object { $_ -notmatch '^HTTPS_(CERT|KEY|CA|PORT)=' -and $_ -notmatch '^# --- HTTPS local' } } else { @() }
while ($lineas.Count -and -not $lineas[-1].Trim()) { $lineas = $lineas[0..($lineas.Count - 2)] }
$lineas += @('', '# --- HTTPS local (scripts/certificado-local.ps1) ---', 'HTTPS_CERT=certs/servidor.crt', 'HTTPS_KEY=certs/servidor.key', 'HTTPS_CA=certs/ca.crt', "HTTPS_PORT=$Puerto")
$lineas | Set-Content -Encoding utf8 $env_

Write-Output ''
Write-Output "Certificado válido para: $alt"
Write-Output 'Siguientes pasos:'
Write-Output '  1. Reinicie la aplicación (npm run servicio:reiniciar  o  npm start).'
Write-Output "  2. Firewall (PowerShell como administrador): New-NetFirewallRule -DisplayName 'Control de Materiales HTTPS ($Puerto)' -Direction Inbound -Protocol TCP -LocalPort $Puerto -Action Allow -Profile Private"
foreach ($ip in $IPs) { Write-Output "  3. En el celular: http://${ip}:3101/api/certificado-ca  →  instalar  →  entrar por https://${ip}:$Puerto" }

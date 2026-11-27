<#
.SYNOPSIS
  Compila y empaqueta la aplicación para un hosting Node.js con cPanel ("Setup Node.js App"), como
  Cuidando La Guajira. Genera deploy\control-materiales-AAAAMMDD-HHMM.zip.

.DESCRIPTION
  El paquete contiene solo lo necesario para producción:
    api\dist, api\assets, api\app.cjs, api\package.json, api\package-lock.json
    web\dist\web\browser        (la API la publica en el mismo puerto)
    .env.example, README.md
  En cPanel: Application root = <carpeta>/api, Application startup file = app.cjs,
  luego "Run NPM Install" y definir las variables de entorno (ver README, sección cPanel).
#>
$ErrorActionPreference = 'Stop'
$raiz = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $raiz
try {
  npm run build
  if ($LASTEXITCODE -ne 0) { throw 'La compilación falló.' }
  $sello = Get-Date -Format 'yyyyMMdd-HHmm'
  $tmp = Join-Path $env:TEMP "cm-paquete-$sello"
  $dest = Join-Path $tmp 'control-materiales'
  New-Item -ItemType Directory -Force (Join-Path $dest 'api'), (Join-Path $dest 'web\dist\web') | Out-Null
  Copy-Item api\dist, api\assets -Destination (Join-Path $dest 'api') -Recurse
  Copy-Item api\app.cjs, api\package.json, api\package-lock.json -Destination (Join-Path $dest 'api')
  Copy-Item web\dist\web\browser -Destination (Join-Path $dest 'web\dist\web') -Recurse
  Copy-Item .env.example, README.md -Destination $dest
  New-Item -ItemType Directory -Force (Join-Path $raiz 'deploy') | Out-Null
  $zip = Join-Path $raiz "deploy\control-materiales-$sello.zip"
  Compress-Archive -Path $dest -DestinationPath $zip -Force
  Remove-Item $tmp -Recurse -Force
  Write-Output "Paquete listo: $zip ($([math]::Round((Get-Item $zip).Length / 1MB, 1)) MB)"
} finally {
  Pop-Location
}

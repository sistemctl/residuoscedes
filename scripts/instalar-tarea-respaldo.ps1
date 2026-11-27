<#
.SYNOPSIS
  Programa scripts\respaldo.ps1 todos los días en el Programador de tareas de Windows, sin abrir ventanas.

.EXAMPLE
  pwsh -File scripts\instalar-tarea-respaldo.ps1
  pwsh -File scripts\instalar-tarea-respaldo.ps1 -Hora '03:00' -Destino 'D:\Respaldos\ControlMateriales'
  pwsh -File scripts\instalar-tarea-respaldo.ps1 -Quitar
#>
param(
  [string]$Hora = '02:30',
  [string]$Destino = '',
  [switch]$Quitar
)
$ErrorActionPreference = 'Stop'
$nombre = 'Control de Materiales - Respaldo diario'

if ($Quitar) {
  Unregister-ScheduledTask -TaskName $nombre -Confirm:$false -ErrorAction SilentlyContinue
  Write-Output "Tarea '$nombre' eliminada."
  return
}

$script = (Resolve-Path (Join-Path $PSScriptRoot 'respaldo.ps1')).Path
$pwsh = (Get-Command pwsh -ErrorAction SilentlyContinue)?.Source ?? (Get-Command powershell).Source
$argumentos = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`""
if ($Destino) { $argumentos += " -Destino `"$Destino`"" }

$accion = New-ScheduledTaskAction -Execute $pwsh -Argument $argumentos -WorkingDirectory (Split-Path $script -Parent)
$disparador = New-ScheduledTaskTrigger -Daily -At $Hora
# Se ejecuta con el usuario actual (el que usa Docker Desktop); si el equipo estaba apagado, corre al encender.
$opciones = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 10)
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $nombre -Action $accion -Trigger $disparador -Settings $opciones -Principal $principal -Description 'Copia de la base de datos y de las fotos de Control de Recolección de Materiales.' -Force | Out-Null
Write-Output "Tarea '$nombre' programada todos los días a las $Hora."
Write-Output "Probarla ahora:  Start-ScheduledTask -TaskName '$nombre'"

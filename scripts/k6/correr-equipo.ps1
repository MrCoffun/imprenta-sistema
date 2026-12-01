param(
    [ValidateSet(100, 500, 1000)]
    [int]$Conjunto = 100,

    [string]$Duration = "10m",
    [switch]$Corto,
    [switch]$Cpu,
    [string]$BaseUrl = "http://localhost:3003"
)

$ErrorActionPreference = "Stop"
Set-Location (Resolve-Path "$PSScriptRoot\..\..")
New-Item -ItemType Directory -Force -Path "tests/k6/results", "logs" | Out-Null

$runId = "k6-equipo-" + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$env:K6_RUN_ID = $runId
$env:BASE_URL = $BaseUrl

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  PRUEBA DE CARGA K6 - REGISTRO DEL EQUIPO" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "Conjunto OT: $Conjunto"
Write-Host "Duración   : $(if ($Corto) { '30s (Corto)' } else { $Duration })"
Write-Host "URL        : $BaseUrl"
Write-Host "Run ID     : $runId"
Write-Host "=========================================================="

Write-Host "1. Verificando/preparando conjunto de $Conjunto OT de prueba..." -ForegroundColor Yellow
node scripts/k6/preparar-conjunto-ot.js $Conjunto
if ($LASTEXITCODE -ne 0) { throw "Falló la preparación del conjunto de $Conjunto OT" }

$script = "tests/k6/escenarios/equipo-concurrente.js"
$k6Args = @(
    "run",
    "-e", "BASE_URL=$BaseUrl",
    "-e", "K6_RUN_ID=$runId",
    $script
)
if ($Corto) {
    $k6Args += @("-e", "K6_CORTO=1")
} else {
    $k6Args += @("-e", "TIEMPO_DURACION=$Duration")
}

$sampler = $null
$csvCpu = "tests/k6/results/cpu-ram-equipo-conjunto-$Conjunto.csv"
if ($Cpu) {
    if (Test-Path "tests/k6/results/stop-cpu-ram.txt") {
        Remove-Item "tests/k6/results/stop-cpu-ram.txt" -Force
    }
    Write-Host "2. Iniciando muestreador de CPU y Memoria (cada 5 s)..." -ForegroundColor Yellow
    $sampler = Start-Process -FilePath "powershell" -ArgumentList @(
        "-NoProfile",
        "-File", "scripts/k6/muestrear-cpu-ram.ps1",
        "-OutFile", $csvCpu
    ) -PassThru -WindowStyle Hidden
}

Write-Host "3. Ejecutando sesiones concurrentes con k6..." -ForegroundColor Green
$logFile = "tests/k6/results/resultado-equipo-$Conjunto.txt"
try {
    & k6 @k6Args | Tee-Object -FilePath $logFile
    $k6Exit = $LASTEXITCODE
} finally {
    if ($sampler) {
        "stop" | Set-Content "tests/k6/results/stop-cpu-ram.txt"
        Start-Sleep -Seconds 6
        if (-not $sampler.HasExited) {
            Stop-Process -Id $sampler.Id -Force -ErrorAction SilentlyContinue
        }
        Write-Host "Muestreo de CPU/RAM guardado en $csvCpu" -ForegroundColor Cyan
    }
}

Write-Host "4. Verificando coincidencia e integridad entre estado de OT e historial en MongoDB..." -ForegroundColor Yellow
node scripts/k6/verificar-consistencia-ot-historial.js $Conjunto
$mongoExit = $LASTEXITCODE

Write-Host "==========================================================" -ForegroundColor Green
Write-Host "  PRUEBA CONJUNTO $Conjunto OT FINALIZADA" -ForegroundColor Green
Write-Host "  Reporte texto : $logFile"
if ($Cpu) { Write-Host "  CSV CPU/RAM   : $csvCpu" }
Write-Host "==========================================================" -ForegroundColor Green

if ($k6Exit -ne 0 -or $mongoExit -ne 0) { exit 1 }
exit 0

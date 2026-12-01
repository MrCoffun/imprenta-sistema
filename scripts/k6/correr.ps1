param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("admin", "cotizador", "disenador", "maquinista")]
    [string]$Rol,

    [ValidateSet("lecturas", "flujo")]
    [string]$Tipo = "lecturas",

    [int]$Vus = 0,
    [string]$Duration = "",
    [string]$Consultas = "",
    [int]$Think = 0,
    [switch]$Corto,
    [switch]$Cpu,
    [string]$BaseUrl = "http://localhost:3003"
)

$ErrorActionPreference = "Stop"
Set-Location (Resolve-Path "$PSScriptRoot\..\..")
New-Item -ItemType Directory -Force -Path "tests/k6/results", "logs" | Out-Null

$scripts = @{
    "admin:lecturas"         = "tests/k6/roles/admin/lecturas.js"
    "cotizador:lecturas"     = "tests/k6/roles/cotizador/lecturas.js"
    "cotizador:flujo"        = "tests/k6/roles/cotizador/flujo-ot.js"
    "disenador:lecturas"     = "tests/k6/roles/disenador/lecturas.js"
    "maquinista:lecturas"    = "tests/k6/roles/maquinista/lecturas.js"
}

$clave = "$Rol`:$Tipo"
$script = $scripts[$clave]
if (-not $script) {
    throw "El rol $Rol no tiene prueba de tipo $Tipo. Usa lecturas, o flujo solo en cotizador."
}

$runId = "k6-" + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$env:K6_RUN_ID = $runId
$env:BASE_URL = $BaseUrl

Write-Host "Rol     : $Rol"
Write-Host "Tipo    : $Tipo"
Write-Host "URL     : $BaseUrl"
Write-Host "Script  : $script"
Write-Host "Run ID  : $runId"

node scripts/k6/preparar-datos.js
if ($LASTEXITCODE -ne 0) { throw "Falló la preparación de datos" }

$k6Args = @(
    "run",
    "-e", "BASE_URL=$BaseUrl",
    "-e", "K6_RUN_ID=$runId",
    $script
)
if ($Corto) { $k6Args += @("-e", "K6_CORTO=1") }
if ($Vus -gt 0) { $k6Args += @("-e", "K6_VUS=$Vus") }
if ($Duration) { $k6Args += @("-e", "K6_DURATION=$Duration") }
if ($Consultas) { $k6Args += @("-e", "K6_CONSULTAS=$Consultas") }
if ($Think -gt 0) { $k6Args += @("-e", "K6_THINK=$Think") }

$sampler = $null
if ($Cpu) {
    if (Test-Path "tests/k6/results/stop-cpu-ram.txt") {
        Remove-Item "tests/k6/results/stop-cpu-ram.txt" -Force
    }
    $sampler = Start-Process -FilePath "powershell" -ArgumentList @(
        "-NoProfile",
        "-File", "scripts/k6/muestrear-cpu-ram.ps1",
        "-OutFile", "tests/k6/results/cpu-ram-$Rol.csv"
    ) -PassThru -WindowStyle Hidden
}

try {
    & k6 @k6Args
    $k6Exit = $LASTEXITCODE
} finally {
    if ($sampler) {
        "stop" | Set-Content "tests/k6/results/stop-cpu-ram.txt"
        Start-Sleep -Seconds 6
        if (-not $sampler.HasExited) {
            Stop-Process -Id $sampler.Id -Force -ErrorAction SilentlyContinue
        }
    }
}

if ($Tipo -eq "flujo") {
    Write-Host "Consulta Mongo del cruce cotización-OT..."
    node scripts/k6/verificar-cruce-mongo.js $runId
    $mongoExit = $LASTEXITCODE
    Write-Host "Para borrar estos datos: node scripts/k6/limpiar-datos-k6.js $runId"
    if ($k6Exit -ne 0 -or $mongoExit -ne 0) { exit 1 }
    exit 0
}

if ($k6Exit -ne 0) { exit 1 }

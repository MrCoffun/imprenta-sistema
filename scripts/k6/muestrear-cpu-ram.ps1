param(
    [string]$OutFile = "tests/k6/results/cpu-ram.csv",
    [int]$IntervaloSegundos = 5,
    [string]$StopFile = "tests/k6/results/stop-cpu-ram.txt"
)

$ErrorActionPreference = "Stop"
$carpeta = Split-Path -Parent $OutFile
if ($carpeta -and -not (Test-Path $carpeta)) {
    New-Item -ItemType Directory -Path $carpeta | Out-Null
}

$procInfo = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
    Where-Object { $_.CommandLine -match 'server-mongodb\.js' } |
    Select-Object -First 1

if (-not $procInfo) {
    throw "No se encontró el proceso node src/server-mongodb.js"
}

$procId = $procInfo.ProcessId
$cores = [Environment]::ProcessorCount
"timestamp,elapsed_s,pid,cpu_percent,ws_mb,pm_mb,handles" | Set-Content -Encoding UTF8 $OutFile

$inicio = Get-Date
$prev = Get-Process -Id $procId
$prevCpu = $prev.CPU
$prevTime = Get-Date

Write-Host "Muestreando PID $procId cada $IntervaloSegundos s -> $OutFile"

while (-not (Test-Path $StopFile)) {
    Start-Sleep -Seconds $IntervaloSegundos
    if (Test-Path $StopFile) { break }

    try {
        $proc = Get-Process -Id $procId -ErrorAction Stop
    } catch {
        Write-Host "El proceso $procId ya no está"
        break
    }

    $ahora = Get-Date
    $deltaCpu = [double]$proc.CPU - [double]$prevCpu
    $deltaSeg = ($ahora - $prevTime).TotalSeconds
    $cpuPct = 0
    if ($deltaSeg -gt 0 -and $cores -gt 0) {
        $cpuPct = [math]::Round((($deltaCpu / $deltaSeg) * 100) / $cores, 2)
    }

    $elapsed = [math]::Round(($ahora - $inicio).TotalSeconds, 0)
    $ws = [math]::Round($proc.WorkingSet64 / 1MB, 2)
    $pm = [math]::Round($proc.PagedMemorySize64 / 1MB, 2)
    $linea = "{0},{1},{2},{3},{4},{5},{6}" -f `
        $ahora.ToString("s"), $elapsed, $procId, $cpuPct, $ws, $pm, $proc.HandleCount
    Add-Content -Encoding UTF8 $OutFile -Value $linea

    $prevCpu = $proc.CPU
    $prevTime = $ahora
}

if (Test-Path $StopFile) {
    Remove-Item $StopFile -Force
}

param(
    [switch]$Corto,
    [string]$BaseUrl = "http://localhost:3003"
)

# Compatibilidad: la prueba larga del cotizador ahora vive en correr.ps1
$argsComunes = @{
    Rol = "cotizador"
    Tipo = "flujo"
    BaseUrl = $BaseUrl
    Cpu = $true
}
if ($Corto) { $argsComunes.Corto = $true }

& "$PSScriptRoot\correr.ps1" @argsComunes

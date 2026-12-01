const fs = require('node:fs');

function literalPowerShell(valor) {
    return `'${String(valor).replace(/'/g, "''")}'`;
}

// Start-Process crea la ventana visible. El proceso supervisor termina cuando
// k6 publica su código de salida, aunque la ventana continúe abierta (-NoExit).
function argumentosConsolaK6(scriptPs1) {
    const contenido = fs.readFileSync(scriptPs1, 'utf8');
    const codigoVisible = Buffer.from(contenido, 'utf16le').toString('base64');
    const resultado = literalPowerShell(`${scriptPs1}.exit`);
    const supervisor = [
        "$ErrorActionPreference = 'Stop'",
        `$ventana = Start-Process -FilePath powershell.exe -WindowStyle Normal -PassThru -ArgumentList @('-NoProfile', '-NoExit', '-EncodedCommand', '${codigoVisible}')`,
        `while (-not (Test-Path -LiteralPath ${resultado})) {`,
        '    if ($ventana.HasExited) { exit 1 }',
        '    Start-Sleep -Milliseconds 250',
        '}',
        `exit [int]([System.IO.File]::ReadAllText(${resultado}))`
    ].join('\r\n');
    return ['-NoProfile', '-EncodedCommand', Buffer.from(supervisor, 'utf16le').toString('base64')];
}

function limpiarConsolaK6(scriptPs1) {
    for (const ruta of [scriptPs1, `${scriptPs1}.exit`, `${scriptPs1}.exit.tmp`]) {
        try { fs.unlinkSync(ruta); } catch (error) {
            if (error.code !== 'ENOENT') console.error('No se pudo limpiar archivo temporal k6:', error.message);
        }
    }
}

module.exports = { argumentosConsolaK6, limpiarConsolaK6 };

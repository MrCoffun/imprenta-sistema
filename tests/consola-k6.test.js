const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { argumentosConsolaK6, limpiarConsolaK6 } = require('../src/consola-k6');

test('el supervisor de consola devuelve el resultado sin esperar al cierre de la ventana', {
    skip: process.platform !== 'win32' || process.env.K6_PRUEBA_CONSOLA !== '1',
    timeout: 30000
}, async () => {
    const script = path.join(os.tmpdir(), `k6 consola ' prueba-${Date.now()}.ps1`);
    const resultado = `${script}.exit`.replace(/'/g, "''");
    const pidPath = `${script}.pid`;
    fs.writeFileSync(script, [
        "$Host.UI.RawUI.WindowTitle = 'Verificación consola k6'",
        "Write-Host 'Prueba del supervisor de k6: resultado 7'",
        `[System.IO.File]::WriteAllText('${pidPath.replace(/'/g, "''")}', [string]$PID)`,
        `[System.IO.File]::WriteAllText('${resultado}', '7')`,
        // Mantiene viva la consola después del resultado y la cierra al finalizar esta prueba.
        'Start-Sleep -Seconds 20',
        'exit'
    ].join('\r\n'));
    try {
        const args = argumentosConsolaK6(script);
        assert.equal(args[0], '-NoProfile');
        const supervisor = Buffer.from(args[2], 'base64').toString('utf16le');
        assert.match(supervisor, /Start-Process.*-WindowStyle Normal/);
        assert.match(supervisor, /-NoExit/);
        const proceso = spawn('powershell.exe', args, { windowsHide: true });
        const codigo = await new Promise((resolve, reject) => {
            proceso.once('error', reject);
            proceso.once('close', resolve);
        });
        assert.equal(codigo, 7);
        const pidVentana = Number(fs.readFileSync(pidPath, 'utf8'));
        assert.ok(pidVentana > 0);
        assert.doesNotThrow(() => process.kill(pidVentana, 0), 'la consola sigue abierta cuando termina el supervisor');
    } finally {
        if (fs.existsSync(pidPath)) {
            const pidVentana = Number(fs.readFileSync(pidPath, 'utf8'));
            try { process.kill(pidVentana); } catch { /* ya finalizó */ }
            fs.unlinkSync(pidPath);
        }
        limpiarConsolaK6(script);
    }
});

test('limpiar la consola es seguro cuando ya no existen sus archivos temporales', () => {
    const script = path.join(os.tmpdir(), `k6-limpieza-${Date.now()}.ps1`);
    fs.writeFileSync(script, 'prueba');
    fs.writeFileSync(`${script}.exit`, '0');
    limpiarConsolaK6(script);
    assert.equal(fs.existsSync(script), false);
    assert.equal(fs.existsSync(`${script}.exit`), false);
    assert.doesNotThrow(() => limpiarConsolaK6(script));
});

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const opciones = { skip: process.env.K6_INTEGRACION_SALIDA !== '1', timeout: 20000 };
const script = process.env.K6_SCRIPT_MODULO || path.resolve(__dirname, '../scripts/k6/prueba-capacidad.js');

function contador(resumen, nombre) {
    const metrica = resumen.metrics[nombre] || {};
    return Number((metrica.values || metrica).count || 0);
}

async function ejecutarContraServidorSimulado(t, estadoAprobacion, estadoPropuesta = 200) {
    const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'k6-consola-test-'));
    const resumenPath = path.join(carpeta, 'resumen.json');
    const solicitudes = [];
    let propuestaEnviada = false;
    const servidor = http.createServer((req, res) => {
        req.resume();
        const ruta = new URL(req.url, 'http://localhost').pathname;
        solicitudes.push(`${req.method} ${ruta}`);
        let status = 200;
        let cuerpo;
        if (ruta === '/api/clientes') cuerpo = { clientes: [{ id_cliente: 1 }] };
        else if (ruta === '/api/tarifas') cuerpo = [{ activo: true, tipo_producto: 'Volante',
            tamaño: 'A5', material: 'Papel', tipo_impresion: 'Full color', caras: 1 }];
        else if (ruta === '/api/csrf-token') cuerpo = { csrfToken: 'token-de-prueba' };
        else if (req.method === 'POST' && ruta === '/api/cotizaciones') {
            status = 201;
            cuerpo = { cotizacion: { id_cotizacion: 1, codigo_cotizacion: 'COT-PRUEBA' } };
        } else if (req.method === 'PUT' && ruta === '/api/cotizaciones/1/propuesta-diseno') {
            status = req.headers.cookie === 'connect.sid=diseno-prueba' ? estadoPropuesta : 403;
            propuestaEnviada = status === 200;
            cuerpo = propuestaEnviada ? { mensaje: 'Enviada' } : { error: 'Propuesta no enviada' };
        } else if (req.method === 'PATCH' && ruta === '/api/cotizaciones/1/aprobar') {
            status = propuestaEnviada && req.headers.cookie === 'connect.sid=cotizador-prueba' ? estadoAprobacion : 409;
            cuerpo = status === 200 ? { codigo_ot: 'OT-PRUEBA', id_ot: 1 }
                : { error: 'Acceso de prueba rechazado' };
        } else if (ruta === '/api/ordenes-trabajo') cuerpo = { ordenes: [] };
        else { status = 404; cuerpo = { error: 'Ruta no simulada' }; }
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(cuerpo));
    });
    let hijo;
    t.after(async () => {
        if (hijo && hijo.exitCode === null) hijo.kill();
        servidor.closeAllConnections();
        if (servidor.listening) await new Promise(resolve => servidor.close(resolve));
        if (fs.existsSync(resumenPath)) fs.unlinkSync(resumenPath);
        fs.rmdirSync(carpeta);
    });
    await new Promise((resolve, reject) => {
        servidor.once('error', reject);
        servidor.listen(0, '127.0.0.1', resolve);
    });
    const baseUrl = `http://127.0.0.1:${servidor.address().port}`;
    let salida = '';
    hijo = spawn(process.env.K6_BIN || 'k6', [
        'run', '--quiet', '--log-format', 'raw', '--vus', '1', '--duration', '2s',
        '--summary-export', resumenPath, script
    ], {
        windowsHide: true,
        env: {
            ...process.env, BASE_URL: baseUrl, COOKIE: 'connect.sid=cotizador-prueba',
            COOKIE_DISENADOR: 'connect.sid=diseno-prueba',
            ESCENARIO: 'propuesta-1-registro-cotizacion-ot', PROPUESTA_CAPACIDAD: 'propuesta-1',
            RITMO_PROPUESTA_1: '1', ROL_PRUEBA: 'cotizador', USUARIO_PRUEBA: 'cuenta-simulada',
            K6_PANEL_DURACION_SEGUNDOS: '2', K6_PANEL_VUS: '1'
        }
    });
    hijo.stdout.setEncoding('utf8');
    hijo.stderr.setEncoding('utf8');
    hijo.stdout.on('data', texto => { salida += texto; });
    hijo.stderr.on('data', texto => { salida += texto; });
    const codigo = await new Promise((resolve, reject) => {
        hijo.once('error', reject);
        hijo.once('close', resolve);
    });
    assert.equal(codigo, 0, salida);
    assert.ok(fs.existsSync(resumenPath), 'k6 debe exportar sus métricas');
    return { salida, solicitudes, resumen: JSON.parse(fs.readFileSync(resumenPath, 'utf8')) };
}

test('k6 real explica cotización, aprobación, pausa y resumen sin inundar la consola', opciones, async t => {
    const { salida, solicitudes, resumen } = await ejecutarContraServidorSimulado(t, 200);

    assert.match(salida, /Guardar cotización/);
    assert.match(salida, /COT-PRUEBA/);
    assert.match(salida, /Aprobar cotización y generar OT/);
    assert.match(salida, /OT-PRUEBA/);
    assert.match(salida, /EN ESPERA/);
    assert.match(salida, /RESUMEN por VU/);
    assert.match(salida, /RESULTADO DE ESTA CONSOLA/);
    assert.match(salida, /Cotizaciones creadas: 1\s*\|\s*OT confirmadas: 1/);
    assert.doesNotMatch(salida, /running\s*\(/i);
    const guardar = solicitudes.indexOf('POST /api/cotizaciones');
    const propuesta = solicitudes.indexOf('PUT /api/cotizaciones/1/propuesta-diseno');
    const aprobar = solicitudes.indexOf('PATCH /api/cotizaciones/1/aprobar');
    assert.ok(guardar >= 0 && guardar < propuesta && propuesta < aprobar);
    assert.equal(contador(resumen, 'cotizaciones_creadas'), 1);
    assert.equal(contador(resumen, 'ordenes_generadas'), 1);
    assert.equal(contador(resumen, 'solicitudes_fallidas'), 0);
    assert.equal(contador(resumen, 'solicitudes_observadas'), solicitudes.length);
});

test('k6 real muestra un 403 como ERROR y lo cuenta aunque expectedStatuses lo acepte', opciones, async t => {
    const { salida, resumen } = await ejecutarContraServidorSimulado(t, 403);

    assert.match(salida, /ERROR[^\r\n]*Aprobar cotización y generar OT[^\r\n]*HTTP 403/);
    assert.match(salida, /Permiso denegado|CSRF/i);
    assert.doesNotMatch(salida, /\bOK\b[^\r\n]*HTTP 403/);
    assert.equal(contador(resumen, 'cotizaciones_creadas'), 1);
    assert.equal(contador(resumen, 'ordenes_generadas'), 0);
    assert.ok(contador(resumen, 'solicitudes_fallidas') >= 1);
    assert.match(salida, /Fallidas: 1/);
});

test('k6 no solicita la aprobación si Diseño no pudo enviar la propuesta', opciones, async t => {
    const { solicitudes, resumen } = await ejecutarContraServidorSimulado(t, 200, 400);
    assert.ok(solicitudes.includes('PUT /api/cotizaciones/1/propuesta-diseno'));
    assert.ok(!solicitudes.includes('PATCH /api/cotizaciones/1/aprobar'));
    assert.equal(contador(resumen, 'ordenes_generadas'), 0);
});

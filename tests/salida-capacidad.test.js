const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const moduloSalida = import(pathToFileURL(
    process.env.K6_SALIDA_MODULO || path.resolve(__dirname, '../scripts/k6/salida-capacidad.mjs')
).href);

test('cada usuario virtual empieza con contadores independientes', async () => {
    const { crearEstadoSalida, registrarRespuesta } = await moduloSalida;
    const primero = crearEstadoSalida();
    const segundo = crearEstadoSalida();

    registrarRespuesta(primero, { status: 201, timings: { duration: 123 } });

    assert.equal(primero.solicitudes, 1);
    assert.equal(primero.correctas, 1);
    assert.equal(segundo.solicitudes, 0);
    assert.equal(segundo.correctas, 0);
    assert.deepEqual(segundo.latencias, []);
    assert.equal(segundo.cotizaciones, 0);
    assert.equal(segundo.ordenes, 0);
});

test('solo las respuestas HTTP 200 a 399 cuentan como correctas', async () => {
    const { crearEstadoSalida, registrarRespuesta } = await moduloSalida;
    const estado = crearEstadoSalida();

    for (const status of [200, 201, 204, 302, 399]) {
        assert.equal(registrarRespuesta(estado, { status, timings: { duration: 120 } }), true);
    }
    for (const status of [0, 199, 400, 401, 403, 404, 500]) {
        assert.equal(registrarRespuesta(estado, { status, timings: { duration: 120 } }), false);
    }

    assert.equal(estado.solicitudes, 12);
    assert.equal(estado.correctas, 5);
    assert.equal(estado.fallidas, 7);
    assert.equal(estado.correctas + estado.fallidas, estado.solicitudes);
    assert.equal(estado.cotizaciones, 0, 'una solicitud correcta no acredita una cotización creada');
    assert.equal(estado.ordenes, 0, 'una solicitud correcta no acredita una OT creada');
});

test('las latencias ausentes o inválidas no se convierten en tiempos observados', async () => {
    const { crearEstadoSalida, registrarRespuesta } = await moduloSalida;
    const estado = crearEstadoSalida();

    for (const duration of [NaN, Infinity, -1, undefined]) {
        registrarRespuesta(estado, { status: 200, timings: { duration } });
    }
    registrarRespuesta(estado, { status: 200 });
    registrarRespuesta(estado, { status: 200, timings: { duration: 0 } });
    registrarRespuesta(estado, { status: 200, timings: { duration: 245.5 } });

    assert.equal(estado.solicitudes, 7);
    assert.deepEqual(estado.latencias, [0, 245.5]);
});

test('la operación identifica el VU, el resultado real, la latencia y el código generado', async () => {
    const { formatearOperacion } = await moduloSalida;

    const linea = formatearOperacion({
        hora: '15:30:00', vu: 2, operacion: 'Generar orden de trabajo',
        status: 201, duracionMs: 157, referencia: 'OT-0042'
    });

    assert.match(linea, /15:30:00/);
    assert.match(linea, /VU\s*2/i);
    assert.match(linea, /\bOK\b/);
    assert.match(linea, /Generar orden de trabajo/);
    assert.match(linea, /HTTP\s*201/i);
    assert.match(linea, /157\s*ms/i);
    assert.match(linea, /OT-0042/);
});

test('la consola no presenta errores HTTP o de conexión como operaciones exitosas', async () => {
    const { formatearOperacion } = await moduloSalida;

    for (const status of [0, 400, 403, 500]) {
        const linea = formatearOperacion({ hora: '15:30:00', vu: 1,
            operacion: 'Guardar cotización', status, duracionMs: 80 });
        assert.match(linea, /ERROR/i);
        assert.doesNotMatch(linea, /\bOK\b/);
        assert.match(linea, new RegExp(`HTTP\\s*${status}\\b`, 'i'));
    }
});

test('sin referencia ni tiempo válido la línea evita undefined, null y NaN', async () => {
    const { formatearOperacion } = await moduloSalida;

    const linea = formatearOperacion({ hora: '15:30:00', vu: 1,
        operacion: 'Consultar listado', status: 200, duracionMs: NaN });

    assert.doesNotMatch(linea, /undefined|\bnull\b|NaN|Infinity/);
    assert.match(linea, /Consultar listado/);
});

test('un resumen sin muestras explica la falta de datos y no inventa p95 cero', async () => {
    const { crearEstadoSalida, formatearResumen } = await moduloSalida;

    const resumen = formatearResumen(crearEstadoSalida(), {
        transcurridoSegundos: 0, restanteSegundos: 600
    });

    assert.match(resumen, /sin datos|sin muestras|n\/a|pendiente|—|--/i);
    assert.doesNotMatch(resumen, /p95\s*[:=]?\s*0\s*ms/i);
    assert.doesNotMatch(resumen, /NaN|Infinity|undefined/);
});

test('el resumen informa errores reales, solicitudes y COT u OT por separado', async () => {
    const { crearEstadoSalida, registrarRespuesta, formatearResumen } = await moduloSalida;
    const estado = crearEstadoSalida();
    for (let i = 0; i < 3; i++) registrarRespuesta(estado, { status: 200, timings: { duration: 240 } });
    registrarRespuesta(estado, { status: 403, timings: { duration: 240 } });
    estado.ciclos = 2;
    estado.cotizaciones = 1;
    estado.ordenes = 1;

    const resumen = formatearResumen(estado, { transcurridoSegundos: 60, restanteSegundos: 540 });

    assert.match(resumen, /25(?:[.,]0+)?\s*%/);
    assert.match(resumen, /240\s*ms/i);
    assert.match(resumen, /solicitudes|HTTP/i);
    assert.match(resumen, /cotizaciones|COT/i);
    assert.match(resumen, /ordenes|órdenes|\bOT\b/i);
    assert.match(resumen, /resta|faltan|pendiente/i);
    assert.doesNotMatch(resumen, /NaN|Infinity|undefined/);
});

test('calcular el resumen no reordena ni altera las muestras originales', async () => {
    const { crearEstadoSalida, formatearResumen } = await moduloSalida;
    const estado = crearEstadoSalida();
    estado.latencias = [500, 100, 300, 200];
    const originales = estado.latencias.slice();

    formatearResumen(estado, { transcurridoSegundos: 10, restanteSegundos: 590 });

    assert.deepEqual(estado.latencias, originales);
});

test('p95 por rango más próximo usa las muestras observadas y no el máximo', async () => {
    const { crearEstadoSalida, formatearResumen } = await moduloSalida;
    const estado = crearEstadoSalida();
    estado.latencias = [2000, 100, 300, 200, 500, 400, 700, 600, 900, 800,
        1100, 1000, 1300, 1200, 1500, 1400, 1700, 1600, 1900, 1800];

    const resumen = formatearResumen(estado, { transcurridoSegundos: 60, restanteSegundos: 540 });

    assert.match(resumen, /p95[^|]*1900\s*ms/i);
});

test('los nombres y referencias no introducen líneas o escapes de terminal', async () => {
    const { formatearOperacion } = await moduloSalida;

    const linea = formatearOperacion({ hora: '15:30:00', vu: 1,
        operacion: 'Consultar\nlistado\tOT', status: 200, duracionMs: 100,
        referencia: 'OT-0001\r\n\u001b[31m' });

    assert.doesNotMatch(linea, /[\r\n\t\u001b]/);
    assert.match(linea, /OT-0001/);
});

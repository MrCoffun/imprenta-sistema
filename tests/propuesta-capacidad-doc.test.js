const test = require('node:test');
const assert = require('node:assert/strict');
const {
    listarPropuestasCapacidad,
    obtenerPropuestaCapacidad,
    obtenerLotePropuestaCapacidad,
    construirFichaPropuesta
} = require('../src/propuesta-capacidad-doc');

test('listarPropuestasCapacidad incluye propuesta 1 y 2', () => {
    const lista = listarPropuestasCapacidad();
    assert.equal(lista.length, 2);
    assert.ok(lista.some(item => item.id === 'propuesta-1'));
    assert.ok(lista.some(item => item.id === 'propuesta-2'));
    const p1 = obtenerPropuestaCapacidad('propuesta-1');
    assert.equal(p1.lotesPrueba.length, 3);
    assert.deepEqual(p1.lotesPrueba.map(l => l.vus), [1, 3, 5]);
    const lote = obtenerLotePropuestaCapacidad('propuesta-2', 'p2-ot-500');
    assert.equal(lote.volumenOt, 500);
    assert.equal(lote.vus, 4);
    assert.equal(lote.duracionSegundos, 600);
});

test('construirFichaPropuesta rellena valores observados', () => {
    const meta = obtenerPropuestaCapacidad('propuesta-1');
    const ficha = construirFichaPropuesta(meta, {
        prueba: {
            vus: 3,
            duracionSegundos: 600,
            motor: 'k6',
            completadas: 30,
            exitosas: 28,
            fallidas: 2,
            rolEjecutarEtiqueta: 'Cotizador'
        },
        informe: {
            veredicto: 'PASS',
            p95Ms: 800,
            errorPorcentaje: 0.5,
            rps: 0.5
        },
        metricasResumen: { cpuProceso: 12, memoriaMb: 256 },
        integridadPostPrueba: [
            { nombre: 'Identificadores de OT duplicados', nivel: 'INFO', detalle: 'Sin duplicados' }
        ]
    });
    assert.ok(ficha.valoresObservados.includes('Veredicto PASS'));
    assert.ok(ficha.valoresObservados.includes('CPU proceso'));
});
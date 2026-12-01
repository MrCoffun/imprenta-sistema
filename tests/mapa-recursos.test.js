const test = require('node:test');
const assert = require('node:assert/strict');
const { memoriaSistema, espacioDisco, obtenerMapaRecursos } = require('../src/mapa-recursos');

test('calcula memoria del sistema con datos reales de la máquina', () => {
    const memoria = memoriaSistema();
    assert.equal(typeof memoria.totalMb, 'number');
    assert.ok(memoria.totalMb > 0);
    assert.ok(memoria.porcentaje !== null);
    assert.ok(memoria.porcentaje >= 0 && memoria.porcentaje <= 100);
});

test('el mapa de recursos expone filas de sistema y proceso', () => {
    const mapa = obtenerMapaRecursos();
    assert.equal(mapa.sistema.nombre, 'Sistema');
    assert.equal(mapa.proceso.nombre, 'Proceso del sistema (Node)');
    assert.equal(mapa.sistema.estado, 'Activo');
    const disco = espacioDisco();
    if (disco) {
        assert.ok(disco.totalGb > 0);
    }
});

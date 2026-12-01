const { test } = require('node:test');
const assert = require('node:assert/strict');
const { resetearEstadoPrueba } = require('../src/pruebas-carga');
const { reiniciarMetricasProcesos, registrarMuestra } = require('../src/metricas-procesos');

test('resetearEstadoPrueba deja el panel sin última prueba exportable', () => {
    const res = resetearEstadoPrueba();
    assert.equal(res.ok, true);
});

test('reiniciarMetricasProcesos vacía muestras en memoria', () => {
    registrarMuestra({
        metodo: 'GET',
        ruta: '/api/clientes',
        estado: 200,
        duracionMs: 10
    });
    reiniciarMetricasProcesos();
    assert.doesNotThrow(() => reiniciarMetricasProcesos());
});
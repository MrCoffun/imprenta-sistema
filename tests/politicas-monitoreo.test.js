const test = require('node:test');
const assert = require('node:assert/strict');
const {
    listarPoliticasMonitoreo,
    registrarEvidenciaMonitoreo,
    listarEvidenciasMonitoreo
} = require('../src/politicas-monitoreo');

test('expone estrategia 12.2 sin herramientas externas', () => {
    const politicas = listarPoliticasMonitoreo();
    assert.match(politicas.estrategia.apartado, /12\.2/);
    assert.ok(politicas.estrategia.sinHerramientasExternas.includes('Azure Monitor'));
    assert.ok(politicas.reglas.some(regla => regla.id === 'latencia-operaciones'));
    assert.equal(politicas.estrategia.arquitectura.length, 4);
});

test('registra evidencia recuperable de prueba controlada', () => {
    const evidencia = registrarEvidenciaMonitoreo({
        titulo: 'Prueba unitaria de evidencia',
        fase: 'Verificar',
        nivel: 'INFO',
        detalle: 'Registro de prueba',
        prueba: { escenario: 'demo', vus: 10, veredicto: 'PASS' }
    });
    assert.ok(evidencia.id);
    assert.equal(evidencia.fase, 'Verificar');
    const listado = listarEvidenciasMonitoreo(5);
    assert.ok(listado.some(item => item.id === evidencia.id));
});

test('lista evidencias por rango de fechas', () => {
    const hoy = new Date().toISOString().slice(0, 10);
    const listado = listarEvidenciasMonitoreo({ desde: hoy, hasta: hoy, limite: 10 });
    assert.ok(Array.isArray(listado));
});

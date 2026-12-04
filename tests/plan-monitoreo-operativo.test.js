const test = require('node:test');
const assert = require('node:assert/strict');
const { listarPoliticasMonitoreo } = require('../src/politicas-monitoreo');
const { nivelLatencia, nivelTasa, nivelRecurso, nivelDuplicados, nivelCoincidencia, metricasTasa } = require('../src/metricas-procesos');

test('el plan cubre cada métrica con responsable, periodicidad, escalamiento, acción y evidencia', () => {
    const { planOperativo: plan, reglas } = listarPoliticasMonitoreo();
    assert.ok(plan.objetivo && plan.cobertura && plan.asignacionTurno && plan.recuperacion);
    assert.ok(plan.respuestaPorNivel.some(item => item.nivel === 'INSUFICIENTE'));
    assert.equal(new Set(reglas.map(regla => regla.id)).size, reglas.length);
    for (const id of ['latencia-operaciones', 'tasa-fallos-http', 'errores-tecnicos', 'cpu-proceso', 'memoria-sistema', 'duplicados-ot', 'coincidencia-historial', 'operaciones-completadas', 'prueba-capacidad']) {
        const regla = reglas.find(item => item.id === id);
        assert.ok(regla, id);
        for (const campo of ['responsable', 'escalamiento', 'canal', 'accion', 'evidencia']) assert.ok(regla[campo]?.trim(), `${id}: ${campo}`);
        for (const campo of ['captura', 'evaluacion', 'revisionOperativa']) assert.ok(regla.periodicidad[campo]?.trim(), `${id}: ${campo}`);
        assert.deepEqual(Object.keys(regla.niveles).sort(), ['ERROR', 'INFO', 'WARNING']);
    }
});

test('los límites del plan conservan la clasificación implementada en operación', () => {
    const casos = [
        [nivelLatencia, [[1.99, 'INFO'], [2, 'WARNING'], [2.99, 'WARNING'], [3, 'ERROR']]],
        [nivelTasa, [[1.99, 'INFO'], [2, 'WARNING'], [4.99, 'WARNING'], [5, 'ERROR']]],
        [nivelRecurso, [[69.99, 'INFO'], [70, 'WARNING'], [84.99, 'WARNING'], [85, 'ERROR']]],
        [nivelDuplicados, [[0, 'INFO'], [1, 'ERROR']]],
        [nivelCoincidencia, [[98.99, 'ERROR'], [99, 'WARNING'], [99.99, 'WARNING'], [100, 'INFO']]]
    ];
    for (const [clasificar, valores] of casos) for (const [valor, esperado] of valores) assert.equal(clasificar(valor), esperado);
    const reglas = listarPoliticasMonitoreo().reglas;
    assert.deepEqual(reglas.find(r => r.id === 'cpu-proceso').niveles, reglas.find(r => r.id === 'memoria-sistema').niveles);
    assert.match(reglas.find(r => r.id === 'errores-tecnicos').periodicidad.evaluacion, /20 peticiones/);
    assert.equal(metricasTasa('M-07', () => false).nivel, 'INSUFICIENTE');
});

test('el plan distingue recursos, operación y pruebas y documenta cuándo se envía correo', () => {
    const { planOperativo: plan, reglas } = listarPoliticasMonitoreo();
    assert.match(plan.cobertura, /periódicamente si se configura un intervalo/);
    assert.match(plan.cobertura, /requiere habilitar SMTP y configurar destinatarios/);
    assert.match(plan.recuperacion, /manualmente/);
    const memoria = reglas.find(r => r.id === 'memoria-sistema');
    assert.match(memoria.metrica, /RAM ocupada de la máquina/);
    assert.match(memoria.canal, /no genera un evento persistido/);
    assert.match(reglas.find(r => r.id === 'cpu-proceso').canal, /Recursos/);
    const prueba = reglas.find(r => r.id === 'prueba-capacidad');
    assert.match(prueba.ventana, /600/);
    assert.equal(prueba.ambito, 'Validación de capacidad');
    assert.equal(memoria.ambito, 'Operación');
});

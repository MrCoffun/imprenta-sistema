const { test } = require('node:test');
const assert = require('node:assert/strict');
const { agregarRegistrosTrafico, diaHoyLocal } = require('../src/trafico-api-persistencia');

test('agregarRegistrosTrafico resume por API', () => {
    const antes = new Date('2025-11-29T10:00:00.000Z');
    const despues = new Date('2025-11-29T11:30:00.000Z');
    const agregado = agregarRegistrosTrafico([
        {
            metodo: 'GET',
            ruta: '/api/clientes',
            estado: 200,
            duracionMs: 30,
            en: antes.toISOString()
        },
        {
            metodo: 'GET',
            ruta: '/api/clientes',
            estado: 500,
            duracionMs: 120,
            en: despues.toISOString()
        }
    ]);

    assert.equal(agregado.length, 1);
    assert.equal(agregado[0].total, 2);
    assert.equal(agregado[0].ok, 1);
    assert.equal(agregado[0].fallidas, 1);
    assert.equal(agregado[0].ultimoEstado, 500);
    assert.equal(agregado[0].ultimoEn, despues.toISOString());
});

test('diaHoyLocal usa formato YYYY-MM-DD', () => {
    assert.match(diaHoyLocal(), /^\d{4}-\d{2}-\d{2}$/);
});
const test = require('node:test');
const assert = require('node:assert/strict');
const { filtrarPorRangoFecha, normalizarDia } = require('../src/fecha-historial');

test('filtra por día local inclusive', () => {
    const registros = [
        { en: '2025-11-27T23:30:00.000Z', id: 'a' },
        { en: '2025-11-28T15:00:00.000Z', id: 'b' },
        { en: '2025-11-29T08:00:00.000Z', id: 'c' }
    ];
    const filtrados = filtrarPorRangoFecha(registros, {
        desde: '2025-11-28',
        hasta: '2025-11-28'
    });
    assert.equal(filtrados.length, 1);
    assert.equal(filtrados[0].id, 'b');
});

test('rechaza fechas inválidas en query', () => {
    assert.equal(normalizarDia('28-11-2025'), null);
    assert.equal(normalizarDia('2025-11-28'), '2025-11-28');
});
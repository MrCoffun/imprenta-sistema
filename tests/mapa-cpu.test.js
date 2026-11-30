const test = require('node:test');
const assert = require('node:assert/strict');
const { usoDesdeTiempos } = require('../src/mapa-cpu');

test('calcula el uso de CPU entre dos lecturas del núcleo', () => {
    const anterior = { user: 10, nice: 0, sys: 10, idle: 80, irq: 0 };
    const actual = { user: 30, nice: 0, sys: 20, idle: 130, irq: 0 };

    assert.equal(usoDesdeTiempos(anterior, actual), 37.5);
    assert.equal(usoDesdeTiempos(actual, actual), 0);
});

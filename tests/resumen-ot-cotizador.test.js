const test = require('node:test');
const assert = require('node:assert/strict');
const { resumenOTCotizador } = require('../src/resumen-ot-cotizador');

test('SOL-03 devuelve solo tres indicadores y omite órdenes cerradas en los totales por prioridad', async () => {
    const consultas = [];
    const ordenes = {
        countDocuments(filtro) {
            consultas.push(filtro);
            return Promise.resolve([12, 3, 0][consultas.length - 1]);
        }
    };

    assert.deepEqual(await resumenOTCotizador(ordenes), {
        totalOT: 12,
        totalPrioritarias: 3,
        totalRetrasadas: 0
    });
    assert.deepEqual(consultas, [
        undefined,
        { estado: { $nin: ['Finalizada', 'Finalizada conforme', 'Entregada'] }, prioridad: 'Prioritaria' },
        { estado: { $nin: ['Finalizada', 'Finalizada conforme', 'Entregada'] }, prioridad: 'Retrasada' }
    ]);
});

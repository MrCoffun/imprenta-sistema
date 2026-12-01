const test = require('node:test');
const assert = require('node:assert/strict');
const { registrarLlamadaApi, obtenerMapaApis, reiniciarMapaApis } = require('../src/mapa-apis');

test('agrupa la misma API y conserva el historial de demoras', () => {
    reiniciarMapaApis();

    registrarLlamadaApi({
        metodo: 'get',
        ruta: '/api/usuarios/15?token=secreto',
        estado: 200,
        duracionMs: 10.04
    });
    registrarLlamadaApi({
        metodo: 'GET',
        ruta: '/api/usuarios/88',
        estado: 200,
        duracionMs: 30
    });

    const mapa = obtenerMapaApis();

    assert.equal(mapa.resumen.apis, 1);
    assert.equal(mapa.resumen.llamadas, 2);
    assert.equal(mapa.resumen.promedioMs, 20);
    assert.equal(mapa.apis[0].ruta, '/api/usuarios/:id');
    assert.equal(mapa.apis[0].historial[0].duracionMs, 30);
    assert.equal(mapa.historial[0].ruta.includes('token'), false);
});

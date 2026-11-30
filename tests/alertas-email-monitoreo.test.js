const test = require('node:test');
const assert = require('node:assert/strict');
const {
    armarCuerpoCorreo,
    asuntoCorreo,
    reiniciarThrottleCorreo
} = require('../src/alertas-email-monitoreo');

test.beforeEach(() => {
    reiniciarThrottleCorreo();
});

test('arma correo con APIs lentas y rotas', () => {
    const cuerpo = armarCuerpoCorreo({
        lentas: [
            {
                metodo: 'GET',
                ruta: '/api/ordenes-trabajo',
                duracionMs: 2500,
                estado: 200
            }
        ],
        fallos: {
            recientes: [
                {
                    metodo: 'POST',
                    ruta: '/api/cotizaciones',
                    estado: 500,
                    motivo: 'Error interno'
                }
            ],
            porApi: [{ api: 'POST /api/cotizaciones', cantidad: 2 }]
        },
        apisFallidasHttp: []
    });
    assert.ok(cuerpo);
    assert.match(cuerpo, /APIs lentas/);
    assert.match(cuerpo, /ordenes-trabajo/);
    assert.match(cuerpo, /fallidas recientes/);

    const asunto = asuntoCorreo({
        lentas: [{ duracionMs: 2500 }],
        fallos: { recientes: [{ estado: 500 }] }
    });
    assert.match(asunto, /lenta/);
    assert.match(asunto, /fallo/);
});

test('no arma correo si no hay lentas ni fallos', () => {
    const cuerpo = armarCuerpoCorreo({ lentas: [], fallos: { recientes: [], porApi: [] } });
    assert.equal(cuerpo, null);
});
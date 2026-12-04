const test = require('node:test');
const assert = require('node:assert/strict');
const {
    clasificarOperacion,
    percentil95,
    nivelLatencia,
    nivelTasa,
    nivelDuplicados,
    nivelCoincidencia,
    motivoPorEstado,
    causaLentitud,
    registrarMuestra,
    describirActividadEn,
    metricasLatencia,
    resumenTraficoApis,
    reiniciarMetricasProcesos,
    enriquecerFallosConLentitud,
    verificarIntegridad
} = require('../src/metricas-procesos');

function modelosParaIntegridad(ordenes, eventos) {
    const OrdenTrabajo = {
        aggregate: async () => [],
        find: () => ({ select: () => ({ lean: async () => ordenes }) })
    };
    const LogOT = {
        aggregate: async ([{ $match }]) => {
            const ultimos = new Map();
            const tipos = $match.tipo_evento?.$in;
            for (const evento of [...eventos].sort((a, b) => b.id_logs - a.id_logs)) {
                if (!$match.id_ot.$in.includes(evento.id_ot) || (tipos && !tipos.includes(evento.tipo_evento))) continue;
                if (!ultimos.has(evento.id_ot)) ultimos.set(evento.id_ot, { ...evento, _id: evento.id_ot });
            }
            return [...ultimos.values()];
        }
    };
    return [OrdenTrabajo, LogOT];
}

test('M-11 conserva la coincidencia si después de la transición se adjunta un archivo', async () => {
    const ordenes = [
        { id_ot: 1, estado: 'En Diseño' },
        { id_ot: 2, estado: 'Pendiente' }
    ];
    const eventos = [
        { id_logs: 1, id_ot: 1, tipo_evento: 'OT_CREADA', estado_nuevo: 'Pendiente' },
        { id_logs: 2, id_ot: 1, tipo_evento: 'ESTADO_CAMBIADO', estado_nuevo: 'En Diseño' },
        { id_logs: 3, id_ot: 1, tipo_evento: 'ARCHIVO_ADJUNTADO', estado_nuevo: null },
        { id_logs: 4, id_ot: 2, tipo_evento: 'OT_CREADA' }
    ];

    const { coincidencia } = await verificarIntegridad(...modelosParaIntegridad(ordenes, eventos));
    assert.equal(coincidencia.valor, 100);
    assert.equal(coincidencia.nivel, 'INFO');
});

test('M-11 distingue una OT sin historial de una colección sin órdenes', async () => {
    const eventoSinEstado = { id_logs: 1, id_ot: 1, tipo_evento: 'ARCHIVO_ADJUNTADO', estado_nuevo: null };
    const orden = { id_ot: 1, estado: 'En Diseño' };
    const incompleta = await verificarIntegridad(...modelosParaIntegridad([orden], [eventoSinEstado]));
    assert.equal(incompleta.coincidencia.valor, 0);
    assert.equal(incompleta.coincidencia.nivel, 'ERROR');
    assert.match(incompleta.coincidencia.detalle, /1 sin historial/);

    const vacia = await verificarIntegridad(...modelosParaIntegridad([], []));
    assert.equal(vacia.coincidencia.valor, null);
    assert.equal(vacia.coincidencia.nivel, 'INSUFICIENTE');
});

test('clasifica solo las operaciones críticas reales del documento', () => {
    assert.equal(clasificarOperacion('POST', '/api/cotizaciones'), 'M-02');
    assert.equal(clasificarOperacion('PATCH', '/api/cotizaciones/12/aprobar'), 'M-03');
    assert.equal(clasificarOperacion('GET', '/api/ordenes-trabajo'), 'M-04');
    assert.equal(clasificarOperacion('GET', '/api/ordenes-trabajo/9'), 'M-04');
    assert.equal(clasificarOperacion('PATCH', '/api/ordenes-trabajo/9/estado'), 'M-05');
    assert.equal(clasificarOperacion('GET', '/api/perfil'), null);
});

test('calcula p95 y umbrales sin inventar datos insuficientes', () => {
    assert.equal(percentil95([1, 2, 3, 4, 5]), 5);
    assert.equal(nivelLatencia(1.9), 'INFO');
    assert.equal(nivelLatencia(2.5), 'WARNING');
    assert.equal(nivelLatencia(3), 'ERROR');
    assert.equal(nivelTasa(1), 'INFO');
    assert.equal(nivelTasa(3), 'WARNING');
    assert.equal(nivelTasa(5), 'ERROR');
    assert.equal(nivelDuplicados(0), 'INFO');
    assert.equal(nivelDuplicados(1), 'ERROR');
    assert.equal(nivelCoincidencia(100), 'INFO');
    assert.equal(nivelCoincidencia(99.9), 'WARNING');
    assert.equal(nivelCoincidencia(98.5), 'ERROR');

    reiniciarMetricasProcesos();
    for (let i = 0; i < 5; i += 1) {
        registrarMuestra({
            metodo: 'POST',
            ruta: '/api/cotizaciones',
            estado: 201,
            duracionMs: 500
        });
    }

    const metrica = metricasLatencia('M-02');
    assert.equal(metrica.nivel, 'INSUFICIENTE');
    assert.equal(metrica.observaciones, 5);
    assert.equal(metrica.nombre, 'Registro de cotizaciones');
    assert.equal(motivoPorEstado(403), 'Sin permiso o token CSRF inválido');
    assert.match(causaLentitud(2500), /WARNING/);
    assert.match(describirActividadEn(Date.now()), /Variación normal|cotizaciones|Prueba|POST|GET/);

    registrarMuestra({
        metodo: 'GET',
        ruta: '/api/clientes',
        estado: 200,
        duracionMs: 40
    });
    const trafico = resumenTraficoApis();
    assert.ok(trafico.some(item => item.ruta === '/api/clientes' && item.ok >= 1));
});

test('incorpora lentitudes en fallos cuando no hay HTTP fallidos', () => {
    const fallos = { total: 0, porMotivo: [], porApi: [], recientes: [] };
    const lentas = [
        {
            en: new Date().toISOString(),
            metodo: 'GET',
            ruta: '/api/cotizaciones',
            estado: 200,
            duracionMs: 41000,
            causa: 'Duró 41 s. Superó el umbral ERROR (≥ 3 s).'
        }
    ];
    const trafico = [
        {
            metodo: 'GET',
            ruta: '/api/cotizaciones',
            api: 'GET /api/cotizaciones',
            total: 100,
            ok: 100,
            fallidas: 0,
            p95Ms: 41327
        }
    ];
    const enriquecido = enriquecerFallosConLentitud(fallos, lentas, trafico, {
        escenario: 'Proceso completo',
        vus: 1000
    });
    assert.equal(enriquecido.httpFallidos, 0);
    assert.ok(enriquecido.lentasIncluidas >= 1);
    assert.ok(enriquecido.recientes.some(item => item.tipo === 'Lentitud ERROR'));
    assert.ok(enriquecido.porApi.some(item => item.api.includes('/api/cotizaciones')));
});

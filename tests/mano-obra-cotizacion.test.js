const test = require('node:test');
const assert = require('node:assert/strict');
const { guardarManoObraPendiente } = require('../src/mano-obra-cotizacion');

const fecha = '2026-11-29 12:00:00';

function cotizacion(estado = 'Pendiente', evaluacion = 'Propuesta enviada') {
    return {
        id_cotizacion: 3,
        estado,
        costos: {
            id_costo: 7,
            costo_produccion: 135,
            mano_obra_diseño: 25,
            total: 160,
            estado_evaluacion: evaluacion
        }
    };
}

function modelo(registro) {
    return {
        async updateOne(filtro, { $set }) {
            const coincide = Object.entries(filtro).every(([campo, valor]) =>
                campo.split('.').reduce((objeto, clave) => objeto?.[clave], registro) === valor
            );
            if (!coincide) return { matchedCount: 0 };

            for (const [campo, valor] of Object.entries($set)) {
                const [, clave] = campo.split('.');
                registro.costos[clave] = valor;
            }
            return { matchedCount: 1 };
        }
    };
}

test('CU-04 guarda la mano de obra y recalcula el total en una cotización pendiente de aprobación', async () => {
    const registro = cotizacion();
    const total = await guardarManoObraPendiente(modelo(registro), registro, 30, fecha);

    assert.equal(total, 165);
    assert.equal(registro.costos.mano_obra_diseño, 30);
    assert.equal(registro.costos.total, 165);
    assert.equal(registro.costos.fecha_actualizacion, fecha);
    assert.equal(registro.estado, 'Pendiente');
});

test('CU-04 rechaza el guardado si la cotización dejó de ser editable después de abrirse', async () => {
    const pendiente = cotizacion();

    for (const estado of ['Aprobada', 'Rechazada']) {
        const registro = cotizacion(estado);
        const antes = structuredClone(registro);
        const total = await guardarManoObraPendiente(modelo(registro), pendiente, 30, fecha);

        assert.equal(total, null);
        assert.deepEqual(registro, antes);
    }
});

test('CU-04 requiere una propuesta de diseño antes de que el Cotizador pueda editarla', async () => {
    const registro = cotizacion('Pendiente', 'Pendiente');
    const antes = structuredClone(registro);
    const total = await guardarManoObraPendiente(modelo(registro), registro, 30, fecha);

    assert.equal(total, null);
    assert.deepEqual(registro, antes);
});

test('la propuesta de Diseño se guarda en pendientes y respeta el bloqueo de aprobadas', async () => {
    const pendiente = cotizacion('Pendiente', 'Pendiente');
    const aprobada = cotizacion('Aprobada');
    const original = structuredClone(aprobada);

    assert.equal(await guardarManoObraPendiente(modelo(pendiente), pendiente, 30, fecha, true), 165);
    assert.equal(pendiente.costos.estado_evaluacion, 'Propuesta enviada');
    assert.equal(await guardarManoObraPendiente(modelo(aprobada), aprobada, 30, fecha, true), null);
    assert.deepEqual(aprobada, original);
});

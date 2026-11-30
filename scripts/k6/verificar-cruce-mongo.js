require('dotenv').config();

const mongoose = require('mongoose');
const conectarMongoDB = require('../../src/mongodb');
const Cotizacion = require('../../src/models/Cotizacion');
const OrdenTrabajo = require('../../src/models/OrdenTrabajo');

const runId = process.argv[2] || process.env.K6_RUN_ID || '';
const filtroObs = runId
    ? new RegExp(`^\\[K6:${escapeRegex(runId)}\\]`)
    : /^\[K6:/;

function escapeRegex(valor) {
    return String(valor).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function main() {
    await conectarMongoDB();

    const cotizaciones = await Cotizacion.find({
        observaciones: filtroObs
    })
        .select('id_cotizacion codigo_cotizacion estado observaciones')
        .lean();

    const ids = cotizaciones.map((c) => c.id_cotizacion);
    const ordenes = ids.length
        ? await OrdenTrabajo.find({ id_cotizacion: { $in: ids } })
            .select('id_ot codigo_ot id_cotizacion estado')
            .lean()
        : [];

    const otPorCotizacion = new Map();
    for (const ot of ordenes) {
        const lista = otPorCotizacion.get(ot.id_cotizacion) || [];
        lista.push(ot);
        otPorCotizacion.set(ot.id_cotizacion, lista);
    }

    const sinOt = [];
    const masDeUnaOt = [];
    const noAprobadas = [];

    for (const cotizacion of cotizaciones) {
        const asociadas = otPorCotizacion.get(cotizacion.id_cotizacion) || [];
        if (asociadas.length === 0) sinOt.push(cotizacion.codigo_cotizacion);
        if (asociadas.length > 1) {
            masDeUnaOt.push({
                cotizacion: cotizacion.codigo_cotizacion,
                ots: asociadas.map((o) => o.codigo_ot)
            });
        }
        if (cotizacion.estado !== 'Aprobada') {
            noAprobadas.push(cotizacion.codigo_cotizacion);
        }
    }

    const codigosOt = ordenes.map((o) => o.codigo_ot);
    const repetidos = [];
    const vistos = new Map();
    for (const codigo of codigosOt) {
        vistos.set(codigo, (vistos.get(codigo) || 0) + 1);
    }
    for (const [codigo, veces] of vistos.entries()) {
        if (veces > 1) repetidos.push({ codigo, veces });
    }

    const cruceOk =
        sinOt.length === 0 &&
        masDeUnaOt.length === 0 &&
        repetidos.length === 0;

    console.log(JSON.stringify({
        base: mongoose.connection.name,
        runId: runId || '(todos los K6)',
        cotizaciones: cotizaciones.length,
        ordenes: ordenes.length,
        cruce_1_a_1: cruceOk,
        sin_ot: sinOt,
        mas_de_una_ot: masDeUnaOt,
        no_aprobadas: noAprobadas,
        codigo_ot_repetido: repetidos
    }, null, 2));

    await mongoose.disconnect();
    process.exit(cruceOk && cotizaciones.length > 0 ? 0 : 1);
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});

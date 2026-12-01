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
        .select('id_cotizacion codigo_cotizacion observaciones')
        .lean();

    const idsCotizacion = cotizaciones.map((c) => c.id_cotizacion);
    const ordenes = idsCotizacion.length
        ? await OrdenTrabajo.find({ id_cotizacion: { $in: idsCotizacion } })
            .select('id_ot codigo_ot id_cotizacion')
            .lean()
        : [];
    const idsOt = ordenes.map((o) => o.id_ot);

    const logs = mongoose.connection.collection('logs_ot');
    const borradoLogs = idsOt.length
        ? await logs.deleteMany({ id_ot: { $in: idsOt } })
        : { deletedCount: 0 };
    const borradoOt = idsCotizacion.length
        ? await OrdenTrabajo.deleteMany({ id_cotizacion: { $in: idsCotizacion } })
        : { deletedCount: 0 };
    const borradoCot = await Cotizacion.deleteMany({ observaciones: filtroObs });

    console.log(JSON.stringify({
        base: mongoose.connection.name,
        runId: runId || '(todos los K6)',
        cotizaciones_borradas: borradoCot.deletedCount,
        ot_borradas: borradoOt.deletedCount,
        logs_borrados: borradoLogs.deletedCount
    }, null, 2));

    await mongoose.disconnect();
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});

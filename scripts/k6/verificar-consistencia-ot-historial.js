require('dotenv').config();

const mongoose = require('mongoose');
const conectarMongoDB = require('../../src/mongodb');
const OrdenTrabajo = require('../../src/models/OrdenTrabajo');
const LogOT = require('../../src/models/LogOT');
const { compararEstadoConHistorial } = require('../../src/consistencia-historial-ot');

async function verificarConsistencia(limite) {
    await conectarMongoDB();

    try {
        console.log('Verificando la coincidencia entre el estado de las OT y su historial...');

        const ordenes = await OrdenTrabajo.find()
            .sort({ id_ot: -1 })
            .limit(limite)
            .select('id_ot codigo_ot estado')
            .lean();
        const { total, coincidencias, sinLogs, discrepancias, porcentaje } = await compararEstadoConHistorial(ordenes, LogOT);

        let veredicto = 'COINCIDENCIA 100% OK';
        if (total === 0) {
            veredicto = 'INSUFICIENTE';
            process.exitCode = 2;
        } else if (coincidencias !== total) {
            veredicto = 'INCONSISTENCIA DETECTADA';
            process.exitCode = 1;
        }

        const resultado = {
            base: mongoose.connection.name,
            ordenes_analizadas: total,
            coincidencias_exactas: coincidencias,
            porcentaje_coincidencia: porcentaje === null ? null : `${porcentaje.toFixed(2)}%`,
            discrepancias_encontradas: discrepancias.length,
            discrepancias,
            sin_logs_registrados: sinLogs,
            veredicto
        };
        console.log(JSON.stringify(resultado, null, 2));
    } finally {
        await mongoose.disconnect();
    }
}

const limite = parseInt(process.argv[2], 10) || 100;
verificarConsistencia(limite).catch(error => {
    console.error('Error en verificación:', error.message);
    process.exitCode = 1;
});

require('dotenv').config();

const mongoose = require('mongoose');
const conectarMongoDB = require('../../src/mongodb');
const OrdenTrabajo = require('../../src/models/OrdenTrabajo');
const LogOT = require('../../src/models/LogOT');

async function verificarConsistencia(limite = 100) {
    await conectarMongoDB();

    console.log('🔍 Iniciando verificación de coincidencia entre estado de OT e historial LogOT...');

    const ots = await OrdenTrabajo.find()
        .sort({ id_ot: -1 })
        .limit(limite)
        .select('id_ot codigo_ot estado fecha_actualizacion')
        .lean();

    let coincidencias = 0;
    let discrepancias = [];
    let sinLogs = [];

    for (const ot of ots) {
        const ultimoLog = await LogOT.findOne({
            id_ot: ot.id_ot,
            tipo_evento: 'ESTADO_CAMBIADO'
        })
        .sort({ id_logs: -1 })
        .lean();

        if (!ultimoLog) {
            const logCreacion = await LogOT.findOne({ id_ot: ot.id_ot, tipo_evento: 'OT_CREADA' }).lean();
            if (logCreacion && (ot.estado === 'Pendiente' || !ot.estado)) {
                coincidencias++;
            } else {
                sinLogs.push(ot.codigo_ot);
            }
            continue;
        }

        if (ultimoLog.estado_nuevo === ot.estado) {
            coincidencias++;
        } else {
            discrepancias.push({
                id_ot: ot.id_ot,
                codigo_ot: ot.codigo_ot,
                estado_actual_ot: ot.estado,
                ultimo_estado_log: ultimoLog.estado_nuevo,
                fecha_log: ultimoLog.fecha_hora
            });
        }
    }

    const totalAnalizadas = ots.length;
    const porcentajeCoincidencia = totalAnalizadas > 0
        ? ((coincidencias / totalAnalizadas) * 100).toFixed(2)
        : '100.00';

    const resultado = {
        base: mongoose.connection.name,
        ordenes_analizadas: totalAnalizadas,
        coincidencias_exactas: coincidencias,
        porcentaje_coincidencia: `${porcentajeCoincidencia}%`,
        discrepancias_encontradas: discrepancias.length,
        discrepancias: discrepancias,
        sin_logs_registrados: sinLogs.length,
        veredicto: discrepancias.length === 0 ? 'COINCIDENCIA 100% OK' : 'INCONSISTENCIA DETECTADA'
    };

    console.log(JSON.stringify(resultado, null, 2));

    await mongoose.disconnect();

    if (discrepancias.length > 0) {
        process.exit(1);
    }
}

const limite = parseInt(process.argv[2], 10) || 100;
verificarConsistencia(limite).catch(err => {
    console.error('❌ Error en verificación:', err);
    process.exit(1);
});

async function compararEstadoConHistorial(ordenes, LogOT) {
    const total = ordenes.length;
    const discrepancias = [];
    let sinLogs = 0;
    let coincidencias = 0;

    if (total === 0) {
        return { total, coincidencias, sinLogs, discrepancias, porcentaje: null };
    }

    const ultimosEstados = await LogOT.aggregate([
        {
            $match: {
                id_ot: { $in: ordenes.map(orden => orden.id_ot) },
                tipo_evento: { $in: ['OT_CREADA', 'ESTADO_CAMBIADO'] }
            }
        },
        { $sort: { id_logs: -1 } },
        {
            $group: {
                _id: '$id_ot',
                tipo_evento: { $first: '$tipo_evento' },
                estado_nuevo: { $first: '$estado_nuevo' },
                fecha_hora: { $first: '$fecha_hora' }
            }
        }
    ]);
    const ultimoPorOrden = new Map(ultimosEstados.map(evento => [evento._id, evento]));

    for (const orden of ordenes) {
        const evento = ultimoPorOrden.get(orden.id_ot);
        // Los registros antiguos de creación pueden omitir el estado inicial.
        const estadoHistorial = evento?.estado_nuevo ?? (evento?.tipo_evento === 'OT_CREADA' ? 'Pendiente' : null);

        if (!estadoHistorial) {
            sinLogs += 1;
        } else if (estadoHistorial === orden.estado) {
            coincidencias += 1;
        } else {
            discrepancias.push({
                id_ot: orden.id_ot,
                codigo_ot: orden.codigo_ot,
                estado_actual_ot: orden.estado,
                ultimo_estado_log: estadoHistorial,
                fecha_log: evento.fecha_hora
            });
        }
    }

    return { total, coincidencias, sinLogs, discrepancias, porcentaje: (coincidencias / total) * 100 };
}

module.exports = { compararEstadoConHistorial };

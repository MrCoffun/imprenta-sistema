async function guardarManoObraPendiente(Cotizacion, cotizacion, manoObra, fecha, esPropuesta = false) {
    const filtro = {
        id_cotizacion: cotizacion.id_cotizacion,
        estado: 'Pendiente',
        'costos.id_costo': cotizacion.costos.id_costo
    };
    const total = Number(cotizacion.costos.costo_produccion) + manoObra;
    const cambios = {
        'costos.mano_obra_diseño': manoObra,
        'costos.total': total,
        'costos.fecha_actualizacion': fecha
    };

    if (esPropuesta) {
        cambios['costos.estado_evaluacion'] = 'Propuesta enviada';
    } else {
        filtro['costos.estado_evaluacion'] = 'Propuesta enviada';
    }

    // Valida el estado al escribir, incluso si la pantalla se abrió antes de la aprobación.
    const resultado = await Cotizacion.updateOne(filtro, { $set: cambios });
    return resultado.matchedCount === 1 ? total : null;
}

module.exports = { guardarManoObraPendiente };

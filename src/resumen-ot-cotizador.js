const { estadosHistorialOT } = require('./estados-ot');

async function resumenOTCotizador(ordenes) {
    const activas = { estado: { $nin: estadosHistorialOT } };
    const [totalOT, totalPrioritarias, totalRetrasadas] = await Promise.all([
        ordenes.countDocuments(),
        ordenes.countDocuments({ ...activas, prioridad: 'Prioritaria' }),
        ordenes.countDocuments({ ...activas, prioridad: 'Retrasada' })
    ]);

    return { totalOT, totalPrioritarias, totalRetrasadas };
}

module.exports = { resumenOTCotizador };

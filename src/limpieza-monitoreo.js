// nicole estubo aqui: reinicio de tráfico / métricas / última prueba k6
const MuestraTraficoApi = require('./models/MuestraTraficoApi');
const { normalizarDia } = require('./fecha-historial');
const { diaHoyLocal, volcarBuffer } = require('./trafico-api-persistencia');
const { reiniciarMetricasProcesos, limpiarEventosProcesos } = require('./metricas-procesos');
const { reiniciarMapaApis } = require('./mapa-apis');
const { resetearEstadoPrueba } = require('./pruebas-carga');

async function ejecutarLimpiezaMonitoreo(opciones = {}) {
    const dia = normalizarDia(opciones.fecha) || diaHoyLocal();
    const soloDia = opciones.soloDia !== false;

    const resultado = {
        dia,
        memoria: false,
        mapaApis: false,
        eventos: false,
        prueba: null,
        mongoBorrados: 0
    };

    if (pruebaActualCorriendo()) {
        return {
            ok: false,
            error: 'Hay una prueba k6 en curso. Cancélala antes de limpiar.'
        };
    }

    await volcarBuffer();

    reiniciarMetricasProcesos();
    resultado.memoria = true;
    reiniciarMapaApis();
    resultado.mapaApis = true;
    resultado.eventos = limpiarEventosProcesos();

    try {
        const filtro = soloDia ? { dia } : {};
        const borrado = await MuestraTraficoApi.deleteMany(filtro);
        resultado.mongoBorrados = borrado.deletedCount || 0;
    } catch (error) {
        console.error('❌ Limpieza MongoDB (tráfico):', error.message);
        resultado.mongoError = error.message;
    }

    resultado.prueba = resetearEstadoPrueba();

    return { ok: true, ...resultado };
}

function pruebaActualCorriendo() {
    try {
        const { obtenerEstadoPrueba } = require('./pruebas-carga');
        return obtenerEstadoPrueba()?.estado === 'corriendo';
    } catch {
        return false;
    }
}

module.exports = { ejecutarLimpiezaMonitoreo };
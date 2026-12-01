// nicole estubo aqui
const os = require('os');

const LIMITE_HISTORIAL = 60;
const historial = [];
let nucleosAnteriores = null;
let ultimoDetalle = [];
let cpuProcesoAnterior = null;
let marcaAnterior = null;
let muestreoIniciado = false;

function redondear(valor) {
    return Math.round(Number(valor) * 10) / 10;
}

function usoDesdeTiempos(anterior, actual) {
    const claves = ['user', 'nice', 'sys', 'idle', 'irq'];
    let total = 0;
    let inactivo = 0;

    claves.forEach(clave => {
        const delta = Number(actual?.[clave] || 0) - Number(anterior?.[clave] || 0);
        total += delta;
        if (clave === 'idle') inactivo += delta;
    });

    if (total <= 0) return 0;
    return redondear((1 - inactivo / total) * 100);
}

function tomarMuestraCpu() {
    const nucleos = os.cpus();
    const ahora = process.hrtime.bigint();
    const cpuProceso = process.cpuUsage();
    let usoSistema = null;
    let usoProceso = null;

    const detalle = nucleos.map((nucleo, indice) => ({
        nucleo: indice + 1,
        modelo: nucleo.model,
        velocidadMhz: nucleo.speed,
        uso: nucleosAnteriores?.[indice]
            ? usoDesdeTiempos(nucleosAnteriores[indice], nucleo.times)
            : null
    }));

    if (nucleosAnteriores) {
        const usos = detalle.map(nucleo => nucleo.uso).filter(uso => uso !== null);
        usoSistema = usos.length
            ? redondear(usos.reduce((total, uso) => total + uso, 0) / usos.length)
            : null;
    }

    if (cpuProcesoAnterior && marcaAnterior) {
        const transcurrido = Number(ahora - marcaAnterior) / 1000;
        const usado = (cpuProceso.user - cpuProcesoAnterior.user) +
            (cpuProceso.system - cpuProcesoAnterior.system);

        if (transcurrido > 0 && nucleos.length) {
            usoProceso = redondear((usado / transcurrido) * 100 / nucleos.length);
        }
    }

    nucleosAnteriores = nucleos.map(nucleo => ({ ...nucleo.times }));
    ultimoDetalle = detalle;
    cpuProcesoAnterior = cpuProceso;
    marcaAnterior = ahora;

    if (usoSistema !== null) {
        let motivo = 'Variación normal de CPU (no es un error): el servidor no estaba atendiendo cotizaciones ni órdenes en ese momento';
        try {
            const { describirActividadEn } = require('./metricas-procesos');
            motivo = describirActividadEn(Date.now());
        } catch {
            // Si aún no carga el módulo de métricas, se conserva el motivo básico.
        }

        historial.push({
            en: new Date().toISOString(),
            usoSistema,
            usoProceso,
            motivo
        });

        if (historial.length > LIMITE_HISTORIAL) {
            historial.splice(0, historial.length - LIMITE_HISTORIAL);
        }
    }

    return obtenerMapaCpu();
}

function obtenerMapaCpu() {
    const ultima = historial[historial.length - 1] || null;

    return {
        resumen: {
            usoSistema: ultima?.usoSistema ?? null,
            usoProceso: ultima?.usoProceso ?? null,
            nucleos: os.cpus().length,
            modelo: os.cpus()[0]?.model || ''
        },
        nucleos: ultimoDetalle.length
            ? ultimoDetalle
            : os.cpus().map((nucleo, indice) => ({
                nucleo: indice + 1,
                modelo: nucleo.model,
                velocidadMhz: nucleo.speed,
                uso: null
            })),
        historial: [...historial].reverse()
    };
}

function iniciarMuestreoCpu() {
    if (muestreoIniciado) return;
    muestreoIniciado = true;
    tomarMuestraCpu();
    setInterval(tomarMuestraCpu, 5000);
}

module.exports = {
    usoDesdeTiempos,
    tomarMuestraCpu,
    obtenerMapaCpu,
    iniciarMuestreoCpu
};

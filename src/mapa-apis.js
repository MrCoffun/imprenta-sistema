// nicole estubo aqui
const LIMITE_HISTORIAL = 200;
const LIMITE_POR_API = 12;

const historial = [];
const apis = new Map();

function redondear(milisegundos) {
    return Math.round(Number(milisegundos) * 10) / 10;
}

function normalizarRuta(ruta) {
    const sinConsulta = String(ruta || '').split('?')[0];

    return sinConsulta
        .split('/')
        .map(segmento => {
            if (/^\d+$/.test(segmento) || /^[a-f0-9]{24}$/i.test(segmento)) {
                return ':id';
            }

            return segmento;
        })
        .join('/') || '/';
}

function registrarLlamadaApi({ metodo, ruta, estado, duracionMs }) {
    const registro = {
        metodo: String(metodo || 'GET').toUpperCase(),
        ruta: normalizarRuta(ruta),
        estado: Number(estado) || 0,
        duracionMs: redondear(duracionMs),
        en: new Date().toISOString()
    };

    historial.push(registro);

    if (historial.length > LIMITE_HISTORIAL) {
        historial.splice(0, historial.length - LIMITE_HISTORIAL);
    }

    const clave = `${registro.metodo} ${registro.ruta}`;
    const actual = apis.get(clave) || {
        metodo: registro.metodo,
        ruta: registro.ruta,
        llamadas: 0,
        sumaMs: 0,
        minimaMs: registro.duracionMs,
        maximaMs: registro.duracionMs,
        ultimaMs: registro.duracionMs,
        ultimoEstado: registro.estado,
        historial: []
    };

    actual.llamadas += 1;
    actual.sumaMs += registro.duracionMs;
    actual.minimaMs = Math.min(actual.minimaMs, registro.duracionMs);
    actual.maximaMs = Math.max(actual.maximaMs, registro.duracionMs);
    actual.ultimaMs = registro.duracionMs;
    actual.ultimoEstado = registro.estado;
    actual.historial.push({
        en: registro.en,
        duracionMs: registro.duracionMs,
        estado: registro.estado
    });

    if (actual.historial.length > LIMITE_POR_API) {
        actual.historial.splice(0, actual.historial.length - LIMITE_POR_API);
    }

    apis.set(clave, actual);
}

function obtenerMapaApis() {
    const lista = [...apis.values()]
        .map(api => ({
            metodo: api.metodo,
            ruta: api.ruta,
            llamadas: api.llamadas,
            promedioMs: api.llamadas ? redondear(api.sumaMs / api.llamadas) : 0,
            ultimaMs: api.ultimaMs,
            minimaMs: api.minimaMs,
            maximaMs: api.maximaMs,
            ultimoEstado: api.ultimoEstado,
            historial: [...api.historial].reverse()
        }))
        .sort((a, b) => b.llamadas - a.llamadas || a.ruta.localeCompare(b.ruta));

    const llamadas = lista.reduce((total, api) => total + api.llamadas, 0);
    const sumaMs = [...apis.values()].reduce((total, api) => total + api.sumaMs, 0);
    const maximaMs = lista.reduce((maxima, api) => Math.max(maxima, api.maximaMs), 0);

    return {
        resumen: {
            apis: lista.length,
            llamadas,
            promedioMs: llamadas ? redondear(sumaMs / llamadas) : 0,
            maximaMs: redondear(maximaMs)
        },
        apis: lista,
        historial: [...historial].reverse()
    };
}

function reiniciarMapaApis() {
    historial.length = 0;
    apis.clear();
}

module.exports = {
    registrarLlamadaApi,
    obtenerMapaApis,
    reiniciarMapaApis
};

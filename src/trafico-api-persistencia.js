// nicole estubo aqui: tráfico HTTP persistente por día (MongoDB)
const mongoose = require('mongoose');
const MuestraTraficoApi = require('./models/MuestraTraficoApi');
const { normalizarDia, diaLocalDesdeIso } = require('./fecha-historial');
function metricasProcesos() {
    return require('./metricas-procesos');
}

const TAMANO_LOTE = 100;
const INTERVALO_MS = 1500;
const LIMITE_REGISTROS_MAX = 200;
const LIMITE_AGREGADO_MAX = 80;

let buffer = [];
let temporizador = null;
let insertando = false;

function diaHoyLocal() {
    return diaLocalDesdeIso(new Date().toISOString()) || normalizarDia(new Date().toISOString().slice(0, 10));
}

function mongoListo() {
    return mongoose.connection?.readyState === 1;
}

function programarVolcado() {
    if (temporizador) return;
    temporizador = setTimeout(() => {
        temporizador = null;
        void volcarBuffer();
    }, INTERVALO_MS);
}

function encolarMuestraTrafico(registro) {
    if (!registro || !mongoListo()) return;

    const enIso = registro.en || new Date().toISOString();
    const dia = diaLocalDesdeIso(enIso);
    if (!dia) return;

    buffer.push({
        dia,
        en: new Date(enIso),
        metodo: registro.metodo,
        ruta: registro.ruta,
        estado: registro.estado,
        duracionMs: registro.duracionMs,
        operacion: registro.operacion ?? null,
        mensaje: registro.mensaje ?? null,
        codigoError: registro.codigoError ?? null
    });

    if (buffer.length >= TAMANO_LOTE) {
        void volcarBuffer();
    } else {
        programarVolcado();
    }
}

async function volcarBuffer() {
    if (insertando || !buffer.length || !mongoListo()) return;
    insertando = true;
    const lote = buffer.splice(0, buffer.length);
    try {
        await MuestraTraficoApi.insertMany(lote, { ordered: false });
    } catch (error) {
        console.error('❌ No se pudo persistir tráfico API:', error.message);
    } finally {
        insertando = false;
        if (buffer.length) void volcarBuffer();
    }
}

function esFalloHttp(estado) {
    return Number(estado) >= 400;
}

function agregarRegistrosTrafico(registros = [], limite = LIMITE_AGREGADO_MAX) {
    const { percentil95, motivoPorEstado, nombreTareaPorRuta, redondear } = metricasProcesos();
    const porApi = new Map();

    registros.forEach(item => {
        const clave = `${item.metodo} ${item.ruta}`;
        const actual = porApi.get(clave) || {
            metodo: item.metodo,
            ruta: item.ruta,
            tarea: nombreTareaPorRuta(item.metodo, item.ruta, item.operacion),
            total: 0,
            ok: 0,
            fallidas: 0,
            duraciones: [],
            ultimoEstado: null,
            ultimoEn: null,
            ultimoMensaje: null,
            ultimoCodigoError: null
        };
        actual.total += 1;
        if (esFalloHttp(item.estado)) actual.fallidas += 1;
        else actual.ok += 1;
        actual.duraciones.push(Number(item.duracionMs) || 0);
        const enMs = item.en instanceof Date ? item.en.getTime() : new Date(item.en).getTime();
        if (!actual.ultimoEn || enMs >= actual.ultimoEn) {
            actual.ultimoEn = enMs;
            actual.ultimoEstado = item.estado;
            actual.ultimoMensaje = item.mensaje || null;
            actual.ultimoCodigoError = item.codigoError || null;
        }
        porApi.set(clave, actual);
    });

    return [...porApi.values()]
        .map(item => {
            const p95 = percentil95(item.duraciones);
            return {
                metodo: item.metodo,
                ruta: item.ruta,
                api: `${item.metodo} ${item.ruta}`,
                tarea: item.tarea,
                total: item.total,
                ok: item.ok,
                fallidas: item.fallidas,
                ultimoEstado: item.ultimoEstado,
                ultimoMotivo: motivoPorEstado(
                    item.ultimoEstado,
                    item.ultimoMensaje,
                    item.ultimoCodigoError
                ),
                ultimoEn:
                    item.ultimoEn === null || item.ultimoEn === undefined
                        ? null
                        : new Date(item.ultimoEn).toISOString(),
                p95Ms: p95 === null ? null : redondear(p95, 0)
            };
        })
        .sort((a, b) => b.total - a.total)
        .slice(0, limite);
}

async function consultarTraficoDia(opciones = {}) {
    const { percentil95, motivoPorEstado, nombreTareaPorRuta, redondear } = metricasProcesos();
    const dia = normalizarDia(opciones.fecha) || diaHoyLocal();
    const pagina = Math.max(1, parseInt(opciones.pagina, 10) || 1);
    const porPagina = Math.min(Math.max(parseInt(opciones.porPagina, 10) || 50, 1), LIMITE_REGISTROS_MAX);
    const skip = (pagina - 1) * porPagina;

    await volcarBuffer();

    const filtro = { dia };
    if (opciones.desde && opciones.hasta) {
        filtro.en = {
            $gte: new Date(opciones.desde),
            $lte: new Date(opciones.hasta)
        };
    }
    const [totalRegistros, agregadoBruto, registros] = await Promise.all([
        MuestraTraficoApi.countDocuments(filtro),
        MuestraTraficoApi.aggregate([
            { $match: filtro },
            {
                $group: {
                    _id: { metodo: '$metodo', ruta: '$ruta' },
                    metodo: { $first: '$metodo' },
                    ruta: { $first: '$ruta' },
                    operacion: { $first: '$operacion' },
                    total: { $sum: 1 },
                    ok: {
                        $sum: {
                            $cond: [
                                {
                                    $and: [
                                        { $gte: ['$estado', 200] },
                                        { $lt: ['$estado', 400] }
                                    ]
                                },
                                1,
                                0
                            ]
                        }
                    },
                    fallidas: {
                        $sum: {
                            $cond: [{ $gte: ['$estado', 400] }, 1, 0]
                        }
                    },
                    duraciones: { $push: '$duracionMs' },
                    ultimoMuestra: {
                        $top: {
                            sortBy: { en: -1 },
                            output: {
                                en: '$en',
                                estado: '$estado',
                                mensaje: '$mensaje',
                                codigoError: '$codigoError'
                            }
                        }
                    }
                }
            },
            { $sort: { total: -1 } },
            { $limit: LIMITE_AGREGADO_MAX }
        ]),
        MuestraTraficoApi.find(filtro)
            .sort({ en: -1 })
            .skip(skip)
            .limit(porPagina)
            .lean()
    ]);

    const agregado = agregadoBruto.map(fila => {
        const duraciones = Array.isArray(fila.duraciones) ? fila.duraciones : [];
        const p95 = duraciones.length ? percentil95(duraciones) : null;
        const ultimo = fila.ultimoMuestra || {};
        const ultimoEn =
            ultimo.en instanceof Date ? ultimo.en.toISOString() : ultimo.en || null;
        const ultimoEstado = ultimo.estado ?? null;
        return {
            metodo: fila.metodo,
            ruta: fila.ruta,
            api: `${fila.metodo} ${fila.ruta}`,
            tarea: nombreTareaPorRuta(fila.metodo, fila.ruta, fila.operacion),
            total: fila.total,
            ok: fila.ok,
            fallidas: fila.fallidas,
            ultimoEn,
            ultimoEstado,
            ultimoMotivo: ultimoEstado
                ? motivoPorEstado(ultimoEstado, ultimo.mensaje, ultimo.codigoError)
                : null,
            p95Ms: p95 === null ? null : redondear(p95, 0)
        };
    });

    const totalPaginas = Math.max(1, Math.ceil(totalRegistros / porPagina));
    let ok = 0;
    let fallidas = 0;
    agregado.forEach(fila => {
        ok += fila.ok;
        fallidas += fila.fallidas;
    });

    return {
        dia,
        totalRegistros,
        pagina,
        porPagina,
        totalPaginas,
        resumen: {
            total: totalRegistros,
            ok,
            fallidas,
            apisDistintas: agregado.length
        },
        agregado,
        registros: registros.map(item => ({
            en: item.en instanceof Date ? item.en.toISOString() : item.en,
            metodo: item.metodo,
            ruta: item.ruta,
            estado: item.estado,
            duracionMs: item.duracionMs,
            operacion: item.operacion,
            motivo: motivoPorEstado(item.estado, item.mensaje, item.codigoError),
            mensaje: item.mensaje,
            tarea: nombreTareaPorRuta(item.metodo, item.ruta, item.operacion)
        })),
        generadoEn: new Date().toISOString()
    };
}

async function consultarFallosDia(fecha, opciones = {}) {
    const limite =
        typeof opciones === 'number'
            ? opciones
            : Math.min(Math.max(opciones.limite ?? 40, 1), 100);
    const { desde, hasta } = typeof opciones === 'object' ? opciones : {};
    const { motivoPorEstado, nombreTareaPorRuta, accionSugeridaPorEstado } = metricasProcesos();
    const dia = normalizarDia(fecha) || diaHoyLocal();
    await volcarBuffer();

    const filtro = {
        dia,
        estado: { $gte: 400 }
    };
    if (desde && hasta) {
        filtro.en = {
            $gte: new Date(desde),
            $lte: new Date(hasta)
        };
    }

    const docs = await MuestraTraficoApi.find(filtro)
        .sort({ en: -1 })
        .limit(limite)
        .lean();

    const recientes = docs.map(item => {
        const estado = Number(item.estado) || 0;
        const tecnico = estado >= 500;
        return {
            en: item.en instanceof Date ? item.en.toISOString() : item.en,
            metodo: item.metodo,
            ruta: item.ruta,
            estado,
            duracionMs: item.duracionMs,
            operacion: item.operacion,
            tarea: nombreTareaPorRuta(item.metodo, item.ruta, item.operacion),
            motivo: motivoPorEstado(estado, item.mensaje, item.codigoError),
            mensaje: item.mensaje || null,
            codigoError: item.codigoError || null,
            tecnico,
            tipo: tecnico ? 'Error técnico' : 'Fallo HTTP esperado / de negocio',
            accion: accionSugeridaPorEstado(estado)
        };
    });

    const porMotivo = {};
    const porApi = {};
    recientes.forEach(falla => {
        porMotivo[falla.motivo] = (porMotivo[falla.motivo] || 0) + 1;
        const claveApi = `${falla.metodo} ${falla.ruta}`;
        porApi[claveApi] = (porApi[claveApi] || 0) + 1;
    });

    return {
        total: recientes.length,
        porMotivo: Object.entries(porMotivo)
            .map(([motivo, cantidad]) => ({ motivo, cantidad }))
            .sort((a, b) => b.cantidad - a.cantidad),
        porApi: Object.entries(porApi)
            .map(([api, cantidad]) => ({ api, cantidad }))
            .sort((a, b) => b.cantidad - a.cantidad),
        recientes
    };
}

module.exports = {
    encolarMuestraTrafico,
    volcarBuffer,
    consultarTraficoDia,
    consultarFallosDia,
    agregarRegistrosTrafico,
    diaHoyLocal
};
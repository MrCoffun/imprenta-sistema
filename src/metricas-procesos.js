// nicole estubo aqui
const fs = require('fs');
const path = require('path');
const { filtrarPorRangoFecha } = require('./fecha-historial');
const os = require('os');

const VENTANA_MS = 5 * 60 * 1000;
const MINIMO_OBSERVACIONES = 20;
const LIMITE_MUESTRAS = 25000;
const LIMITE_EVENTOS = 200;
const ARCHIVO_EVENTOS = path.join(__dirname, '..', 'data', 'eventos-procesos.json');

const muestras = [];
const eventos = [];

const OPERACIONES = {
    'M-02': {
        codigo: 'M-02',
        nombre: 'Registro de cotizaciones',
        unidad: 's',
        tipo: 'latencia'
    },
    'M-03': {
        codigo: 'M-03',
        nombre: 'Aprobación y generación de OT',
        unidad: 's',
        tipo: 'latencia'
    },
    'M-04': {
        codigo: 'M-04',
        nombre: 'Consulta de listado y detalle de OT',
        unidad: 's',
        tipo: 'latencia'
    },
    'M-05': {
        codigo: 'M-05',
        nombre: 'Actualización de estado de OT',
        unidad: 's',
        tipo: 'latencia'
    },
    'M-06': {
        codigo: 'M-06',
        nombre: 'Peticiones HTTP fallidas',
        unidad: '%',
        tipo: 'tasa'
    },
    'M-07': {
        codigo: 'M-07',
        nombre: 'Errores técnicos',
        unidad: '%',
        tipo: 'tasa'
    },
    'M-10': {
        codigo: 'M-10',
        nombre: 'Identificadores de OT duplicados',
        unidad: 'cantidad',
        tipo: 'integridad'
    },
    'M-11': {
        codigo: 'M-11',
        nombre: 'Coincidencia estado e historial de OT',
        unidad: '%',
        tipo: 'integridad'
    },
    'M-12': {
        codigo: 'M-12',
        nombre: 'Operaciones completadas',
        unidad: 'ops/min',
        tipo: 'conteo'
    }
};

function redondear(valor, decimales = 2) {
    const factor = 10 ** decimales;
    return Math.round(Number(valor) * factor) / factor;
}

function normalizarRuta(ruta) {
    return String(ruta || '').split('?')[0]
        .split('/')
        .map(segmento => {
            if (/^\d+$/.test(segmento) || /^[a-f0-9]{24}$/i.test(segmento)) {
                return ':id';
            }
            return segmento;
        })
        .join('/') || '/';
}

function clasificarOperacion(metodo, ruta) {
    const metodoNormal = String(metodo || 'GET').toUpperCase();
    const rutaNormal = normalizarRuta(ruta);

    if (metodoNormal === 'POST' && rutaNormal === '/api/cotizaciones') {
        return 'M-02';
    }

    if (metodoNormal === 'PATCH' && /^\/api\/cotizaciones\/:id\/aprobar$/.test(rutaNormal)) {
        return 'M-03';
    }

    if (
        metodoNormal === 'GET' &&
        (
            rutaNormal === '/api/ordenes-trabajo' ||
            rutaNormal === '/api/ordenes-trabajo/:id'
        )
    ) {
        return 'M-04';
    }

    if (metodoNormal === 'PATCH' && /^\/api\/ordenes-trabajo\/:id\/estado$/.test(rutaNormal)) {
        return 'M-05';
    }

    return null;
}

function esRutaDeMonitoreo(ruta) {
    const rutaNormal = normalizarRuta(ruta);
    return rutaNormal.startsWith('/api/procesos/');
}

function esFalloHttp(estado) {
    return Number(estado) >= 400;
}

function esErrorTecnico(estado) {
    return Number(estado) >= 500;
}

function motivoPorEstado(estado, mensaje = null, codigoError = null) {
    const codigo = Number(estado) || 0;
    if (codigo === 400) return 'Solicitud inválida o validación rechazada';
    if (codigo === 401) return 'Sesión ausente o no válida';
    if (codigo === 403) {
        if (codigoError === 'CSRF_INVALIDO') return 'Token CSRF inválido';
        if (mensaje && /csrf/i.test(mensaje)) return 'Token CSRF inválido';
        if (mensaje && /permisos/i.test(mensaje)) return 'Rol sin permiso para esta acción';
        return 'Sin permiso o token CSRF inválido';
    }
    if (codigo === 404) return 'Recurso no encontrado';
    if (codigo === 409) return 'Conflicto con el estado actual';
    if (codigo === 429) return 'Demasiadas solicitudes';
    if (codigo >= 500) return 'Error técnico del servidor';
    if (codigo >= 400) return `Fallo HTTP ${codigo}`;
    return 'Respuesta correcta';
}

function nombreTareaPorRuta(metodo, ruta, operacion) {
    if (operacion && OPERACIONES[operacion]) {
        return OPERACIONES[operacion].nombre;
    }

    const metodoNormal = String(metodo || 'GET').toUpperCase();
    const rutaNormal = normalizarRuta(ruta);

    if (rutaNormal === '/api/sesion') return 'Estado de sesión (arranque)';
    if (rutaNormal === '/api/perfil') return 'Consulta de perfil / sesión';
    if (rutaNormal === '/api/usuarios') return 'Gestión / listado de usuarios';
    if (rutaNormal === '/api/dashboard') return 'Dashboard';
    if (rutaNormal === '/api/clientes') return 'Consulta de clientes';
    if (rutaNormal === '/api/tarifas') return 'Consulta de tarifas';
    if (rutaNormal === '/api/cotizaciones') return 'Consulta de cotizaciones';
    if (rutaNormal === '/api/cotizaciones/pendientes-aprobacion') {
        return 'Cotizaciones pendientes de aprobación';
    }
    if (rutaNormal === '/api/cotizaciones/diseno-pendientes') {
        return 'Cotizaciones pendientes de diseño';
    }
    if (rutaNormal === '/api/cotizaciones/pendientes-disenador') {
        return 'Pendientes del diseñador';
    }
    if (rutaNormal === '/api/cotizaciones/historial/aprobadas') {
        return 'Historial de cotizaciones aprobadas';
    }
    if (rutaNormal === '/api/cotizaciones/historial/rechazadas') {
        return 'Historial de cotizaciones rechazadas';
    }
    if (rutaNormal === '/api/ordenes-trabajo') return 'Consulta de órdenes de trabajo';
    if (rutaNormal === '/api/csrf-token') return 'Token CSRF';
    if (metodoNormal === 'POST' && rutaNormal === '/api/cotizaciones') {
        return 'Registro de cotizaciones';
    }
    if (metodoNormal === 'PATCH' && /^\/api\/cotizaciones\/:id\/aprobar$/.test(rutaNormal)) {
        return 'Aprobación y generación de OT';
    }
    if (metodoNormal === 'PATCH' && /^\/api\/ordenes-trabajo\/:id\/estado$/.test(rutaNormal)) {
        return 'Actualización de estado de OT';
    }
    if (rutaNormal === '/api/login' || rutaNormal.endsWith('/login')) {
        return 'Inicio de sesión';
    }

    return `${metodoNormal} ${rutaNormal}`;
}

function resumenTraficoApis(limite = 40, lista = muestras) {
    const porApi = new Map();

    lista.forEach(muestra => {
        if (esRutaDeMonitoreo(muestra.ruta)) return;
        const clave = `${muestra.metodo} ${muestra.ruta}`;
        const actual = porApi.get(clave) || {
            metodo: muestra.metodo,
            ruta: muestra.ruta,
            tarea: nombreTareaPorRuta(muestra.metodo, muestra.ruta, muestra.operacion),
            total: 0,
            ok: 0,
            fallidas: 0,
            duraciones: [],
            ultimoEstado: null,
            ultimoEn: null
        };
        actual.total += 1;
        if (esFalloHttp(muestra.estado)) actual.fallidas += 1;
        else actual.ok += 1;
        actual.duraciones.push(muestra.duracionMs);
        if (!actual.ultimoEn || muestra.enMs >= actual.ultimoEn) {
            actual.ultimoEn = muestra.enMs;
            actual.ultimoEstado = muestra.estado;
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
                ultimoMotivo: motivoPorEstado(item.ultimoEstado),
                ultimoEn:
                    item.ultimoEn === null || item.ultimoEn === undefined
                        ? null
                        : new Date(item.ultimoEn).toISOString(),
                p95Ms: p95 === null ? null : redondear(p95, 0),
                promedioMs: item.duraciones.length
                    ? redondear(
                        item.duraciones.reduce((suma, valor) => suma + valor, 0) / item.duraciones.length,
                        0
                    )
                    : null
            };
        })
        .sort((a, b) => b.total - a.total)
        .slice(0, limite);
}

function accionSugeridaPorEstado(estado) {
    const codigo = Number(estado) || 0;
    if (codigo === 401) {
        return 'Vuelve a iniciar sesión. Si ocurrió en una prueba, confirma que se reutiliza la cookie de la sesión activa.';
    }
    if (codigo === 403) {
        return 'Revisa el rol del usuario o el token CSRF de la solicitud.';
    }
    if (codigo === 400) {
        return 'Revisa los datos enviados: faltan campos o no cumplen la validación.';
    }
    if (codigo === 404) {
        return 'Confirma que el recurso existe y que el identificador es correcto.';
    }
    if (codigo === 429) {
        return 'Espera unos minutos o reduce la intensidad de la prueba.';
    }
    if (codigo >= 500) {
        return 'Revisa los registros del servidor; es un fallo interno inesperado.';
    }
    return 'Revisa la respuesta de la API y el estado HTTP.';
}

function causaLentitud(duracionMs) {
    const segundos = redondear(duracionMs / 1000, 3);
    if (segundos >= 3) {
        return `Duró ${segundos} s. Superó el umbral ERROR (≥ 3 s).`;
    }
    if (segundos >= 2) {
        return `Duró ${segundos} s. Entró en WARNING (desde 2 s y menor a 3 s).`;
    }
    return `Duró ${segundos} s. Dentro del umbral INFO (< 2 s).`;
}

function peticionesEnElMismoSegundo(muestra) {
    const segundo = String(muestra.en || '').slice(0, 19);
    return muestras.filter(otra => String(otra.en || '').slice(0, 19) === segundo).length;
}

function detalleApisFallidas(limite = 30, lista = muestras) {
    let prueba = null;
    try {
        const { obtenerEstadoPrueba } = require('./pruebas-carga');
        const estado = obtenerEstadoPrueba();
        if (estado?.estado === 'corriendo' || estado?.estado === 'terminada' || estado?.estado === 'cancelada') {
            prueba = {
                estado: estado.estado,
                escenario: estado.escenario,
                vus: estado.vus
            };
        }
    } catch {
        // La prueba de carga es opcional para enriquecer el detalle.
    }

    const fallidas = lista
        .filter(muestra => esFalloHttp(muestra.estado))
        .slice(-limite)
        .reverse()
        .map(muestra => {
            const motivo = motivoPorEstado(muestra.estado, muestra.mensaje, muestra.codigoError);
            const tecnico = esErrorTecnico(muestra.estado);
            return {
                en: muestra.en,
                metodo: muestra.metodo,
                ruta: muestra.ruta,
                estado: muestra.estado,
                duracionMs: muestra.duracionMs,
                operacion: muestra.operacion,
                tarea: nombreTareaPorRuta(muestra.metodo, muestra.ruta, muestra.operacion),
                motivo,
                mensaje: muestra.mensaje || null,
                codigoError: muestra.codigoError || null,
                tecnico,
                tipo: tecnico ? 'Error técnico' : 'Fallo HTTP esperado / de negocio',
                accion: accionSugeridaPorEstado(muestra.estado),
                contextoPrueba: prueba,
                peticionesMismoSegundo: peticionesEnElMismoSegundo(muestra)
            };
        });

    const porMotivo = {};
    const porApi = {};
    fallidas.forEach(falla => {
        porMotivo[falla.motivo] = (porMotivo[falla.motivo] || 0) + 1;
        const claveApi = `${falla.metodo} ${falla.ruta}`;
        porApi[claveApi] = (porApi[claveApi] || 0) + 1;
    });

    return {
        total: fallidas.length,
        porMotivo: Object.entries(porMotivo)
            .map(([motivo, cantidad]) => ({ motivo, cantidad }))
            .sort((a, b) => b.cantidad - a.cantidad),
        porApi: Object.entries(porApi)
            .map(([api, cantidad]) => ({ api, cantidad }))
            .sort((a, b) => b.cantidad - a.cantidad),
        recientes: fallidas
    };
}

function detalleApisLentas(limite = 30, lista = muestras) {
    return lista
        .filter(muestra => muestra.duracionMs >= 2000)
        .slice(-limite)
        .reverse()
        .map(muestra => ({
            en: muestra.en,
            metodo: muestra.metodo,
            ruta: muestra.ruta,
            estado: muestra.estado,
            duracionMs: muestra.duracionMs,
            operacion: muestra.operacion,
            tarea: nombreTareaPorRuta(muestra.metodo, muestra.ruta, muestra.operacion),
            nivel: nivelLatencia(muestra.duracionMs / 1000),
            causa: causaLentitud(muestra.duracionMs),
            peticionesMismoSegundo: peticionesEnElMismoSegundo(muestra)
        }));
}

const UMBRAL_LENTITUD_ERROR_MS = 3000;

function enriquecerFallosConLentitud(fallos, lentas, trafico, contextoPrueba = null) {
    const base = fallos || { total: 0, porMotivo: [], porApi: [], recientes: [] };
    const sinteticos = [];

    for (const item of lentas || []) {
        if (Number(item.duracionMs) < 2000) continue;
        sinteticos.push({
            en: item.en,
            metodo: item.metodo,
            ruta: item.ruta,
            estado: item.estado ?? 200,
            duracionMs: item.duracionMs,
            operacion: item.operacion,
            tarea: item.tarea || nombreTareaPorRuta(item.metodo, item.ruta, item.operacion),
            motivo: item.causa || causaLentitud(item.duracionMs),
            mensaje:
                item.estado >= 200 && item.estado < 400
                    ? 'HTTP OK; la prueba falló por lentitud (p95 o umbral ≥ 2 s).'
                    : (item.mensaje || null),
            tecnico: false,
            tipo:
                Number(item.duracionMs) >= UMBRAL_LENTITUD_ERROR_MS
                    ? 'Lentitud ERROR'
                    : 'Lentitud WARNING',
            accion: 'Revise consultas, índices y carga concurrente (k6).',
            contextoPrueba: contextoPrueba,
            peticionesMismoSegundo: item.peticionesMismoSegundo || 1
        });
    }

    const recientes = [...sinteticos, ...(base.recientes || [])]
        .sort((a, b) => new Date(b.en).getTime() - new Date(a.en).getTime())
        .slice(0, 40);

    const porMotivo = {};
    const porApi = {};
    recientes.forEach(falla => {
        porMotivo[falla.motivo] = (porMotivo[falla.motivo] || 0) + 1;
        const claveApi = `${falla.metodo} ${falla.ruta}`;
        porApi[claveApi] = (porApi[claveApi] || 0) + 1;
    });

    for (const fila of trafico || []) {
        if (fila.p95Ms == null || fila.p95Ms < UMBRAL_LENTITUD_ERROR_MS) continue;
        const clave = fila.api || `${fila.metodo} ${fila.ruta}`;
        const motivo = `p95 ${fila.p95Ms} ms (agregado ventana)`;
        porApi[clave] = (porApi[clave] || 0) + Math.max(fila.total || 1, 1);
        if (!porMotivo[motivo]) {
            porMotivo[motivo] = 0;
        }
        porMotivo[motivo] += 1;
    }

    return {
        total: recientes.length,
        httpFallidos: base.recientes?.length || 0,
        lentasIncluidas: sinteticos.length,
        porMotivo: Object.entries(porMotivo)
            .map(([motivo, cantidad]) => ({ motivo, cantidad }))
            .sort((a, b) => b.cantidad - a.cantidad),
        porApi: Object.entries(porApi)
            .map(([api, cantidad]) => ({ api, cantidad }))
            .sort((a, b) => b.cantidad - a.cantidad),
        recientes
    };
}

function serieLatencias(codigo, limite = 24) {
    // Incluye 2xx y 4xx: las pruebas de escritura controlada responden 400/404
    // y aun así deben verse en el gráfico de esa operación.
    return muestras
        .filter(muestra =>
            muestra.operacion === codigo &&
            muestra.estado > 0 &&
            muestra.estado < 500
        )
        .slice(-limite)
        .map(muestra => ({
            en: muestra.en,
            valor: redondear(muestra.duracionMs / 1000, 3),
            estado: muestra.estado,
            motivo: muestra.estado >= 400
                ? `Respuesta ${muestra.estado} (ruta ejercitada; no es éxito de negocio)`
                : null
        }));
}

function percentil95(valores) {
    if (!valores.length) return null;
    const ordenados = [...valores].sort((a, b) => a - b);
    const indice = Math.ceil(0.95 * ordenados.length) - 1;
    return ordenados[Math.max(0, indice)];
}

function nivelLatencia(segundos) {
    if (segundos === null || Number.isNaN(segundos)) return null;
    if (segundos < 2) return 'INFO';
    if (segundos < 3) return 'WARNING';
    return 'ERROR';
}

function nivelTasa(porcentaje) {
    if (porcentaje === null || Number.isNaN(porcentaje)) return null;
    if (porcentaje < 2) return 'INFO';
    if (porcentaje < 5) return 'WARNING';
    return 'ERROR';
}

function nivelRecurso(porcentaje) {
    if (porcentaje === null || Number.isNaN(porcentaje)) return null;
    if (porcentaje < 70) return 'INFO';
    if (porcentaje < 85) return 'WARNING';
    return 'ERROR';
}

function nivelDuplicados(cantidad) {
    if (cantidad === null || Number.isNaN(cantidad)) return null;
    if (cantidad === 0) return 'INFO';
    return 'ERROR';
}

function nivelCoincidencia(porcentaje) {
    if (porcentaje === null || Number.isNaN(porcentaje)) return null;
    if (porcentaje >= 100) return 'INFO';
    if (porcentaje >= 99) return 'WARNING';
    return 'ERROR';
}

/** Reglas M-06 / latencia: solo últimos 5 min (no borra el histórico en memoria). */
function muestrasEnVentana(ahora = Date.now()) {
    const limite = ahora - VENTANA_MS;
    return muestras.filter(muestra => muestra.enMs >= limite);
}

function limpiarMuestrasAntiguas(ahora = Date.now()) {
    // Compatibilidad: ya no elimina muestras; las alertas usan muestrasEnVentana().
    void ahora;
}

function describirActividadEn(enMs = Date.now(), ventanaMs = 6000) {
    const desde = enMs - ventanaMs;
    const hasta = enMs + 1000;
    const relevantes = muestras.filter(muestra =>
        muestra.enMs >= desde && muestra.enMs <= hasta
    );
    const partes = [];

    try {
        const { obtenerEstadoPrueba } = require('./pruebas-carga');
        const estado = obtenerEstadoPrueba();
        if (estado?.estado === 'corriendo') {
            partes.push(
                `Prueba de carga: ${estado.escenario} (${estado.vus} usuarios)`
            );
        }
    } catch {
        // La prueba de carga es opcional para describir el pico.
    }

    if (!relevantes.length) {
        partes.push(
            partes.length
                ? 'sin actividad de cotizaciones/OT (no es un error)'
                : 'Variación normal de CPU (no es un error): el servidor no estaba atendiendo cotizaciones ni órdenes en ese momento'
        );
        return partes.join(' · ');
    }

    const porRuta = new Map();
    relevantes.forEach(muestra => {
        const clave = `${muestra.metodo} ${muestra.ruta}`;
        porRuta.set(clave, (porRuta.get(clave) || 0) + 1);
    });

    const top = [...porRuta.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([ruta, cantidad]) => `${ruta} ×${cantidad}`);

    partes.push(`${relevantes.length} APIs: ${top.join(', ')}`);
    return partes.join(' · ');
}

function registrarMuestra(muestra) {
    if (esRutaDeMonitoreo(muestra.ruta)) return null;

    const registro = {
        en: new Date().toISOString(),
        enMs: Date.now(),
        metodo: String(muestra.metodo || 'GET').toUpperCase(),
        ruta: normalizarRuta(muestra.ruta),
        estado: Number(muestra.estado) || 0,
        duracionMs: redondear(muestra.duracionMs, 1),
        operacion: clasificarOperacion(muestra.metodo, muestra.ruta),
        mensaje: typeof muestra.mensaje === 'string' && muestra.mensaje.trim()
            ? muestra.mensaje.trim().slice(0, 300)
            : null,
        codigoError: typeof muestra.codigoError === 'string' && muestra.codigoError.trim()
            ? muestra.codigoError.trim().slice(0, 80)
            : null
    };

    muestras.push(registro);
    if (muestras.length > LIMITE_MUESTRAS) {
        muestras.splice(0, muestras.length - LIMITE_MUESTRAS);
    }

    try {
        const { encolarMuestraTrafico } = require('./trafico-api-persistencia');
        encolarMuestraTrafico(registro);
    } catch {
        // La persistencia en MongoDB es opcional si el módulo no está cargado.
    }

    return registro;
}

function metricasLatencia(codigo, ahora = Date.now()) {
    const ventana = muestrasEnVentana(ahora);
    const todas = ventana.filter(muestra =>
        muestra.operacion === codigo &&
        muestra.estado > 0 &&
        muestra.estado < 500
    );
    const exitosas = todas.filter(muestra =>
        muestra.estado >= 200 && muestra.estado < 400
    );
    // Preferir p95 de éxitos; si solo hubo validaciones 4xx (prueba de carga), usar esas.
    const base = exitosas.length ? exitosas : todas;
    const observaciones = todas.length;
    const valoresSegundos = base.map(muestra => muestra.duracionMs / 1000);
    const p95 = valoresSegundos.length ? redondear(percentil95(valoresSegundos), 3) : null;
    const insuficiente = observaciones < MINIMO_OBSERVACIONES;

    return {
        ...OPERACIONES[codigo],
        valor: p95,
        observaciones,
        exitosas: exitosas.length,
        insuficiente,
        nivel: insuficiente ? 'INSUFICIENTE' : nivelLatencia(p95),
        detalle: insuficiente
            ? `Se necesitan ${MINIMO_OBSERVACIONES} observaciones. Hay ${observaciones}.`
            : (exitosas.length
                ? `p95 de éxitos en los últimos 5 minutos (${exitosas.length} ok / ${observaciones} total)`
                : `p95 de la ruta bajo prueba (${observaciones} respuestas 4xx de validación; no creó datos)`)
    };
}

function metricasTasa(codigo, predicado, ahora = Date.now()) {
    const ventana = muestrasEnVentana(ahora);
    const totales = ventana.length;
    const fallidas = ventana.filter(predicado).length;
    const porcentaje = totales ? redondear((fallidas / totales) * 100, 2) : null;
    const insuficiente = totales < MINIMO_OBSERVACIONES;

    return {
        ...OPERACIONES[codigo],
        valor: porcentaje,
        observaciones: totales,
        fallidas,
        insuficiente,
        nivel: insuficiente ? 'INSUFICIENTE' : nivelTasa(porcentaje),
        detalle: insuficiente
            ? `Se necesitan ${MINIMO_OBSERVACIONES} peticiones. Hay ${totales}.`
            : `${fallidas} de ${totales} en los últimos 5 minutos`
    };
}

function metricasOperacionesCompletadas(ahora = Date.now()) {
    const desde = ahora - 60 * 1000;
    const completadas = muestras.filter(muestra =>
        muestra.enMs >= desde &&
        ['M-02', 'M-03', 'M-05'].includes(muestra.operacion) &&
        muestra.estado >= 200 &&
        muestra.estado < 400
    ).length;

    return {
        ...OPERACIONES['M-12'],
        valor: completadas,
        observaciones: completadas,
        insuficiente: false,
        nivel: 'INFO',
        detalle: 'Conteo del último minuto. El aviso por baja demanda requiere línea base.'
    };
}

function recursosLocales(mapaCpu, mapaRecursos) {
    const memoria = process.memoryUsage();
    const total = os.totalmem();
    const memoriaMb = redondear(memoria.rss / (1024 * 1024), 1);
    const memoriaPorcentaje = total
        ? redondear((memoria.rss / total) * 100, 2)
        : null;
    const sistema = mapaRecursos?.sistema || {};
    const proceso = mapaRecursos?.proceso || {};

    return {
        cpuProceso: mapaCpu?.resumen?.usoProceso ?? proceso.cpu ?? null,
        cpuSistema: mapaCpu?.resumen?.usoSistema ?? sistema.cpu ?? null,
        memoriaMb,
        memoriaPorcentaje,
        nivelCpu: (mapaCpu?.resumen?.usoProceso ?? proceso.cpu) === null
            ? 'INSUFICIENTE'
            : nivelRecurso(mapaCpu?.resumen?.usoProceso ?? proceso.cpu),
        nivelMemoria: sistema.memoriaPorcentaje === null || sistema.memoriaPorcentaje === undefined
            ? 'INSUFICIENTE'
            : nivelRecurso(sistema.memoriaPorcentaje),
        detalle: 'Medición local de esta máquina. No representa Azure App Service.',
        detalleIO: mapaRecursos?.detalleIO || '',
        historialCpu: Array.isArray(mapaCpu?.historial) ? mapaCpu.historial.slice(0, 40) : [],
        historialRecursos: Array.isArray(mapaRecursos?.historial) ? mapaRecursos.historial.slice(0, 40) : [],
        tabla: [
            {
                nombre: sistema.nombre || 'Sistema',
                estado: sistema.estado || 'Activo',
                cpu: sistema.cpu,
                memoriaPorcentaje: sistema.memoriaPorcentaje,
                memoriaMb: sistema.memoriaMb,
                discoMBs: sistema.discoMBs,
                redMbps: sistema.redMbps,
                extra: sistema.discoEspacio
                    ? `Disco ${sistema.discoEspacio.ruta}: ${sistema.discoEspacio.usadaGb}/${sistema.discoEspacio.totalGb} GB`
                    : ''
            },
            {
                nombre: proceso.nombre || 'Proceso del sistema (Node)',
                estado: proceso.estado || 'Activo',
                cpu: proceso.cpu,
                memoriaPorcentaje: proceso.memoriaPorcentaje,
                memoriaMb: proceso.memoriaMb,
                discoMBs: null,
                redMbps: null,
                extra: proceso.nota || ''
            }
        ]
    };
}

async function verificarIntegridad(OrdenTrabajo, LogOT) {
    const [duplicadosId, duplicadosCodigo, ordenes] = await Promise.all([
        OrdenTrabajo.aggregate([
            { $group: { _id: '$id_ot', total: { $sum: 1 } } },
            { $match: { total: { $gt: 1 } } }
        ]),
        OrdenTrabajo.aggregate([
            { $group: { _id: '$codigo_ot', total: { $sum: 1 } } },
            { $match: { total: { $gt: 1 } } }
        ]),
        OrdenTrabajo.find().select('id_ot estado -_id').lean()
    ]);

    const cantidadDuplicados = duplicadosId.length + duplicadosCodigo.length;
    const ids = ordenes.map(orden => orden.id_ot);
    let coincidentes = 0;
    let verificadas = 0;

    if (ids.length) {
        const logs = await LogOT.aggregate([
            { $match: { id_ot: { $in: ids } } },
            { $sort: { id_logs: -1 } },
            {
                $group: {
                    _id: '$id_ot',
                    estado_nuevo: { $first: '$estado_nuevo' }
                }
            }
        ]);

        const ultimoPorOt = new Map(
            logs.map(log => [log._id, log.estado_nuevo])
        );

        ordenes.forEach(orden => {
            verificadas += 1;
            const estadoHistorial = ultimoPorOt.get(orden.id_ot);
            if (estadoHistorial && estadoHistorial === orden.estado) {
                coincidentes += 1;
            }
        });
    }

    const coincidencia = verificadas
        ? redondear((coincidentes / verificadas) * 100, 2)
        : null;

    return {
        duplicados: {
            ...OPERACIONES['M-10'],
            valor: cantidadDuplicados,
            observaciones: cantidadDuplicados,
            insuficiente: false,
            nivel: nivelDuplicados(cantidadDuplicados),
            detalle: cantidadDuplicados
                ? `${duplicadosId.length} por id_ot y ${duplicadosCodigo.length} por codigo_ot`
                : 'Sin duplicados almacenados'
        },
        coincidencia: {
            ...OPERACIONES['M-11'],
            valor: coincidencia,
            observaciones: verificadas,
            coincidentes,
            insuficiente: verificadas === 0,
            nivel: verificadas === 0 ? 'INSUFICIENTE' : nivelCoincidencia(coincidencia),
            detalle: verificadas === 0
                ? 'Sin OT para verificar. No se informa 100 % sin datos.'
                : `${coincidentes} de ${verificadas} OT coinciden con su último historial`
        }
    };
}

function cargarEventos() {
    try {
        if (!fs.existsSync(ARCHIVO_EVENTOS)) return;
        const contenido = JSON.parse(fs.readFileSync(ARCHIVO_EVENTOS, 'utf8'));
        if (Array.isArray(contenido)) {
            eventos.splice(0, eventos.length, ...contenido.slice(0, LIMITE_EVENTOS));
        }
    } catch (error) {
        console.error('❌ No se pudo leer el historial de eventos:', error.message);
    }
}

function guardarEventos() {
    try {
        const carpeta = path.dirname(ARCHIVO_EVENTOS);
        if (!fs.existsSync(carpeta)) {
            fs.mkdirSync(carpeta, { recursive: true });
        }
        fs.writeFileSync(
            ARCHIVO_EVENTOS,
            JSON.stringify(eventos.slice(0, LIMITE_EVENTOS), null, 2),
            'utf8'
        );
    } catch (error) {
        console.error('❌ No se pudo guardar el historial de eventos:', error.message);
    }
}

function resumenApisDeFallos(predicado, limite = 3, lista = muestras) {
    const conteo = new Map();
    lista.filter(predicado).forEach(muestra => {
        if (esRutaDeMonitoreo(muestra.ruta)) return;
        const clave = `${muestra.metodo} ${muestra.ruta}`;
        const actual = conteo.get(clave) || {
            api: clave,
            tarea: nombreTareaPorRuta(muestra.metodo, muestra.ruta, muestra.operacion),
            cantidad: 0,
            ultimoEstado: muestra.estado
        };
        actual.cantidad += 1;
        actual.ultimoEstado = muestra.estado;
        conteo.set(clave, actual);
    });

    return [...conteo.values()]
        .sort((a, b) => b.cantidad - a.cantidad)
        .slice(0, limite);
}

function enriquecerDetalleEvento(metrica, apis = []) {
    const base = metrica.detalle || '';
    if (!apis.length) return base;
    const textoApis = apis
        .map(item => `${item.api} ×${item.cantidad} (${item.ultimoEstado})`)
        .join(' · ');
    return `${base}. APIs: ${textoApis}`;
}

function registrarEvento(metrica, extras = {}) {
    if (!metrica || !['WARNING', 'ERROR'].includes(metrica.nivel)) return;

    const apis = Array.isArray(extras.apis) ? extras.apis : [];
    const detalle = enriquecerDetalleEvento(metrica, apis);
    const firmaApis = apis.map(item => `${item.api}:${item.cantidad}`).join('|');

    const ultimo = eventos.find(evento => evento.codigo === metrica.codigo);
    if (
        ultimo &&
        ultimo.nivel === metrica.nivel &&
        ultimo.valor === metrica.valor &&
        (ultimo.firmaApis || '') === firmaApis
    ) {
        return;
    }

    eventos.unshift({
        en: new Date().toISOString(),
        codigo: metrica.codigo,
        nombre: metrica.nombre,
        nivel: metrica.nivel,
        valor: metrica.valor,
        unidad: metrica.unidad,
        detalle,
        apis,
        firmaApis
    });

    if (eventos.length > LIMITE_EVENTOS) {
        eventos.length = LIMITE_EVENTOS;
    }

    guardarEventos();
}

async function obtenerMetricasProcesos({ OrdenTrabajo, LogOT, mapaCpu, mapaRecursos }) {
    const latencias = ['M-02', 'M-03', 'M-04', 'M-05'].map(codigo =>
        metricasLatencia(codigo)
    );
    const httpFallidas = metricasTasa('M-06', muestra => esFalloHttp(muestra.estado));
    const erroresTecnicos = metricasTasa('M-07', muestra => esErrorTecnico(muestra.estado));
    const operaciones = metricasOperacionesCompletadas();
    const integridad = await verificarIntegridad(OrdenTrabajo, LogOT);
    const recursos = recursosLocales(mapaCpu, mapaRecursos);

    const ventanaAlertas = muestrasEnVentana();
    const apisFallidasHttp = resumenApisDeFallos(
        muestra => esFalloHttp(muestra.estado),
        3,
        ventanaAlertas
    );
    const apisFallidasTecnicas = resumenApisDeFallos(
        muestra => esErrorTecnico(muestra.estado),
        3,
        ventanaAlertas
    );

    latencias.forEach(metrica => registrarEvento(metrica));
    registrarEvento(httpFallidas, { apis: apisFallidasHttp });
    registrarEvento(erroresTecnicos, { apis: apisFallidasTecnicas });
    registrarEvento(integridad.duplicados);
    registrarEvento(integridad.coincidencia);

    let fallos = detalleApisFallidas();
    let lentas = detalleApisLentas();
    let trafico = resumenTraficoApis();
    let totalTrafico = muestras.filter(muestra => !esRutaDeMonitoreo(muestra.ruta)).length;
    let fallidasTrafico = muestras.filter(muestra =>
        !esRutaDeMonitoreo(muestra.ruta) && esFalloHttp(muestra.estado)
    ).length;
    let okTrafico = Math.max(0, totalTrafico - fallidasTrafico);
    let traficoFuente = 'sesion';

    let ventanaPrueba = null;
    try {
        const { obtenerVentanaUltimaPrueba } = require('./pruebas-carga');
        ventanaPrueba = obtenerVentanaUltimaPrueba();
    } catch {
        ventanaPrueba = null;
    }

    try {
        const { consultarTraficoDia, consultarFallosDia } = require('./trafico-api-persistencia');
        const opcionesConsulta = { porPagina: 50, pagina: 1 };
        if (ventanaPrueba?.desde) {
            opcionesConsulta.desde = ventanaPrueba.desde;
            opcionesConsulta.hasta = ventanaPrueba.hasta;
        }
        const persistido = await consultarTraficoDia(opcionesConsulta);
        if (persistido.totalRegistros > 0) {
            trafico = persistido.agregado;
            totalTrafico = persistido.resumen?.total ?? totalTrafico;
            fallidasTrafico = persistido.resumen?.fallidas ?? fallidasTrafico;
            okTrafico = persistido.resumen?.ok ?? okTrafico;
            traficoFuente = ventanaPrueba ? 'mongodb-ventana-prueba' : 'mongodb-dia';
            fallos = await consultarFallosDia(
                persistido.dia,
                ventanaPrueba
                    ? {
                          desde: ventanaPrueba.desde,
                          hasta: ventanaPrueba.hasta
                      }
                    : {}
            );
            lentas = persistido.registros
                .filter(item => Number(item.duracionMs) >= 2000)
                .slice(0, 30)
                .map(item => ({
                    en: item.en,
                    metodo: item.metodo,
                    ruta: item.ruta,
                    estado: item.estado,
                    duracionMs: item.duracionMs,
                    operacion: item.operacion,
                    tarea: item.tarea,
                    nivel: nivelLatencia(item.duracionMs / 1000),
                    causa: causaLentitud(item.duracionMs)
                }));
        }
    } catch {
        // Sin MongoDB se muestra la memoria de la sesión actual.
    }

    let contextoPruebaFallos = null;
    if (ventanaPrueba) {
        contextoPruebaFallos = {
            escenario: ventanaPrueba.escenario,
            estado: 'terminada'
        };
    }

    let prueba = null;
    try {
        const { obtenerEstadoPrueba } = require('./pruebas-carga');
        const estado = obtenerEstadoPrueba();
        if (estado && estado.estado !== 'idle') {
            prueba = {
                estado: estado.estado,
                escenario: estado.escenario,
                vus: estado.vus,
                veredicto: estado.informe?.veredicto || null,
                mensaje: estado.mensaje || null,
                p95Ms: estado.informe?.p95Ms ?? null,
                errorPorcentaje: estado.informe?.errorPorcentaje ?? null,
                rps: estado.informe?.rps ?? null
            };
            contextoPruebaFallos = {
                estado: estado.estado,
                escenario: estado.escenario,
                vus: estado.vus,
                veredicto: estado.informe?.veredicto || null
            };
        }
    } catch {
        // La prueba de carga es opcional para el resumen.
    }

    fallos = enriquecerFallosConLentitud(fallos, lentas, trafico, contextoPruebaFallos);

    const payloadMetricas = {
        lentas,
        fallos,
        errores: [httpFallidas, erroresTecnicos],
        apisFallidasHttp,
        apisFallidasTecnicas
    };
    try {
        const { notificarCorreoDesdeMetricas } = require('./alertas-email-monitoreo');
        void notificarCorreoDesdeMetricas(payloadMetricas);
    } catch (error) {
        console.error('❌ Correo de monitoreo:', error.message);
    }

    return {
        generadoEn: new Date().toISOString(),
        traficoFuente,
        resumen: {
            llamadas: totalTrafico,
            ok: okTrafico,
            fallidas: fallidasTrafico,
            apisDistintas: trafico.length,
            lentas: lentas.length,
            cpuProceso: recursos.cpuProceso,
            memoriaMb: recursos.memoriaMb,
            prueba
        },
        operaciones: [...latencias, operaciones].filter(item =>
            Number(item.observaciones) > 0
        ),
        seriesOperaciones: {
            'M-02': serieLatencias('M-02'),
            'M-03': serieLatencias('M-03'),
            'M-04': serieLatencias('M-04'),
            'M-05': serieLatencias('M-05')
        },
        lentas,
        errores: [httpFallidas, erroresTecnicos].map(item => ({
            ...item,
            // Sin tráfico no confundir con "sistema enfermo".
            nivel: totalTrafico === 0 ? 'INFO' : item.nivel,
            detalle: totalTrafico === 0
                ? 'Todavía no hay tráfico en los últimos 5 minutos.'
                : item.detalle
        })),
        fallos,
        trafico,
        prueba,
        integridad: [integridad.duplicados, integridad.coincidencia],
        recursos,
        eventos: eventos.slice(0, 50)
    };
}

function listarEventosHistorial(opciones = {}) {
    const limite = Math.min(Math.max(Number(opciones.limite) || 50, 1), LIMITE_EVENTOS);
    const lista = filtrarPorRangoFecha(eventos, {
        desde: opciones.desde,
        hasta: opciones.hasta
    });
    return lista.slice(0, limite);
}

function reiniciarMetricasProcesos() {
    muestras.length = 0;
}

function limpiarEventosProcesos() {
    eventos.length = 0;
    guardarEventos();
    return true;
}

cargarEventos();

module.exports = {
    OPERACIONES,
    VENTANA_MS,
    MINIMO_OBSERVACIONES,
    clasificarOperacion,
    percentil95,
    nivelLatencia,
    nivelTasa,
    nivelRecurso,
    nivelDuplicados,
    nivelCoincidencia,
    redondear,
    motivoPorEstado,
    nombreTareaPorRuta,
    accionSugeridaPorEstado,
    causaLentitud,
    detalleApisFallidas,
    detalleApisLentas,
    enriquecerFallosConLentitud,
    resumenTraficoApis,
    serieLatencias,
    registrarMuestra,
    describirActividadEn,
    metricasLatencia,
    metricasTasa,
    metricasOperacionesCompletadas,
    recursosLocales,
    verificarIntegridad,
    obtenerMetricasProcesos,
    reiniciarMetricasProcesos,
    limpiarEventosProcesos,
    registrarEvento,
    listarEventosHistorial,
    eventos
};

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import exec from 'k6/execution';
import { BASE_URL, conEscritura, conSesion, enviarPropuestaDiseno, iniciarSesionCon } from '../../lib/helpers.js';
import { numeroEnv } from '../../lib/opciones.js';
import { DISENADORES } from '../../lib/cuentas.js';

/**
 * Flujo de escritura del cotizador:
 * Cotizador registra, Diseñador envía la propuesta y Cotizador aprueba.
 *
 *   npm run k6:cotizador:flujo
 *   npm run k6:cotizador:flujo:corto
 *
 * Tiempo y VUs:
 *   -e K6_VUS=3 -e K6_DURATION=5m          un escenario libre
 *   -e K6_CICLO_MS=60000                   1 cotización por minuto
 *   sin K6_VUS: escalera 1, 3 y 5 VUs
 */

const P95_LIMIT_MS = 3000;
const SLOW_MS = 5000;
const CICLO_MS = numeroEnv('K6_CICLO_MS', 60000);
const CORTO = __ENV.K6_CORTO === '1';
const RUN_ID = __ENV.K6_RUN_ID || `k6-${Date.now()}`;
const ITERACIONES = CORTO ? 1 : numeroEnv('K6_ITERACIONES', 10);
const DURACION_MAX = CORTO ? '90s' : String(__ENV.K6_MAX_DURATION || '12m');
const CONTRASENA_COTIZADOR = __ENV.K6_COTIZADOR_PASSWORD || 'Cotizador123';
const NOMBRE_CLIENTE_K6 = 'Cliente K6 Carga';

const errorTecnico = new Rate('errores_tecnicos');
const latenciaGuardar = new Trend('latencia_guardar_cotizacion', true);
const latenciaAprobar = new Trend('latencia_aprobar_ot', true);
const operacionesOk = new Counter('operaciones_completadas');
const jsonInvalido = new Counter('json_invalido');
const otSinCodigo = new Counter('ot_sin_codigo');
const otCodigoDuplicado = new Counter('codigo_ot_duplicado');
const lentas = new Counter('requests_over_5s');
const vistosPorVu = {};

function escenarioVu(vus, nombre, extra) {
    return Object.assign({
        executor: 'per-vu-iterations',
        vus,
        iterations: ITERACIONES,
        maxDuration: DURACION_MAX,
        gracefulStop: '30s',
        tags: { escenario: nombre, rol: 'cotizador' },
    }, extra || {});
}

function armarEscenarios() {
    if (CORTO) {
        return { un_cotizador: escenarioVu(1, '1_vu') };
    }

    if (__ENV.K6_VUS) {
        return {
            cotizador_flujo: {
                executor: 'constant-vus',
                vus: numeroEnv('K6_VUS', 1),
                duration: __ENV.K6_DURATION || '10m',
                gracefulStop: '30s',
                tags: { escenario: 'vus_libre', rol: 'cotizador' },
            },
        };
    }

    return {
        un_cotizador: escenarioVu(1, '1_vu'),
        tres_cotizadores: escenarioVu(3, '3_vu', { startTime: '10m30s' }),
        cinco_cotizadores: escenarioVu(5, '5_vu', { startTime: '21m' }),
    };
}

export const options = {
    summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)'],
    scenarios: armarEscenarios(),
    thresholds: {
        http_req_failed: ['rate<0.05'],
        errores_tecnicos: ['rate<0.05'],
        'http_req_duration{endpoint:guardar-cotizacion}': [`p(95)<${P95_LIMIT_MS}`],
        'http_req_duration{endpoint:aprobar-ot}': [`p(95)<${P95_LIMIT_MS}`],
        codigo_ot_duplicado: ['count==0'],
        ot_sin_codigo: ['count==0'],
        json_invalido: ['count==0'],
    },
};

function leerJson(respuesta) {
    try {
        return respuesta.json();
    } catch (error) {
        jsonInvalido.add(1);
        return null;
    }
}

function esErrorTecnico(respuesta) {
    if (respuesta.status === 0) return true;
    if (respuesta.status >= 400) return true;
    const tipo = respuesta.headers['Content-Type'] || respuesta.headers['content-type'] || '';
    if (tipo.indexOf('application/json') === -1) return true;
    return false;
}

function registrarDuracion(respuesta, tendencia) {
    const ms = respuesta.timings.duration;
    tendencia.add(ms);
    if (ms > SLOW_MS) lentas.add(1);
    return ms;
}

function fechaRequerida(iteracion) {
    const fecha = new Date();
    fecha.setDate(fecha.getDate() + 3 + (iteracion % 7));
    const yyyy = fecha.getFullYear();
    const mm = String(fecha.getMonth() + 1).padStart(2, '0');
    const dd = String(fecha.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

function horaRequerida(vu) {
    const hora = 9 + (vu % 8);
    return `${String(hora).padStart(2, '0')}:00`;
}

function pedidoDistinto(tarifas, vu, iteracion) {
    const tarifa = tarifas[(vu + iteracion) % tarifas.length];
    const cantidad = 1000 * (1 + ((vu * 5 + iteracion * 3) % 5));

    return {
        tipo_producto: tarifa.tipo_producto,
        tamaño: tarifa.tamaño,
        material: tarifa.material,
        impresion: tarifa.tipo_impresion,
        color: tarifa.tipo_impresion,
        caras: tarifa.caras,
        acabado: iteracion % 2 === 0 ? 'Sin acabado' : 'Brillo',
        sangrado: '3 mm',
        cantidad,
        fecha_requerida: fechaRequerida(iteracion),
        hora_requerida: horaRequerida(vu),
        observaciones:
            `[K6:${RUN_ID}] escenario=${exec.scenario.name} vu=${vu} iter=${iteracion} ` +
            `${tarifa.tipo_producto} ${tarifa.tamaño} ${cantidad}u ${Date.now()}`,
    };
}

function marcarCodigoOt(codigo) {
    if (!codigo || typeof codigo !== 'string') {
        otSinCodigo.add(1);
        return;
    }

    const clave = String(__VU);
    if (!vistosPorVu[clave]) vistosPorVu[clave] = {};
    if (vistosPorVu[clave][codigo]) {
        otCodigoDuplicado.add(1);
        return;
    }
    vistosPorVu[clave][codigo] = true;
}

export function setup() {
    console.log(`K6_RUN_ID=${RUN_ID}`);
    console.log(`BASE_URL=${BASE_URL}`);

    const admin = iniciarSesionCon(
        __ENV.K6_USER || 'admin',
        __ENV.K6_PASSWORD || 'Admin123',
        { tags: { flujo: 'setup' } }
    );

    if (!admin.ok || !admin.sid) {
        throw new Error(`Setup: no se pudo entrar como admin (${admin.respuesta.status})`);
    }

    const tarifasRes = http.get(
        `${BASE_URL}/api/tarifas`,
        conSesion(admin.sid, { tags: { endpoint: 'tarifas', flujo: 'setup' } })
    );
    const tarifas = leerJson(tarifasRes);
    if (!Array.isArray(tarifas) || tarifas.length === 0) {
        throw new Error('Setup: no hay tarifas activas. Corre npm run k6:preparar');
    }

    const clientesRes = http.get(
        `${BASE_URL}/api/clientes?pagina=1&porPagina=100`,
        conSesion(admin.sid, { tags: { endpoint: 'clientes', flujo: 'setup' } })
    );
    const clientesCuerpo = leerJson(clientesRes) || {};
    const clientes = Array.isArray(clientesCuerpo.clientes) ? clientesCuerpo.clientes : [];
    let cliente = clientes.find((c) => c.nombre === NOMBRE_CLIENTE_K6);

    if (!cliente) {
        const creado = http.post(
            `${BASE_URL}/api/clientes`,
            JSON.stringify({
                nombre: NOMBRE_CLIENTE_K6,
                telefono: '999000001',
                correo: 'k6.carga@imprenta.test',
            }),
            conEscritura(admin, { tags: { endpoint: 'crear-cliente', flujo: 'setup' } })
        );
        const cuerpo = leerJson(creado);
        if (!cuerpo || !cuerpo.cliente) {
            throw new Error(`Setup: no se pudo crear el cliente K6 (${creado.status})`);
        }
        cliente = cuerpo.cliente;
    }

    const volanteAfiche = tarifas.filter(
        (t) => t.tipo_producto === 'Volante' || t.tipo_producto === 'Afiche'
    );
    const catalogo = volanteAfiche.length ? volanteAfiche : tarifas;
    const cuentaDisenador = DISENADORES[0];
    const disenador = iniciarSesionCon(cuentaDisenador.usuario, cuentaDisenador.contraseña, {
        tags: { flujo: 'setup', rol: 'disenador' }
    });
    if (!disenador.ok) throw new Error('Setup: no se pudo abrir la sesión de Diseño.');

    return {
        runId: RUN_ID,
        disenador: { sid: disenador.sid, csrf: disenador.csrf },
        idCliente: cliente.id_cliente,
        tarifas: catalogo.map((t) => ({
            tipo_producto: t.tipo_producto,
            tamaño: t.tamaño,
            material: t.material,
            tipo_impresion: t.tipo_impresion,
            caras: t.caras,
        })),
    };
}

export default function (data) {
    const inicio = Date.now();
    const vu = __VU;
    const iteracion = exec.vu.iterationInScenario;
    const cuenta = `cotizador${((vu - 1) % 5) + 1}`;
    const escenario = exec.scenario.name;

    const login = iniciarSesionCon(cuenta, CONTRASENA_COTIZADOR, {
        tags: { escenario, flujo: 'cotizador' },
    });

    if (!login.ok || !login.sid) {
        errorTecnico.add(true);
        console.log(
            `[${escenario}] ${cuenta} login falló status=${login.respuesta.status}`
        );
        sleep(Math.max(1, (CICLO_MS - (Date.now() - inicio)) / 1000));
        return;
    }

    const pedido = Object.assign(
        { id_cliente: data.idCliente },
        pedidoDistinto(data.tarifas, vu, iteracion)
    );

    const guardar = http.post(
        `${BASE_URL}/api/cotizaciones`,
        JSON.stringify(pedido),
        conEscritura(login, {
            tags: { endpoint: 'guardar-cotizacion', flujo: 'cotizador', escenario },
        })
    );
    const msGuardar = registrarDuracion(guardar, latenciaGuardar);
    const cuerpoGuardar = leerJson(guardar);
    const idCotizacion = cuerpoGuardar && cuerpoGuardar.cotizacion
        ? cuerpoGuardar.cotizacion.id_cotizacion
        : null;
    const codigoCotizacion = cuerpoGuardar && cuerpoGuardar.cotizacion
        ? cuerpoGuardar.cotizacion.codigo_cotizacion
        : null;

    const guardarOk = check(guardar, {
        'guardar status 201': (r) => r.status === 201,
        'guardar JSON válido': () => Boolean(cuerpoGuardar),
        'guardar trae id_cotizacion': () => Number(idCotizacion) > 0,
    });

    if (!guardarOk || !idCotizacion) {
        errorTecnico.add(esErrorTecnico(guardar) || true);
        console.log(
            `[${escenario}] ${cuenta} POST cotizaciones status=${guardar.status} body=${String(guardar.body).slice(0, 180)}`
        );
        sleep(Math.max(1, (CICLO_MS - (Date.now() - inicio)) / 1000));
        return;
    }

    errorTecnico.add(esErrorTecnico(guardar));

    const propuesta = enviarPropuestaDiseno(idCotizacion, data.disenador, { flujo: 'cotizador', escenario });
    if (!check(propuesta, { 'propuesta de Diseño enviada': (r) => r.status === 200 })) {
        errorTecnico.add(true);
        sleep(Math.max(1, (CICLO_MS - (Date.now() - inicio)) / 1000));
        return;
    }

    const aprobar = http.patch(
        `${BASE_URL}/api/cotizaciones/${idCotizacion}/aprobar`,
        null,
        conEscritura(login, {
            tags: { endpoint: 'aprobar-ot', flujo: 'cotizador', escenario },
        })
    );
    const msAprobar = registrarDuracion(aprobar, latenciaAprobar);
    const cuerpoAprobar = leerJson(aprobar);
    const codigoOt = cuerpoAprobar ? cuerpoAprobar.codigo_ot : null;

    const aprobarOk = check(aprobar, {
        'aprobar status 200': (r) => r.status === 200,
        'aprobar JSON válido': () => Boolean(cuerpoAprobar),
        'aprobar trae codigo_ot': () => Boolean(codigoOt),
        'aprobar codigo_ot formato OT-': () =>
            typeof codigoOt === 'string' && /^OT-\d+$/.test(codigoOt),
    });

    errorTecnico.add(!aprobarOk || esErrorTecnico(aprobar));
    marcarCodigoOt(codigoOt);

    if (aprobarOk && codigoOt) {
        operacionesOk.add(1);
    }

    console.log(
        `[${escenario}] ${cuenta} iter=${iteracion + 1} ` +
            `guardar=${guardar.status}/${msGuardar.toFixed(0)}ms ${codigoCotizacion} ` +
            `aprobar=${aprobar.status}/${msAprobar.toFixed(0)}ms ${codigoOt || 's/OT'}`
    );

    http.post(
        `${BASE_URL}/api/logout`,
        null,
        conEscritura(login, { tags: { endpoint: 'logout', flujo: 'auth', escenario } })
    );

    const restante = (CICLO_MS - (Date.now() - inicio)) / 1000;
    if (restante > 0) sleep(restante);
}

function metricValues(data, name) {
    const m = data.metrics && data.metrics[name];
    return (m && m.values) || {};
}

function formatDuration(ms) {
    const totalSec = Math.round(ms / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    if (min <= 0) return `${sec} s (${Math.round(ms)} ms)`;
    return `${min} min ${sec} s (${Math.round(ms)} ms)`;
}

function formatMs(ms) {
    if (ms == null || Number.isNaN(ms)) return 'n/a';
    return `${(ms / 1000).toFixed(2)} s (${Math.round(ms)} ms)`;
}

function pct(rate) {
    if (rate == null || Number.isNaN(rate)) return 'n/a';
    return `${(rate * 100).toFixed(2)}%`;
}

function buildFinalReport(data) {
    const durationMs = (data.state && data.state.testRunDurationMs) || 0;
    const httpDur = metricValues(data, 'http_req_duration');
    const guardar = metricValues(data, 'latencia_guardar_cotizacion');
    const aprobar = metricValues(data, 'latencia_aprobar_ot');
    const httpFail = metricValues(data, 'http_req_failed');
    const tecnicos = metricValues(data, 'errores_tecnicos');
    const ok = metricValues(data, 'operaciones_completadas');
    const duplicados = metricValues(data, 'codigo_ot_duplicado');
    const sinCodigo = metricValues(data, 'ot_sin_codigo');
    const jsonMal = metricValues(data, 'json_invalido');
    const minutos = Math.max(durationMs / 60000, 1 / 60);
    const completadas = ok.count || 0;
    const failRate = httpFail.rate || 0;
    const tecRate = tecnicos.rate || 0;
    const p95Guardar = guardar['p(95)'];
    const p95Aprobar = aprobar['p(95)'];
    const sinP95 = [p95Guardar, p95Aprobar].some(ms => !Number.isFinite(ms) || ms < 0);
    const lento = p95Guardar >= P95_LIMIT_MS || p95Aprobar >= P95_LIMIT_MS;
    const caida = failRate >= 0.05 || tecRate >= 0.05;
    const dup = (duplicados.count || 0) > 0;

    let veredicto;
    if (sinP95) veredicto = 'INSUFICIENTE (sin p95 de cotización o aprobación)';
    else if (caida && lento) veredicto = 'FALLIDA por CAIDA y LENTITUD';
    else if (caida) veredicto = 'FALLIDA por CAIDA (API inestable)';
    else if (lento) veredicto = 'FALLIDA por LENTITUD';
    else if (dup) veredicto = 'FALLIDA por codigo_ot duplicado en respuestas';
    else veredicto = 'EXITOSA (dentro de limites)';

    return [
        '',
        '============================================================',
        '  RESULTADO FINAL - K6 COTIZADOR → OT',
        '============================================================',
        `  URL        : ${BASE_URL}`,
        `  Run ID     : ${RUN_ID}`,
        `  Duracion   : ${formatDuration(durationMs)}`,
        '  Flujo      : registrar cotización → enviar propuesta de Diseño → aprobar y generar OT',
        `  Completadas: ${completadas}  (${(completadas / minutos).toFixed(2)} / min)`,
        `  Veredicto  : ${veredicto}`,
        `  Guardar p95: ${formatMs(p95Guardar)}`,
        `  Aprobar p95: ${formatMs(p95Aprobar)}`,
        `  HTTP fail  : ${pct(failRate)}`,
        `  Errores tec: ${pct(tecRate)}`,
        `  JSON invál.: ${jsonMal.count || 0}`,
        `  OT sin cód.: ${sinCodigo.count || 0}`,
        `  OT duplic. : ${duplicados.count || 0} (por VU; cruce global en Mongo)`,
        `  Promedio   : ${formatMs(httpDur.avg)}`,
        `  Máximo     : ${formatMs(httpDur.max)}`,
        '============================================================',
        '',
    ].join('\n');
}

export function handleSummary(data) {
    const report = buildFinalReport(data);
    const resumen = {
        runId: RUN_ID,
        baseUrl: BASE_URL,
        durationMs: (data.state && data.state.testRunDurationMs) || 0,
        operacionesCompletadas:
            (data.metrics.operaciones_completadas &&
                data.metrics.operaciones_completadas.values &&
                data.metrics.operaciones_completadas.values.count) || 0,
        codigoOtDuplicado:
            (data.metrics.codigo_ot_duplicado &&
                data.metrics.codigo_ot_duplicado.values &&
                data.metrics.codigo_ot_duplicado.values.count) || 0,
    };

    return {
        stdout: report,
        'tests/k6/results/resultado-cotizador.txt': report,
        'tests/k6/results/ultimo-run.json': `${JSON.stringify(resumen, null, 2)}\n`,
    };
}

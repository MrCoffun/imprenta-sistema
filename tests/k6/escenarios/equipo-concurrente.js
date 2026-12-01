import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import { BASE_URL, conSesion, iniciarSesionCon } from '../lib/helpers.js';
import { numeroEnv } from '../lib/opciones.js';

/**
 * Prueba de Carga K6 — Registro del Equipo
 * Funcionalidad: Consulta de órdenes de trabajo, especificaciones e historial,
 * y registro de avances y cambios de estado según cotizador, diseñador, maquinista y admin.
 *
 * 4 sesiones concurrentes:
 * 1) Cotizador: registrando pedidos (POST cotizaciones + PATCH aprobar OT)
 * 2) Diseñador: consultando listado/detalle de OT y actualizando estado/diseño
 * 3) Maquinista: consultando órdenes y registrando avances de impresión + cambio de estado
 * 4) Administrador: gestión de usuarios y consulta de historial/logs de OT
 */

const CORTO = __ENV.K6_CORTO === '1';
const DURACION = CORTO ? '30s' : String(__ENV.TIEMPO_DURACION || __ENV.K6_DURATION || '10m');
const RUN_ID = __ENV.K6_RUN_ID || `k6-equipo-${Date.now()}`;

export default function () {
    // Escenario fallback por si k6 invoca la función default
    flujoAdmin();
}

// ----------------------------------------------------
// MÉTRICAS SELECCIONADAS ENUMERADAS
// ----------------------------------------------------
// 1. Tiempo de carga del listado de OT
export const metricaTiempoListadoOT = new Trend('tiempo_listado_ot', true);
// 2. Tiempo de detalle y especificaciones de OT
export const metricaTiempoDetalleOT = new Trend('tiempo_detalle_ot', true);
// 3. Tiempo de consulta del historial / logs de OT
export const metricaTiempoHistorialLogs = new Trend('tiempo_historial_logs', true);
// 4. Tiempo de actualización de estado
export const metricaTiempoActualizarEstado = new Trend('tiempo_actualizar_estado', true);
// 5. Tiempo de registro de avances de impresión
export const metricaTiempoAvanceImpresion = new Trend('tiempo_avance_impresion', true);
// 6. Tiempo de registro de pedidos (cotizador)
export const metricaTiempoRegistrarPedido = new Trend('tiempo_registrar_pedido', true);
// 7. Tiempo de tareas de gestión de usuarios (admin)
export const metricaTiempoGestionUsuarios = new Trend('tiempo_gestion_usuarios', true);

// Operaciones completadas por minuto y errores técnicos
export const metricaOperacionesCompletadas = new Counter('operaciones_completadas');
export const metricaErroresTecnicos = new Rate('errores_tecnicos');

export const options = {
    summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)'],
    scenarios: {
        sesion_cotizador: {
            executor: 'constant-vus',
            vus: 1,
            duration: DURACION,
            gracefulStop: '15s',
            tags: { rol: 'cotizador' },
            exec: 'flujoCotizador',
        },
        sesion_disenador: {
            executor: 'constant-vus',
            vus: 1,
            duration: DURACION,
            gracefulStop: '15s',
            tags: { rol: 'disenador' },
            exec: 'flujoDisenador',
        },
        sesion_maquinista: {
            executor: 'constant-vus',
            vus: 1,
            duration: DURACION,
            gracefulStop: '15s',
            tags: { rol: 'maquinista' },
            exec: 'flujoMaquinista',
        },
        sesion_administrador: {
            executor: 'constant-vus',
            vus: 1,
            duration: DURACION,
            gracefulStop: '15s',
            tags: { rol: 'admin' },
            exec: 'flujoAdmin',
        },
    },
    thresholds: {
        http_req_failed: ['rate<0.05'],
        errores_tecnicos: ['rate<0.05'],
        tiempo_listado_ot: ['p(95)<3000'],
        tiempo_detalle_ot: ['p(95)<3000'],
        tiempo_actualizar_estado: ['p(95)<3000'],
    },
};

// ----------------------------------------------------
// 1. COTIZADOR: Registrar pedidos y aprobarlos generando OT
// ----------------------------------------------------
export function flujoCotizador() {
    const sesion = iniciarSesionCon('cotizador1', 'Cotizador123', { tags: { rol: 'cotizador' } });
    if (!sesion.ok) {
        metricaErroresTecnicos.add(1);
        sleep(2);
        return;
    }

    const t0 = Date.now();
    const resPost = http.post(
        `${BASE_URL}/api/cotizaciones`,
        JSON.stringify({
            id_cliente: 20,
            nombre_proyecto: `K6 Pedido ${Date.now() % 100000}`,
            tipo_producto: 'Volante',
            tamaño: 'A5',
            material: 'Couché 150g',
            tipo_impresion: 'Full color',
            caras: 'Frente',
            cantidad: 1000,
            costo_mano_obra: 25,
            run_id: RUN_ID,
        }),
        conSesion(sesion.sid, { tags: { endpoint: 'crear-cotizacion', rol: 'cotizador' } })
    );

    let idCot = null;
    try { idCot = resPost.json('id_cotizacion'); } catch (_) {}

    if (resPost.status === 201 && idCot) {
        const resAprobar = http.patch(
            `${BASE_URL}/api/cotizaciones/${idCot}/aprobar`,
            JSON.stringify({ fecha_requerida: '2026-11-20', hora_requerida: '17:00' }),
            conSesion(sesion.sid, { tags: { endpoint: 'aprobar-cotizacion', rol: 'cotizador' } })
        );

        metricaTiempoRegistrarPedido.add(Date.now() - t0);

        if (resAprobar.status === 200) {
            metricaOperacionesCompletadas.add(1);
            metricaErroresTecnicos.add(0);
        } else {
            metricaErroresTecnicos.add(1);
        }
    } else {
        metricaErroresTecnicos.add(1);
    }

    sleep(CORTO ? 1 : 4);
}

// ----------------------------------------------------
// 2. DISEÑADOR: Consultar listado/detalle y actualizar órdenes
// ----------------------------------------------------
export function flujoDisenador() {
    const sesion = iniciarSesionCon('disenador1', 'Diseno123', { tags: { rol: 'disenador' } });
    if (!sesion.ok) {
        metricaErroresTecnicos.add(1);
        sleep(2);
        return;
    }

    // Listado de OT
    const tListado = Date.now();
    const resLista = http.get(
        `${BASE_URL}/api/ordenes-trabajo?pagina=1`,
        conSesion(sesion.sid, { tags: { endpoint: 'listar-ot-disenador', rol: 'disenador' } })
    );
    metricaTiempoListadoOT.add(Date.now() - tListado);

    let ordenes = [];
    try {
        ordenes = resLista.json('ordenes') || resLista.json('ordenesTrabajo') || [];
    } catch (_) {}

    // Buscar una OT apta para avanzar por diseñador
    const candidata = ordenes.find(o => o.estado === 'Pendiente' || o.estado === 'En Diseño') || ordenes[0];

    if (candidata) {
        const idOT = candidata.id_ot;

        // Detalle de OT
        const tDetalle = Date.now();
        http.get(
            `${BASE_URL}/api/ordenes-trabajo/${idOT}`,
            conSesion(sesion.sid, { tags: { endpoint: 'detalle-ot-disenador', rol: 'disenador' } })
        );
        metricaTiempoDetalleOT.add(Date.now() - tDetalle);

        // Si está Pendiente -> pasar a En Diseño
        if (candidata.estado === 'Pendiente') {
            const tEst1 = Date.now();
            http.patch(
                `${BASE_URL}/api/ordenes-trabajo/${idOT}/estado`,
                JSON.stringify({ estado_nuevo: 'En Diseño' }),
                conSesion(sesion.sid, { tags: { endpoint: 'cambio-estado-diseno', rol: 'disenador' } })
            );
            metricaTiempoActualizarEstado.add(Date.now() - tEst1);
        }

        // Cargar propuesta de diseño
        http.post(
            `${BASE_URL}/api/ordenes-trabajo/${idOT}/diseno`,
            JSON.stringify({
                nombre_diseño: `Propuesta ${idOT}`,
                descripcion: 'Diseño para prueba de carga k6',
                archivo_diseño: `arte-${idOT}.pdf`,
            }),
            conSesion(sesion.sid, { tags: { endpoint: 'cargar-diseno', rol: 'disenador' } })
        );

        // Actualizar estado a En Impresión
        const tEst2 = Date.now();
        const resAvance = http.patch(
            `${BASE_URL}/api/ordenes-trabajo/${idOT}/estado`,
            JSON.stringify({ estado_nuevo: 'En Impresión' }),
            conSesion(sesion.sid, { tags: { endpoint: 'cambio-estado-impresion', rol: 'disenador' } })
        );
        metricaTiempoActualizarEstado.add(Date.now() - tEst2);

        if (resAvance.status === 200) {
            metricaOperacionesCompletadas.add(1);
            metricaErroresTecnicos.add(0);
        } else if (resAvance.status === 400) {
            // Estado ya avanzado previamente por otra VU
            metricaOperacionesCompletadas.add(1);
        } else {
            metricaErroresTecnicos.add(1);
        }
    }

    sleep(CORTO ? 1 : 3);
}

// ----------------------------------------------------
// 3. MAQUINISTA: Consultar y registrar avances de impresión
// ----------------------------------------------------
export function flujoMaquinista() {
    const sesion = iniciarSesionCon('maquinista1', 'Maquina123', { tags: { rol: 'maquinista' } });
    if (!sesion.ok) {
        metricaErroresTecnicos.add(1);
        sleep(2);
        return;
    }

    // Listado de órdenes en cola de impresión
    const tListado = Date.now();
    const resLista = http.get(
        `${BASE_URL}/api/ordenes-trabajo?estado=En%20Impresi%C3%B3n`,
        conSesion(sesion.sid, { tags: { endpoint: 'listar-ot-maquinista', rol: 'maquinista' } })
    );
    metricaTiempoListadoOT.add(Date.now() - tListado);

    let ordenes = [];
    try {
        ordenes = resLista.json('ordenes') || resLista.json('ordenesTrabajo') || [];
    } catch (_) {}

    const ot = ordenes.find(o => o.estado === 'En Impresión') || ordenes[0];

    if (ot) {
        const idOT = ot.id_ot;

        // Detalle de la OT
        const tDetalle = Date.now();
        http.get(
            `${BASE_URL}/api/ordenes-trabajo/${idOT}`,
            conSesion(sesion.sid, { tags: { endpoint: 'detalle-ot-maquinista', rol: 'maquinista' } })
        );
        metricaTiempoDetalleOT.add(Date.now() - tDetalle);

        // Consultar diseños de la OT
        const resDisenos = http.get(
            `${BASE_URL}/api/ordenes-trabajo/${idOT}/disenos`,
            conSesion(sesion.sid, { tags: { endpoint: 'disenos-ot-maquinista', rol: 'maquinista' } })
        );
        let idDiseno = 1;
        try {
            const arr = resDisenos.json('disenos') || resDisenos.json() || [];
            if (arr.length > 0) idDiseno = arr[0].id_diseño || 1;
        } catch (_) {}

        // Registrar avance de impresión
        const tImp = Date.now();
        const resImp = http.post(
            `${BASE_URL}/api/ordenes-trabajo/${idOT}/impresion`,
            JSON.stringify({
                id_diseño: idDiseno,
                codigo_maquina: 'MQ-OFFSET-01',
                cantidad_impresa: 1000,
                observaciones: 'Avance registrado bajo carga k6',
            }),
            conSesion(sesion.sid, { tags: { endpoint: 'registrar-impresion', rol: 'maquinista' } })
        );
        metricaTiempoAvanceImpresion.add(Date.now() - tImp);

        // Actualizar estado a En Revisión
        const tEst = Date.now();
        const resRev = http.patch(
            `${BASE_URL}/api/ordenes-trabajo/${idOT}/estado`,
            JSON.stringify({ estado_nuevo: 'En Revisión' }),
            conSesion(sesion.sid, { tags: { endpoint: 'cambio-estado-revision', rol: 'maquinista' } })
        );
        metricaTiempoActualizarEstado.add(Date.now() - tEst);

        if (resRev.status === 200 || resRev.status === 400) {
            metricaOperacionesCompletadas.add(1);
            metricaErroresTecnicos.add(0);
        } else {
            metricaErroresTecnicos.add(1);
        }
    }

    sleep(CORTO ? 1 : 3);
}

// ----------------------------------------------------
// 4. ADMINISTRADOR: Gestión de usuarios y consulta de historial/logs
// ----------------------------------------------------
export function flujoAdmin() {
    const sesion = iniciarSesionCon('admin', 'Admin123', { tags: { rol: 'admin' } });
    if (!sesion.ok) {
        metricaErroresTecnicos.add(1);
        sleep(2);
        return;
    }

    // Consulta de lista de usuarios (gestión)
    const tUsers = Date.now();
    const resUsers = http.get(
        `${BASE_URL}/api/usuarios`,
        conSesion(sesion.sid, { tags: { endpoint: 'listar-usuarios-admin', rol: 'admin' } })
    );
    metricaTiempoGestionUsuarios.add(Date.now() - tUsers);

    // Consulta de Dashboard
    http.get(
        `${BASE_URL}/api/dashboard`,
        conSesion(sesion.sid, { tags: { endpoint: 'dashboard-admin', rol: 'admin' } })
    );

    // Consulta de listado de OT
    const tListado = Date.now();
    const resOTs = http.get(
        `${BASE_URL}/api/ordenes-trabajo?pagina=1`,
        conSesion(sesion.sid, { tags: { endpoint: 'listar-ot-admin', rol: 'admin' } })
    );
    metricaTiempoListadoOT.add(Date.now() - tListado);

    let ordenes = [];
    try {
        ordenes = resOTs.json('ordenes') || resOTs.json('ordenesTrabajo') || [];
    } catch (_) {}

    // Consulta de historial / logs de la OT
    if (ordenes.length > 0) {
        const idOT = ordenes[0].id_ot;
        const tLogs = Date.now();
        http.get(
            `${BASE_URL}/api/ordenes-trabajo/${idOT}/logs`,
            conSesion(sesion.sid, { tags: { endpoint: 'historial-logs-admin', rol: 'admin' } })
        );
        metricaTiempoHistorialLogs.add(Date.now() - tLogs);
    }

    metricaOperacionesCompletadas.add(1);
    metricaErroresTecnicos.add(0);

    sleep(CORTO ? 1 : 3);
}

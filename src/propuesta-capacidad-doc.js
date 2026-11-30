// nicole estubo aqui: ficha alineada a «Propuesta de capacidad» (cotizaciones / OT multirrol)

const PROPUESTAS_CAPACIDAD = [
    {
        id: 'propuesta-1',
        titulo: 'Propuesta 1 — Registrar cotizaciones y generar OT',
        registroEquipo:
            'Equipo Imprenta · prueba controlada k6 / Gestión de procesos (monitoreo 12.2 web)',
        funcionalidadCritica:
            'Registro de cotizaciones y generación de órdenes de trabajo a partir de ' +
            'cotizaciones aprobadas, con rol cotizador (o administrador en soporte).',
        instruccionesEjecucion:
            'Realizar pruebas progresivas con 1, 3 y 5 cotizadores concurrentes durante ' +
            '10 minutos por escenario. Cada usuario registrará una cotización por minuto y ' +
            'generará su OT después de aprobarla, utilizando pedidos diferentes. Estos niveles ' +
            'permitirán comparar una operación individual con escenarios de mayor demanda.',
        escenarioCarga:
            'Niveles 1 / 3 / 5 cotizadores · 10 min por lote · 1 cotización por minuto y OT al aprobar.',
        metricasSeleccionadas:
            'Tiempo al guardar cotización y generar OT; operaciones completadas por minuto; ' +
            'porcentaje de errores técnicos; CPU y memoria del proceso; identificadores de OT duplicados.',
        limitacionesRiesgos:
            'Escrituras simultáneas pueden generar esperas o conflictos en BD. Verificar que cada ' +
            'OT conserve identificador único y relación con la cotización de origen.',
        evidenciaSustento:
            'Informe HTML de esta prueba, eventos en Gestión de procesos, Fallos y Recursos, ' +
            'integridad de OT y evidencias 12.2 registradas tras la corrida.',
        escenarioId: 'propuesta-1-registro-cotizacion-ot',
        moduloId: 'cotizaciones',
        rolDefecto: 'cotizador',
        vusRecomendados: [1, 3, 5],
        duracionesRecomendadas: [600],
        ritmoUnaOperacionPorMinuto: true,
        lotesPrueba: [
            {
                id: 'p1-nivel-1',
                titulo: 'Nivel 1 — 1 cotizador · 10 min',
                descripcion:
                    '1 cotizador · 10 min · registra 1 cotización/min, aprueba y genera OT (pedidos distintos).',
                vus: 1,
                duracionSegundos: 600,
                orden: 1
            },
            {
                id: 'p1-nivel-2',
                titulo: 'Nivel 2 — 3 cotizadores · 10 min',
                descripcion:
                    '3 cotizadores · 10 min · mismo ritmo (1 cotización/min + OT) para comparar demanda.',
                vus: 3,
                duracionSegundos: 600,
                orden: 2
            },
            {
                id: 'p1-nivel-3',
                titulo: 'Nivel 3 — 5 cotizadores · 10 min',
                descripcion:
                    '5 cotizadores · 10 min · máxima demanda del documento con pedidos distintos.',
                vus: 5,
                duracionSegundos: 600,
                orden: 3
            }
        ]
    },
    {
        id: 'propuesta-2',
        titulo: 'Propuesta 2 — Consultar y actualizar OT (diseño / impresión)',
        registroEquipo:
            'Equipo Imprenta · prueba controlada k6 / Gestión de procesos (monitoreo 12.2 web)',
        funcionalidadCritica:
            'Consulta de órdenes de trabajo, especificaciones e historial, y registro de ' +
            'avances y cambios de estado según permisos de cotizador, diseñador y maquinista.',
        instruccionesEjecucion:
            'Preparar conjuntos de 100, 500 y 1 000 OT de prueba. Para cada conjunto, ejecutar ' +
            'durante 10 minutos cuatro sesiones concurrentes: un cotizador registrando pedidos, un ' +
            'diseñador consultando y actualizando órdenes, un maquinista registrando avances de ' +
            'impresión y un administrador realizando tareas de gestión de usuarios.',
        escenarioCarga:
            'Lotes 100 / 500 / 1 000 OT · 10 min · 4 sesiones en paralelo (1 VU por rol).',
        metricasSeleccionadas:
            'Tiempo de carga de listado y detalle de OT; tiempo de actualización de estado; ' +
            'operaciones por minuto; error técnico; CPU y memoria; coincidencia estado vs historial.',
        limitacionesRiesgos:
            'El crecimiento de OT e historiales puede aumentar tiempos de consulta. Actualizaciones ' +
            'concurrentes pueden mostrar datos desactualizados si no hay control de concurrencia.',
        evidenciaSustento:
            'Tiempos por API en Tráfico, registros del servidor, capturas de Recursos y comprobación ' +
            'de integridad OT en el panel.',
        escenarioId: 'flujo-trabajo',
        moduloId: 'ordenes',
        rolDefecto: 'administrador',
        rolUiEtiqueta:
            'No aplica: k6 lanza 4 sesiones (cotizador, diseñador, maquinista, administrador).',
        vusRecomendados: [4],
        sesionesConcurrentes: 4,
        vusPorRol: 1,
        duracionesRecomendadas: [600],
        volumenesOt: [100, 500, 1000],
        volumenOtDefecto: 100,
        lotesPrueba: [
            {
                id: 'p2-ot-100',
                titulo: '100 OT — 4 roles en paralelo · 10 min',
                descripcion:
                    '100 OT de referencia en BD. 4 sesiones: cotizador, diseñador, maquinista y administrador (1 VU c/u).',
                vus: 4,
                vusPorRol: 1,
                sesionesConcurrentes: 4,
                duracionSegundos: 600,
                volumenOt: 100,
                orden: 1
            },
            {
                id: 'p2-ot-500',
                titulo: '500 OT — 4 roles en paralelo · 10 min',
                descripcion: '500 OT en BD. Mismas 4 sesiones concurrentes del documento.',
                vus: 4,
                vusPorRol: 1,
                sesionesConcurrentes: 4,
                duracionSegundos: 600,
                volumenOt: 500,
                orden: 2
            },
            {
                id: 'p2-ot-1000',
                titulo: '1 000 OT — 4 roles en paralelo · 10 min',
                descripcion: '1 000 OT en BD. Estrés de listados, actualización e impresión con 4 roles.',
                vus: 4,
                vusPorRol: 1,
                sesionesConcurrentes: 4,
                duracionSegundos: 600,
                volumenOt: 1000,
                orden: 3
            }
        ]
    }
];

const VUS_PRUEBA_LIBRE = [10, 50, 100, 500, 1000];
const DURACIONES_PRUEBA_LIBRE = [15, 30, 60];

function listarPropuestasCapacidad(opciones = {}) {
    const completo = Boolean(opciones.completo);
    return PROPUESTAS_CAPACIDAD.map(item => ({
        id: item.id,
        titulo: item.titulo,
        escenarioId: item.escenarioId,
        moduloId: item.moduloId,
        rolDefecto: item.rolDefecto,
        vusRecomendados: [...item.vusRecomendados],
        duracionesRecomendadas: [...item.duracionesRecomendadas],
        volumenesOt: item.volumenesOt ? [...item.volumenesOt] : null,
        volumenOtDefecto: item.volumenOtDefecto ?? null,
        ritmoUnaOperacionPorMinuto: Boolean(item.ritmoUnaOperacionPorMinuto),
        sesionesConcurrentes: item.sesionesConcurrentes ?? null,
        vusPorRol: item.vusPorRol ?? null,
        instruccionesEjecucion: item.instruccionesEjecucion || null,
        lotesPrueba: item.lotesPrueba
            ? item.lotesPrueba.map(lote => ({ ...lote }))
            : [],
        ...(completo
            ? {
                funcionalidadCritica: item.funcionalidadCritica,
                escenarioCarga: item.escenarioCarga,
                metricasSeleccionadas: item.metricasSeleccionadas,
                limitacionesRiesgos: item.limitacionesRiesgos,
                evidenciaSustento: item.evidenciaSustento
            }
            : {})
    }));
}

function obtenerPropuestaCapacidad(id) {
    return PROPUESTAS_CAPACIDAD.find(item => item.id === id) || null;
}

function obtenerLotePropuestaCapacidad(propuestaId, loteId) {
    const propuesta = obtenerPropuestaCapacidad(propuestaId);
    if (!propuesta?.lotesPrueba?.length) return null;
    return propuesta.lotesPrueba.find(item => item.id === loteId) || null;
}

function listarVusDocumentoCapacidad() {
    const conjunto = new Set();
    for (const propuesta of PROPUESTAS_CAPACIDAD) {
        for (const vus of propuesta.vusRecomendados || []) {
            conjunto.add(vus);
        }
        for (const lote of propuesta.lotesPrueba || []) {
            if (lote.vus != null) conjunto.add(Number(lote.vus));
        }
    }
    return [...conjunto].sort((a, b) => a - b);
}

function construirFichaPropuesta(propuestaMeta, { prueba, informe, metricasResumen, integridadPostPrueba }) {
    if (!propuestaMeta) return null;

    const opsPorMinuto =
        informe?.rps != null
            ? redondear(Number(informe.rps) * 60, 1)
            : prueba?.duracionSegundos && prueba?.completadas
                ? redondear(
                    (Number(prueba.completadas) / Number(prueba.duracionSegundos)) * 60,
                    1
                )
                : null;

    const duplicados = integridadPostPrueba?.find?.(i => i?.nombre?.includes('duplicados'));
    const coincidencia = integridadPostPrueba?.find?.(i => i?.nombre?.includes('coincidencia'));

    const valoresObservados = [
        informe
            ? `Veredicto ${informe.veredicto}: p95 ${informe.p95Ms ?? '—'} ms, error HTTP ${informe.errorPorcentaje ?? '—'} %, ${informe.rps ?? '—'} req/s.`
            : 'Prueba sin informe cerrado.',
        prueba
            ? `${prueba.completadas ?? 0} peticiones (${prueba.exitosas ?? 0} OK, ${prueba.fallidas ?? 0} fallidas).`
            : null,
        opsPorMinuto !== null ? `Operaciones completadas ~${opsPorMinuto} por minuto (HTTP).` : null,
        metricasResumen?.cpuProceso != null
            ? `CPU proceso Node: ${metricasResumen.cpuProceso} %.`
            : null,
        metricasResumen?.memoriaMb != null
            ? `Memoria proceso: ${metricasResumen.memoriaMb} MB.`
            : null,
        duplicados
            ? `Integridad OT duplicados: ${duplicados.estado || duplicados.nivel || '—'} — ${duplicados.detalle || ''}`
            : null,
        coincidencia
            ? `Estado vs historial: ${coincidencia.estado || coincidencia.nivel || '—'} — ${coincidencia.detalle || ''}`
            : null,
        prueba?.volumenOtPrueba
            ? `Volumen OT de referencia en BD (meta documento): ${prueba.volumenOtPrueba}.`
            : null
    ]
        .filter(Boolean)
        .join(' ');

    return {
        propuestaId: propuestaMeta.id,
        titulo: propuestaMeta.titulo,
        registroEquipo: propuestaMeta.registroEquipo,
        funcionalidadCritica: propuestaMeta.funcionalidadCritica,
        escenarioCarga: ajustarTextoEscenarioCarga(propuestaMeta, prueba),
        metricasSeleccionadas: propuestaMeta.metricasSeleccionadas,
        valoresObservados,
        limitacionesRiesgos: propuestaMeta.limitacionesRiesgos,
        evidenciaSustento: propuestaMeta.evidenciaSustento
    };
}

function ajustarTextoEscenarioCarga(propuestaMeta, prueba) {
    let texto = propuestaMeta.escenarioCarga;
    if (prueba?.loteCapacidadTitulo) {
        texto += ` Lote ejecutado: ${prueba.loteCapacidadTitulo}.`;
    }
    if (prueba?.vus != null && prueba?.duracionSegundos != null) {
        texto +=
            ` Corrida ejecutada: ${prueba.vus} usuarios virtuales, ${prueba.duracionSegundos} s, ` +
            `motor ${prueba.motor || '—'}, rol ${prueba.rolEjecutarEtiqueta || prueba.rolEjecutar || '—'}.`;
    }
    if (prueba?.modoEjecucion === 'multirrol' && prueba?.vusPorRol) {
        texto +=
            ` (administrador: ${prueba.vusPorRol} VU por rol operativo en paralelo).`;
    }
    return texto;
}

function redondear(n, dec = 2) {
    const f = 10 ** dec;
    return Math.round(Number(n) * f) / f;
}

module.exports = {
    PROPUESTAS_CAPACIDAD,
    VUS_PRUEBA_LIBRE,
    DURACIONES_PRUEBA_LIBRE,
    listarPropuestasCapacidad,
    obtenerPropuestaCapacidad,
    obtenerLotePropuestaCapacidad,
    listarVusDocumentoCapacidad,
    construirFichaPropuesta
};
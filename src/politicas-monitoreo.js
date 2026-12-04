// nicole estubo aqui: políticas 12.2 en la web (sin Azure/Uptime/Prometheus)
const fs = require('fs');
const path = require('path');
const { filtrarPorRangoFecha } = require('./fecha-historial');

const ARCHIVO_EVIDENCIAS = path.join(__dirname, '..', 'data', 'evidencias-monitoreo.json');
const LIMITE_EVIDENCIAS = 200;

const ESTRATEGIA = {
    capitulo: 'XII · Monitoreo y gestión de eventos',
    apartado: '12.2 Políticas de Detección y Manejo de Eventos (Info/Warning/Error)',
    herramienta: 'Módulo web Gestión de Procesos del sistema',
    sinHerramientasExternas: [
        'Azure Monitor',
        'Uptime Kuma',
        'Prometheus',
        'Grafana'
    ],
    arquitectura: [
        {
            etapa: 'Servicio',
            detalle: 'APIs del flujo operativo: cotizaciones, diseño, OT y escrituras críticas.'
        },
        {
            etapa: 'Recolección',
            detalle: 'Instrumentación propia en Express: latencia, estado HTTP, CPU/memoria y eventos.'
        },
        {
            etapa: 'Visualización',
            detalle: 'Paneles Tráfico, Fallos, Integridad, Recursos y Alertas dentro de la misma web.'
        },
        {
            etapa: 'Detección',
            detalle: 'Reglas Info/Warning/Error evaluadas en el servidor y mostradas al administrador.'
        }
    ],
    flujoOperativo: [
        'Detectar',
        'Notificar',
        'Evaluar',
        'Actuar',
        'Evidenciar'
    ],
    componenteCritico: {
        nombre: 'APIs del flujo cotizador / órdenes de trabajo',
        rutas: [
            'POST /api/cotizaciones',
            'PATCH /api/cotizaciones/:id/aprobar',
            'GET /api/ordenes-trabajo',
            'PATCH /api/ordenes-trabajo/:id/estado'
        ]
    }
};

const REGLAS_BASE = [
    {
        id: 'latencia-operaciones',
        nombre: 'Latencia de operaciones críticas (p95)',
        metrica: 'p95 de respuesta',
        unidad: 's',
        ventana: 'Últimos 5 minutos',
        persistencia: 'Se evalúa en cada refresco del panel (≥ 20 observaciones)',
        niveles: {
            INFO: '< 2 s',
            WARNING: '≥ 2 s y < 3 s',
            ERROR: '≥ 3 s'
        },
        accion: 'Revisar Tráfico y Respuestas lentas; si hay prueba de carga, bajar VUs o investigar cuellos de botella.'
    },
    {
        id: 'tasa-fallos-http',
        nombre: 'Tasa de peticiones HTTP fallidas',
        metrica: '% de respuestas ≥ 400',
        unidad: '%',
        ventana: 'Últimos 5 minutos',
        persistencia: 'Se evalúa en cada refresco del panel (≥ 20 peticiones)',
        niveles: {
            INFO: '< 2 %',
            WARNING: '≥ 2 % y < 5 %',
            ERROR: '≥ 5 %'
        },
        accion: 'Abrir Fallos, ver motivo/estado y corregir sesión, CSRF o validación.'
    },
    {
        id: 'errores-tecnicos',
        nombre: 'Errores técnicos del servidor',
        metrica: '% de respuestas ≥ 500',
        unidad: '%',
        ventana: 'Últimos 5 minutos',
        persistencia: 'Se evalúa en cada refresco del panel (≥ 20 peticiones)',
        niveles: {
            INFO: '< 2 %',
            WARNING: '≥ 2 % y < 5 %',
            ERROR: '≥ 5 %'
        },
        accion: 'Revisar logs del servidor Node y detalle de Fallos técnicos.'
    },
    {
        id: 'cpu-proceso',
        nombre: 'CPU del proceso Node',
        metrica: '% CPU del proceso',
        unidad: '%',
        ventana: 'Última muestra local del proceso Node',
        persistencia: 'Lectura inmediata en Recursos',
        niveles: {
            INFO: '< 70 %',
            WARNING: '≥ 70 % y < 85 %',
            ERROR: '≥ 85 %'
        },
        accion: 'Bajar intensidad de la prueba o revisar procesos concurrentes en la máquina.'
    },
    {
        id: 'memoria-sistema',
        nombre: 'Memoria RAM ocupada del sistema',
        metrica: '% de RAM ocupada de la máquina; RSS de Node en MB como dato de diagnóstico',
        unidad: '%',
        ventana: 'Última muestra local de la máquina',
        persistencia: 'Nivel visible en Recursos al consultar métricas',
        niveles: { INFO: '< 70 %', WARNING: '≥ 70 % y < 85 %', ERROR: '≥ 85 %' },
        accion: 'Revisar RAM del sistema y RSS de Node, identificar procesos que consumen memoria y escalar a soporte si la presión continúa.'
    },
    {
        id: 'duplicados-ot',
        nombre: 'Identificadores de OT duplicados',
        metrica: 'Grupos duplicados de id_ot y codigo_ot en MongoDB',
        unidad: 'cantidad',
        ventana: 'Órdenes almacenadas al consultar métricas',
        persistencia: 'Se evalúa en cada consulta de métricas',
        niveles: { INFO: '0 duplicados', WARNING: 'No aplica', ERROR: '> 0 duplicados' },
        accion: 'Registrar las OT afectadas y escalar a soporte para revisar contadores e índices. Corregir los datos con respaldo y autorización.'
    },
    {
        id: 'coincidencia-historial',
        nombre: 'Coincidencia entre estado e historial de OT',
        metrica: '% de OT cuyo estado coincide con el último registro del historial',
        unidad: '%',
        ventana: 'Órdenes e historiales almacenados al consultar métricas',
        persistencia: 'Sin OT se informa INSUFICIENTE',
        niveles: { INFO: '100 %', WARNING: '≥ 99 % y < 100 %', ERROR: '< 99 %' },
        accion: 'Identificar las OT discrepantes, contrastar su historial y escalar a soporte. Registrar la recuperación después de verificar nuevamente.'
    },
    {
        id: 'operaciones-completadas',
        nombre: 'Operaciones completadas por minuto',
        metrica: 'Escrituras exitosas de cotización, aprobación y cambio de estado; no equivale a pedidos completos',
        unidad: 'ops/min',
        ventana: 'Último minuto',
        persistencia: 'Informativo; no hay línea base de demanda definida',
        niveles: { INFO: 'Conteo observado', WARNING: 'Sin umbral de demanda definido', ERROR: 'Sin umbral de demanda definido' },
        accion: 'Comparar con la demanda del turno y revisar latencia y fallos antes de atribuir una caída a falta de capacidad.'
    },
    {
        id: 'prueba-capacidad',
        nombre: 'Veredicto de prueba de capacidad',
        metrica: 'error % y p95 ms del panel de pruebas',
        unidad: 'PASS / FAIL / INSUFICIENTE',
        ventana: 'Duración de la prueba: 15, 30 o 60 s; lotes del documento de 600 s',
        persistencia: 'Al terminar la prueba',
        niveles: {
            INFO: 'PASS (error ≤ 1 % y p95 ≤ 3000 ms)',
            WARNING: 'Cancelada o insuficiente (sin llamadas o sin p95)',
            ERROR: 'FAIL (supera umbrales)'
        },
        accion: 'Conservar evidencia en Monitoreo 12.2 y registrar recuperación al normalizar métricas.'
    }
];

const PLAN_OPERATIVO = {
    titulo: 'Plan de monitoreo operativo',
    version: '1.0',
    objetivo: 'Detectar degradación en cotizaciones y órdenes de trabajo, asignar atención y dejar evidencia de la recuperación durante la operación.',
    alcance: 'Servidor Node y máquina local de la imprenta, APIs del flujo operativo e integridad de OT en MongoDB.',
    cobertura: 'El servidor captura solicitudes y muestrea recursos mientras está encendido. Evalúa los eventos al consultar Gestión de procesos y también periódicamente si se configura un intervalo. El envío de alertas por correo requiere habilitar SMTP y configurar destinatarios.',
    revisionOperativa: 'El administrador revisa el panel al iniciar y cerrar el turno, cada 5 minutos durante la operación y después de una alerta, un cambio o una prueba de capacidad.',
    asignacionTurno: 'Al iniciar el turno, registrar en una evidencia Preparar la persona titular y suplente del rol administrador, y el contacto de soporte técnico designado.',
    responsables: [
        { rol: 'Administrador del sistema', funcion: 'Consultar el panel, evaluar el impacto, registrar la atención y verificar la recuperación.' },
        { rol: 'Soporte técnico designado', funcion: 'Diagnosticar errores, recursos e integridad y ejecutar correcciones autorizadas.' },
        { rol: 'Responsable de operación de la imprenta', funcion: 'Priorizar pedidos afectados y coordinar continuidad cuando exista impacto operativo.' }
    ],
    respuestaPorNivel: [
        { nivel: 'INFO', plazo: 'Revisión ordinaria cada 5 minutos', accion: 'Continuar la operación y conservar el seguimiento habitual.' },
        { nivel: 'WARNING', plazo: 'Objetivo de atención: dentro de 15 minutos desde su detección', accion: 'El administrador revisa la métrica y las APIs afectadas, registra evidencia y escala a soporte si persiste o afecta pedidos.' },
        { nivel: 'ERROR', plazo: 'Objetivo de atención: inmediata, dentro de 5 minutos desde su detección', accion: 'El administrador contacta a soporte y al responsable de operación, identifica el impacto y coordina la contención autorizada.' },
        { nivel: 'INSUFICIENTE', plazo: 'En la revisión actual', accion: 'Comprobar que exista tráfico o datos suficientes; no declarar normalidad con muestras ausentes.' }
    ],
    recuperacion: 'Actualizar las métricas y confirmar dos revisiones consecutivas sin superar el umbral de la alerta. Registrar manualmente la evidencia Restablecer con hora, métrica antes y después, acción realizada y responsable. Si la muestra es insuficiente, mantener la verificación pendiente.',
    evidencia: 'Registrar fecha y hora de Lima, métrica y valor, nivel, APIs u OT afectadas, responsable que atendió, acciones, escalamiento y resultado. Conservar el informe de k6 cuando corresponda.',
    mantenimiento: 'Revisar el plan mensualmente y después de incidentes o cambios de capacidad. Los umbrales de operación y los criterios PASS/FAIL de k6 tienen propósitos distintos.'
};

const DETALLES_PLAN = {
    'latencia-operaciones': { captura: 'Cada respuesta de las APIs críticas', evaluacion: 'Al consultar métricas; ventana de 5 minutos y mínimo 20 observaciones por operación', canal: 'Tráfico, Fallos y Alertas' },
    'tasa-fallos-http': { captura: 'Cada respuesta HTTP', evaluacion: 'Al consultar métricas; ventana de 5 minutos y mínimo 20 peticiones', canal: 'Fallos y Alertas' },
    'errores-tecnicos': { captura: 'Cada respuesta HTTP', evaluacion: 'Al consultar métricas; ventana de 5 minutos y mínimo 20 peticiones', canal: 'Fallos y Alertas' },
    'cpu-proceso': { captura: 'Cada 5 segundos mientras el servidor está activo', evaluacion: 'Última muestra al consultar métricas', canal: 'Recursos; el nivel no genera un evento persistido en Alertas' },
    'memoria-sistema': { captura: 'Cada 5 segundos; RSS de Node se consulta al solicitar métricas', evaluacion: 'Última muestra al consultar métricas; el umbral se aplica a RAM ocupada de la máquina', canal: 'Recursos; el nivel no genera un evento persistido en Alertas' },
    'duplicados-ot': { captura: 'Consulta de OT almacenadas en MongoDB', evaluacion: 'Al abrir o actualizar el panel', canal: 'Integridad y Alertas' },
    'coincidencia-historial': { captura: 'Consulta de OT y su último historial en MongoDB', evaluacion: 'Al abrir o actualizar el panel; sin OT: INSUFICIENTE', canal: 'Integridad y Alertas' },
    'operaciones-completadas': { captura: 'Cada escritura HTTP exitosa clasificada', evaluacion: 'Al consultar métricas; conteo del último minuto', canal: 'Métricas del flujo; dato informativo sin alerta por baja demanda' },
    'prueba-capacidad': { captura: 'Durante cada ejecución de k6 o del motor de pruebas', evaluacion: 'Al terminar o cancelar la prueba', canal: 'Panel de pruebas, informe y evidencia de monitoreo' }
};

const REGLAS = REGLAS_BASE.map(regla => {
    const detalle = DETALLES_PLAN[regla.id];
    return {
        ...regla,
        ambito: regla.id === 'prueba-capacidad' ? 'Validación de capacidad' : 'Operación',
        responsable: 'Administrador del sistema',
        escalamiento: 'Soporte técnico designado; responsable de operación si hay pedidos afectados',
        periodicidad: {
            captura: detalle.captura,
            evaluacion: detalle.evaluacion,
            revisionOperativa: regla.id === 'prueba-capacidad' ? 'En cada prueba y después de restablecer el entorno' : PLAN_OPERATIVO.revisionOperativa
        },
        canal: detalle.canal,
        evidencia: PLAN_OPERATIVO.evidencia
    };
});

let evidencias = [];

function asegurarDirectorio() {
    const dir = path.dirname(ARCHIVO_EVIDENCIAS);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
}

function cargarEvidencias() {
    try {
        asegurarDirectorio();
        if (!fs.existsSync(ARCHIVO_EVIDENCIAS)) {
            evidencias = [];
            return;
        }
        const crudo = JSON.parse(fs.readFileSync(ARCHIVO_EVIDENCIAS, 'utf8'));
        evidencias = Array.isArray(crudo) ? crudo : [];
    } catch {
        evidencias = [];
    }
}

function guardarEvidencias() {
    asegurarDirectorio();
    fs.writeFileSync(ARCHIVO_EVIDENCIAS, JSON.stringify(evidencias.slice(0, LIMITE_EVIDENCIAS), null, 2));
}

function listarPoliticasMonitoreo() {
    return {
        estrategia: ESTRATEGIA,
        reglas: REGLAS,
        planOperativo: PLAN_OPERATIVO,
        evidenciaMinima: [
            'Configuración de la regla (esta pantalla)',
            'Registro del evento o veredicto de la prueba',
            'Resultado de la prueba controlada y recuperación'
        ]
    };
}

function listarEvidenciasMonitoreo(opciones = 20) {
    const opts = typeof opciones === 'number' ? { limite: opciones } : (opciones || {});
    const limite = Math.min(Math.max(Number(opts.limite) || 20, 1), LIMITE_EVIDENCIAS);
    const lista = filtrarPorRangoFecha(evidencias, {
        desde: opts.desde,
        hasta: opts.hasta
    });
    return lista.slice(0, limite);
}

function registrarEvidenciaMonitoreo({
    titulo,
    fase,
    nivel = 'INFO',
    detalle = '',
    prueba = null,
    responsable = 'administrador'
} = {}) {
    const fasesValidas = ['Preparar', 'Activar', 'Verificar', 'Restablecer', 'Evidenciar'];
    const registro = {
        id: `ev-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        en: new Date().toISOString(),
        titulo: String(titulo || 'Evidencia de monitoreo').slice(0, 160),
        fase: fasesValidas.includes(fase) ? fase : 'Evidenciar',
        nivel: ['INFO', 'WARNING', 'ERROR'].includes(nivel) ? nivel : 'INFO',
        detalle: String(detalle || '').slice(0, 500),
        responsable: String(responsable || 'administrador').slice(0, 80),
        prueba: prueba
            ? {
                escenario: prueba.escenario || null,
                vus: prueba.vus || null,
                veredicto: prueba.veredicto || prueba.informe?.veredicto || null,
                p95Ms: prueba.p95Ms ?? prueba.informe?.p95Ms ?? null,
                errorPorcentaje: prueba.errorPorcentaje ?? prueba.informe?.errorPorcentaje ?? null,
                rps: prueba.rps ?? prueba.informe?.rps ?? null,
                estado: prueba.estado || null
            }
            : null
    };

    evidencias.unshift(registro);
    if (evidencias.length > LIMITE_EVIDENCIAS) {
        evidencias.length = LIMITE_EVIDENCIAS;
    }
    guardarEvidencias();
    return registro;
}

cargarEvidencias();

module.exports = {
    listarPoliticasMonitoreo,
    listarEvidenciasMonitoreo,
    registrarEvidenciaMonitoreo,
    REGLAS,
    ESTRATEGIA
};

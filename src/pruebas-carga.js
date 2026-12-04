// nicole estubo aqui
const { spawn } = require('child_process');
const { argumentosConsolaK6, limpiarConsolaK6 } = require('./consola-k6');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { setTimeout: esperar } = require('timers/promises');
const {
    normalizarRolEjecucion,
    listarRolesEjecucionPrueba,
    iniciarSesionPrueba,
    validarCookiePrueba,
    detalleEtiquetaRol,
    DETALLE_PRUEBAS_POR_ROL
} = require('./sesion-prueba-carga');

const {
    listarPropuestasCapacidad,
    obtenerPropuestaCapacidad,
    obtenerLotePropuestaCapacidad,
    VUS_PRUEBA_LIBRE,
    DURACIONES_PRUEBA_LIBRE,
    listarVusDocumentoCapacidad
} = require('./propuesta-capacidad-doc');

const VUS_DOCUMENTO = listarVusDocumentoCapacidad();
const VUS_PERMITIDOS = [...new Set([...VUS_DOCUMENTO, ...VUS_PRUEBA_LIBRE])].sort((a, b) => a - b);
const DURACIONES_PERMITIDAS = [...new Set([600, ...DURACIONES_PRUEBA_LIBRE])].sort((a, b) => a - b);
const MAX_VUS_NODE = 100;

/** Umbrales para las pruebas con mediciones suficientes. */
const UMBRALES = {
    errorMaxPorcentaje: 1,
    p95MaxMs: 3000
};

/** Alineado al menú lateral de la web (módulo → pruebas k6). */
const CATALOGO_MODULOS = [
    { id: 'cotizaciones', titulo: 'Cotizaciones', icono: '📋', orden: 1 },
    { id: 'diseno', titulo: 'Cotizar mano de obra', icono: '🖌️', orden: 2 },
    { id: 'ordenes', titulo: 'Órdenes de Trabajo', icono: '🏭', orden: 3 },
    { id: 'sistema', titulo: 'Flujo de trabajo (cotiz., OT, diseño)', icono: '⚡', orden: 4 }
];

const PASO_PROPUESTA_DISENO = {
    metodo: 'PUT',
    ruta: '/api/cotizaciones/0/propuesta-diseno',
    usaCsrf: true,
    usarContexto: 'propuesta-diseno',
    sesionDiseno: true,
    body: { mano_obra_diseño: 150 }
};

const ESCENARIOS = {
    'flujo-cotizador': {
        id: 'flujo-cotizador',
        modulo: 'cotizaciones',
        menuEtiqueta: 'Crear cotización + listados',
        nombre: 'Cotizador — flujo de trabajo',
        descripcion: 'Bandejas y listados del cotizador (sin dashboard ni administración).',
        tipo: 'lectura',
        orden: 1,
        pasos: [
            { metodo: 'GET', ruta: '/api/tarifas' },
            { metodo: 'GET', ruta: '/api/cotizaciones' },
            { metodo: 'GET', ruta: '/api/cotizaciones/pendientes-aprobacion' },
            { metodo: 'GET', ruta: '/api/cotizaciones/pendientes-disenador' }
        ]
    },
    'consulta-cotizaciones': {
        id: 'consulta-cotizaciones',
        modulo: 'cotizaciones',
        menuEtiqueta: 'Todas las bandejas del menú',
        nombre: 'Cotizaciones — pendientes e historiales',
        descripcion: 'Pendientes diseño/aprobación y historiales aprobados/rechazados.',
        tipo: 'lectura',
        orden: 2,
        pasos: [
            { metodo: 'GET', ruta: '/api/cotizaciones' },
            { metodo: 'GET', ruta: '/api/cotizaciones/pendientes-aprobacion' },
            { metodo: 'GET', ruta: '/api/cotizaciones/diseno-pendientes' },
            { metodo: 'GET', ruta: '/api/cotizaciones/pendientes-disenador' },
            { metodo: 'GET', ruta: '/api/cotizaciones/historial/aprobadas' },
            { metodo: 'GET', ruta: '/api/cotizaciones/historial/rechazadas' }
        ]
    },
    'propuesta-1-registro-cotizacion-ot': {
        id: 'propuesta-1-registro-cotizacion-ot',
        modulo: 'cotizaciones',
        menuEtiqueta: 'Propuesta doc. — cotización + OT',
        nombre: 'Propuesta 1 — registrar cotización y generar OT',
        descripcion:
            'Registrar cotización, enviar propuesta desde Diseño, aprobar para generar una OT y consultar órdenes.',
        tipo: 'escritura',
        creaDatos: true,
        propuestaCapacidadId: 'propuesta-1',
        orden: 0,
        pasos: [
            { metodo: 'GET', ruta: '/api/clientes?pagina=1&porPagina=20', capturar: 'clientes' },
            { metodo: 'GET', ruta: '/api/tarifas', capturar: 'tarifas' },
            { metodo: 'GET', ruta: '/api/csrf-token', extraerCsrf: true },
            {
                metodo: 'POST',
                ruta: '/api/cotizaciones',
                usaCsrf: true,
                usarContexto: 'cotizacion',
                exitoSi: 'sin-5xx'
            },
            PASO_PROPUESTA_DISENO,
            {
                metodo: 'PATCH',
                ruta: '/api/cotizaciones/0/aprobar',
                usaCsrf: true,
                usarContexto: 'aprobar',
                body: {}
            },
            { metodo: 'GET', ruta: '/api/ordenes-trabajo?pagina=1' }
        ]
    },
    'generacion-cotizacion': {
        id: 'generacion-cotizacion',
        modulo: 'cotizaciones',
        menuEtiqueta: 'Crear cotización (escritura)',
        nombre: 'Generar cotizaciones (crea datos)',
        descripcion:
            'POST real de cotización con cliente y tarifa existentes. Sí crea registros bajo estrés.',
        tipo: 'escritura',
        creaDatos: true,
        orden: 3,
        pasos: [
            { metodo: 'GET', ruta: '/api/clientes?pagina=1&porPagina=20', capturar: 'clientes' },
            { metodo: 'GET', ruta: '/api/tarifas', capturar: 'tarifas' },
            { metodo: 'GET', ruta: '/api/csrf-token', extraerCsrf: true },
            {
                metodo: 'POST',
                ruta: '/api/cotizaciones',
                usaCsrf: true,
                usarContexto: 'cotizacion',
                exitoSi: 'sin-5xx'
            },
            { metodo: 'GET', ruta: '/api/cotizaciones' }
        ]
    },
    'escritura-aprobacion': {
        id: 'escritura-aprobacion',
        modulo: 'cotizaciones',
        menuEtiqueta: 'Pendientes de aprobación',
        nombre: 'Aprobar cotización (estrés PATCH)',
        descripcion:
            'Toma una cotización pendiente real del listado y ejecuta PATCH aprobar (sin ID inventado).',
        tipo: 'escritura',
        orden: 4,
        pasos: [
            { metodo: 'GET', ruta: '/api/cotizaciones/pendientes-aprobacion', capturar: 'pendiente-cotizacion' },
            { metodo: 'GET', ruta: '/api/csrf-token', extraerCsrf: true },
            {
                metodo: 'PATCH',
                ruta: '/api/cotizaciones/0/aprobar',
                usaCsrf: true,
                usarContexto: 'aprobar',
                body: {},
                exitoSi: 'sin-5xx'
            }
        ]
    },
    'cotizar-mano-obra': {
        id: 'cotizar-mano-obra',
        modulo: 'diseno',
        menuEtiqueta: 'Cotizar mano de obra',
        nombre: 'Cotizar mano de obra — bandeja diseño',
        descripcion:
            'Misma vista del diseñador/admin: cotizaciones pendientes de evaluación de mano de obra.',
        tipo: 'lectura',
        orden: 1,
        pasos: [
            { metodo: 'GET', ruta: '/api/cotizaciones/diseno-pendientes' }
        ]
    },
    'mano-obra-propuesta': {
        id: 'mano-obra-propuesta',
        modulo: 'diseno',
        menuEtiqueta: 'Enviar propuesta (estrés)',
        nombre: 'Propuesta de mano de obra (estrés PUT)',
        descripcion:
            'Lista diseño pendientes y PUT propuesta sobre la primera cotización real encontrada.',
        tipo: 'escritura',
        orden: 2,
        pasos: [
            { metodo: 'GET', ruta: '/api/cotizaciones/diseno-pendientes', capturar: 'diseno-pendiente' },
            { metodo: 'GET', ruta: '/api/csrf-token', extraerCsrf: true },
            {
                metodo: 'PUT',
                ruta: '/api/cotizaciones/0/propuesta-diseno',
                usaCsrf: true,
                usarContexto: 'propuesta-diseno',
                body: { mano_obra_diseño: 150 },
                exitoSi: 'sin-5xx'
            }
        ]
    },
    'menu-ot-activas': {
        id: 'menu-ot-activas',
        modulo: 'ordenes',
        menuEtiqueta: 'Activas',
        nombre: 'OT activas',
        descripcion: 'Listado de órdenes en proceso (vista Activas del menú).',
        tipo: 'lectura',
        orden: 1,
        pasos: [
            { metodo: 'GET', ruta: '/api/ordenes-trabajo?pagina=1' }
        ]
    },
    'menu-ot-revision': {
        id: 'menu-ot-revision',
        modulo: 'ordenes',
        menuEtiqueta: 'En revisión',
        nombre: 'OT en revisión',
        descripcion: 'Órdenes en estado En Revisión (misma vista del menú).',
        tipo: 'lectura',
        orden: 2,
        pasos: [
            { metodo: 'GET', ruta: '/api/ordenes-trabajo?pagina=1&estado=En%20Revisi%C3%B3n' }
        ]
    },
    'menu-ot-historial': {
        id: 'menu-ot-historial',
        modulo: 'ordenes',
        menuEtiqueta: 'Historial',
        nombre: 'Historial de OT',
        descripcion: 'OT finalizadas/entregadas (historial=true).',
        tipo: 'lectura',
        orden: 3,
        pasos: [
            { metodo: 'GET', ruta: '/api/ordenes-trabajo?pagina=1&historial=true' }
        ]
    },
    'consulta-ordenes': {
        id: 'consulta-ordenes',
        modulo: 'ordenes',
        menuEtiqueta: 'Todas las vistas OT + roles',
        nombre: 'OT — listados completos',
        descripcion: 'Activas, historiales diseñador/maquinista y perfil en un solo test.',
        tipo: 'lectura',
        orden: 4,
        pasos: [
            { metodo: 'GET', ruta: '/api/ordenes-trabajo' },
            { metodo: 'GET', ruta: '/api/ordenes-trabajo/historial-maquinista' },
            { metodo: 'GET', ruta: '/api/ordenes-trabajo/historial-disenador' }
        ]
    },
    'escritura-estado-ot': {
        id: 'escritura-estado-ot',
        modulo: 'ordenes',
        menuEtiqueta: 'Cambio de estado',
        nombre: 'Cambio estado OT (estrés PATCH)',
        descripcion: 'Lista OT y cambia estado de una en Pendiente (ID real).',
        tipo: 'escritura',
        orden: 5,
        pasos: [
            { metodo: 'GET', ruta: '/api/ordenes-trabajo?pagina=1', capturar: 'ot-pendiente' },
            { metodo: 'GET', ruta: '/api/csrf-token', extraerCsrf: true },
            {
                metodo: 'PATCH',
                ruta: '/api/ordenes-trabajo/0/estado',
                usaCsrf: true,
                usarContexto: 'estado-ot',
                body: { estado_nuevo: 'En Diseño' },
                exitoSi: 'sin-5xx'
            }
        ]
    },
    'flujo-trabajo': {
        id: 'flujo-trabajo',
        modulo: 'sistema',
        menuEtiqueta: 'Cotizaciones + OT + diseño',
        nombre: 'Flujo de trabajo (solo módulos operativos)',
        descripcion:
            'Lectura de cotizaciones, mano de obra y órdenes. Sin dashboard, usuarios ni listado de clientes.',
        tipo: 'lectura',
        orden: 1,
        pasos: [
            { metodo: 'GET', ruta: '/api/cotizaciones' },
            { metodo: 'GET', ruta: '/api/cotizaciones/pendientes-aprobacion' },
            { metodo: 'GET', ruta: '/api/cotizaciones/diseno-pendientes' },
            { metodo: 'GET', ruta: '/api/cotizaciones/pendientes-disenador' },
            { metodo: 'GET', ruta: '/api/cotizaciones/historial/aprobadas' },
            { metodo: 'GET', ruta: '/api/ordenes-trabajo' },
            { metodo: 'GET', ruta: '/api/ordenes-trabajo/historial-disenador' },
            { metodo: 'GET', ruta: '/api/ordenes-trabajo/historial-maquinista' }
        ]
    },
    'proceso-completo': {
        id: 'proceso-completo',
        modulo: 'sistema',
        menuEtiqueta: 'Flujo de negocio completo',
        nombre: 'Proceso completo del sistema',
        descripcion:
            'Flujo operativo: bandejas de cotización/OT/diseño + escrituras. Clientes/tarifas solo para el POST.',
        tipo: 'completo',
        creaDatos: true,
        orden: 2,
        pasos: [
            { metodo: 'GET', ruta: '/api/cotizaciones' },
            { metodo: 'GET', ruta: '/api/cotizaciones/pendientes-aprobacion' },
            { metodo: 'GET', ruta: '/api/cotizaciones/diseno-pendientes' },
            { metodo: 'GET', ruta: '/api/cotizaciones/pendientes-disenador' },
            { metodo: 'GET', ruta: '/api/ordenes-trabajo' },
            { metodo: 'GET', ruta: '/api/cotizaciones/historial/aprobadas' },
            { metodo: 'GET', ruta: '/api/cotizaciones/historial/rechazadas' },
            { metodo: 'GET', ruta: '/api/clientes?pagina=1&porPagina=5', capturar: 'clientes' },
            { metodo: 'GET', ruta: '/api/tarifas', capturar: 'tarifas' },
            { metodo: 'GET', ruta: '/api/csrf-token', extraerCsrf: true },
            {
                metodo: 'POST',
                ruta: '/api/cotizaciones',
                usaCsrf: true,
                usarContexto: 'cotizacion',
                exitoSi: 'sin-5xx'
            },
            PASO_PROPUESTA_DISENO,
            {
                metodo: 'PATCH',
                ruta: '/api/cotizaciones/0/aprobar',
                usaCsrf: true,
                usarContexto: 'aprobar',
                body: {}
            },
            {
                metodo: 'PATCH',
                ruta: '/api/ordenes-trabajo/0/estado',
                usaCsrf: true,
                usarContexto: 'estado-ot',
                body: { estado_nuevo: 'En Diseño' },
                exitoSi: 'sin-5xx'
            }
        ]
    },
    'gestion-admin-documento': {
        id: 'gestion-admin-documento',
        modulo: 'sistema',
        menuEtiqueta: 'Gestión administrador (documento)',
        nombre: 'Administrador — gestión de usuarios y OT',
        descripcion:
            'Propuesta 2: sesión administrador consultando usuarios, métricas de procesos y OT.',
        tipo: 'lectura',
        orden: 4,
        pasos: [
            { metodo: 'GET', ruta: '/api/usuarios' },
            { metodo: 'GET', ruta: '/api/procesos/metricas' },
            { metodo: 'GET', ruta: '/api/ordenes-trabajo?pagina=1' },
            { metodo: 'GET', ruta: '/api/cotizaciones?pagina=1' }
        ]
    },
    'estres-total': {
        id: 'estres-total',
        modulo: 'sistema',
        menuEtiqueta: 'Estrés del flujo de trabajo',
        nombre: 'Estrés total — solo trabajo',
        descripcion:
            'Máxima presión en cotizaciones, diseño, OT y escrituras. Sin dashboard ni administración.',
        tipo: 'estres',
        creaDatos: true,
        orden: 3,
        pasos: [
            { metodo: 'GET', ruta: '/api/cotizaciones' },
            { metodo: 'GET', ruta: '/api/cotizaciones/pendientes-aprobacion' },
            { metodo: 'GET', ruta: '/api/cotizaciones/diseno-pendientes' },
            { metodo: 'GET', ruta: '/api/cotizaciones/pendientes-disenador' },
            { metodo: 'GET', ruta: '/api/ordenes-trabajo' },
            { metodo: 'GET', ruta: '/api/ordenes-trabajo/historial-maquinista' },
            { metodo: 'GET', ruta: '/api/ordenes-trabajo/historial-disenador' },
            { metodo: 'GET', ruta: '/api/cotizaciones/historial/aprobadas' },
            { metodo: 'GET', ruta: '/api/cotizaciones/historial/rechazadas' },
            { metodo: 'GET', ruta: '/api/clientes?pagina=1&porPagina=5', capturar: 'clientes' },
            { metodo: 'GET', ruta: '/api/tarifas', capturar: 'tarifas' },
            { metodo: 'GET', ruta: '/api/csrf-token', extraerCsrf: true },
            {
                metodo: 'POST',
                ruta: '/api/cotizaciones',
                usaCsrf: true,
                usarContexto: 'cotizacion',
                exitoSi: 'sin-5xx'
            },
            PASO_PROPUESTA_DISENO,
            {
                metodo: 'PATCH',
                ruta: '/api/cotizaciones/0/aprobar',
                usaCsrf: true,
                usarContexto: 'aprobar',
                body: {}
            },
            {
                metodo: 'PATCH',
                ruta: '/api/ordenes-trabajo/0/estado',
                usaCsrf: true,
                usarContexto: 'estado-ot',
                body: { estado_nuevo: 'En Diseño' },
                exitoSi: 'sin-5xx'
            }
        ]
    }
};

/** Roles operativos del negocio (sin administrador). */
const ROLES_OPERATIVOS_PRUEBA = ['cotizador', 'diseñador', 'maquinista'];

const MODULO_POR_ROL_OPERATIVO = {
    cotizador: 'cotizaciones',
    diseñador: 'diseno',
    maquinista: 'ordenes'
};

/** Escenario por defecto al probar un solo rol (módulo aislado). */
const ESCENARIO_DEFECTO_POR_ROL_OPERATIVO = {
    cotizador: 'flujo-cotizador',
    diseñador: 'cotizar-mano-obra',
    maquinista: 'menu-ot-activas'
};

/** Flujos «sistema» que con rol administrador ejecutan VU por cada rol operativo. */
const ESCENARIOS_MULTIRROL_ADMIN = new Set([
    'proceso-completo',
    'estres-total',
    'flujo-trabajo'
]);

/** Propuesta 2 del documento: 4 sesiones concurrentes (1 VU por rol). */
const PASOS_MULTIRROL_DOCUMENTO_P2 = [
    {
        rol: 'cotizador',
        escenarioId: 'generacion-cotizacion',
        modulo: 'cotizaciones',
        vus: 1,
        tarea: 'Registra pedidos (cotizaciones)'
    },
    {
        rol: 'diseñador',
        escenarioId: 'mano-obra-propuesta',
        modulo: 'diseno',
        vus: 1,
        tarea: 'Consulta y actualiza mano de obra / diseño'
    },
    {
        rol: 'maquinista',
        escenarioId: 'escritura-estado-ot',
        modulo: 'ordenes',
        vus: 1,
        tarea: 'Registra avances de impresión (estado OT)'
    },
    {
        rol: 'administrador',
        escenarioId: 'gestion-admin-documento',
        modulo: 'sistema',
        vus: 1,
        tarea: 'Gestión de usuarios y supervisión'
    }
];

function planEjecucionPrueba(rolEjecutar, escenarioId, opciones = {}) {
    const propuestaId = opciones.propuestaCapacidadId || null;

    if (propuestaId === 'propuesta-1') {
        return {
            ok: true,
            modo: 'simple',
            documento: propuestaId,
            rol: 'cotizador',
            escenarioId: 'propuesta-1-registro-cotizacion-ot',
            ritmoUnaOperacionPorMinuto: true
        };
    }

    if (propuestaId === 'propuesta-2') {
        return {
            ok: true,
            modo: 'multirrol',
            documento: propuestaId,
            sesionesConcurrentes: 4,
            vusPorRol: opciones.vusPorRolLote ?? 1,
            pasos: PASOS_MULTIRROL_DOCUMENTO_P2.map(paso => ({
                ...paso,
                vus: opciones.vusPorRolLote ?? paso.vus
            }))
        };
    }

    const rol = normalizarRolEjecucion(rolEjecutar);
    const escenario = ESCENARIOS[escenarioId];
    if (!escenario) {
        return { ok: false, error: 'Escenario no válido.' };
    }

    if (rol === 'administrador') {
        if (
            ESCENARIOS_MULTIRROL_ADMIN.has(escenarioId) ||
            (escenario.modulo === 'sistema' && !escenarioId.startsWith('propuesta'))
        ) {
            return {
                ok: true,
                modo: 'multirrol',
                pasos: ROLES_OPERATIVOS_PRUEBA.map(rolOperativo => ({
                    rol: rolOperativo,
                    escenarioId: ESCENARIO_DEFECTO_POR_ROL_OPERATIVO[rolOperativo],
                    modulo: MODULO_POR_ROL_OPERATIVO[rolOperativo]
                }))
            };
        }
        return {
            ok: true,
            modo: 'simple',
            rol,
            escenarioId: escenario.id
        };
    }

    const moduloEsperado = MODULO_POR_ROL_OPERATIVO[rol];
    let escenarioEfectivo = escenario.id;
    if (escenario.modulo !== moduloEsperado) {
        escenarioEfectivo = ESCENARIO_DEFECTO_POR_ROL_OPERATIVO[rol];
    }
    return {
        ok: true,
        modo: 'simple',
        rol,
        escenarioId: escenarioEfectivo,
        escenarioAjustado: escenarioEfectivo !== escenario.id,
        moduloEsperado
    };
}

function combinarResumenesK6(resumenes) {
    const validos = (resumenes || []).filter(Boolean);
    if (!validos.length) return null;

    const completadas = validos.reduce((suma, item) => suma + (Number(item.completadas) || 0), 0);
    const exitosas = validos.reduce((suma, item) => suma + (Number(item.exitosas) || 0), 0);
    const fallidas = validos.reduce((suma, item) => suma + (Number(item.fallidas) || 0), 0);
    const p95Lista = validos.map(item => normalizarP95(item.p95Ms));
    const p95Ms = validos.length === resumenes.length && p95Lista.every(valor => valor !== null)
        ? Math.max(...p95Lista)
        : null;
    const rps = validos.reduce((suma, item) => suma + (Number(item.rps) || 0), 0);

    let errorPorcentaje = null;
    const conError = validos.filter(item => item.errorPorcentaje !== null && item.errorPorcentaje !== undefined);
    if (conError.length) {
        const totalPeso = conError.reduce((suma, item) => suma + (Number(item.completadas) || 0), 0);
        if (totalPeso > 0) {
            errorPorcentaje = conError.reduce(
                (suma, item) =>
                    suma + (Number(item.errorPorcentaje) || 0) * (Number(item.completadas) || 0),
                0
            ) / totalPeso;
        }
    }
    if (errorPorcentaje === null && completadas > 0) {
        errorPorcentaje = (fallidas / completadas) * 100;
    }

    return {
        completadas,
        exitosas,
        fallidas,
        p95Ms,
        rps,
        errorPorcentaje
    };
}

let pruebaActual = null;
let procesoK6 = null;
let procesosK6 = [];
const ARCHIVO_ULTIMA_PRUEBA = path.join(__dirname, '..', 'data', 'ultima-prueba-capacidad.json');
let ultimaPruebaGuardada = null;

function guardarUltimaPrueba(snapshot) {
    try {
        const carpeta = path.dirname(ARCHIVO_ULTIMA_PRUEBA);
        if (!fs.existsSync(carpeta)) fs.mkdirSync(carpeta, { recursive: true });
        const copia = JSON.parse(JSON.stringify(snapshot));
        delete copia.log;
        fs.writeFileSync(ARCHIVO_ULTIMA_PRUEBA, JSON.stringify(copia, null, 2), 'utf8');
        ultimaPruebaGuardada = copia;
    } catch (error) {
        console.error('❌ No se pudo guardar la última prueba:', error.message);
    }
}

function cargarUltimaPruebaDesdeArchivo() {
    try {
        if (!fs.existsSync(ARCHIVO_ULTIMA_PRUEBA)) return null;
        const datos = JSON.parse(fs.readFileSync(ARCHIVO_ULTIMA_PRUEBA, 'utf8'));
        ultimaPruebaGuardada = revisarAprobacionGuardada(datos);
        return ultimaPruebaGuardada;
    } catch {
        return null;
    }
}

const ESTADOS_INFORME_EXPORTABLE = ['terminada', 'cancelada', 'error'];

function ultimaPruebaPersistida() {
    return ultimaPruebaGuardada || cargarUltimaPruebaDesdeArchivo();
}

function enriquecerPruebaParaInforme(prueba) {
    if (!prueba) return null;
    const copia = { ...prueba, umbrales: { ...UMBRALES } };
    if (copia.informe) return revisarAprobacionGuardada(copia);

    const duracionSegundos = copia.iniciadaEn && copia.finalizadaEn
        ? Math.max(
            1,
            (new Date(copia.finalizadaEn).getTime() - new Date(copia.iniciadaEn).getTime()) / 1000
        )
        : (copia.duracionSegundos || 0);

    copia.informe = calcularInforme({
        completadas: copia.completadas,
        exitosas: copia.exitosas,
        fallidas: copia.fallidas,
        latenciasMs: copia.latenciasMs || [],
        duracionSegundos
    });
    return copia;
}

function obtenerPruebaParaInforme() {
    if (pruebaActual && ESTADOS_INFORME_EXPORTABLE.includes(pruebaActual.estado)) {
        return enriquecerPruebaParaInforme(pruebaActual);
    }
    const guardada = ultimaPruebaPersistida();
    if (guardada && ESTADOS_INFORME_EXPORTABLE.includes(guardada.estado)) {
        return enriquecerPruebaParaInforme(guardada);
    }
    return null;
}

function detenerUnProcesoK6(hijo) {
    if (!hijo) return;
    try {
        if (process.platform === 'win32' && hijo.pid) {
            spawn('taskkill', ['/pid', String(hijo.pid), '/T', '/F'], {
                shell: true,
                windowsHide: true
            });
        } else {
            hijo.kill('SIGTERM');
        }
    } catch {
        try {
            hijo.kill('SIGKILL');
        } catch {
            // Si ya terminó, no hay nada que detener.
        }
    }
}

function detenerProcesoK6() {
    const hijos = [
        ...(procesoK6 ? [procesoK6] : []),
        ...procesosK6
    ];
    procesoK6 = null;
    procesosK6 = [];
    for (const hijo of hijos) {
        detenerUnProcesoK6(hijo);
    }
}

function percentil95(valores) {
    if (!valores.length) return null;
    const ordenados = [...valores].sort((a, b) => a - b);
    const indice = Math.ceil(0.95 * ordenados.length) - 1;
    return ordenados[Math.max(0, indice)];
}

function normalizarP95(valor) {
    if (typeof valor !== 'number' && (typeof valor !== 'string' || !valor.trim())) return null;
    const milisegundos = Number(valor);
    return Number.isFinite(milisegundos) && milisegundos >= 0 ? milisegundos : null;
}

function redondear(valor, decimales = 2) {
    if (valor === null || valor === undefined || Number.isNaN(Number(valor))) return null;
    const factor = 10 ** decimales;
    return Math.round(Number(valor) * factor) / factor;
}

function evaluarExito(paso, estado) {
    if (paso.exitoSi === 'sin-5xx') {
        return estado > 0 && estado < 500;
    }
    return estado >= 200 && estado < 400;
}

function calcularInforme({
    completadas = 0,
    exitosas = 0,
    fallidas = 0,
    latenciasMs = [],
    duracionSegundos = 0,
    p95MsExterno,
    rpsExterno = null,
    errorPorcentajeExterno = null
} = {}) {
    const total = Math.max(0, Number(completadas) || (exitosas + fallidas));
    const errorPorcentaje = errorPorcentajeExterno !== null && errorPorcentajeExterno !== undefined
        ? Number(errorPorcentajeExterno)
        : (total > 0 ? (fallidas / total) * 100 : 0);
    const p95Ms = total === 0 ? null : normalizarP95(p95MsExterno === undefined
        ? percentil95(latenciasMs.map(normalizarP95).filter(valor => valor !== null))
        : p95MsExterno);
    const rps = rpsExterno !== null && rpsExterno !== undefined
        ? Number(rpsExterno)
        : (duracionSegundos > 0 ? total / duracionSegundos : 0);

    const cumpleError = errorPorcentaje <= UMBRALES.errorMaxPorcentaje;
    let veredicto = 'INSUFICIENTE';
    if (p95Ms !== null) {
        veredicto = cumpleError && p95Ms <= UMBRALES.p95MaxMs ? 'PASS' : 'FAIL';
    }

    const motivos = [];
    if (total === 0) motivos.push('No se registraron llamadas');
    if (!cumpleError) {
        motivos.push(
            `Tasa de error ${redondear(errorPorcentaje, 2)}% > ${UMBRALES.errorMaxPorcentaje}%`
        );
    }
    if (p95Ms === null) {
        motivos.push('No se registró la latencia p95');
    } else if (p95Ms > UMBRALES.p95MaxMs) {
        motivos.push(`p95 ${redondear(p95Ms, 0)} ms > ${UMBRALES.p95MaxMs} ms`);
    }

    return {
        veredicto,
        p95Ms: p95Ms === null ? null : redondear(p95Ms, 0),
        errorPorcentaje: redondear(errorPorcentaje, 2),
        rps: redondear(rps, 1),
        completadas: total,
        exitosas,
        fallidas,
        umbrales: { ...UMBRALES },
        motivos
    };
}

function listarEscenarios() {
    const ordenModulo = new Map(CATALOGO_MODULOS.map(modulo => [modulo.id, modulo.orden]));
    return Object.values(ESCENARIOS)
        .sort((a, b) => {
            const ma = ordenModulo.get(a.modulo || 'sistema') || 99;
            const mb = ordenModulo.get(b.modulo || 'sistema') || 99;
            if (ma !== mb) return ma - mb;
            return (a.orden || 0) - (b.orden || 0);
        })
        .map(escenario => ({
            id: escenario.id,
            modulo: escenario.modulo || 'sistema',
            menuEtiqueta: escenario.menuEtiqueta || escenario.nombre,
            nombre: escenario.nombre,
            descripcion: escenario.descripcion,
            tipo: escenario.tipo || 'lectura',
            creaDatos: Boolean(escenario.creaDatos),
            propuestaCapacidadId: escenario.propuestaCapacidadId || null,
            apis: escenario.pasos
                .filter(paso => !paso.extraerCsrf)
                .map(paso => `${paso.metodo} ${String(paso.ruta).split('?')[0]}`)
        }));
}

function listarCatalogoPruebas() {
    return {
        modulos: CATALOGO_MODULOS,
        escenarios: listarEscenarios(),
        rolesEjecucion: listarRolesEjecucionPrueba(),
        rolEjecucionPorDefecto: 'administrador',
        propuestasCapacidad: listarPropuestasCapacidad({ completo: true }),
        vusLibres: VUS_PRUEBA_LIBRE,
        vusDocumento: VUS_DOCUMENTO,
        duracionesLibres: DURACIONES_PRUEBA_LIBRE,
        duracionDocumento: 600
    };
}

function fechaRequeridaPrueba() {
    const fecha = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const yyyy = fecha.getFullYear();
    const mm = String(fecha.getMonth() + 1).padStart(2, '0');
    const dd = String(fecha.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

function armarBodyCotizacion(contexto = {}) {
    const cliente = contexto.cliente;
    const tarifa = contexto.tarifa;
    if (!cliente?.id_cliente || !tarifa) return null;

    return {
        id_cliente: Number(cliente.id_cliente),
        tipo_producto: tarifa.tipo_producto,
        tamaño: tarifa.tamaño,
        material: tarifa.material,
        impresion: tarifa.tipo_impresion || tarifa.impresion,
        color: 'Full color',
        caras: tarifa.caras || 1,
        acabado: 'Ninguno',
        sangrado: false,
        cantidad: 1000,
        fecha_requerida: fechaRequeridaPrueba(),
        hora_requerida: '10:00',
        observaciones: 'Prueba de capacidad — cotización ficticia (solo carga)'
    };
}

async function asegurarContextoCotizacion(baseUrl, cookie, contexto, csrf) {
    if (contexto.cliente && contexto.tarifa) return csrf;
    let token = csrf;
    if (!contexto.cliente) {
        const r = await pedir(
            baseUrl,
            cookie,
            { metodo: 'GET', ruta: '/api/clientes?pagina=1&porPagina=10' },
            token
        );
        if (r.csrfToken) token = r.csrfToken;
        aplicarCaptura({ capturar: 'clientes' }, r, contexto);
    }
    if (!contexto.tarifa) {
        const r = await pedir(baseUrl, cookie, { metodo: 'GET', ruta: '/api/tarifas' }, token);
        if (r.csrfToken) token = r.csrfToken;
        aplicarCaptura({ capturar: 'tarifas' }, r, contexto);
    }
    return token;
}

function obtenerVentanaUltimaPrueba() {
    let fuente = null;
    if (pruebaActual?.estado === 'corriendo' && pruebaActual.iniciadaEn) {
        fuente = pruebaActual;
    } else if (
        pruebaActual &&
        ESTADOS_INFORME_EXPORTABLE.includes(pruebaActual.estado) &&
        pruebaActual.iniciadaEn
    ) {
        fuente = pruebaActual;
    } else {
        const guardada = ultimaPruebaPersistida();
        if (guardada?.iniciadaEn && ESTADOS_INFORME_EXPORTABLE.includes(guardada.estado)) {
            fuente = guardada;
        }
    }
    if (!fuente?.iniciadaEn) return null;
    return {
        desde: fuente.iniciadaEn,
        hasta: fuente.finalizadaEn || new Date().toISOString(),
        escenarioId: fuente.escenarioId,
        escenario: fuente.escenario
    };
}

function obtenerEstadoPrueba() {
    if (pruebaActual?.estado === 'corriendo') {
        return { ...pruebaActual, umbrales: { ...UMBRALES }, exportableInforme: false };
    }
    if (pruebaActual && ESTADOS_INFORME_EXPORTABLE.includes(pruebaActual.estado)) {
        return {
            ...enriquecerPruebaParaInforme(pruebaActual),
            umbrales: { ...UMBRALES },
            exportableInforme: true
        };
    }
    const guardada = ultimaPruebaPersistida();
    if (guardada && ESTADOS_INFORME_EXPORTABLE.includes(guardada.estado)) {
        return {
            ...enriquecerPruebaParaInforme(guardada),
            umbrales: { ...UMBRALES },
            exportableInforme: true,
            desdePersistencia: true
        };
    }
    if (pruebaActual) {
        return { ...pruebaActual, umbrales: { ...UMBRALES }, exportableInforme: false };
    }
    return {
        estado: 'idle',
        mensaje: 'No hay una prueba en curso.',
        umbrales: { ...UMBRALES },
        exportableInforme: false
    };
}

function k6Disponible() {
    return new Promise(resolver => {
        const proceso = spawn('k6', ['version'], { shell: true, windowsHide: true });
        let salida = '';
        proceso.stdout.on('data', dato => {
            salida += String(dato);
        });
        proceso.on('error', () => resolver({ ok: false }));
        proceso.on('close', codigo => {
            resolver({
                ok: codigo === 0,
                version: salida.trim() || null
            });
        });
    });
}

async function pedir(baseUrl, cookie, paso, csrfToken = null) {
    const inicio = Date.now();
    const rutaLimpia = String(paso.ruta || '').split('?')[0];
    try {
        const headers = {
            Cookie: cookie,
            Accept: 'application/json'
        };
        if (paso.usaCsrf && csrfToken) {
            headers['X-CSRF-Token'] = csrfToken;
        }
        if (paso.body !== undefined) {
            headers['Content-Type'] = 'application/json';
        }

        const respuesta = await fetch(`${baseUrl}${paso.ruta}`, {
            method: paso.metodo,
            headers,
            body: paso.body !== undefined ? JSON.stringify(paso.body) : undefined
        });

        let csrfNuevo = csrfToken;
        let datos = null;
        const necesitaJson =
            paso.extraerCsrf ||
            paso.capturar ||
            paso.leerJson ||
            ['POST', 'PATCH', 'PUT'].includes(paso.metodo);
        if (necesitaJson) {
            try {
                datos = await respuesta.json();
                if (paso.extraerCsrf) csrfNuevo = datos.csrfToken || csrfToken;
            } catch {
                // Si no hay JSON, se conserva el token previo.
            }
        }

        return {
            ok: evaluarExito(paso, respuesta.status),
            estado: respuesta.status,
            duracionMs: Date.now() - inicio,
            ruta: rutaLimpia,
            metodo: paso.metodo,
            csrfToken: csrfNuevo,
            datos
        };
    } catch (error) {
        return {
            ok: false,
            estado: 0,
            duracionMs: Date.now() - inicio,
            ruta: rutaLimpia,
            metodo: paso.metodo,
            error: error.message,
            csrfToken,
            datos: null
        };
    }
}

function registrarMuestraPrueba(resultado) {
    if (!pruebaActual) return;
    pruebaActual.completadas += 1;
    if (resultado.ok) pruebaActual.exitosas += 1;
    else pruebaActual.fallidas += 1;
    pruebaActual.latenciasMs.push(resultado.duracionMs);
    pruebaActual.ultima = {
        en: new Date().toISOString(),
        ok: resultado.ok,
        estado: resultado.estado,
        duracionMs: resultado.duracionMs,
        ruta: resultado.ruta,
        metodo: resultado.metodo,
        error: resultado.error || null
    };
}

function aplicarCaptura(paso, resultado, contexto) {
    if (!paso.capturar || !resultado?.datos) return;
    const datos = resultado.datos;
    if (paso.capturar === 'clientes') {
        const lista = datos.clientes || [];
        if (lista[0]) contexto.cliente = lista[0];
        return;
    }
    if (paso.capturar === 'tarifas') {
        const lista = Array.isArray(datos) ? datos : [];
        const activa = lista.find(item => Number(item.activo) === 1) || lista[0];
        if (activa) contexto.tarifa = activa;
        return;
    }
    if (paso.capturar === 'pendiente-cotizacion') {
        const lista = Array.isArray(datos) ? datos : datos.cotizaciones || [];
        const primera = lista.find(item => item.estado === 'Pendiente') || lista[0];
        if (primera?.id_cotizacion) contexto.id_cotizacion = primera.id_cotizacion;
        return;
    }
    if (paso.capturar === 'diseno-pendiente') {
        const lista = Array.isArray(datos) ? datos : [];
        if (lista[0]?.id_cotizacion) contexto.id_cotizacion = lista[0].id_cotizacion;
        return;
    }
    if (paso.capturar === 'ot-pendiente') {
        const lista = datos.ordenes || (Array.isArray(datos) ? datos : []);
        const ot = lista.find(item => item.estado === 'Pendiente') || lista[0];
        if (ot?.id_ot) contexto.id_ot = ot.id_ot;
    }
}

function actualizarContextoTrasPaso(paso, resultado, contexto) {
    const datos = resultado?.datos;
    if (!datos) return;
    if (paso.usarContexto === 'cotizacion' && resultado.estado === 201) {
        const id = datos.cotizacion?.id_cotizacion ?? datos.id_cotizacion;
        if (id) {
            contexto.id_cotizacion = Number(id);
            contexto.propuestaEnviada = false;
        }
    }
    if (paso.sesionDiseno && resultado.estado === 200) {
        contexto.propuestaEnviada = true;
    }
    if (paso.usarContexto === 'aprobar' && resultado.estado >= 200 && resultado.estado < 300) {
        if (datos.id_ot) contexto.id_ot = Number(datos.id_ot);
    }
}

function prepararPasoEfectivo(paso, contexto) {
    if (paso.usarContexto === 'cotizacion') {
        const body = armarBodyCotizacion(contexto);
        if (!body) return null;
        return { ...paso, body, leerJson: true };
    }
    if (paso.usarContexto === 'aprobar') {
        if (!contexto.id_cotizacion || contexto.propuestaEnviada === false) return null;
        return {
            ...paso,
            ruta: `/api/cotizaciones/${contexto.id_cotizacion}/aprobar`,
            leerJson: true
        };
    }
    if (paso.usarContexto === 'estado-ot') {
        if (!contexto.id_ot) return null;
        return {
            ...paso,
            ruta: `/api/ordenes-trabajo/${contexto.id_ot}/estado`,
            leerJson: true
        };
    }
    if (paso.usarContexto === 'propuesta-diseno') {
        if (!contexto.id_cotizacion) return null;
        return {
            ...paso,
            ruta: `/api/cotizaciones/${contexto.id_cotizacion}/propuesta-diseno`,
            leerJson: true
        };
    }
    return paso;
}

async function ejecutarIteracionNode(baseUrl, cookie, escenario, csrfToken, opciones = {}) {
    const registrar = opciones.registrar || registrarMuestraPrueba;
    const debeContinuar = opciones.debeContinuar || (() => !pruebaActual?.cancelada);
    let csrf = csrfToken;
    const contexto = {};

    for (const paso of escenario.pasos) {
        if (!debeContinuar()) break;

        if (paso.usarContexto === 'cotizacion') {
            csrf = await asegurarContextoCotizacion(baseUrl, cookie, contexto, csrf);
        }

        const pasoEfectivo = prepararPasoEfectivo(paso, contexto);
        if (!pasoEfectivo) {
            continue;
        }

        if (paso.sesionDiseno) {
            const cookieDisenador = opciones.cookieDisenador;
            const token = await pedir(baseUrl, cookieDisenador, {
                metodo: 'GET', ruta: '/api/csrf-token', extraerCsrf: true
            });
            const resultado = await pedir(baseUrl, cookieDisenador, pasoEfectivo, token.csrfToken);
            actualizarContextoTrasPaso(pasoEfectivo, resultado, contexto);
            registrar(resultado);
            continue;
        }

        const resultado = await pedir(baseUrl, cookie, pasoEfectivo, csrf);
        if (resultado.csrfToken) csrf = resultado.csrfToken;
        aplicarCaptura(paso, resultado, contexto);
        actualizarContextoTrasPaso(pasoEfectivo, resultado, contexto);

        if (paso.extraerCsrf) continue;
        registrar(resultado);
    }

    return csrf;
}

async function ejecutarConNode({ baseUrl, cookie, escenario, vus, duracionSegundos, opciones = {} }) {
    const fin = Date.now() + duracionSegundos * 1000;
    const pausaMs = vus >= 500 ? 200 : vus >= 100 ? 120 : vus >= 50 ? 80 : 40;
    const debeContinuar =
        opciones.debeContinuar || (() => pruebaActual && !pruebaActual.cancelada);

    const trabajadores = Array.from({ length: vus }, async () => {
        let csrfToken = null;
        while (Date.now() < fin && debeContinuar()) {
            csrfToken = await ejecutarIteracionNode(baseUrl, cookie, escenario, csrfToken, opciones);
            await esperar(pausaMs);
        }
    });

    await Promise.all(trabajadores);
}

function crearAcumuladorNode() {
    const stats = { completadas: 0, exitosas: 0, fallidas: 0, latenciasMs: [] };
    return {
        stats,
        registrar(resultado) {
            stats.completadas += 1;
            if (resultado.ok) stats.exitosas += 1;
            else stats.fallidas += 1;
            stats.latenciasMs.push(resultado.duracionMs);
        }
    };
}

async function ejecutarMultirrolPrueba({
    baseUrl,
    vus,
    duracionSegundos,
    motorElegido,
    ventanaConsola,
    pasos,
    propuestaCapacidadId,
    ritmoPropuesta1
}) {
    const detallePasos = [];
    for (const paso of pasos) {
        const sesion = await iniciarSesionPrueba(baseUrl, paso.rol);
        if (!sesion.ok) {
            throw new Error(sesion.error || `No se pudo abrir sesión para ${paso.rol}.`);
        }
        detallePasos.push({
            ...paso,
            usuario: sesion.usuario,
            etiqueta: detalleEtiquetaRol(paso.rol),
            cookie: sesion.cookie
        });
    }

    if (pruebaActual) {
        pruebaActual.modoEjecucion = 'multirrol';
        pruebaActual.ejecucionesPorRol = detallePasos.map(item => ({
            rol: item.rol,
            escenarioId: item.escenarioId,
            modulo: item.modulo,
            usuario: item.usuario,
            tarea: item.tarea || null,
            vus: Number(item.vus ?? vus)
        }));
    }

    if (motorElegido === 'k6') {
        const resultados = await Promise.all(
            detallePasos.map((item, indice) =>
                ejecutarConK6({
                    baseUrl,
                    cookie: item.cookie,
                    escenarioId: item.escenarioId,
                    vus: Number(item.vus ?? vus),
                    duracionSegundos: Number(duracionSegundos),
                    ventanaConsola: Boolean(ventanaConsola),
                    rolEjecutar: item.rol,
                    usuarioPrueba: item.usuario,
                    propuestaCapacidadId: propuestaCapacidadId || '',
                    ritmoPropuesta1,
                    registrarProcesoPrincipal: false
                })
            )
        );
        return {
            resumenK6: combinarResumenesK6(resultados.map(item => item.resumen))
        };
    }

    const acumuladores = detallePasos.map(() => crearAcumuladorNode());
    const debeContinuar = () => pruebaActual && !pruebaActual.cancelada;

    await Promise.all(
        detallePasos.map((item, indice) =>
            ejecutarConNode({
                baseUrl,
                cookie: item.cookie,
                escenario: ESCENARIOS[item.escenarioId],
                vus: Number(item.vus ?? vus),
                duracionSegundos: Number(duracionSegundos),
                opciones: {
                    registrar: acumuladores[indice].registrar,
                    debeContinuar
                }
            })
        )
    );

    const combinado = acumuladores.reduce(
        (total, item) => {
            total.completadas += item.stats.completadas;
            total.exitosas += item.stats.exitosas;
            total.fallidas += item.stats.fallidas;
            total.latenciasMs.push(...item.stats.latenciasMs);
            return total;
        },
        { completadas: 0, exitosas: 0, fallidas: 0, latenciasMs: [] }
    );

    if (pruebaActual) {
        pruebaActual.completadas = combinado.completadas;
        pruebaActual.exitosas = combinado.exitosas;
        pruebaActual.fallidas = combinado.fallidas;
        pruebaActual.latenciasMs = combinado.latenciasMs;
    }

    return { resumenK6: null };
}

function valoresMetricaK6(metrica) {
    if (!metrica || typeof metrica !== 'object') return {};
    // k6 antiguo: { values: {...} } · k6 v2: métricas planas en el objeto
    return metrica.values && typeof metrica.values === 'object'
        ? metrica.values
        : metrica;
}

function leerResumenK6(rutaResumen) {
    try {
        const crudo = JSON.parse(fs.readFileSync(rutaResumen, 'utf8'));
        const metricas = crudo.metrics || {};
        const duracion = valoresMetricaK6(metricas.http_req_duration);
        const reqs = valoresMetricaK6(metricas.http_reqs);
        const fallos = valoresMetricaK6(metricas.http_req_failed);
        const checks = valoresMetricaK6(metricas.checks);

        const completadas = Number(reqs.count) || 0;
        const checksPass = Number(checks.passes) || 0;
        const checksFail = Number(checks.fails) || 0;
        const checksTotal = checksPass + checksFail;

        let errorPorcentaje = null;
        const observadas = valoresMetricaK6(metricas.solicitudes_observadas);
        const erroresApi = valoresMetricaK6(metricas.solicitudes_fallidas);
        if (Number(observadas.count) > 0) {
            errorPorcentaje = (Number(erroresApi.count || 0) / Number(observadas.count)) * 100;
        } else if (checksTotal > 0) {
            errorPorcentaje = (checksFail / checksTotal) * 100;
        } else if (Number.isFinite(Number(fallos.rate))) {
            errorPorcentaje = Number(fallos.rate) * 100;
        } else if (Number.isFinite(Number(fallos.value))) {
            const valor = Number(fallos.value);
            errorPorcentaje = valor <= 1 ? valor * 100 : valor;
        }

        const fallidas = errorPorcentaje === null
            ? Math.max(0, checksFail)
            : Math.round(completadas * (errorPorcentaje / 100));
        const exitosas = Math.max(0, completadas - fallidas);

        return {
            completadas,
            exitosas,
            fallidas,
            p95Ms: completadas > 0 ? normalizarP95(duracion['p(95)']) : null,
            rps: reqs.rate ?? null,
            errorPorcentaje
        };
    } catch {
        return null;
    }
}

function escaparPowerShellLiteral(texto) {
    return String(texto ?? '').replace(/'/g, "''");
}

function escribirScriptPowerShellK6({
    proyectoRaiz,
    script,
    resumenPath,
    vus,
    duracionSegundos,
    baseUrl,
    cookie,
    escenarioId,
    rolEjecutar,
    usuarioPrueba,
    propuestaCapacidadId = '',
    ritmoPropuesta1 = false
}) {
    const titulo = escaparPowerShellLiteral(
        `k6 · ${rolEjecutar || 'rol'} · ${escenarioId}`
    );
    const ruta = path.join(os.tmpdir(), `imprenta-k6-panel-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.ps1`);
    const contenido = [
        "$ErrorActionPreference = 'Stop'",
        '$codigoSalida = 1',
        'try {',
        `$Host.UI.RawUI.WindowTitle = '${titulo}'`,
        `Set-Location -LiteralPath '${escaparPowerShellLiteral(proyectoRaiz)}'`,
        `$env:BASE_URL = '${escaparPowerShellLiteral(baseUrl)}'`,
        `$env:ESCENARIO = '${escaparPowerShellLiteral(escenarioId)}'`,
        `$env:ROL_PRUEBA = '${escaparPowerShellLiteral(rolEjecutar || '')}'`,
        `$env:USUARIO_PRUEBA = '${escaparPowerShellLiteral(usuarioPrueba || '')}'`,
        `$env:PROPUESTA_CAPACIDAD = '${escaparPowerShellLiteral(propuestaCapacidadId || '')}'`,
        `$env:RITMO_PROPUESTA_1 = '${ritmoPropuesta1 ? '1' : ''}'`,
        `$env:K6_PANEL_VUS = '${vus}'`,
        `$env:K6_PANEL_DURACION_SEGUNDOS = '${duracionSegundos}'`,
        '$k6 = Get-Command k6 -ErrorAction SilentlyContinue',
        'if (-not $k6) {',
        "    Write-Host 'No se encontró k6 en PATH. Instálalo o agrégalo al PATH de Windows.' -ForegroundColor Red",
        '    $codigoSalida = 127',
        "    throw 'k6 no está disponible'",
        '}',
        [
            "& $k6.Source run --quiet --log-format raw",
            `'${escaparPowerShellLiteral(script)}'`,
            `--vus ${vus}`,
            `--duration ${duracionSegundos}s`,
            `--summary-export '${escaparPowerShellLiteral(resumenPath)}'`
        ].join(' '),
        '$codigoSalida = $LASTEXITCODE',
        'if ($LASTEXITCODE -ne 0) {',
        '    Write-Host ("k6 finalizó con código " + $LASTEXITCODE) -ForegroundColor Red',
        '}',
        'Write-Host ""',
        '} catch {',
        '    Write-Host $_.Exception.Message -ForegroundColor Red',
        '} finally {',
        `    [System.IO.File]::WriteAllText('${escaparPowerShellLiteral(`${ruta}.exit.tmp`)}', [string]$codigoSalida)`,
        `    Move-Item -LiteralPath '${escaparPowerShellLiteral(`${ruta}.exit.tmp`)}' -Destination '${escaparPowerShellLiteral(`${ruta}.exit`)}'`,
        '    Remove-Item Env:COOKIE -ErrorAction SilentlyContinue',
        '    Remove-Item Env:COOKIE_DISENADOR -ErrorAction SilentlyContinue',
        '}',
        'Write-Host "Prueba terminada. El panel web recibirá el resultado; puedes cerrar esta ventana." -ForegroundColor Cyan'
    ].join('\r\n');
    fs.writeFileSync(ruta, contenido, 'utf8');
    return ruta;
}

function argumentosK6({ script, resumenPath, vus, duracionSegundos }) {
    return [
        'run',
        '--quiet',
        '--log-format', 'raw',
        script,
        '--vus', String(vus),
        '--duration', `${duracionSegundos}s`,
        '--summary-export', resumenPath
    ];
}

function crearProcesoK6({
    script,
    resumenPath,
    baseUrl,
    cookie,
    cookieDisenador = '',
    escenarioId,
    vus,
    duracionSegundos,
    ventanaConsola,
    rolEjecutar,
    usuarioPrueba,
    propuestaCapacidadId = '',
    ritmoPropuesta1 = false
}) {
    const proyectoRaiz = path.join(__dirname, '..');
    const argsK6 = argumentosK6({ script, resumenPath, vus, duracionSegundos });
    const variables = {
        ...process.env,
        BASE_URL: baseUrl,
        COOKIE: cookie,
        COOKIE_DISENADOR: cookieDisenador,
        ESCENARIO: escenarioId,
        ROL_PRUEBA: rolEjecutar || '',
        USUARIO_PRUEBA: usuarioPrueba || '',
        PROPUESTA_CAPACIDAD: propuestaCapacidadId || '',
        RITMO_PROPUESTA_1: ritmoPropuesta1 ? '1' : '',
        K6_PANEL_VUS: String(vus),
        K6_PANEL_DURACION_SEGUNDOS: String(duracionSegundos)
    };

    const abrirPowerShell =
        ventanaConsola && process.platform === 'win32';

    if (abrirPowerShell) {
        const scriptPs1 = escribirScriptPowerShellK6({
            proyectoRaiz,
            script,
            resumenPath,
            vus,
            duracionSegundos,
            baseUrl,
            cookie,
            escenarioId,
            rolEjecutar,
            usuarioPrueba,
            propuestaCapacidadId,
            ritmoPropuesta1
        });

        const proceso = spawn(
            'powershell.exe',
            argumentosConsolaK6(scriptPs1),
            {
                cwd: proyectoRaiz,
                env: variables,
                windowsHide: true,
                stdio: ['ignore', 'pipe', 'pipe']
            }
        );
        proceso.__scriptPs1K6 = scriptPs1;
        return proceso;
    }

    return spawn('k6', argsK6, {
        windowsHide: true, cwd: proyectoRaiz, env: variables
    });
}

async function ejecutarConK6({
    baseUrl,
    cookie,
    cookieDisenador = '',
    escenarioId,
    vus,
    duracionSegundos,
    ventanaConsola = process.platform === 'win32',
    rolEjecutar,
    usuarioPrueba,
    propuestaCapacidadId = '',
    ritmoPropuesta1 = false,
    registrarProcesoPrincipal = true
}) {
    const script = path.join(__dirname, '..', 'scripts', 'k6', 'prueba-capacidad.js');
    const resumenPath = path.join(
        os.tmpdir(),
        `k6-prueba-${rolEjecutar || 'rol'}-${escenarioId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.json`
    );

    return new Promise((resolver, rechazar) => {
        const proceso = crearProcesoK6({
            script,
            resumenPath,
            baseUrl,
            cookie,
            cookieDisenador,
            escenarioId,
            vus,
            duracionSegundos,
            ventanaConsola,
            rolEjecutar,
            usuarioPrueba,
            propuestaCapacidadId,
            ritmoPropuesta1
        });

        if (registrarProcesoPrincipal) {
            procesoK6 = proceso;
        } else {
            procesosK6.push(proceso);
        }

        let salida = '';
        let errores = '';
        proceso.stdout.on('data', dato => {
            salida += String(dato);
            if (pruebaActual && registrarProcesoPrincipal) {
                pruebaActual.log = salida.slice(-2000);
            }
        });
        proceso.stderr.on('data', dato => {
            errores += String(dato);
        });
        proceso.on('error', error => {
            if (registrarProcesoPrincipal) {
                procesoK6 = null;
            } else {
                procesosK6 = procesosK6.filter(item => item !== proceso);
            }
            if (proceso.__scriptPs1K6) {
                limpiarConsolaK6(proceso.__scriptPs1K6);
            }
            try { fs.unlinkSync(resumenPath); } catch { /* ignore */ }
            rechazar(error);
        });
        proceso.on('close', codigo => {
            if (registrarProcesoPrincipal) {
                procesoK6 = null;
            } else {
                procesosK6 = procesosK6.filter(item => item !== proceso);
            }
            if (proceso.__scriptPs1K6) {
                limpiarConsolaK6(proceso.__scriptPs1K6);
            }
            const resumen = leerResumenK6(resumenPath);
            try { fs.unlinkSync(resumenPath); } catch { /* ignore */ }

            if (pruebaActual?.cancelada) {
                resolver({ salida, errores, cancelada: true, resumen });
                return;
            }
            if (codigo === 0 || resumen) {
                resolver({ salida, errores, resumen, codigo });
                return;
            }
            rechazar(new Error(errores || salida || `k6 terminó con código ${codigo}`));
        });
    });
}

function mensajeInforme(informe) {
    const latencia = informe.p95Ms === null ? 'p95 sin dato' : `p95 ${informe.p95Ms} ms`;
    return `${informe.veredicto} · ${latencia} · error ${informe.errorPorcentaje}% · ${informe.rps} req/s` +
        (informe.motivos?.length ? ` · ${informe.motivos.join(' · ')}` : '');
}

function revisarAprobacionGuardada(prueba) {
    if (prueba?.estado !== 'terminada' ||
        prueba.informe?.veredicto !== 'PASS' ||
        normalizarP95(prueba.informe.p95Ms) !== null) {
        return prueba;
    }
    const informe = {
        ...prueba.informe,
        veredicto: 'INSUFICIENTE',
        p95Ms: null,
        motivos: ['No se registró la latencia p95']
    };
    return { ...prueba, informe, mensaje: mensajeInforme(informe) };
}

function cerrarPruebaConInforme({ cancelada = false, error = null, resumenK6 = null } = {}) {
    if (!pruebaActual) return;

    if (resumenK6) {
        pruebaActual.completadas = resumenK6.completadas || pruebaActual.completadas;
        pruebaActual.exitosas = resumenK6.exitosas || pruebaActual.exitosas;
        pruebaActual.fallidas = resumenK6.fallidas || pruebaActual.fallidas;
    }

    const duracionRealSegundos = pruebaActual.iniciadaEn
        ? Math.max(
            1,
            (Date.now() - new Date(pruebaActual.iniciadaEn).getTime()) / 1000
        )
        : pruebaActual.duracionSegundos;

    const informe = calcularInforme({
        completadas: pruebaActual.completadas,
        exitosas: pruebaActual.exitosas,
        fallidas: pruebaActual.fallidas,
        latenciasMs: pruebaActual.latenciasMs || [],
        duracionSegundos: duracionRealSegundos,
        p95MsExterno: pruebaActual.motor === 'k6' ? (resumenK6?.p95Ms ?? null) : undefined,
        rpsExterno: resumenK6?.rps ?? null,
        errorPorcentajeExterno: resumenK6?.errorPorcentaje ?? null
    });

    pruebaActual.informe = informe;
    pruebaActual.finalizadaEn = new Date().toISOString();

    if (error) {
        pruebaActual.estado = 'error';
        pruebaActual.mensaje = error;
        guardarUltimaPrueba(pruebaActual);
        return;
    }

    if (cancelada || pruebaActual.cancelada) {
        pruebaActual.estado = 'cancelada';
        pruebaActual.mensaje = 'Prueba cancelada.';
        guardarUltimaPrueba(pruebaActual);
        return;
    }

    pruebaActual.estado = 'terminada';
    pruebaActual.mensaje = mensajeInforme(informe);

    try {
        const { registrarEvidenciaMonitoreo } = require('./politicas-monitoreo');
        registrarEvidenciaMonitoreo({
            titulo: `Prueba controlada: ${pruebaActual.escenario}`,
            fase: 'Verificar',
            nivel: { PASS: 'INFO', FAIL: 'ERROR', INSUFICIENTE: 'WARNING' }[informe.veredicto],
            detalle: pruebaActual.mensaje,
            prueba: pruebaActual
        });
    } catch {
        // La evidencia 12.2 es complementaria; no bloquea el cierre de la prueba.
    }

    guardarUltimaPrueba(pruebaActual);
}

async function iniciarPruebaCarga({
    baseUrl,
    cookie: _cookieAdmin,
    escenarioId,
    vus,
    duracionSegundos,
    motor = 'auto',
    ventanaConsola = process.platform === 'win32',
    rolEjecutar = 'administrador',
    propuestaCapacidadId = null,
    loteCapacidadId = null,
    volumenOtPrueba = null
}) {
    const rolPrueba = normalizarRolEjecucion(rolEjecutar);
    const metaPropuesta = propuestaCapacidadId
        ? obtenerPropuestaCapacidad(propuestaCapacidadId)
        : null;
    const metaLote = propuestaCapacidadId && loteCapacidadId
        ? obtenerLotePropuestaCapacidad(propuestaCapacidadId, loteCapacidadId)
        : null;
    if (pruebaActual?.estado === 'corriendo') {
        return {
            ok: false,
            estadoHttp: 409,
            error: 'Ya hay una prueba en curso.'
        };
    }

    const plan = planEjecucionPrueba(rolPrueba, escenarioId, {
        propuestaCapacidadId,
        vusPorRolLote: metaLote?.vusPorRol ?? metaPropuesta?.vusPorRol
    });
    if (!plan.ok) {
        return { ok: false, estadoHttp: 400, error: plan.error };
    }

    const rolSesionPlan = plan.rol || rolPrueba;
    const vusEfectivos = metaLote?.vus != null ? Number(metaLote.vus) : Number(vus);
    const duracionEfectiva = metaLote?.duracionSegundos != null
        ? Number(metaLote.duracionSegundos)
        : Number(duracionSegundos);
    const volumenOtEfectivo = metaLote?.volumenOt != null
        ? Number(metaLote.volumenOt)
        : (volumenOtPrueba ? Number(volumenOtPrueba) : null);

    const escenarioIdEfectivo = plan.escenarioId || escenarioId;
    const escenario = plan.modo === 'multirrol'
        ? ESCENARIOS[escenarioId] || ESCENARIOS['flujo-trabajo']
        : ESCENARIOS[escenarioIdEfectivo];
    if (!escenario && plan.modo !== 'multirrol') {
        return { ok: false, estadoHttp: 400, error: 'Escenario no válido.' };
    }

    if (!VUS_PERMITIDOS.includes(vusEfectivos)) {
        return {
            ok: false,
            estadoHttp: 400,
            error: `Elige una capacidad válida: ${VUS_PERMITIDOS.join(', ')}.`
        };
    }

    if (!DURACIONES_PERMITIDAS.includes(duracionEfectiva)) {
        return {
            ok: false,
            estadoHttp: 400,
            error: `Elige una duración válida: ${DURACIONES_PERMITIDAS.join(', ')} s.`
        };
    }

    if (!_cookieAdmin) {
        return {
            ok: false,
            estadoHttp: 400,
            error: 'Debes iniciar sesión como administrador para lanzar la prueba.'
        };
    }

    const sesionAdmin = await validarCookiePrueba(baseUrl, _cookieAdmin);
    if (!sesionAdmin.ok) {
        return {
            ok: false,
            estadoHttp: 400,
            error: sesionAdmin.error
        };
    }

    const esMultirrol = plan.modo === 'multirrol';
    let sesionRol = null;
    let cookie = '';
    let cookieDisenador = '';
    if (!esMultirrol) {
        sesionRol = await iniciarSesionPrueba(baseUrl, rolSesionPlan);
        if (!sesionRol.ok) {
            return {
                ok: false,
                estadoHttp: 400,
                error: sesionRol.error
            };
        }
        cookie = sesionRol.cookie;
        if (escenario.pasos.some(paso => paso.sesionDiseno)) {
            const disenador = await iniciarSesionPrueba(baseUrl, 'diseñador');
            if (!disenador.ok) {
                return {
                    ok: false,
                    estadoHttp: 400,
                    error: 'No se pudo abrir la sesión de Diseño para enviar la propuesta. ' + disenador.error
                };
            }
            cookieDisenador = disenador.cookie;
        }
    }
    const detalleRol = DETALLE_PRUEBAS_POR_ROL[rolPrueba];

    const k6 = await k6Disponible();
    const vusNum = vusEfectivos;
    let motorElegido = motor === 'k6' && k6.ok
        ? 'k6'
        : motor === 'node'
            ? 'node'
            : (k6.ok ? 'k6' : 'node');

    // 500/1000 VU con Node interno satura la misma máquina: forzar k6 si existe.
    if (motorElegido === 'node' && vusNum > MAX_VUS_NODE) {
        if (k6.ok) {
            motorElegido = 'k6';
        } else {
            return {
                ok: false,
                estadoHttp: 400,
                error: `Para ${vusNum} usuarios necesitas k6. Node interno admite hasta ${MAX_VUS_NODE}.`
            };
        }
    }

    const tituloEscenario = esMultirrol && plan.documento === 'propuesta-2'
        ? 'Propuesta 2 — 4 sesiones concurrentes (documento)'
        : esMultirrol
            ? 'Flujo completo multirrol (cotizador + diseñador + maquinista)'
            : plan.documento === 'propuesta-1'
                ? 'Propuesta 1 — cotizadores progresivos (documento)'
                : escenario.nombre;
    const vusPorRolDoc = plan.vusPorRol ?? vusNum;
    const mensajeInicio = esMultirrol && plan.documento === 'propuesta-2'
        ? `Propuesta 2: ${plan.sesionesConcurrentes || 4} sesiones en paralelo ` +
          `(1 VU cotizador, 1 diseñador, 1 maquinista, 1 administrador) · ${duracionEfectiva} s.` +
          (volumenOtEfectivo ? ` Volumen OT referencia: ${volumenOtEfectivo}.` : '')
        : esMultirrol
            ? `Ejecutando ${vusNum} VU por rol en paralelo ` +
              `(cotizador, diseñador y maquinista, ${duracionEfectiva} s cada uno).`
            : plan.documento === 'propuesta-1'
                ? `Propuesta 1: ${vusNum} cotizador(es) concurrente(s), ${duracionEfectiva} s. ` +
                  'Ritmo: 1 cotización por minuto, aprobar y generar OT (pedidos distintos).'
                : `Ejecutando ${tituloEscenario} como ${sesionRol.etiqueta} (${sesionRol.usuario}) ` +
                  `con ${vusNum} usuarios virtuales.` +
                  (plan.escenarioAjustado
                      ? ` (escenario ajustado al módulo ${plan.moduloEsperado}).`
                      : '') +
                  (metaLote?.titulo ? ` Lote documento: ${metaLote.titulo}.` : '');

    pruebaActual = {
        estado: 'corriendo',
        motor: motorElegido,
        ventanaConsolaK6:
            Boolean(ventanaConsola) && motorElegido === 'k6',
        modoEjecucion: esMultirrol ? 'multirrol' : 'simple',
        escenario: tituloEscenario,
        escenarioId: esMultirrol ? escenarioId : escenarioIdEfectivo,
        escenarioIdSolicitado: escenarioId,
        escenarioAjustado: Boolean(plan.escenarioAjustado),
        tipo: esMultirrol ? 'completo' : (escenario.tipo || 'lectura'),
        creaDatos: esMultirrol ? false : Boolean(escenario.creaDatos),
        vus: esMultirrol && plan.documento === 'propuesta-2'
            ? (plan.sesionesConcurrentes || vusNum)
            : vusNum,
        vusPorRol: esMultirrol ? (plan.vusPorRol ?? vusNum) : null,
        propuestaDocumento: plan.documento || null,
        duracionSegundos: duracionEfectiva,
        loteCapacidadId: metaLote?.id || loteCapacidadId || null,
        loteCapacidadTitulo: metaLote?.titulo || null,
        rolEjecutar: rolPrueba,
        rolEjecutarEtiqueta: esMultirrol
            ? 'Administrador (multirrol)'
            : (sesionRol.etiqueta || detalleEtiquetaRol(rolPrueba)),
        usuarioPrueba: esMultirrol ? null : sesionRol.usuario,
        propuestaCapacidadId: metaPropuesta?.id || propuestaCapacidadId || null,
        propuestaCapacidadTitulo: metaPropuesta?.titulo || null,
        volumenOtPrueba: volumenOtEfectivo,
        ritmoPropuesta1: Boolean(
            plan.ritmoUnaOperacionPorMinuto || metaPropuesta?.ritmoUnaOperacionPorMinuto
        ),
        detalleRolPrueba: detalleRol
            ? {
                resumen: detalleRol.resumen,
                permisos: detalleRol.permisos,
                advertencias: detalleRol.advertencias
            }
            : null,
        ejecucionesPorRol: esMultirrol
            ? (plan.pasos || []).map(paso => ({
                rol: paso.rol,
                escenarioId: paso.escenarioId,
                modulo: paso.modulo,
                vus: vusNum
            }))
            : null,
        iniciadaEn: new Date().toISOString(),
        finalizadaEn: null,
        completadas: 0,
        exitosas: 0,
        fallidas: 0,
        latenciasMs: [],
        cancelada: false,
        mensaje: mensajeInicio,
        ultima: null,
        log: '',
        k6Version: k6.version,
        informe: null,
        umbrales: { ...UMBRALES }
    };

    setImmediate(async () => {
        try {
            let resumenK6 = null;
            if (esMultirrol) {
                const resultado = await ejecutarMultirrolPrueba({
                    baseUrl,
                    vus: vusNum,
                    duracionSegundos: duracionEfectiva,
                    motorElegido,
                    ventanaConsola: ventanaConsola && motorElegido === 'k6',
                    pasos: plan.pasos,
                    propuestaCapacidadId: pruebaActual.propuestaCapacidadId || '',
                    ritmoPropuesta1: Boolean(pruebaActual.ritmoPropuesta1)
                });
                resumenK6 = resultado.resumenK6;
            } else if (motorElegido === 'k6') {
                const resultadoK6 = await ejecutarConK6({
                    baseUrl,
                    cookie,
                    cookieDisenador,
                    escenarioId: escenario.id,
                    vus: vusNum,
                    duracionSegundos: duracionEfectiva,
                    ventanaConsola: ventanaConsola && motorElegido === 'k6',
                    rolEjecutar: plan.rol,
                    usuarioPrueba: sesionRol.usuario,
                    propuestaCapacidadId: pruebaActual.propuestaCapacidadId || '',
                    ritmoPropuesta1: Boolean(pruebaActual.ritmoPropuesta1)
                });
                resumenK6 = resultadoK6.resumen || null;
            } else {
                await ejecutarConNode({
                    baseUrl,
                    cookie,
                    escenario,
                    vus: vusNum,
                    duracionSegundos: duracionEfectiva,
                    opciones: { cookieDisenador }
                });
            }

            if (!pruebaActual) return;
            cerrarPruebaConInforme({
                cancelada: Boolean(pruebaActual.cancelada),
                resumenK6
            });
        } catch (error) {
            if (!pruebaActual) return;
            cerrarPruebaConInforme({
                error: error.message || 'La prueba falló.'
            });
        }
    });

    return {
        ok: true,
        prueba: obtenerEstadoPrueba()
    };
}

function cancelarPruebaCarga() {
    if (!pruebaActual || pruebaActual.estado !== 'corriendo') {
        return { ok: false, error: 'No hay una prueba en curso.' };
    }
    pruebaActual.cancelada = true;
    pruebaActual.mensaje = 'Cancelando la prueba...';
    detenerProcesoK6();
    return { ok: true, prueba: obtenerEstadoPrueba() };
}

function resetearEstadoPrueba() {
    if (pruebaActual?.estado === 'corriendo') {
        return { ok: false, error: 'No se puede limpiar mientras corre una prueba.' };
    }
    pruebaActual = null;
    ultimaPruebaGuardada = null;
    try {
        if (fs.existsSync(ARCHIVO_ULTIMA_PRUEBA)) {
            fs.unlinkSync(ARCHIVO_ULTIMA_PRUEBA);
        }
    } catch (error) {
        console.error('❌ No se pudo borrar el archivo de última prueba:', error.message);
    }
    return { ok: true, mensaje: 'Resultado de prueba k6 reiniciado.' };
}

cargarUltimaPruebaDesdeArchivo();

module.exports = {
    VUS_PERMITIDOS,
    VUS_PRUEBA_LIBRE,
    VUS_DOCUMENTO,
    DURACIONES_PERMITIDAS,
    DURACIONES_PRUEBA_LIBRE,
    MAX_VUS_NODE,
    UMBRALES,
    MODULO_POR_ROL_OPERATIVO,
    ESCENARIO_DEFECTO_POR_ROL_OPERATIVO,
    planEjecucionPrueba,
    PASOS_MULTIRROL_DOCUMENTO_P2,
    combinarResumenesK6,
    listarEscenarios,
    listarCatalogoPruebas,
    CATALOGO_MODULOS,
    obtenerEstadoPrueba,
    obtenerVentanaUltimaPrueba,
    obtenerPruebaParaInforme,
    enriquecerPruebaParaInforme,
    resetearEstadoPrueba,
    iniciarPruebaCarga,
    cancelarPruebaCarga,
    k6Disponible,
    calcularInforme,
    percentil95,
    leerResumenK6
};

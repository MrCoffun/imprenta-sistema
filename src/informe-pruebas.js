// nicole estubo aqui: informe exportable de prueba de capacidad para gerencia
const { CATALOGO_MODULOS, UMBRALES, listarEscenarios } = require('./pruebas-carga');
const { listarEvidenciasMonitoreo } = require('./politicas-monitoreo');
const { generarDocxInforme } = require('./informe-pruebas-docx');
const {
    obtenerPropuestaCapacidad,
    construirFichaPropuesta
} = require('./propuesta-capacidad-doc');

function moduloDeEscenario(escenarioMeta) {
    if (!escenarioMeta?.modulo) return null;
    return CATALOGO_MODULOS.find(item => item.id === escenarioMeta.modulo) || null;
}

function construirPayloadInforme({
    prueba,
    escenarioMeta,
    responsable,
    baseUrl,
    metricasResumen = null,
    integridadPostPrueba = null
}) {
    const informe = prueba?.informe || null;
    const evidencias = listarEvidenciasMonitoreo(30).filter(item => {
        if (!prueba?.finalizadaEn && !prueba?.iniciadaEn) return true;
        const tPrueba = new Date(prueba.finalizadaEn || prueba.iniciadaEn).getTime();
        const tEv = new Date(item.en).getTime();
        return Math.abs(tEv - tPrueba) < 15 * 60 * 1000;
    });

    return {
        generadoEn: new Date().toISOString(),
        titulo: 'Informe de prueba de capacidad — Sistema Imprenta',
        responsable: responsable || 'administrador',
        baseUrl: baseUrl || null,
        prueba: {
            estado: prueba?.estado,
            escenarioId: prueba?.escenarioId,
            escenario: prueba?.escenario,
            escenarioMeta,
            modulo: moduloDeEscenario(escenarioMeta),
            motor: prueba?.motor,
            vus: prueba?.vus,
            duracionSegundos: prueba?.duracionSegundos,
            tipo: prueba?.tipo,
            creaDatos: Boolean(prueba?.creaDatos),
            iniciadaEn: prueba?.iniciadaEn,
            finalizadaEn: prueba?.finalizadaEn,
            completadas: prueba?.completadas,
            exitosas: prueba?.exitosas,
            fallidas: prueba?.fallidas,
            k6Version: prueba?.k6Version,
            mensaje: prueba?.mensaje,
            rolEjecutar: prueba?.rolEjecutar,
            rolEjecutarEtiqueta: prueba?.rolEjecutarEtiqueta,
            usuarioPrueba: prueba?.usuarioPrueba,
            detalleRolPrueba: prueba?.detalleRolPrueba,
            propuestaCapacidadId: prueba?.propuestaCapacidadId,
            propuestaCapacidadTitulo: prueba?.propuestaCapacidadTitulo,
            volumenOtPrueba: prueba?.volumenOtPrueba
        },
        informe,
        umbrales: prueba?.umbrales || { ...UMBRALES },
        apis: escenarioMeta?.apis || [],
        evidencias,
        metricasPostPrueba: metricasResumen,
        integridadPostPrueba,
        fichaPropuestaCapacidad: construirFichaPropuesta(
            obtenerPropuestaCapacidad(
                prueba?.propuestaCapacidadId ||
                    escenarioMeta?.propuestaCapacidadId ||
                    null
            ),
            {
                prueba,
                informe: prueba?.informe,
                metricasResumen,
                integridadPostPrueba
            }
        ),
        conclusion: textoConclusion(informe, metricasResumen)
    };
}

function textoConclusion(informe, metricasResumen) {
    if (!informe) {
        return 'No hay resultados de prueba cerrada. Ejecute un test y vuelva a exportar.';
    }
    const partes = [];
    if (informe.veredicto === 'PASS') {
        partes.push(
            'La prueba cumple los umbrales acordados (error HTTP y latencia p95). El sistema respondió dentro de lo esperado bajo la carga simulada.'
        );
    } else if (informe.veredicto === 'INSUFICIENTE') {
        partes.push('El resultado es insuficiente porque no se registró la latencia p95.');
        if (informe.errorPorcentaje > UMBRALES.errorMaxPorcentaje) {
            partes.push(`Los errores HTTP observados alcanzaron ${informe.errorPorcentaje} %, por encima del umbral.`);
        }
    } else {
        partes.push(
            'La prueba no cumple los umbrales. Se recomienda revisar el módulo Gestión de Procesos (Tráfico, Fallos, Recursos) y repetir con menor cantidad de usuarios virtuales antes de escalar.'
        );
        if (Array.isArray(informe.motivos) && informe.motivos.length) {
            partes.push(`Causas detectadas: ${informe.motivos.join('; ')}.`);
        }
    }
    if (metricasResumen?.llamadas) {
        partes.push(
            `Tráfico observado tras la prueba (ventana 5 min): ${metricasResumen.llamadas} llamadas, ${metricasResumen.fallidas || 0} fallos HTTP.`
        );
    }
    partes.push(
        'Evidencia alineada al apartado 12.2 (monitoreo web, sin herramientas externas de pago).'
    );
    return partes.join(' ');
}

async function generarInformeGerencia({
    prueba,
    escenarioId,
    responsable,
    baseUrl,
    metricasResumen,
    integridadPostPrueba = null
}) {
    const metaLista = listarEscenarios();
    const escenarioMeta = metaLista.find(item => item.id === (escenarioId || prueba?.escenarioId)) || null;
    const payload = construirPayloadInforme({
        prueba,
        escenarioMeta,
        responsable,
        baseUrl,
        metricasResumen,
        integridadPostPrueba
    });
    const docx = await generarDocxInforme(payload);
    const fecha = new Date().toISOString().slice(0, 10);
    const slug = (prueba?.escenarioId || 'prueba').replace(/[^a-z0-9-]+/gi, '-');
    return {
        payload,
        docx,
        nombreArchivo: `informe-capacidad-${slug}-${fecha}.docx`
    };
}

module.exports = {
    generarInformeGerencia,
    construirPayloadInforme
};

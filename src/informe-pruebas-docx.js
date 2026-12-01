const {
    Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
    HeadingLevel, AlignmentType, WidthType, TableLayoutType,
    BorderStyle, VerticalAlign
} = require('docx');

const ANCHO = 9360; // Letter con márgenes de una pulgada.
const BORDE = { style: BorderStyle.SINGLE, size: 4, color: 'D9D9D9' };

function texto(valor) {
    if (valor === null || valor === undefined || valor === '') return 'Sin dato';
    return String(valor).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

function fecha(valor) {
    if (!valor) return 'Sin dato';
    const dato = new Date(valor);
    if (!Number.isFinite(dato.getTime())) return 'Sin dato';
    return dato.toLocaleString('es-PE', {
        timeZone: 'America/Lima', day: '2-digit', month: 'long', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
    });
}

function medida(valor, unidad) {
    if (valor === null || valor === undefined || valor === '') return 'Sin dato';
    const numero = Number(valor);
    return Number.isFinite(numero) ? `${numero} ${unidad}`.trim() : 'Sin dato';
}

function parrafo(valor, opciones = {}) {
    const lineas = texto(valor).split(/\r?\n/);
    return new Paragraph({
        children: lineas.map((linea, i) => new TextRun({ text: linea, ...(i ? { break: 1 } : {}) })),
        spacing: { after: 120, line: 276 },
        ...opciones
    });
}

function titulo(valor, nivel = HeadingLevel.HEADING_1) {
    return parrafo(valor, { heading: nivel, keepNext: true, spacing: { before: 220, after: 120 } });
}

function dato(etiqueta, valor) {
    return new Paragraph({
        children: [new TextRun({ text: `${etiqueta}: `, bold: true }), new TextRun(texto(valor))],
        spacing: { after: 100, line: 276 }
    });
}

function tabla(encabezados, filas, anchos, columnasCentradas = []) {
    const fila = (valores, cabecera = false) => new TableRow({
        tableHeader: cabecera,
        cantSplit: true,
        children: valores.map((valor, columna) => new TableCell({
            width: { size: anchos[columna], type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 100, bottom: 100, left: 120, right: 120 },
            ...(cabecera ? { shading: { fill: 'E7EEF5' } } : {}),
            children: [new Paragraph({
                alignment: columnasCentradas.includes(columna) ? AlignmentType.CENTER : AlignmentType.LEFT,
                children: [new TextRun({ text: texto(valor), bold: cabecera, size: 21, color: '000000' })],
                spacing: { after: 0, line: 252 }
            })]
        }))
    });
    return new Table({
        width: { size: ANCHO, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        columnWidths: anchos,
        borders: { top: BORDE, bottom: BORDE, left: BORDE, right: BORDE, insideHorizontal: BORDE, insideVertical: BORDE },
        rows: [fila(encabezados, true), ...filas.map(valores => fila(valores))]
    });
}

async function generarDocxInforme(payload = {}) {
    payload = payload || {};
    const prueba = payload.prueba || {};
    const informe = payload.informe || {};
    const umbrales = payload.umbrales || {};
    const contenido = [];
    const rol = prueba.rolEjecutarEtiqueta || prueba.rolEjecutar;
    const peticiones = informe.completadas ?? prueba.completadas;
    const correctas = informe.exitosas ?? prueba.exitosas;
    const fallidas = informe.fallidas ?? prueba.fallidas;

    contenido.push(
        parrafo('Informe de prueba de capacidad del sistema Imprenta', { heading: HeadingLevel.TITLE, spacing: { after: 200 } }),
        parrafo(`Este informe presenta la configuración, los resultados y las evidencias de la prueba ${texto(prueba.escenario)}. Veredicto registrado: ${texto(informe.veredicto)}.`),
        dato('Generado en horario de Lima', fecha(payload.generadoEn)),
        dato('Responsable del informe', payload.responsable)
    );
    if (payload.baseUrl) contenido.push(dato('Servidor evaluado', payload.baseUrl));

    contenido.push(titulo('Resumen ejecutivo'), dato('Veredicto', informe.veredicto), parrafo(payload.conclusion));
    if (Array.isArray(informe.motivos) && informe.motivos.length) {
        contenido.push(dato('Motivos del resultado', informe.motivos.join('; ')));
    }

    contenido.push(titulo('Resultados medidos'));
    contenido.push(tabla(['Métrica', 'Valor observado', 'Criterio'], [
        ['Latencia p95', medida(informe.p95Ms, 'ms'), umbrales.p95MaxMs == null ? 'Sin dato' : `Máximo ${medida(umbrales.p95MaxMs, 'ms')}`],
        ['Errores HTTP', medida(informe.errorPorcentaje, '%'), umbrales.errorMaxPorcentaje == null ? 'Sin dato' : `Máximo ${medida(umbrales.errorMaxPorcentaje, '%')}`],
        ['Rendimiento HTTP', medida(informe.rps, 'solicitudes/s'), 'Dato observado'],
        ['Solicitudes completadas', texto(peticiones), 'Conteo HTTP'],
        ['Solicitudes correctas', texto(correctas), 'Conteo HTTP'],
        ['Solicitudes fallidas', texto(fallidas), 'Conteo HTTP']
    ], [3300, 2700, 3360], [1]));
    contenido.push(parrafo('Las solicitudes HTTP no equivalen a pedidos completos. El resultado corresponde a la carga y duración indicadas en esta prueba.', { spacing: { before: 120, after: 120 } }));

    contenido.push(titulo('Configuración de la prueba'));
    const configuracion = [
        ['Escenario', prueba.escenario], ['Identificador del escenario', prueba.escenarioId],
        ['Módulo', prueba.modulo?.titulo || prueba.escenarioMeta?.modulo],
        ['Descripción', prueba.escenarioMeta?.descripcion],
        ['Usuarios virtuales concurrentes', prueba.vus], ['Duración programada', medida(prueba.duracionSegundos, 'segundos')],
        ['Motor', prueba.motor], ['Versión de k6', prueba.k6Version],
        ['Rol simulado', rol], ['Cuenta de prueba', prueba.usuarioPrueba], ['Tipo de prueba', prueba.tipo],
        ['Crea registros en la base de datos', prueba.creaDatos === true ? 'Sí' : prueba.creaDatos === false ? 'No' : null],
        ['Inicio en horario de Lima', fecha(prueba.iniciadaEn)], ['Fin en horario de Lima', fecha(prueba.finalizadaEn)],
        ['Estado final', prueba.estado], ['Mensaje final', prueba.mensaje]
    ];
    if (prueba.propuestaCapacidadTitulo) configuracion.push(['Propuesta de capacidad', prueba.propuestaCapacidadTitulo]);
    if (prueba.volumenOtPrueba != null) configuracion.push(['Volumen objetivo de OT', prueba.volumenOtPrueba]);
    contenido.push(tabla(['Parámetro', 'Configuración'], configuracion, [3000, 6360]));

    const ficha = payload.fichaPropuestaCapacidad;
    if (ficha) {
        contenido.push(titulo('Propuesta de capacidad'));
        for (const [etiqueta, clave] of [
            ['Registro del equipo', 'registroEquipo'], ['Funcionalidad crítica', 'funcionalidadCritica'],
            ['Escenario de carga', 'escenarioCarga'], ['Métricas seleccionadas', 'metricasSeleccionadas'],
            ['Valores observados', 'valoresObservados'], ['Limitaciones y riesgos', 'limitacionesRiesgos'],
            ['Evidencia de sustento', 'evidenciaSustento']
        ]) {
            contenido.push(titulo(etiqueta, HeadingLevel.HEADING_2), parrafo(ficha[clave]));
        }
    }

    if (prueba.detalleRolPrueba) {
        const detalle = prueba.detalleRolPrueba;
        contenido.push(titulo('Detalle de la ejecución por rol'), dato('Rol simulado', rol), dato('Cuenta de prueba', prueba.usuarioPrueba));
        contenido.push(parrafo(detalle.resumen), dato('Permisos', detalle.permisos));
        if (detalle.advertencias) contenido.push(dato('Consideraciones', detalle.advertencias));
    }

    contenido.push(titulo('APIs ejercitadas'));
    if (Array.isArray(payload.apis) && payload.apis.length) {
        contenido.push(tabla(['API', 'Rol simulado'], payload.apis.map(api => [api, rol]), [6700, 2660]));
    } else contenido.push(parrafo('Sin detalle de APIs para esta ejecución.'));

    if (payload.metricasPostPrueba) {
        const metricas = payload.metricasPostPrueba;
        contenido.push(titulo('Monitoreo consultado al exportar'));
        contenido.push(parrafo('Estas mediciones corresponden a la consulta del monitoreo al generar el informe. CPU y memoria son lecturas locales del proceso Node en ese momento; no representan su consumo máximo durante toda la prueba.'));
        contenido.push(tabla(['Métrica', 'Lectura disponible'], [
            ['Llamadas en el monitoreo', metricas.llamadas], ['Fallos HTTP en el monitoreo', metricas.fallidas],
            ['APIs distintas', metricas.apisDistintas], ['CPU del proceso Node', medida(metricas.cpuProceso, '%')],
            ['Memoria RSS del proceso Node', medida(metricas.memoriaMb, 'MB')]
        ], [5400, 3960], [1]));
    }

    contenido.push(titulo('Integridad de las órdenes de trabajo'));
    if (Array.isArray(payload.integridadPostPrueba) && payload.integridadPostPrueba.length) {
        contenido.push(tabla(['Comprobación', 'Estado', 'Detalle'], payload.integridadPostPrueba.map(item => [
            item.nombre, item.nivel || item.estado, item.detalle
        ]), [2800, 1450, 5110]));
    } else contenido.push(parrafo('Sin comprobaciones de integridad disponibles al exportar.'));

    contenido.push(titulo('Evidencias de monitoreo'));
    const evidencias = Array.isArray(payload.evidencias) ? payload.evidencias.slice(0, 15) : [];
    if (evidencias.length) {
        contenido.push(parrafo('Se incluyen hasta 15 evidencias asociadas al período de la prueba. Las fechas se muestran en horario de Lima.'));
        contenido.push(tabla(['Fecha y hora', 'Fase y nivel', 'Evidencia'], evidencias.map(ev => [
            fecha(ev.en), `${texto(ev.fase)} / ${texto(ev.nivel)}`,
            `${texto(ev.titulo)}. ${texto(ev.detalle)}${ev.responsable ? ` Responsable: ${texto(ev.responsable)}.` : ''}`
        ]), [1850, 1550, 5960]));
    } else contenido.push(parrafo('Sin evidencias registradas en el período de esta prueba.'));

    contenido.push(titulo('Metodología'));
    contenido.push(parrafo('La prueba simula usuarios concurrentes sobre las APIs del flujo operativo mediante k6 o el motor Node indicado en la configuración. El veredicto compara el porcentaje de errores HTTP y la latencia p95 con los criterios de capacidad registrados. El monitoreo operativo y las comprobaciones de integridad complementan este resultado.'));

    const documento = new Document({
        creator: 'Sistema Imprenta',
        title: 'Informe de prueba de capacidad del sistema Imprenta',
        description: 'Resultados de capacidad, configuración, métricas y evidencias de la prueba.',
        styles: {
            default: {
                document: { run: { font: 'Calibri', size: 22, color: '000000' }, paragraph: { spacing: { after: 120, line: 276 } } },
                title: { run: { font: 'Calibri', size: 36, color: '000000', bold: true }, paragraph: { keepNext: true, spacing: { after: 200 } } },
                heading1: { run: { font: 'Calibri', size: 28, color: '000000', bold: true }, paragraph: { keepNext: true } },
                heading2: { run: { font: 'Calibri', size: 24, color: '000000', bold: true }, paragraph: { keepNext: true } }
            }
        },
        sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } } }, children: contenido }]
    });
    return Packer.toBuffer(documento);
}

module.exports = { generarDocxInforme };

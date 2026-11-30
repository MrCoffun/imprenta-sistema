#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const {
    Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
    HeadingLevel, AlignmentType, WidthType, TableLayoutType, BorderStyle, VerticalAlign
} = require('docx');

const ANCHO = 9360;
const BORDE = { style: BorderStyle.SINGLE, size: 4, color: 'D9D9D9' };

function parrafo(texto, opciones = {}) {
    return new Paragraph({
        children: [new TextRun({ text: String(texto), size: 22 })],
        spacing: { after: 120, line: 276 },
        ...opciones
    });
}

function titulo(texto, nivel = HeadingLevel.HEADING_1) {
    return parrafo(texto, {
        heading: nivel,
        spacing: { before: 240, after: 120 }
    });
}

function viñeta(texto) {
    return new Paragraph({
        text: texto,
        bullet: { level: 0 },
        spacing: { after: 80 }
    });
}

function tabla(encabezados, filas, anchos) {
    const celda = (valor, cabecera, ancho, columna) =>
        new TableCell({
            width: { size: ancho, type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 80, bottom: 80, left: 100, right: 100 },
            ...(cabecera ? { shading: { fill: 'E7EEF5' } } : {}),
            children: [
                new Paragraph({
                    children: [
                        new TextRun({
                            text: String(valor),
                            bold: cabecera,
                            size: 20
                        })
                    ]
                })
            ]
        });

    const fila = (valores, cabecera = false) =>
        new TableRow({
            tableHeader: cabecera,
            children: valores.map((v, i) => celda(v, cabecera, anchos[i], i))
        });

    return new Table({
        width: { size: ANCHO, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        columnWidths: anchos,
        borders: {
            top: BORDE,
            bottom: BORDE,
            left: BORDE,
            right: BORDE,
            insideHorizontal: BORDE,
            insideVertical: BORDE
        },
        rows: [fila(encabezados, true), ...filas.map(r => fila(r))]
    });
}

function bloqueCodigo(lineas) {
    return lineas.map(linea =>
        new Paragraph({
            children: [new TextRun({ text: linea, font: 'Consolas', size: 18 })],
            spacing: { after: 40 }
        })
    );
}

async function main() {
    const fecha = new Date().toLocaleDateString('es-PE', {
        timeZone: 'America/Lima',
        day: '2-digit',
        month: 'long',
        year: 'numeric'
    });

    const children = [
        titulo('Módulo de monitoreo y pruebas de capacidad'),
        parrafo(
            'Sistema Imprenta — Gestión de procesos (Monitoreo 12.2). ' +
                'Documento generado automáticamente desde el repositorio imprenta-sistema.'
        ),
        datoFecha(fecha),
        parrafo(
            'El panel Gestión de procesos (rol administrador) concentra métricas en vivo, ' +
                'tráfico HTTP, fallos, integridad de OT, recursos CPU/RAM, políticas, evidencias ' +
                'y pruebas de carga alineadas al documento de capacidad (Propuesta 1 y 2).'
        ),
        parrafo('Referencia extendida: docs/plan-monitoreo-operativo.md'),

        titulo('Librerías y herramientas', HeadingLevel.HEADING_2),
        tabla(
            ['Componente', 'Tecnología', 'Uso en monitoreo'],
            [
                ['Backend', 'Express 5, Node.js', 'APIs /api/procesos/*, middleware de captura HTTP'],
                ['Persistencia', 'Mongoose / MongoDB', 'OT, logs, tráfico diario (MuestraTraficoApi)'],
                ['Seguridad', 'express-session, helmet, rate-limit', 'Panel solo administrador; CSRF en escrituras'],
                ['Gráficos UI', 'Chart.js 4.x', 'Pestaña Operaciones y recursos'],
                ['Carga', 'k6 (CLI) + motor Node', 'scripts/k6/prueba-capacidad.js'],
                ['Informes', 'HTML + docx (npm docx)', 'Exportación post-prueba'],
                ['Tests', 'node:test', 'tests/*monitoreo*, pruebas-carga, etc.']
            ],
            [2200, 2600, 4560]
        ),
        parrafo(
            'No se usa APM comercial. Monitoreo embebido: muestras en memoria, ' +
                'agregados al consultar y persistencia selectiva (MongoDB y JSON en data/).'
        ),

        titulo('Arquitectura', HeadingLevel.HEADING_2),
        ...bloqueCodigo([
            'Navegador (index.html + app.js) → Chart.js → GET/POST /api/procesos/*',
            'Express (server-mongodb.js)',
            '  middleware → mapa-apis + metricas-procesos (excepto /api/procesos/)',
            '  mapa-cpu.js / mapa-recursos.js (muestreo ~5 s)',
            '  politicas-monitoreo.js | pruebas-carga.js | propuesta-capacidad-doc.js',
            '  trafico-api-persistencia.js | limpieza-monitoreo.js | informe-pruebas.js'
        ]),
        parrafo(
            'Cada respuesta API de negocio registra duración y estado. Operaciones M-02 a M-05 ' +
                'calculan p95 en ventana de 5 minutos.'
        ),
        parrafo(
            'Prueba de capacidad: POST /api/procesos/pruebas/ejecutar con escenario, VU, duración, ' +
                'propuestaCapacidadId y loteCapacidadId. Estado en /api/procesos/pruebas/estado.'
        ),

        titulo('Mapa de archivos — Backend (src/)', HeadingLevel.HEADING_2),
        tabla(
            ['Archivo', 'Responsabilidad'],
            [
                ['server-mongodb.js', 'Rutas /api/procesos, middleware métricas, inicio muestreo'],
                ['metricas-procesos.js', 'M-02–M-12, fallos, lentas, integridad OT'],
                ['mapa-apis.js', 'Mapa y agregado APIs en memoria'],
                ['mapa-cpu.js / mapa-recursos.js', 'CPU proceso y RAM sistema'],
                ['politicas-monitoreo.js', 'Umbrales y alertas 12.2'],
                ['pruebas-carga.js', 'Escenarios k6/Node, Propuesta 1/2, PASS/FAIL'],
                ['propuesta-capacidad-doc.js', 'Lotes documento Word'],
                ['sesion-prueba-carga.js', 'Login k6 por rol (PRUEBA_* en .env)'],
                ['trafico-api-persistencia.js', 'Tráfico por día en MongoDB'],
                ['limpieza-monitoreo.js', 'POST /api/procesos/limpiar'],
                ['informe-pruebas.js / informe-pruebas-docx.js', 'Informes HTML y DOCX']
            ],
            [3200, 6160]
        ),

        titulo('Mapa de archivos — Frontend y datos', HeadingLevel.HEADING_2),
        tabla(
            ['Ruta', 'Uso'],
            [
                ['public/index.html', 'Vista Gestión de procesos y panel k6'],
                ['public/js/app.js', 'Métricas, pruebas, Propuesta 1/2, consola PNF'],
                ['public/js/vendor/chart.umd.js', 'Chart.js'],
                ['scripts/k6/prueba-capacidad.js', 'Script k6'],
                ['data/eventos-procesos.json', 'Eventos y alertas'],
                ['data/evidencias-monitoreo.json', 'Evidencias 12.2']
            ],
            [3800, 5560]
        ),

        titulo('APIs REST (administrador)', HeadingLevel.HEADING_2),
        tabla(
            ['Método', 'Ruta', 'Descripción'],
            [
                ['GET', '/api/procesos/metricas', 'Métricas completas e integridad'],
                ['GET', '/api/procesos/mapa', 'Mapa de APIs'],
                ['GET', '/api/procesos/alertas', 'Alertas según políticas'],
                ['POST', '/api/procesos/limpiar', 'Limpiar monitoreo'],
                ['GET', '/api/procesos/pruebas', 'Catálogo y propuestas capacidad'],
                ['POST', '/api/procesos/pruebas/ejecutar', 'Iniciar prueba k6/Node'],
                ['GET', '/api/procesos/pruebas/informe', 'Descargar informe HTML']
            ],
            [1200, 4160, 4000]
        ),

        titulo('Pestañas del panel', HeadingLevel.HEADING_2),
        viñeta('Resumen — KPIs generales'),
        viñeta('Operaciones — APIs, tiempos críticos, lentas ≥ 2 s'),
        viñeta('Fallos — HTTP; en FAIL k6, APIs agregadas de la prueba'),
        viñeta('Recursos — CPU y memoria'),
        viñeta('Alertas — políticas-monitoreo.js'),
        viñeta('Integridad — duplicados OT (M-10), estado vs historial (M-11)'),
        viñeta('Panel pruebas — Propuesta 1 (1/3/5 cotizadores, 10 min) y Propuesta 2 (100/500/1000 OT, 4 roles)'),

        titulo('Propuesta de capacidad', HeadingLevel.HEADING_2),
        viñeta(
            'Propuesta 1: escenario propuesta-1-registro-cotizacion-ot, cotizador, VU 1/3/5, 600 s.'
        ),
        viñeta(
            'Propuesta 2: multirrol (cotizador, diseñador, maquinista, administrador), 4 VU, lotes por volumen OT.'
        ),
        parrafo('Lógica: planEjecucionPrueba() en src/pruebas-carga.js'),

        titulo('Ejecución', HeadingLevel.HEADING_2),
        ...bloqueCodigo([
            'npm start          # servidor (puerto en .env, ej. 3003)',
            'npm test           # pruebas automatizadas',
            'k6 version         # opcional, pruebas de carga'
        ]),
        parrafo(
            'Acceso UI: menú Gestión de procesos como administrador. ' +
                'Variables PRUEBA_* en .env.example para sesiones k6.'
        ),

        titulo('Utilidades consola (localhost — PNF)', HeadingLevel.HEADING_2),
        viñeta('pruebaApiProtegida() / pruebaApiPerfil()'),
        viñeta('pruebaSesionPnf06() — logout y comprobación 401'),
        viñeta('pruebaSinSesionPnf03() — sin sesión (ventana privada)'),

        titulo('Criterios y mantenimiento', HeadingLevel.HEADING_2),
        viñeta('PASS k6: error HTTP ≤ 1 %, p95 ≤ 3000 ms (pruebas-carga.js)'),
        viñeta('Operación: ventana 5 min, políticas en politicas-monitoreo.js'),
        viñeta('Tras cambios: reiniciar Node y Ctrl+F5 en el navegador'),

        titulo('Implementación reciente (resumen)', HeadingLevel.HEADING_2),
        viñeta('Formulario Propuesta 1/2 con lotes y catálogo de reserva en frontend'),
        viñeta('Propuesta 2: 1 VU por rol en paralelo'),
        viñeta('Fallos de prueba: tablas APIs ejecutadas y más lentas'),
        viñeta('Tráfico diario en MongoDB (API); utilidades consola PNF-03/PNF-06')
    ];

    const doc = new Document({
        creator: 'imprenta-sistema',
        title: 'Módulo de monitoreo y pruebas de capacidad',
        description: 'Documentación técnica del módulo de monitoreo',
        sections: [{ children }]
    });

    const buffer = await Packer.toBuffer(doc);
    const destino = process.argv[2] || path.join(__dirname, '..', 'docs', 'README-monitoreo.docx');
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, buffer);
    console.log('Documento Word generado:', path.resolve(destino));
}

function datoFecha(fecha) {
    return new Paragraph({
        children: [
            new TextRun({ text: 'Fecha de generación: ', bold: true }),
            new TextRun(fecha)
        ],
        spacing: { after: 160 }
    });
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
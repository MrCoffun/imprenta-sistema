const test = require('node:test');
const assert = require('node:assert/strict');
const { inflateRawSync } = require('node:zlib');
const { generarInformeGerencia } = require('../src/informe-pruebas');

// Leer los miembros esenciales del OOXML sin depender de una biblioteca ZIP de producción.
function miembroZip(buffer, nombre) {
    const fin = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    assert.ok(fin >= 0, 'El DOCX debe contener un directorio ZIP válido');
    let cursor = buffer.readUInt32LE(fin + 16);
    const entradas = buffer.readUInt16LE(fin + 10);
    for (let indice = 0; indice < entradas; indice++) {
        assert.equal(buffer.readUInt32LE(cursor), 0x02014b50);
        const largoNombre = buffer.readUInt16LE(cursor + 28);
        const largoExtra = buffer.readUInt16LE(cursor + 30);
        const largoComentario = buffer.readUInt16LE(cursor + 32);
        const miembro = buffer.subarray(cursor + 46, cursor + 46 + largoNombre).toString('utf8');
        if (miembro === nombre) {
            const metodo = buffer.readUInt16LE(cursor + 10);
            const largo = buffer.readUInt32LE(cursor + 20);
            const local = buffer.readUInt32LE(cursor + 42);
            assert.equal(buffer.readUInt32LE(local), 0x04034b50);
            const inicio = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
            const contenido = buffer.subarray(inicio, inicio + largo);
            assert.ok(metodo === 0 || metodo === 8, 'Compresión OOXML compatible');
            return (metodo === 8 ? inflateRawSync(contenido) : contenido).toString('utf8');
        }
        cursor += 46 + largoNombre + largoExtra + largoComentario;
    }
    assert.fail(`Falta el miembro OOXML ${nombre}`);
}

function textoWord(xml) {
    return [...xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)]
        .map(coincidencia => coincidencia[1]
            .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'))
        .join(' ');
}

function datosPrueba() {
    return {
        prueba: {
            estado: 'terminada',
            escenarioId: 'flujo-cotizador',
            escenario: 'Cotizador — flujo de trabajo',
            propuestaCapacidadId: 'propuesta-1',
            propuestaCapacidadTitulo: 'Propuesta 1 — Registrar cotizaciones y generar OT',
            motor: 'k6', vus: 100, duracionSegundos: 30, tipo: 'lectura',
            iniciadaEn: '2026-11-29T15:00:00.000Z',
            finalizadaEn: '2026-11-29T15:00:30.000Z',
            completadas: 500, exitosas: 498, fallidas: 2,
            informe: {
                veredicto: 'FAIL', p95Ms: 3500, errorPorcentaje: 0.4,
                rps: 16.2, completadas: 500, exitosas: 498, fallidas: 2,
                motivos: ['p95 3500 ms > 3000 ms']
            }
        },
        responsable: 'Operador <Carga> & "QA"',
        baseUrl: 'http://localhost:3003',
        metricasResumen: { llamadas: 120, fallidas: 2, apisDistintas: 8, cpuProceso: 45, memoriaMb: 128 },
        integridadPostPrueba: [{ nombre: 'Identificadores de OT duplicados', nivel: 'INFO', detalle: 'Sin duplicados almacenados' }]
    };
}

test('genera un Word real con resultados, propuesta y APIs del flujo', async () => {
    const documento = await generarInformeGerencia(datosPrueba());
    assert.ok(Buffer.isBuffer(documento.docx));
    assert.equal(documento.docx.readUInt32LE(0), 0x04034b50, 'Debe ser un archivo ZIP DOCX real');
    assert.match(documento.nombreArchivo, /^informe-capacidad-.*\.docx$/);
    assert.equal(documento.html, undefined);
    const tipos = miembroZip(documento.docx, '[Content_Types].xml');
    assert.match(tipos, /application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document\.main\+xml/);
    const xml = miembroZip(documento.docx, 'word/document.xml');
    const texto = textoWord(xml);
    assert.match(texto, /FAIL/);
    assert.match(texto, /3500/);
    assert.match(texto, /Funcionalidad crítica/);
    assert.match(texto, /GET \/api\/cotizaciones/);
    assert.doesNotMatch(texto, /GET \/api\/dashboard/);
    assert.match(texto, /Sin duplicados almacenados/);
    assert.match(texto, /Operador <Carga> & "QA"/);
    assert.match(xml, /&lt;Carga&gt;/);
    assert.doesNotMatch(xml, /<Carga>/);
    assert.doesNotMatch(texto, /\bundefined\b|\bNaN\b/);
    assert.equal(documento.payload.informe.veredicto, 'FAIL');
    assert.ok(documento.payload.fichaPropuestaCapacidad);
});

test('los resultados ausentes se presentan como datos faltantes sin inventar latencia cero', async () => {
    const documento = await generarInformeGerencia({
        prueba: { estado: 'error', escenarioId: 'flujo-cotizador', escenario: 'Prueba sin mediciones' },
        responsable: 'admin'
    });
    const texto = textoWord(miembroZip(documento.docx, 'word/document.xml'));
    assert.match(texto, /Sin dato|No disponible|sin mediciones/i);
    assert.doesNotMatch(texto, /\bundefined\b|\bNaN\b/);
    assert.doesNotMatch(texto, /(?:p95|Latencia)[^|\n]{0,25}\b0\s*ms/i);
    assert.equal(documento.payload.informe, null);
});

test('el informe generado identifica el resultado insuficiente por falta de p95', async () => {
    const datos = datosPrueba();
    datos.prueba.informe = {
        ...datos.prueba.informe,
        veredicto: 'INSUFICIENTE',
        p95Ms: null,
        errorPorcentaje: 2,
        motivos: ['No se registró la latencia p95']
    };
    const documento = await generarInformeGerencia(datos);
    assert.match(documento.payload.conclusion, /insuficiente porque no se registró la latencia p95/);
    assert.match(documento.payload.conclusion, /errores HTTP.*por encima del umbral/);
    const texto = textoWord(miembroZip(documento.docx, 'word/document.xml'));
    assert.match(texto, /INSUFICIENTE/);
    assert.doesNotMatch(texto, /La prueba no cumple los umbrales/);
});

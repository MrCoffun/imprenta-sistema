const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
    listarEscenarios,
    listarCatalogoPruebas,
    VUS_PERMITIDOS,
    VUS_PRUEBA_LIBRE,
    VUS_DOCUMENTO,
    UMBRALES,
    iniciarPruebaCarga,
    calcularInforme,
    combinarResumenesK6,
    enriquecerPruebaParaInforme,
    leerResumenK6,
    planEjecucionPrueba
} = require('../src/pruebas-carga');

test('expone escenarios de estrés y capacidades altas', () => {
    const catalogo = listarCatalogoPruebas();
    const escenarios = listarEscenarios();
    assert.ok(escenarios.some(item => item.id === 'flujo-cotizador'));
    assert.ok(escenarios.some(item => item.id === 'proceso-completo'));
    assert.ok(escenarios.some(item => item.id === 'estres-total'));
    assert.ok(escenarios.some(item => item.id === 'flujo-trabajo'));
    assert.ok(!escenarios.some(item => item.id === 'mezcla-operativa'));
    assert.ok(escenarios.some(item => item.id === 'generacion-cotizacion' && item.creaDatos));
    assert.ok(escenarios.some(item => item.id === 'menu-ot-activas' && item.modulo === 'ordenes'));
    assert.ok(listarCatalogoPruebas().modulos.some(item => item.id === 'diseno'));
    assert.ok(escenarios.some(item => item.id === 'cotizar-mano-obra'));
    assert.ok(listarCatalogoPruebas().modulos.length >= 4);
    assert.ok(!listarCatalogoPruebas().modulos.some(item => item.id === 'dashboard'));
    assert.ok(!catalogo.modulos.some(item => item.id === 'usuarios'));
    assert.ok(!catalogo.modulos.some(item => item.id === 'clientes'));
    assert.ok(!escenarios.some(item => item.id === 'menu-clientes'));
    assert.deepEqual(VUS_DOCUMENTO, [1, 3, 4, 5]);
    assert.deepEqual(VUS_PRUEBA_LIBRE, [10, 50, 100, 500, 1000]);
    assert.deepEqual(VUS_PERMITIDOS, [1, 3, 4, 5, 10, 50, 100, 500, 1000]);
    assert.ok(catalogo.propuestasCapacidad.every(p => Array.isArray(p.lotesPrueba)));
    assert.equal(catalogo.propuestasCapacidad[0].lotesPrueba.length, 3);
    assert.equal(catalogo.propuestasCapacidad[1].lotesPrueba.length, 3);
    assert.equal(UMBRALES.errorMaxPorcentaje, 1);
    assert.equal(UMBRALES.p95MaxMs, 3000);
});

test('calcula informe PASS/FAIL con p95, error y rps', () => {
    const pass = calcularInforme({
        completadas: 100,
        exitosas: 100,
        fallidas: 0,
        latenciasMs: Array.from({ length: 100 }, () => 200),
        duracionSegundos: 10
    });
    assert.equal(pass.veredicto, 'PASS');
    assert.equal(pass.p95Ms, 200);
    assert.equal(pass.errorPorcentaje, 0);
    assert.equal(pass.rps, 10);

    const failError = calcularInforme({
        completadas: 100,
        exitosas: 90,
        fallidas: 10,
        latenciasMs: Array.from({ length: 100 }, () => 100),
        duracionSegundos: 10
    });
    assert.equal(failError.veredicto, 'FAIL');
    assert.ok(failError.motivos.some(m => /error/i.test(m)));

    const failP95 = calcularInforme({
        completadas: 20,
        exitosas: 20,
        fallidas: 0,
        latenciasMs: Array.from({ length: 20 }, () => 4500),
        duracionSegundos: 5
    });
    assert.equal(failP95.veredicto, 'FAIL');
    assert.ok(failP95.motivos.some(m => /p95/i.test(m)));
});

test('lee el resumen plano de k6 v2', () => {
    const ruta = path.join(os.tmpdir(), `k6-resumen-test-${Date.now()}.json`);
    fs.writeFileSync(ruta, JSON.stringify({
        metrics: {
            http_reqs: { count: 57, rate: 27.5 },
            http_req_duration: { 'p(95)': 3.99, avg: 2.5 },
            http_req_failed: { value: 1, passes: 57, fails: 0 },
            checks: { passes: 50, fails: 7, value: 0.87 }
        }
    }));
    const resumen = leerResumenK6(ruta);
    fs.unlinkSync(ruta);
    assert.equal(resumen.completadas, 57);
    assert.equal(resumen.p95Ms, 3.99);
    assert.ok(resumen.errorPorcentaje > 10);
    assert.equal(resumen.rps, 27.5);
});

test('la falta de p95 produce un resultado insuficiente y conserva los errores observados', () => {
    for (const p95MsExterno of [null, '', NaN, Infinity, -1]) {
        const resultado = calcularInforme({
            completadas: 10, exitosas: 9, fallidas: 1, p95MsExterno
        });
        assert.equal(resultado.veredicto, 'INSUFICIENTE');
        assert.equal(resultado.p95Ms, null);
        assert.equal(resultado.errorPorcentaje, 10);
        assert.match(resultado.motivos.join(' '), /No se registró la latencia p95/);
    }
    assert.equal(calcularInforme({ p95MsExterno: 0 }).veredicto, 'INSUFICIENTE');
    assert.equal(calcularInforme({ completadas: 1, p95MsExterno: 0 }).veredicto, 'PASS');
});

test('no usa p90 en lugar de p95 en los resúmenes de k6', t => {
    const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'k6-resumen-sin-p95-'));
    const ruta = path.join(carpeta, 'resumen.json');
    t.after(() => {
        fs.unlinkSync(ruta);
        fs.rmdirSync(carpeta);
    });
    const p90 = { 'p(90)': 37 };
    for (const http_req_duration of [p90, { values: p90 }]) {
        fs.writeFileSync(ruta, JSON.stringify({
            metrics: { http_reqs: { count: 6, rate: 2 }, http_req_duration }
        }));
        const resumen = leerResumenK6(ruta);
        const resultado = calcularInforme({ ...resumen, p95MsExterno: resumen.p95Ms });
        assert.equal(resumen.p95Ms, null);
        assert.equal(resultado.veredicto, 'INSUFICIENTE');
    }
});

test('un resumen multirrol parcial no acredita el p95 de toda la prueba', () => {
    const valido = { completadas: 10, exitosas: 10, p95Ms: 60 };
    const sinP95 = { completadas: 10, exitosas: 10, p95Ms: null };
    assert.equal(combinarResumenesK6([valido, { ...valido, p95Ms: 80 }]).p95Ms, 80);
    assert.equal(combinarResumenesK6([valido, sinP95]).p95Ms, null);
    assert.equal(combinarResumenesK6([valido, null]).p95Ms, null);
});

test('un PASS histórico sin p95 se presenta como insuficiente', () => {
    const prueba = { estado: 'terminada', informe: { veredicto: 'PASS', p95Ms: null } };
    const exportable = enriquecerPruebaParaInforme(prueba);
    assert.equal(exportable.informe.veredicto, 'INSUFICIENTE');
    assert.match(exportable.mensaje, /INSUFICIENTE · p95 sin dato/);
    assert.equal(prueba.informe.veredicto, 'PASS');
});

test('planifica ejecución por rol y multirrol administrador', () => {
    const cotizador = planEjecucionPrueba('cotizador', 'proceso-completo');
    assert.equal(cotizador.modo, 'simple');
    assert.equal(cotizador.escenarioId, 'flujo-cotizador');
    assert.equal(cotizador.escenarioAjustado, true);

    const admin = planEjecucionPrueba('administrador', 'proceso-completo');
    assert.equal(admin.modo, 'multirrol');
    assert.equal(admin.pasos.length, 3);

    const disenador = planEjecucionPrueba('diseñador', 'flujo-cotizador');
    assert.equal(disenador.escenarioId, 'cotizar-mano-obra');

    const doc1 = planEjecucionPrueba('administrador', 'flujo-cotizador', {
        propuestaCapacidadId: 'propuesta-1'
    });
    assert.equal(doc1.documento, 'propuesta-1');
    assert.equal(doc1.rol, 'cotizador');
    assert.equal(doc1.escenarioId, 'propuesta-1-registro-cotizacion-ot');

    const doc2 = planEjecucionPrueba('administrador', 'flujo-trabajo', {
        propuestaCapacidadId: 'propuesta-2'
    });
    assert.equal(doc2.pasos.length, 4);
    assert.equal(doc2.pasos[0].rol, 'cotizador');
    assert.equal(doc2.pasos[3].escenarioId, 'gestion-admin-documento');
    assert.equal(doc2.vusPorRol, 1);
});

test('rechaza una prueba sin sesión o con capacidad inválida', async () => {
    const sinSesion = await iniciarPruebaCarga({
        baseUrl: 'http://127.0.0.1:3003',
        cookie: '',
        escenarioId: 'flujo-trabajo',
        vus: 10,
        duracionSegundos: 15,
        motor: 'node'
    });
    assert.equal(sinSesion.ok, false);

    const vusInvalidos = await iniciarPruebaCarga({
        baseUrl: 'http://127.0.0.1:3003',
        cookie: 'connect.sid=demo',
        escenarioId: 'flujo-trabajo',
        vus: 99,
        duracionSegundos: 15,
        motor: 'node'
    });
    assert.equal(vusInvalidos.ok, false);
});

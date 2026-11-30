const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { leerResumenK6 } = require('../src/pruebas-carga');

test('el informe cuenta fallos HTTP reales aunque el escenario admita 400 o 403', () => {
    const ruta = path.join(os.tmpdir(), `k6-errores-reales-${Date.now()}.json`);
    fs.writeFileSync(ruta, JSON.stringify({ metrics: {
        http_reqs: { count: 20, rate: 2 },
        http_req_duration: { 'p(95)': 450 },
        http_req_failed: { value: 0 },
        checks: { passes: 24, fails: 0 },
        solicitudes_observadas: { count: 20 },
        solicitudes_fallidas: { count: 4 }
    } }));
    try {
        const resumen = leerResumenK6(ruta);
        assert.equal(resumen.errorPorcentaje, 20);
        assert.equal(resumen.fallidas, 4);
        assert.equal(resumen.exitosas, 16);
    } finally { fs.unlinkSync(ruta); }
});

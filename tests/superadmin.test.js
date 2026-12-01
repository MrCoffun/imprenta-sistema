const { test } = require('node:test');
const assert = require('node:assert/strict');
const { esSuperadmin, ROL_SUPERADMIN } = require('../src/superadmin');
const { permiteCambiarEstadoOT } = require('../src/estados-ot');

test('esSuperadmin reconoce administrador sin importar mayúsculas', () => {
    assert.equal(ROL_SUPERADMIN, 'administrador');
    assert.equal(esSuperadmin('Administrador'), true);
    assert.equal(esSuperadmin('cotizador'), false);
});

test('administrador puede cualquier transición definida en el flujo de OT', () => {
    assert.equal(permiteCambiarEstadoOT('administrador', 'En Impresión', 'En Revisión'), true);
    assert.equal(permiteCambiarEstadoOT('maquinista', 'En Diseño', 'En Impresión'), false);
    assert.equal(permiteCambiarEstadoOT('administrador', 'En Diseño', 'En Impresión'), true);
});
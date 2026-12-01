const test = require('node:test');
const assert = require('node:assert/strict');
const {
    normalizarRolEjecucion,
    listarRolesEjecucionPrueba,
    ROLES_EJECUCION_PRUEBA
} = require('../src/sesion-prueba-carga');
const { listarCatalogoPruebas } = require('../src/pruebas-carga');

test('normaliza rol de ejecución y cae en administrador si es inválido', () => {
    assert.equal(normalizarRolEjecucion('Administrador'), 'administrador');
    assert.equal(normalizarRolEjecucion('diseñador'), 'diseñador');
    assert.equal(normalizarRolEjecucion('otro'), 'administrador');
});

test('expone catálogo de roles para el panel de pruebas', () => {
    assert.deepEqual(ROLES_EJECUCION_PRUEBA, [
        'administrador',
        'cotizador',
        'diseñador',
        'maquinista'
    ]);
    const roles = listarRolesEjecucionPrueba();
    assert.equal(roles.length, 4);
    assert.ok(roles.every(item => item.etiqueta && item.resumen && item.usuario));
});

test('listarCatalogoPruebas incluye rolesEjecucion', () => {
    const catalogo = listarCatalogoPruebas();
    assert.ok(Array.isArray(catalogo.rolesEjecucion));
    assert.equal(catalogo.rolEjecucionPorDefecto, 'administrador');
});
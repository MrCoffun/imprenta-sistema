import { DISENADORES } from '../../lib/cuentas.js';

export const ROL = 'disenador';
export const CUENTAS = DISENADORES;

/**
 * Consultas de diseñador. No incluye dashboard ni usuarios (eso es admin).
 * Filtra: -e K6_CONSULTAS=diseno-pendientes,ordenes-trabajo
 */
export const CONSULTAS = [
    { id: 'perfil', ruta: '/api/perfil', etiqueta: 'perfil' },
    { id: 'cotizaciones', ruta: '/api/cotizaciones?pagina=1', etiqueta: 'cotizaciones' },
    { id: 'ordenes-trabajo', ruta: '/api/ordenes-trabajo?pagina=1', etiqueta: 'ordenes-trabajo' },
    { id: 'diseno-pendientes', ruta: '/api/cotizaciones/diseno-pendientes', etiqueta: 'diseno-pendientes' },
    { id: 'historial-disenador', ruta: '/api/ordenes-trabajo/historial-disenador', etiqueta: 'historial-disenador' },
];

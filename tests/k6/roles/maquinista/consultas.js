import { MAQUINISTAS } from '../../lib/cuentas.js';

export const ROL = 'maquinista';
export const CUENTAS = MAQUINISTAS;

/**
 * Consultas de maquinista.
 * Filtra: -e K6_CONSULTAS=ordenes-trabajo,historial-maquinista
 */
export const CONSULTAS = [
    { id: 'perfil', ruta: '/api/perfil', etiqueta: 'perfil' },
    { id: 'cotizaciones', ruta: '/api/cotizaciones?pagina=1', etiqueta: 'cotizaciones' },
    { id: 'ordenes-trabajo', ruta: '/api/ordenes-trabajo?pagina=1', etiqueta: 'ordenes-trabajo' },
    { id: 'historial-maquinista', ruta: '/api/ordenes-trabajo/historial-maquinista', etiqueta: 'historial-maquinista' },
];

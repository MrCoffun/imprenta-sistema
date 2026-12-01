import { ADMIN } from '../../lib/cuentas.js';

export const ROL = 'admin';
export const CUENTAS = ADMIN;

/**
 * Consultas de administrador. Comenta o borra una línea para no pegarle.
 * Filtra en caliente: -e K6_CONSULTAS=dashboard,usuarios,cotizaciones
 */
export const CONSULTAS = [
    { id: 'perfil', ruta: '/api/perfil', etiqueta: 'perfil' },
    { id: 'dashboard', ruta: '/api/dashboard', etiqueta: 'dashboard' },
    { id: 'usuarios', ruta: '/api/usuarios', etiqueta: 'usuarios' },
    { id: 'clientes', ruta: '/api/clientes?pagina=1&porPagina=10', etiqueta: 'clientes' },
    { id: 'tarifas', ruta: '/api/tarifas', etiqueta: 'tarifas' },
    { id: 'cotizaciones', ruta: '/api/cotizaciones?pagina=1', etiqueta: 'cotizaciones' },
    { id: 'ordenes-trabajo', ruta: '/api/ordenes-trabajo?pagina=1', etiqueta: 'ordenes-trabajo' },
    { id: 'pendientes-aprobacion', ruta: '/api/cotizaciones/pendientes-aprobacion', etiqueta: 'pendientes-aprobacion' },
    { id: 'pendientes-disenador', ruta: '/api/cotizaciones/pendientes-disenador', etiqueta: 'pendientes-disenador' },
    { id: 'historial-aprobadas', ruta: '/api/cotizaciones/historial/aprobadas', etiqueta: 'historial-aprobadas' },
    { id: 'historial-rechazadas', ruta: '/api/cotizaciones/historial/rechazadas', etiqueta: 'historial-rechazadas' },
];

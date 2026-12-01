/**
 * Cuentas de prueba. Si cambias una contraseña, actualiza también
 * scripts/k6/preparar-datos.js y vuelve a correr npm run k6:preparar.
 */
export const ADMIN = [
    { usuario: 'admin', contraseña: 'Admin123' },
];

export const COTIZADORES = [1, 2, 3, 4, 5].map((n) => ({
    usuario: `cotizador${n}`,
    contraseña: 'Cotizador123',
}));

export const DISENADORES = [1, 2, 3].map((n) => ({
    usuario: `disenador${n}`,
    contraseña: 'Diseno123',
}));

export const MAQUINISTAS = [1, 2, 3].map((n) => ({
    usuario: `maquinista${n}`,
    contraseña: 'Maquina123',
}));

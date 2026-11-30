/**
 * Lecturas del cotizador.
 *
 *   npm run k6:cotizador
 *   k6 run -e K6_VUS=5 -e K6_DURATION=5m tests/k6/roles/cotizador/lecturas.js
 *
 * Escritura (crear cotización + OT): npm run k6:cotizador:flujo
 */
import { armarOpcionesLecturas } from '../../lib/opciones.js';
import { correrCicloLecturas, handleSummaryLecturas } from '../../lib/lecturas.js';
import { CONSULTAS, CUENTAS, ROL } from './consultas.js';

export const options = armarOpcionesLecturas(ROL);

export default function () {
    correrCicloLecturas(CUENTAS, CONSULTAS);
}

export function handleSummary(data) {
    return handleSummaryLecturas(ROL, data);
}

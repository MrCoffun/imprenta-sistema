/**
 * Lecturas del maquinista.
 *
 *   npm run k6:maquinista
 *   k6 run -e K6_VUS=3 -e K6_DURATION=2m tests/k6/roles/maquinista/lecturas.js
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

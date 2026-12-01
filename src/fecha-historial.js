/** Filtra registros con campo ISO `en` por rango de días locales (YYYY-MM-DD). */
function normalizarDia(texto) {
    if (!texto || typeof texto !== 'string') return null;
    const limpio = texto.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(limpio)) return null;
    const [y, m, d] = limpio.split('-').map(Number);
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    return limpio;
}

function diaLocalDesdeIso(iso) {
    if (!iso) return null;
    const fecha = new Date(iso);
    if (Number.isNaN(fecha.getTime())) return null;
    const y = fecha.getFullYear();
    const mo = String(fecha.getMonth() + 1).padStart(2, '0');
    const dia = String(fecha.getDate()).padStart(2, '0');
    return `${y}-${mo}-${dia}`;
}

function dentroDeRangoDias(iso, desde, hasta) {
    const dia = diaLocalDesdeIso(iso);
    if (!dia) return false;
    if (desde && dia < desde) return false;
    if (hasta && dia > hasta) return false;
    return true;
}

function filtrarPorRangoFecha(registros, { desde, hasta, campo = 'en' } = {}) {
    if (!Array.isArray(registros)) return [];
    const desdeNorm = normalizarDia(desde);
    const hastaNorm = normalizarDia(hasta);
    if (!desdeNorm && !hastaNorm) return registros.slice();
    return registros.filter(item => dentroDeRangoDias(item?.[campo], desdeNorm, hastaNorm));
}

function opcionesFechaDesdeQuery(query = {}) {
    return {
        desde: normalizarDia(query.desde),
        hasta: normalizarDia(query.hasta),
        limite: Math.min(Math.max(parseInt(query.limite, 10) || 50, 1), 500)
    };
}

module.exports = {
    normalizarDia,
    diaLocalDesdeIso,
    filtrarPorRangoFecha,
    opcionesFechaDesdeQuery
};
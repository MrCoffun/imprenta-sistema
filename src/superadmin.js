const ROL_SUPERADMIN = 'administrador';

function normalizarRolCuenta(rol) {
    return String(rol || '')
        .normalize('NFC')
        .replace(/\u200B/g, '')
        .trim()
        .toLowerCase();
}

function esSuperadmin(rol) {
    return normalizarRolCuenta(rol) === ROL_SUPERADMIN;
}

module.exports = { ROL_SUPERADMIN, esSuperadmin, normalizarRolCuenta };
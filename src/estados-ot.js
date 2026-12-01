const rolesRevision = ['administrador', 'cotizador'];

const transicionesOT = {
    Pendiente: { 'En Diseño': ['administrador', 'diseñador'] },
    'En Diseño': { 'En Impresión': ['administrador', 'diseñador'] },
    'En Impresión': { 'En Revisión': ['administrador', 'maquinista'] },
    'En Revisión': {
        'En Diseño': rolesRevision,
        'En Impresión': rolesRevision,
        Finalizada: rolesRevision
    },
    Finalizada: { Entregada: rolesRevision },
    Entregada: {}
};

const estadosOT = Object.keys(transicionesOT);
const estadosHistorialOT = ['Finalizada', 'Finalizada conforme', 'Entregada'];
const estadosActivosPorRol = new Map([
    ['diseñador', ['Pendiente', 'En Diseño']],
    ['maquinista', ['En Impresión']]
]);

const areasResponsablesOT = new Map([
    ['Pendiente', 'Diseño'],
    ['En Diseño', 'Diseño'],
    ['En Impresión', 'Impresión'],
    ['En Revisión', 'Revisión'],
    ['Finalizada', 'Entrega'],
    ['Entregada', 'Sin área activa']
]);

function normalizarEstadoOT(estado) {
    return estado === 'Finalizada conforme' ? 'Finalizada' : estado;
}

function areaResponsableOT(estado) {
    return areasResponsablesOT.get(normalizarEstadoOT(estado)) ?? 'No determinada';
}

function permiteCambiarEstadoOT(rol, estadoActual, estadoNuevo) {
    const rolNormal = String(rol || '').toLowerCase();
    const origen = estadoActual === 'Finalizada conforme' ? 'Finalizada' : estadoActual;
    const transicion = transicionesOT[origen]?.[estadoNuevo];
    if (rolNormal === 'administrador') {
        return Array.isArray(transicion);
    }
    const roles = transicion;
    return Array.isArray(roles) && roles.includes(rolNormal);
}

module.exports = { estadosOT, estadosHistorialOT, estadosActivosPorRol, permiteCambiarEstadoOT, areaResponsableOT };

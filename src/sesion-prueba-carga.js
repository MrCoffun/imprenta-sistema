const { normalizarRolCuenta } = require('./superadmin');

const ROLES_EJECUCION_PRUEBA = [
    'administrador',
    'cotizador',
    'diseñador',
    'maquinista'
];

const CUENTAS_PRUEBA_CARGA = {
    administrador: {
        usuario: process.env.PRUEBA_ADMIN_USUARIO || 'admin',
        contraseña: process.env.PRUEBA_ADMIN_PASSWORD || 'Admin123'
    },
    cotizador: {
        usuario: process.env.PRUEBA_COTIZADOR_USUARIO || 'usuario.prueba',
        contraseña: process.env.PRUEBA_COTIZADOR_PASSWORD || 'Usuario123'
    },
    diseñador: {
        usuario: process.env.PRUEBA_DISENADOR_USUARIO || 'diseno',
        contraseña: process.env.PRUEBA_DISENADOR_PASSWORD || 'Diseno123'
    },
    maquinista: {
        usuario: process.env.PRUEBA_MAQUINISTA_USUARIO || 'maquina',
        contraseña: process.env.PRUEBA_MAQUINISTA_PASSWORD || 'Maquina123'
    }
};

/** Texto del panel «detalle pruebas por roles». */
const DETALLE_PRUEBAS_POR_ROL = {
    administrador: {
        etiqueta: 'Administrador',
        cuenta: () => CUENTAS_PRUEBA_CARGA.administrador.usuario,
        resumen:
            'Menú completo, Gestión de procesos, usuarios y superadmin en APIs. Útil para flujo completo, estrés y escritura.',
        permisos:
            'Bypass de rol en servidor: cotizaciones, OT, diseño, impresión y archivos.',
        advertencias: '403 inesperados suelen indicar servidor desactualizado o sin reiniciar.'
    },
    cotizador: {
        etiqueta: 'Cotizador',
        cuenta: () => CUENTAS_PRUEBA_CARGA.cotizador.usuario,
        resumen:
            'Cotizaciones, clientes, aprobaciones, adjuntos de OT y entrega. Sin usuarios ni procesos/k6.',
        permisos:
            'GET/POST cotizaciones, PATCH aprobar, archivos de referencia en OT.',
        advertencias:
            'Confirma que la cuenta de prueba existe y la contraseña en .env si usas otra distinta.'
    },
    diseñador: {
        etiqueta: 'Diseñador',
        cuenta: () => CUENTAS_PRUEBA_CARGA.diseñador.usuario,
        resumen:
            'Mano de obra, bandejas de diseño, OT activas (diseño) y carga de diseño final.',
        permisos: 'GET diseno-pendientes, PUT propuesta, POST diseño, historial diseñador.',
        advertencias: 'Escenarios de administración o dashboard pueden responder 403.'
    },
    maquinista: {
        etiqueta: 'Maquinista',
        cuenta: () => CUENTAS_PRUEBA_CARGA.maquinista.usuario,
        resumen:
            'OT en impresión, registro de impresión e historial maquinista.',
        permisos:
            'GET OT, POST impresión, PATCH estado En Impresión → En Revisión.',
        advertencias:
            'No accede a cotizaciones ni panel de procesos; espere 403 en APIs de cotizador.'
    }
};

function normalizarRolEjecucion(rol) {
    const normal = normalizarRolCuenta(rol);
    return ROLES_EJECUCION_PRUEBA.includes(normal) ? normal : 'administrador';
}

function listarRolesEjecucionPrueba() {
    return ROLES_EJECUCION_PRUEBA.map(id => {
        const detalle = DETALLE_PRUEBAS_POR_ROL[id];
        const cuenta = CUENTAS_PRUEBA_CARGA[id];
        return {
            id,
            etiqueta: detalle.etiqueta,
            usuario: cuenta.usuario,
            resumen: detalle.resumen,
            permisos: detalle.permisos,
            advertencias: detalle.advertencias
        };
    });
}

function cookiesDeRespuesta(respuesta) {
    if (typeof respuesta.headers.getSetCookie === 'function') {
        return respuesta.headers.getSetCookie();
    }
    const unica = respuesta.headers.get('set-cookie');
    return unica ? [unica] : [];
}

function combinarCookies(partes) {
    const jar = new Map();
    for (const parte of partes) {
        const principal = String(parte).split(';')[0].trim();
        const idx = principal.indexOf('=');
        if (idx > 0) {
            jar.set(principal.slice(0, idx), principal.slice(idx + 1));
        }
    }
    return [...jar.entries()].map(([nombre, valor]) => `${nombre}=${valor}`).join('; ');
}

async function iniciarSesionPrueba(baseUrl, rolEjecutar) {
    const rol = normalizarRolEjecucion(rolEjecutar);
    const cuenta = CUENTAS_PRUEBA_CARGA[rol];
    if (!cuenta) {
        return { ok: false, error: 'Rol de ejecución no válido.' };
    }

    const partesCookie = [];
    try {
        const csrfRes = await fetch(`${baseUrl}/api/csrf-token`, {
            headers: { Accept: 'application/json' }
        });
        partesCookie.push(...cookiesDeRespuesta(csrfRes));
        const csrfBody = await csrfRes.json().catch(() => ({}));
        if (!csrfRes.ok || !csrfBody.csrfToken) {
            return { ok: false, error: 'No se pudo obtener el token CSRF para la sesión de prueba.' };
        }

        const loginRes = await fetch(`${baseUrl}/api/login`, {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                Cookie: combinarCookies(partesCookie),
                'X-CSRF-Token': csrfBody.csrfToken
            },
            body: JSON.stringify({
                usuario: cuenta.usuario,
                contraseña: cuenta.contraseña
            })
        });
        partesCookie.push(...cookiesDeRespuesta(loginRes));
        const loginBody = await loginRes.json().catch(() => ({}));

        if (!loginRes.ok) {
            const sugerencia =
                rol === 'cotizador'
                    ? ' Define PRUEBA_COTIZADOR_PASSWORD en .env o restablece la contraseña de usuario.prueba.'
                    : '';
            return {
                ok: false,
                error:
                    (loginBody.error ||
                        `No se pudo iniciar sesión como ${detalleEtiquetaRol(rol)} (${cuenta.usuario}).`) +
                    sugerencia
            };
        }

        const cookie = combinarCookies(partesCookie);
        if (!cookie) {
            return { ok: false, error: 'El inicio de sesión no devolvió cookie de sesión.' };
        }

        const validacion = await validarCookiePrueba(baseUrl, cookie, rol);
        if (!validacion.ok) return validacion;

        return {
            ok: true,
            cookie,
            rol,
            usuario: cuenta.usuario,
            etiqueta: detalleEtiquetaRol(rol)
        };
    } catch (error) {
        return {
            ok: false,
            error: `Error al abrir sesión de prueba (${detalleEtiquetaRol(rol)}): ${error.message}`
        };
    }
}

function detalleEtiquetaRol(rol) {
    return DETALLE_PRUEBAS_POR_ROL[normalizarRolEjecucion(rol)]?.etiqueta || rol;
}

async function validarCookiePrueba(baseUrl, cookie, rolEsperado = null) {
    try {
        const respuesta = await fetch(`${baseUrl}/api/sesion`, {
            headers: {
                Cookie: cookie,
                Accept: 'application/json'
            }
        });
        if (!respuesta.ok) {
            return {
                ok: false,
                error: `La sesión no sirve para la prueba (HTTP ${respuesta.status}).`
            };
        }
        const datos = await respuesta.json();
        if (!datos?.activa) {
            return {
                ok: false,
                error: 'No hay sesión activa para la prueba.'
            };
        }

        if (rolEsperado) {
            const perfil = await fetch(`${baseUrl}/api/perfil`, {
                headers: { Cookie: cookie, Accept: 'application/json' }
            });
            const perfilDatos = await perfil.json().catch(() => ({}));
            const rolVigente = normalizarRolCuenta(perfilDatos?.usuario?.rol);
            const esperado = normalizarRolEjecucion(rolEsperado);
            if (rolVigente !== esperado) {
                return {
                    ok: false,
                    error:
                        `La sesión es de rol «${rolVigente || '?'}», se esperaba «${esperado}». ` +
                        'Revisa usuario/contraseña de prueba.'
                };
            }
        }

        return { ok: true };
    } catch (error) {
        return {
            ok: false,
            error: `No se pudo validar la sesión: ${error.message}`
        };
    }
}

module.exports = {
    ROLES_EJECUCION_PRUEBA,
    CUENTAS_PRUEBA_CARGA,
    DETALLE_PRUEBAS_POR_ROL,
    normalizarRolEjecucion,
    listarRolesEjecucionPrueba,
    iniciarSesionPrueba,
    validarCookiePrueba,
    detalleEtiquetaRol
};
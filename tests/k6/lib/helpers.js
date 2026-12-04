import http from 'k6/http';
import { check, fail } from 'k6';

export const BASE_URL = (__ENV.BASE_URL || 'http://localhost:3003').replace(/\/$/, '');

export const jsonHeaders = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
};

export function extraerCookie(respuesta, nombre) {
    const lista = respuesta.cookies[nombre];
    if (!lista || !lista.length) return null;
    return lista[0].value;
}

export function iniciarSesionCon(usuario, contrasena, extra = {}) {
    const jar = new http.CookieJar();
    const rutaCsrf = `${BASE_URL}/api/csrf-token`;
    const inicial = http.get(rutaCsrf, { jar, tags: { endpoint: 'csrf', flujo: 'auth' } });
    const tokenInicial = inicial.status === 200 ? inicial.json('csrfToken') : null;
    const respuesta = http.post(
        `${BASE_URL}/api/login`,
        JSON.stringify({
            usuario,
            contraseña: contrasena,
        }),
        {
            jar,
            headers: { ...jsonHeaders, 'X-CSRF-Token': tokenInicial || '' },
            tags: Object.assign(
                { endpoint: 'login', flujo: 'auth' },
                extra.tags || {}
            ),
        }
    );

    const ingresoCorrecto = check(respuesta, {
        'login status 200': (r) => r.status === 200,
        'login devuelve usuario': (r) => {
            try {
                return Boolean(r.json('usuario.rol'));
            } catch (error) {
                return false;
            }
        },
        'login envía cookie de sesión': (r) => Boolean(extraerCookie(r, 'connect.sid')),
    });

    const sid = extraerCookie(respuesta, 'connect.sid');
    const activa = ingresoCorrecto ? http.get(rutaCsrf, { jar, tags: { endpoint: 'csrf', flujo: 'auth' } }) : null;
    const csrf = activa?.status === 200 ? activa.json('csrfToken') : null;
    return { ok: ingresoCorrecto && Boolean(csrf), sid, csrf, respuesta };
}

export function conSesion(sid, extra = {}) {
    return {
        headers: Object.assign({}, jsonHeaders, extra.headers || {}),
        cookies: { 'connect.sid': sid },
        tags: extra.tags,
    };
}

export function conEscritura(sesion, extra = {}) {
    return conSesion(sesion.sid, {
        ...extra,
        headers: { ...extra.headers, 'X-CSRF-Token': sesion.csrf }
    });
}

export function enviarPropuestaDiseno(idCotizacion, sesion, tags = {}) {
    return http.put(
        `${BASE_URL}/api/cotizaciones/${idCotizacion}/propuesta-diseno`,
        JSON.stringify({ mano_obra_diseño: 150 }),
        conEscritura(sesion, { tags: { ...tags, endpoint: 'propuesta-diseno' } })
    );
}

export function esJson(respuesta) {
    const tipo = respuesta.headers['Content-Type'] || respuesta.headers['content-type'] || '';
    return tipo.indexOf('application/json') !== -1;
}

export function consultarGet(ruta, sid, etiqueta, extraChecks = {}) {
    const respuesta = http.get(
        `${BASE_URL}${ruta}`,
        conSesion(sid, { tags: { endpoint: etiqueta, flujo: 'lectura' } })
    );

    const checks = Object.assign(
        {
            [`${etiqueta} status 200`]: (r) => r.status === 200,
            [`${etiqueta} responde JSON`]: esJson,
        },
        extraChecks
    );

    check(respuesta, checks);
    return respuesta;
}

export function elegirCuenta(cuentas) {
    if (!cuentas || !cuentas.length) {
        fail('No hay cuentas configuradas para este rol');
    }
    return cuentas[(__VU - 1) % cuentas.length];
}

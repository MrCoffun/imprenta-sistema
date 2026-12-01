import { sleep } from 'k6';
import { fail } from 'k6';
import { BASE_URL, consultarGet, elegirCuenta, iniciarSesionCon } from './helpers.js';
import { filtrarConsultas, thinkTime } from './opciones.js';

let sid;

export function correrCicloLecturas(cuentas, consultas) {
    const cuenta = elegirCuenta(cuentas);

    if (!sid) {
        const login = iniciarSesionCon(cuenta.usuario, cuenta.contraseña, {
            tags: { flujo: 'lectura' },
        });
        if (!login.ok || !login.sid) {
            fail(`Login ${cuenta.usuario} falló (${login.respuesta.status}): ${login.respuesta.body}`);
        }
        sid = login.sid;
    }

    const lista = filtrarConsultas(consultas);
    for (let i = 0; i < lista.length; i += 1) {
        consultarGet(lista[i].ruta, sid, lista[i].etiqueta);
    }

    sleep(thinkTime());
}

function metricValues(data, name) {
    const m = data.metrics && data.metrics[name];
    return (m && m.values) || {};
}

function formatMs(ms) {
    if (ms == null || Number.isNaN(ms)) return 'n/a';
    return `${(ms / 1000).toFixed(2)} s (${Math.round(ms)} ms)`;
}

export function handleSummaryLecturas(rol, data) {
    const httpDur = metricValues(data, 'http_req_duration');
    const httpFail = metricValues(data, 'http_req_failed');
    const vus = metricValues(data, 'vus');
    const report = [
        '',
        '============================================================',
        `  K6 LECTURAS - ${rol.toUpperCase()}`,
        '============================================================',
        `  URL      : ${BASE_URL}`,
        `  VUs      : ${vus.value || vus.max || __ENV.K6_VUS || 1}`,
        `  Duración : ${__ENV.K6_DURATION || (__ENV.K6_CORTO === '1' ? '20s' : '1m')}`,
        `  Consultas: ${__ENV.K6_CONSULTAS || '(todas las del rol)'}`,
        `  p95      : ${formatMs(httpDur['p(95)'])}`,
        `  Promedio : ${formatMs(httpDur.avg)}`,
        `  Máximo   : ${formatMs(httpDur.max)}`,
        `  HTTP fail: ${httpFail.rate == null ? 'n/a' : `${(httpFail.rate * 100).toFixed(2)}%`}`,
        '============================================================',
        '',
    ].join('\n');

    return {
        stdout: report,
        [`tests/k6/results/resultado-${rol}-lecturas.txt`]: report,
    };
}

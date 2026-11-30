/**
 * Knobs comunes para todas las pruebas de lecturas.
 *
 *   K6_VUS        usuarios virtuales          default 1
 *   K6_DURATION   duración (30s, 2m, 10m)     default 1m
 *   K6_THINK      pausa entre ciclos, segundos default 1
 *   K6_CONSULTAS  ids de consultas, separadas por coma
 *                 vacío = las del archivo consultas.js
 *   K6_CORTO=1    fuerza 1 VU y 20s
 */
export function numeroEnv(nombre, fallback) {
    const crudo = __ENV[nombre];
    if (crudo == null || crudo === '') return fallback;
    const valor = Number(crudo);
    return Number.isFinite(valor) && valor > 0 ? valor : fallback;
}

export function thinkTime() {
    return numeroEnv('K6_THINK', 1);
}

export function armarOpcionesLecturas(rol) {
    const corto = __ENV.K6_CORTO === '1';
    const vus = corto ? 1 : numeroEnv('K6_VUS', 1);
    const duration = corto ? '20s' : (__ENV.K6_DURATION || '1m');

    return {
        summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)'],
        scenarios: {
            [rol]: {
                executor: 'constant-vus',
                vus,
                duration,
                gracefulStop: '10s',
                tags: { rol, tipo: 'lecturas' },
            },
        },
        thresholds: {
            http_req_failed: ['rate<0.05'],
            http_req_duration: ['p(95)<3000'],
            checks: ['rate>0.95'],
        },
    };
}

export function filtrarConsultas(consultas) {
    const crudo = (__ENV.K6_CONSULTAS || '').trim();
    if (!crudo) return consultas;

    const pedidos = crudo.split(',').map((id) => id.trim()).filter(Boolean);
    const filtradas = consultas.filter((consulta) => pedidos.indexOf(consulta.id) !== -1);

    if (!filtradas.length) {
        console.error(`K6_CONSULTAS no coincidió con ninguna consulta: ${crudo}`);
    }

    return filtradas;
}

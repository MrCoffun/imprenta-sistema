export function crearEstadoSalida() {
  return { solicitudes: 0, correctas: 0, fallidas: 0, ciclos: 0, cotizaciones: 0, ordenes: 0, omitidas: 0, latencias: [] };
}

export function registrarRespuesta(estado, respuesta) {
  const status = Number(respuesta && respuesta.status);
  const ok = status >= 200 && status < 400;
  estado.solicitudes++;
  estado[ok ? 'correctas' : 'fallidas']++;
  const ms = respuesta && respuesta.timings && respuesta.timings.duration;
  if (typeof ms === 'number' && Number.isFinite(ms) && ms >= 0) {
    estado.latencias.push(ms);
    if (estado.latencias.length > 1000) estado.latencias.shift();
  }
  return ok;
}

function textoSeguro(valor) {
  return String(valor == null ? '' : valor).replace(/[\r\n\t\u001b]/g, ' ').slice(0, 160);
}

export function formatearOperacion({ hora, vu, operacion, status, duracionMs, referencia }) {
  const codigo = Number(status) || 0;
  const resultado = codigo >= 200 && codigo < 400 ? 'OK' : 'ERROR';
  const latencia = typeof duracionMs === 'number' && Number.isFinite(duracionMs) ? `${Math.round(duracionMs)} ms` : 'sin medición';
  const motivo = codigo === 0 ? ' | Sin conexión o tiempo de espera agotado'
    : codigo === 401 ? ' | Sesión no válida'
    : codigo === 403 ? ' | Permiso denegado o token CSRF no válido'
    : codigo === 400 || codigo === 409 ? ' | La API rechazó los datos o el cambio de estado'
    : codigo >= 500 ? ' | Error del servidor' : '';
  return `[${textoSeguro(hora)}] [VU ${Number(vu) || 1}] ${resultado} | ${textoSeguro(operacion)} | HTTP ${codigo} | ${latencia}${referencia ? ` | ${textoSeguro(referencia)}` : ''}${motivo}`;
}

export function formatearTiempo(segundos) {
  if (typeof segundos !== 'number' || !Number.isFinite(segundos)) return 'sin dato';
  const total = Math.max(0, Math.ceil(segundos));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export function formatearResumen(estado, { transcurridoSegundos, restanteSegundos } = {}) {
  const ordenadas = estado.latencias.slice().sort((a, b) => a - b);
  const p95 = ordenadas.length ? `${Math.round(ordenadas[Math.ceil(ordenadas.length * 0.95) - 1])} ms` : 'sin datos';
  const porcentaje = estado.solicitudes ? `${(estado.fallidas * 100 / estado.solicitudes).toFixed(1)}%` : 'sin datos';
  const ciclosMinuto = transcurridoSegundos > 0 ? (estado.ciclos * 60 / transcurridoSegundos).toFixed(2) : 'sin datos';
  return `RESUMEN por VU | Solicitudes: ${estado.solicitudes} (${estado.correctas} correctas, ${estado.fallidas} fallidas; errores ${porcentaje}) | Cotizaciones: ${estado.cotizaciones} | OT: ${estado.ordenes} | Ciclos: ${estado.ciclos} (${ciclosMinuto}/min) | Omitidas: ${estado.omitidas} | p95 últimas ${ordenadas.length} solicitudes: ${p95} | Transcurrido: ${formatearTiempo(transcurridoSegundos)} | Restante: ${formatearTiempo(restanteSegundos)}`;
}

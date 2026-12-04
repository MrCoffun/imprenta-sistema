// nicole estubo aqui
import k6Http from 'k6/http';
import { check, sleep } from 'k6';
import exec from 'k6/execution';
import { Counter } from 'k6/metrics';
import { crearEstadoSalida, registrarRespuesta, formatearOperacion, formatearResumen, formatearTiempo } from './salida-capacidad.mjs';

const baseUrl = __ENV.BASE_URL || 'http://127.0.0.1:3003';
const cookie = __ENV.COOKIE || '';
const cookieDisenador = __ENV.COOKIE_DISENADOR || '';
const escenario = __ENV.ESCENARIO || 'estres-total';
const rolPrueba = __ENV.ROL_PRUEBA || '';
const usuarioPrueba = __ENV.USUARIO_PRUEBA || '';
const propuestaCapacidad = __ENV.PROPUESTA_CAPACIDAD || '';
const ritmoPropuesta1 = __ENV.RITMO_PROPUESTA_1 === '1';
const simulaImpresion = escenario === 'escritura-estado-ot' && rolPrueba === 'maquinista';
const intervaloImpresionMs = Math.max(0, Number(__ENV.K6_P2_IMPRESION_INTERVALO_MS) || 0);
const duracionPrueba = Number(__ENV.K6_PANEL_DURACION_SEGUNDOS) || 0;
const vusPrueba = Number(__ENV.K6_PANEL_VUS) || 1;
const salidaDetallada = vusPrueba <= 5;
const estadoSalida = crearEstadoSalida();
const solicitudesObservadas = new Counter('solicitudes_observadas');
const solicitudesFallidas = new Counter('solicitudes_fallidas');
const cotizacionesCreadas = new Counter('cotizaciones_creadas');
const ordenesGeneradas = new Counter('ordenes_generadas');
const ciclosCompletados = new Counter('ciclos_completados');
const pasosOmitidos = new Counter('pasos_omitidos');
let ultimoResumen = 0;
let erroresMostrados = 0;
let siguienteImpresion = 0;

function horaLocal() { return new Date(Date.now() - 5 * 3600000).toISOString().slice(11, 19); }
function transcurrido() { return exec.instance.currentTestRunDuration / 1000; }
function restantePrueba() { return duracionPrueba > 0 ? Math.max(0, duracionPrueba - transcurrido()) : null; }
function informar(mensaje) { console.log(`[${horaLocal()}] [VU ${__VU}] ${mensaje}`); }
function resumenEnVivo(forzar = false) {
  if (!forzar && Date.now() - ultimoResumen < 15000) return;
  informar(formatearResumen(estadoSalida, { transcurridoSegundos: transcurrido(), restanteSegundos: restantePrueba() }));
  ultimoResumen = Date.now();
  erroresMostrados = 0;
}

function nombreOperacion(metodo, ruta) {
  if (metodo === 'POST' && ruta === '/api/cotizaciones') return 'Guardar cotización';
  if (ruta.endsWith('/aprobar')) return 'Aprobar cotización y generar OT';
  if (ruta.endsWith('/estado')) return 'Actualizar estado de OT';
  if (metodo === 'POST' && ruta.endsWith('/impresion')) return 'Registrar impresión de OT';
  if (ruta.endsWith('/propuesta-diseno')) return 'Actualizar propuesta de diseño';
  const nombres = { '/api/tarifas': 'Consultar tarifas', '/api/clientes': 'Consultar clientes', '/api/csrf-token': 'Preparar autorización de escritura', '/api/cotizaciones': 'Consultar cotizaciones', '/api/ordenes-trabajo': 'Consultar órdenes de trabajo', '/api/usuarios': 'Consultar usuarios', '/api/procesos/metricas': 'Consultar métricas del servidor' };
  return nombres[ruta] || `${metodo} ${ruta}`;
}

function solicitar(metodo, argumentos) {
  const respuesta = k6Http[metodo.toLowerCase()].apply(k6Http, argumentos);
  const ruta = String(argumentos[0]).slice(baseUrl.length).split('?')[0];
  const ok = registrarRespuesta(estadoSalida, respuesta);
  solicitudesObservadas.add(1);
  solicitudesFallidas.add(ok ? 0 : 1);
  check(respuesta, { 'operación HTTP correcta (2xx/3xx)': () => ok });
  let referencia = '';
  if (ok && metodo === 'POST' && ruta === '/api/cotizaciones') {
    try {
      const cuerpo = respuesta.json();
      const cotizacion = cuerpo.cotizacion || cuerpo;
      if (cotizacion.id_cotizacion) {
        estadoSalida.cotizaciones++;
        cotizacionesCreadas.add(1);
        referencia = cotizacion.codigo_cotizacion || `COT id=${cotizacion.id_cotizacion}`;
      }
    } catch (_) { /* La respuesta inválida se informa en la validación del flujo. */ }
  }
  if (ok && ruta.endsWith('/aprobar')) {
    try {
      const cuerpo = respuesta.json();
      const orden = cuerpo.orden_trabajo || cuerpo;
      if (orden.codigo_ot || orden.id_ot) {
        estadoSalida.ordenes++;
        ordenesGeneradas.add(1);
        referencia = orden.codigo_ot || `OT id=${orden.id_ot}`;
      }
    } catch (_) { /* No contabilizar una OT que no fue confirmada por la API. */ }
  }
  if (salidaDetallada || (!ok && erroresMostrados < 3)) {
    console.log(formatearOperacion({ hora: horaLocal(), vu: __VU, operacion: nombreOperacion(metodo, ruta), status: respuesta.status, duracionMs: respuesta.timings.duration, referencia }));
    if (!ok) erroresMostrados++;
  }
  return respuesta;
}
const http = {
  get: (...args) => solicitar('GET', args),
  post: (...args) => solicitar('POST', args),
  put: (...args) => solicitar('PUT', args),
  patch: (...args) => solicitar('PATCH', args),
  expectedStatuses: (...args) => k6Http.expectedStatuses(...args)
};

function informarOmitida(motivo) {
  estadoSalida.omitidas++;
  pasosOmitidos.add(1);
  if (salidaDetallada || Date.now() - ultimoResumen >= 15000) informar(`OMITIDO | ${motivo}`);
}

export function setup() {
  console.log('================ PRUEBA DE CAPACIDAD k6 ================');
  console.log(`Propuesta: ${propuestaCapacidad || 'Prueba libre'} | Escenario: ${escenario}`);
  console.log(`Rol: ${rolPrueba || 'no especificado'} | Cuenta: ${usuarioPrueba || 'sesión configurada'} | Usuarios virtuales en esta consola: ${vusPrueba}`);
  console.log(`Servidor: ${baseUrl} | Duración: ${formatearTiempo(duracionPrueba || null)} | Horario de consola: Lima`);
  console.log(ritmoPropuesta1 || propuestaCapacidad === 'propuesta-1'
    ? 'Ritmo: 1 pedido por minuto y usuario. Crear cotización, enviar propuesta de Diseño y aprobar para generar la OT.'
    : 'Cada usuario repite las operaciones de su rol; se informa si una operación no tiene datos para ejecutarse.');
  console.log('OK confirma respuesta HTTP correcta; OMITIDO significa que la operación no se ejecutó. Los resúmenes en vivo son por VU.');
  console.log('========================================================');
  return {};
}

const escenariosLectura = {
  'menu-ot-activas': [
    '/api/ordenes-trabajo?pagina=1'
  ],
  'menu-ot-revision': [
    '/api/ordenes-trabajo?pagina=1&estado=En%20Revisi%C3%B3n'
  ],
  'menu-ot-historial': [
    '/api/ordenes-trabajo?pagina=1&historial=true'
  ],
  'cotizar-mano-obra': [
    '/api/cotizaciones/diseno-pendientes'
  ],
  'mano-obra-propuesta': [
    '/api/cotizaciones/diseno-pendientes'
  ],
  'flujo-cotizador': [
    '/api/tarifas',
    '/api/cotizaciones',
    '/api/cotizaciones/pendientes-aprobacion',
    '/api/cotizaciones/pendientes-disenador'
  ],
  'consulta-ordenes': [
    '/api/ordenes-trabajo',
    '/api/ordenes-trabajo/historial-maquinista',
    '/api/ordenes-trabajo/historial-disenador'
  ],
  'consulta-cotizaciones': [
    '/api/cotizaciones',
    '/api/cotizaciones/pendientes-aprobacion',
    '/api/cotizaciones/diseno-pendientes',
    '/api/cotizaciones/pendientes-disenador',
    '/api/cotizaciones/historial/aprobadas',
    '/api/cotizaciones/historial/rechazadas'
  ],
  'flujo-trabajo': [
    '/api/cotizaciones',
    '/api/cotizaciones/pendientes-aprobacion',
    '/api/cotizaciones/diseno-pendientes',
    '/api/cotizaciones/pendientes-disenador',
    '/api/cotizaciones/historial/aprobadas',
    '/api/ordenes-trabajo',
    '/api/ordenes-trabajo/historial-disenador',
    '/api/ordenes-trabajo/historial-maquinista'
  ],
  'proceso-completo': [
    '/api/cotizaciones',
    '/api/cotizaciones/pendientes-aprobacion',
    '/api/cotizaciones/diseno-pendientes',
    '/api/cotizaciones/pendientes-disenador',
    '/api/ordenes-trabajo',
    '/api/cotizaciones/historial/aprobadas',
    '/api/cotizaciones/historial/rechazadas'
  ],
  'gestion-admin-documento': [
    '/api/usuarios',
    '/api/procesos/metricas',
    '/api/ordenes-trabajo?pagina=1',
    '/api/cotizaciones'
  ],
  'estres-total': [
    '/api/cotizaciones',
    '/api/cotizaciones/pendientes-aprobacion',
    '/api/cotizaciones/diseno-pendientes',
    '/api/cotizaciones/pendientes-disenador',
    '/api/ordenes-trabajo',
    '/api/ordenes-trabajo/historial-maquinista',
    '/api/ordenes-trabajo/historial-disenador',
    '/api/cotizaciones/historial/aprobadas',
    '/api/cotizaciones/historial/rechazadas'
  ],
  'propuesta-1-registro-cotizacion-ot': [
    '/api/tarifas',
    '/api/ordenes-trabajo?pagina=1'
  ],
  'generacion-cotizacion': [
    '/api/clientes?pagina=1&porPagina=20',
    '/api/tarifas'
  ],
  'escritura-aprobacion': [
    '/api/cotizaciones/pendientes-aprobacion'
  ],
  'escritura-estado-ot': [
    '/api/ordenes-trabajo'
  ]
};

const escenariosConGeneracion = {
  'proceso-completo': true,
  'estres-total': true,
  'generacion-cotizacion': true,
  'propuesta-1-registro-cotizacion-ot': true
};

const escenariosConEscrituraRutas = {
  'proceso-completo': true,
  'estres-total': true,
  'escritura-aprobacion': true,
  'escritura-estado-ot': true,
  'mano-obra-propuesta': true,
  'propuesta-1-registro-cotizacion-ot': true
};

export const options = {
  thresholds: {}
};

function headersBase(sesion = cookie) {
  return {
    Cookie: sesion,
    Accept: 'application/json'
  };
}

function obtenerCsrf(sesion) {
  const respuesta = http.get(`${baseUrl}/api/csrf-token`, { headers: headersBase(sesion) });
  try {
    return respuesta.json('csrfToken') || '';
  } catch (error) {
    return '';
  }
}

function fechaRequerida() {
  const fecha = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  const yyyy = fecha.getFullYear();
  const mm = String(fecha.getMonth() + 1).padStart(2, '0');
  const dd = String(fecha.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function tarifaActiva(tarifa) {
  if (!tarifa) return false;
  return tarifa.activo === true || Number(tarifa.activo) === 1;
}

function armarBodyCotizacion(cliente, tarifa) {
  if (!cliente?.id_cliente || !tarifa?.tipo_producto) return null;
  const cantidadMillar = 1000 + ((__VU || 1) % 5) * 1000;
  return JSON.stringify({
    id_cliente: Number(cliente.id_cliente),
    tipo_producto: tarifa.tipo_producto,
    tamaño: tarifa.tamaño,
    material: tarifa.material,
    impresion: tarifa.tipo_impresion || tarifa.impresion,
    color: 'Full color',
    caras: tarifa.caras || 1,
    acabado: 'Ninguno',
    sangrado: false,
    cantidad: cantidadMillar,
    fecha_requerida: fechaRequerida(),
    hora_requerida: '10:00',
    observaciones: `Prueba k6 — datos de cotización inventados (VU${__VU || 0} / iter ${__ITER || 0})`
  });
}

function capturarClienteYTarifa(headers) {
  let cliente = null;
  let tarifa = null;

  const respClientes = http.get(`${baseUrl}/api/clientes?pagina=1&porPagina=10`, { headers });
  try {
    const datos = respClientes.json();
    cliente = (datos.clientes && datos.clientes[0]) || null;
  } catch (error) {
    // ignore
  }

  const respTarifas = http.get(`${baseUrl}/api/tarifas`, { headers });
  try {
    const lista = respTarifas.json();
    if (Array.isArray(lista)) {
      tarifa = lista.find((t) => tarifaActiva(t)) || lista[0] || null;
    }
  } catch (error) {
    // ignore
  }

  return { cliente, tarifa };
}

function correrLectura(rutas) {
  const headers = headersBase();
  let cliente = null;
  let tarifa = null;
  let ordenes = [];

  for (const ruta of rutas) {
    const respuesta = http.get(`${baseUrl}${ruta}`, { headers });
    check(respuesta, {
      'estado 2xx/3xx': (r) => r.status >= 200 && r.status < 400
    });

    if (ruta.indexOf('/api/clientes') === 0) {
      try {
        const datos = respuesta.json();
        cliente = (datos.clientes && datos.clientes[0]) || null;
      } catch (error) {
        // ignore
      }
    }
    if (ruta.indexOf('/api/tarifas') === 0) {
      try {
        const lista = respuesta.json();
        tarifa =
          (Array.isArray(lista) &&
            (lista.find((t) => tarifaActiva(t)) || lista[0])) ||
          null;
      } catch (error) {
        // ignore
      }
    }

    if (simulaImpresion && ruta === '/api/ordenes-trabajo' && respuesta.status === 200) {
      const datos = respuesta.json('ordenes');
      if (Array.isArray(datos)) ordenes = datos;
    }
  }

  return { cliente, tarifa, ordenes };
}

function parametrosEscritura(sesion = cookie) {
  const csrf = obtenerCsrf(sesion);
  const headers = {
    ...headersBase(sesion),
    'Content-Type': 'application/json',
    'X-CSRF-Token': csrf
  };
  return {
    headers,
    responseCallback: http.expectedStatuses(200, 201, 202, 204, 400, 403, 404)
  };
}

function idCotizacionDesdePendientes() {
  const respuesta = http.get(`${baseUrl}/api/cotizaciones/pendientes-aprobacion`, {
    headers: headersBase()
  });
  try {
    const lista = respuesta.json();
    if (Array.isArray(lista) && lista[0]?.id_cotizacion) {
      return Number(lista[0].id_cotizacion);
    }
  } catch (error) {
    // ignore
  }
  return null;
}

function idCotizacionDesdeDiseno() {
  const respuesta = http.get(`${baseUrl}/api/cotizaciones/diseno-pendientes`, {
    headers: headersBase()
  });
  try {
    const lista = respuesta.json();
    if (Array.isArray(lista) && lista[0]?.id_cotizacion) {
      return Number(lista[0].id_cotizacion);
    }
  } catch (error) {
    // ignore
  }
  return null;
}

function idOtDesdeListado() {
  const respuesta = http.get(`${baseUrl}/api/ordenes-trabajo?pagina=1`, {
    headers: headersBase()
  });
  try {
    const datos = respuesta.json();
    const lista = datos.ordenes || [];
    const ot = lista.find((item) => item.estado === 'Pendiente') || lista[0];
    if (ot?.id_ot) return Number(ot.id_ot);
  } catch (error) {
    // ignore
  }
  return null;
}

function correrImpresionYRevision(ordenes) {
  const ahora = Date.now();
  if (ahora < siguienteImpresion) return;
  siguienteImpresion = ahora + intervaloImpresionMs;

  const orden = ordenes.find(item => item.estado === 'En Impresión' && item.id_ot);
  if (!orden) {
    informarOmitida('No hay OT en impresión disponible para el Maquinista.');
    return;
  }

  const idOt = Number(orden.id_ot);
  const cantidadRequerida = Number(orden.cantidad);
  if (!Number.isSafeInteger(cantidadRequerida) || cantidadRequerida <= 0) {
    informarOmitida(`La OT ${idOt} no tiene una cantidad requerida válida.`);
    return;
  }

  const rutaOt = `${baseUrl}/api/ordenes-trabajo/${idOt}`;
  const headers = headersBase();
  const impresiones = http.get(`${rutaOt}/impresiones`, { headers });
  if (!check(impresiones, { 'impresiones consultadas': r => r.status === 200 })) return;

  const registros = impresiones.json('impresiones');
  if (!Array.isArray(registros) || registros.some(item => !Number.isSafeInteger(item.cantidad_impresa) || item.cantidad_impresa <= 0)) {
    informarOmitida(`La OT ${idOt} no tiene un listado válido de impresiones.`);
    return;
  }

  const cantidadImpresa = registros.reduce((total, registro) => total + registro.cantidad_impresa, 0);
  const faltantes = cantidadRequerida - cantidadImpresa;
  const params = parametrosEscritura();
  if (faltantes > 0) {
    const disenos = http.get(`${rutaOt}/disenos`, { headers });
    if (!check(disenos, { 'diseños consultados': r => r.status === 200 })) return;
    const idDiseno = disenos.json('diseños')?.[0]?.id_diseño;
    if (!idDiseno) {
      informarOmitida(`La OT ${idOt} no tiene diseño para registrar la impresión.`);
      return;
    }

    const impresion = http.post(`${rutaOt}/impresion`, JSON.stringify({
      id_diseño: idDiseno,
      codigo_maquina: 'K6-PRUEBA-IMPRESION',
      cantidad_impresa: faltantes
    }), params);
    if (!check(impresion, { 'impresión registrada': r => r.status === 201 })) return;
  }

  const estado = http.patch(`${rutaOt}/estado`, JSON.stringify({ estado_nuevo: 'En Revisión' }), params);
  check(estado, {
    'OT enviada a revisión': r => r.status === 200 && r.json('orden_trabajo.estado') === 'En Revisión'
  });
}

function correrGeneracion(cliente, tarifa) {
  const params = parametrosEscritura();

  let clienteEfectivo = cliente;
  let tarifaEfectiva = tarifa;
  if (!clienteEfectivo || !tarifaEfectiva) {
    const captura = capturarClienteYTarifa(headersBase());
    clienteEfectivo = clienteEfectivo || captura.cliente;
    tarifaEfectiva = tarifaEfectiva || captura.tarifa;
  }

  const body = armarBodyCotizacion(clienteEfectivo, tarifaEfectiva);
  if (!body) {
    informarOmitida('No se puede guardar la cotización: falta un cliente o una tarifa activa.');
    check(null, {
      'contexto cliente/tarifa para POST cotización': () => false
    });
    return null;
  }

  const respuesta = http.post(`${baseUrl}/api/cotizaciones`, body, params);
  check(respuesta, {
    'generacion sin 5xx': (r) => r.status > 0 && r.status < 500,
    'cotización con body completo (no 400 por campos faltantes)': (r) =>
      r.status !== 400 || !String(r.body || '').includes('Faltan datos obligatorios')
  });

  if (respuesta.status !== 201) return null;
  try {
    const datos = respuesta.json();
    return Number(datos.cotizacion?.id_cotizacion ?? datos.id_cotizacion) || null;
  } catch (error) {
    return null;
  }
}

function correrRutasEscritura(idCotizacionEntrada) {
  const params = parametrosEscritura();

  let idCotizacion = idCotizacionEntrada;
  let idOt = null;

  const requiereAprobar =
    escenario === 'escritura-aprobacion' ||
    escenario === 'proceso-completo' ||
    escenario === 'estres-total' ||
    escenario === 'propuesta-1-registro-cotizacion-ot';

  if (requiereAprobar) {
    if (idCotizacion) {
      const propuesta = cookieDisenador && http.put(
        `${baseUrl}/api/cotizaciones/${idCotizacion}/propuesta-diseno`,
        JSON.stringify({ mano_obra_diseño: 150 }),
        parametrosEscritura(cookieDisenador)
      );
      if (!check(propuesta, { 'propuesta de diseño enviada': (r) => r?.status === 200 })) {
        informarOmitida('No se aprueba la cotización sin una propuesta enviada por Diseño.');
        return;
      }
    } else if (escenario === 'escritura-aprobacion') {
      idCotizacion = idCotizacionDesdePendientes();
    }
    if (idCotizacion) {
      const aprobar = http.patch(
        `${baseUrl}/api/cotizaciones/${idCotizacion}/aprobar`,
        '{}',
        params
      );
      check(aprobar, { 'aprobar y generar OT': (r) => r.status === 200 });
      if (aprobar.status >= 200 && aprobar.status < 300) {
        try {
          const datos = aprobar.json();
          if (datos.id_ot) idOt = Number(datos.id_ot);
        } catch (error) {
          // ignore
        }
      }
      if (!idOt) return;
    } else {
      informarOmitida('No hay cotización disponible para aprobar; no se generó una OT.');
      return;
    }
  }

  if (escenario === 'escritura-estado-ot' || escenario === 'proceso-completo' || escenario === 'estres-total') {
    if (!idOt) {
      idOt = idOtDesdeListado();
    }
    if (idOt) {
      const estado = http.patch(
        `${baseUrl}/api/ordenes-trabajo/${idOt}/estado`,
        JSON.stringify({ estado_nuevo: 'En Diseño' }),
        params
      );
      check(estado, { 'estado OT sin 5xx': (r) => r.status > 0 && r.status < 500 });
    } else {
      informarOmitida('No hay OT disponible para actualizar su estado.');
    }
  }

  if (escenario === 'mano-obra-propuesta') {
    const idDiseno = idCotizacionDesdeDiseno();
    if (idDiseno) {
      const propuesta = http.put(
        `${baseUrl}/api/cotizaciones/${idDiseno}/propuesta-diseno`,
        JSON.stringify({ mano_obra_diseño: 150 }),
        params
      );
      check(propuesta, { 'propuesta mano de obra sin 5xx': (r) => r.status > 0 && r.status < 500 });
    } else {
      informarOmitida('No hay cotización pendiente de diseño para actualizar.');
    }
  }
}

export default function () {
  if (duracionPrueba > 0 && restantePrueba() <= 0) { sleep(0.1); return; }
  const inicioCiclo = Date.now();
  if (salidaDetallada) informar(`INICIO | Ciclo ${estadoSalida.ciclos + 1}: ${nombreOperacion('GET', escenariosLectura[escenario]?.[0]?.split('?')[0] || escenario)}`);
  const rutas = escenariosLectura[escenario] || escenariosLectura['estres-total'];
  const headers = headersBase();
  const contexto = correrLectura(rutas);

  let idCotizacion = null;
  if (escenariosConGeneracion[escenario]) {
    if (!contexto.cliente || !contexto.tarifa) {
      const captura = capturarClienteYTarifa(headers);
      contexto.cliente = contexto.cliente || captura.cliente;
      contexto.tarifa = contexto.tarifa || captura.tarifa;
    }
    idCotizacion = correrGeneracion(contexto.cliente, contexto.tarifa);
  }

  if (simulaImpresion) {
    correrImpresionYRevision(contexto.ordenes);
  } else if (escenariosConEscrituraRutas[escenario]) {
    correrRutasEscritura(idCotizacion);
  }

  if (escenario === 'generacion-cotizacion') {
    const lista = http.get(`${baseUrl}/api/cotizaciones`, { headers: headersBase() });
    check(lista, { 'lista cotizaciones ok': (r) => r.status >= 200 && r.status < 400 });
  }

  estadoSalida.ciclos++;
  ciclosCompletados.add(1);
  resumenEnVivo(salidaDetallada);
  if (ritmoPropuesta1 || propuestaCapacidad === 'propuesta-1') {
    let espera = Math.max(0, 60 - (Date.now() - inicioCiclo) / 1000);
    while (espera > 0) {
      const restante = restantePrueba();
      if (restante !== null && restante <= 0) break;
      const pausa = Math.min(15, espera, restante === null ? espera : restante);
      informar(restante !== null && restante <= espera
        ? `EN ESPERA | Ciclo completado. Quedan ${formatearTiempo(restante)} de prueba; no corresponde otro pedido antes del cierre.`
        : `EN ESPERA | Siguiente pedido en ${Math.ceil(espera)} s (ritmo de 1/min). Restante de prueba: ${formatearTiempo(restante)}.`);
      sleep(pausa);
      espera -= pausa;
    }
  } else {
    sleep(0.05);
  }
}

export function handleSummary(data) {
  const valores = nombre => data.metrics[nombre]?.values || {};
  const count = nombre => valores(nombre).count || 0;
  const solicitudes = count('solicitudes_observadas');
  const fallidas = count('solicitudes_fallidas');
  const latencia = valores('http_req_duration');
  const segundos = (data.state?.testRunDurationMs || 0) / 1000;
  const errores = solicitudes ? (100 * fallidas / solicitudes).toFixed(2) + '%' : 'sin datos';
  const texto = [
    '', '================ RESULTADO DE ESTA CONSOLA ================',
    `Rol: ${rolPrueba} | Cuenta: ${usuarioPrueba} | Duración real: ${formatearTiempo(segundos)}`,
    `Solicitudes HTTP: ${solicitudes} | Correctas: ${solicitudes - fallidas} | Fallidas: ${fallidas} | Errores: ${errores}`,
    `Cotizaciones creadas: ${count('cotizaciones_creadas')} | OT confirmadas: ${count('ordenes_generadas')} | Ciclos: ${count('ciclos_completados')} | Operaciones omitidas: ${count('pasos_omitidos')}`,
    `p95 HTTP: ${latencia['p(95)'] == null ? 'sin datos' : Math.round(latencia['p(95)']) + ' ms'} | Promedio: ${latencia.avg == null ? 'sin datos' : Math.round(latencia.avg) + ' ms'}`,
    `Rendimiento HTTP: ${Number(valores('http_reqs').rate || 0).toFixed(2)} solicitudes/s. Las solicitudes HTTP no equivalen a pedidos completos.`,
    'El resultado consolidado y el veredicto se muestran en el panel web. Revisa OMITIDOS antes de afirmar que se cubrió todo el flujo.',
    '===========================================================', ''
  ].join('\n');
  return { stdout: texto };
}

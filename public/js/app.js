console.log('🚨 APP.JS SE EJECUTÁ EN:', new Date().toISOString());
console.log('✅ Interfaz web cargada correctamente.');

const loginView = document.getElementById('loginView');
const appSistema = document.getElementById('appSistema');
const cargaSesion = document.getElementById('cargaSesion');
const formLogin = document.getElementById('formLogin');
const loginError = document.getElementById('loginError');
const btnCerrarSesion = document.getElementById('btnCerrarSesion');
const btnNuevaCotizacion = document.getElementById('btnNuevaCotizacion');
const btnCancelarCotizacion = document.getElementById('btnCancelarCotizacion');
const btnCancelarCotizacionForm = document.getElementById('btnCancelarCotizacionForm');
let cierreSesionEnCurso = false;

console.log('🔎 Botón Nueva cotización:', btnNuevaCotizacion);

// Solicitudes HTTP protegidas mediante token CSRF
async function fetchSeguro(url, opciones = {}) {
    const metodo = (opciones.method || 'GET').toUpperCase();

    if (['GET', 'HEAD', 'OPTIONS'].includes(metodo)) {
        return fetch(url, {
            ...opciones,
            credentials: 'same-origin',
            cache: 'no-store'
        });
    }

    const destino = new URL(url, window.location.href);

    if (destino.origin !== window.location.origin) {
        throw new Error('Destino de solicitud no permitido');
    }

    const respuestaToken = await fetch('/api/csrf-token', {
        credentials: 'same-origin',
        cache: 'no-store'
    });

    if (!respuestaToken.ok) {
        throw new Error('No se pudo obtener el token de seguridad');
    }

    const { csrfToken } = await respuestaToken.json();

    const cabeceras = new Headers(opciones.headers || {});
    cabeceras.set('X-CSRF-Token', csrfToken);

    return fetch(url, {
        ...opciones,
        credentials: 'same-origin',
        headers: cabeceras
    });
}


async function comprobarSesion() {

    try {

        let respuesta =
            await fetchSeguro('/api/sesion');

        if (respuesta.status === 404) {
            respuesta = await fetchSeguro('/api/perfil');
            if (respuesta.status === 401) {
                mostrarLogin();
                return;
            }
            if (!respuesta.ok) {
                throw new Error('No hay sesión');
            }
            const datosPerfil = await respuesta.json();
            await cargarPerfil(datosPerfil.usuario);
            mostrarSistema(datosPerfil.usuario);
            return;
        }

        if (!respuesta.ok) {
            throw new Error('No hay sesión');
        }

        const datos =
            await respuesta.json();

        if (!datos.activa || !datos.usuario) {
            mostrarLogin();
            return;
        }

        await cargarPerfil(datos.usuario);
        mostrarSistema(datos.usuario);

    } catch {

        mostrarLogin();
    }
}

function mostrarLogin() {

    limpiarNotificaciones();
    loginView.style.display = 'flex';
    appSistema.style.display = 'none';
    cargaSesion.hidden = true;

}

function mostrarSistema(usuario) {

    loginView.style.display = 'none';
    appSistema.style.display = 'flex';

    document.getElementById('usuarioNombre').textContent =
        usuario.nombre;

    document.getElementById('usuarioRol').textContent =
        `Rol: ${usuario.rol}`;

    cargaSesion.hidden = true;

}

formLogin?.addEventListener('submit', async (e) => {

    e.preventDefault();

    loginError.textContent = '';

    const usuario =
        document.getElementById('loginUsuario').value.trim();

    const contraseña =
        document.getElementById('loginContrasena').value;

    try {

        const respuesta =
            await fetchSeguro('/api/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    usuario,
                    contraseña
                })
            });

        const datos =
            await respuesta.json();

        if (!respuesta.ok) {
            throw new Error(
                datos.error || 'No se pudo iniciar sesión'
            );
        }

        formLogin.reset();

        sessionStorage.removeItem('vistaActual');

        // Preparar el menú antes de mostrar el sistema y evitar una pantalla intermedia.
        await cargarPerfil(datos.usuario);
        mostrarSistema(datos.usuario);

        // Confirmar el ingreso únicamente después de validar las credenciales.
        mostrarNotificacion('Has iniciado sesión correctamente.', {
            tipo: 'exito',
            titulo: 'Sesión iniciada'
        });

    } catch (error) {

        loginError.textContent =
            error.message;

    }

});

btnCerrarSesion?.addEventListener('click', async () => {
    // Evitar solicitudes repetidas por una doble pulsación.
    if (cierreSesionEnCurso) return;
    cierreSesionEnCurso = true;

    try {
        const confirmado = await confirmarAccion(
            '¿Deseas cerrar sesión y volver a la pantalla de acceso?',
            { titulo: 'Cerrar sesión', textoConfirmar: 'Sí, cerrar sesión' }
        );

        if (!confirmado) return;

        btnCerrarSesion.disabled = true;
        const respuesta = await fetchSeguro('/api/logout', {
            method: 'POST'
        });

        if (!respuesta.ok) {
            const datos = await respuesta.json().catch(() => ({}));
            throw new Error(datos.error || 'No se pudo cerrar la sesión. Inténtalo de nuevo.');
        }

        mostrarLogin();

    } catch (error) {
        console.error(
            '❌ Error cerrando sesión:',
            error
        );
        mostrarNotificacion(error.message, {
            tipo: 'error',
            titulo: 'No se pudo cerrar la sesión'
        });
    } finally {
        btnCerrarSesion.disabled = false;
        cierreSesionEnCurso = false;
    }
});

// ==========================================
// ELEMENTOS
// ==========================================

const menuItems =
    document.querySelectorAll('.menu-item');

const vistaDashboard =
    document.getElementById('view-dashboard');
const vistaDashboardCotizador = document.getElementById('view-dashboard-cotizador');

// Administración de cuentas: solo se habilita para el rol Administrador.
const vistaUsuarios = document.getElementById('view-usuarios');
const formNuevoUsuario = document.getElementById('formNuevoUsuario');
const tablaUsuarios = document.getElementById('tablaUsuarios');
const btnGuardarUsuario = document.getElementById('btnGuardarUsuario');
const selectorRolUsuario = document.getElementById('nuevoUsuarioRol');
let usuarioActualId = null;

function mostrarRolUsuario(celda, usuario) {
    const selector = selectorRolUsuario.cloneNode(true);
    selector.removeAttribute('id');
    selector.remove(0);
    const rolActual = usuario.rol.toLowerCase();
    selector.value = rolActual;
    if (!selector.value) {
        celda.textContent = usuario.rol;
        return;
    }

    selector.name = 'rol';
    selector.setAttribute('aria-label', `Rol de ${usuario.usuario}`);
    const formulario = document.createElement('form');
    formulario.className = 'form-rol-usuario';
    formulario.dataset.id = usuario.id_usuario;
    formulario.dataset.rolAnterior = rolActual;
    const guardar = document.createElement('button');
    guardar.type = 'submit';
    guardar.className = 'primary-button';
    guardar.textContent = 'Guardar rol';
    guardar.hidden = true;
    selector.addEventListener('change', () => {
        guardar.hidden = selector.value === rolActual;
    });
    formulario.append(selector, guardar);
    celda.append(formulario);
}

// Consultar y mostrar únicamente los datos de cuenta permitidos por el servidor.
async function cargarUsuarios() {
    if (!tablaUsuarios) return;
    tablaUsuarios.innerHTML = '<tr><td colspan="5">Cargando usuarios...</td></tr>';

    try {
        const respuesta = await fetchSeguro('/api/usuarios');
        const datos = await respuesta.json();

        if (respuesta.status === 401) {
            mostrarLogin();
            return;
        }
        if (!respuesta.ok) {
            throw new Error(datos.error || 'No se pudieron consultar las cuentas');
        }

        usuarioActualId = Number(datos.usuarioActualId);
        tablaUsuarios.replaceChildren();

        if (!Array.isArray(datos.usuarios) || datos.usuarios.length === 0) {
            tablaUsuarios.innerHTML = '<tr><td colspan="5">No hay cuentas registradas.</td></tr>';
            return;
        }

        datos.usuarios.forEach(usuario => {
            const cuentaActiva = usuario.estado === true;
            const fila = document.createElement('tr');

            fila.insertCell().textContent = `${usuario.nombres} ${usuario.apellidos}`;
            fila.insertCell().textContent = usuario.usuario;
            mostrarRolUsuario(fila.insertCell(), usuario);
            fila.insertCell().textContent = cuentaActiva ? 'Activa' : 'Desactivada';

            const celdaAccion = document.createElement('td');
            const boton = document.createElement('button');
            boton.type = 'button';
            boton.className = cuentaActiva ? 'danger-button' : 'secondary-button';
            boton.textContent = cuentaActiva ? 'Desactivar' : 'Reactivar';
            boton.dataset.id = String(usuario.id_usuario);
            boton.dataset.usuario = usuario.usuario;
            boton.dataset.activo = String(cuentaActiva);
            celdaAccion.appendChild(boton);
            fila.appendChild(celdaAccion);
            tablaUsuarios.appendChild(fila);
        });
    } catch (error) {
        tablaUsuarios.innerHTML = '<tr><td colspan="5">No se pudo cargar la lista de usuarios.</td></tr>';
        mostrarNotificacion(error.message, {
            tipo: 'error',
            titulo: 'No se pudieron cargar las cuentas'
        });
    }
}

formNuevoUsuario?.addEventListener('submit', async evento => {
    evento.preventDefault();
    btnGuardarUsuario.disabled = true;

    try {
        const respuesta = await fetchSeguro('/api/usuarios', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                nombres: document.getElementById('nuevoUsuarioNombres').value,
                apellidos: document.getElementById('nuevoUsuarioApellidos').value,
                usuario: document.getElementById('nuevoUsuarioCuenta').value,
                contraseña: document.getElementById('nuevoUsuarioContrasena').value,
                rol: document.getElementById('nuevoUsuarioRol').value
            })
        });
        const datos = await respuesta.json();

        if (respuesta.status === 401) {
            mostrarLogin();
            return;
        }
        if (!respuesta.ok) {
            throw new Error(datos.error || 'No se pudo crear la cuenta');
        }

        formNuevoUsuario.reset();
        await cargarUsuarios();
        mostrarNotificacion('La cuenta está lista para iniciar sesión con el rol asignado.', {
            tipo: 'exito',
            titulo: 'Cuenta creada'
        });
    } catch (error) {
        mostrarNotificacion(error.message, {
            tipo: 'error',
            titulo: 'No se pudo crear la cuenta'
        });
    } finally {
        btnGuardarUsuario.disabled = false;
    }
});

tablaUsuarios?.addEventListener('submit', async evento => {
    evento.preventDefault();
    const formulario = evento.target;
    const boton = evento.submitter;
    const { id, rolAnterior } = formulario.dataset;
    const rol = formulario.elements.rol.value;
    if (!boton || boton.disabled || rol === rolAnterior) return;

    boton.disabled = true;
    formulario.elements.rol.disabled = true;
    try {
        const respuesta = await fetchSeguro(`/api/usuarios/${encodeURIComponent(id)}/rol`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rolAnterior, rol })
        });
        const datos = await respuesta.json();
        if (respuesta.status === 401) {
            mostrarLogin();
            return;
        }
        if (respuesta.status === 409 || respuesta.ok) await cargarUsuarios();
        if (!respuesta.ok) throw new Error(datos.error || 'No se pudo cambiar el rol.');
        mostrarNotificacion(datos.mensaje, { tipo: 'exito', titulo: 'Rol actualizado' });
    } catch (error) {
        mostrarNotificacion(error.message, { tipo: 'error', titulo: 'No se pudo cambiar el rol' });
    } finally {
        boton.disabled = false;
        formulario.elements.rol.disabled = false;
    }
});

tablaUsuarios?.addEventListener('click', async evento => {
    const boton = evento.target.closest('button[data-id]');
    if (!boton || boton.disabled) return;

    const activar = boton.dataset.activo !== 'true';
    const esCuentaActual = Number(boton.dataset.id) === usuarioActualId;
    let mensaje = activar
        ? `¿Deseas reactivar la cuenta ${boton.dataset.usuario}?`
        : `¿Deseas desactivar la cuenta ${boton.dataset.usuario}? Su historial se conservará.`;

    if (!activar && esCuentaActual) {
        mensaje += ' Tu sesión se cerrará y necesitarás otra vía para reactivar esta cuenta.';
    }

    boton.disabled = true;
    try {
        const confirmado = await confirmarAccion(mensaje, {
            titulo: activar ? 'Reactivar cuenta' : 'Desactivar cuenta',
            textoConfirmar: activar ? 'Sí, reactivar' : 'Sí, desactivar'
        });
        if (!confirmado) return;

        const respuesta = await fetchSeguro(
            `/api/usuarios/${encodeURIComponent(boton.dataset.id)}/estado`,
            {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ activo: activar })
            }
        );
        const datos = await respuesta.json();

        if (respuesta.status === 401) {
            mostrarLogin();
            return;
        }
        if (!respuesta.ok) {
            throw new Error(datos.error || 'No se pudo actualizar la cuenta');
        }

        if (datos.sesionCerrada) {
            mostrarLogin();
            mostrarNotificacion('Tu cuenta fue desactivada y tu sesión se cerró.', {
                tipo: 'informacion',
                titulo: 'Cuenta desactivada'
            });
            return;
        }

        await cargarUsuarios();
        mostrarNotificacion(datos.mensaje, {
            tipo: 'exito',
            titulo: activar ? 'Cuenta reactivada' : 'Cuenta desactivada'
        });
    } catch (error) {
        mostrarNotificacion(error.message, {
            tipo: 'error',
            titulo: 'No se pudo actualizar la cuenta'
        });
    } finally {
        boton.disabled = false;
    }
});

const btnMenuCotizaciones =
    document.getElementById('btnMenuCotizaciones');

const submenuCotizaciones =
    document.getElementById('submenuCotizaciones');

const btnMenuOrdenes =
    document.getElementById('btnMenuOrdenes');

const submenuOrdenes =
    document.getElementById('submenuOrdenes');

const submenuItems =
    document.querySelectorAll('.submenu-item');
    
const submenuOrdenesItems =
    document.querySelectorAll('.submenu-ordenes-item');

const vistaCotizaciones =
    document.getElementById('view-cotizaciones');

const vistaCotizacionesDiseno =
    document.getElementById('view-cotizaciones-diseno');

const vistaCotizacionesAprobacion =
    document.getElementById('view-cotizaciones-aprobacion');

const vistaHistorialAprobadas =
    document.getElementById('view-historial-aprobadas');

const vistaHistorialRechazadas =
    document.getElementById('view-historial-rechazadas');

const vistaNuevaCotizacion =
    document.getElementById('view-nueva-cotizacion');

const vistaDetalleCotizacionDiseno =
    document.getElementById('view-detalle-cotizacion-diseno');
    
const vistaClientes =
    document.getElementById('view-clientes');

const vistaNuevoCliente =
    document.getElementById('view-nuevo-cliente');

const vistaOrdenes =
    document.getElementById('view-ordenes');

const vistaOrdenesRevision =
    document.getElementById('view-ordenes-revision');

const vistaOrdenesHistorial =
    document.getElementById('view-ordenes-historial');

const vistaHistorialDisenador =
    document.getElementById('view-ordenes-historial-disenador');

const vistaHistorialMaquinista =
    document.getElementById('view-ordenes-historial-maquinista');
    
const filtroCotizacionHistorial =
    document.getElementById('filtroCotizacionHistorial');

const filtroOTHistorial =
    document.getElementById('filtroOTHistorial');
    
const vistaCotizarManoObra =
    document.getElementById('view-cotizar-mano-obra');

const vistaDetalleOT =
    document.getElementById('view-detalle-ot');

const vistaDetalleCotizacion =
    document.getElementById('view-detalle-cotizacion');

const pageTitle =
    document.getElementById('pageTitle');

const pageDescription =
    document.getElementById('pageDescription');

let rolUsuario = null;
let otActualId = null;

function rolSesionNormalizado() {
    if (rolUsuario) {
        return String(rolUsuario).trim().toLowerCase();
    }
    const etiqueta = document.getElementById('usuarioRol')?.textContent || '';
    const coincidencia = etiqueta.match(/Rol:\s*(.+)/i);
    return coincidencia ? coincidencia[1].trim().toLowerCase() : '';
}

async function asegurarRolSesion() {
    if (rolUsuario) return;
    try {
        const respuesta = await fetchSeguro('/api/perfil');
        const datos = await respuesta.json();
        if (respuesta.ok && datos.usuario?.rol) {
            rolUsuario = String(datos.usuario.rol).trim().toLowerCase();
        }
    } catch {
        // Si el perfil no está disponible, se usa la etiqueta del encabezado.
    }
}

function esAdministradorSesion() {
    return rolSesionNormalizado() === 'administrador';
}

/** El administrador puede usar en la UI las mismas acciones que el resto de roles operativos. */
function tienePermisoOperativo(...roles) {
    const rol = rolSesionNormalizado();
    if (!rol) return true;
    if (rol === 'administrador') return true;
    return roles.includes(rol);
}
let cargaDetalleOT = 0;
let vistaAnteriorOT = 'ordenes';
let vistaAnteriorCotizacion = 'cotizaciones';

// ==========================================
// ELEMENTOS TARIFAS
// ==========================================

let tarifasCotizacion = [];

const selectProducto =
    document.getElementById('cotizacionProducto');

const selectTamano =
    document.getElementById('cotizacionTamano');

const selectMaterial =
    document.getElementById('cotizacionMaterial');

const selectImpresion =
    document.getElementById('cotizacionImpresion');

const selectCaras =
    document.getElementById('cotizacionCaras');

const selectCantidad =
    document.getElementById('cotizacionCantidad');

const tarifaDescripcion =
    document.getElementById('tarifaDescripcion');

const tarifaPrecio =
    document.getElementById('tarifaPrecio');

const tarifaMillares =
    document.getElementById('tarifaMillares');

const tarifaCostoProduccion =
    document.getElementById('tarifaCostoProduccion');


async function cargarTarifasCotizacion() {

    try {

        const respuesta =
            await fetchSeguro('/api/tarifas');

        const tarifas =
            await respuesta.json();

        if (!respuesta.ok) {
            throw new Error(
                tarifas.error ||
                'No se pudieron cargar las tarifas'
            );
        }

        tarifasCotizacion = tarifas;

        const productos =
            [
                ...new Set(
                    tarifas.map(
                        tarifa => tarifa.tipo_producto
                    )
                )
            ];

        selectProducto.innerHTML =
            '<option value="">Seleccionar producto</option>';

        productos.forEach(producto => {

            const option =
                document.createElement('option');

            option.value = producto;
            option.textContent = producto;

            selectProducto.appendChild(option);

        });

    } catch (error) {

        console.error(
            '❌ Error cargando tarifas:',
            error
        );

        mostrarNotificacion('No se pudieron cargar las tarifas de cotización.', {
            tipo: 'error',
            titulo: 'Error al cargar tarifas'
        });

    }

}


function llenarSelect(select, valores, textoInicial) {

    const valorAnterior =
        select.value;

    select.innerHTML =
        `<option value="">${textoInicial}</option>`;

    valores.forEach(valor => {

        const option =
            document.createElement('option');

        option.value = valor;
        option.textContent = valor;

        select.appendChild(option);

    });

    select.disabled =
        valores.length === 0;

    if (valores.includes(valorAnterior)) {
        select.value = valorAnterior;
    }
}


function actualizarOpcionesTarifa() {

    const producto =
        selectProducto.value;

    const tarifasProducto =
        tarifasCotizacion.filter(
            tarifa =>
                tarifa.tipo_producto === producto
        );

    const tamanos =
        [
            ...new Set(
                tarifasProducto.map(
                    tarifa => tarifa.tamaño
                )
            )
        ];

    llenarSelect(
        selectTamano,
        tamanos,
        'Seleccionar tamaño'
    );

    actualizarPrecioTarifa();
}


function actualizarMateriales() {

    const producto =
        selectProducto.value;

    const tamaño =
        selectTamano.value;

    const tarifasFiltradas =
        tarifasCotizacion.filter(
            tarifa =>
                tarifa.tipo_producto === producto &&
                tarifa.tamaño === tamaño
        );

    const materiales =
        [
            ...new Set(
                tarifasFiltradas.map(
                    tarifa => tarifa.material
                )
            )
        ];

    llenarSelect(
        selectMaterial,
        materiales,
        'Seleccionar material'
    );

    actualizarPrecioTarifa();
}


function actualizarImpresiones() {

    const producto =
        selectProducto.value;

    const tamaño =
        selectTamano.value;

    const material =
        selectMaterial.value;

    const tarifasFiltradas =
        tarifasCotizacion.filter(
            tarifa =>
                tarifa.tipo_producto === producto &&
                tarifa.tamaño === tamaño &&
                tarifa.material === material
        );

    const impresiones =
        [
            ...new Set(
                tarifasFiltradas.map(
                    tarifa => tarifa.tipo_impresion
                )
            )
        ];

    llenarSelect(
        selectImpresion,
        impresiones,
        'Seleccionar impresión'
    );

    actualizarPrecioTarifa();
}


function actualizarCaras() {

    const producto =
        selectProducto.value;

    const tamaño =
        selectTamano.value;

    const material =
        selectMaterial.value;

    const impresion =
        selectImpresion.value;

    const tarifasFiltradas =
        tarifasCotizacion.filter(
            tarifa =>
                tarifa.tipo_producto === producto &&
                tarifa.tamaño === tamaño &&
                tarifa.material === material &&
                tarifa.tipo_impresion === impresion
        );

    const caras =
        [
            ...new Set(
                tarifasFiltradas.map(
                    tarifa => tarifa.caras
                )
            )
        ];

    llenarSelect(
        selectCaras,
        caras,
        'Seleccionar caras'
    );

    actualizarPrecioTarifa();
}


function actualizarPrecioTarifa() {

    const producto =
        selectProducto.value;

    const tamaño =
        selectTamano.value;

    const material =
        selectMaterial.value;

    const impresion =
        selectImpresion.value;

    const caras =
        selectCaras.value;

    const cantidad =
        Number(selectCantidad.value);


    const tarifa =
        tarifasCotizacion.find(
            item =>
                item.tipo_producto === producto &&
                item.tamaño === tamaño &&
                item.material === material &&
                item.tipo_impresion === impresion &&
                item.caras === caras
        );


    if (!tarifa) {

        tarifaDescripcion.textContent =
            'Selecciona las características del producto para consultar la tarifa.';

        tarifaPrecio.textContent =
            'S/ 0.00';

        tarifaMillares.textContent =
            '0';

        tarifaCostoProduccion.textContent =
            'S/ 0.00';


        return;
    }


    const millares =
        cantidad > 0
            ? cantidad / 1000
            : 0;


    const costoProduccion =
        tarifa.precio_millar * millares;


    tarifaDescripcion.textContent =
        `${producto} ${tamaño} - ${material} - ${impresion} - ${caras}`;

    tarifaPrecio.textContent =
        `S/ ${Number(tarifa.precio_millar).toFixed(2)}`;

    tarifaMillares.textContent =
        millares;

    tarifaCostoProduccion.textContent =
        `S/ ${costoProduccion.toFixed(2)}`;

}

// ==========================================
// LISTENERS TARIFAS
// ==========================================

selectProducto?.addEventListener(
    'change',
    actualizarOpcionesTarifa
);

selectTamano?.addEventListener(
    'change',
    actualizarMateriales
);

selectMaterial?.addEventListener(
    'change',
    actualizarImpresiones
);

selectImpresion?.addEventListener(
    'change',
    actualizarCaras
);

selectCaras?.addEventListener(
    'change',
    actualizarPrecioTarifa
);

selectCantidad?.addEventListener(
    'change',
    actualizarPrecioTarifa
);

// ==========================================
// PERFIL DEL USUARIO
// ==========================================

async function cargarPerfil(usuarioActual = null) {

    try {

        let usuario = usuarioActual;

        if (!usuario) {
            const respuesta = await fetchSeguro('/api/perfil');
            const datos = await respuesta.json();

            if (!respuesta.ok) {
                throw new Error(
                    datos.error ||
                    'No se pudo obtener el perfil'
                );
            }

            usuario = datos.usuario;
        }

        rolUsuario =
            usuario.rol.toLowerCase();

        console.log(
            '👤 Rol del usuario:',
            rolUsuario
        );

        configurarMenuPorRol();

            let vistaInicial;

        const vistaGuardada =
            sessionStorage.getItem('vistaActual');

        if (rolUsuario === 'administrador') {

            const vistasPermitidas = VISTAS_ADMIN_COMPLETAS;

            vistaInicial =
                vistasPermitidas.includes(vistaGuardada)
                    ? vistaGuardada
                    : 'dashboard';
        }

        if (rolUsuario === 'cotizador') {
            const vistasPermitidas = [
                'dashboard-cotizador',
                'cotizaciones',
                'clientes',
                'ordenes'
            ];

            vistaInicial =
                vistasPermitidas.includes(vistaGuardada)
                    ? vistaGuardada
                    : 'ordenes';
        }

        if (rolUsuario === 'diseñador') {

            const vistasPermitidas = [
                'ordenes',
                'cotizar-mano-obra'
            ];

            vistaInicial =
                vistasPermitidas.includes(vistaGuardada)
                    ? vistaGuardada
                    : 'ordenes';
        }

        if (rolUsuario === 'maquinista') {

            const vistasPermitidas = [
                'ordenes'
            ];

            vistaInicial =
                vistasPermitidas.includes(vistaGuardada)
                    ? vistaGuardada
                    : 'ordenes';
        }

        mostrarVista(vistaInicial);
    } catch (error) {

        console.error(
            '❌ Error obteniendo perfil:',
            error
        );
    }
}



// ==========================================
// CONFIGURAR MENÚ SEGÚN ROL
// ==========================================

const MAPA_MODULOS_ADMIN = [
    { vista: 'dashboard', titulo: 'Dashboard', detalle: 'Resumen y accesos rápidos' },
    { vista: 'usuarios', titulo: 'Usuarios', detalle: 'Cuentas y roles operativos' },
    { vista: 'clientes', titulo: 'Clientes', detalle: 'Cartera de clientes' },
    { vista: 'nueva-cotizacion', titulo: 'Crear cotización', detalle: 'Flujo cotizador' },
    { vista: 'cotizaciones-diseno', titulo: 'Pendientes diseñador', detalle: 'Bandeja diseño' },
    { vista: 'cotizaciones-aprobacion', titulo: 'Pendientes aprobación', detalle: 'Aprobar / rechazar' },
    { vista: 'historial-aprobadas', titulo: 'Cotizaciones aprobadas', detalle: 'Historial positivo' },
    { vista: 'historial-rechazadas', titulo: 'Cotizaciones rechazadas', detalle: 'Historial rechazos' },
    { vista: 'cotizar-mano-obra', titulo: 'Cotizar mano de obra', detalle: 'Vista diseñador' },
    { vista: 'ordenes-activas', titulo: 'OT activas', detalle: 'Producción en curso' },
    { vista: 'ordenes-revision', titulo: 'OT en revisión', detalle: 'Conformidad' },
    { vista: 'ordenes-historial', titulo: 'Historial OT', detalle: 'Admin / cotizador' },
    { vista: 'ordenes-historial-disenador', titulo: 'Historial OT (diseñador)', detalle: 'Como lo ve diseño' },
    { vista: 'ordenes-historial-maquinista', titulo: 'Historial OT (maquinista)', detalle: 'Como lo ve impresión' },
    { vista: 'procesos-sistema', titulo: 'Gestión de procesos', detalle: 'Monitoreo, k6, tráfico' }
];

const VISTAS_ADMIN_COMPLETAS = MAPA_MODULOS_ADMIN.map(item => item.vista);

function abrirSubmenuPorId(id) {
    document.getElementById(id)?.classList.add('abierto');
}

function pintarMapaModulosAdmin() {
    const seccion = document.getElementById('mapaModulosAdmin');
    const rejilla = document.getElementById('mapaModulosAdminGrid');
    if (!seccion || !rejilla) return;
    if (rolUsuario !== 'administrador') {
        seccion.hidden = true;
        rejilla.replaceChildren();
        return;
    }
    seccion.hidden = false;
    rejilla.replaceChildren();
    MAPA_MODULOS_ADMIN.forEach(modulo => {
        const boton = document.createElement('button');
        boton.type = 'button';
        boton.className = 'mapa-modulo-admin';
        const titulo = document.createElement('strong');
        titulo.textContent = modulo.titulo;
        const detalle = document.createElement('span');
        detalle.textContent = modulo.detalle;
        boton.append(titulo, detalle);
        boton.addEventListener('click', () => mostrarVista(modulo.vista));
        rejilla.append(boton);
    });
}

function configurarMenuPorRol() {

    // Botones del menú principal visibles por rol
    // (se identifican por data-view o por id)
    const botonesPorRol = {
        administrador: [
            'dashboard',
            'usuarios',
            'clientes',
            'cotizar-mano-obra',
            'btnMenuCotizaciones',
            'btnMenuOrdenes',
            'btnMenuProcesos'
        ],
        cotizador:     ['clientes', 'btnMenuCotizaciones', 'btnMenuOrdenes'],
        'diseñador':   ['cotizar-mano-obra', 'btnMenuOrdenes'],
        maquinista:    ['btnMenuOrdenes']
    };

    // Opciones de submenú visibles por rol (null = todas)
    const submenusPorRol = {
    administrador: [
        'ordenes-activas',
        'ordenes-revision',
        'ordenes-historial',
        'ordenes-historial-disenador',
        'ordenes-historial-maquinista'
    ],

    cotizador: [
        'ordenes-activas',
        'ordenes-revision',
        'ordenes-historial'
    ],

    'diseñador': [
        'ordenes-activas',
        'ordenes-historial-disenador'
    ],

    maquinista: [
        'ordenes-activas',
        'ordenes-historial-maquinista'
    ]
};

    const esAdmin = rolUsuario === 'administrador';
    const botonesPermitidos =
        botonesPorRol[rolUsuario] || [];

    const submenusPermitidos =
        submenusPorRol[rolUsuario];

    menuItems.forEach(item => {
        const visible = esAdmin
            ? true
            : botonesPermitidos.includes(item.dataset.view) ||
              botonesPermitidos.includes(item.id);
        item.style.display = visible ? '' : 'none';
    });

    const submenuCotizaciones = document.querySelectorAll('#submenuCotizaciones .submenu-item');
    submenuCotizaciones.forEach(subitem => {
        const visible = esAdmin || rolUsuario === 'cotizador';
        subitem.style.display = visible ? '' : 'none';
    });

    const submenuProcesosItems = document.querySelectorAll('#submenuProcesos .submenu-item');
    submenuProcesosItems.forEach(subitem => {
        subitem.style.display = esAdmin ? '' : 'none';
    });

    submenuOrdenesItems.forEach(subitem => {
        const visible = esAdmin
            ? true
            : !submenusPermitidos ||
              submenusPermitidos.includes(subitem.dataset.view);
        subitem.style.display = visible ? '' : 'none';
    });

    if (esAdmin) {
        abrirSubmenuPorId('submenuCotizaciones');
        abrirSubmenuPorId('submenuOrdenes');
        abrirSubmenuPorId('submenuProcesos');
        const btnCot = document.getElementById('btnMenuCotizaciones');
        const btnOrd = document.getElementById('btnMenuOrdenes');
        const btnProc = document.getElementById('btnMenuProcesos');
        if (btnCot) btnCot.setAttribute('aria-expanded', 'true');
        if (btnOrd) btnOrd.setAttribute('aria-expanded', 'true');
        if (btnProc) btnProc.setAttribute('aria-expanded', 'true');
    } else if (rolUsuario === 'diseñador' || rolUsuario === 'maquinista') {
        submenuOrdenes?.classList.add('abierto');
    }

  const menuProcesosSistema = document.getElementById('menuProcesosSistema');
    if (menuProcesosSistema) {
        menuProcesosSistema.style.display = esAdmin ? '' : 'none';
    }

    pintarMapaModulosAdmin();

    console.log(
        '🔐 Menú configurado para:',
        rolUsuario
    );
    configurarFiltroEstadoOTPorRol();
}

function configurarFiltroEstadoOTPorRol() {

    const filtro =
        document.getElementById('filtroEstadoOT');

    if (!filtro) {
        return;
    }

    const opciones =
        filtro.querySelectorAll('option');

    opciones.forEach(opcion => {

        if (rolUsuario === 'diseñador') {

            opcion.style.display =
                (
                    opcion.value === '' ||
                    opcion.value === 'Pendiente' ||
                    opcion.value === 'En Diseño'
                )
                    ? ''
                    : 'none';

        }

        if (rolUsuario === 'maquinista') {

            opcion.style.display =
                (
                    opcion.value === '' ||
                    opcion.value === 'En Impresión'
                )
                    ? ''
                    : 'none';

        }

    });
}

// ==========================================
// NAVEGACIÓN
// ==========================================

menuItems.forEach(item => {

    // Cotizaciones y Órdenes de Trabajo
    // solo abren/cierran sus respectivos submenús.
    if (
        item.id === 'btnMenuCotizaciones' ||
        item.id === 'btnMenuOrdenes' ||
        item.id === 'btnMenuProcesos' // nicole estubo aqui
    ) {
        return;
    }

    item.addEventListener('click', () => {

        const vista = item.dataset.view;

        menuItems.forEach(menu => {
            menu.classList.remove('active');
        });

        submenuItems.forEach(subitem => {
            subitem.classList.remove('active');
        });

        submenuOrdenesItems.forEach(subitem => {
            subitem.classList.remove('active');
        });

        item.classList.add('active');

        mostrarVista(vista);

    });

});


/* ==========================================
   SUBMENÚ COTIZACIONES
========================================== */

btnMenuCotizaciones?.addEventListener(
    'click',
    () => {

        submenuCotizaciones.classList.toggle(
            'abierto'
        );

    }
);


/* ==========================================
   SUBMENÚ ÓRDENES DE TRABAJO
========================================== */

btnMenuOrdenes?.addEventListener(
    'click',
    () => {

        submenuOrdenes.classList.toggle(
            'abierto'
        );

    }
);

// nicole estubo aqui
const btnMenuProcesos =
    document.getElementById('btnMenuProcesos');

const submenuProcesos =
    document.getElementById('submenuProcesos');

btnMenuProcesos?.addEventListener(
    'click',
    () => {

        const abierto = submenuProcesos.classList.toggle(
            'abierto'
        );

        btnMenuProcesos.setAttribute(
            'aria-expanded',
            abierto ? 'true' : 'false'
        );

    }
);


/* ==========================================
   OPCIONES DE COTIZACIONES
========================================== */

submenuItems.forEach(item => {

    item.addEventListener(
        'click',
        () => {

            submenuItems.forEach(subitem => {
                subitem.classList.remove('active');
            });

            submenuOrdenesItems.forEach(subitem => {
                subitem.classList.remove('active');
            });

            item.classList.add('active');

            mostrarVista(item.dataset.view);

        }
    );

});


/* ==========================================
   OPCIONES DE ÓRDENES DE TRABAJO
========================================== */

submenuOrdenesItems.forEach(item => {

    item.addEventListener(
        'click',
        () => {

            submenuItems.forEach(subitem => {
                subitem.classList.remove('active');
            });

            submenuOrdenesItems.forEach(subitem => {
                subitem.classList.remove('active');
            });

            item.classList.add('active');

            mostrarVista(item.dataset.view);

        }
    );

});

const filtroEstadoOT =
    document.getElementById('filtroEstadoOT');

const filtroPrioridadOT =
    document.getElementById('filtroPrioridadOT');


filtroEstadoOT?.addEventListener(
    'change',
    () => {
        cargarOrdenes();
    }
);


filtroPrioridadOT?.addEventListener(
    'change',
    () => {
        cargarOrdenes();
    }
);

document
    .getElementById('filtroCotizacionHistorial')
    ?.addEventListener(
        'input',
        (evento) => {

            evento.target.value =
                evento.target.value.replace(
                    /\D/g,
                    ''
                );

            cargarOrdenesHistorial(1);

        }
    );

document
    .getElementById('filtroOTHistorial')
    ?.addEventListener(
        'input',
        (evento) => {

            evento.target.value =
                evento.target.value.replace(
                    /\D/g,
                    ''
                );

            cargarOrdenesHistorial(1);

        }
    );


/* VISTA */
// nicole estubo aqui
let relojMapaApis = null;

function detenerMapaApis() {
    if (relojMapaApis) {
        clearInterval(relojMapaApis);
        relojMapaApis = null;
    }
    [...graficosProcesos.keys()].forEach(destruirGraficoProceso);
}

function horaRegistro(iso) {
    const fecha = new Date(iso);
    if (Number.isNaN(fecha.getTime())) return '';
    return fecha.toLocaleTimeString('es-PE', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
}

function fechaHoraRegistro(iso) {
    const fecha = new Date(iso);
    if (Number.isNaN(fecha.getTime())) return '';
    return fecha.toLocaleString('es-PE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
}


const nombresTareaProceso = {
    'M-02': 'Registro de cotizaciones',
    'M-03': 'Aprobación y generación de OT',
    'M-04': 'Consulta de listado y detalle de OT',
    'M-05': 'Actualización de estado de OT',
    'M-06': 'Peticiones HTTP fallidas',
    'M-07': 'Errores técnicos',
    'M-10': 'Identificadores de OT duplicados',
    'M-11': 'Coincidencia estado e historial de OT',
    'M-12': 'Operaciones completadas'
};

function nombreTareaProceso(codigo, nombre) {
    return nombre || nombresTareaProceso[codigo] || 'Tarea sin clasificar';
}

function textoValorMetrica(metrica) {
    if (metrica.valor === null || metrica.valor === undefined) return '—';
    if (metrica.unidad === 's') {
        return `${Number(metrica.valor).toLocaleString('es-PE', {
            maximumFractionDigits: 3
        })} s`;
    }
    if (metrica.unidad === '%') {
        return `${Number(metrica.valor).toLocaleString('es-PE', {
            maximumFractionDigits: 2
        })} %`;
    }
    if (metrica.unidad === 'ops/min') {
        return `${metrica.valor} / min`;
    }
    return String(metrica.valor);
}

function crearTarjetaMetrica(metrica) {
    const tarjeta = document.createElement('article');
    tarjeta.className = 'tarjeta-metrica';

    const cuerpo = document.createElement('div');
    const titulo = document.createElement('h3');
    titulo.textContent = nombreTareaProceso(metrica.codigo, metrica.nombre);
    const detalle = document.createElement('p');
    detalle.textContent = metrica.detalle || '';
    cuerpo.append(titulo, detalle);

    const valor = document.createElement('div');
    valor.className = 'valor';
    valor.append(document.createTextNode(textoValorMetrica(metrica)));
    const nivel = document.createElement('span');
    nivel.className = `nivel-metrica nivel-${metrica.nivel || 'INSUFICIENTE'}`;
    nivel.textContent = metrica.nivel || 'INSUFICIENTE';
    valor.append(document.createElement('br'), nivel);

    tarjeta.append(cuerpo, valor);
    return tarjeta;
}

function pintarListaMetricas(idLista, metricas) {
    const lista = document.getElementById(idLista);
    if (!lista) return;
    lista.replaceChildren();
    metricas.forEach(metrica => lista.append(crearTarjetaMetrica(metrica)));
}

function filaTablaVacia(columnas, texto) {
    const fila = document.createElement('tr');
    const celda = document.createElement('td');
    celda.colSpan = columnas;
    celda.textContent = texto;
    fila.append(celda);
    return fila;
}

function llenarFilaTabla(textos) {
    const fila = document.createElement('tr');
    textos.forEach(texto => {
        const celda = document.createElement('td');
        celda.textContent = texto;
        fila.append(celda);
    });
    return fila;
}

// nicole estubo aqui: gráficos con Chart.js
const graficosProcesos = new Map();

function destruirGraficoProceso(clave) {
    const grafico = graficosProcesos.get(clave);
    if (grafico) {
        grafico.destroy();
        graficosProcesos.delete(clave);
    }
}

function detectarPicosGrafico(valores) {
    if (!valores.length) return [];
    const maximo = Math.max(...valores);
    // Ruido mínimo (0.1–0.3%) no merece etiqueta ni lista.
    if (maximo < 1) return [];

    const indices = [];
    for (let i = 0; i < valores.length; i += 1) {
        const actual = valores[i];
        const anterior = i === 0 ? actual - 1 : valores[i - 1];
        const siguiente = i === valores.length - 1 ? actual - 1 : valores[i + 1];
        const esPico =
            actual >= anterior &&
            actual >= siguiente &&
            actual >= 1 &&
            actual >= maximo * 0.55;

        if (esPico) indices.push(i);
    }

    // Evitar etiquetas pegadas y limitar a los 3 picos más altos.
    const filtrados = indices.filter((indice, orden, lista) =>
        orden === 0 || indice - lista[orden - 1] > 2
    );
    return filtrados
        .sort((a, b) => valores[b] - valores[a])
        .slice(0, 3)
        .sort((a, b) => a - b);
}

function esPicoInformativo(motivo = '') {
    return /no es un error|variación normal|sin actividad|sin llamadas/i.test(motivo);
}

function etiquetaCortaPico(motivo = '') {
    if (esPicoInformativo(motivo)) {
        return 'Variación normal';
    }
    return motivo.length > 34 ? `${motivo.slice(0, 31)}...` : motivo;
}

function pluginEtiquetasPico(picos) {
    return {
        id: 'etiquetasPicoProcesos',
        afterDatasetsDraw(chart) {
            const { ctx } = chart;
            const meta = chart.getDatasetMeta(0);
            if (!meta?.data?.length) return;

            ctx.save();
            ctx.font = '10px Segoe UI, Arial, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';

            // En el gráfico solo etiquetamos picos con actividad real; el ruido va resumido abajo.
            picos.filter(pico => !esPicoInformativo(pico.motivo)).forEach((pico, orden) => {
                const punto = meta.data[pico.indice];
                if (!punto) return;
                const { x, y } = punto.getProps(['x', 'y'], true);
                const texto = pico.motivoCorto || 'Actividad';
                const informativo = false;
                const ancho = Math.min(ctx.measureText(texto).width + 10, 160);
                const alto = 18;
                const desfase = orden % 2 === 0 ? -10 : -28;
                const izquierda = x - ancho / 2;
                const arriba = Math.max(8, y + desfase - alto);
                const colorBorde = informativo ? 'rgba(56, 189, 248, 0.85)' : 'rgba(251, 191, 36, 0.85)';
                const colorTexto = informativo ? '#7dd3fc' : '#fde68a';

                ctx.fillStyle = 'rgba(8, 20, 35, 0.92)';
                ctx.strokeStyle = colorBorde;
                ctx.lineWidth = 1;
                ctx.beginPath();
                if (typeof ctx.roundRect === 'function') {
                    ctx.roundRect(izquierda, arriba, ancho, alto, 6);
                } else {
                    ctx.rect(izquierda, arriba, ancho, alto);
                }
                ctx.fill();
                ctx.stroke();

                ctx.fillStyle = colorTexto;
                ctx.fillText(texto, x, arriba + alto - 5);

                ctx.strokeStyle = colorBorde;
                ctx.beginPath();
                ctx.moveTo(x, arriba + alto);
                ctx.lineTo(x, y - 4);
                ctx.stroke();
            });

            ctx.restore();
        }
    };
}

function crearGraficoLinea(puntos, etiqueta, unidad = '', clave = etiqueta) {
    const caja = document.createElement('div');
    caja.className = 'caja-grafico caja-grafico-futurista';
    const titulo = document.createElement('h4');
    titulo.textContent = etiqueta;
    caja.append(titulo);

    if (typeof Chart === 'undefined') {
        const vacio = document.createElement('p');
        vacio.className = 'nota-procesos';
        vacio.textContent = 'No se pudo cargar Chart.js.';
        caja.append(vacio);
        return caja;
    }

    if (!puntos.length) {
        const vacio = document.createElement('p');
        vacio.className = 'nota-procesos';
        vacio.textContent = 'Sin mediciones todavía.';
        caja.append(vacio);
        return caja;
    }

    const lienzoCaja = document.createElement('div');
    lienzoCaja.className = 'lienzo-grafico lienzo-grafico-picos';
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', etiqueta);
    lienzoCaja.append(canvas);
    caja.append(lienzoCaja);

    const ultimo = puntos[puntos.length - 1];
    const nota = document.createElement('p');
    nota.className = 'nota-procesos nota-futurista';
    nota.textContent = `Último: ${ultimo.valor}${unidad ? ` ${unidad}` : ''}`;
    caja.append(nota);

    destruirGraficoProceso(clave);

    const etiquetas = puntos.map(punto => horaRegistro(punto.en));
    const valores = puntos.map(punto => Number(punto.valor) || 0);
    const indicesPico = detectarPicosGrafico(valores);
    const picos = indicesPico.map(indice => {
        const motivo = puntos[indice].motivo || 'Variación normal de CPU (no es un error)';
        return {
            indice,
            motivo,
            motivoCorto: etiquetaCortaPico(motivo)
        };
    });

    const picosActividad = picos.filter(pico => !esPicoInformativo(pico.motivo));
    const picosRuido = picos.filter(pico => esPicoInformativo(pico.motivo));

    if (picosActividad.length || picosRuido.length) {
        const lista = document.createElement('ul');
        lista.className = 'lista-picos-cpu';

        picosActividad.forEach(pico => {
            const item = document.createElement('li');
            item.textContent =
                `${etiquetas[pico.indice]} · ${valores[pico.indice]}${unidad ? ` ${unidad}` : ''} · ${pico.motivoCorto}`;
            lista.append(item);
        });

        if (picosRuido.length && !picosActividad.length) {
            const item = document.createElement('li');
            item.className = 'pico-informativo';
            item.textContent = 'Variación normal de CPU (no es un error).';
            lista.append(item);
        } else if (picosRuido.length) {
            const item = document.createElement('li');
            item.className = 'pico-informativo';
            item.textContent = `+ ${picosRuido.length} variación(es) normal(es) sin actividad de negocio.`;
            lista.append(item);
        }

        caja.append(lista);
    }

    const radios = valores.map((_, indice) =>
        indicesPico.includes(indice) ? 5 : 2
    );
    const colores = valores.map((_, indice) => {
        if (!indicesPico.includes(indice)) return '#67e8f9';
        const pico = picos.find(item => item.indice === indice);
        return esPicoInformativo(pico?.motivo) ? '#38bdf8' : '#fbbf24';
    });

    const contexto = canvas.getContext('2d');
    const degradado = contexto.createLinearGradient(0, 0, 0, 180);
    degradado.addColorStop(0, 'rgba(34, 211, 238, 0.45)');
    degradado.addColorStop(1, 'rgba(34, 211, 238, 0)');

    const grafico = new Chart(contexto, {
        type: 'line',
        data: {
            labels: etiquetas,
            datasets: [{
                label: etiqueta,
                data: valores,
                borderColor: '#22d3ee',
                backgroundColor: degradado,
                borderWidth: 2.5,
                fill: true,
                tension: 0.35,
                pointRadius: radios,
                pointHoverRadius: 6,
                pointBackgroundColor: colores,
                pointBorderColor: '#082f49',
                pointBorderWidth: 1
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            layout: {
                padding: { top: 36, right: 8, left: 4, bottom: 4 }
            },
            animation: {
                duration: 650,
                easing: 'easeOutQuart'
            },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: 'rgba(8, 20, 35, 0.92)',
                    borderColor: 'rgba(34, 211, 238, 0.45)',
                    borderWidth: 1,
                    titleColor: '#e2e8f0',
                    bodyColor: '#67e8f9',
                    callbacks: {
                        label(contextoTooltip) {
                            const valor = contextoTooltip.parsed.y;
                            const motivo = puntos[contextoTooltip.dataIndex]?.motivo;
                            const lineaValor = `${valor}${unidad ? ` ${unidad}` : ''}`;
                            return motivo ? [lineaValor, motivo] : lineaValor;
                        }
                    }
                }
            },
            scales: {
                x: {
                    ticks: {
                        color: '#7dd3fc',
                        maxRotation: 0,
                        autoSkip: true,
                        maxTicksLimit: 6,
                        font: { size: 10 }
                    },
                    grid: {
                        color: 'rgba(56, 189, 248, 0.12)',
                        drawBorder: false
                    }
                },
                y: {
                    beginAtZero: true,
                    ticks: {
                        color: '#7dd3fc',
                        font: { size: 10 },
                        callback(valor) {
                            return `${valor}${unidad ? ` ${unidad}` : ''}`;
                        }
                    },
                    grid: {
                        color: 'rgba(56, 189, 248, 0.12)',
                        drawBorder: false
                    }
                }
            }
        },
        plugins: [pluginEtiquetasPico(picos)]
    });

    graficosProcesos.set(clave, grafico);
    return caja;
}

function pintarGraficosOperaciones(series = {}) {
    const contenedor = document.getElementById('graficosOperaciones');
    if (!contenedor) return;
    ['M-02', 'M-03', 'M-04', 'M-05'].forEach(codigo => destruirGraficoProceso(`op-${codigo}`));
    contenedor.replaceChildren();

    const conDatos = ['M-02', 'M-03', 'M-04', 'M-05'].filter(codigo =>
        Array.isArray(series[codigo]) && series[codigo].length > 0
    );

    if (!conDatos.length) {
        const vacio = document.createElement('p');
        vacio.className = 'nota-procesos';
        vacio.textContent =
            'Sin mediciones de tareas críticas todavía. Aparecen al crear/aprobar cotizaciones o consultar/cambiar OT.';
        contenedor.append(vacio);
        return;
    }

    conDatos.forEach(codigo => {
        contenedor.append(
            crearGraficoLinea(
                series[codigo] || [],
                nombreTareaProceso(codigo),
                's',
                `op-${codigo}`
            )
        );
    });
}

function pintarTablaLentas(lentas = []) {
    const tabla = document.getElementById('tablaLentas');
    if (!tabla) return;

    if (!lentas.length) {
        tabla.replaceChildren(filaTablaVacia(5, 'Sin respuestas lentas en los últimos 5 minutos.'));
        return;
    }

    tabla.replaceChildren();
    lentas.forEach(item => {
        const causa = item.peticionesMismoSegundo > 1
            ? `${item.causa} En ese segundo hubo ${item.peticionesMismoSegundo} peticiones.`
            : item.causa;
        tabla.append(llenarFilaTabla([
            horaRegistro(item.en),
            item.tarea || nombreTareaProceso(item.operacion),
            `${item.metodo} ${item.ruta}`,
            `${item.duracionMs} ms`,
            causa
        ]));
    });
}

function pintarBarrasConteo(contenedorId, items, vacioTexto, etiquetaDeItem) {
    const contenedor = document.getElementById(contenedorId);
    if (!contenedor) return;
    contenedor.replaceChildren();

    if (!items.length) {
        const vacio = document.createElement('p');
        vacio.className = 'nota-procesos';
        vacio.textContent = vacioTexto;
        contenedor.append(vacio);
        return;
    }

    const maximo = Math.max(...items.map(item => item.cantidad), 1);
    const caja = document.createElement('div');
    caja.className = 'caja-grafico';

    items.forEach(item => {
        const fila = document.createElement('div');
        fila.className = 'barra-motivo';
        const etiqueta = document.createElement('span');
        etiqueta.textContent = etiquetaDeItem(item);
        const pista = document.createElement('div');
        pista.className = 'pista';
        const relleno = document.createElement('div');
        relleno.className = 'relleno';
        relleno.style.width = `${(item.cantidad / maximo) * 100}%`;
        pista.append(relleno);
        fila.append(etiqueta, pista);
        caja.append(fila);
    });

    contenedor.append(caja);
}

function pintarMotivosFallos(porMotivo = []) {
    pintarBarrasConteo(
        'graficoMotivos',
        porMotivo,
        'Sin fallos para graficar.',
        item => `${item.motivo} · ${item.cantidad}`
    );
}

function pintarMotivosFallosApis(porApi = []) {
    pintarBarrasConteo(
        'graficoApisFallidas',
        porApi,
        'Sin APIs fallidas para graficar.',
        item => `${item.api} · ${item.cantidad}`
    );
}

function pintarDetalleFallos(recientes = []) {
    const lista = document.getElementById('listaDetalleFallos');
    if (!lista) return;

    lista.replaceChildren();
    if (!recientes.length) {
        const vacio = document.createElement('p');
        vacio.className = 'nota-procesos';
        vacio.textContent = 'Sin errores HTTP ni lentitud crítica en la ventana cargada.';
        lista.append(vacio);
        return;
    }

    recientes.slice(0, 12).forEach(item => {
        const tarjeta = document.createElement('article');
        tarjeta.className = 'tarjeta-fallo';

        const tipo = document.createElement('span');
        tipo.className = `etiqueta-tipo ${item.tecnico ? 'tipo-tecnico' : 'tipo-negocio'}`;
        tipo.textContent = item.tipo || (item.tecnico ? 'Error técnico' : 'Fallo HTTP');

        const titulo = document.createElement('h4');
        titulo.textContent = item.tarea || nombreTareaProceso(item.operacion);

        const api = document.createElement('p');
        api.textContent =
            `${horaRegistro(item.en)} · ${item.metodo} ${item.ruta} · estado ${item.estado} · ${item.duracionMs} ms`;

        const motivo = document.createElement('p');
        motivo.textContent = `Motivo: ${item.motivo}`;

        const mensaje = document.createElement('p');
        mensaje.textContent = item.mensaje
            ? `Mensaje de la API: ${item.mensaje}${item.codigoError ? ` (${item.codigoError})` : ''}`
            : 'Mensaje de la API: no se recibió un texto de error.';

        const accion = document.createElement('p');
        accion.textContent = `Qué revisar: ${item.accion || 'Revisa la respuesta de la API.'}`;

        const contexto = document.createElement('p');
        if (item.contextoPrueba?.escenario) {
            contexto.textContent =
                `Contexto: prueba ${item.contextoPrueba.estado} · ${item.contextoPrueba.escenario} · ${item.contextoPrueba.vus || '—'} usuarios · ${item.peticionesMismoSegundo || 1} peticiones en el mismo segundo`;
        } else {
            contexto.textContent =
                `Contexto: ${item.peticionesMismoSegundo || 1} peticiones en el mismo segundo`;
        }

        tarjeta.append(tipo, titulo, api, motivo, mensaje, accion, contexto);
        lista.append(tarjeta);
    });
}

function pintarTablaApisEjecutasPrueba(datos = {}) {
    const bloque = document.getElementById('bloqueFallosPruebaApis');
    const tabla = document.getElementById('tablaFallosPruebaApis');
    const nota = document.getElementById('notaFallosPruebaApis');
    const trafico = datos.trafico || [];
    const prueba = datos.prueba || datos.resumen?.prueba;
    const mostrar =
        trafico.length > 0 &&
        (datos.traficoFuente === 'mongodb-ventana-prueba' || prueba?.veredicto === 'FAIL');

    if (!bloque || !tabla) return;
    bloque.hidden = !mostrar;
    if (!mostrar) return;

    if (nota) {
        const escenario = prueba?.escenario || '—';
        const vus = prueba?.vus ?? '—';
        const veredicto = prueba?.veredicto || prueba?.estado || '—';
        nota.textContent =
            `Ventana de la última prueba k6 · ${escenario} · ${vus} VU · veredicto ${veredicto}.`;
    }

    tabla.replaceChildren();
    trafico.slice(0, 20).forEach(item => {
        const fila = llenarFilaTabla([
            item.api || `${item.metodo} ${item.ruta}`,
            item.total,
            item.ok,
            item.fallidas,
            item.ultimoEn ? fechaHoraRegistro(item.ultimoEn) : '—',
            item.p95Ms === null || item.p95Ms === undefined ? '—' : `${item.p95Ms} ms`
        ]);
        if (item.p95Ms >= 3000) fila.classList.add('fila-api-mixta');
        tabla.append(fila);
    });
}

function pintarTablaLentasPruebaFallos(lentas = [], prueba = null) {
    const bloque = document.getElementById('bloqueFallosPruebaLentas');
    const tabla = document.getElementById('tablaFallosPruebaLentas');
    if (!bloque || !tabla) return;

    const mostrar = lentas.length > 0 || prueba?.veredicto === 'FAIL';
    bloque.hidden = !mostrar;
    if (!lentas.length) {
        tabla.replaceChildren(
            filaTablaVacia(
                4,
                prueba?.veredicto === 'FAIL'
                    ? 'Sin muestras lentas individuales; revise el agregado p95 arriba.'
                    : 'Sin respuestas lentas en la ventana cargada.'
            )
        );
        return;
    }

    tabla.replaceChildren();
    lentas.slice(0, 30).forEach(item => {
        const causa = item.peticionesMismoSegundo > 1
            ? `${item.causa} En ese segundo hubo ${item.peticionesMismoSegundo} peticiones.`
            : item.causa;
        const fila = llenarFilaTabla([
            horaRegistro(item.en),
            `${item.metodo} ${item.ruta}`,
            `${item.duracionMs} ms`,
            causa || '—'
        ]);
        if (Number(item.duracionMs) >= 3000) fila.classList.add('fila-api-mixta');
        tabla.append(fila);
    });
}

function pintarTablaFallos(recientes = []) {
    const tabla = document.getElementById('tablaFallos');
    if (!tabla) return;

    if (!recientes.length) {
        tabla.replaceChildren(filaTablaVacia(7, 'Sin fallos HTTP ni lentitud crítica en la ventana cargada.'));
        return;
    }

    tabla.replaceChildren();
    recientes.forEach(item => {
        tabla.append(llenarFilaTabla([
            horaRegistro(item.en),
            item.tarea || nombreTareaProceso(item.operacion),
            `${item.metodo} ${item.ruta}`,
            String(item.estado),
            `${item.duracionMs} ms`,
            item.motivo,
            item.mensaje || '—'
        ]));
    });
}

function pintarGraficoCpu(recursos = {}) {
    const contenedor = document.getElementById('graficoCpu');
    if (!contenedor) return;
    destruirGraficoProceso('cpu-proceso');
    contenedor.replaceChildren();

    const historial = [...(recursos.historialCpu || [])].reverse();
    const puntos = historial
        .filter(item => item.usoProceso !== null && item.usoProceso !== undefined)
        .map(item => ({
            en: item.en,
            valor: item.usoProceso,
            motivo: item.motivo || 'Sin motivo registrado'
        }));

    contenedor.append(
        crearGraficoLinea(
            puntos,
            'CPU del proceso local',
            '%',
            'cpu-proceso'
        )
    );
}

function pintarEventosProcesos(eventos, { conFecha = false } = {}) {
    const lista = document.getElementById('listaEventos');
    if (!lista) return;

    if (!eventos.length) {
        const mensaje = conFecha
            ? 'Sin alertas WARNING o ERROR en el rango seleccionado.'
            : 'Sin alertas WARNING o ERROR todavía.';
        lista.replaceChildren(filaTablaVacia(6, mensaje));
        return;
    }

    lista.replaceChildren();
    const formatoHora = conFecha ? fechaHoraRegistro : horaRegistro;
    eventos
        .filter(evento => evento.nivel === 'WARNING' || evento.nivel === 'ERROR')
        .forEach(evento => {
            const apis = Array.isArray(evento.apis) && evento.apis.length
                ? evento.apis.map(item => `${item.api} ×${item.cantidad}`).join(' · ')
                : '—';
            const fila = llenarFilaTabla([
                formatoHora(evento.en),
                nombreTareaProceso(evento.codigo, evento.nombre),
                evento.nivel,
                evento.valor === null || evento.valor === undefined
                    ? '—'
                    : `${evento.valor} ${evento.unidad || ''}`.trim(),
                apis,
                evento.detalle || ''
            ]);
            if (evento.nivel === 'ERROR') fila.classList.add('fila-api-fallida');
            else if (evento.nivel === 'WARNING') fila.classList.add('fila-api-mixta');
            lista.append(fila);
        });

    if (!lista.children.length) {
        lista.replaceChildren(filaTablaVacia(6, 'Sin alertas WARNING o ERROR todavía.'));
    }
}

function pintarPlanMonitoreo(plan) {
    const caja = document.getElementById('planMonitoreoOperativo');
    if (!caja) return;
    caja.replaceChildren();
    const lineas = plan ? [
        ['Responsable', 'Administrador del sistema.'],
        ['Revisión', 'Cada 5 minutos y al iniciar o cerrar el turno. Pulsa Actualizar para evaluar las métricas.'],
        ['Ante una alerta', 'Revisa el detalle en Fallos, Alertas o Recursos y avisa a soporte si afecta la operación.']
    ] : [['Plan no disponible', 'Pulsa Actualizar para volver a cargarlo.']];
    lineas.forEach(([etiqueta, texto]) => {
        const parrafo = document.createElement('p');
        parrafo.className = 'nota-procesos';
        const titulo = document.createElement('strong');
        titulo.textContent = etiqueta + ': ';
        parrafo.append(titulo, document.createTextNode(texto));
        caja.append(parrafo);
    });
}

function pintarReglasMonitoreo(reglas = []) {
    const lista = document.getElementById('listaReglasMonitoreo');
    if (!lista) return;
    lista.replaceChildren();
    const canales = {
        'latencia-operaciones': 'Tráfico',
        'tasa-fallos-http': 'Fallos',
        'errores-tecnicos': 'Fallos',
        'cpu-proceso': 'Recursos',
        'memoria-sistema': 'Recursos',
        'duplicados-ot': 'Integridad',
        'coincidencia-historial': 'Integridad'
    };
    reglas.filter(regla => canales[regla.id]).forEach(regla => {
        lista.append(llenarFilaTabla([
            regla.nombre,
            regla.niveles?.WARNING || '—',
            regla.niveles?.ERROR || '—',
            canales[regla.id]
        ]));
    });
    if (!lista.children.length) lista.append(filaTablaVacia(4, 'No se pudieron cargar los umbrales. Pulsa Actualizar.'));
}

function pintarEvidenciasMonitoreo(evidencias = []) {
    const tabla = document.getElementById('tablaEvidenciasMonitoreo');
    if (!tabla) return;
    if (!evidencias.length) {
        tabla.replaceChildren(filaTablaVacia(6, 'Sin evidencias todavía. Corre una prueba controlada.'));
        return;
    }
    tabla.replaceChildren();
    evidencias.forEach(item => {
        const detallePrueba = item.prueba?.veredicto
            ? `${item.detalle || ''} [${item.prueba.veredicto}]`
            : (item.detalle || '');
        tabla.append(llenarFilaTabla([
            fechaHoraRegistro(item.en),
            item.fase || '—',
            item.nivel || 'INFO',
            item.titulo || '—',
            detallePrueba,
            item.responsable || '—'
        ]));
    });
}

async function cargarPoliticasMonitoreo() {
    const respuesta = await fetchSeguro('/api/procesos/politicas');
    const datos = await respuesta.json();
    if (!respuesta.ok) {
        throw new Error(datos.error || 'No se pudieron cargar las políticas de monitoreo');
    }
    pintarPlanMonitoreo(datos.planOperativo);
    pintarReglasMonitoreo(datos.reglas || []);
    pintarEvidenciasMonitoreo(datos.evidencias || []);
    try {
        const respuestaEstado = await fetchSeguro('/api/procesos/pruebas/estado');
        const estadoPrueba = await respuestaEstado.json();
        if (respuestaEstado.ok) {
            actualizarDisponibilidadExportarInforme(estadoPrueba);
        }
    } catch {
        // El botón de exportar depende del estado de la última prueba.
    }
    return datos;
}

async function registrarEvidenciaRestablecimiento() {
    const respuesta = await fetchSeguro('/api/procesos/evidencias', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            titulo: 'Recuperación / restablecimiento tras prueba',
            fase: 'Restablecer',
            nivel: 'INFO',
            detalle: 'Se registra la normalización operativa después de la prueba controlada (evidencia 12.2).'
        })
    });
    const datos = await respuesta.json();
    if (!respuesta.ok) {
        throw new Error(datos.error || 'No se pudo registrar la evidencia');
    }
    await cargarPoliticasMonitoreo();
    mostrarNotificacion('Evidencia de restablecimiento guardada.', {
        tipo: 'exito',
        titulo: 'Monitoreo 12.2'
    });
}

function pintarResumenProcesos(datos) {
    const caja = document.getElementById('resumenProcesos');
    if (!caja) return;

    const resumen = datos.resumen || {};
    const prueba = resumen.prueba || datos.prueba || null;
    caja.replaceChildren();

    const fila = document.createElement('div');
    fila.className = 'resumen-procesos-grid';

    const items = [
        {
            titulo: 'Tráfico (día)',
            valor: `${resumen.llamadas || 0} llamadas`,
            detalle: `${resumen.ok || 0} ok · ${resumen.fallidas || 0} fallos · ${resumen.apisDistintas || 0} APIs`
        },
        {
            titulo: 'Lentitud',
            valor: `${resumen.lentas || 0} lentas`,
            detalle: 'Respuestas ≥ 2 s'
        },
        {
            titulo: 'Recursos ahora',
            valor: `${resumen.cpuProceso ?? '—'}% CPU`,
            detalle: `${resumen.memoriaMb ?? '—'} MB proceso`
        }
    ];

    if (prueba) {
        items.push({
            titulo: 'Última prueba',
            valor: prueba.veredicto || prueba.estado || '—',
            detalle: `${prueba.escenario || '—'} · ${prueba.vus || '—'} VU` +
                (prueba.p95Ms != null ? ` · p95 ${prueba.p95Ms} ms` : '')
        });
    } else {
        items.push({
            titulo: 'Última prueba',
            valor: 'Sin prueba',
            detalle: 'Abre Panel de pruebas para estresar'
        });
    }

    items.forEach(item => {
        const tarjeta = document.createElement('article');
        tarjeta.className = 'resumen-procesos-item';
        if (item.valor === 'PASS') tarjeta.classList.add('resumen-pass');
        if (item.valor === 'FAIL' || item.valor === 'error') tarjeta.classList.add('resumen-fail');
        const h = document.createElement('h4');
        h.textContent = item.titulo;
        const fuerte = document.createElement('strong');
        fuerte.textContent = item.valor;
        const p = document.createElement('p');
        p.className = 'resumen-procesos-detalle';
        p.textContent = item.detalle;
        tarjeta.append(h, fuerte, p);
        fila.append(tarjeta);
    });

    caja.append(fila);
}


function pintarTablaTraficoApis(trafico = []) {
    const tabla = document.getElementById('tablaTraficoApis');
    if (!tabla) return;
    if (!trafico.length) {
        tabla.replaceChildren(filaTablaVacia(8, 'Todavía no hay tráfico. Corre una prueba o usa el sistema.'));
        return;
    }
    tabla.replaceChildren();
    trafico.forEach(item => {
        const fallidas = Number(item.fallidas) || 0;
        const ok = Number(item.ok) || 0;
        const ultimoEsFallo = Number(item.ultimoEstado) >= 400;
        const ultimo = item.ultimoEstado
            ? `${item.ultimoEstado}${item.ultimoMotivo ? ` · ${item.ultimoMotivo}` : ''}`
            : '—';
        const fila = llenarFilaTabla([
            item.tarea || '—',
            item.api || `${item.metodo} ${item.ruta}`,
            item.total,
            ok,
            fallidas,
            item.ultimoEn ? fechaHoraRegistro(item.ultimoEn) : '—',
            ultimo,
            item.p95Ms === null || item.p95Ms === undefined ? '—' : `${item.p95Ms} ms`
        ]);

        if (fallidas > 0 && ok === 0) {
            fila.classList.add('fila-api-fallida');
        } else if (fallidas > 0 || ultimoEsFallo) {
            fila.classList.add('fila-api-mixta');
        } else {
            fila.classList.add('fila-api-ok');
        }

        const celdas = fila.querySelectorAll('td');
        if (celdas[4] && fallidas > 0) celdas[4].classList.add('celda-fallos');
        if (celdas[5] && ultimoEsFallo) celdas[5].classList.add('celda-ultimo-error');
        tabla.append(fila);
    });
}

function pintarMetricasProcesos(datos) {
    const estado = document.getElementById('mapaApisEstado');
    if (estado) {
        const fuente =
            datos.traficoFuente === 'mongodb-ventana-prueba'
                ? 'Tráfico y fallos de la última prueba k6 (ventana en MongoDB).'
                : datos.traficoFuente === 'mongodb-dia'
                  ? 'Tráfico y fallos del día (MongoDB, no se borran cada 5 min).'
                  : 'Tráfico de esta sesión en memoria.';
        estado.textContent = `Actualizado ${horaRegistro(datos.generadoEn)}. ${fuente} Usa «Actualizar» cuando quieras refrescar.`;
    }

    pintarResumenProcesos(datos);

    const operaciones = datos.operaciones || [];
    const listaOp = document.getElementById('listaOperaciones');
    if (listaOp) {
        if (!operaciones.length) {
            listaOp.replaceChildren();
            const vacio = document.createElement('p');
            vacio.className = 'nota-procesos';
            vacio.textContent =
                'Sin tarjetas de tareas críticas aún. La tabla de APIs usadas es la fuente principal.';
            listaOp.append(vacio);
        } else {
            pintarListaMetricas('listaOperaciones', operaciones);
        }
    }

    pintarTablaTraficoApis(datos.trafico || []);
    pintarGraficosOperaciones(datos.seriesOperaciones || {});
    pintarTablaLentas(datos.lentas || []);
    pintarTablaApisEjecutasPrueba(datos);
    pintarTablaLentasPruebaFallos(datos.lentas || [], datos.prueba);

    const fallosRecientes = datos.fallos?.recientes || [];
    const estadoFallos = document.getElementById('estadoFallosVacio');
    if (estadoFallos) {
        const httpN = datos.fallos?.httpFallidos ?? 0;
        const lentasN = datos.fallos?.lentasIncluidas ?? 0;
        if (fallosRecientes.length) {
            estadoFallos.textContent =
                `${fallosRecientes.length} registro(s): ${httpN} fallo(s) HTTP` +
                (lentasN ? ` y ${lentasN} respuesta(s) lenta(s) (≥ 2 s).` : '.');
        } else if (datos.prueba?.veredicto === 'FAIL') {
            estadoFallos.textContent =
                'La prueba es FAIL por p95 o umbrales; use las tablas de APIs y lentas de arriba.';
        } else {
            estadoFallos.textContent = 'Sin fallos HTTP ni lentitud marcada en la ventana cargada.';
        }
    }
    pintarListaMetricas(
        'listaErrores',
        (datos.errores || []).filter(item => Number(datos.resumen?.llamadas) > 0)
    );
    pintarMotivosFallos(datos.fallos?.porMotivo || []);
    pintarMotivosFallosApis(datos.fallos?.porApi || []);
    pintarDetalleFallos(fallosRecientes);
    pintarTablaFallos(fallosRecientes);

    pintarListaMetricas('listaIntegridad', datos.integridad || []);

    const recursos = datos.recursos || {};
    pintarTablaRecursos(recursos);
    pintarGraficoCpu(recursos);
    pintarEventosProcesos(datos.eventos || []);
}

function textoDatoRecurso(valor, unidad) {
    if (valor === null || valor === undefined) return '—';
    return `${Number(valor).toLocaleString('es-PE', {
        maximumFractionDigits: 2
    })} ${unidad}`;
}

function pintarTablaRecursos(recursos = {}) {
    const tabla = document.getElementById('tablaRecursosSistema');
    const detalle = document.getElementById('detalleRecursosIO');
    if (!tabla) return;

    const filas = recursos.tabla || [];
    if (!filas.length) {
        tabla.replaceChildren(filaTablaVacia(6, 'Sin datos de recursos todavía.'));
        return;
    }

    tabla.replaceChildren();
    filas.forEach(fila => {
        const memoria = fila.memoriaPorcentaje === null || fila.memoriaPorcentaje === undefined
            ? textoDatoRecurso(fila.memoriaMb, 'MB')
            : `${textoDatoRecurso(fila.memoriaPorcentaje, '%')} (${textoDatoRecurso(fila.memoriaMb, 'MB')})`;
        const tr = llenarFilaTabla([
            fila.nombre,
            fila.estado || 'Activo',
            textoDatoRecurso(fila.cpu, '%'),
            memoria,
            textoDatoRecurso(fila.discoMBs, 'MB/s'),
            textoDatoRecurso(fila.redMbps, 'Mbps')
        ]);
        if (fila.extra) {
            tr.title = fila.extra;
        }
        tabla.append(tr);
    });

    if (detalle) {
        detalle.textContent = recursos.detalleIO || '';
    }
}

function mostrarPestanaProcesos(panelId) {
    const pestanas = document.querySelectorAll('.pestana-procesos');
    const paneles = document.querySelectorAll('.panel-proceso');

    pestanas.forEach(pestana => {
        const activa = pestana.dataset.panel === panelId;
        pestana.classList.toggle('activa', activa);
        pestana.setAttribute('aria-selected', activa ? 'true' : 'false');
        pestana.tabIndex = activa ? 0 : -1;
    });

    paneles.forEach(panel => {
        const activa = panel.id === panelId;
        panel.hidden = !activa;
        panel.classList.toggle('activa', activa);
    });
}

async function cargarMapaApis() {
    const estado = document.getElementById('mapaApisEstado');
    const boton = document.getElementById('btnActualizarMapaApis');
    if (!estado) return;

    boton?.setAttribute('disabled', 'disabled');

    try {
        const respuesta = await fetchSeguro('/api/procesos/metricas');
        const datos = await respuesta.json();

        if (!respuesta.ok) {
            throw new Error(datos.error || 'No se pudieron leer las métricas');
        }

        pintarMetricasProcesos(datos);
        await cargarPoliticasMonitoreo().catch(() => {
            // Las políticas 12.2 no bloquean el resto del panel.
        });
    } catch (error) {
        estado.textContent = error.message || 'No se pudieron cargar las métricas.';
    } finally {
        boton?.removeAttribute('disabled');
    }
}

function iniciarMapaApis() {
    detenerMapaApis();
    cargarMapaApis();
}

document.getElementById('btnActualizarMapaApis')?.addEventListener('click', () => {
    cargarMapaApis();
});

async function limpiarMonitoreoParaNuevaPrueba() {
    const confirmado = await confirmarAccion(
        'Se borrará el tráfico guardado de hoy en MongoDB, las métricas en memoria, las alertas del panel y el resultado de la última prueba k6. ¿Empezar una ronda nueva?',
        {
            titulo: 'Limpiar monitoreo',
            textoConfirmar: 'Sí, limpiar'
        }
    );
    if (!confirmado) return;

    const respuesta = await fetchSeguro('/api/procesos/limpiar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ soloDia: true })
    });
    const datos = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) {
        throw new Error(datos.error || 'No se pudo limpiar el monitoreo');
    }

    mostrarNotificacion(
        datos.mensaje || 'Listo para una nueva prueba.',
        { tipo: 'exito', titulo: 'Limpieza completada' }
    );

    await cargarMapaApis();
    actualizarDisponibilidadExportarInforme({ estado: 'idle', exportableInforme: false });
    if (relojPruebaCarga) {
        try {
            await consultarEstadoPrueba();
        } catch {
            // El panel de pruebas puede estar cerrado.
        }
    }
}

function enlazarBotonesLimpiarMonitoreo() {
    ['btnLimpiarMonitoreo'].forEach(id => {
        document.getElementById(id)?.addEventListener('click', async () => {
            try {
                await limpiarMonitoreoParaNuevaPrueba();
            } catch (error) {
                mostrarNotificacion(error.message, {
                    tipo: 'error',
                    titulo: 'No se pudo limpiar'
                });
            }
        });
    });
}

enlazarBotonesLimpiarMonitoreo();

document.getElementById('btnAbrirPruebaDesdeMonitoreo')?.addEventListener('click', () => {
    abrirPanelPruebas();
});

document.getElementById('btnRegistrarEvidenciaRestablecer')?.addEventListener('click', async () => {
    try {
        await registrarEvidenciaRestablecimiento();
    } catch (error) {
        mostrarNotificacion(error.message, {
            tipo: 'error',
            titulo: 'No se pudo registrar evidencia'
        });
    }
});

document.getElementById('btnActualizarEvidencias')?.addEventListener('click', async () => {
    try {
        await cargarPoliticasMonitoreo();
    } catch (error) {
        mostrarNotificacion(error.message, {
            tipo: 'error',
            titulo: 'No se pudieron actualizar evidencias'
        });
    }
});

// nicole estubo aqui: panel de pruebas de capacidad
let catalogoPruebas = null;
let relojPruebaCarga = null;
let claveNotificacionPruebaTerminada = null;
let barraPruebaMinimizadaDescartada = false;
let metricasUltimaPruebaCulminada = null;

function detenerRelojPrueba() {
    if (!relojPruebaCarga) return;
    clearInterval(relojPruebaCarga);
    relojPruebaCarga = null;
}

function calcularProgresoPrueba(estado) {
    if (!estado?.iniciadaEn || !estado.duracionSegundos) {
        return { porcentaje: 0, segundos: 0, total: 0 };
    }

    const inicio = new Date(estado.iniciadaEn).getTime();
    const total = Number(estado.duracionSegundos) * 1000;
    if (!Number.isFinite(inicio) || total <= 0) {
        return { porcentaje: 0, segundos: 0, total: Number(estado.duracionSegundos) || 0 };
    }

    const transcurrido = Math.max(0, Date.now() - inicio);
    const porcentaje = estado.estado === 'corriendo'
        ? Math.min(99, Math.round((transcurrido / total) * 100))
        : (estado.estado === 'terminada' || estado.estado === 'cancelada' ? 100 : 0);

    return {
        porcentaje,
        segundos: Math.min(Number(estado.duracionSegundos), Math.floor(transcurrido / 1000)),
        total: Number(estado.duracionSegundos)
    };
}

function pintarProgresoPrueba(estado) {
    const progreso = calcularProgresoPrueba(estado);
    const caja = document.getElementById('pruebaProgresoCaja');
    const estadoTxt = document.getElementById('pruebaProgresoEstado');
    const porcentajeTxt = document.getElementById('pruebaProgresoPorcentaje');
    const barra = document.getElementById('pruebaProgresoBarra');
    const relleno = document.getElementById('pruebaProgresoRelleno');
    const detalle = document.getElementById('pruebaProgresoDetalle');
    const rellenoMini = document.getElementById('barraPruebaProgresoRelleno');
    const barraMini = document.getElementById('barraPruebaProgreso');

    const corriendo = estado?.estado === 'corriendo';
    if (caja) {
        caja.hidden = !estado || estado.estado === 'idle';
    }

    if (estadoTxt) {
        estadoTxt.textContent = corriendo
            ? 'Procesando prueba...'
            : (estado?.estado === 'terminada'
                ? 'Prueba terminada'
                : (estado?.estado === 'cancelada' ? 'Prueba cancelada' : 'En espera'));
    }

    if (porcentajeTxt) porcentajeTxt.textContent = `${progreso.porcentaje}%`;
    if (relleno) {
        relleno.style.width = `${progreso.porcentaje}%`;
        relleno.classList.toggle('activo', corriendo);
    }
    if (barra) barra.setAttribute('aria-valuenow', String(progreso.porcentaje));
    if (detalle) {
        detalle.textContent = corriendo
            ? `${progreso.segundos}s de ${progreso.total}s · ${estado.completadas || 0} llamadas · ${estado.exitosas || 0} ok · ${estado.fallidas || 0} fallidas`
            : (estado?.mensaje || 'Sin prueba activa.');
    }
    if (rellenoMini) {
        rellenoMini.style.width = `${progreso.porcentaje}%`;
        rellenoMini.classList.toggle('activo', corriendo);
    }
    if (barraMini) barraMini.setAttribute('aria-valuenow', String(progreso.porcentaje));
}

function pintarBarraPruebaMinimizada(estado) {
    const barra = document.getElementById('barraPruebaMinimizada');
    const titulo = document.getElementById('barraPruebaTitulo');
    const detalle = document.getElementById('barraPruebaDetalle');
    const btnCancelarMini = document.getElementById('btnCancelarPruebaMini');
    if (!barra || !titulo || !detalle) return;

    const corriendo = estado?.estado === 'corriendo';
  if (corriendo) {
        barraPruebaMinimizadaDescartada = false;
    }
    const visible = !barra.hidden || corriendo;

    if (!estado || estado.estado === 'idle') {
        barraPruebaMinimizadaDescartada = false;
        if (!document.getElementById('panelPruebasCarga')?.hidden) {
            barra.hidden = true;
        }
        pintarProgresoPrueba(estado);
        return;
    }

    const progreso = calcularProgresoPrueba(estado);
    titulo.textContent = corriendo
        ? `Procesando · ${progreso.porcentaje}%`
        : (estado.escenario || 'Prueba');
    detalle.textContent =
        `${estado.escenario || 'Prueba'} · ${progreso.segundos}s/${progreso.total}s · ${estado.completadas || 0} completadas · ${estado.exitosas || 0} ok · ${estado.fallidas || 0} fallidas`;
    btnCancelarMini.hidden = !corriendo;
    pintarProgresoPrueba(estado);

    if (barraPruebaMinimizadaDescartada && !corriendo) {
        barra.hidden = true;
        return;
    }

    if (visible && document.getElementById('panelPruebasCarga')?.hidden) {
        barra.hidden = false;
    }

    if (!corriendo && estado.estado !== 'idle') {
        barra.hidden = false;
    }

    const btnDescargar = document.getElementById('btnDescargarInformeMini');
    if (btnDescargar) {
        btnDescargar.hidden = !pruebaEnEstadoFinal(estado);
    }
}

function minimizarPanelPruebas() {
    const panel = document.getElementById('panelPruebasCarga');
    const barra = document.getElementById('barraPruebaMinimizada');
    if (!panel || !barra) return;
    panel.hidden = true;
    barraPruebaMinimizadaDescartada = false;
    barra.hidden = false;
    cargarMapaApis();
}

function cerrarBarraPruebaMinimizada() {
    const barra = document.getElementById('barraPruebaMinimizada');
    if (!barra) return;
    barra.hidden = true;
    barraPruebaMinimizadaDescartada = true;
}

async function expandirPanelPruebas() {
    const panel = document.getElementById('panelPruebasCarga');
    const barra = document.getElementById('barraPruebaMinimizada');
    if (!panel || !barra) return;
    barra.hidden = true;
    panel.hidden = false;
    try {
        const respuesta = await fetchSeguro('/api/procesos/pruebas/estado');
        const estado = await respuesta.json();
        if (respuesta.ok) {
            if (pruebaEnEstadoFinal(estado) && !metricasUltimaPruebaCulminada) {
                metricasUltimaPruebaCulminada = await cargarMetricasCulminacionPrueba();
            }
            pintarEstadoPrueba(estado);
        }
    } catch {
        // El resumen del panel puede quedar con el último estado pintado.
    }
}

function pintarInformePrueba(estado, contenedor) {
    const informe = estado?.informe;
    if (!informe || !contenedor) return;

    const caja = document.createElement('div');
    caja.className = `informe-prueba informe-${String(informe.veredicto || '').toLowerCase()}`;

    const veredicto = document.createElement('p');
    const fuerte = document.createElement('strong');
    fuerte.textContent = `Veredicto: ${informe.veredicto}`;
    veredicto.append(fuerte);

    const metricas = document.createElement('p');
    metricas.className = 'nota-procesos';
    const p95 = informe.p95Ms == null ? 'sin dato' : `${informe.p95Ms} ms`;
    metricas.textContent =
        `p95: ${p95} · Error: ${informe.errorPorcentaje ?? '—'}% · ${informe.rps ?? '—'} req/s`;

    const umbrales = estado.umbrales || informe.umbrales || {};
    const regla = document.createElement('p');
    regla.className = 'nota-procesos';
    regla.textContent =
        `Umbrales: error ≤ ${umbrales.errorMaxPorcentaje ?? 1}% · p95 ≤ ${umbrales.p95MaxMs ?? 3000} ms`;

    caja.append(veredicto, metricas, regla);

    if (Array.isArray(informe.motivos) && informe.motivos.length) {
        const motivos = document.createElement('p');
        motivos.className = 'nota-procesos';
        motivos.textContent = `Motivo: ${informe.motivos.join('; ')}`;
        caja.append(motivos);
    }

    contenedor.append(caja);
}

function pintarEstadoPrueba(estado) {
    const resumen = document.getElementById('pruebaResumen');
    const btnCorrer = document.getElementById('btnCorrerPrueba');
    const btnCancelar = document.getElementById('btnCancelarPrueba');
    if (!resumen) return;

    if (!estado || estado.estado === 'idle') {
        resumen.replaceChildren();
        const vacio = document.createElement('p');
        vacio.className = 'nota-procesos';
        vacio.textContent = 'Todavía no hay una prueba en curso.';
        resumen.append(vacio);
        btnCorrer.disabled = false;
        btnCancelar.hidden = true;
        document.getElementById('btnCancelarPruebaMini').hidden = true;
        pintarProgresoPrueba(estado);
        return;
    }

    resumen.replaceChildren();
    const titulo = document.createElement('p');
    const fuerte = document.createElement('strong');
    fuerte.textContent = estado.escenario || 'Prueba';
    titulo.append(fuerte);
    const mensaje = document.createElement('p');
    mensaje.className = 'nota-procesos';
    mensaje.textContent = estado.mensaje || '';
    const meta = document.createElement('p');
    meta.className = 'nota-procesos';
    meta.textContent =
        `Motor: ${estado.motor || '—'} · Usuarios: ${estado.vus || '—'} · Duración: ${estado.duracionSegundos || '—'} s` +
        (estado.tipo ? ` · Tipo: ${estado.tipo}` : '');
    const conteo = document.createElement('p');
    conteo.className = 'nota-procesos';
    conteo.textContent =
        `Completadas: ${estado.completadas || 0} · Exitosas: ${estado.exitosas || 0} · Fallidas: ${estado.fallidas || 0}`;
    const pista = document.createElement('p');
    pista.className = 'nota-procesos';
    pista.textContent = 'Puedes minimizar este panel y revisar Operaciones, Errores, Integridad, Recursos y Eventos.';
    resumen.append(titulo, mensaje, meta, conteo);
    pintarInformePrueba(estado, resumen);
    if (pruebaEnEstadoFinal(estado)) {
        const metricas = metricasUltimaPruebaCulminada;
        resumen.append(construirBloqueCulminacionPrueba(estado, metricas, false));
    } else {
        resumen.append(pista);
    }

    const corriendo = estado.estado === 'corriendo';
    actualizarDisponibilidadExportarInforme(estado);
    btnCorrer.disabled = corriendo;
    btnCancelar.hidden = !corriendo;
    pintarBarraPruebaMinimizada(estado);
    pintarCulminacionEnBarra(estado, metricasUltimaPruebaCulminada);
    pintarProgresoPrueba(estado);
}

async function leerMensajeErrorHttp(respuesta) {
    const tipo = respuesta.headers.get('Content-Type') || '';
    if (tipo.includes('application/json')) {
        const datos = await respuesta.json().catch(() => ({}));
        return datos.error || datos.mensaje || `Error HTTP ${respuesta.status}`;
    }
    const texto = (await respuesta.text().catch(() => '')).trim();
    return texto.slice(0, 240) || `Error HTTP ${respuesta.status}`;
}

function actualizarDisponibilidadExportarInforme(estado) {
    const exportable = Boolean(
        estado?.exportableInforme ||
        ['terminada', 'cancelada', 'error'].includes(estado?.estado)
    );
    const btnPanel = document.getElementById('btnExportarInformePrueba');
    const btnMonitoreo = document.getElementById('btnExportarInformeGerencia');
    if (btnPanel) btnPanel.hidden = !exportable;
    if (btnMonitoreo) {
        btnMonitoreo.disabled = !exportable;
        btnMonitoreo.title = exportable
            ? 'Descarga el informe de la última prueba en Word (.docx)'
            : 'Primero ejecute una prueba de capacidad y espere a que termine';
    }
}

async function exportarInformePruebaGerencia() {
    const respuesta = await fetchSeguro('/api/procesos/pruebas/informe?formato=docx', {
        headers: {
            Accept: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/json;q=0.9'
        }
    });
    if (!respuesta.ok) {
        throw new Error(await leerMensajeErrorHttp(respuesta));
    }
    const blob = await respuesta.blob();
    const disposition = respuesta.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="([^"]+)"/i);
    const nombre = match?.[1] || `informe-capacidad-${new Date().toISOString().slice(0, 10)}.docx`;
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = nombre;
    enlace.rel = 'noopener';
    document.body.append(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    mostrarNotificacion(
        'Informe Word descargado. Puedes abrirlo y editarlo en Microsoft Word.',
        { tipo: 'exito', titulo: 'Informe exportado' }
    );
}

function pruebaEnEstadoFinal(estado) {
    return Boolean(
        estado && ['terminada', 'cancelada', 'error'].includes(estado.estado)
    );
}

function recomendacionesPrueba(metricas, estado) {
    const lineas = [];
    const fallos = metricas?.fallos?.recientes || [];
    const porEstado = {};
    fallos.forEach(item => {
        const c = Number(item.estado) || 0;
        porEstado[c] = (porEstado[c] || 0) + 1;
    });
    if ((porEstado[403] || 0) > 0) {
        lineas.push(
            'Hay respuestas 403: revise permisos del rol de la sesión (administrador para flujo completo) y token CSRF.'
        );
    }
    if ((porEstado[404] || 0) > 0) {
        lineas.push(
            'Hay 404: confirme que existan clientes/tarifas y que el flujo use IDs reales (cotización → aprobar → OT).'
        );
    }
    if ((porEstado[401] || 0) > 0) {
        lineas.push('Hay 401: la cookie de sesión pudo caducar; inicie sesión de nuevo y copie la cookie al panel.');
    }
    const p95 = estado?.informe?.p95Ms;
    const umbral = estado?.umbrales?.p95MaxMs ?? 3000;
    if (p95 !== null && p95 !== undefined && p95 > umbral) {
        lineas.push(
            `p95 ${p95} ms supera ${umbral} ms: baje usuarios virtuales o duración y revise «Respuestas lentas» en Tráfico.`
        );
    }
    const errPct = estado?.informe?.errorPorcentaje;
    const errMax = estado?.umbrales?.errorMaxPorcentaje ?? 1;
    if (errPct !== null && errPct !== undefined && errPct > errMax) {
        lineas.push(
            `Error HTTP ${errPct}% > ${errMax}%: abra Fallos y priorice APIs con más fallos.`
        );
    }
    if (!lineas.length && estado?.informe?.veredicto === 'FAIL') {
        lineas.push('Revise Tráfico, Fallos y Recursos en Gestión de Procesos para el detalle por API.');
    }
    if (!lineas.length && estado?.informe?.veredicto === 'PASS') {
        lineas.push('Umbrales cumplidos. Puede escalar VUs o duración en una siguiente corrida.');
    }
    return lineas;
}

function construirBloqueCulminacionPrueba(estado, metricas, compacto = false) {
    const informe = estado?.informe || {};
    const veredicto = informe.veredicto || estado?.estado || '—';
    const inicio = estado?.iniciadaEn ? fechaHoraRegistro(estado.iniciadaEn) : '—';
    const fin = estado?.finalizadaEn ? fechaHoraRegistro(estado.finalizadaEn) : '—';
    const trafico = metricas?.trafico || [];
    const lentas = metricas?.lentas || [];
    const apisDistintas = metricas?.resumen?.apisDistintas ?? trafico.length;

    const contenedor = document.createElement('div');
    contenedor.className = compacto ? 'barra-prueba-culminacion' : 'resumen-culminacion-prueba';

    const cabecera = document.createElement('p');
    cabecera.className = compacto ? 'culminacion-veredicto' : 'nota-procesos';
    cabecera.textContent =
        `Veredicto ${veredicto} · ${estado?.motor || '—'} · ${estado?.vus || '—'} VU · ${estado?.duracionSegundos || '—'} s`;
    contenedor.append(cabecera);

    const meta = document.createElement('p');
    meta.className = 'nota-procesos';
    meta.textContent =
        `Inicio: ${inicio} · Fin: ${fin} · Peticiones: ${estado?.completadas ?? 0} ` +
        `(OK ${estado?.exitosas ?? 0}, fallidas ${estado?.fallidas ?? 0}) · ` +
        `p95 ${informe.p95Ms == null ? 'sin dato' : `${informe.p95Ms} ms`} · ${informe.rps ?? '—'} req/s · ${apisDistintas} APIs distintas`;
    contenedor.append(meta);

    const recomendaciones = recomendacionesPrueba(metricas, estado);
    if (recomendaciones.length) {
        const cajaRec = document.createElement('div');
        cajaRec.className = compacto ? 'culminacion-recomendacion' : 'culminacion-recomendaciones';
        const tituloRec = document.createElement('strong');
        tituloRec.textContent = 'Recomendaciones: ';
        cajaRec.append(tituloRec);
        const lista = document.createElement('ul');
        recomendaciones.forEach(texto => {
            const li = document.createElement('li');
            li.textContent = texto;
            lista.append(li);
        });
        cajaRec.append(lista);
        contenedor.append(cajaRec);
    }

    if (compacto) {
        const topApis = trafico.slice(0, 4);
        if (topApis.length) {
            const ul = document.createElement('ul');
            topApis.forEach(item => {
                const li = document.createElement('li');
                li.textContent =
                    `${item.api || `${item.metodo} ${item.ruta}`}: ${item.total} llamadas, ` +
                    `${item.fallidas || 0} fallos, p95 ${item.p95Ms ?? '—'} ms`;
                ul.append(li);
            });
            contenedor.append(ul);
        }
        return contenedor;
    }

    if (trafico.length) {
        const hApis = document.createElement('h4');
        hApis.textContent = 'APIs ejecutadas (agregado de la prueba)';
        contenedor.append(hApis);
        const tabla = document.createElement('table');
        const filaCabecera = document.createElement('tr');
        ['API', 'Total', 'OK', 'Fallos', 'Última ejecución', 'p95'].forEach(texto => {
            const th = document.createElement('th');
            th.textContent = texto;
            filaCabecera.append(th);
        });
        tabla.append(filaCabecera);
        trafico.slice(0, 12).forEach(item => {
            tabla.append(
                llenarFilaTabla([
                    item.api || `${item.metodo} ${item.ruta}`,
                    item.total,
                    item.ok,
                    item.fallidas,
                    item.ultimoEn ? fechaHoraRegistro(item.ultimoEn) : '—',
                    item.p95Ms === null || item.p95Ms === undefined ? '—' : `${item.p95Ms} ms`
                ])
            );
        });
        contenedor.append(tabla);
    }

    if (lentas.length) {
        const hLentas = document.createElement('h4');
        hLentas.textContent = 'Más lentas (≥ 2 s)';
        contenedor.append(hLentas);
        const tablaL = document.createElement('table');
        const filaH = document.createElement('tr');
        ['Hora', 'API', 'Demora', 'Causa'].forEach(texto => {
            const th = document.createElement('th');
            th.textContent = texto;
            filaH.append(th);
        });
        tablaL.append(filaH);
        lentas.slice(0, 8).forEach(item => {
            tablaL.append(
                llenarFilaTabla([
                    fechaHoraRegistro(item.en),
                    `${item.metodo} ${item.ruta}`,
                    `${item.duracionMs} ms`,
                    item.causa || '—'
                ])
            );
        });
        contenedor.append(tablaL);
    }

    const fallos = metricas?.fallos?.recientes || [];
    if (fallos.length) {
        const hFallos = document.createElement('h4');
        hFallos.textContent = 'Errores y warnings recientes';
        contenedor.append(hFallos);
        const tablaF = document.createElement('table');
        const filaHf = document.createElement('tr');
        ['Hora', 'API', 'Estado', 'Motivo'].forEach(texto => {
            const th = document.createElement('th');
            th.textContent = texto;
            filaHf.append(th);
        });
        tablaF.append(filaHf);
        fallos.slice(0, 8).forEach(item => {
            tablaF.append(
                llenarFilaTabla([
                    fechaHoraRegistro(item.en),
                    `${item.metodo} ${item.ruta}`,
                    String(item.estado),
                    item.motivo || item.mensaje || '—'
                ])
            );
        });
        contenedor.append(tablaF);
    }

    return contenedor;
}

async function cargarMetricasCulminacionPrueba() {
    try {
        const respuesta = await fetchSeguro('/api/procesos/metricas');
        const datos = await respuesta.json();
        if (!respuesta.ok) return null;
        return datos;
    } catch {
        return null;
    }
}

async function notificarPruebaTerminada(estado) {
    const clave = `${estado.iniciadaEn || ''}-${estado.estado}-${estado.finalizadaEn || ''}`;
    if (claveNotificacionPruebaTerminada === clave) return;
    claveNotificacionPruebaTerminada = clave;

    metricasUltimaPruebaCulminada = await cargarMetricasCulminacionPrueba();
    pintarCulminacionEnBarra(estado, metricasUltimaPruebaCulminada);
    const panelVisible = !document.getElementById('panelPruebasCarga')?.hidden;
    if (panelVisible) {
        pintarEstadoPrueba(estado);
    }

    const veredicto = estado.informe?.veredicto || estado.estado;
    const tipo =
        veredicto === 'PASS' ? 'exito' : estado.estado === 'error' ? 'error' : 'advertencia';
    const titulo =
        estado.estado === 'cancelada'
            ? 'Prueba cancelada'
            : `Prueba culminada — ${veredicto}`;

    mostrarNotificacion(
        `${estado.escenario || 'Prueba'}: ${estado.completadas || 0} peticiones ` +
        `(${estado.exitosas || 0} OK, ${estado.fallidas || 0} fallidas). ` +
        'Use la barra inferior para ver el resumen o «Descargar informe». El panel no se abrió solo.',
        { tipo, titulo }
    );
}

function pintarCulminacionEnBarra(estado, metricas) {
    const barra = document.getElementById('barraPruebaMinimizada');
    const caja = document.getElementById('barraPruebaCulminacion');
    const btnDescargar = document.getElementById('btnDescargarInformeMini');
    const prog = document.getElementById('barraPruebaProgreso');
    if (!caja) return;

    if (!pruebaEnEstadoFinal(estado)) {
        caja.hidden = true;
        caja.replaceChildren();
        barra?.classList.remove('culminada');
        if (btnDescargar) btnDescargar.hidden = true;
        if (prog) prog.hidden = false;
        return;
    }

    caja.replaceChildren(construirBloqueCulminacionPrueba(estado, metricas, true));
    caja.hidden = false;
    barra?.classList.add('culminada');
    if (btnDescargar) btnDescargar.hidden = false;
    if (prog) prog.hidden = true;
}

const MODULOS_PRUEBA_RESERVA = [
    { id: 'cotizaciones', titulo: 'Cotizaciones', icono: '📋' },
    { id: 'diseno', titulo: 'Cotizar mano de obra', icono: '🖌️' },
    { id: 'ordenes', titulo: 'Órdenes de Trabajo', icono: '🏭' },
    { id: 'sistema', titulo: 'Flujo completo y estrés', icono: '⚡' }
];

/** Si el servidor no envía roles (código viejo), no dejar el select de rol vacío. */
const ROLES_EJECUCION_RESERVA = [
    {
        id: 'administrador',
        etiqueta: 'Administrador',
        usuario: 'admin',
        resumen: 'Menú completo y APIs con privilegios de administrador.',
        permisos: 'Cotizaciones, OT, diseño, impresión y archivos.',
        advertencias: 'Reinicia el servidor Node si el catálogo no carga roles.'
    },
    {
        id: 'cotizador',
        etiqueta: 'Cotizador',
        usuario: 'usuario.prueba',
        resumen: 'Cotizaciones y flujo del cotizador.',
        permisos: 'Cotizaciones, clientes y aprobaciones.',
        advertencias: 'Configura PRUEBA_COTIZADOR_PASSWORD en .env si hace falta.'
    },
    {
        id: 'diseñador',
        etiqueta: 'Diseñador',
        usuario: 'diseno',
        resumen: 'Mano de obra, bandejas de diseño y OT en diseño.',
        permisos: 'Propuesta de diseño y carga de diseño final.',
        advertencias: ''
    },
    {
        id: 'maquinista',
        etiqueta: 'Maquinista',
        usuario: 'maquina',
        resumen: 'OT en impresión e historial maquinista.',
        permisos: 'Registro de impresión y cambios de estado en impresión.',
        advertencias: ''
    }
];

/** Catálogo documento si el servidor no envía propuestas (reiniciar Node para API completa). */
const PROPUESTAS_CAPACIDAD_RESERVA = [
    {
        id: 'propuesta-1',
        titulo: 'Propuesta 1 — 1/3/5 cotizadores · 10 min · OT',
        escenarioId: 'propuesta-1-registro-cotizacion-ot',
        moduloId: 'cotizaciones',
        rolDefecto: 'cotizador',
        vusRecomendados: [1, 3, 5],
        duracionesRecomendadas: [600],
        ritmoUnaOperacionPorMinuto: true,
        instruccionesEjecucion:
            'Realizar pruebas progresivas con 1, 3 y 5 cotizadores concurrentes durante ' +
            '10 minutos por escenario. Cada usuario registrará una cotización por minuto y ' +
            'generará su OT después de aprobarla, utilizando pedidos diferentes.',
        funcionalidadCritica: 'Registro de cotizaciones y generación de OT.',
        escenarioCarga: 'Niveles 1 / 3 / 5 cotizadores · 10 min.',
        metricasSeleccionadas: 'Tiempo guardar cotización, OT/min, errores, CPU, duplicados OT.',
        limitacionesRiesgos: 'Escrituras simultáneas en BD.',
        lotesPrueba: [
            {
                id: 'p1-nivel-1',
                titulo: 'Nivel 1 — 1 cotizador · 10 min',
                descripcion: '1 cotizador · 1 cotización/min · aprobar y generar OT.',
                vus: 1,
                duracionSegundos: 600,
                orden: 1
            },
            {
                id: 'p1-nivel-2',
                titulo: 'Nivel 2 — 3 cotizadores · 10 min',
                descripcion: '3 cotizadores concurrentes (comparar con nivel 1).',
                vus: 3,
                duracionSegundos: 600,
                orden: 2
            },
            {
                id: 'p1-nivel-3',
                titulo: 'Nivel 3 — 5 cotizadores · 10 min',
                descripcion: '5 cotizadores · máxima demanda del documento.',
                vus: 5,
                duracionSegundos: 600,
                orden: 3
            }
        ]
    },
    {
        id: 'propuesta-2',
        titulo: 'Propuesta 2 — 100/500/1000 OT · 4 roles · 10 min',
        escenarioId: 'flujo-trabajo',
        moduloId: 'ordenes',
        rolDefecto: 'administrador',
        vusRecomendados: [4],
        duracionesRecomendadas: [600],
        volumenesOt: [100, 500, 1000],
        volumenOtDefecto: 100,
        vusPorRol: 1,
        sesionesConcurrentes: 4,
        instruccionesEjecucion:
            'Preparar conjuntos de 100, 500 y 1 000 OT. Para cada conjunto, 10 minutos con ' +
            '4 sesiones: cotizador, diseñador, maquinista y administrador (gestión usuarios).',
        funcionalidadCritica: 'Consulta y actualización de OT multirrol.',
        escenarioCarga: 'Lotes 100 / 500 / 1 000 OT · 4 sesiones paralelas.',
        metricasSeleccionadas: 'Tiempos listado OT, actualización estado, CPU.',
        limitacionesRiesgos: 'Crecimiento de historiales.',
        lotesPrueba: [
            {
                id: 'p2-ot-100',
                titulo: '100 OT — 4 roles en paralelo · 10 min',
                descripcion: '100 OT en BD · 4 sesiones (1 VU por rol).',
                vus: 4,
                vusPorRol: 1,
                duracionSegundos: 600,
                volumenOt: 100,
                orden: 1
            },
            {
                id: 'p2-ot-500',
                titulo: '500 OT — 4 roles en paralelo · 10 min',
                descripcion: '500 OT en BD · mismas 4 sesiones.',
                vus: 4,
                vusPorRol: 1,
                duracionSegundos: 600,
                volumenOt: 500,
                orden: 2
            },
            {
                id: 'p2-ot-1000',
                titulo: '1 000 OT — 4 roles en paralelo · 10 min',
                descripcion: '1 000 OT en BD · estrés listados y estados.',
                vus: 4,
                vusPorRol: 1,
                duracionSegundos: 600,
                volumenOt: 1000,
                orden: 3
            }
        ]
    }
];

/** Flujo por defecto al cambiar solo el módulo (sin atajo). */
const ESCENARIO_DEFECTO_POR_MODULO = {
    cotizaciones: 'flujo-cotizador',
    diseno: 'cotizar-mano-obra',
    ordenes: 'menu-ot-activas',
    sistema: 'proceso-completo'
};

const MODULO_POR_ROL_PRUEBA = {
    cotizador: 'cotizaciones',
    diseñador: 'diseno',
    maquinista: 'ordenes',
    administrador: 'sistema'
};

/** Escenarios mínimos si el catálogo del servidor no los trae (reiniciar Node). */
const ESCENARIOS_PRUEBA_RESERVA = [
    {
        id: 'propuesta-1-registro-cotizacion-ot',
        modulo: 'cotizaciones',
        menuEtiqueta: 'Propuesta doc. — cotización + OT',
        nombre: 'Propuesta 1 — registrar cotización y generar OT',
        descripcion:
            'POST cotización, aprobar (genera OT) y consultar órdenes (1/3/5 VU, 10 min).',
        tipo: 'escritura',
        creaDatos: true,
        apis: [
            'GET /api/clientes',
            'GET /api/tarifas',
            'POST /api/cotizaciones',
            'PATCH /api/cotizaciones/:id/aprobar',
            'GET /api/ordenes'
        ]
    },
    {
        id: 'flujo-trabajo',
        modulo: 'sistema',
        menuEtiqueta: 'Flujo trabajo',
        nombre: 'Propuesta 2 — flujo multirrol',
        descripcion: '4 sesiones en paralelo (cotizador, diseñador, maquinista, administrador).',
        tipo: 'completo',
        apis: [
            'GET /api/cotizaciones',
            'GET /api/ordenes',
            'GET /api/usuarios'
        ]
    }
];

function fusionarEscenariosReserva(escenarios = []) {
    const lista = [...escenarios];
    const ids = new Set(lista.map(item => item.id));
    ESCENARIOS_PRUEBA_RESERVA.forEach(item => {
        if (!ids.has(item.id)) lista.push(item);
    });
    return lista;
}

const MAPA_ESCENARIO_MODULO = {
    'cotizar-mano-obra': 'diseno',
    'mano-obra-propuesta': 'diseno',
    'propuesta-1-registro-cotizacion-ot': 'cotizaciones',
    'flujo-cotizador': 'cotizaciones',
    'consulta-cotizaciones': 'cotizaciones',
    'generacion-cotizacion': 'cotizaciones',
    'escritura-aprobacion': 'cotizaciones',
    'menu-ot-activas': 'ordenes',
    'menu-ot-revision': 'ordenes',
    'menu-ot-historial': 'ordenes',
    'consulta-ordenes': 'ordenes',
    'escritura-estado-ot': 'ordenes',
    'flujo-trabajo': 'sistema',
    'proceso-completo': 'sistema',
    'estres-total': 'sistema',
    'gestion-admin-documento': 'sistema'
};

function moduloDeEscenarioId(escenarioId) {
    return MAPA_ESCENARIO_MODULO[escenarioId] || 'sistema';
}

function normalizarCatalogoPruebas(datos) {
    const modulos = Array.isArray(datos.modulos) && datos.modulos.length
        ? datos.modulos
        : MODULOS_PRUEBA_RESERVA;
    const escenarios = fusionarEscenariosReserva(
        (datos.escenarios || []).map(escenario => ({
            ...escenario,
            modulo: escenario.modulo || moduloDeEscenarioId(escenario.id)
        }))
    );
    return {
        ...datos,
        modulos,
        escenarios,
        rolesEjecucion:
            Array.isArray(datos.rolesEjecucion) && datos.rolesEjecucion.length
                ? datos.rolesEjecucion
                : ROLES_EJECUCION_RESERVA,
        rolEjecucionPorDefecto: datos.rolEjecucionPorDefecto || 'administrador',
        propuestasCapacidad:
            Array.isArray(datos.propuestasCapacidad) && datos.propuestasCapacidad.length
                ? datos.propuestasCapacidad
                : PROPUESTAS_CAPACIDAD_RESERVA
    };
}

function alternarBloquesModoPrueba(modoDocumento) {
    const libre = document.getElementById('bloquePruebaLibre');
    const doc = document.getElementById('bloquePruebaDocumento');
    const guia = document.getElementById('pruebaGuiaDocumento');
    const grupoLote = document.getElementById('grupoLoteDocumento');
    if (modoDocumento) {
        if (libre) libre.hidden = true;
        if (doc) doc.hidden = false;
        if (guia) guia.hidden = false;
        if (grupoLote) grupoLote.hidden = false;
    } else {
        if (libre) libre.hidden = false;
        if (doc) doc.hidden = true;
        if (guia) guia.hidden = true;
        if (grupoLote) grupoLote.hidden = true;
    }
}

function actualizarResumenDocumento(meta, lote) {
    const vusEl = document.getElementById('pruebaDocResumenVus');
    const durEl = document.getElementById('pruebaDocResumenDuracion');
    const rolEl = document.getElementById('pruebaDocResumenRol');
    if (!vusEl || !durEl || !rolEl) return;

    if (meta?.id === 'propuesta-2') {
        const vol = lote?.volumenOt ?? document.getElementById('pruebaVolumenOt')?.value;
        vusEl.textContent =
            `4 sesiones en paralelo (1 cotizador + 1 diseñador + 1 maquinista + 1 administrador)`;
        durEl.textContent = etiquetaDuracionPrueba(lote?.duracionSegundos || 600);
        rolEl.textContent =
            `Multirrol automático · volumen OT referencia: ${vol || '?'} (preparar datos en BD).`;
        return;
    }

    const n = lote?.vus ?? document.getElementById('pruebaVus')?.value;
    vusEl.textContent = `${n || '?'} cotizador(es) concurrente(s)`;
    durEl.textContent = etiquetaDuracionPrueba(lote?.duracionSegundos || 600);
    rolEl.textContent = 'Cotizador (forzado) · 1 cotización/min · aprobar → OT';
}

function obtenerPropuestaCapacidadUi(id) {
    return catalogoPruebas?.propuestasCapacidad?.find(item => item.id === id) || null;
}

function etiquetaDuracionPrueba(segundos) {
    const n = Number(segundos);
    if (n === 600) return '10 minutos (documento)';
    return `${n} segundos`;
}

function etiquetaVusPrueba(cantidad, modoDocumento) {
    const n = Number(cantidad);
    if (!modoDocumento) {
        return `${n} personas`;
    }
    if (n === 1) return '1 cotizador (documento)';
    if ([3, 4, 5].includes(n)) {
        return `${n} ${n === 1 ? 'cotizador' : 'usuarios'} (documento)`;
    }
    return `${n} usuarios (documento)`;
}

function pintarOpcionesVus(lista, modoDocumento) {
    const selectVus = document.getElementById('pruebaVus');
    if (!selectVus || !Array.isArray(lista) || !lista.length) return;
    const actual = selectVus.value;
    selectVus.replaceChildren();
    lista.forEach(cantidad => {
        const opcion = document.createElement('option');
        opcion.value = String(cantidad);
        opcion.textContent = etiquetaVusPrueba(cantidad, modoDocumento);
        selectVus.append(opcion);
    });
    const preferido = String(lista[0]);
    selectVus.value = [...selectVus.options].some(op => op.value === actual)
        ? actual
        : preferido;
}

function pintarOpcionesDuracion(lista) {
    const duracionSelect = document.getElementById('pruebaDuracion');
    if (!duracionSelect || !Array.isArray(lista) || !lista.length) return;
    const actual = duracionSelect.value;
    duracionSelect.replaceChildren();
    lista.forEach(seg => {
        const opcion = document.createElement('option');
        opcion.value = String(seg);
        opcion.textContent = etiquetaDuracionPrueba(seg);
        duracionSelect.append(opcion);
    });
    duracionSelect.value = [...duracionSelect.options].some(op => op.value === actual)
        ? actual
        : String(lista[0]);
}

function aplicarModoPruebaLibre() {
    const grupoVolumen = document.getElementById('grupoVolumenOtPrueba');
    const ficha = document.getElementById('pruebaFichaDocumento');
    alternarBloquesModoPrueba(false);
    if (grupoVolumen) grupoVolumen.hidden = true;
    if (ficha) ficha.hidden = true;
    document.getElementById('pruebaRol')?.removeAttribute('disabled');
    pintarOpcionesVus(catalogoPruebas?.vusLibres || [10, 50, 100, 500, 1000], false);
    pintarOpcionesDuracion(catalogoPruebas?.duracionesLibres || [15, 30, 60]);
}

function pintarGuiaDocumentoCapacidad(meta, lote = null) {
    const guia = document.getElementById('pruebaGuiaDocumento');
    const texto = document.getElementById('pruebaGuiaDocumentoTexto');
    const lista = document.getElementById('pruebaGuiaDocumentoLista');
    if (!guia || !meta) return;

    guia.hidden = false;
    if (texto) {
        texto.textContent = meta.instruccionesEjecucion || meta.escenarioCarga || '';
    }
    if (!lista) return;
    lista.replaceChildren();

    if (meta.id === 'propuesta-1') {
        const vu = lote?.vus ?? document.getElementById('pruebaVus')?.value;
        lista.append(crearLiGuia(`Nivel actual: ${vu || '?'} cotizador(es) concurrente(s).`));
        lista.append(crearLiGuia('Duración: 10 minutos por escenario.'));
        lista.append(crearLiGuia('Ritmo: 1 cotización por minuto, aprobar y generar OT (pedidos distintos).'));
        lista.append(crearLiGuia('Rol k6: cotizador (forzado por el documento).'));
    } else if (meta.id === 'propuesta-2') {
        const vol = lote?.volumenOt ?? document.getElementById('pruebaVolumenOt')?.value;
        lista.append(crearLiGuia(`Conjunto OT: ${vol || '?'} órdenes de referencia en BD.`));
        lista.append(crearLiGuia('Duración: 10 minutos.'));
        lista.append(crearLiGuia('4 sesiones en paralelo (1 VU cada una):'));
        [
            'Cotizador — registra pedidos (generación de cotización).',
            'Diseñador — consulta y actualiza mano de obra.',
            'Maquinista — registra avance de impresión (estado OT).',
            'Administrador — gestión de usuarios y supervisión.'
        ].forEach(linea => lista.append(crearLiGuia(linea)));
    }
}

function crearLiGuia(texto) {
    const li = document.createElement('li');
    li.textContent = texto;
    return li;
}

function pintarLotesDocumento(meta) {
    const grupoLote = document.getElementById('grupoLoteDocumento');
    const selectLote = document.getElementById('pruebaLoteDocumento');
    const nota = document.getElementById('pruebaNotaLoteDocumento');
    if (!grupoLote || !selectLote) return;

    const lotes = meta?.lotesPrueba || [];
    if (!lotes.length) {
        grupoLote.hidden = true;
        return;
    }

    grupoLote.hidden = false;
    const valorPrevio = selectLote.value;
    selectLote.replaceChildren();
    lotes
        .sort((a, b) => (a.orden || 0) - (b.orden || 0))
        .forEach(lote => {
            const opcion = document.createElement('option');
            opcion.value = lote.id;
            opcion.textContent = lote.titulo;
            selectLote.append(opcion);
        });
    const defecto = lotes[0]?.id;
    selectLote.value = [...selectLote.options].some(op => op.value === valorPrevio)
        ? valorPrevio
        : defecto;
    aplicarLoteDocumento(selectLote.value);

    if (nota) {
        const loteActivo = lotes.find(item => item.id === selectLote.value);
        nota.textContent = loteActivo?.descripcion || meta.escenarioCarga || '';
    }
}

function aplicarLoteDocumento(loteId) {
    const propuestaId = document.getElementById('pruebaPropuestaCapacidad')?.value;
    const meta = obtenerPropuestaCapacidadUi(propuestaId);
    const lote = meta?.lotesPrueba?.find(item => item.id === loteId);
    if (!lote) return;

    const vusLista = meta.vusRecomendados?.length
        ? meta.vusRecomendados
        : [lote.vus].filter(Boolean);
    pintarOpcionesVus(vusLista, true);
    pintarOpcionesDuracion(meta.duracionesRecomendadas?.length ? meta.duracionesRecomendadas : [600]);

    const selectVus = document.getElementById('pruebaVus');
    if (selectVus && lote.vus != null) {
        if (![...selectVus.options].some(op => op.value === String(lote.vus))) {
            const extra = document.createElement('option');
            extra.value = String(lote.vus);
            extra.textContent = etiquetaVusPrueba(lote.vus, true);
            selectVus.append(extra);
        }
        selectVus.value = String(lote.vus);
    }

    const duracion = document.getElementById('pruebaDuracion');
    if (duracion && lote.duracionSegundos != null) {
        if (![...duracion.options].some(op => op.value === String(lote.duracionSegundos))) {
            const extra = document.createElement('option');
            extra.value = String(lote.duracionSegundos);
            extra.textContent = etiquetaDuracionPrueba(lote.duracionSegundos);
            duracion.append(extra);
        }
        duracion.value = String(lote.duracionSegundos);
    }

    const grupoVolumen = document.getElementById('grupoVolumenOtPrueba');
    const volumenOt = document.getElementById('pruebaVolumenOt');
    if (grupoVolumen && volumenOt && lote.volumenOt != null) {
        grupoVolumen.hidden = false;
        volumenOt.value = String(lote.volumenOt);
    } else if (grupoVolumen && meta?.volumenesOt?.length) {
        grupoVolumen.hidden = false;
    } else if (grupoVolumen) {
        grupoVolumen.hidden = true;
    }

    const nota = document.getElementById('pruebaNotaLoteDocumento');
    if (nota) nota.textContent = lote.descripcion || '';
    pintarGuiaDocumentoCapacidad(meta, lote);
    actualizarResumenDocumento(meta, lote);
    actualizarApisEscenario();
}

function aplicarModuloSegunRolPrueba() {
    const rol = document.getElementById('pruebaRol')?.value || 'administrador';
    const moduloSelect = document.getElementById('pruebaModulo');
    if (!moduloSelect || !catalogoPruebas) return;

    const propuestaActiva = document.getElementById('pruebaPropuestaCapacidad')?.value;
    if (propuestaActiva) return;

    const modulo = MODULO_POR_ROL_PRUEBA[rol] || 'sistema';
    if ([...moduloSelect.options].some(op => op.value === modulo)) {
        moduloSelect.value = modulo;
    }
    establecerEscenarioPrueba(modulo);
    actualizarApisEscenario();
}

function aplicarPropuestaCapacidadUI(propuestaId) {
    const meta = obtenerPropuestaCapacidadUi(propuestaId);
    const grupoVolumen = document.getElementById('grupoVolumenOtPrueba');
    const ficha = document.getElementById('pruebaFichaDocumento');

    if (!propuestaId || !meta) {
        aplicarModoPruebaLibre();
        return;
    }

    const moduloSelect = document.getElementById('pruebaModulo');
    if (moduloSelect && [...moduloSelect.options].some(op => op.value === meta.moduloId)) {
        moduloSelect.value = meta.moduloId;
    }
    establecerEscenarioPrueba(meta.moduloId, meta.escenarioId);
    const inputEscenario = document.getElementById('pruebaEscenario');
    if (inputEscenario && meta.escenarioId) {
        inputEscenario.value = meta.escenarioId;
    }

    const selectRol = document.getElementById('pruebaRol');
    if (selectRol && meta.rolDefecto) {
        if ([...selectRol.options].some(op => op.value === meta.rolDefecto)) {
            selectRol.value = meta.rolDefecto;
        }
    }

    pintarLotesDocumento(meta);

    if (grupoVolumen && !meta.lotesPrueba?.length) {
        grupoVolumen.hidden = !meta.volumenesOt?.length;
    }
    const volumenOt = document.getElementById('pruebaVolumenOt');
    if (volumenOt && meta.volumenOtDefecto) {
        volumenOt.value = String(meta.volumenOtDefecto);
    }

    alternarBloquesModoPrueba(true);
    pintarFichaPropuestaDocumento(meta);
    pintarGuiaDocumentoCapacidad(meta);
    document.getElementById('pruebaRol')?.setAttribute('disabled', 'disabled');
    actualizarApisEscenario();
}

function sincronizarFormularioPropuestaCapacidad() {
    const propuestaId = document.getElementById('pruebaPropuestaCapacidad')?.value;
    if (propuestaId) {
        aplicarPropuestaCapacidadUI(propuestaId);
        return;
    }
    aplicarModoPruebaLibre();
    const moduloSelect = document.getElementById('pruebaModulo');
    establecerEscenarioPrueba(moduloSelect?.value || 'cotizaciones');
    actualizarApisEscenario();
}

function pintarModulosPruebaSiVacios() {
    const moduloSelect = document.getElementById('pruebaModulo');
    if (!moduloSelect) return;
    const soloCargando =
        moduloSelect.options.length <= 1 &&
        (moduloSelect.options[0]?.disabled || moduloSelect.value === '');
    if (!soloCargando && moduloSelect.options.length > 0) return;
    moduloSelect.replaceChildren();
    MODULOS_PRUEBA_RESERVA.forEach(modulo => {
        const opcion = document.createElement('option');
        opcion.value = modulo.id;
        opcion.textContent = `${modulo.icono} ${modulo.titulo}`;
        moduloSelect.append(opcion);
    });
}

function obtenerParametrosEjecucionPrueba() {
    const propuestaCapacidadId =
        document.getElementById('pruebaPropuestaCapacidad')?.value || null;
    const meta = propuestaCapacidadId ? obtenerPropuestaCapacidadUi(propuestaCapacidadId) : null;
    const loteCapacidadId = propuestaCapacidadId
        ? document.getElementById('pruebaLoteDocumento')?.value || null
        : null;
    const lote = meta?.lotesPrueba?.find(item => item.id === loteCapacidadId) || null;

    let escenarioId = (document.getElementById('pruebaEscenario')?.value || '').trim();
    if (meta?.escenarioId) {
        escenarioId = meta.escenarioId;
        const inputEscenario = document.getElementById('pruebaEscenario');
        if (inputEscenario) inputEscenario.value = escenarioId;
    }

    let vus = Number(document.getElementById('pruebaVus')?.value);
    let duracionSegundos = Number(document.getElementById('pruebaDuracion')?.value);
    if (lote?.vus != null) vus = Number(lote.vus);
    if (lote?.duracionSegundos != null) duracionSegundos = Number(lote.duracionSegundos);

    let rolEjecutar = document.getElementById('pruebaRol')?.value || 'administrador';
    if (propuestaCapacidadId === 'propuesta-1') {
        rolEjecutar = 'cotizador';
    } else if (propuestaCapacidadId === 'propuesta-2') {
        rolEjecutar = meta?.rolDefecto || 'administrador';
    }

    let volumenOtPrueba = null;
    if (propuestaCapacidadId === 'propuesta-2') {
        const vol =
            lote?.volumenOt ??
            document.getElementById('pruebaVolumenOt')?.value ??
            meta?.volumenOtDefecto;
        volumenOtPrueba = vol != null ? Number(vol) || null : null;
    }

    return {
        escenarioId,
        vus,
        duracionSegundos,
        rolEjecutar,
        propuestaCapacidadId: propuestaCapacidadId || null,
        loteCapacidadId: propuestaCapacidadId ? loteCapacidadId : null,
        volumenOtPrueba
    };
}

function prepararPanelPruebasDocumentoInicial() {
    if (!catalogoPruebas) {
        catalogoPruebas = normalizarCatalogoPruebas({
            propuestasCapacidad: PROPUESTAS_CAPACIDAD_RESERVA,
            modulos: MODULOS_PRUEBA_RESERVA,
            escenarios: ESCENARIOS_PRUEBA_RESERVA
        });
    }
    pintarModulosPruebaSiVacios();
    const selectPropuesta = document.getElementById('pruebaPropuestaCapacidad');
    if (selectPropuesta && !selectPropuesta.value) {
        selectPropuesta.value = 'propuesta-1';
    }
    sincronizarFormularioPropuestaCapacidad();
}

function pintarFichaPropuestaDocumento(meta) {
    const ficha = document.getElementById('pruebaFichaDocumento');
    const func = document.getElementById('pruebaFichaFuncionalidad');
    const esc = document.getElementById('pruebaFichaEscenario');
    const met = document.getElementById('pruebaFichaMetricas');
    const ries = document.getElementById('pruebaFichaRiesgos');
    if (!ficha || !meta) return;

    ficha.hidden = false;
    if (func) {
        func.textContent = `Funcionalidad crítica: ${meta.funcionalidadCritica || ''}`;
    }
    if (esc) {
        const vus = document.getElementById('pruebaVus')?.value;
        const dur = document.getElementById('pruebaDuracion')?.value;
        esc.textContent =
            `Escenario de carga (documento): ${meta.escenarioCarga || ''} ` +
            `Valores actuales en panel: ${vus || '?'} VU, ${etiquetaDuracionPrueba(dur)}.`;
    }
    if (met) {
        met.textContent = `Métricas a registrar en el informe: ${meta.metricasSeleccionadas || ''}`;
    }
    if (ries) {
        ries.textContent = `Riesgos: ${meta.limitacionesRiesgos || ''}`;
    }
}

function escenariosDelModulo(moduloId) {
    if (!catalogoPruebas?.escenarios) return [];
    if (!moduloId) return catalogoPruebas.escenarios;
    const filtrados = catalogoPruebas.escenarios.filter(item => item.modulo === moduloId);
    return filtrados.length ? filtrados : catalogoPruebas.escenarios;
}

function etiquetaTipoEscenario(escenario) {
    if (escenario.creaDatos) return 'Crea datos en BD';
    if (escenario.tipo === 'escritura') return 'Escritura (estrés)';
    if (escenario.tipo === 'estres') return 'Estrés máximo';
    if (escenario.tipo === 'completo') return 'Lectura + escritura';
    return 'Solo lectura';
}

function escenarioIdParaModulo(moduloId, preferido = '') {
    const lista = escenariosDelModulo(moduloId);
    if (!lista.length) return '';
    if (preferido && lista.some(item => item.id === preferido)) {
        return preferido;
    }
    const input = document.getElementById('pruebaEscenario');
    const anterior = input?.value || '';
    if (anterior && lista.some(item => item.id === anterior)) {
        return anterior;
    }
    const defecto = ESCENARIO_DEFECTO_POR_MODULO[moduloId];
    if (defecto && lista.some(item => item.id === defecto)) {
        return defecto;
    }
    return lista[0].id;
}

function establecerEscenarioPrueba(moduloId, escenarioPreferido = '') {
    const input = document.getElementById('pruebaEscenario');
    if (!input) return;
    input.value = escenarioIdParaModulo(moduloId, escenarioPreferido);
}

function seleccionarAtajoPrueba(moduloId, escenarioId) {
    const moduloSelect = document.getElementById('pruebaModulo');
    if (!moduloSelect || !catalogoPruebas) return;

    if ([...moduloSelect.options].some(op => op.value === moduloId)) {
        moduloSelect.value = moduloId;
    }
    establecerEscenarioPrueba(moduloId, escenarioId);
    actualizarApisEscenario();
}

function actualizarDetalleRolPrueba() {
    const selectRol = document.getElementById('pruebaRol');
    const resumen = document.getElementById('pruebaDetalleRolResumen');
    const permisos = document.getElementById('pruebaDetalleRolPermisos');
    const cuenta = document.getElementById('pruebaDetalleRolCuenta');
    const advertencia = document.getElementById('pruebaDetalleRolAdvertencia');
    if (!selectRol || !catalogoPruebas?.rolesEjecucion?.length) return;

    const rolId = selectRol.value || 'administrador';
    const rolMeta = catalogoPruebas.rolesEjecucion.find(item => item.id === rolId);
    if (!rolMeta) {
        if (resumen) resumen.textContent = '';
        if (permisos) permisos.textContent = '';
        if (cuenta) cuenta.textContent = '';
        if (advertencia) {
            advertencia.hidden = true;
            advertencia.textContent = '';
        }
        return;
    }

    if (resumen) {
        resumen.textContent =
            `Rol simulado: ${rolMeta.etiqueta}. ${rolMeta.resumen}`;
    }
    if (permisos) {
        permisos.textContent = `Permisos en esta prueba: ${rolMeta.permisos}`;
    }
    if (cuenta) {
        cuenta.textContent =
            `La carga k6/Node usará la sesión del usuario de prueba «${rolMeta.usuario}» ` +
            '(configurable en .env con PRUEBA_*_USUARIO / PRUEBA_*_PASSWORD). ' +
            'Tu sesión web sigue siendo administrador.';
    }
    if (advertencia) {
        if (rolMeta.advertencias) {
            advertencia.hidden = false;
            advertencia.textContent = rolMeta.advertencias;
        } else {
            advertencia.hidden = true;
            advertencia.textContent = '';
        }
    }
}

function actualizarApisEscenario() {
    const inputEscenario = document.getElementById('pruebaEscenario');
    const nota = document.getElementById('pruebaApisEscenario');
    const titulo = document.getElementById('pruebaEscenarioTitulo');
    const descripcion = document.getElementById('pruebaEscenarioDescripcion');
    const menu = document.getElementById('pruebaEscenarioMenu');
    const chips = document.getElementById('pruebaEscenarioApis');
    if (!inputEscenario || !catalogoPruebas) return;
    const escenarioId = inputEscenario.value;
    const escenario = catalogoPruebas.escenarios.find(item => item.id === escenarioId);
    if (!escenario || !escenarioId) {
        if (titulo) titulo.textContent = 'Selecciona un módulo o un atajo.';
        if (descripcion) descripcion.textContent =
            'Elige el módulo o un atajo (Cotizador, OT, Flujo completo). Las APIs del flujo aparecen abajo.';
        if (menu) menu.textContent = '';
        if (chips) chips.replaceChildren();
        if (nota) nota.textContent = '';
        return;
    }
    const modulo = catalogoPruebas.modulos?.find(m => m.id === escenario.modulo);
    const umbrales = catalogoPruebas.umbrales || {};
    const usuarios = document.getElementById('pruebaVus')?.value || '?';
    const duracion = document.getElementById('pruebaDuracion')?.value || '?';

    if (titulo) titulo.textContent = escenario.nombre;
    if (descripcion) descripcion.textContent = escenario.descripcion || '';
    if (menu) {
        menu.textContent = modulo
            ? `${modulo.icono} Menú: ${modulo.titulo} › ${escenario.menuEtiqueta || '—'} · ${etiquetaTipoEscenario(escenario)}`
            : '';
    }
    if (chips) {
        chips.replaceChildren();
        (escenario.apis || []).forEach(api => {
            const span = document.createElement('span');
            span.className = 'chip-api-prueba';
            if (/^(POST|PATCH|PUT|DELETE)/.test(api)) span.classList.add('escritura');
            span.textContent = api;
            chips.append(span);
        });
    }
    if (nota) {
        const propuestaId = document.getElementById('pruebaPropuestaCapacidad')?.value;
        const meta = obtenerPropuestaCapacidadUi(propuestaId);
        if (propuestaId === 'propuesta-1' && meta) {
            nota.textContent =
                `Documento propuesta 1: ${usuarios} cotizador(es), ${etiquetaDuracionPrueba(duracion)}. ` +
                '1 cotización/min, aprobar y OT. PASS si error ≤ ' +
                `${umbrales.errorMaxPorcentaje ?? 1}% y p95 ≤ ${umbrales.p95MaxMs ?? 3000} ms.`;
        } else if (propuestaId === 'propuesta-2' && meta) {
            const vol = document.getElementById('pruebaVolumenOt')?.value || meta.volumenOtDefecto;
            nota.textContent =
                `Documento propuesta 2: ${vol} OT de referencia · ${etiquetaDuracionPrueba(duracion)} · ` +
                '4 sesiones paralelas (1 VU por rol: cotizador, diseñador, maquinista, administrador). PASS si error ≤ ' +
                `${umbrales.errorMaxPorcentaje ?? 1}% y p95 ≤ ${umbrales.p95MaxMs ?? 3000} ms.`;
        } else {
            const rolId = document.getElementById('pruebaRol')?.value || 'administrador';
            const rolEtiqueta =
                catalogoPruebas.rolesEjecucion?.find(item => item.id === rolId)?.etiqueta || 'Administrador';
            const moduloActual = escenario.modulo;
            const esFlujoSistema = moduloActual === 'sistema';
            let detalleRol =
                `Simula ${usuarios} usuarios a la vez durante ${etiquetaDuracionPrueba(duracion)} como ${rolEtiqueta}.`;
            if (rolId === 'administrador' && esFlujoSistema) {
                detalleRol =
                    `Administrador: ${usuarios} VU por rol (cotizador, diseñador y maquinista) en paralelo, ` +
                    `${etiquetaDuracionPrueba(duracion)}.`;
            } else if (rolId !== 'administrador') {
                detalleRol +=
                    ` Solo el módulo de ${rolEtiqueta.toLowerCase()} (el escenario se ajusta si no coincide).`;
            }
            nota.textContent =
                `${detalleRol} PASS si error ≤ ${umbrales.errorMaxPorcentaje ?? 1}% ` +
                `y p95 ≤ ${umbrales.p95MaxMs ?? 3000} ms.`;
        }
    }
    actualizarDetalleRolPrueba();
}

function cambiarModuloPrueba() {
    const moduloSelect = document.getElementById('pruebaModulo');
    if (!moduloSelect) return;
    establecerEscenarioPrueba(moduloSelect.value);
    actualizarApisEscenario();
}

async function cargarCatalogoPruebas() {
    const respuesta = await fetchSeguro('/api/procesos/pruebas');
    const datos = await respuesta.json();
    if (!respuesta.ok) {
        throw new Error(datos.error || 'No se pudo abrir el panel de pruebas');
    }

    catalogoPruebas = normalizarCatalogoPruebas(datos);
    const selectRol = document.getElementById('pruebaRol');
    const rolesCatalogo = catalogoPruebas.rolesEjecucion;
    if (selectRol && Array.isArray(rolesCatalogo) && rolesCatalogo.length > 0) {
        const valorPrevio = selectRol.value || 'administrador';
        selectRol.replaceChildren();
        rolesCatalogo.forEach(rol => {
            const opcion = document.createElement('option');
            opcion.value = rol.id;
            opcion.textContent = rol.etiqueta;
            selectRol.append(opcion);
        });
        const defecto =
            catalogoPruebas.rolEjecucionPorDefecto || 'administrador';
        const valorFinal = [...selectRol.options].some(op => op.value === valorPrevio)
            ? valorPrevio
            : defecto;
        selectRol.value = valorFinal;
        if (!selectRol.value && selectRol.options.length) {
            selectRol.selectedIndex = 0;
        }
    }
    const moduloSelect = document.getElementById('pruebaModulo');
    const selectVus = document.getElementById('pruebaVus');
    const estadoK6 = document.getElementById('pruebaEstadoK6');
    const moduloPrevio = moduloSelect?.value;
    if (moduloSelect && Array.isArray(catalogoPruebas.modulos)) {
        moduloSelect.replaceChildren();
        catalogoPruebas.modulos.forEach(modulo => {
            const opcion = document.createElement('option');
            opcion.value = modulo.id;
            opcion.textContent = `${modulo.icono} ${modulo.titulo}`;
            moduloSelect.append(opcion);
        });
        const modulosIds = catalogoPruebas.modulos.map(m => m.id);
        if (moduloPrevio && modulosIds.includes(moduloPrevio)) {
            moduloSelect.value = moduloPrevio;
        } else {
            moduloSelect.value = modulosIds[0];
        }
    }
    estadoK6.textContent = datos.k6?.ok
        ? `k6 detectado: ${datos.k6.version}. Para 500/1000 usuarios se usa k6.`
        : 'k6 no está instalado. Node interno admite hasta 100 usuarios; para 500/1000 instala k6.';
    pintarEstadoPrueba(catalogoPruebas.estado || datos.estado);

    const selectPropuesta = document.getElementById('pruebaPropuestaCapacidad');
    if (selectPropuesta && Array.isArray(catalogoPruebas.propuestasCapacidad)) {
        const valorPrevio = selectPropuesta.value || 'propuesta-1';
        selectPropuesta.replaceChildren();
        const libre = document.createElement('option');
        libre.value = '';
        libre.textContent = 'Prueba libre (sin ficha del documento)';
        selectPropuesta.append(libre);
        catalogoPruebas.propuestasCapacidad.forEach(prop => {
            const opcion = document.createElement('option');
            opcion.value = prop.id;
            opcion.textContent = prop.titulo;
            selectPropuesta.append(opcion);
        });
        const existePrevio = [...selectPropuesta.options].some(op => op.value === valorPrevio);
        selectPropuesta.value = existePrevio ? valorPrevio : (propuestaIdDefecto(selectPropuesta));
    }
    if (document.getElementById('pruebaDuracion') && Array.isArray(datos.duraciones)) {
        const duracionSelect = document.getElementById('pruebaDuracion');
        const actualDur = duracionSelect.value;
        duracionSelect.replaceChildren();
        datos.duraciones.forEach(seg => {
            const opcion = document.createElement('option');
            opcion.value = String(seg);
            opcion.textContent = etiquetaDuracionPrueba(seg);
            duracionSelect.append(opcion);
        });
        if ([...duracionSelect.options].some(op => op.value === actualDur)) {
            duracionSelect.value = actualDur;
        }
    }

    if (!(catalogoPruebas.escenarios?.length)) {
        mostrarNotificacion(
            'No llegaron escenarios de prueba. Reinicia el servidor Node para cargar el catálogo nuevo.',
            { tipo: 'error', titulo: 'Panel de pruebas' }
        );
    }

    sincronizarFormularioPropuestaCapacidad();
}

function propuestaIdDefecto(selectPropuesta) {
    if ([...selectPropuesta.options].some(op => op.value === 'propuesta-1')) {
        return 'propuesta-1';
    }
    return selectPropuesta.options[0]?.value || '';
}

async function consultarEstadoPrueba() {
    const respuesta = await fetchSeguro('/api/procesos/pruebas/estado');
    const datos = await respuesta.json();
    if (!respuesta.ok) return;
    pintarEstadoPrueba(datos);
    if (datos.estado === 'corriendo') {
        cargarMapaApis();
    } else {
        detenerRelojPrueba();
        cargarMapaApis();
        if (pruebaEnEstadoFinal(datos)) {
            void notificarPruebaTerminada(datos);
        }
    }
}

async function abrirPanelPruebas() {
    const panel = document.getElementById('panelPruebasCarga');
    const barra = document.getElementById('barraPruebaMinimizada');
    if (!panel) return;
    prepararPanelPruebasDocumentoInicial();
    if (barra) barra.hidden = true;
    panel.hidden = false;
    try {
        await cargarCatalogoPruebas();
    } catch (error) {
        prepararPanelPruebasDocumentoInicial();
        mostrarNotificacion(
            `${error.message} Se muestra el formulario del documento en modo local; reinicia el servidor Node para ejecutar k6.`,
            { tipo: 'advertencia', titulo: 'Panel de pruebas' }
        );
    }
}

function cerrarPanelPruebas() {
    document.getElementById('panelPruebasCarga').hidden = true;
}

async function cancelarPruebaDesdePanel() {
    try {
        const respuesta = await fetchSeguro('/api/procesos/pruebas/cancelar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}'
        });
        const datos = await respuesta.json();
        if (!respuesta.ok) {
            throw new Error(datos.error || 'No se pudo cancelar');
        }
        pintarEstadoPrueba(datos);
    } catch (error) {
        mostrarNotificacion(error.message, {
            tipo: 'error',
            titulo: 'No se pudo cancelar'
        });
    }
}

document.getElementById('btnAbrirPanelPruebas')?.addEventListener('click', () => {
    abrirPanelPruebas();
});

document.getElementById('btnCerrarPanelPruebas')?.addEventListener('click', () => {
    cerrarPanelPruebas();
});

document.getElementById('btnMinimizarPanelPruebas')?.addEventListener('click', () => {
    minimizarPanelPruebas();
});

document.getElementById('btnExpandirPanelPruebas')?.addEventListener('click', () => {
    expandirPanelPruebas();
});

document.querySelector('.atajos-prueba-capacidad')?.addEventListener('click', evento => {
    const boton = evento.target.closest('.btn-atajo-prueba');
    if (!boton) return;
    const selectPropuesta = document.getElementById('pruebaPropuestaCapacidad');
    if (selectPropuesta) selectPropuesta.value = '';
    aplicarPropuestaCapacidadUI(null);
    seleccionarAtajoPrueba(boton.dataset.atajoModulo, boton.dataset.atajoEscenario);
});

document.getElementById('pruebaModulo')?.addEventListener('change', cambiarModuloPrueba);
document.getElementById('pruebaPropuestaCapacidad')?.addEventListener('change', evento => {
    const id = evento.target.value;
    if (id) {
        aplicarPropuestaCapacidadUI(id);
    } else {
        aplicarPropuestaCapacidadUI(null);
        actualizarApisEscenario();
    }
});
document.getElementById('pruebaVus')?.addEventListener('change', () => {
    const propuestaId = document.getElementById('pruebaPropuestaCapacidad')?.value;
    if (propuestaId) {
        pintarFichaPropuestaDocumento(obtenerPropuestaCapacidadUi(propuestaId));
    }
    actualizarApisEscenario();
});
document.getElementById('pruebaDuracion')?.addEventListener('change', () => {
    const propuestaId = document.getElementById('pruebaPropuestaCapacidad')?.value;
    if (propuestaId) {
        pintarFichaPropuestaDocumento(obtenerPropuestaCapacidadUi(propuestaId));
    }
    actualizarApisEscenario();
});
document.getElementById('pruebaRol')?.addEventListener('change', () => {
    aplicarModuloSegunRolPrueba();
    actualizarApisEscenario();
});
document.getElementById('pruebaLoteDocumento')?.addEventListener('change', evento => {
    aplicarLoteDocumento(evento.target.value);
});

document.getElementById('btnCorrerPrueba')?.addEventListener('click', async () => {
    const btn = document.getElementById('btnCorrerPrueba');
    btn.disabled = true;
    try {
        const params = obtenerParametrosEjecucionPrueba();
        if (!params.escenarioId) {
            throw new Error(
                params.propuestaCapacidadId
                    ? 'No se pudo resolver el flujo del documento. Cierra el panel, recarga con Ctrl+F5 y vuelve a abrirlo.'
                    : 'Elige un módulo o un atajo (Cotizador, OT, Flujo completo).'
            );
        }
        const respuesta = await fetchSeguro('/api/procesos/pruebas/ejecutar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                escenarioId: params.escenarioId,
                vus: params.vus,
                duracionSegundos: params.duracionSegundos,
                motor: document.getElementById('pruebaMotor').value,
                ventanaConsola: Boolean(
                    document.getElementById('pruebaVentanaConsola')?.checked
                ),
                rolEjecutar: params.rolEjecutar,
                propuestaCapacidadId: params.propuestaCapacidadId,
                loteCapacidadId: params.loteCapacidadId,
                volumenOtPrueba: params.volumenOtPrueba
            })
        });
        const datos = await respuesta.json();
        if (!respuesta.ok) {
            const detalle = datos.error || 'No se pudo iniciar la prueba';
            if (detalle === 'Escenario no válido.') {
                throw new Error(
                    'El servidor no reconoce el escenario del documento. Detén y vuelve a iniciar el servidor Node ' +
                    '(código actual con Propuesta 1/2), luego Ctrl+F5 en el navegador.'
                );
            }
            throw new Error(detalle);
        }
        claveNotificacionPruebaTerminada = null;
        metricasUltimaPruebaCulminada = null;
        barraPruebaMinimizadaDescartada = false;
        pintarEstadoPrueba(datos);
        detenerRelojPrueba();
        relojPruebaCarga = setInterval(consultarEstadoPrueba, 1000);
        minimizarPanelPruebas();
        const ventanaK6 = document.getElementById('pruebaVentanaConsola')?.checked;
        const motorPrueba = datos.motor || document.getElementById('pruebaMotor')?.value;
        let textoProgreso =
            'Prueba en curso. Abajo a la derecha verás la barra de progreso.';
        if (ventanaK6 && motorPrueba === 'k6') {
            textoProgreso =
                'Prueba en curso con k6. Debería abrirse una ventana de PowerShell con la salida en vivo. ' +
                'Si no aparece, revisa que k6 esté en PATH y reinicia el servidor Node.';
        } else if (ventanaK6 && motorPrueba === 'node') {
            textoProgreso =
                'Prueba en curso con el motor Node interno (no hay ventana PowerShell). ' +
                'Para ver k6 en vivo, instala k6 y elige motor «k6» o «Automático» con k6 detectado.';
        }
        mostrarNotificacion(textoProgreso, {
            tipo: 'exito',
            titulo: 'Procesando test'
        });
    } catch (error) {
        btn.disabled = false;
        mostrarNotificacion(error.message, {
            tipo: 'error',
            titulo: 'No se pudo correr el test'
        });
    }
});

document.getElementById('btnCancelarPrueba')?.addEventListener('click', () => {
    cancelarPruebaDesdePanel();
});

document.getElementById('btnExportarInformePrueba')?.addEventListener('click', async () => {
    try {
        await exportarInformePruebaGerencia();
    } catch (error) {
        mostrarNotificacion(error.message, { tipo: 'error', titulo: 'Exportar informe' });
    }
});

document.getElementById('btnDescargarInformeMini')?.addEventListener('click', async () => {
    try {
        await exportarInformePruebaGerencia();
    } catch (error) {
        mostrarNotificacion(error.message, { tipo: 'error', titulo: 'Descargar informe' });
    }
});

document.getElementById('btnExportarInformeGerencia')?.addEventListener('click', async () => {
    try {
        await exportarInformePruebaGerencia();
    } catch (error) {
        mostrarNotificacion(error.message, { tipo: 'error', titulo: 'Exportar informe' });
    }
});

document.getElementById('btnCancelarPruebaMini')?.addEventListener('click', () => {
    cancelarPruebaDesdePanel();
});

document.getElementById('btnCerrarBarraPrueba')?.addEventListener('click', () => {
    cerrarBarraPruebaMinimizada();
});

document.querySelectorAll('.pestana-procesos').forEach(pestana => {
    pestana.addEventListener('click', () => {
        mostrarPestanaProcesos(pestana.dataset.panel);
    });
});

document.querySelector('.pestanas-procesos')?.addEventListener('keydown', evento => {
    if (evento.key !== 'ArrowRight' && evento.key !== 'ArrowLeft') return;
    if (!evento.target.classList.contains('pestana-procesos')) return;

    const pestanas = [...document.querySelectorAll('.pestana-procesos')];
    const indice = pestanas.indexOf(evento.target);
    if (indice < 0) return;

    const siguiente = evento.key === 'ArrowRight'
        ? pestanas[(indice + 1) % pestanas.length]
        : pestanas[(indice - 1 + pestanas.length) % pestanas.length];

    mostrarPestanaProcesos(siguiente.dataset.panel);
    siguiente.focus();
    evento.preventDefault();
});

function mostrarVista(vista) {
    if (vista === 'dashboard-cotizador' && rolUsuario !== 'cotizador') return;

    sessionStorage.setItem(
        'vistaActual',
        vista
    );

    menuItems.forEach(item => {

    item.classList.remove('active');

    if (item.dataset.view === vista) {
        item.classList.add('active');
    }

});

    vistaDashboard?.classList.add('view-hidden');
    vistaDashboardCotizador.classList.add('view-hidden');
    vistaCotizaciones?.classList.add('view-hidden');
    vistaNuevaCotizacion?.classList.add('view-hidden');
    vistaDetalleCotizacion?.classList.add('view-hidden');
    vistaCotizarManoObra?.classList.add('view-hidden');
    vistaDetalleCotizacionDiseno?.classList.add('view-hidden');
    vistaCotizacionesDiseno?.classList.add('view-hidden');
    vistaCotizacionesAprobacion?.classList.add('view-hidden');
    vistaUsuarios?.classList.add('view-hidden');
    vistaClientes?.classList.add('view-hidden');
    vistaNuevoCliente?.classList.add('view-hidden');
    vistaOrdenes?.classList.add('view-hidden');
    vistaDetalleOT?.classList.add('view-hidden');
    vistaOrdenesRevision?.classList.add('view-hidden');
    vistaOrdenesHistorial?.classList.add('view-hidden');
    vistaHistorialDisenador?.classList.add('view-hidden');
    vistaHistorialMaquinista?.classList.add('view-hidden');

    vistaHistorialAprobadas?.classList.add('view-hidden');
    vistaHistorialRechazadas?.classList.add('view-hidden');
    document.getElementById('view-procesos-sistema')?.classList.add('view-hidden'); // nicole estubo aqui


    if (vista === 'dashboard') {

        vistaDashboard.classList.remove('view-hidden');

        pageTitle.textContent =
            'Dashboard';

        pageDescription.textContent =
            'Gestión y seguimiento de órdenes de trabajo';

        cargarDashboard();

    }

    if (vista === 'dashboard-cotizador') {
        vistaDashboardCotizador.classList.remove('view-hidden');
        pageTitle.textContent = 'Dashboard';
        pageDescription.textContent = 'Indicadores de órdenes de trabajo · Solo lectura';
        cargarResumenOTCotizador();
    }

    if (vista === 'cotizaciones') {

        vistaCotizaciones.classList.remove('view-hidden');

        pageTitle.textContent =
            'Cotizaciones';

        pageDescription.textContent =
            'Gestión de cotizaciones registradas';

        cargarCotizaciones();

    }

    if (vista === 'usuarios') {
        vistaUsuarios?.classList.remove('view-hidden');
        pageTitle.textContent = 'Administración de usuarios';
        pageDescription.textContent = 'Creación y estado de las cuentas del sistema';
        cargarUsuarios();
    }

    // nicole estubo aqui
    if (vista !== 'procesos-sistema') {
        detenerMapaApis();
    }

    if (vista === 'procesos-sistema') {
        document.getElementById('view-procesos-sistema')?.classList.remove('view-hidden');
        pageTitle.textContent = 'Gestión de Procesos del sistema';
        pageDescription.textContent = 'Monitoreo 12.2 en web: recolección, reglas Info/Warning/Error, prueba y evidencia';
        iniciarMapaApis();
    }

    if (vista === 'nueva-cotizacion') {

            cargarClientesParaCotizacion();
            cargarTarifasCotizacion();

            vistaNuevaCotizacion.classList.remove(
                'view-hidden'
            );

            pageTitle.textContent =
                'Nueva cotización';

            pageDescription.textContent =
                'Registrar una nueva solicitud de cotización';

    }

    if (vista === 'detalle-cotizacion') {

        vistaDetalleCotizacion?.classList.remove(
            'view-hidden'
        );

        pageTitle.textContent =
            'Detalle de cotización';

        pageDescription.textContent =
            'Información completa de la cotización';
    }

    if (vista === 'clientes') {

        vistaClientes.classList.remove('view-hidden');

        pageTitle.textContent =
            'Clientes';

        pageDescription.textContent =
            'Gestión de clientes registrados';

        cargarClientes();

    }

    if (vista === 'nuevo-cliente') {
    vistaNuevoCliente?.classList.remove('view-hidden');

    pageTitle.textContent =
        'Nuevo cliente';

    pageDescription.textContent =
        'Registrar un nuevo cliente';
    }

    if (vista === 'ordenes' ||
    vista === 'ordenes-activas'
) {

    vistaOrdenes.classList.remove('view-hidden');

    pageTitle.textContent =
        'Órdenes de Trabajo Activas';

    pageDescription.textContent =
        'Órdenes que se encuentran actualmente en proceso';

    cargarOrdenes();

    }

    if (vista === 'ordenes-revision') {

    vistaOrdenesRevision?.classList.remove(
        'view-hidden'
    );

    pageTitle.textContent =
        'Órdenes de Trabajo En Revisión';

    pageDescription.textContent =
        'Órdenes pendientes de decisión por el Cotizador';

    cargarOrdenesRevision();

    }

    if (vista === 'ordenes-historial') {

    vistaOrdenesHistorial?.classList.remove(
        'view-hidden'
    );

    pageTitle.textContent =
        'Historial de Órdenes de Trabajo';

    pageDescription.textContent =
        'Órdenes de trabajo finalizadas y entregadas';

    cargarOrdenesHistorial();

    }

    if (vista === 'ordenes-historial-disenador') {

    vistaHistorialDisenador?.classList.remove(
        'view-hidden'
    );

    pageTitle.textContent =
        'Historial de mis trabajos';

    pageDescription.textContent =
        'Órdenes de trabajo finalizadas y entregadas en las que has participado';

    cargarHistorialDisenador();

    }

    if (vista ==='ordenes-historial-maquinista') {

        vistaHistorialMaquinista?.classList.remove(
            'view-hidden'
        );

        pageTitle.textContent =
            'Historial de mis trabajos';

        pageDescription.textContent =
            'Órdenes de trabajo finalizadas y entregadas en las que has participado';

        cargarHistorialMaquinista();

    }

    if (vista === 'cotizar-mano-obra') {

        vistaCotizarManoObra.classList.remove('view-hidden');

        pageTitle.textContent =
            'Cotizar mano de obra';

        pageDescription.textContent =
            'Evaluación de mano de obra de diseño';

        cargarCotizacionesDiseno();
    }

    if (vista === 'cotizaciones-diseno') {

        vistaCotizacionesDiseno.classList.remove(
            'view-hidden'
        );

        pageTitle.textContent =
            'Pendientes de diseñador';

        pageDescription.textContent =
            'Cotizaciones pendientes de evaluación de diseño';

        cargarCotizacionesPendientesDisenador();

    }

    if (vista === 'cotizaciones-aprobacion') {

        vistaCotizacionesAprobacion.classList.remove(
            'view-hidden'
        );

        pageTitle.textContent =
            'Pendientes de aprobación';

        pageDescription.textContent =
            'Cotizaciones pendientes de aprobación del cliente';

        cargarCotizacionesPendientesAprobacion();

    }

    if (vista === 'historial-aprobadas') {

        vistaHistorialAprobadas?.classList.remove(
            'view-hidden'
        );

        pageTitle.textContent =
            'Cotizaciones aprobadas';

        pageDescription.textContent =
            'Historial de cotizaciones aprobadas';

        cargarHistorialAprobadas();
    }

    if (vista === 'historial-rechazadas') {

        vistaHistorialRechazadas?.classList.remove(
            'view-hidden'
        );

        pageTitle.textContent =
            'Cotizaciones rechazadas';

        pageDescription.textContent =
            'Historial de cotizaciones rechazadas';

        cargarHistorialRechazadas();
    }

    if (vista === 'detalle-ot') {

        vistaDetalleOT.classList.remove('view-hidden');

        pageTitle.textContent =
            'Detalle de OT';

        pageDescription.textContent =
            'Información y seguimiento de la orden de trabajo';

    }


}
    async function cargarHistorialDisenador() {

    const tabla =
        document.getElementById(
            'tablaOTHistorialDisenador'
        );

    if (!tabla) {
        return;
    }

    tabla.innerHTML = `
        <tr>
            <td colspan="5">
                Cargando historial...
            </td>
        </tr>
    `;

    try {

        const respuesta =
            await fetchSeguro(
                '/api/ordenes-trabajo/historial-disenador'
            );

        const datos =
            await respuesta.json();

        if (!respuesta.ok) {

            throw new Error(
                datos.error ||
                'Error al obtener historial'
            );

        }

        const ordenes =
            datos.ordenes || [];

        tabla.innerHTML = '';

        if (ordenes.length === 0) {

            tabla.innerHTML = `
                <tr>
                    <td colspan="5">
                        No tienes trabajos finalizados o entregados registrados.
                    </td>
                </tr>
            `;

            return;
        }

        ordenes.forEach(ot => {

            const fila =
                document.createElement('tr');

            fila.innerHTML = `
                <td>
                    <strong>
                        ${ot.codigo_ot}
                    </strong>
                </td>

                <td>
                    ${ot.codigo_cotizacion}
                </td>

                <td>
                    ${ot.fecha_requerida}
                </td>

                <td>
                    ${ot.hora_requerida}
                </td>

                <td>
                    <button
                        type="button"
                        class="secondary-button"
                        onclick="verOT(${ot.id_ot})">
                        Ver OT
                    </button>
                </td>
            `;

            tabla.appendChild(fila);

        });

    } catch (error) {

        console.error(
            'Error cargando historial del diseñador:',
            error
        );

        tabla.innerHTML = `
            <tr>
                <td colspan="5">
                    Error al cargar el historial.
                </td>
            </tr>
        `;

    }
}

    async function cargarHistorialMaquinista() {

    const tabla =
        document.getElementById(
            'tablaOTHistorialMaquinista'
        );

    if (!tabla) {
        return;
    }

    tabla.innerHTML = `
        <tr>
            <td colspan="5">
                Cargando historial...
            </td>
        </tr>
    `;

    try {

        const respuesta =
            await fetchSeguro(
                '/api/ordenes-trabajo/historial-maquinista'
            );

        const datos =
            await respuesta.json();

        if (!respuesta.ok) {
            throw new Error(
                datos.error ||
                'Error al obtener historial'
            );
        }

        const ordenes =
            datos.ordenes || [];

        tabla.innerHTML = '';

        if (ordenes.length === 0) {

            tabla.innerHTML = `
                <tr>
                    <td colspan="5">
                        No tienes trabajos finalizados o entregados registrados.
                    </td>
                </tr>
            `;

            return;
        }

        ordenes.forEach(ot => {

            const fila =
                document.createElement('tr');

            fila.innerHTML = `
                <td>
                    <strong>
                        ${ot.codigo_ot}
                    </strong>
                </td>

                <td>
                    ${ot.codigo_cotizacion}
                </td>

                <td>
                    ${ot.fecha_requerida}
                </td>

                <td>
                    ${ot.hora_requerida}
                </td>

                <td>
                    <button
                        type="button"
                        class="secondary-button"
                        onclick="verOT(${ot.id_ot})">
                        Ver OT
                    </button>
                </td>
            `;

            tabla.appendChild(fila);

        });

    } catch (error) {

        console.error(
            'Error cargando historial del maquinista:',
            error
        );

        tabla.innerHTML = `
            <tr>
                <td colspan="5">
                    Error al cargar el historial.
                </td>
            </tr>
        `;

    }
}

// ==========================================
// CARGAR HISTORIAL DE ÓRDENES
// ==========================================

async function cargarOrdenesHistorial(pagina = 1) {

    const tabla =
        document.getElementById(
            'tablaOTHistorial'
        );

    const paginacion =
        document.getElementById(
            'paginacionOTHistorial'
        );

    if (!tabla) {
        return;
    }

    tabla.innerHTML = `
        <tr>
            <td colspan="7">
                Cargando historial...
            </td>
        </tr>
    `;

    try {

        const filtroCotizacion =
    document.getElementById(
        'filtroCotizacionHistorial'
    );

        const filtroOT =
            document.getElementById(
                'filtroOTHistorial'
            );

        const numeroCotizacion =
            filtroCotizacion?.value || '';

        const numeroOT =
            filtroOT?.value || '';

        const parametros =
            new URLSearchParams();

        parametros.set(
            'pagina',
            pagina
        );

        parametros.set('historial', 'true');

        if (numeroCotizacion) {

            parametros.set(
                'codigo_cotizacion',
                numeroCotizacion
            );

        }

        if (numeroOT) {

            parametros.set(
                'codigo_ot',
                numeroOT
            );

        }

        const respuesta =
            await fetchSeguro(
                `/api/ordenes-trabajo?${parametros.toString()}`
            );

        const datos =
            await respuesta.json();

        if (!respuesta.ok) {
            throw new Error(
                datos.error ||
                'Error al obtener historial'
            );
        }

        const ordenes =
            datos.ordenes || [];

        tabla.innerHTML = '';

        if (ordenes.length === 0) {

            tabla.innerHTML = `
                <tr>
                    <td colspan="7">
                        No hay órdenes de trabajo finalizadas o entregadas.
                    </td>
                </tr>
            `;

            if (paginacion) {
                paginacion.innerHTML = '';
            }

            return;
        }

        ordenes.forEach(ot => {

            const fila =
                document.createElement('tr');

            fila.innerHTML = `
                <td>
                    <strong>
                        ${ot.codigo_ot}
                    </strong>
                </td>

                <td>
                    ${ot.codigo_cotizacion}
                </td>

                <td>
                    <span class="status-badge status-aprobada">
                        ${ot.estado}
                    </span>
                </td>

                <td>
                    ${ot.fecha_requerida}
                </td>

                <td>
                    ${ot.hora_requerida}
                </td>

                <td>
                    ${ot.fecha_actualizacion || '—'}
                </td>

                <td>
                    <button
                        type="button"
                        class="secondary-button"
                        onclick="verOT(${ot.id_ot})">
                        Ver OT
                    </button>
                </td>
            `;

            tabla.appendChild(fila);

        });


        // ==========================================
        // PAGINACIÓN
        // ==========================================

        if (paginacion) {

            paginacion.innerHTML = '';

            for (
                let i = 1;
                i <= datos.totalPaginas;
                i++
            ) {

                const boton =
                    document.createElement('button');

                boton.textContent = i;

                boton.className =
                    'pagination-button';

                if (i === datos.pagina) {
                    boton.classList.add('active');
                }

                boton.addEventListener(
                    'click',
                    () => {
                        cargarOrdenesHistorial(i);
                    }
                );

                paginacion.appendChild(boton);
            }
        }

    } catch (error) {

        console.error(
            '❌ Error cargando historial:',
            error
        );

        tabla.innerHTML = `
            <tr>
                <td colspan="6">
                    ❌ Error al cargar el historial.
                </td>
            </tr>
        `;

        if (paginacion) {
            paginacion.innerHTML = '';
        }
    }
}


// ==========================================
// DASHBOARD
// ==========================================

async function cargarResumenOTCotizador() {
    const estado = document.getElementById('estadoResumenOTCotizador');
    const indicadores = document.getElementById('indicadoresOTCotizador');
    indicadores.hidden = true;
    estado.hidden = false;
    estado.textContent = 'Cargando indicadores…';

    try {
        const respuesta = await fetchSeguro('/api/dashboard/cotizador');
        if (!respuesta.ok) throw new Error('No se pudo cargar el resumen de órdenes.');
        const datos = await respuesta.json();
        const formato = new Intl.NumberFormat('es-PE');
        document.getElementById('resumenCotizadorTotalOT').textContent = formato.format(datos.totalOT);
        document.getElementById('resumenCotizadorPrioritarias').textContent = formato.format(datos.totalPrioritarias);
        document.getElementById('resumenCotizadorRetrasadas').textContent = formato.format(datos.totalRetrasadas);
        estado.hidden = true;
        indicadores.hidden = false;
    } catch (error) {
        estado.textContent = 'No se pudo cargar el resumen de órdenes.';
    }
}

async function cargarDashboard() {

    try {

        const respuesta =
            await fetchSeguro('/api/dashboard');

        const datos =
            await respuesta.json();

        if (!respuesta.ok) {

            throw new Error(
                datos.error ||
                'No se pudieron cargar las estadísticas'
            );

        }

        document.getElementById('totalCotizaciones')
            .textContent =
            datos.totalCotizaciones;

        document.getElementById('totalOT')
            .textContent =
            datos.totalOT;

        document.getElementById('totalPrioritarias')
            .textContent =
            datos.totalPrioritarias;

        document.getElementById('totalRetrasadas')
            .textContent =
            datos.totalRetrasadas;

        pintarMapaModulosAdmin();

    } catch (error) {

        console.error(
            '❌ Error cargando dashboard:',
            error
        );
        pintarMapaModulosAdmin();
    }

}


// ==========================================
// COTIZACIONES
// ==========================================

async function cargarCotizaciones(pagina = 1) {

    const tabla =
        document.getElementById('tablaCotizaciones');

    const paginacion =
        document.getElementById('paginacionCotizaciones');

    tabla.innerHTML = `
        <tr>
            <td colspan="7">
                Cargando cotizaciones...
            </td>
        </tr>
    `;

    try {

        const respuesta =
            await fetchSeguro(`/api/cotizaciones?pagina=${pagina}`);

        const datos =
            await respuesta.json();

        if (!respuesta.ok) {

            throw new Error(
                datos.error ||
                'Error al obtener cotizaciones'
            );

        }

        const cotizaciones =
            datos.cotizaciones;

        tabla.innerHTML = '';

        if (cotizaciones.length === 0) {

            tabla.innerHTML = `
                <tr>
                    <td colspan="7">
                        No existen cotizaciones registradas.
                    </td>
                </tr>
            `;

            paginacion.innerHTML = '';

            return;
        }

        cotizaciones.forEach(cotizacion => {

            const fila =
                document.createElement('tr');

            let estadoClase = '';

            if (cotizacion.estado === 'Aprobada') {
                estadoClase = 'status-aprobada';
            }

            if (cotizacion.estado === 'Rechazada') {
                estadoClase = 'status-rechazada';
            }

            let acciones = `
                <button
                    class="secondary-button"
                    onclick="verCotizacion(${cotizacion.id_cotizacion})">
                    Ver
                </button>
            `;

            // Aprobar y rechazar solamente están disponibles
            // mientras la cotización esté pendiente.

            if (
                cotizacion.estado !== 'Aprobada' &&
                cotizacion.estado !== 'Rechazada'
            ) {

                acciones += `
                    <button
                        class="primary-button"
                        onclick="aprobarCotizacion(${cotizacion.id_cotizacion})">
                        Aprobar
                    </button>
                `;

                acciones += `
                    <button
                        class="danger-button"
                        onclick="rechazarCotizacion(${cotizacion.id_cotizacion})">
                        Rechazar
                    </button>
                `;

            }

            fila.innerHTML = `

                <td>
                    <strong>
                        ${cotizacion.codigo_cotizacion}
                    </strong>
                </td>

                <td>
                    ${cotizacion.cliente || '—'}
                </td>

                <td>
                    ${cotizacion.tipo_producto}
                </td>

                <td>
                    ${Number(
                        cotizacion.cantidad
                    ).toLocaleString()}
                </td>

                <td>
                    ${cotizacion.fecha_requerida}
                    ${cotizacion.hora_requerida}
                </td>

                <td>
                    <span class="status-badge ${estadoClase}">
                        ${cotizacion.estado}
                    </span>
                </td>

                <td>
                    ${acciones}
                </td>

            `;

            tabla.appendChild(fila);

        });

        // ========================================
        // PAGINACIÓN
        // ========================================

        paginacion.innerHTML = '';

        const paginaActual =
            datos.pagina;

        const totalPaginas =
            datos.totalPaginas;

        if (totalPaginas <= 1) {
            return;
        }

        const botonAnterior =
            document.createElement('button');

        botonAnterior.textContent = '‹ Anterior';
        botonAnterior.className = 'secondary-button';

        botonAnterior.disabled =
            paginaActual === 1;

        botonAnterior.addEventListener(
            'click',
            () => {

                cargarCotizaciones(
                    paginaActual - 1
                );

            }
        );

        paginacion.appendChild(
            botonAnterior
        );

        for (
            let numero = 1;
            numero <= totalPaginas;
            numero++
        ) {

            const botonPagina =
                document.createElement('button');

            botonPagina.textContent =
                numero;

            botonPagina.className =
                numero === paginaActual
                    ? 'primary-button'
                    : 'secondary-button';

            botonPagina.addEventListener(
                'click',
                () => {

                    cargarCotizaciones(numero);

                }
            );

            paginacion.appendChild(
                botonPagina
            );

        }

        const botonSiguiente =
            document.createElement('button');

        botonSiguiente.textContent = 'Siguiente ›';
        botonSiguiente.className = 'secondary-button';

        botonSiguiente.disabled =
            paginaActual === totalPaginas;

        botonSiguiente.addEventListener(
            'click',
            () => {

                cargarCotizaciones(
                    paginaActual + 1
                );

            }
        );

        paginacion.appendChild(
            botonSiguiente
        );

    } catch (error) {

        console.error(
            '❌ Error cargando cotizaciones:',
            error
        );

        tabla.innerHTML = `
            <tr>
                <td colspan="7">
                    ❌ Error al cargar las cotizaciones.
                </td>
            </tr>
        `;

        paginacion.innerHTML = '';

    }

}


 // ==========================================
 // CARGAR CLIENTES
 // ==========================================

 async function cargarClientes(pagina = 1) {

     const tablaClientes =
         document.getElementById('tablaClientes');

     const paginacion =
         document.getElementById('paginacionClientes');

     if (!tablaClientes) {
         return;
     }

     tablaClientes.innerHTML = `
         <tr>
             <td colspan="3">
                 Cargando clientes...
             </td>
         </tr>
     `;

     try {

         const respuesta =
             await fetchSeguro(`/api/clientes?pagina=${pagina}`);

         const datos =
             await respuesta.json();

         if (!respuesta.ok) {

             throw new Error(
                 datos.error ||
                 'No se pudieron cargar los clientes'
             );

         }

         const clientes =
             datos.clientes || [];

         tablaClientes.innerHTML = '';

         if (clientes.length === 0) {

             tablaClientes.innerHTML = `
                 <tr>
                     <td colspan="3">
                         No hay clientes registrados.
                     </td>
                 </tr>
             `;

             if (paginacion) {
                 paginacion.innerHTML = '';
             }

             return;
         }

         clientes.forEach(cliente => {

             const fila =
                 document.createElement('tr');

             fila.innerHTML = `
                 <td>${cliente.nombre}</td>
                 <td>${cliente.telefono}</td>
                 <td>${cliente.correo}</td>
             `;

             tablaClientes.appendChild(fila);

         });

         // ========================================
         // PAGINACIÓN
         // ========================================

         if (!paginacion) {
             return;
         }

         paginacion.innerHTML = '';

         const paginaActual =
             datos.pagina;

         const totalPaginas =
             datos.totalPaginas;

         if (totalPaginas <= 1) {
             return;
         }

         const botonAnterior =
             document.createElement('button');

         botonAnterior.textContent =
             '‹ Anterior';

         botonAnterior.className =
             'secondary-button';

         botonAnterior.disabled =
             paginaActual === 1;

         botonAnterior.addEventListener(
             'click',
             () => {
                 cargarClientes(
                     paginaActual - 1
                 );
             }
         );

         paginacion.appendChild(
             botonAnterior
         );

         for (
             let numero = 1;
             numero <= totalPaginas;
             numero++
         ) {

             const botonPagina =
                 document.createElement('button');

             botonPagina.textContent =
                 numero;

             botonPagina.className =
                 numero === paginaActual
                     ? 'primary-button'
                     : 'secondary-button';

             botonPagina.addEventListener(
                 'click',
                 () => {
                     cargarClientes(numero);
                 }
             );

             paginacion.appendChild(
                 botonPagina
             );

         }

         const botonSiguiente =
             document.createElement('button');

         botonSiguiente.textContent =
             'Siguiente ›';

         botonSiguiente.className =
             'secondary-button';

         botonSiguiente.disabled =
             paginaActual === totalPaginas;

         botonSiguiente.addEventListener(
             'click',
             () => {
                 cargarClientes(
                     paginaActual + 1
                 );
             }
         );

         paginacion.appendChild(
             botonSiguiente
         );

     } catch (error) {

         console.error(
             '❌ Error cargando clientes:',
             error
         );

         tablaClientes.innerHTML = `
             <tr>
                 <td colspan="3">
                     Error al cargar los clientes.
                 </td>
             </tr>
         `;

         if (paginacion) {
             paginacion.innerHTML = '';
         }

     }

 }

// ==========================================
// NUEVO CLIENTE
// ==========================================

const btnNuevoCliente =
    document.getElementById('btnNuevoCliente');

const btnCancelarNuevoCliente =
    document.getElementById('btnCancelarNuevoCliente');

const formNuevoCliente =
    document.getElementById('formNuevoCliente');


// ==========================================
// ABRIR FORMULARIO NUEVO CLIENTE
// ==========================================

btnNuevoCliente?.addEventListener(
    'click',
    () => {

        formNuevoCliente.reset();

        mostrarVistaNuevoCliente();

    }
);


// ==========================================
// MOSTRAR VISTA NUEVO CLIENTE
// ==========================================

function mostrarVistaNuevoCliente() {

    // Ocultar todas las vistas

        vistaDashboard.classList.add('view-hidden');
        vistaCotizaciones.classList.add('view-hidden');
        vistaNuevaCotizacion.classList.add('view-hidden');
        vistaClientes.classList.add('view-hidden');
        vistaNuevoCliente.classList.add('view-hidden');
        vistaOrdenes.classList.add('view-hidden');
        vistaDetalleOT.classList.add('view-hidden');

        vistaCotizarManoObra?.classList.add('view-hidden');
        vistaDetalleCotizacionDiseno?.classList.add('view-hidden');

        vistaCotizacionesDiseno?.classList.add('view-hidden');
        vistaCotizacionesAprobacion?.classList.add('view-hidden');
        vistaHistorialAprobadas?.classList.add('view-hidden');
        vistaHistorialRechazadas?.classList.add('view-hidden');
        vistaNuevoCliente.classList.remove('view-hidden');


    pageTitle.textContent =
        'Nuevo cliente';

    pageDescription.textContent =
        'Registrar un nuevo cliente';

}


// ==========================================
// CANCELAR NUEVO CLIENTE
// ==========================================

btnCancelarNuevoCliente?.addEventListener(
    'click',
    () => {

        formNuevoCliente.reset();

        mostrarVista('clientes');

    }
);


// ==========================================
// GUARDAR NUEVO CLIENTE
// ==========================================

formNuevoCliente?.addEventListener(
    'submit',
    async function (evento) {

        evento.preventDefault();


        const nombre =
            document
                .getElementById('nuevoClienteNombre')
                .value
                .trim();

        const telefono =
            document
                .getElementById('nuevoClienteTelefono')
                .value
                .trim();

        const correo =
            document
                .getElementById('nuevoClienteCorreo')
                .value
                .trim();


        try {

            const respuesta =
                await fetchSeguro(
                    '/api/clientes',
                    {
                        method: 'POST',

                        headers: {
                            'Content-Type':
                                'application/json'
                        },

                        body: JSON.stringify({
                            nombre,
                            telefono,
                            correo
                        })
                    }
                );


            const datos =
                await respuesta.json();


            if (!respuesta.ok) {

                throw new Error(
                    datos.error ||
                    'No se pudo crear el cliente'
                );

            }


            mostrarNotificacion('Cliente creado correctamente.', {
                tipo: 'exito',
                titulo: 'Cliente registrado'
            });


            formNuevoCliente.reset();

            mostrarVista('clientes');

            cargarClientes();


        } catch (error) {

            console.error(
                '❌ Error creando cliente:',
                error
            );

            mostrarNotificacion(error.message || 'Error al crear el cliente.', {
                tipo: 'error',
                titulo: 'No se pudo crear el cliente'
            });

        }

    }
);


// ==========================================
// ÓRDENES DE TRABAJO
// ==========================================

async function cargarOrdenes(pagina = 1) {

    const tabla =
        document.getElementById('tablaOT');

    const paginacion =
        document.getElementById('paginacionOT');

    const filtroEstado =
        document.getElementById('filtroEstadoOT');

    const filtroPrioridad =
        document.getElementById('filtroPrioridadOT');

    if (!tabla) {
        return;
    }

    tabla.innerHTML = `
        <tr>
            <td colspan="7">
                Cargando órdenes...
            </td>
        </tr>
    `;

    try {

        const estado =
            filtroEstado?.value || '';

        const prioridad =
            filtroPrioridad?.value || '';

        const parametros =
            new URLSearchParams();

        parametros.set(
            'pagina',
            pagina
        );

        if (estado) {
            parametros.set(
                'estado',
                estado
            );
        }

        if (prioridad) {
            parametros.set(
                'prioridad',
                prioridad
            );
        }

        const respuesta =
            await fetchSeguro(
                `/api/ordenes-trabajo?${parametros.toString()}`
            );

        const datos =
            await respuesta.json();

        if (!respuesta.ok) {

            throw new Error(
                datos.error ||
                'Error al obtener órdenes'
            );

        }

        const ordenes =
            datos.ordenes || [];

        tabla.innerHTML = '';

        if (ordenes.length === 0) {

            tabla.innerHTML = `
                <tr>
                    <td colspan="7">
                        No existen órdenes de trabajo
                        con los filtros seleccionados.
                    </td>
                </tr>
            `;

            if (paginacion) {
                paginacion.innerHTML = '';
            }

            return;
        }

        ordenes.forEach(ot => {

            const fila =
                document.createElement('tr');

            let prioridadClase =
                'status-normal';

            if (ot.prioridad === 'Prioritaria') {
                prioridadClase =
                    'status-prioritaria';
            }

            if (ot.prioridad === 'Retrasada') {
                prioridadClase =
                    'status-retrasada';
            }

            let estadoClase =
                'status-pendiente';

            fila.innerHTML = `

                <td>
                    <strong>
                        ${ot.codigo_ot}
                    </strong>
                </td>

                <td>
                    ${ot.codigo_cotizacion}
                </td>

                <td>
                    <span class="status-badge ${estadoClase}">
                        ${ot.estado}
                    </span>
                </td>

                <td>
                    <span class="status-badge ${prioridadClase}">
                        ${ot.prioridad}
                    </span>
                </td>

                <td>
                    ${ot.fecha_requerida}
                </td>

                <td>
                    ${ot.hora_requerida}
                </td>

                <td>

                    <button
                        class="secondary-button"
                        onclick="verOT(${ot.id_ot})">
                        Ver OT
                    </button>

                </td>

            `;

            tabla.appendChild(fila);

        });

        // ========================================
        // PAGINACIÓN
        // ========================================

        if (!paginacion) {
            return;
        }

        paginacion.innerHTML = '';

        const paginaActual =
            datos.pagina;

        const totalPaginas =
            datos.totalPaginas;

        if (totalPaginas <= 1) {
            return;
        }

        const botonAnterior =
            document.createElement('button');

        botonAnterior.textContent =
            '‹ Anterior';

        botonAnterior.className =
            'secondary-button';

        botonAnterior.disabled =
            paginaActual === 1;

        botonAnterior.addEventListener(
            'click',
            () => {
                cargarOrdenes(
                    paginaActual - 1
                );
            }
        );

        paginacion.appendChild(
            botonAnterior
        );

        for (
            let numero = 1;
            numero <= totalPaginas;
            numero++
        ) {

            const botonPagina =
                document.createElement('button');

            botonPagina.textContent =
                numero;

            botonPagina.className =
                numero === paginaActual
                    ? 'primary-button'
                    : 'secondary-button';

            botonPagina.addEventListener(
                'click',
                () => {
                    cargarOrdenes(numero);
                }
            );

            paginacion.appendChild(
                botonPagina
            );

        }

        const botonSiguiente =
            document.createElement('button');

        botonSiguiente.textContent =
            'Siguiente ›';

        botonSiguiente.className =
            'secondary-button';

        botonSiguiente.disabled =
            paginaActual === totalPaginas;

        botonSiguiente.addEventListener(
            'click',
            () => {
                cargarOrdenes(
                    paginaActual + 1
                );
            }
        );

        paginacion.appendChild(
            botonSiguiente
        );

    } catch (error) {

        console.error(
            '❌ Error cargando órdenes:',
            error
        );

        tabla.innerHTML = `
            <tr>
                <td colspan="7">
                    ❌ Error al cargar las órdenes.
                </td>
            </tr>
        `;

        if (paginacion) {
            paginacion.innerHTML = '';
        }

    }

}

// ==========================================
// ÓRDENES EN REVISIÓN
// ==========================================

async function cargarOrdenesRevision(pagina = 1) {

    const tabla =
        document.getElementById(
            'tablaOTRevision'
        );

    const paginacion =
        document.getElementById(
            'paginacionOTRevision'
        );

    if (!tabla) {
        return;
    }

    tabla.innerHTML = `
        <tr>
            <td colspan="7">
                Cargando órdenes en revisión...
            </td>
        </tr>
    `;

    try {

        const respuesta =
            await fetchSeguro(
                `/api/ordenes-trabajo?pagina=${pagina}&estado=En%20Revisión`
            );

        const datos =
            await respuesta.json();

        if (!respuesta.ok) {

            throw new Error(
                datos.error ||
                'Error al obtener órdenes'
            );

        }

        const ordenes =
            datos.ordenes || [];

        tabla.innerHTML = '';

        if (ordenes.length === 0) {

            tabla.innerHTML = `
                <tr>
                    <td colspan="7">
                        No hay órdenes pendientes de revisión.
                    </td>
                </tr>
            `;

            if (paginacion) {
                paginacion.innerHTML = '';
            }

            actualizarContadorOTRevision(0);

            return;
        }

        actualizarContadorOTRevision(
            datos.totalRegistros
        );

        ordenes.forEach(ot => {

            const fila =
                document.createElement('tr');

            let prioridadClase =
                'status-normal';

            if (ot.prioridad === 'Prioritaria') {
                prioridadClase =
                    'status-prioritaria';
            }

            if (ot.prioridad === 'Retrasada') {
                prioridadClase =
                    'status-retrasada';
            }

            fila.innerHTML = `

                <td>
                    <strong>
                        ${ot.codigo_ot}
                    </strong>
                </td>

                <td>
                    ${ot.codigo_cotizacion}
                </td>

                <td>
                    <span class="status-badge status-pendiente">
                        ${ot.estado}
                    </span>
                </td>

                <td>
                    <span class="status-badge ${prioridadClase}">
                        ${ot.prioridad}
                    </span>
                </td>

                <td>
                    ${ot.fecha_requerida}
                </td>

                <td>
                    ${ot.hora_requerida}
                </td>

                <td>

                    <button
                        class="secondary-button"
                        onclick="verOT(${ot.id_ot})">
                        Ver OT
                    </button>

                </td>

            `;

            tabla.appendChild(fila);

        });

        // ========================================
        // PAGINACIÓN
        // ========================================

        if (!paginacion) {
            return;
        }

        paginacion.innerHTML = '';

        const paginaActual =
            datos.pagina;

        const totalPaginas =
            datos.totalPaginas;

        if (totalPaginas <= 1) {
            return;
        }

        const botonAnterior =
            document.createElement('button');

        botonAnterior.textContent =
            '‹ Anterior';

        botonAnterior.className =
            'secondary-button';

        botonAnterior.disabled =
            paginaActual === 1;

        botonAnterior.addEventListener(
            'click',
            () => {
                cargarOrdenesRevision(
                    paginaActual - 1
                );
            }
        );

        paginacion.appendChild(
            botonAnterior
        );

        for (
            let numero = 1;
            numero <= totalPaginas;
            numero++
        ) {

            const botonPagina =
                document.createElement('button');

            botonPagina.textContent =
                numero;

            botonPagina.className =
                numero === paginaActual
                    ? 'primary-button'
                    : 'secondary-button';

            botonPagina.addEventListener(
                'click',
                () => {
                    cargarOrdenesRevision(numero);
                }
            );

            paginacion.appendChild(
                botonPagina
            );

        }

        const botonSiguiente =
            document.createElement('button');

        botonSiguiente.textContent =
            'Siguiente ›';

        botonSiguiente.className =
            'secondary-button';

        botonSiguiente.disabled =
            paginaActual === totalPaginas;

        botonSiguiente.addEventListener(
            'click',
            () => {
                cargarOrdenesRevision(
                    paginaActual + 1
                );
            }
        );

        paginacion.appendChild(
            botonSiguiente
        );

    } catch (error) {

        console.error(
            '❌ Error cargando órdenes en revisión:',
            error
        );

        tabla.innerHTML = `
            <tr>
                <td colspan="7">
                    ❌ Error al cargar las órdenes.
                </td>
            </tr>
        `;

        if (paginacion) {
            paginacion.innerHTML = '';
        }

    }

}

function actualizarContadorOTRevision(cantidad) {

    const contador =
        document.getElementById(
            'contadorOTRevision'
        );

    if (!contador) {
        return;
    }

    if (cantidad > 0) {

        contador.textContent =
            cantidad;

        contador.style.display =
            'inline-flex';

    } else {

        contador.textContent =
            '0';

        contador.style.display =
            'none';

    }

}

// ==========================================
// ACCIONES TEMPORALES
// ==========================================

function puedeEditarManoObra(cotizacion) {
    return cotizacion?.estado === 'Pendiente' && cotizacion.estado_evaluacion === 'Propuesta enviada';
}

async function verCotizacion(id) {

    console.log(
        '🔎 Ver cotización:',
        id
    );

    try {

        const respuesta =
            await fetchSeguro(`/api/cotizaciones/${id}`);


        const cotizacion =
            await respuesta.json();


        if (!respuesta.ok) {

            throw new Error(
                cotizacion.error ||
                'No se pudo obtener la cotización'
            );

        }


        // Recordar desde dónde se abrió (aprobadas, rechazadas o listado general)
            const vistaActual = sessionStorage.getItem('vistaActual');

            if (vistaActual && vistaActual !== 'detalle-cotizacion') {
                vistaAnteriorCotizacion = vistaActual;
            }

            // Oculta todas las vistas y muestra solo el detalle
            mostrarVista('detalle-cotizacion');

            document
        .getElementById('accionesAprobacionCotizacion')
        ?.remove();

        pageTitle.textContent =
            `Cotización ${cotizacion.codigo_cotizacion}`;

        pageDescription.textContent =
            'Detalle de la cotización registrada';


        // ==========================================
        // INFORMACIÓN GENERAL
        // ==========================================

        document.getElementById(
            'detalleCotizacionTitulo'
        ).textContent =
            `Cotización ${cotizacion.codigo_cotizacion}`;


        document.getElementById(
            'detalleCotizacionCodigo'
        ).textContent =
            cotizacion.codigo_cotizacion;


        document.getElementById(
            'detalleCotizacionEstado'
        ).textContent =
            cotizacion.estado;

        const avisoEdicion = document.getElementById('avisoEdicionCotizacion');
        if (avisoEdicion) {
            if (puedeEditarManoObra(cotizacion)) {
                avisoEdicion.hidden = true;
                avisoEdicion.textContent = '';
            } else {
                avisoEdicion.textContent = cotizacion.estado === 'Aprobada'
                    ? 'Esta cotización está aprobada. La mano de obra de diseño ya no se puede modificar.'
                    : 'La mano de obra de diseño solo se puede modificar cuando la cotización está pendiente de aprobación.';
                avisoEdicion.hidden = false;
            }
        }

        document.getElementById(
            'detalleCotizacionCliente'
        ).textContent =
            cotizacion.cliente || '—';


        document.getElementById(
            'detalleCotizacionTelefono'
        ).textContent =
            cotizacion.telefono || '—';


        document.getElementById(
            'detalleCotizacionCorreo'
        ).textContent =
            cotizacion.correo || '—';


        document.getElementById(
            'detalleCotizacionUsuario'
        ).textContent =
            cotizacion.usuario || '—';


        // ==========================================
        // PRODUCTO
        // ==========================================

        document.getElementById(
            'detalleCotizacionProducto'
        ).textContent =
            cotizacion.tipo_producto || '—';


        document.getElementById(
            'detalleCotizacionTamano'
        ).textContent =
            cotizacion.tamaño || '—';


        document.getElementById(
            'detalleCotizacionMaterial'
        ).textContent =
            cotizacion.material || '—';


        document.getElementById(
            'detalleCotizacionImpresion'
        ).textContent =
            cotizacion.impresion || '—';


        document.getElementById(
            'detalleCotizacionCaras'
        ).textContent =
            cotizacion.caras || '—';


        document.getElementById(
            'detalleCotizacionAcabado'
        ).textContent =
            cotizacion.acabado || '—';


        document.getElementById(
            'detalleCotizacionSangrado'
        ).textContent =
            cotizacion.sangrado || '—';


        document.getElementById(
            'detalleCotizacionCantidad'
        ).textContent =
            `${Number(cotizacion.cantidad).toLocaleString()} unidades`;


        document.getElementById(
            'detalleCotizacionFecha'
        ).textContent =
            cotizacion.fecha_requerida || '—';


        document.getElementById(
            'detalleCotizacionHora'
        ).textContent =
            cotizacion.hora_requerida || '—';


        // ==========================================
        // OBSERVACIONES
        // ==========================================

        document.getElementById(
            'detalleCotizacionObservaciones'
        ).textContent =
            cotizacion.observaciones || 'Sin observaciones';


        // ==========================================
        // COSTOS
        // ==========================================

        document.getElementById(
            'detalleCotizacionPrecio'
        ).textContent =
            `S/ ${Number(cotizacion.precio_millar || 0).toFixed(2)}`;


        document.getElementById(
            'detalleCotizacionMillares'
        ).textContent =
            cotizacion.cantidad_millares || 0;


        document.getElementById(
            'detalleCotizacionProduccion'
        ).textContent =
            `S/ ${Number(
                cotizacion.costo_produccion || 0
            ).toFixed(2)}`;


        document.getElementById(
            'detalleCotizacionDiseño'
        ).textContent =
            `S/ ${Number(
                cotizacion.mano_obra_diseño || 0
            ).toFixed(2)}`;


        document.getElementById(
            'detalleCotizacionTotal'
        ).textContent =
            `S/ ${Number(
                cotizacion.total || 0
            ).toFixed(2)}`;


        document.getElementById(
            'detalleCotizacionEvaluacion'
        ).textContent =
            cotizacion.estado_evaluacion || '—';

        return cotizacion;

    } catch (error) {

        console.error(
            '❌ Error mostrando cotización:',
            error
        );


        mostrarNotificacion(error.message || 'No se pudo cargar la cotización.', {
            tipo: 'error',
            titulo: 'No se pudo cargar la cotización'
        });

    }

}

async function verCotizacionAprobacion(id) {

    try {

        const cotizacion = await verCotizacion(id);
        if (!puedeEditarManoObra(cotizacion)) {
            return;
        }

        const detalle =
            document.getElementById(
                'view-detalle-cotizacion'
            );

        if (!detalle) {
            throw new Error(
                'No se encontró el detalle de la cotización'
            );
        }

        document
            .getElementById(
                'accionesAprobacionCotizacion'
            )
            ?.remove();

        const acciones =
            document.createElement('div');

        acciones.id =
            'accionesAprobacionCotizacion';

        acciones.className =
            'panel';

        acciones.innerHTML = `

            <h4>Revisión de la cotización</h4>

            <div style="
                margin-top:15px;
            ">

                <label>
                    Mano de obra de diseño
                </label>

                <div style="
                    display:flex;
                    align-items:center;
                    gap:8px;
                    margin-top:8px;
                ">

                    <span>S/</span>

                    <input
                        type="number"
                        id="nuevaManoObra"
                        min="0"
                        step="0.01"
                        value="${document
                            .getElementById(
                                'detalleCotizacionDiseño'
                            )
                            .textContent
                            .replace('S/', '')
                            .trim()}">

                    <button
                        type="button"
                        class="btn-secondary"
                        id="btnModificarManoObra">
                        Modificar propuesta
                    </button>

                </div>

                <p style="
                    margin-top:10px;
                ">
                    Nuevo total:
                    <strong id="nuevoTotalCotizacion">
                        ${document
                            .getElementById(
                                'detalleCotizacionTotal'
                            )
                            .textContent}
                    </strong>
                </p>

            </div>

            <div style="
                display:flex;
                gap:10px;
                margin-top:20px;
            ">

                <button
                    type="button"
                    class="btn-primary"
                    onclick="aprobarCotizacion(${id})">
                    ✅ Aprobar cotización
                </button>

                <button
                    type="button"
                    class="btn-secondary"
                    onclick="rechazarCotizacion(${id})">
                    ❌ Rechazar cotización
                </button>

            </div>
        `;

        detalle
            .querySelector('section')
            ?.appendChild(acciones);

        const input =
            document.getElementById(
                'nuevaManoObra'
            );

        const nuevoTotal =
            document.getElementById(
                'nuevoTotalCotizacion'
            );

        const costoProduccion =
            Number(
                document
                    .getElementById(
                        'detalleCotizacionProduccion'
                    )
                    .textContent
                    .replace('S/', '')
                    .trim()
            );

        input.addEventListener(
            'input',
            () => {

                const manoObra =
                    Number(input.value) || 0;

                nuevoTotal.textContent =
                    `S/ ${(costoProduccion + manoObra).toFixed(2)}`;
            }
        );

        document
            .getElementById(
                'btnModificarManoObra'
            )
            .addEventListener(
                'click',
                async () => {

                    const manoObra =
                        Number(input.value);

                    if (
                        !Number.isFinite(manoObra) ||
                        manoObra < 0
                    ) {
                        mostrarNotificacion('Ingrese un monto válido.', {
                            tipo: 'advertencia',
                            titulo: 'Monto no válido'
                        });
                        return;
                    }

                    try {

                        const respuesta =
                            await fetchSeguro(
                                `/api/cotizaciones/${id}/modificar-mano-obra`,
                                {
                                    method: 'PATCH',
                                    headers: {
                                        'Content-Type':
                                            'application/json'
                                    },
                                    body:
                                        JSON.stringify({
                                            mano_obra_diseño:
                                                manoObra
                                        })
                                }
                            );

                        const datos =
                            await respuesta.json();

                        if (!respuesta.ok) {
                            if (respuesta.status === 409) {
                                await verCotizacion(id);
                            }
                            throw new Error(
                                datos.error ||
                                'No se pudo modificar la mano de obra'
                            );
                        }

                        mostrarNotificacion('Propuesta de mano de obra modificada correctamente.', {
                            tipo: 'exito',
                            titulo: 'Propuesta actualizada'
                        });

                        await verCotizacionAprobacion(id);

                    } catch (error) {

                        console.error(
                            '❌ Error modificando mano de obra:',
                            error
                        );

                        mostrarNotificacion(error.message || 'No se pudo modificar la mano de obra.', {
                            tipo: 'error',
                            titulo: 'No se pudo modificar la mano de obra'
                        });
                    }
                }
            );

    } catch (error) {

        console.error(
            '❌ Error mostrando cotización para aprobación:',
            error
        );

        mostrarNotificacion(error.message || 'No se pudo abrir la cotización para aprobación.', {
            tipo: 'error',
            titulo: 'No se pudo abrir la cotización'
        });
    }
}

async function aprobarCotizacion(id) {

    console.log(
        '✅ Aprobar cotización:',
        id
    );

    try {

        const respuesta = await fetchSeguro(
            `/api/cotizaciones/${id}/aprobar`,
            {
                method: 'PATCH'
            }
        );

        const datos = await respuesta.json();

        console.log(
            '📦 Respuesta de aprobación:',
            datos
        );

        if (!respuesta.ok) {
            throw new Error(
                datos.error ||
                'No se pudo aprobar la cotización'
            );
        }

        mostrarNotificacion(
            `Cotización aprobada correctamente.\nOT creada: ${datos.codigo_ot}\nPrioridad: ${datos.prioridad}`,
            { tipo: 'exito', titulo: 'Cotización aprobada' }
        );

            // Actualizar pendientes de aprobación
            await cargarCotizacionesPendientesAprobacion();

            // Actualizar órdenes de trabajo
            await cargarOrdenes();

            // Volver a la lista de pendientes
            mostrarVista('cotizaciones-aprobacion');

    } catch (error) {

        console.error(
            '❌ Error aprobando cotización:',
            error
        );

        mostrarNotificacion(error.message || 'No se pudo aprobar la cotización.', {
            tipo: 'error',
            titulo: 'No se pudo aprobar la cotización'
        });
    }
}

async function rechazarCotizacion(id) {

    console.log(
        '❌ Rechazar cotización:',
        id
    );

    try {

        const respuesta = await fetchSeguro(
            `/api/cotizaciones/${id}/rechazar`,
            {
                method: 'PATCH'
            }
        );

        const datos = await respuesta.json();

        console.log(
            '📦 Respuesta de rechazo:',
            datos
        );

        if (!respuesta.ok) {

            throw new Error(
                datos.error ||
                'No se pudo rechazar la cotización'
            );

        }

        mostrarNotificacion('Cotización rechazada correctamente.', {
            tipo: 'informacion',
            titulo: 'Cotización rechazada'
        });

        await cargarCotizacionesPendientesAprobacion();

            mostrarVista('cotizaciones-aprobacion');

    } catch (error) {

        console.error(
            '❌ Error rechazando cotización:',
            error
        );

        mostrarNotificacion(error.message || 'No se pudo rechazar la cotización.', {
            tipo: 'error',
            titulo: 'No se pudo rechazar la cotización'
        });

    }

}

// ==========================================
// CONFIGURAR DETALLE DE OT SEGÚN ROL Y ESTADO
// ==========================================

const rolesHistorialOT = ['administrador', 'cotizador', 'diseñador', 'maquinista'];

function configurarDetalleOTPorRol(ot) {

    const formularioDiseno =
        document.getElementById('formDisenoOT');

    const tituloDiseno =
        document.getElementById('tituloRegistrarDiseno');

    const formularioImpresion =
        document.getElementById('formImpresionOT');

    const tituloImpresion =
        document.getElementById('tituloRegistrarImpresion');

    const panelHistorial =
        document.getElementById('panelHistorialOT');


    // ==========================================
    // DISEÑO
    // ==========================================

    const puedeRegistrarDiseno =
        tienePermisoOperativo('diseñador') &&
        ot.estado === 'En Diseño';

    if (formularioDiseno) {
        formularioDiseno.style.display =
            puedeRegistrarDiseno ? '' : 'none';
    }

    if (tituloDiseno) {
        tituloDiseno.style.display =
            puedeRegistrarDiseno ? '' : 'none';
    }


    // ==========================================
    // IMPRESIÓN
    // ==========================================

    const puedeRegistrarImpresion =
        tienePermisoOperativo('maquinista') &&
        ot.estado === 'En Impresión';

    if (formularioImpresion) {
        formularioImpresion.style.display =
            puedeRegistrarImpresion ? '' : 'none';
    }

    if (tituloImpresion) {
        tituloImpresion.style.display =
            puedeRegistrarImpresion ? '' : 'none';
    }


    // ==========================================
    // HISTORIAL
    // ==========================================

    if (panelHistorial) {
        panelHistorial.style.display = rolesHistorialOT.includes(rolUsuario) ? '' : 'none';
    }
}

async function cargarHistorialOT(ot, sigueAbierta) {
    if (!rolesHistorialOT.includes(rolUsuario)) return;

    const descripcion = document.getElementById('descripcionHistorialOT');
    if (descripcion) descripcion.textContent = `Eventos registrados para la ${ot.codigo_ot}`;
    const tabla = document.getElementById('tablaLogsOT');
    const mostrarMensaje = mensaje => {
        tabla.replaceChildren();
        const celda = tabla.insertRow().insertCell();
        celda.colSpan = 6;
        celda.textContent = mensaje;
    };

    mostrarMensaje('Cargando historial…');
    try {
        const respuesta = await fetchSeguro(`/api/ordenes-trabajo/${ot.id_ot}/logs`);
        if (!sigueAbierta()) return;
        if (respuesta.status === 403) {
            mostrarMensaje('No tienes permiso para consultar el historial de esta OT.');
            return;
        }
        if (!respuesta.ok) throw new Error('Error al obtener el historial');

        const { logs } = await respuesta.json();
        if (!sigueAbierta()) return;
        if (!logs.length) {
            mostrarMensaje('No hay registros en el historial.');
            return;
        }

        tabla.replaceChildren(...logs.map(log => {
            const fila = document.createElement('tr');
            const columnas = [
                log.fecha_hora || '', log.usuario || '', log.tipo_evento || '',
                log.estado_anterior || '-', log.estado_nuevo || '-', log.detalle_evento || '-'
            ];
            for (const valor of columnas) {
                fila.insertCell().textContent = valor;
            }
            return fila;
        }));
    } catch (error) {
        if (sigueAbierta()) mostrarMensaje('No se pudo cargar el historial de la OT.');
    }
}

// VER ORDEN DE TRABAJO //
async function verOT(id) {

    // Recordar desde qué lista se abrió (activas, revisión o historial)
    const vistaActual = sessionStorage.getItem('vistaActual');

    if (vistaActual && vistaActual !== 'detalle-ot') {
        vistaAnteriorOT = vistaActual;
    }

    // Oculta TODAS las vistas y muestra solo el detalle
    const carga = ++cargaDetalleOT;
    const sigueAbierta = () => carga === cargaDetalleOT && sessionStorage.getItem('vistaActual') === 'detalle-ot';
    otActualId = null;
    const campoArea = document.getElementById('detalleOTAreaResponsable');
    campoArea.textContent = '—';
    document.getElementById('accionesEstadoOT').textContent = 'Cargando datos de la orden…';
    document.getElementById('listaArchivosOT').textContent = 'Cargando archivos…';
    document.getElementById('formAdjuntoOT').hidden = true;
    document.getElementById('formAdjuntoOT').reset();
    document.getElementById('formDisenoOT').reset();
    for (const panel of ['detalleOTDiseno', 'detalleOTImpresion', 'tablaLogsOT']) {
        document.getElementById(panel)?.replaceChildren();
    }
    configurarDetalleOTPorRol({});
    mostrarVista('detalle-ot');
    try {

        const respuestaOT = 
            await fetchSeguro(`/api/ordenes-trabajo/${id}`
            );
        if (!respuestaOT.ok) throw new Error('OT no encontrada');
        const ot = await respuestaOT.json();

        const respuestaCotizacion = await fetchSeguro(`/api/cotizaciones/${ot.id_cotizacion}`);
        if (!respuestaCotizacion.ok) throw new Error('Error al obtener la cotización');
        const cotizacion = await respuestaCotizacion.json();
        if (!sigueAbierta()) return;


        // ==========================================
        // INFORMACIÓN GENERAL
        // ==========================================

        document.getElementById('detalleOTCodigo')
            .textContent = ot.codigo_ot;

        document.getElementById('detalleOTEstado')
            .textContent = ot.estado;

        campoArea.textContent = ot.area_responsable ?? '—';

        document.getElementById('detalleOTPrioridad')
            .textContent = ot.prioridad;

        document.getElementById('detalleOTFecha')
            .textContent = ot.fecha_requerida;

        document.getElementById('detalleOTHora')
            .textContent = ot.hora_requerida;



        // ==========================================
        // INFORMACIÓN COTIZACIÓN
        // ==========================================

        document.getElementById('detalleOTCotizacion')
            .textContent =
            cotizacion?.codigo_cotizacion || '—';

        document.getElementById('detalleOTCliente')
            .textContent =
            cotizacion?.cliente || '—';

        document.getElementById('detalleOTProducto')
            .textContent =
            cotizacion?.tipo_producto || '—';

        document.getElementById('detalleOTCantidad')
            .textContent =
            cotizacion?.cantidad || '—';

        document.getElementById('detalleOTTamano')
            .textContent =
            cotizacion?.tamaño || '—';

        document.getElementById('detalleOTMaterial')
            .textContent =
            cotizacion?.material || '—';

        document.getElementById('detalleOTTImpresion')
            .textContent =
            cotizacion?.impresion || '—';

        document.getElementById('detalleOTColor')
            .textContent =
            cotizacion?.color || '—';

        document.getElementById('detalleOTCaras')
            .textContent =
            cotizacion?.caras || '—';

        document.getElementById('detalleOTAcabado')
            .textContent =
            cotizacion?.acabado || 'Sin acabado';

        document.getElementById('detalleOTSangrado')
            .textContent =
            cotizacion?.sangrado || '—';


        // ==========================================
        // CARGAR DISEÑOS
        // ==========================================

        const respuestaDisenos =
            await fetchSeguro(
                `/api/ordenes-trabajo/${id}/disenos`
            );

        if (!respuestaDisenos.ok) {
            throw new Error('Error al obtener diseños');
        }

        const respuestaDisenosData =
            await respuestaDisenos.json();

        const disenos =
            respuestaDisenosData.diseños || [];
        if (!sigueAbierta()) return;
        cargarDisenosParaImpresion(disenos);

        const contenedorDiseno =
            document.getElementById('detalleOTDiseno');


        if (disenos.length === 0) {
            contenedorDiseno.textContent = 'No hay diseños registrados para esta OT.';
        } else {
            contenedorDiseno.replaceChildren(...disenos.map(diseno => {
                const fila = document.createElement('div');
                fila.className = 'status-item';
                const detalle = document.createElement('div');
                const nombre = document.createElement('strong');
                const archivo = document.createElement('small');
                const descripcion = document.createElement('small');
                nombre.textContent = diseno.nombre_diseño;
                archivo.textContent = 'Archivo: ' + diseno.archivo_diseño;
                descripcion.textContent = diseno.descripcion || 'Sin descripción';
                detalle.append(nombre, archivo, descripcion);
                fila.appendChild(detalle);
                if (diseno.id_archivo && tienePermisoOperativo('cotizador', 'diseñador', 'maquinista')) {
                    const enlace = enlaceDescargaOT(id, diseno.id_archivo, diseno.archivo_diseño);
                    enlace.textContent = 'Descargar diseño';
                    enlace.setAttribute('aria-label', 'Descargar diseño ' + diseno.nombre_diseño);
                    fila.appendChild(enlace);
                }
                return fila;
            }));
        }

        // ==========================================
        // CARGAR IMPRESIONES
        // ==========================================

        const respuestaImpresiones =
            await fetchSeguro(
                `/api/ordenes-trabajo/${id}/impresiones`
            );

        if (!respuestaImpresiones.ok) {
            throw new Error('Error al obtener impresiones');
        }

        const respuestaImpresionesData =
            await respuestaImpresiones.json();
        if (!sigueAbierta()) return;

        const impresiones =
            respuestaImpresionesData.impresiones || [];

        const contenedorImpresion =
            document.getElementById('detalleOTImpresion');


        if (impresiones.length === 0) {

            contenedorImpresion.innerHTML =
                '<p>No hay impresiones registradas para esta OT.</p>';

        } else {

            contenedorImpresion.innerHTML =
                impresiones.map(impresion => `

                    <div class="status-item">

                        <div>

                            <strong>
                                ${impresion.codigo_maquina}
                            </strong>

                            <small>
                                Cantidad impresa:
                                ${impresion.cantidad_impresa}
                            </small>

                            <small>
                                ${impresion.fecha_impresion}
                            </small>

                            <small>
                                ${impresion.observaciones || 'Sin observaciones'}
                            </small>

                        </div>

                    </div>

                `).join('');

        }


// ==========================================
// CONFIGURAR VISTA SEGÚN ROL
// ==========================================

        await asegurarRolSesion();
        configurarDetalleOTPorRol(ot);

        otActualId = ot.id_ot;
        mostrarAccionesEstado(ot);
        await Promise.all([cargarArchivosOT(ot, sigueAbierta), cargarHistorialOT(ot, sigueAbierta)]);

} catch (error) {
    if (!sigueAbierta()) return;

    console.error(
        '❌ Error cargando detalle de OT:',
        error
    );

    mostrarNotificacion('No se pudo cargar el detalle de la OT.', {
        tipo: 'error',
        titulo: 'No se pudo cargar la orden'
    });

    mostrarVista('ordenes');
}
}

// ==========================================
// GENERAR ACCIONES SEGÚN ESTADO DE LA OT
// ==========================================

function mostrarAccionesEstado(ot) {

    const contenedor =
        document.getElementById('accionesEstadoOT');

    if (!contenedor) {
        return;
    }

    contenedor.innerHTML = '';


    // ==========================================
    // CONFORMIDAD Y ENTREGA
    // ==========================================

    if (['Finalizada', 'Finalizada conforme'].includes(ot.estado)) {
        contenedor.innerHTML = '<p>Trabajo conforme. La entrega está pendiente de registro.</p>';
        if (tienePermisoOperativo('cotizador')) {
            const botonEntrega = document.createElement('button');
            botonEntrega.type = 'button';
            botonEntrega.className = 'primary-button';
            botonEntrega.textContent = 'Registrar entrega';
            botonEntrega.addEventListener('click', () => cambiarEstadoOT(ot.id_ot, 'Entregada'));
            contenedor.appendChild(botonEntrega);
        }
        return;
    }

    if (ot.estado === 'Entregada') {
        contenedor.textContent = 'La entrega al cliente quedó registrada.';
        return;
    }

    // ==========================================
    // ADMINISTRADOR
    // ==========================================

    if (rolUsuario === 'administrador') {

        if (ot.estado === 'Pendiente') {

            contenedor.innerHTML = `
                <button
                    class="primary-button"
                    onclick="cambiarEstadoOT(${ot.id_ot}, 'En Diseño')">

                    Iniciar diseño →

                </button>
            `;

            return;
        }


        if (ot.estado === 'En Diseño') {

            contenedor.innerHTML = `
                <button
                    class="primary-button"
                    onclick="cambiarEstadoOT(${ot.id_ot}, 'En Impresión')">

                    Pasar a impresión →

                </button>
            `;

            return;
        }


        if (ot.estado === 'En Impresión') {

            contenedor.innerHTML = `
                <button
                    class="primary-button"
                    onclick="cambiarEstadoOT(${ot.id_ot}, 'En Revisión')">

                    Enviar a revisión →

                </button>
            `;

            return;
        }


        if (ot.estado === 'En Revisión') {

            contenedor.innerHTML = `

                <div>

                    <button
                        class="secondary-button"
                        onclick="cambiarEstadoOT(${ot.id_ot}, 'En Diseño', true)">

                        Corregir diseño

                    </button>


                    <button
                        class="secondary-button"
                        onclick="cambiarEstadoOT(${ot.id_ot}, 'En Impresión', true)">

                        Corregir impresión

                    </button>


                    <button
                        class="primary-button"
                        onclick="cambiarEstadoOT(${ot.id_ot}, 'Finalizada')">

                        Registrar conformidad

                    </button>

                </div>

            `;

            return;
        }
    }


    // ==========================================
    // DISEÑADOR
    // ==========================================

    if (rolUsuario === 'diseñador') {

        if (ot.estado === 'Pendiente') {

            contenedor.innerHTML = `
                <button
                    class="primary-button"
                    onclick="cambiarEstadoOT(${ot.id_ot}, 'En Diseño')">

                    Iniciar diseño →

                </button>
            `;

            return;
        }


        if (ot.estado === 'En Diseño') {

            contenedor.innerHTML = `
                <button
                    class="primary-button"
                    onclick="cambiarEstadoOT(${ot.id_ot}, 'En Impresión')">

                    Pasar a impresión →

                </button>
            `;

            return;
        }
    }


    // ==========================================
    // MAQUINISTA
    // ==========================================

    if (rolUsuario === 'maquinista') {

        if (ot.estado === 'En Impresión') {

            contenedor.innerHTML = `
                <button
                    class="primary-button"
                    onclick="cambiarEstadoOT(${ot.id_ot}, 'En Revisión')">

                    Enviar a revisión →

                </button>
            `;

            return;
        }
    }


    // ==========================================
    // COTIZADOR
    // ==========================================

    if (rolUsuario === 'cotizador') {

        if (ot.estado === 'En Revisión') {

            contenedor.innerHTML = `

                <div>

                    <button
                        class="secondary-button"
                        onclick="cambiarEstadoOT(${ot.id_ot}, 'En Diseño', true)">

                        Corregir diseño

                    </button>


                    <button
                        class="secondary-button"
                        onclick="cambiarEstadoOT(${ot.id_ot}, 'En Impresión', true)">

                        Corregir impresión

                    </button>


                    <button
                        class="primary-button"
                        onclick="cambiarEstadoOT(${ot.id_ot}, 'Finalizada')">

                        Registrar conformidad

                    </button>

                </div>

            `;

            return;
        }
    }


    // ==========================================
    // SIN ACCIONES
    // ==========================================

    contenedor.innerHTML = `
        <p>
            No hay acciones disponibles para este usuario
            en el estado actual de la OT.
        </p>
    `;
}


// ==========================================
// CAMBIAR ESTADO DE OT
// ==========================================

async function cambiarEstadoOT(idOT, nuevoEstado, esDevolucion = false) {
    let mensaje = '¿Confirmas cambiar la OT al estado «' + nuevoEstado + '»?';
    let opciones = { titulo: 'Cambiar estado de la OT', textoConfirmar: 'Sí, cambiar estado' };

    if (esDevolucion) {
        mensaje = 'La orden volverá al estado «' + nuevoEstado + '». Registra la inconsistencia que debe corregirse.';
        opciones = { titulo: 'Devolver orden de trabajo', textoConfirmar: 'Confirmar devolución', pedirMotivo: true };
    } else if (nuevoEstado === 'Finalizada') {
        mensaje = 'Confirma que revisaste el trabajo y quedó conforme. La OT quedará Finalizada y lista para su entrega.';
        opciones = { titulo: 'Registrar conformidad', textoConfirmar: 'Confirmar conformidad' };
    } else if (nuevoEstado === 'Entregada') {
        mensaje = 'Confirma que entregaste el trabajo al cliente. La OT quedará Entregada.';
        opciones = { titulo: 'Registrar entrega', textoConfirmar: 'Confirmar entrega' };
    }

    const confirmacion = await confirmarAccion(mensaje, opciones);

    if (confirmacion === false) {
        return;
    }

    const cambio = { estado_nuevo: nuevoEstado };
    if (esDevolucion) cambio.motivo = confirmacion;

    try {

        console.log('🔎 ID OT:', idOT);
        console.log('🔎 Nuevo estado:', nuevoEstado);

        const respuesta = await fetchSeguro(
            `/api/ordenes-trabajo/${idOT}/estado`,
            {
                method: 'PATCH',

                headers: {
                    'Content-Type': 'application/json'
                },

                body: JSON.stringify(cambio)
            }
        );

        const datos =
            await respuesta.json();

        if (!respuesta.ok) {
            throw new Error(
                datos.error ||
                'No se pudo cambiar el estado'
            );
        }

        mostrarNotificacion(datos.mensaje, {
            tipo: 'exito',
            titulo: 'Estado de la OT actualizado'
        });


        // ==========================================
        // DEVOLUCIONES Y CAMBIOS QUE VUELVEN AL LISTADO
        // ==========================================

        if (nuevoEstado === 'Finalizada' || nuevoEstado === 'Entregada') {
            await verOT(idOT);
            return;
        }

        if (
            nuevoEstado === 'En Diseño' ||
            nuevoEstado === 'En Impresión'
        ) {

            mostrarVista('ordenes-revision');

            await cargarOrdenesRevision();

            return;
        }


        // ==========================================
        // RESTO DE CAMBIOS DE ESTADO
        // ==========================================

        await cargarOrdenes();

        await verOT(idOT);


    } catch (error) {

        console.error(
            'Error cambiando estado de OT:',
            error
        );

        mostrarNotificacion(error.message || 'Error cambiando estado de la OT', {
            tipo: 'error',
            titulo: 'No se pudo cambiar el estado'
        });
    }
}


// ==========================================
// REGISTRAR DISEÑO EN UNA OT
// ==========================================

function enlaceDescargaOT(idOT, idArchivo, nombre) {
    const enlace = document.createElement('a');
    enlace.className = 'secondary-button';
    enlace.href = '/api/ordenes-trabajo/' + idOT + '/archivos/' + idArchivo;
    enlace.download = nombre;
    enlace.textContent = 'Descargar';
    enlace.setAttribute('aria-label', 'Descargar ' + nombre);
    return enlace;
}

async function cargarArchivosOT(ot, sigueAbierta) {
    const lista = document.getElementById('listaArchivosOT');
    const form = document.getElementById('formAdjuntoOT');
    await asegurarRolSesion();
    const rol = rolSesionNormalizado();
    const rolesConArchivosOT = ['administrador', 'cotizador', 'diseñador', 'maquinista'];
    if (rol && !rolesConArchivosOT.includes(rol)) {
        lista.textContent = 'Este rol no tiene permiso para gestionar ni descargar los archivos de la OT.';
        if (form) form.hidden = true;
        return;
    }

    try {
        const respuesta = await fetchSeguro('/api/ordenes-trabajo/' + ot.id_ot + '/archivos');
        const datos = await respuesta.json();
        if (!sigueAbierta()) return;
        if (!respuesta.ok) throw new Error(datos.error || 'No se pudieron consultar los archivos.');

        lista.replaceChildren();
        for (const archivo of datos.archivos) {
            const fila = document.createElement('div');
            fila.className = 'status-item';
            const info = document.createElement('div');
            const nombre = document.createElement('strong');
            nombre.textContent = archivo.nombre_archivo;
            const meta = document.createElement('small');
            const clase = archivo.categoria === 'diseno' ? 'Diseño final' : 'Referencia';
            meta.textContent = archivo.disponible
                ? [clase, new Intl.NumberFormat('es-PE').format(archivo.tamano_bytes) + ' bytes', archivo.fecha_carga].join(' · ')
                : 'Referencia histórica sin archivo disponible.';
            info.append(nombre, meta);
            fila.appendChild(info);
            if (archivo.disponible) {
                fila.appendChild(enlaceDescargaOT(ot.id_ot, archivo.id_archivo, archivo.nombre_archivo));
            }
            lista.appendChild(fila);
        }
        if (!datos.archivos.length) lista.textContent = 'Esta OT aún no tiene archivos adjuntos.';
        form.hidden = !tienePermisoOperativo('cotizador')
            || ['Finalizada', 'Finalizada conforme', 'Entregada'].includes(ot.estado);
    } catch (error) {
        if (sigueAbierta()) lista.textContent = error.message;
    }
}

async function enviarArchivoOT(event, archivo, recurso, opciones = {}) {
    event.preventDefault();
    const id = otActualId;
    if (!id || !archivo) return;
    const carga = cargaDetalleOT;
    const boton = event.submitter;
    if (boton) boton.disabled = true;
    try {
        const respuesta = await fetchSeguro('/api/ordenes-trabajo/' + id + '/' + recurso, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/octet-stream',
                'X-File-Name': encodeURIComponent(archivo.name),
                ...opciones.cabeceras
            },
            body: archivo
        });
        const tipo = respuesta.headers.get('Content-Type') || '';
        const datos = tipo.includes('application/json') ? await respuesta.json() : {};
        if (!respuesta.ok) throw new Error(datos.error || 'No se pudo cargar el archivo.');
        if (carga === cargaDetalleOT && sessionStorage.getItem('vistaActual') === 'detalle-ot') {
            await verOT(id);
        }
        mostrarNotificacion(datos.mensaje || 'Archivo guardado.', { tipo: 'exito', titulo: opciones.titulo || 'Archivo adjuntado' });
    } catch (error) {
        mostrarNotificacion(error.message, { tipo: 'error', titulo: 'No se pudo cargar el archivo' });
    } finally {
        if (boton) boton.disabled = false;
    }
}

document.getElementById('formAdjuntoOT').addEventListener('submit', event => {
    return enviarArchivoOT(event, document.getElementById('archivoReferenciaOT').files[0], 'archivos');
});

document.getElementById('formDisenoOT').addEventListener('submit', event => {
    return enviarArchivoOT(event, document.getElementById('archivoDiseno').files[0], 'diseno', {
        titulo: 'Diseño registrado',
        cabeceras: {
            'X-Design-Name': encodeURIComponent(document.getElementById('nombreDiseno').value.trim()),
            'X-Design-Description': encodeURIComponent(document.getElementById('descripcionDiseno').value.trim())
        }
    });
});

// ==========================================
// REGISTRAR IMPRESIÓN EN UNA OT
// ==========================================

document
    .getElementById('formImpresionOT')
    ?.addEventListener('submit', async function (event) {

        console.log(
            '🔥 SUBMIT IMPRESIÓN EJECUTADO',
            Date.now()
        );

        event.preventDefault();

        // resto del código...

        try {

    if (!otActualId) {
        throw new Error(
            'No hay una OT abierta'
        );
    }

            const idDiseno =
                document.getElementById('disenoImpresion').value;

            const codigoMaquina =
                document
                    .getElementById('maquinaImpresion')
                    .value.trim();

            const cantidadImpresa =
                document
                    .getElementById('cantidadImpresion')
                    .value;

            const observaciones =
                document
                    .getElementById('observacionesImpresion')
                    .value.trim();

            if (!idDiseno) {
                mostrarNotificacion('Selecciona un diseño.', {
                    tipo: 'advertencia',
                    titulo: 'Falta seleccionar el diseño'
                });
                return;
            }

            const respuesta =
                await fetchSeguro(
                    `/api/ordenes-trabajo/${otActualId}/impresion`,
                    {
                        method: 'POST',

                        headers: {
                            'Content-Type': 'application/json'
                        },

                        body: JSON.stringify({
                            id_diseño: Number(idDiseno),
                            codigo_maquina: codigoMaquina,
                            cantidad_impresa: Number(cantidadImpresa),
                            observaciones: observaciones
                        })
                    }
                );

            const datos =
                await respuesta.json();

            if (!respuesta.ok) {
                throw new Error(
                    datos.error ||
                    'No se pudo registrar la impresión'
                );
            }

            mostrarNotificacion('Impresión registrada correctamente.', {
                tipo: 'exito',
                titulo: 'Impresión registrada'
            });

            // Limpiar formulario
            document
                .getElementById('formImpresionOT')
                .reset();

            // Recargar detalle
            await verOT(otActualId);

        } catch (error) {

            console.error(
                '❌ Error registrando impresión:',
                error
            );

            mostrarNotificacion(error.message || 'No se pudo registrar la impresión.', {
                tipo: 'error',
                titulo: 'No se pudo registrar la impresión'
            });

        }

    });


// ==========================================
// CARGAR DISEÑOS EN SELECT DE IMPRESIÓN
// ==========================================

function cargarDisenosParaImpresion(disenos) {
    const selector = document.getElementById('disenoImpresion');
    if (!selector) return;

    selector.replaceChildren(new Option('Seleccionar diseño', ''));
    for (const diseno of disenos) {
        const etiqueta = diseno.nombre_diseño + ' — ' + diseno.archivo_diseño;
        selector.appendChild(new Option(etiqueta, diseno.id_diseño));
    }
}

// ==========================================
// VISTA: NUEVA COTIZACIÓN
// ==========================================


console.log('📍 LLEGAMOS A LA SECCIÓN NUEVA COTIZACIÓN');

// Abrir formulario de nueva cotización
btnNuevaCotizacion?.addEventListener('click', async () => {

    console.log('🟢 CLICK EN NUEVA COTIZACIÓN');

    vistaDashboard.classList.add('view-hidden');
    vistaCotizaciones.classList.add('view-hidden');
    vistaOrdenes.classList.add('view-hidden');
    await cargarClientesParaCotizacion();
    await cargarTarifasCotizacion();

    vistaNuevaCotizacion.classList.remove('view-hidden');

    pageTitle.textContent = 'Nueva cotización';
    pageDescription.textContent =
        'Registrar una nueva solicitud de cotización';
});


// Botón volver
btnCancelarCotizacion?.addEventListener('click', () => {

    vistaNuevaCotizacion.classList.add('view-hidden');

    if (tienePermisoOperativo('cotizador') && !esAdministradorSesion()) {
    mostrarVista('ordenes-activas');
} else if (esAdministradorSesion()) {
    mostrarVista('cotizaciones');
} else {
    mostrarVista('dashboard');
}

});


// Botón cancelar del formulario
btnCancelarCotizacionForm?.addEventListener('click', () => {

    vistaNuevaCotizacion.classList.add('view-hidden');

    document
        .getElementById('formNuevaCotizacion')
        ?.reset();

    if (tienePermisoOperativo('cotizador') && !esAdministradorSesion()) {
    mostrarVista('ordenes-activas');
} else if (esAdministradorSesion()) {
    mostrarVista('cotizaciones');
} else {
    mostrarVista('dashboard');
}

});


// ==========================================
// GUARDAR NUEVA COTIZACIÓN
// ==========================================
console.log('📝 Listener de nueva cotización cargado');

document
.getElementById('formNuevaCotizacion')
    ?.addEventListener('submit', async function (event) {

        event.preventDefault();
        console.log('🔥 BOTÓN GUARDAR COTIZACIÓN PRESIONADO');
        try {

const datosCotizacion = {

    // =========================
    // CLIENTE SELECCIONADO
    // =========================

    id_cliente:
        Number(
            document
                .getElementById('cotizacionIdCliente')
                .value
        ),


    // =========================
    // DATOS DE LA COTIZACIÓN
    // =========================

    tipo_producto:
        document
            .getElementById('cotizacionProducto')
            .value
            .trim(),

    tamaño:
        document
            .getElementById('cotizacionTamano')
            .value
            .trim(),

    material:
        document
            .getElementById('cotizacionMaterial')
            .value
            .trim(),

    impresion:
        document
            .getElementById('cotizacionImpresion')
            .value
            .trim(),

    color:
        document
            .getElementById('cotizacionImpresion')
            .value
            .trim(),

    caras:
    document
        .getElementById('cotizacionCaras')
        .value
        .trim(),
        
    acabado:
        document
            .getElementById('cotizacionAcabado')
            .value
            .trim(),

    sangrado:
        document
            .getElementById('cotizacionSangrado')
            .value
            .trim(),

    cantidad:
        Number(
            document
                .getElementById('cotizacionCantidad')
                .value
        ),

    fecha_requerida:
        document
            .getElementById('cotizacionFecha')
            .value,

    hora_requerida:
        document
            .getElementById('cotizacionHora')
            .value,

    observaciones:
        document
            .getElementById('cotizacionObservaciones')
            .value
            .trim()

};



            const respuesta =
                await fetchSeguro(
                    '/api/cotizaciones',
                    {
                        method: 'POST',

                        headers: {
                            'Content-Type': 'application/json'
                        },

                        body:
                            JSON.stringify(
                                datosCotizacion
                            )
                    }
                );


            const datos =
                await respuesta.json();

                console.log('📦 Respuesta del servidor:', datos);

            if (!respuesta.ok) {

                throw new Error(
                    datos.error ||
                    'No se pudo crear la cotización'
                );

            }


            mostrarNotificacion(
                `Cotización ${datos.cotizacion?.codigo_cotizacion || 'creada'} creada correctamente.`,
                { tipo: 'exito', titulo: 'Cotización registrada' }
            );

            // Limpiar formulario
            document
                .getElementById('formNuevaCotizacion')
                .reset();


            // Volver a la lista
            // Después de crear la cotización:
            // el cotizador va a "Pendientes de diseñador",
            // el resto de roles vuelve al dashboard.
            if (tienePermisoOperativo('cotizador')) {

                mostrarVista('cotizaciones-diseno');

                // Dejar abierto el submenú y resaltar la opción
                submenuCotizaciones?.classList.add('abierto');

                submenuItems.forEach(subitem => {
                    subitem.classList.toggle(
                        'active',
                        subitem.dataset.view === 'cotizaciones-diseno'
                    );
                });

            } else {

                mostrarVista('dashboard');

            }


        } catch (error) {

            console.error(
                '❌ Error creando cotización:',
                error
            );

            mostrarNotificacion(error.message || 'No se pudo crear la cotización.', {
                tipo: 'error',
                titulo: 'No se pudo crear la cotización'
            });

        }

    });

    // ==========================================
// BUSCADOR DE CLIENTES PARA COTIZACIÓN
// ==========================================

const inputBusquedaCliente =
    document.getElementById('cotizacionClienteBusqueda');

const resultadosBusquedaClientes =
    document.getElementById('resultadosBusquedaClientes');

const inputIdCliente =
    document.getElementById('cotizacionIdCliente');

const inputNombreCliente =
    document.getElementById('cotizacionClienteNombre');

const inputTelefonoCliente =
    document.getElementById('cotizacionClienteTelefono');

const inputCorreoCliente =
    document.getElementById('cotizacionClienteCorreo');


let clientesDisponibles = [];


// ==========================================
// CARGAR CLIENTES
// ==========================================

async function cargarClientesParaCotizacion() {

    try {

        const respuesta =
            await fetchSeguro('/api/clientes?pagina=1&porPagina=100');

        const datos =
            await respuesta.json();


        if (!respuesta.ok) {

            throw new Error(
                datos.error ||
                'No se pudieron cargar los clientes'
            );

        }


        clientesDisponibles =
            datos.clientes || [];


        console.log(
            '👥 Clientes cargados:',
            clientesDisponibles
        );


    } catch (error) {

        console.error(
            '❌ Error cargando clientes:',
            error
        );

    }

}


// ==========================================
// BUSCAR CLIENTES
// ==========================================

inputBusquedaCliente?.addEventListener(
    'input',
    function () {

        const texto =
            this.value
                .trim()
                .toLowerCase();


        resultadosBusquedaClientes.innerHTML = '';


        if (!texto) {

            return;

        }


        const resultados =
            clientesDisponibles.filter(cliente =>
                cliente.nombre
                    .toLowerCase()
                    .includes(texto)
            );


        if (resultados.length === 0) {

            resultadosBusquedaClientes.innerHTML = `
                <div class="resultado-cliente-vacio">
                    No se encontraron clientes.
                </div>
            `;

            return;

        }


        resultados.forEach(cliente => {

            const elemento =
                document.createElement('div');

            elemento.classList.add(
                'resultado-cliente'
            );


            elemento.innerHTML = `
                <strong>
                    ${cliente.nombre}
                </strong>

                <span>
                    ${cliente.telefono}
                </span>

                <span>
                    ${cliente.correo}
                </span>
            `;


            elemento.addEventListener(
                'click',
                () => {

                    seleccionarCliente(cliente);

                }
            );


            resultadosBusquedaClientes.appendChild(
                elemento
            );

        });

    }
);


// ==========================================
// SELECCIONAR CLIENTE
// ==========================================

function seleccionarCliente(cliente) {

    inputIdCliente.value =
        cliente.id_cliente;


    inputBusquedaCliente.value = '';


    inputNombreCliente.value =
        cliente.nombre;


    inputTelefonoCliente.value =
        cliente.telefono;


    inputCorreoCliente.value =
        cliente.correo;


    resultadosBusquedaClientes.innerHTML = '';


    console.log(
        '👤 Cliente seleccionado:',
        cliente
    );

}


document
    .getElementById('btnVolverCotizaciones')
    ?.addEventListener('click', () => {
        mostrarVista(vistaAnteriorCotizacion);
    });


// ==========================================
// CARGAR CLIENTES AL ABRIR NUEVA COTIZACIÓN
// ==========================================


window.volverOrdenes = function() {
    mostrarVista(vistaAnteriorOT);
};

async function cargarCotizacionesDiseno() {

    try {

        const respuesta =
            await fetchSeguro('/api/cotizaciones/diseno-pendientes');

        const cotizaciones =
            await respuesta.json();

        if (!respuesta.ok) {
            throw new Error(
                cotizaciones.error ||
                'No se pudieron cargar las cotizaciones'
            );
        }

        const cuerpo =
            document.getElementById(
                'tablaCotizacionesDiseno'
            );

        cuerpo.innerHTML = '';

        if (cotizaciones.length === 0) {

            cuerpo.innerHTML = `
                <tr>
                    <td colspan="8">
                        No hay cotizaciones pendientes de evaluación.
                    </td>
                </tr>
            `;

            return;
        }

        cotizaciones.forEach(cotizacion => {

            const fila =
                document.createElement('tr');

            fila.innerHTML = `
                <td>${cotizacion.codigo_cotizacion}</td>

                <td>${cotizacion.tipo_producto}</td>

                <td>${cotizacion.tamaño}</td>

                <td>${cotizacion.material}</td>

                <td>${cotizacion.cantidad}</td>

                <td>
                    S/ ${Number(
                        cotizacion.costo_produccion
                    ).toFixed(2)}
                </td>

                <td>
                    ${cotizacion.fecha_requerida}
                    ${cotizacion.hora_requerida}
                </td>

                <td>
                    <button
                        class="btn-primary"
                        onclick="abrirCotizacionDiseno(${cotizacion.id_cotizacion})">
                        Cotizar
                    </button>
                </td>
            `;

            cuerpo.appendChild(fila);
        });

    } catch (error) {

        console.error(
            '❌ Error cargando cotizaciones de diseño:',
            error
        );

    }
}

async function abrirCotizacionDiseno(id) {

    try {

        const respuesta =
            await fetchSeguro(`/api/cotizaciones/${id}`);

        const cotizacion =
            await respuesta.json();

        if (!respuesta.ok) {
            throw new Error(
                cotizacion.error ||
                'No se pudo obtener la cotización'
            );
        }

        vistaCotizarManoObra.classList.add(
            'view-hidden'
        );

        vistaDetalleCotizacionDiseno.classList.remove(
            'view-hidden'
        );

        pageTitle.textContent =
            'Cotizar mano de obra';

        pageDescription.textContent =
            'Evaluación del costo de diseño';

        const detalle =
            document.getElementById(
                'detalleCotizacionDiseno'
            );

        detalle.innerHTML = `

            <div class="detail-grid">

                <div>
                    <strong>Código:</strong>
                    ${cotizacion.codigo_cotizacion}
                </div>

                <div>
                    <strong>Producto:</strong>
                    ${cotizacion.tipo_producto}
                </div>

                <div>
                    <strong>Tamaño:</strong>
                    ${cotizacion.tamaño}
                </div>

                <div>
                    <strong>Material:</strong>
                    ${cotizacion.material}
                </div>

                <div>
                    <strong>Impresión:</strong>
                    ${cotizacion.impresion}
                </div>

                <div>
                    <strong>Color:</strong>
                    ${cotizacion.color}
                </div>

                <div>
                    <strong>Acabado:</strong>
                    ${cotizacion.acabado || 'Sin acabado'}
                </div>

                <div>
                    <strong>Sangrado:</strong>
                    ${cotizacion.sangrado || 'No especificado'}
                </div>

                <div>
                    <strong>Cantidad:</strong>
                    ${cotizacion.cantidad}
                </div>

                <div>
                    <strong>Fecha requerida:</strong>
                    ${cotizacion.fecha_requerida}
                </div>

                <div>
                    <strong>Hora requerida:</strong>
                    ${cotizacion.hora_requerida}
                </div>

            </div>

            <hr>

            <div class="panel">

                <h3>Evaluación de mano de obra</h3>

                <p>
                Costo de producción:
                <strong>
                    S/ ${Number(
                        cotizacion.costo_produccion || 0
                    ).toFixed(2)}
                </strong>
            </p>

            <p>
                Mano de obra sugerida por el sistema (25%):
                <strong>
                    S/ ${(
                        Number(cotizacion.costo_produccion || 0) * 0.25
                    ).toFixed(2)}
                </strong>
            </p>

            <div style="margin-top: 20px;">

                <label for="manoObraPropuesta">
                    Mano de obra propuesta por el diseñador
                </label>

                <div style="display: flex; align-items: center; gap: 8px; margin-top: 8px;">

                    <span>S/</span>

                    <input
                        type="number"
                        id="manoObraPropuesta"
                        min="0"
                        step="0.01"
                        value="${(
                            Number(cotizacion.costo_produccion || 0) * 0.25
                        ).toFixed(2)}"
                    >

                </div>

            </div>

            <div style="margin-top: 20px;">

                <button
                    type="button"
                    class="btn-primary"
                    onclick="enviarPropuestaDiseno(${cotizacion.id_cotizacion})">
                    Enviar propuesta
                </button>

                <button
                    type="button"
                    class="btn-secondary"
                    onclick="volverCotizacionesDiseno()">
                    Volver
                </button>

            </div>

            </div>
        `;

    } catch (error) {

        console.error(
            '❌ Error abriendo cotización de diseño:',
            error
        );

        mostrarNotificacion(error.message || 'Error al abrir la cotización', {
            tipo: 'error',
            titulo: 'No se pudo abrir la cotización'
        });
    }
}

function volverCotizacionesDiseno() {

    vistaDetalleCotizacionDiseno.classList.add(
        'view-hidden'
    );

    vistaCotizarManoObra.classList.remove(
        'view-hidden'
    );

    pageTitle.textContent =
        'Cotizar mano de obra';

    pageDescription.textContent =
        'Evaluación de mano de obra de diseño';

    cargarCotizacionesDiseno();
}

async function enviarPropuestaDiseno(id) {

    try {

        const input =
            document.getElementById(
                'manoObraPropuesta'
            );

        if (!input) {
            throw new Error(
                'No se encontró el monto de mano de obra'
            );
        }

        const manoObra =
            Number(input.value);

        if (
            !Number.isFinite(manoObra) ||
            manoObra < 0
        ) {
            mostrarNotificacion('Ingrese un monto válido de mano de obra.', {
                tipo: 'advertencia',
                titulo: 'Monto no válido'
            });
            return;
        }

        const respuesta =
            await fetchSeguro(
                `/api/cotizaciones/${id}/propuesta-diseno`,
                {
                    method: 'PUT',
                    headers: {
                        'Content-Type':
                            'application/json'
                    },
                    body: JSON.stringify({
                        mano_obra_diseño:
                            manoObra
                    })
                }
            );

        const datos =
            await respuesta.json();

        if (!respuesta.ok) {
            throw new Error(
                datos.error ||
                'No se pudo enviar la propuesta'
            );
        }

        mostrarNotificacion('Propuesta de mano de obra enviada correctamente.', {
            tipo: 'exito',
            titulo: 'Propuesta enviada'
        });

        vistaDetalleCotizacionDiseno.classList.add(
            'view-hidden'
        );

        vistaCotizarManoObra.classList.remove(
            'view-hidden'
        );

        await cargarCotizacionesDiseno();

    } catch (error) {

        console.error(
            '❌ Error enviando propuesta de diseño:',
            error
        );

        mostrarNotificacion(error.message || 'No se pudo enviar la propuesta.', {
            tipo: 'error',
            titulo: 'No se pudo enviar la propuesta'
        });
    }
}

async function cargarCotizacionesPendientesDisenador() {

    try {

        const respuesta =
            await fetchSeguro(
                '/api/cotizaciones/pendientes-disenador'
            );

        const cotizaciones =
            await respuesta.json();

        if (!respuesta.ok) {
            throw new Error(
                cotizaciones.error ||
                'No se pudieron cargar las cotizaciones'
            );
        }

        const cuerpo =
            document.getElementById(
                'tablaCotizacionesDisenoCotizador'
            );

        cuerpo.innerHTML = '';

        if (cotizaciones.length === 0) {

            cuerpo.innerHTML = `
                <tr>
                    <td colspan="7">
                        No hay cotizaciones pendientes de diseñador.
                    </td>
                </tr>
            `;

            return;
        }

        cotizaciones.forEach(cotizacion => {

            const fila =
                document.createElement('tr');

            fila.innerHTML = `
                <td>${cotizacion.codigo_cotizacion}</td>
                <td>${cotizacion.cliente}</td>
                <td>${cotizacion.tipo_producto}</td>
                <td>${cotizacion.cantidad}</td>
                <td>
                    S/
                    ${Number(
                        cotizacion.costo_produccion
                    ).toFixed(2)}
                </td>
                <td>
                    ${cotizacion.fecha_requerida}
                    ${cotizacion.hora_requerida}
                </td>
                <td>
                    ${cotizacion.estado}
                </td>
            `;

            cuerpo.appendChild(fila);

        });

    } catch (error) {

        console.error(
            '❌ Error cargando pendientes de diseñador:',
            error
        );
    }
}

async function cargarCotizacionesPendientesAprobacion() {

    try {

        const respuesta =
            await fetchSeguro(
                '/api/cotizaciones/pendientes-aprobacion'
            );

        const cotizaciones =
            await respuesta.json();

        if (!respuesta.ok) {
            throw new Error(
                cotizaciones.error ||
                'No se pudieron cargar las cotizaciones'
            );
        }

        const cuerpo =
            document.getElementById(
                'tablaCotizacionesAprobacion'
            );

        cuerpo.innerHTML = '';

        if (cotizaciones.length === 0) {

            cuerpo.innerHTML = `
                <tr>
                    <td colspan="7">
                        No hay cotizaciones pendientes de aprobación.
                    </td>
                </tr>
            `;

            return;
        }

        cotizaciones.forEach(cotizacion => {

            const fila =
                document.createElement('tr');

            fila.innerHTML = `
                <td>${cotizacion.codigo_cotizacion}</td>
                <td>${cotizacion.cliente}</td>
                <td>${cotizacion.tipo_producto}</td>

                <td>
                    S/
                    ${Number(
                        cotizacion.costo_produccion
                    ).toFixed(2)}
                </td>

                <td>
                    S/
                    ${Number(
                        cotizacion.mano_obra_diseño
                    ).toFixed(2)}
                </td>

                <td>
                    S/
                    ${Number(
                        cotizacion.total
                    ).toFixed(2)}
                </td>

                <td>
                    <button
                        class="btn-primary"
                        onclick="verCotizacionAprobacion(
                            ${cotizacion.id_cotizacion}
                        )">
                        Revisar
                    </button>
                </td>
            `;

            cuerpo.appendChild(fila);

        });

    } catch (error) {

        console.error(
            '❌ Error cargando pendientes de aprobación:',
            error
        );
    }
}


async function cargarHistorialAprobadas() {

    try {

        const respuesta =
            await fetchSeguro(
                '/api/cotizaciones/historial/aprobadas'
            );

        const cotizaciones =
            await respuesta.json();

        if (!respuesta.ok) {
            throw new Error(
                cotizaciones.error ||
                'No se pudieron cargar las aprobadas'
            );
        }

        const cuerpo =
            document.getElementById(
                'tablaHistorialAprobadas'
            );

        cuerpo.innerHTML = '';

        if (cotizaciones.length === 0) {

            cuerpo.innerHTML = `
                <tr>
                    <td colspan="8">
                        No hay cotizaciones aprobadas.
                    </td>
                </tr>
            `;

            return;
        }

        cotizaciones.forEach(cotizacion => {

            const fila =
                document.createElement('tr');

            fila.innerHTML = `
                <td>${cotizacion.codigo_cotizacion}</td>

                <td>${cotizacion.cliente}</td>

                <td>${cotizacion.tipo_producto}</td>

                <td>${cotizacion.cantidad}</td>

                <td>
                    S/
                    ${Number(
                        cotizacion.total
                    ).toFixed(2)}
                </td>

                <td>${cotizacion.estado}</td>

                <td>${cotizacion.fecha_actualizacion}</td>

                <td>
                    <button
                        class="btn-primary"
                        onclick="verCotizacion(
                            ${cotizacion.id_cotizacion}
                        )">
                        Ver detalle
                    </button>
                </td>
            `;

            cuerpo.appendChild(fila);

        });

    } catch (error) {

        console.error(
            '❌ Error cargando aprobadas:',
            error
        );

    }

}


async function cargarHistorialRechazadas() {

    try {

        const respuesta =
            await fetchSeguro(
                '/api/cotizaciones/historial/rechazadas'
            );

        const cotizaciones =
            await respuesta.json();

        if (!respuesta.ok) {
            throw new Error(
                cotizaciones.error ||
                'No se pudieron cargar las rechazadas'
            );
        }

        const cuerpo =
            document.getElementById(
                'tablaHistorialRechazadas'
            );

        cuerpo.innerHTML = '';

        if (cotizaciones.length === 0) {

            cuerpo.innerHTML = `
                <tr>
                    <td colspan="8">
                        No hay cotizaciones rechazadas.
                    </td>
                </tr>
            `;

            return;
        }

        cotizaciones.forEach(cotizacion => {

            const fila =
                document.createElement('tr');

            fila.innerHTML = `
                <td>${cotizacion.codigo_cotizacion}</td>

                <td>${cotizacion.cliente}</td>

                <td>${cotizacion.tipo_producto}</td>

                <td>${cotizacion.cantidad}</td>

                <td>
                    S/
                    ${Number(
                        cotizacion.total
                    ).toFixed(2)}
                </td>

                <td>${cotizacion.estado}</td>

                <td>${cotizacion.fecha_actualizacion}</td>

                <td>
                    <button
                        class="btn-primary"
                        onclick="verCotizacion(
                            ${cotizacion.id_cotizacion}
                        )">
                        Ver detalle
                    </button>
                </td>
            `;

            cuerpo.appendChild(fila);

        });

    } catch (error) {

        console.error(
            '❌ Error cargando rechazadas:',
            error
        );

    }

}

// ==========================================
// CONSOLA — PNF-03 / PNF-06 (solo localhost)
// ==========================================

function registrarUtilidadesConsolaPruebasSesion() {
    const esLocal =
        location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!esLocal) return;

    async function logFetchEtiquetado(etiqueta, url, opciones = {}) {
        const metodo = (opciones.method || 'GET').toUpperCase();
        const respuesta = await fetchSeguro(url, opciones);
        let cuerpoTexto = '';
        try {
            cuerpoTexto = await respuesta.clone().text();
        } catch {
            cuerpoTexto = '';
        }
        let cuerpo = cuerpoTexto;
        try {
            cuerpo = JSON.parse(cuerpoTexto);
        } catch {
            cuerpo = cuerpoTexto.slice(0, 300);
        }
        const resumen = {
            paso: etiqueta,
            metodo,
            url,
            status: respuesta.status,
            ok: respuesta.ok,
            cuerpo
        };
        const color = respuesta.status === 401 ? '#f84' : respuesta.status === 200 ? '#6c6' : '#fc6';
        console.log(`%c[PNF] ${etiqueta}`, `color:${color};font-weight:bold`, resumen);
        return resumen;
    }

    window.pruebaApiProtegida = () => logFetchEtiquetado('GET /api/protegida', '/api/protegida');
    window.pruebaApiPerfil = () => logFetchEtiquetado('GET /api/perfil', '/api/perfil');

    window.pruebaSesionPnf06 = async () => {
        console.log('%c[PNF-06] Paso 1 — con sesión (esperado 200 en /api/protegida)', 'color:#6c6;font-weight:bold');
        await logFetchEtiquetado('1 · protegida', '/api/protegida');
        console.log('%c[PNF-06] Paso 2 — cerrar sesión (esperado 200 en POST /api/logout)', 'color:#6c6;font-weight:bold');
        await logFetchEtiquetado('2 · logout', '/api/logout', { method: 'POST' });
        console.log('%c[PNF-06] Paso 3 — sin sesión (esperado 401)', 'color:#6c6;font-weight:bold');
        await logFetchEtiquetado('3 · protegida', '/api/protegida');
        await logFetchEtiquetado('3 · perfil', '/api/perfil');
        console.log(
            '%c[PNF-06] Terminado. Captura esta consola y la pestaña Red (Preserve log).',
            'color:#0af;font-weight:bold'
        );
    };

    window.pruebaSinSesionPnf03 = async () => {
        console.log('%c[PNF-03] Sin login — rutas protegidas (esperado 401)', 'color:#f84;font-weight:bold');
        for (const url of ['/api/protegida', '/api/dashboard', '/api/ordenes-trabajo?pagina=1']) {
            await logFetchEtiquetado(`sin sesión · ${url}`, url);
        }
    };

    console.info(
        '%c[PNF] Comandos de consola:\n' +
            '  pruebaApiProtegida()\n' +
            '  pruebaApiPerfil()\n' +
            '  pruebaSesionPnf06()   ← secuencia completa logout + 401\n' +
            '  pruebaSinSesionPnf03()  ← en ventana privada sin login',
        'color:#0af'
    );
}

registrarUtilidadesConsolaPruebasSesion();

// ==========================================
// RESTAURAR SESIÓN AL RECARGAR
// ==========================================

window.addEventListener('DOMContentLoaded', comprobarSesion);

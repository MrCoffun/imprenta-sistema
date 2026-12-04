const express = require('express');
const { rateLimit } = require('express-rate-limit');
const helmet = require('helmet');
const session = require('express-session');
const conectarMongoDB = require('./mongodb');
const Usuario = require('./models/Usuario');
const { normalizarRolOperativo, cambiarRolOperativo } = require('./roles-usuarios');
const Cliente = require('./models/Cliente');
const Tarifa = require('./models/Tarifa');
const Cotizacion = require('./models/Cotizacion');
const { guardarManoObraPendiente } = require('./mano-obra-cotizacion');
const OrdenTrabajo = require('./models/OrdenTrabajo');
const { resumenOTCotizador } = require('./resumen-ot-cotizador');
const Contador = require('./models/Contador');
const Diseno = require('./models/Diseno');
const Archivo = require('./models/Archivo');
const { rolesHistorialOT, puedeConsultarHistorialOT } = require('./autorizacion-historial-ot');
const { limiteArchivoOT, rolesLecturaArchivosOT, validarArchivoOT, validarDatosDisenoArchivo } = require('./archivos-ot');
const mongoose = require('mongoose');
const crearConfiguracionSesion = require('./configuracion-sesion');
const { comprobarRequisitosAvance, validarMotivoDevolucion } = require('./requisitos-avance-ot');
const { estadosOT, estadosHistorialOT, estadosActivosPorRol, permiteCambiarEstadoOT, areaResponsableOT } = require('./estados-ot');
const { randomBytes, timingSafeEqual } = require('node:crypto');
const path = require('path');
const { esSuperadmin, normalizarRolCuenta } = require('./superadmin');

const app = express();
const PORT = process.env.PORT || 3000;

// Cabeceras HTTP de seguridad
app.use(helmet({
    contentSecurityPolicy: {
        reportOnly: false,
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", "https://cdn.jsdelivr.net"],
            scriptSrcAttr: ["'unsafe-inline'"],
            styleSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net"],
            imgSrc: ["'self'", "data:"],
            connectSrc: ["'self'", "https://cdn.jsdelivr.net"],
            objectSrc: ["'none'"],
            frameAncestors: ["'self'"],
            upgradeInsecureRequests: null
        }
    },
    strictTransportSecurity: process.env.NODE_ENV === 'production'
}));

app.use(express.json());
const configuracionSesion = crearConfiguracionSesion();
// Permite reconocer que la página publicada usa una conexión segura.
if (configuracionSesion.confiarProxy) app.set('trust proxy', 1);
app.use(session(configuracionSesion.opciones));

// nicole estubo aqui: mide la demora de cada API sin alterar la respuesta.
const { registrarLlamadaApi, obtenerMapaApis } = require('./mapa-apis');
const { obtenerMapaCpu, iniciarMuestreoCpu } = require('./mapa-cpu');
const { obtenerMapaRecursos, iniciarMuestreoRecursos } = require('./mapa-recursos');
const { registrarMuestra, obtenerMetricasProcesos, listarEventosHistorial } = require('./metricas-procesos');
const { opcionesFechaDesdeQuery } = require('./fecha-historial');
const {
    listarEscenarios,
    listarCatalogoPruebas,
    obtenerEstadoPrueba,
    iniciarPruebaCarga,
    cancelarPruebaCarga,
    obtenerPruebaParaInforme,
    k6Disponible,
    VUS_PERMITIDOS,
    DURACIONES_PERMITIDAS,
    UMBRALES
} = require('./pruebas-carga');
const {
    listarPoliticasMonitoreo,
    listarEvidenciasMonitoreo,
    registrarEvidenciaMonitoreo
} = require('./politicas-monitoreo');
const { generarInformeGerencia } = require('./informe-pruebas');
const { consultarTraficoDia } = require('./trafico-api-persistencia');
const { ejecutarLimpiezaMonitoreo } = require('./limpieza-monitoreo');

app.use('/api', (req, res, next) => {
    const ruta = String(req.originalUrl || '').split('?')[0];

    if (ruta.startsWith('/api/procesos/')) {
        return next();
    }

    const inicio = process.hrtime.bigint();
    const jsonOriginal = res.json.bind(res);

    // nicole estubo aqui: guarda el mensaje real del error para el detalle.
    res.json = body => {
        if (
            res.statusCode >= 400 &&
            body &&
            typeof body === 'object' &&
            !Array.isArray(body)
        ) {
            if (typeof body.error === 'string') res.locals.mensajeError = body.error;
            else if (typeof body.mensaje === 'string') res.locals.mensajeError = body.mensaje;
            else if (typeof body.message === 'string') res.locals.mensajeError = body.message;
            if (typeof body.codigo === 'string') res.locals.codigoError = body.codigo;
        }
        return jsonOriginal(body);
    };

    res.on('finish', () => {
        const duracionMs = Number(process.hrtime.bigint() - inicio) / 1e6;
        registrarLlamadaApi({
            metodo: req.method,
            ruta,
            estado: res.statusCode,
            duracionMs
        });
        registrarMuestra({
            metodo: req.method,
            ruta,
            estado: res.statusCode,
            duracionMs,
            mensaje: res.locals.mensajeError || null,
            codigoError: res.locals.codigoError || null
        });
    });

    next();
});

// Generación de tokens CSRF asociados a la sesión
app.get('/api/csrf-token', (req, res) => {
    if (!req.session.csrfToken) {
        req.session.csrfToken = randomBytes(32).toString('hex');
    }

    res.set('Cache-Control', 'no-store');

    res.json({
        csrfToken: req.session.csrfToken
    });
});

// Protección de solicitudes que modifican información
app.use('/api', (req, res, next) => {
    const metodosSeguros = ['GET', 'HEAD', 'OPTIONS'];

    if (metodosSeguros.includes(req.method)) {
        return next();
    }

    const tokenSesion = req.session.csrfToken;
    const tokenRecibido = req.get('X-CSRF-Token');

    if (
        typeof tokenSesion !== 'string' ||
        typeof tokenRecibido !== 'string' ||
        !/^[a-f0-9]{64}$/.test(tokenSesion) ||
        !/^[a-f0-9]{64}$/.test(tokenRecibido)
    ) {
        return res.status(403).json({
            error: 'Token CSRF ausente o inválido',
            codigo: 'CSRF_INVALIDO'
        });
    }

    const tokenValido = timingSafeEqual(
        Buffer.from(tokenSesion, 'hex'),
        Buffer.from(tokenRecibido, 'hex')
    );

    if (!tokenValido) {
        return res.status(403).json({
            error: 'Token CSRF inválido',
            codigo: 'CSRF_INVALIDO'
        });
    }

    next();
});

const bcrypt = require('bcryptjs');

// Normalizar nombres de cuenta sin alterar los datos personales del usuario.
function normalizarNombreUsuario(valor) {
    return String(valor || '').trim().toLocaleLowerCase('es-PE');
}

// Inicializar el contador por encima de los IDs que ya existen en MongoDB.
async function inicializarContadorUsuarios() {
    const ultimoUsuario = await Usuario.findOne()
        .sort({ id_usuario: -1 })
        .select('id_usuario')
        .lean();

    const secuenciaActual = Number(ultimoUsuario?.id_usuario || 0);

    try {
        await Contador.updateOne(
            { _id: 'usuario' },
            { $max: { secuencia: secuenciaActual } },
            { upsert: true }
        );
    } catch (error) {
        // Si dos instancias inician a la vez, la primera puede crear el contador.
        if (error.code !== 11000) throw error;

        await Contador.updateOne(
            { _id: 'usuario' },
            { $max: { secuencia: secuenciaActual } }
        );
    }
}

async function obtenerSiguienteIdUsuario() {
    const contador = await Contador.findOneAndUpdate(
        { _id: 'usuario' },
        { $inc: { secuencia: 1 } },
        { new: true }
    ).lean();

    if (!contador) {
        throw new Error('El contador de usuarios no está inicializado');
    }

    return contador.secuencia;
}


// ==========================================
// MODELO - LOGS DE ÓRDENES DE TRABAJO
// ==========================================

const LogOT = mongoose.model(
    'LogOT',
    new mongoose.Schema(
        {
            id_logs: Number,
            id_ot: Number,
            id_usuario: Number,
            tipo_evento: String,
            estado_anterior: String,
            estado_nuevo: String,
            detalle_evento: String,
            fecha_hora: String
        },
        {
            collection: 'logs_ot'
        }
    )
);

// Protección contra intentos excesivos de autenticación
const limitadorLogin = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    message: {
        error: 'Demasiados intentos de inicio de sesión. Intente nuevamente en 15 minutos.'
    }
});

// ==========================================
// USUARIOS DE PRUEBA POR ROL
// ==========================================


app.post('/api/login', limitadorLogin, async (req, res) => {
    try {
        const { usuario, contraseña } = req.body;

        if (!usuario || !contraseña) {
            return res.status(400).json({
                error: 'Usuario y contraseña son obligatorios'
            });
        }

        // Rechazar contraseñas demasiado largas antes de compararlas.
        if (typeof contraseña !== 'string' || Buffer.byteLength(contraseña, 'utf8') > 72) {
            return res.status(401).json({
                error: 'Usuario o contraseña incorrectos'
            });
        }

        const user = await Usuario.findOne({
            $expr: {
                $eq: [{ $toLower: '$usuario' }, normalizarNombreUsuario(usuario)]
            }
        }).select('+contraseña');

        if (!user || !user.estado) {
            return res.status(401).json({
                error: 'Usuario o contraseña incorrectos'
            });
        }

        const contraseñaValida =
            await bcrypt.compare(contraseña, user.contraseña);

        if (!contraseñaValida) {
            return res.status(401).json({
                error: 'Usuario o contraseña incorrectos'
            });
        }

        // Crear una sesión nueva para que la anterior deje de servir.
        await new Promise((resolve, reject) => {
            req.session.regenerate(error => error ? reject(error) : resolve());
        });

        // Recordar qué sesiones son válidas para esta cuenta.
        req.session.versionSesion = user.version_sesion ?? 0;
        req.session.user = {
            id: user.id_usuario,
            nombre: `${user.nombres} ${user.apellidos}`,
            usuario: user.usuario,
            rol: user.rol
        };

        // Guardar la sesión antes de informar que el ingreso fue correcto.
        await new Promise((resolve, reject) => {
            req.session.save(error => error ? reject(error) : resolve());
        });

        res.json({
            mensaje: 'Inicio de sesión correcto',
            usuario: req.session.user
        });

    } catch (error) {
        console.error('❌ Error en login:', error);

        res.status(500).json({
            error: 'Error interno al iniciar sesión'
        });
    }
});

function urlBaseDesdeRequest(req) {
    const host = req.get('host');
    if (!host) {
        const puerto = Number(process.env.PORT) || 3000;
        return `http://127.0.0.1:${puerto}`;
    }
    const https = req.secure === true
        || String(req.get('x-forwarded-proto') || '').split(',')[0].trim() === 'https';
    return `${https ? 'https' : 'http'}://${host}`;
}

function invalidarSesionLocal(req, res) {
    req.session.destroy(error => {
        if (error) console.error('❌ Error invalidando sesión inactiva:', error);
    });
    if (res) res.clearCookie('connect.sid');
}

async function evaluarSesion(req) {
    if (!req.session?.user) {
        return { activa: false, usuario: null, caduca: false };
    }

    const idUsuario = Number(req.session.user.id);
    const usuario = Number.isSafeInteger(idUsuario)
        ? await Usuario.findOne({ id_usuario: idUsuario })
            .select('id_usuario nombres apellidos usuario rol estado version_sesion')
            .lean()
        : null;

    const versionCuenta = usuario?.version_sesion ?? 0;
    const versionSesion = req.session.versionSesion ?? 0;

    if (!usuario || usuario.estado !== true ||
        !Number.isSafeInteger(versionCuenta) || versionCuenta < 0 ||
        !Number.isSafeInteger(versionSesion) || versionSesion < 0 ||
        versionCuenta !== versionSesion) {
        return { activa: false, usuario: null, caduca: true };
    }

    return { activa: true, usuario };
}

app.get('/api/sesion', async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store');
        const resultado = await evaluarSesion(req);
        if (!resultado.activa) {
            if (resultado.caduca) invalidarSesionLocal(req, res);
            return res.json({ activa: false });
        }

        const usuarioBd = resultado.usuario;
        const usuario = {
            id: usuarioBd.id_usuario,
            nombre: `${usuarioBd.nombres} ${usuarioBd.apellidos}`,
            usuario: usuarioBd.usuario,
            rol: usuarioBd.rol
        };
        req.session.user = usuario;
        res.json({ activa: true, usuario });
    } catch (error) {
        console.error('❌ Error consultando la sesión:', error);
        res.status(500).json({ error: 'No se pudo consultar la sesión' });
    }
});

app.get('/api/perfil', async (req, res) => {
    try {
        const usuario = await obtenerCuentaSesionActiva(req, res);
        if (!usuario) return;

        req.session.user = {
            id: usuario.id_usuario,
            nombre: `${usuario.nombres} ${usuario.apellidos}`,
            usuario: usuario.usuario,
            rol: usuario.rol
        };

        res.json({ usuario: req.session.user });
    } catch (error) {
        console.error('❌ Error consultando el perfil:', error);
        res.status(500).json({ error: 'No se pudo consultar el perfil' });
    }
});

app.post('/api/logout', (req, res) => {

    req.session.destroy(error => {

        if (error) {
            console.error('❌ Error cerrando sesión:', error);

            return res.status(500).json({
                error: 'No se pudo cerrar la sesión'
            });
        }

        res.clearCookie('connect.sid');

        res.json({
            mensaje: 'Sesión cerrada correctamente'
        });
    });
});

async function obtenerCuentaSesionActiva(req, res) {
    const resultado = await evaluarSesion(req);
    if (resultado.activa) return resultado.usuario;

    if (resultado.caduca) {
        invalidarSesionLocal(req, res);
        res.status(401).json({
            error: 'La sesión ya no está activa. Inicia sesión de nuevo.'
        });
        return null;
    }

    res.status(401).json({ error: 'Debes iniciar sesión' });
    return null;
}

async function auth(req, res, next) {
    try {
        const usuario = await obtenerCuentaSesionActiva(req, res);
        if (!usuario) return;
        next();
    } catch (error) {
        console.error('❌ Error validando la sesión:', error);
        res.status(500).json({ error: 'No se pudo validar la sesión' });
    }
}

function permitirRoles(...rolesPermitidos) {
    return async (req, res, next) => {
        try {
            const usuario = await obtenerCuentaSesionActiva(req, res);
            if (!usuario) return;

            // Usar el rol vigente de la base de datos en las solicitudes protegidas.
            const rolUsuario = normalizarRolCuenta(usuario.rol);
            const rolesNormalizados = rolesPermitidos
                .flat()
                .map(rol => normalizarRolCuenta(rol))
                .filter(Boolean);

            if (esSuperadmin(rolUsuario)) {
                req.session.user.rol = usuario.rol;
                return next();
            }

            if (!rolesNormalizados.includes(rolUsuario)) {
                return res.status(403).json({
                    error: 'No tienes permisos para realizar esta acción'
                });
            }

            req.session.user.rol = usuario.rol;
            next();
        } catch (error) {
            console.error('❌ Error verificando permisos:', error);
            res.status(500).json({ error: 'No se pudieron verificar los permisos' });
        }
    };
}

// nicole estubo aqui
app.get('/api/procesos/mapa', permitirRoles('administrador'), (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(obtenerMapaApis());
});

app.get('/api/procesos/cpu', permitirRoles('administrador'), (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(obtenerMapaCpu());
});

app.get('/api/procesos/metricas', permitirRoles('administrador'), async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store');
        const metricas = await obtenerMetricasProcesos({
            OrdenTrabajo,
            LogOT,
            mapaCpu: obtenerMapaCpu(),
            mapaRecursos: obtenerMapaRecursos()
        });
        res.json(metricas);
    } catch (error) {
        console.error('❌ Error leyendo métricas de procesos:', error);
        res.status(500).json({
            error: 'No se pudieron calcular las métricas del sistema'
        });
    }
});

// nicole estubo aqui: panel de pruebas de capacidad
app.get('/api/procesos/pruebas', permitirRoles('administrador'), async (req, res) => {
    const k6 = await k6Disponible();
    res.set('Cache-Control', 'no-store');
    const catalogo = listarCatalogoPruebas();
    res.json({
        modulos: catalogo.modulos,
        escenarios: catalogo.escenarios,
        rolesEjecucion: catalogo.rolesEjecucion,
        rolEjecucionPorDefecto: catalogo.rolEjecucionPorDefecto,
        propuestasCapacidad: catalogo.propuestasCapacidad,
        vus: VUS_PERMITIDOS,
        vusLibres: catalogo.vusLibres,
        vusDocumento: catalogo.vusDocumento,
        duraciones: DURACIONES_PERMITIDAS,
        duracionesLibres: catalogo.duracionesLibres,
        duracionDocumento: catalogo.duracionDocumento,
        umbrales: UMBRALES,
        k6,
        estado: obtenerEstadoPrueba()
    });
});

app.get('/api/procesos/pruebas/estado', permitirRoles('administrador'), (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(obtenerEstadoPrueba());
});

app.post('/api/procesos/pruebas/ejecutar', permitirRoles('administrador'), async (req, res) => {
    const baseUrl = urlBaseDesdeRequest(req);
    const resultado = await iniciarPruebaCarga({
        baseUrl,
        cookie: req.headers.cookie || '',
        escenarioId: req.body?.escenarioId,
        vus: Number(req.body?.vus),
        duracionSegundos: Number(req.body?.duracionSegundos),
        motor: req.body?.motor || 'auto',
        ventanaConsola: req.body?.ventanaConsola !== false,
        rolEjecutar: req.body?.rolEjecutar || 'administrador',
        propuestaCapacidadId: req.body?.propuestaCapacidadId || null,
        loteCapacidadId: req.body?.loteCapacidadId || null,
        volumenOtPrueba: req.body?.volumenOtPrueba ?? null
    });

    if (!resultado.ok) {
        return res.status(resultado.estadoHttp || 400).json({
            error: resultado.error
        });
    }

    res.status(202).json(resultado.prueba);
});

app.get('/api/procesos/pruebas/informe', permitirRoles('administrador'), async (req, res) => {
    try {
        const prueba = obtenerPruebaParaInforme();
        if (!prueba) {
            return res.status(404).json({
                error:
                    'No hay una prueba finalizada para exportar. En el panel de pruebas ejecute un test, espere a que termine y vuelva a intentar.'
            });
        }

        let metricasResumen = null;
        let integridadPostPrueba = null;
        try {
            const metricas = await obtenerMetricasProcesos({
                OrdenTrabajo,
                LogOT,
                mapaCpu: obtenerMapaCpu(),
                mapaRecursos: obtenerMapaRecursos()
            });
            metricasResumen = metricas.resumen || null;
            integridadPostPrueba = metricas.integridad || null;
        } catch {
            // El informe puede generarse sin métricas en vivo.
        }

        const documento = await generarInformeGerencia({
            prueba,
            escenarioId: prueba.escenarioId,
            responsable: req.session?.user?.usuario || req.session?.user?.nombre || 'administrador',
            baseUrl: urlBaseDesdeRequest(req),
            metricasResumen,
            integridadPostPrueba
        });

        const formato = String(req.query.formato || 'docx').toLowerCase();
        if (formato === 'json') {
            res.set('Cache-Control', 'no-store');
            return res.json({
                nombreArchivo: documento.nombreArchivo,
                ...documento.payload
            });
        }

        res.set('Cache-Control', 'no-store');
        res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        res.set(
            'Content-Disposition',
            `attachment; filename="${documento.nombreArchivo}"`
        );
        res.send(documento.docx);
    } catch (error) {
        console.error('❌ Error generando informe de prueba:', error);
        res.status(500).json({
            error: 'No se pudo generar el informe. Revise que haya una prueba terminada y vuelva a intentar.'
        });
    }
});

app.post('/api/procesos/pruebas/cancelar', permitirRoles('administrador'), (req, res) => {
    const resultado = cancelarPruebaCarga();
    if (!resultado.ok) {
        return res.status(409).json({ error: resultado.error });
    }
    res.json(resultado.prueba);
});

// nicole estubo aqui: políticas y evidencias 12.2 (solo web)
app.get('/api/procesos/politicas', permitirRoles('administrador'), (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
        ...listarPoliticasMonitoreo(),
        evidencias: listarEvidenciasMonitoreo(20)
    });
});

app.get('/api/procesos/evidencias', permitirRoles('administrador'), (req, res) => {
    res.set('Cache-Control', 'no-store');
    const { desde, hasta, limite } = opcionesFechaDesdeQuery(req.query);
    res.json({
        desde: desde || null,
        hasta: hasta || null,
        totalEnArchivo: listarEvidenciasMonitoreo({ limite: 500 }).length,
        evidencias: listarEvidenciasMonitoreo({ desde, hasta, limite: limite || 100 })
    });
});

app.post('/api/procesos/limpiar', permitirRoles('administrador'), async (req, res) => {
    try {
        const resultado = await ejecutarLimpiezaMonitoreo({
            fecha: req.body?.fecha,
            soloDia: req.body?.soloDia !== false
        });
        if (!resultado.ok) {
            return res.status(409).json({ error: resultado.error });
        }
        res.json({
            mensaje: 'Monitoreo limpio. Puede iniciar una nueva ronda de pruebas.',
            detalle: resultado
        });
    } catch (error) {
        console.error('❌ Error en limpieza de monitoreo:', error);
        res.status(500).json({
            error: 'No se pudo completar la limpieza del monitoreo'
        });
    }
});

app.get('/api/procesos/trafico-dia', permitirRoles('administrador'), async (req, res) => {
    try {
        res.set('Cache-Control', 'no-store');
        const datos = await consultarTraficoDia({
            fecha: req.query?.fecha,
            pagina: req.query?.pagina,
            porPagina: req.query?.porPagina
        });
        res.json(datos);
    } catch (error) {
        console.error('❌ Error consultando tráfico del día:', error);
        res.status(500).json({
            error: 'No se pudo consultar el tráfico persistente del día'
        });
    }
});

app.get('/api/procesos/alertas', permitirRoles('administrador'), (req, res) => {
    res.set('Cache-Control', 'no-store');
    const { desde, hasta, limite } = opcionesFechaDesdeQuery(req.query);
    const alertas = listarEventosHistorial({ desde, hasta, limite: limite || 100 });
    res.json({
        desde: desde || null,
        hasta: hasta || null,
        alertas
    });
});

app.post('/api/procesos/evidencias', permitirRoles('administrador'), (req, res) => {
    const prueba = obtenerEstadoPrueba();
    const registro = registrarEvidenciaMonitoreo({
        titulo: req.body?.titulo,
        fase: req.body?.fase,
        nivel: req.body?.nivel,
        detalle: req.body?.detalle,
        responsable: req.session?.user?.usuario || 'administrador',
        prueba: prueba?.estado && prueba.estado !== 'idle' ? prueba : req.body?.prueba || null
    });
    res.status(201).json(registro);
});

iniciarMuestreoCpu();
iniciarMuestreoRecursos();

app.get('/api/protegida', auth, (req, res) => {

    res.json({
        mensaje: 'Acceso autorizado',
        usuario: req.session.user
    });

});

// ==========================================
// ADMINISTRACIÓN DE CUENTAS
// ==========================================

app.get('/api/usuarios', permitirRoles('administrador'), async (req, res) => {
    try {
        const usuarios = await Usuario.find()
            .select('id_usuario nombres apellidos usuario rol estado')
            .sort({ id_usuario: -1 })
            .lean();

        res.json({ usuarios, usuarioActualId: req.session.user.id });
    } catch (error) {
        console.error('❌ Error consultando usuarios:', error);
        res.status(500).json({ error: 'No se pudo obtener la lista de usuarios' });
    }
});

app.post('/api/usuarios', permitirRoles('administrador'), async (req, res) => {
    try {
        const datos = req.body;
        if (!datos || typeof datos !== 'object' || Array.isArray(datos) ||
            ['nombres', 'apellidos', 'usuario', 'contraseña', 'rol']
                .some(campo => typeof datos[campo] !== 'string')) {
            return res.status(400).json({ error: 'Completa los datos de la cuenta' });
        }

        const nombres = datos.nombres.trim();
        const apellidos = datos.apellidos.trim();
        const nombreUsuario = normalizarNombreUsuario(datos.usuario);
        const contraseña = datos.contraseña;
        const rol = normalizarRolOperativo(datos.rol);

        if (!nombres || nombres.length > 100 || !apellidos || apellidos.length > 100 ||
            !nombreUsuario || nombreUsuario.length > 50 || !rol) {
            return res.status(400).json({ error: 'Revisa los datos y selecciona un rol permitido' });
        }
        if (contraseña.length < 8 || Buffer.byteLength(contraseña, 'utf8') > 72) {
            return res.status(400).json({
                error: 'La contraseña debe tener al menos 8 caracteres y no superar 72 bytes'
            });
        }

        const existente = await Usuario.findOne({
            $expr: {
                $eq: [{ $toLower: '$usuario' }, nombreUsuario]
            }
        }).select('id_usuario').lean();

        if (existente) {
            return res.status(409).json({ error: 'Ese nombre de usuario ya está registrado' });
        }

        const contraseñaHash = await bcrypt.hash(contraseña, 10);
        const idUsuario = await obtenerSiguienteIdUsuario();

        await Usuario.create({
            id_usuario: idUsuario,
            nombres,
            apellidos,
            usuario: nombreUsuario,
            contraseña: contraseñaHash,
            rol,
            estado: true
        });

        res.status(201).json({
            mensaje: 'Cuenta creada correctamente',
            id_usuario: idUsuario
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ error: 'Ese nombre de usuario ya está registrado' });
        }
        console.error('❌ Error creando usuario:', error);
        res.status(500).json({ error: 'No se pudo crear la cuenta' });
    }
});

app.patch('/api/usuarios/:id/rol', permitirRoles('administrador'), async (req, res) => {
    const idUsuario = Number(req.params.id);
    const rolAnterior = normalizarRolOperativo(req.body?.rolAnterior);
    const rol = normalizarRolOperativo(req.body?.rol);
    if (!/^[1-9]\d*$/.test(req.params.id) || !Number.isSafeInteger(idUsuario) || !rolAnterior || !rol) {
        return res.status(400).json({ error: 'Indica una cuenta y roles operativos válidos.' });
    }

    try {
        const { estado, ...resultado } = await cambiarRolOperativo(Usuario, idUsuario, rolAnterior, rol);
        res.status(estado).json(resultado);
    } catch (error) {
        console.error('Error cambiando el rol de la cuenta:', error.message);
        res.status(500).json({ error: 'No se pudo cambiar el rol de la cuenta.' });
    }
});

app.patch('/api/usuarios/:id/estado', permitirRoles('administrador'), async (req, res) => {
    try {
        const idTexto = req.params.id;
        const idUsuario = Number(idTexto);
        const activo = req.body?.activo;

        if (!/^[1-9]\d*$/.test(idTexto) || !Number.isSafeInteger(idUsuario) ||
            typeof activo !== 'boolean') {
            return res.status(400).json({ error: 'Indica una cuenta y un estado válidos' });
        }

        // Al desactivar, las sesiones abiertas dejan de ser válidas.
        const cambios = activo
            ? { $set: { estado: true } }
            : { $set: { estado: false }, $inc: { version_sesion: 1 } };

        const usuario = await Usuario.findOneAndUpdate(
            { id_usuario: idUsuario },
            cambios,
            { new: true }
        ).select('id_usuario estado').lean();

        if (!usuario) {
            return res.status(404).json({ error: 'La cuenta no existe' });
        }

        const sesionCerrada = !activo && Number(req.session.user.id) === idUsuario;
        const mensaje = activo
            ? 'Cuenta reactivada correctamente'
            : 'Cuenta desactivada correctamente';

        if (sesionCerrada) {
            return req.session.destroy(error => {
                if (error) console.error('❌ Error cerrando la sesión desactivada:', error);
                res.clearCookie('connect.sid');
                res.json({ mensaje, sesionCerrada: true });
            });
        }

        res.json({ mensaje, sesionCerrada: false });
    } catch (error) {
        console.error('❌ Error actualizando estado de usuario:', error);
        res.status(500).json({ error: 'No se pudo actualizar el estado de la cuenta' });
    }
});

app.use(express.static(path.join(__dirname, '..', 'public')));

console.log('🔥 API DE COTIZACIONES CARGADA');


// ========================================
// GET - ESTADÍSTICAS DEL DASHBOARD
// ========================================

const estadosFueraBandejaActiva = [...estadosHistorialOT, 'En Revisión'];

app.get('/api/dashboard',
    permitirRoles('administrador'),
    async (req, res) => {
        try {
            const [
                totalCotizaciones,
                totalOT,
                totalPrioritarias,
                totalRetrasadas,
                prioridadesActivas
            ] = await Promise.all([
                Cotizacion.countDocuments(),
                OrdenTrabajo.countDocuments(),
                OrdenTrabajo.countDocuments({
                    prioridad: 'Prioritaria'
                }),
                OrdenTrabajo.countDocuments({
                    prioridad: 'Retrasada'
                }),
                OrdenTrabajo.aggregate([
                    { $match: { estado: { $nin: estadosFueraBandejaActiva } } },
                    { $group: { _id: '$prioridad', cantidad: { $sum: 1 } } }
                ])
            ]);

            const activasPorPrioridad = new Map(prioridadesActivas.map(({ _id, cantidad }) => [_id, cantidad]));
            res.json({
                totalCotizaciones,
                totalOT,
                totalPrioritarias,
                totalRetrasadas,
                bandejaActiva: {
                    total: prioridadesActivas.reduce((total, { cantidad }) => total + cantidad, 0),
                    prioritarias: activasPorPrioridad.get('Prioritaria') ?? 0,
                    retrasadas: activasPorPrioridad.get('Retrasada') ?? 0
                }
            });

        } catch (error) {
            console.error(
                '❌ Error obteniendo estadísticas:',
                error.message
            );

            res.status(500).json({
                error: 'Error al obtener estadísticas del dashboard',
                detalle: error.message
            });
        }
    }
);

app.get('/api/dashboard/cotizador', permitirRoles('cotizador'), async (req, res) => {
    try {
        res.json(await resumenOTCotizador(OrdenTrabajo));
    } catch (error) {
        console.error('Error obteniendo el resumen de órdenes:', error.message);
        res.status(500).json({ error: 'No se pudo cargar el resumen de órdenes.' });
    }
});


/*
========================================
FUNCIÓN - CALCULAR PRIORIDAD DE LA OT
========================================
*/
function calcularPrioridad(fechaRequerida, horaRequerida) {

    // La fecha/hora requerida pertenece al horario de Lima (UTC-5)
    const fechaHoraRequerida = new Date(
        `${fechaRequerida}T${horaRequerida}:00-05:00`
    );

    const ahora = new Date();

    const diferenciaHoras =
        (fechaHoraRequerida - ahora) / (1000 * 60 * 60);

    if (diferenciaHoras < 0) {
        return 'Retrasada';
    }

    if (diferenciaHoras <= 24) {
        return 'Prioritaria';
    }

    return 'Normal';
}


async function actualizarPrioridades() {
    try {
        const ots = await OrdenTrabajo.find({
            estado: { $nin: estadosHistorialOT }
        })
        .select('id_ot codigo_ot fecha_requerida hora_requerida prioridad')
        .lean();

        let cambios = 0;

        for (const ot of ots) {
            const nuevaPrioridad = calcularPrioridad(
                ot.fecha_requerida,
                ot.hora_requerida
            );

            if (nuevaPrioridad !== ot.prioridad) {
                await OrdenTrabajo.updateOne(
                    { id_ot: ot.id_ot },
                    {
                        $set: {
                            prioridad: nuevaPrioridad,
                            fecha_actualizacion: fechaHoraLima()
                        }
                    }
                );

                cambios++;

                console.log(
                    `⚠️ ${ot.codigo_ot}: ${ot.prioridad} → ${nuevaPrioridad}`
                );
            }
        }

        if (cambios > 0) {
            console.log(`🔄 Prioridades actualizadas: ${cambios}`);
        }

    } catch (error) {
        console.error(
            '❌ Error actualizando prioridades en MongoDB:',
            error.message
        );
    }
}

/*
========================================
FUNCIÓN - REGISTRAR LOG DE OT
========================================
*/

async function registrarLog(
    idOT,
    idUsuario,
    tipoEvento,
    estadoAnterior = null,
    estadoNuevo = null,
    detalleEvento = null,
    session = null
) {
    const contador = await Contador.findOneAndUpdate(
        { _id: 'log_ot' },
        { $inc: { secuencia: 1 } },
        { returnDocument: 'after', upsert: true, session }
    );

    if (!contador) {
        throw new Error('Contador de logs no inicializado');
    }

    await LogOT.create([{
        id_logs: contador.secuencia,
        id_ot: idOT,
        id_usuario: idUsuario,
        tipo_evento: tipoEvento,
        estado_anterior: estadoAnterior,
        estado_nuevo: estadoNuevo,
        detalle_evento: detalleEvento,
        fecha_hora: fechaHoraLima()
    }], { session });
}


// Mantener inseparables la verificación del estado y el registro del trabajo.
async function guardarTrabajoEnOT(idOT, guardar, estadoRequerido) {
    const estadoDisponible = estadoRequerido ?? { $nin: estadosHistorialOT };
    return mongoose.connection.transaction(async session => {
        const orden = await OrdenTrabajo.updateOne(
            { id_ot: idOT, estado: estadoDisponible },
            { $inc: { version_estado: 1 } },
            { session }
        );
        if (orden.matchedCount !== 1) return null;
        return guardar(session);
    });
}


/*
========================================
FUNCIÓN - FECHA Y HORA DE LIMA
========================================
*/
function fechaHoraLima() {
    const ahora = new Date();

    const partes = new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'America/Lima',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    }).formatToParts(ahora);

    const valores = {};

    partes.forEach(parte => {
        if (parte.type !== 'literal') {
            valores[parte.type] = parte.value;
        }
    });

    return `${valores.year}-${valores.month}-${valores.day} ${valores.hour}:${valores.minute}:${valores.second}`;
}

function ordenarPorFechaReciente(fecha, identificador) {
    // Los registros nuevos usan hora de Lima y los importados pueden incluir su propia zona.
    return [
        {
            $set: {
                fecha_orden: {
                    $let: {
                        vars: { fecha },
                        in: {
                            $dateFromString: {
                                dateString: '$$fecha',
                                timezone: 'America/Lima',
                                onError: { $convert: { input: '$$fecha', to: 'date', onError: null } },
                                onNull: null
                            }
                        }
                    }
                }
            }
        },
        { $sort: { fecha_orden: -1, [identificador]: -1 } },
        { $unset: 'fecha_orden' }
    ];
}

const escaparRegex = valor => valor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function listarBandejaCotizaciones(etapas, consulta) {
    // Los consumidores que no solicitan paginación conservan la respuesta en arreglo.
    if (consulta.pagina === undefined) return Cotizacion.aggregate(etapas);

    const porPagina = 10;
    const numero = Number(consulta.pagina);
    const paginaSolicitada = Number.isSafeInteger(numero) && numero > 0 && numero <= Number.MAX_SAFE_INTEGER / porPagina
        ? numero : 1;
    const codigo = typeof consulta.codigo === 'string' ? consulta.codigo.trim().slice(0, 64) : '';
    const pipeline = codigo
        ? [{ $match: { codigo_cotizacion: { $regex: escaparRegex(codigo), $options: 'i' } } }, ...etapas]
        : etapas;
    const offset = (paginaSolicitada - 1) * porPagina;
    const [resultado] = await Cotizacion.aggregate([
        ...pipeline,
        { $facet: { registros: [{ $skip: offset }, { $limit: porPagina }], totales: [{ $count: 'cantidad' }] } }
    ]);

    const totalRegistros = resultado?.totales[0]?.cantidad ?? 0;
    const totalPaginas = Math.max(1, Math.ceil(totalRegistros / porPagina));
    const pagina = Math.min(paginaSolicitada, totalPaginas);
    const cotizaciones = totalRegistros && pagina !== paginaSolicitada
        ? await Cotizacion.aggregate([...pipeline, { $skip: (pagina - 1) * porPagina }, { $limit: porPagina }])
        : resultado?.registros ?? [];
    return { cotizaciones, pagina, porPagina, totalRegistros, totalPaginas };
}

/*
========================================
GET - LISTAR COTIZACIONES
========================================
*/

app.get('/api/cotizaciones',
    permitirRoles(
        'administrador',
        'cotizador',
        'diseñador',
        'maquinista'
    ),
    async (req, res) => {

        console.log('🔥 SE RECIBIÓ GET /api/cotizaciones');

        try {
            const paginaSolicitada =
                Number.parseInt(req.query.pagina, 10) || 1;

            const porPagina = 10;
            const pagina = Math.max(1, paginaSolicitada);

            const totalRegistros =
                await Cotizacion.countDocuments();

            const totalPaginas = Math.max(
                1,
                Math.ceil(totalRegistros / porPagina)
            );

            const paginaFinal = Math.min(
                pagina,
                totalPaginas
            );

            const offset = (paginaFinal - 1) * porPagina;

            const registros = await Cotizacion.aggregate([
                ...ordenarPorFechaReciente('$fecha_creacion', 'id_cotizacion'),
                { $skip: offset },
                { $limit: porPagina }
            ]);

            const idsClientes = [
                ...new Set(registros.map(c => c.id_cliente))
            ];

            const idsUsuarios = [
                ...new Set(registros.map(c => c.id_usuario))
            ];

            const [clientes, usuarios] = await Promise.all([
                Cliente.find({
                    id_cliente: { $in: idsClientes }
                }).lean(),

                Usuario.find({
                    id_usuario: { $in: idsUsuarios }
                }).lean()
            ]);

            const mapaClientes = new Map(
                clientes.map(c => [c.id_cliente, c])
            );

            const mapaUsuarios = new Map(
                usuarios.map(u => [u.id_usuario, u])
            );

            const cotizaciones = registros
                .filter(c =>
                    mapaClientes.has(c.id_cliente) &&
                    mapaUsuarios.has(c.id_usuario)
                )
                .map(c => {
                    const cliente = mapaClientes.get(c.id_cliente);
                    const usuario = mapaUsuarios.get(c.id_usuario);

                    return {
                        id_cotizacion: c.id_cotizacion,
                        codigo_cotizacion: c.codigo_cotizacion,
                        cliente: cliente.nombre,
                        usuario: `${usuario.nombres} ${usuario.apellidos}`,
                        tipo_producto: c.tipo_producto,
                        tamaño: c.tamaño,
                        material: c.material,
                        impresion: c.impresion,
                        color: c.color,
                        acabado: c.acabado,
                        sangrado: c.sangrado,
                        cantidad: c.cantidad,
                        fecha_requerida: c.fecha_requerida,
                        hora_requerida: c.hora_requerida,
                        observaciones: c.observaciones,
                        estado: c.estado,
                        fecha_creacion: c.fecha_creacion,
                        fecha_actualizacion: c.fecha_actualizacion
                    };
                });

            res.json({
                cotizaciones,
                pagina: paginaFinal,
                porPagina,
                totalRegistros,
                totalPaginas
            });

        } catch (error) {
            console.error(
                '❌ Error al consultar cotizaciones:',
                error.message
            );

            res.status(500).json({
                error: 'Error al consultar las cotizaciones',
                detalle: error.message
            });
        }
    }
);

app.get('/api/ordenes-trabajo/:id/disenos',
    permitirRoles('administrador', 'diseñador', 'maquinista', 'cotizador'),
    async (req, res) => {

    const idOT = Number(req.params.id);

    try {
        const ot = await OrdenTrabajo.findOne({
            id_ot: idOT
        }).select('id_ot codigo_ot -_id').lean();

        if (!ot) {
            return res.status(404).json({
                error: 'Orden de trabajo no encontrada'
            });
        }

        const diseños = await Diseno.aggregate([
            { $match: { id_ot: idOT } },
            {
                $lookup: {
                    from: OrdenTrabajo.collection.name,
                    localField: 'id_ot',
                    foreignField: 'id_ot',
                    as: 'ot'
                }
            },
            { $unwind: '$ot' },
            ...ordenarPorFechaReciente('$fecha_carga', 'id_diseño'),
            {
                $project: {
                    _id: 0,
                    id_diseño: 1,
                    id_ot: 1,
                    codigo_ot: '$ot.codigo_ot',
                    nombre_diseño: 1,
                    descripcion: 1,
                    archivo_diseño: 1,
                    id_archivo: 1,
                    fecha_carga: 1
                }
            }
        ]);

        res.json({
            orden_trabajo: ot,
            diseños
        });

    } catch (error) {
        console.error('❌ Error al consultar diseños:', error.message);

        res.status(500).json({
            error: 'Error al consultar los diseños',
            detalle: error.message
        });
    }
});

const leerArchivoBinario = express.raw({ type: 'application/octet-stream', limit: limiteArchivoOT, inflate: false });

function recibirArchivoOT(req, res, next) {
    leerArchivoBinario(req, res, error => {
        if (error?.status === 413) {
            return res.status(413).json({ error: 'El archivo supera el tamaño máximo de 8 MB.' });
        }
        if (error) {
            return res.status(error.status === 415 ? 415 : 400).json({ error: 'No se pudo recibir el archivo.' });
        }
        next();
    });
}

async function almacenarArchivoOT(ot, archivo, categoria, idUsuario, session) {
    // Los archivos importados pueden tener un identificador anterior al contador.
    const ultimo = await Archivo.findOne().select('id_archivo').sort({ id_archivo: -1 }).session(session).lean();
    await Contador.updateOne({ _id: 'archivo' }, { $max: { secuencia: ultimo?.id_archivo ?? 0 } }, { upsert: true, setDefaultsOnInsert: false, session });
    const contador = await Contador.findOneAndUpdate(
        { _id: 'archivo' }, { $inc: { secuencia: 1 } }, { returnDocument: 'after', session }
    );
    const id_archivo = contador.secuencia;
    await Archivo.create([{
        id_archivo,
        id_ot: ot.id_ot,
        id_cotizacion: ot.id_cotizacion,
        id_usuario: idUsuario,
        nombre_archivo: archivo.nombre,
        categoria,
        ruta: '/api/ordenes-trabajo/' + ot.id_ot + '/archivos/' + id_archivo,
        tipo_mime: archivo.mime,
        tamano_bytes: archivo.contenido.length,
        contenido: archivo.contenido,
        fecha_carga: fechaHoraLima()
    }], { session });
    return id_archivo;
}

app.post(
    '/api/ordenes-trabajo/:id/archivos',
    permitirRoles('administrador', 'cotizador'),
    recibirArchivoOT,
    async (req, res) => {
    const idOT = Number(req.params.id);
    if (!Number.isSafeInteger(idOT) || idOT <= 0) return res.status(404).json({ error: 'Orden de trabajo no encontrada' });
    const archivo = validarArchivoOT(req.get('x-file-name'), req.body);
    if (archivo.error) return res.status(archivo.estado).json({ error: archivo.error });

    try {
        const ot = await OrdenTrabajo.findOne({ id_ot: idOT }).select('id_ot id_cotizacion').lean();
        if (!ot) return res.status(404).json({ error: 'Orden de trabajo no encontrada' });
        const idUsuario = req.session.user.id;
        const idArchivo = await guardarTrabajoEnOT(idOT, async session => {
            const id = await almacenarArchivoOT(ot, archivo, 'referencia', idUsuario, session);
            await registrarLog(idOT, idUsuario, 'ARCHIVO_ADJUNTADO', null, null, archivo.nombre, session);
            return id;
        });
        if (idArchivo === null) {
            return res.status(409).json({ error: 'La orden ya está finalizada o entregada y no admite nuevos adjuntos.' });
        }
        res.status(201).json({ mensaje: 'Archivo adjuntado', id_archivo: idArchivo });
    } catch (error) {
        console.error('Error al adjuntar archivo a la OT:', error.message);
        res.status(500).json({ error: 'No se pudo adjuntar el archivo' });
    }
});

app.get(
    '/api/ordenes-trabajo/:id/archivos',
    permitirRoles('administrador', 'cotizador', 'diseñador', 'maquinista'),
    async (req, res) => {
    const idOT = Number(req.params.id);
    if (!Number.isSafeInteger(idOT) || idOT <= 0) return res.status(404).json({ error: 'Orden de trabajo no encontrada' });
    try {
        const ot = await OrdenTrabajo.findOne({ id_ot: idOT }).select('id_cotizacion -_id').lean();
        if (!ot) return res.status(404).json({ error: 'Orden de trabajo no encontrada' });
        const registros = await Archivo.find({ id_ot: idOT, id_cotizacion: ot.id_cotizacion })
            .select('id_archivo nombre_archivo categoria fecha_carga tamano_bytes -_id')
            .sort({ id_archivo: -1 }).lean();
        const archivos = registros.map(archivo => ({ ...archivo, disponible: archivo.tamano_bytes > 0 }));
        res.set('Cache-Control', 'private, no-store').json({ archivos });
    } catch (error) {
        console.error('Error al listar archivos de la OT:', error.message);
        res.status(500).json({ error: 'No se pudieron consultar los archivos' });
    }
});

app.get(
    '/api/ordenes-trabajo/:id/archivos/:idArchivo',
    permitirRoles('administrador', 'cotizador', 'diseñador', 'maquinista'),
    async (req, res) => {
    const idOT = Number(req.params.id);
    const idArchivo = Number(req.params.idArchivo);
    if (![idOT, idArchivo].every(id => Number.isSafeInteger(id) && id > 0)) {
        return res.status(404).json({ error: 'Archivo no encontrado' });
    }
    try {
        const ot = await OrdenTrabajo.findOne({ id_ot: idOT }).select('id_cotizacion -_id').lean();
        if (!ot) return res.status(404).json({ error: 'Archivo no encontrado' });
        const archivo = await Archivo.findOne({ id_archivo: idArchivo, id_ot: idOT, id_cotizacion: ot.id_cotizacion })
            .select('nombre_archivo tipo_mime +contenido');
        if (!archivo?.contenido?.length || !archivo.tipo_mime) {
            return res.status(404).json({ error: 'El contenido de este archivo no está disponible en la orden.' });
        }
        res.attachment(archivo.nombre_archivo);
        res.set({ 'Cache-Control': 'private, no-store', 'Content-Type': archivo.tipo_mime });
        res.send(Buffer.from(archivo.contenido));
    } catch (error) {
        console.error('Error al descargar archivo de la OT:', error.message);
        res.status(500).json({ error: 'No se pudo descargar el archivo' });
    }
});

app.post('/api/ordenes-trabajo/:id/diseno',
    permitirRoles('diseñador'), recibirArchivoOT,
    async (req, res) => {

    const idOT = Number(req.params.id);

    const adjunto = validarArchivoOT(req.get('x-file-name'), req.body);
    if (adjunto.error) return res.status(adjunto.estado).json({ error: adjunto.error });
    const datos = validarDatosDisenoArchivo(req.get('x-design-name'), req.get('x-design-description'));
    if (!datos) return res.status(400).json({ error: 'Revisa el nombre y la descripción del diseño.' });
    const { nombre: nombre_diseño, descripcion } = datos;
    const archivo_diseño = adjunto.nombre;

    const id_usuario = req.session.user.id;

    try {
        const ot = await OrdenTrabajo.findOne({
            id_ot: idOT
        }).select('id_ot id_cotizacion codigo_ot estado -_id').lean();

        if (!ot) {
            return res.status(404).json({
                error: 'Orden de trabajo no encontrada'
            });
        }

        const usuario = await Usuario.findOne({
            id_usuario
        }).select('id_usuario usuario -_id').lean();

        if (!usuario) {
            return res.status(400).json({
                error: 'El usuario indicado no existe'
            });
        }

        const nuevo = await guardarTrabajoEnOT(idOT, async session => {
            const contadorDiseño = await Contador.findOneAndUpdate(
                { _id: 'diseno' },
                { $inc: { secuencia: 1 } },
                { returnDocument: 'after', upsert: true, session }
            );

            if (!contadorDiseño) throw new Error('Contador de diseños no inicializado');

            const id_archivo = await almacenarArchivoOT(ot, adjunto, 'diseno', id_usuario, session);

            const [diseño] = await Diseno.create([{
                id_diseño: contadorDiseño.secuencia,
                id_ot: idOT,
                nombre_diseño,
                descripcion: descripcion || null,
                archivo_diseño,
                id_archivo,
                fecha_carga: fechaHoraLima()
            }], { session });

            await registrarLog(idOT, id_usuario, 'DISEÑO_CARGADO', null, null, nombre_diseño + ' - ' + archivo_diseño, session);
            return diseño;
        }, 'En Diseño');

        if (!nuevo) {
            return res.status(409).json({ error: 'El diseño final solo puede cargarse cuando la OT está En Diseño.' });
        }

        res.status(201).json({
            mensaje: 'Diseño registrado correctamente',
            diseño: {
                id_diseño: nuevo.id_diseño,
                id_ot: nuevo.id_ot,
                codigo_ot: ot.codigo_ot,
                nombre_diseño: nuevo.nombre_diseño,
                descripcion: nuevo.descripcion,
                archivo_diseño: nuevo.archivo_diseño,
                id_archivo: nuevo.id_archivo,
                fecha_carga: nuevo.fecha_carga
            }
        });

    } catch (error) {
        console.error('❌ Error al registrar diseño:', error.message);

        res.status(500).json({
            error: 'Error al registrar el diseño',
            detalle: error.message
        });
    }
});





// ========================================
// PUT - COTIZACIONES PENDIENTES DISEÑO ENVIADO
// ========================================

app.put('/api/cotizaciones/:id/propuesta-diseno',
    permitirRoles('diseñador'),
    async (req, res) => {

        try {

            const idCotizacion =
                Number(req.params.id);

            const manoObra =
                Number(req.body.mano_obra_diseño);

            if (
                !Number.isFinite(idCotizacion) ||
                !Number.isFinite(manoObra) ||
                manoObra < 0
            ) {
                return res.status(400).json({
                    error:
                        'El monto de mano de obra no es válido'
                });
            }

            const cotizacion =
                await Cotizacion.findOne({
                    id_cotizacion: idCotizacion,
                    'costos.id_costo': { $exists: true }
                }).lean();

            if (!cotizacion) {
                return res.status(404).json({
                    error:
                        'Cotización no encontrada'
                });
            }

            const total = await guardarManoObraPendiente(
                Cotizacion, cotizacion, manoObra, fechaHoraLima(), true
            );
            if (total === null) {
                return res.status(409).json({
                    error: 'Solo se puede enviar una propuesta de diseño para una cotización pendiente.'
                });
            }

            res.json({
                mensaje:
                    'Propuesta de diseño enviada correctamente',
                id_cotizacion:
                    idCotizacion,
                mano_obra_diseño:
                    manoObra,
                total:
                    total
            });

        } catch (error) {

            console.error(
                '❌ Error enviando propuesta de diseño:',
                error.message
            );

            res.status(500).json({
                error:
                    'Error al enviar propuesta de diseño',
                detalle:
                    error.message
            });

        }

    }
);

// ========================================
// PATCH - MODIFICAR PETICION ENVIADA COTIZACION DISEÑO
// ========================================

app.patch('/api/cotizaciones/:id/modificar-mano-obra',
    permitirRoles('administrador', 'cotizador'),
    async (req, res) => {

        try {

            const idCotizacion =
                Number(req.params.id);

            const nuevaManoObra =
                Number(req.body.mano_obra_diseño);

            if (
                !Number.isFinite(idCotizacion) ||
                !Number.isFinite(nuevaManoObra) ||
                nuevaManoObra < 0
            ) {
                return res.status(400).json({
                    error:
                        'El monto de mano de obra no es válido'
                });
            }

            const cotizacion =
                await Cotizacion.findOne({
                    id_cotizacion: idCotizacion,
                    'costos.id_costo': { $exists: true }
                }).lean();

            if (!cotizacion) {
                return res.status(404).json({
                    error:
                        'Cotización no encontrada'
                });
            }

            const nuevoTotal = await guardarManoObraPendiente(
                Cotizacion, cotizacion, nuevaManoObra, fechaHoraLima()
            );
            if (nuevoTotal === null) {
                return res.status(409).json({
                    error: 'Solo se puede modificar la mano de obra cuando la cotización está pendiente de aprobación.'
                });
            }

            res.json({
                mensaje:
                    'Mano de obra modificada correctamente',
                mano_obra_diseño:
                    nuevaManoObra,
                total:
                    nuevoTotal
            });

        } catch (error) {

            console.error(
                '❌ Error modificando mano de obra:',
                error.message
            );

            res.status(500).json({
                error:
                    'Error modificando mano de obra',
                detalle:
                    error.message
            });
        }
    }
);



app.get('/api/cotizaciones/diseno-pendientes',
    permitirRoles('diseñador'),
    async (req, res) => {
        try {
            const cotizaciones = await listarBandejaCotizaciones([
                { $match: { estado: 'Pendiente', 'costos.estado_evaluacion': 'Pendiente' } },
                ...ordenarPorFechaReciente('$fecha_creacion', 'id_cotizacion'),
                {
                    $project: {
                        _id: 0, id_cotizacion: 1, codigo_cotizacion: 1, tipo_producto: 1,
                        tamaño: 1, material: 1, impresion: 1, color: 1, acabado: 1, sangrado: 1,
                        cantidad: 1, fecha_requerida: 1, hora_requerida: 1, estado: 1,
                        id_costo: '$costos.id_costo', costo_produccion: '$costos.costo_produccion',
                        mano_obra_diseño: '$costos.mano_obra_diseño', total: '$costos.total',
                        estado_evaluacion: '$costos.estado_evaluacion'
                    }
                }
            ], req.query);

            res.json(cotizaciones);

        } catch (error) {
            console.error(
                '❌ Error obteniendo cotizaciones pendientes de diseño:',
                error.message
            );

            res.status(500).json({
                error: 'Error al obtener cotizaciones pendientes de diseño'
            });
        }
    }
);


// ========================================
// GET - PENDIENTES DE DISEÑADOR (COSTOS)
// ========================================

app.get('/api/cotizaciones/pendientes-disenador',
    permitirRoles('administrador', 'cotizador'),
    async (req, res) => {
        try {
            const cotizaciones = await listarBandejaCotizaciones([
                {
                    $match: {
                        estado: 'Pendiente',
                        'costos.estado_evaluacion': 'Pendiente'
                    }
                },
                {
                    $lookup: {
                        from: Cliente.collection.name,
                        localField: 'id_cliente',
                        foreignField: 'id_cliente',
                        as: 'clienteDatos'
                    }
                },
                { $unwind: '$clienteDatos' },
                ...ordenarPorFechaReciente('$fecha_creacion', 'id_cotizacion'),
                {
                    $project: {
                        _id: 0,
                        id_cotizacion: 1,
                        codigo_cotizacion: 1,
                        cliente: '$clienteDatos.nombre',
                        tipo_producto: 1,
                        cantidad: 1,
                        fecha_requerida: 1,
                        hora_requerida: 1,
                        estado: 1,
                        costo_produccion: '$costos.costo_produccion',
                        mano_obra_diseño: '$costos.mano_obra_diseño',
                        total: '$costos.total',
                        estado_evaluacion: '$costos.estado_evaluacion'
                    }
                }
            ], req.query);

            res.json(cotizaciones);

        } catch (error) {
            console.error(
                '❌ Error obteniendo pendientes de diseñador:',
                error.message
            );

            res.status(500).json({
                error: 'Error al obtener pendientes de diseñador',
                detalle: error.message
            });
        }
    }
);


// ========================================
// GET - PENDIENTES DE APROBACIÓN (COSTOS)
// ========================================

app.get('/api/cotizaciones/pendientes-aprobacion',
    permitirRoles('administrador', 'cotizador'),
    async (req, res) => {
        try {
            const cotizaciones = await listarBandejaCotizaciones([
                {
                    $match: {
                        estado: 'Pendiente',
                        'costos.estado_evaluacion': 'Propuesta enviada'
                    }
                },
                {
                    $lookup: {
                        from: Cliente.collection.name,
                        localField: 'id_cliente',
                        foreignField: 'id_cliente',
                        as: 'clienteDatos'
                    }
                },
                { $unwind: '$clienteDatos' },
                // Mostrar primero las propuestas enviadas o actualizadas recientemente.
                ...ordenarPorFechaReciente({ $ifNull: ['$costos.fecha_actualizacion', '$fecha_creacion'] }, 'id_cotizacion'),
                {
                    $project: {
                        _id: 0,
                        id_cotizacion: 1,
                        codigo_cotizacion: 1,
                        cliente: '$clienteDatos.nombre',
                        tipo_producto: 1,
                        cantidad: 1,
                        fecha_requerida: 1,
                        hora_requerida: 1,
                        estado: 1,
                        costo_produccion: '$costos.costo_produccion',
                        mano_obra_diseño: '$costos.mano_obra_diseño',
                        total: '$costos.total',
                        estado_evaluacion: '$costos.estado_evaluacion'
                    }
                }
            ], req.query);

            res.json(cotizaciones);

        } catch (error) {
            console.error(
                '❌ Error obteniendo pendientes de aprobación:',
                error.message
            );

            res.status(500).json({
                error: 'Error al obtener pendientes de aprobación',
                detalle: error.message
            });
        }
    }
);


/*
========================================
GET - OBTENER DETALLE DE COTIZACIÓN
========================================
*/

app.get('/api/cotizaciones/:id',
    permitirRoles(
        'administrador',
        'cotizador',
        'diseñador',
        'maquinista'
    ),
    async (req, res) => {

        const idCotizacion = Number(req.params.id);

        console.log(
            '🔎 SE RECIBIÓ GET /api/cotizaciones/:id',
            idCotizacion
        );

        try {
            if (!Number.isSafeInteger(idCotizacion) ||
                idCotizacion < 1) {
                return res.status(400).json({
                    error: 'ID de cotización inválido'
                });
            }

            const c = await Cotizacion.findOne({
                id_cotizacion: idCotizacion
            }).lean();

            if (!c) {
                return res.status(404).json({
                    error: 'Cotización no encontrada'
                });
            }

            const [cliente, usuario] = await Promise.all([
                Cliente.findOne({
                    id_cliente: c.id_cliente
                }).lean(),

                Usuario.findOne({
                    id_usuario: c.id_usuario
                }).lean()
            ]);

            if (!cliente || !usuario) {
                return res.status(404).json({
                    error: 'No se encontraron los datos relacionados'
                });
            }

            const costo = c.costos || null;

            const tarifa = costo?.id_tarifa
                ? await Tarifa.findOne({
                    id_tarifa: costo.id_tarifa
                }).lean()
                : null;

            const cotizacion = {
                id_cotizacion: c.id_cotizacion,
                codigo_cotizacion: c.codigo_cotizacion,

                id_cliente: cliente.id_cliente,
                cliente: cliente.nombre,
                telefono: cliente.telefono,
                correo: cliente.correo,

                usuario: `${usuario.nombres} ${usuario.apellidos}`,

                tipo_producto: c.tipo_producto,
                tamaño: c.tamaño,
                material: c.material,
                impresion: c.impresion,
                color: c.color,
                caras: tarifa?.caras ?? null,
                acabado: c.acabado,
                sangrado: c.sangrado,
                cantidad: c.cantidad,
                fecha_requerida: c.fecha_requerida,
                hora_requerida: c.hora_requerida,
                observaciones: c.observaciones,
                estado: c.estado,
                fecha_creacion: c.fecha_creacion,
                fecha_actualizacion: c.fecha_actualizacion,

                id_costo: costo?.id_costo ?? null,
                id_tarifa: costo?.id_tarifa ?? null,
                cantidad_millares: costo?.cantidad_millares ?? null,
                costo_produccion: costo?.costo_produccion ?? null,
                mano_obra_diseño: costo?.mano_obra_diseño ?? null,
                total: costo?.total ?? null,
                estado_evaluacion: costo?.estado_evaluacion ?? null,

                precio_millar: tarifa?.precio_millar ?? null
            };

            console.log(
                `✅ Cotización ${cotizacion.codigo_cotizacion} encontrada`
            );

            res.json(cotizacion);

        } catch (error) {
            console.error(
                '❌ Error al consultar detalle de cotización:',
                error.message
            );

            res.status(500).json({
                error: 'Error al consultar la cotización',
                detalle: error.message
            });
        }
    }
);


/*
========================================
GET - LISTAR TARIFAS
========================================
*/

app.get('/api/tarifas',
    permitirRoles('administrador', 'cotizador'),
    async (req, res) => {
        try {
            const tarifas = await Tarifa.find(
                { activo: true },
                'id_tarifa tipo_producto tamaño material tipo_impresion caras precio_millar activo -_id'
            )
                .sort({
                    tipo_producto: 1,
                    tamaño: 1,
                    material: 1,
                    tipo_impresion: 1,
                    caras: 1
                })
                .lean();

            // Mantener el formato numérico que usaba SQLite.
            const resultado = tarifas.map(t => ({
                ...t,
                activo: t.activo ? 1 : 0
            }));

            res.json(resultado);

        } catch (error) {
            console.error(
                '❌ Error obteniendo tarifas:',
                error.message
            );

            res.status(500).json({
                error: 'No se pudieron obtener las tarifas'
            });
        }
    }
);


// ==========================================
// POST - CREAR CLIENTE
// ==========================================

app.post('/api/clientes',
    permitirRoles('administrador', 'cotizador'),
    async (req, res) => {
        try {
            const { nombre, telefono, correo } = req.body || {};

            if (
                typeof nombre !== 'string' ||
                typeof telefono !== 'string' ||
                typeof correo !== 'string' ||
                !nombre.trim() ||
                !telefono.trim() ||
                !correo.trim()
            ) {
                return res.status(400).json({
                    error: 'Faltan datos obligatorios para crear el cliente'
                });
            }

            const contador = await Contador.findOneAndUpdate(
                { _id: 'cliente' },
                { $inc: { secuencia: 1 } },
                { returnDocument: 'after', upsert: true }
            );

            if (!contador) {
                return res.status(500).json({
                    error: 'El contador de clientes no está inicializado'
                });
            }

            const nuevoCliente = await Cliente.create({
                id_cliente: contador.secuencia,
                nombre: nombre.trim(),
                telefono: telefono.trim(),
                correo: correo.trim()
            });

            console.log(
                `👤 Cliente ${nuevoCliente.id_cliente} creado en MongoDB`
            );

            res.status(201).json({
                mensaje: 'Cliente creado correctamente',
                cliente: {
                    id_cliente: nuevoCliente.id_cliente,
                    nombre: nuevoCliente.nombre,
                    telefono: nuevoCliente.telefono,
                    correo: nuevoCliente.correo
                }
            });

        } catch (error) {
            console.error(
                '❌ Error al crear cliente:',
                error.message
            );

            res.status(500).json({
                error: 'Error al crear el cliente'
            });
        }
    }
);


 // ==========================================
 // GET - LISTAR CLIENTES
 // ==========================================

app.get('/api/clientes',
    permitirRoles('administrador', 'cotizador'),
    async (req, res) => {
        try {
            const paginaSolicitada =
                Number.parseInt(req.query.pagina, 10) || 1;

            const porPagina = Math.min(
                    100,
                    Math.max(1, Number.parseInt(req.query.porPagina, 10) || 10)
                );

            const pagina =
                paginaSolicitada < 1 ? 1 : paginaSolicitada;

            const totalRegistros =
                await Cliente.countDocuments();

            const totalPaginas = Math.max(
                1,
                Math.ceil(totalRegistros / porPagina)
            );

            const paginaFinal = Math.min(
                pagina,
                totalPaginas
            );

            const offset = (paginaFinal - 1) * porPagina;

            const clientes = await Cliente.find(
                {},
                'id_cliente nombre telefono correo -_id'
            )
                .sort({ id_cliente: -1 })
                .skip(offset)
                .limit(porPagina)
                .lean();

            res.json({
                clientes,
                pagina: paginaFinal,
                porPagina,
                totalRegistros,
                totalPaginas
            });

        } catch (error) {
            console.error(
                '❌ Error consultando clientes:',
                error.message
            );

            res.status(500).json({
                error: 'Error al consultar los clientes',
                detalle: error.message
            });
        }
    }
);


// ==========================================
// POST - CREAR COTIZACIÓN + CLIENTE
// ==========================================

app.post('/api/cotizaciones',
    permitirRoles('administrador', 'cotizador'),
    async (req, res) => {

    console.log('🔥 SE RECIBIÓ POST /api/cotizaciones');

    try {

        const {
            id_cliente,
            tipo_producto,
            tamaño,
            material,
            impresion,
            color,
            caras,
            acabado,
            sangrado,
            cantidad,
            fecha_requerida,
            hora_requerida,
            observaciones
        } = req.body;

        // ==========================================
        // VALIDAR DATOS OBLIGATORIOS
        // ==========================================

        if (
            !id_cliente ||
            !tipo_producto ||
            !tamaño ||
            !material ||
            !impresion ||
            !color ||
            !caras ||
            !cantidad ||
            !fecha_requerida ||
            !hora_requerida
        ) {

            return res.status(400).json({
                error: 'Faltan datos obligatorios para crear la cotización'
            });

        }

        // ==========================================
        // VALIDAR CANTIDAD POR MILLARES
        // ==========================================

        if (cantidad < 1000 || cantidad % 1000 !== 0) {

            return res.status(400).json({
                error: 'La cantidad debe solicitarse en millares completos.'
            });

        }

        const id_usuario = req.session.user.id;


        const fechaActual =
            fechaHoraLima();

        // ==========================================
        // VALIDAR QUE EL CLIENTE EXISTA
        // ==========================================

        const clienteExistente = await Cliente.findOne({
            id_cliente: Number(id_cliente)
        }).lean();

        if (!clienteExistente) {

            return res.status(404).json({
                error: 'El cliente seleccionado no existe'
            });

        }

        // ==========================================
        // OBTENER TARIFA APLICABLE
        // ==========================================

        const tarifa = await Tarifa.findOne({
            tipo_producto,
            tamaño,
            material,
            tipo_impresion: impresion,
            caras,
            activo: true
        }).lean();

        if (!tarifa) {

            return res.status(400).json({
                error:
                    'No existe una tarifa activa para la combinación seleccionada.'
            });

        }

        // ==========================================
        // CREAR COTIZACIÓN
        // ==========================================


            const contadorCotizacion = await Contador.findOneAndUpdate(
                { _id: 'cotizacion' },
                { $inc: { secuencia: 1 } },
                { returnDocument: 'after', upsert: true }
            );

            if (!contadorCotizacion) {
                throw new Error('Contador de cotizaciones no inicializado');
            }

            const idCotizacion = contadorCotizacion.secuencia;

            const codigoCotizacion =
                `COT-${String(idCotizacion).padStart(4, '0')}`;


        const cotizacion = await Cotizacion.create({

            id_cotizacion: idCotizacion,

            codigo_cotizacion: codigoCotizacion,

            id_cliente: Number(id_cliente),

            id_usuario,

            tipo_producto,
            tamaño,
            material,
            impresion,
            color,

            acabado: acabado || null,

            sangrado: sangrado || null,

            cantidad,
            fecha_requerida,
            hora_requerida,

            observaciones: observaciones || null,

            estado: 'Pendiente',

            fecha_creacion: fechaActual,

            fecha_actualizacion: fechaActual

        });



        // ==========================================
        // CALCULAR COSTOS DE LA COTIZACIÓN
        // ==========================================

        const cantidadMillares =
            cantidad / 1000;

        const costoProduccion =
            Number(tarifa.precio_millar) *
            cantidadMillares;

        const manoObraDiseño =
            0;

        const total =
            costoProduccion +
            manoObraDiseño;

        // ==========================================
        // CREAR REGISTRO DE COSTOS
        // ==========================================

        const contadorCosto = await Contador.findOneAndUpdate(
            { _id: 'cotizacion_costo' },
            { $inc: { secuencia: 1 } },
            { returnDocument: 'after', upsert: true }
        );

        cotizacion.costos = {

            id_costo: contadorCosto.secuencia,

            id_tarifa: tarifa.id_tarifa,

            cantidad_millares: cantidadMillares,

            costo_produccion: costoProduccion,

            mano_obra_diseño: manoObraDiseño,

            total,

            estado_evaluacion: 'Pendiente',

            fecha_creacion: fechaActual,

            fecha_actualizacion: fechaActual

        };

        await cotizacion.save();

        // ==========================================
        // OBTENER COTIZACIÓN CREADA
        // ==========================================

        const usuario = await Usuario.findOne({
            id_usuario
        }).lean();

        const nuevaCotizacion = {

            id_cotizacion: cotizacion.id_cotizacion,
            codigo_cotizacion: cotizacion.codigo_cotizacion,

            id_cliente: clienteExistente.id_cliente,
            cliente: clienteExistente.nombre,
            telefono: clienteExistente.telefono,
            correo: clienteExistente.correo,

            usuario: usuario
                ? `${usuario.nombres} ${usuario.apellidos}`
                : null,

            tipo_producto: cotizacion.tipo_producto,
            tamaño: cotizacion.tamaño,
            material: cotizacion.material,
            impresion: cotizacion.impresion,
            color: cotizacion.color,
            acabado: cotizacion.acabado,
            sangrado: cotizacion.sangrado,
            cantidad: cotizacion.cantidad,
            fecha_requerida: cotizacion.fecha_requerida,
            hora_requerida: cotizacion.hora_requerida,
            observaciones: cotizacion.observaciones,
            estado: cotizacion.estado,
            fecha_creacion: cotizacion.fecha_creacion,
            fecha_actualizacion: cotizacion.fecha_actualizacion

        };

        console.log(
            `✅ ${codigoCotizacion} creada correctamente.`
        );

        res.status(201).json({

            mensaje:
                'Cotización creada correctamente',

            cotizacion:
                nuevaCotizacion

        });

    } catch (error) {

        console.error(
            '❌ Error al crear cliente/cotización:',
            error.message
        );

        res.status(500).json({

            error:
                'Error al crear la cotización',

            detalle:
                error.message

        });

    }

});


// ==========================================
// GET - TRABAJOS DE DISEÑO POR LOGS
// ==========================================


app.get('/api/ordenes-trabajo/historial-disenador',
    permitirRoles('diseñador'),
    async (req, res) => {
        try {
            const idUsuario = req.session.user.id;
            const rolUsuario = req.session.user.rol.toLowerCase();
            const etapas = [
                {
                    $match: {
                        estado: { $in: estadosHistorialOT }
                    }
                },
                {
                    $lookup: {
                        from: LogOT.collection.name,
                        localField: 'id_ot',
                        foreignField: 'id_ot',
                        as: 'logs'
                    }
                }
            ];
            if (!esSuperadmin(rolUsuario)) {
                etapas.push({
                    $match: {
                        'logs.id_usuario': idUsuario
                    }
                });
            }

            const ordenes = await OrdenTrabajo.aggregate([
                ...etapas,
                {
                    $lookup: {
                        from: Cotizacion.collection.name,
                        localField: 'id_cotizacion',
                        foreignField: 'id_cotizacion',
                        as: 'cotizacion'
                    }
                },
                {
                    $unwind: '$cotizacion'
                },
                {
                    $sort: {
                        fecha_actualizacion: -1,
                        id_ot: -1
                    }
                },
                {
                    $project: {
                        _id: 0,
                        id_ot: 1,
                        codigo_ot: 1,
                        id_cotizacion: 1,
                        codigo_cotizacion: '$cotizacion.codigo_cotizacion',
                        fecha_requerida: 1,
                        hora_requerida: 1,
                        fecha_actualizacion: 1
                    }
                }
            ]);

            res.json({ ordenes });

        } catch (error) {
            console.error(
                '❌ Error obteniendo historial del diseñador:',
                error
            );

            res.status(500).json({
                error: 'Error interno al obtener historial del diseñador'
            });
        }
    }
);



app.get('/api/cotizaciones/historial/aprobadas',
    permitirRoles('administrador', 'cotizador'),
    async (req, res) => {

        try {

            const cotizaciones = await listarBandejaCotizaciones([
                {
                    $match: {
                        estado: 'Aprobada'
                    }
                },
                {
                    $lookup: {
                        from: Cliente.collection.name,
                        localField: 'id_cliente',
                        foreignField: 'id_cliente',
                        as: 'clienteDatos'
                    }
                },
                {
                    $unwind: '$clienteDatos'
                },
                {
                    $sort: {
                        fecha_actualizacion: -1,
                        id_cotizacion: -1
                    }
                },
                {
                    $project: {
                        _id: 0,
                        id_cotizacion: 1,
                        codigo_cotizacion: 1,
                        cliente: '$clienteDatos.nombre',
                        tipo_producto: 1,
                        cantidad: 1,
                        estado: 1,
                        fecha_actualizacion: 1,
                        total: {
                            $ifNull: ['$costos.total', 0]
                        }
                    }
                }
            ], req.query);

            res.json(cotizaciones);

        } catch (error) {

            console.error(
                '❌ Error obteniendo cotizaciones aprobadas:',
                error.message
            );

            res.status(500).json({
                error: 'Error al obtener cotizaciones aprobadas',
                detalle: error.message
            });
        }
    }
);


app.get('/api/cotizaciones/historial/rechazadas',
    permitirRoles('administrador', 'cotizador'),
    async (req, res) => {

        try {

            const cotizaciones = await listarBandejaCotizaciones([
                {
                    $match: {
                        estado: 'Rechazada'
                    }
                },
                {
                    $lookup: {
                        from: Cliente.collection.name,
                        localField: 'id_cliente',
                        foreignField: 'id_cliente',
                        as: 'clienteDatos'
                    }
                },
                {
                    $unwind: '$clienteDatos'
                },
                {
                    $sort: {
                        fecha_actualizacion: -1,
                        id_cotizacion: -1
                    }
                },
                {
                    $project: {
                        _id: 0,
                        id_cotizacion: 1,
                        codigo_cotizacion: 1,
                        cliente: '$clienteDatos.nombre',
                        tipo_producto: 1,
                        cantidad: 1,
                        estado: 1,
                        fecha_actualizacion: 1,
                        total: {
                            $ifNull: ['$costos.total', 0]
                        }
                    }
                }
            ], req.query);

            res.json(cotizaciones);

        } catch (error) {

            console.error(
                '❌ Error obteniendo cotizaciones rechazadas:',
                error.message
            );

            res.status(500).json({
                error: 'Error al obtener cotizaciones rechazadas',
                detalle: error.message
            });
        }
    }
);


// ==========================================
// GET - TRABAJOS DE IMPRESIONES POR LOGS
// ==========================================


app.get('/api/ordenes-trabajo/historial-maquinista',
    permitirRoles('maquinista'),
    async (req, res) => {
        try {
            const idUsuario = req.session.user.id;
            const rolUsuario = req.session.user.rol.toLowerCase();
            const etapas = [
                {
                    $match: {
                        estado: { $in: estadosHistorialOT }
                    }
                },
                {
                    $lookup: {
                        from: LogOT.collection.name,
                        localField: 'id_ot',
                        foreignField: 'id_ot',
                        as: 'logs'
                    }
                }
            ];
            if (!esSuperadmin(rolUsuario)) {
                etapas.push({
                    $match: {
                        'logs.id_usuario': idUsuario
                    }
                });
            }

            const ordenes = await OrdenTrabajo.aggregate([
                ...etapas,
                {
                    $lookup: {
                        from: Cotizacion.collection.name,
                        localField: 'id_cotizacion',
                        foreignField: 'id_cotizacion',
                        as: 'cotizacion'
                    }
                },
                {
                    $unwind: '$cotizacion'
                },
                {
                    $sort: {
                        fecha_actualizacion: -1,
                        id_ot: -1
                    }
                },
                {
                    $project: {
                        _id: 0,
                        id_ot: 1,
                        codigo_ot: 1,
                        id_cotizacion: 1,
                        codigo_cotizacion: '$cotizacion.codigo_cotizacion',
                        fecha_requerida: 1,
                        hora_requerida: 1,
                        fecha_actualizacion: 1
                    }
                }
            ]);

            res.json({ ordenes });

        } catch (error) {
            console.error(
                '❌ Error obteniendo historial del maquinista:',
                error
            );

            res.status(500).json({
                error: 'Error interno al obtener historial del maquinista'
            });
        }
    }
);


/*
========================================
GET - LISTAR ÓRDENES DE TRABAJO
========================================
*/
app.get('/api/ordenes-trabajo',
    permitirRoles(
        'administrador',
        'cotizador',
        'diseñador',
        'maquinista'
    ),
    async (req, res) => {

    console.log('🔥 SE RECIBIÓ GET /api/ordenes-trabajo');

    try {
        const paginaSolicitada =
            Number.parseInt(req.query.pagina, 10) || 1;

        const porPagina = 10;

        const pagina = paginaSolicitada < 1
            ? 1
            : paginaSolicitada;

        const estado = req.query.estado || '';
        const prioridad = req.query.prioridad || '';
        const codigoOT = req.query.codigo_ot || '';
        const codigoCotizacion =
            req.query.codigo_cotizacion || '';

        const rolUsuario =
            req.session.user.rol.toLowerCase();

        const condicionesOT = {};
        const enHistorial = req.query.historial === 'true' && ['administrador', 'cotizador'].includes(rolUsuario);

        // ========================================
        // FILTROS POR ROL
        // ========================================

        const estadosActivos = estadosActivosPorRol.get(rolUsuario);
        if (estadosActivos) {
            if (estado && !estadosActivos.includes(estado)) {
                return res.status(403).json({ error: 'El estado solicitado no está disponible para este rol.' });
            }
            condicionesOT.estado = estado || { $in: estadosActivos };
        } else {

            condicionesOT.estado = enHistorial
                ? { $in: estadosHistorialOT }
                : estado || { $nin: estadosFueraBandejaActiva };
        }

        if (prioridad) {
            condicionesOT.prioridad = prioridad;
        }

        // Reproducir el LIKE de SQLite
        // usando una expresión regular sin distinguir mayúsculas.
        // Los códigos tienen formato OT-0001 y COT-0001.

        if (codigoOT) {
            const codigoBuscado =
                `OT-${codigoOT.padStart(4, '0')}`;

            condicionesOT.codigo_ot = {
                $regex: escaparRegex(codigoBuscado),
                $options: 'i'
            };
        }

        const pipeline = [
            {
                $match: condicionesOT
            },
            {
                $lookup: {
                    from: Cotizacion.collection.name,
                    localField: 'id_cotizacion',
                    foreignField: 'id_cotizacion',
                    as: 'cotizacion'
                }
            },
            {
                $unwind: '$cotizacion'
            }
        ];

        if (codigoCotizacion) {
            const codigoBuscado =
                `COT-${codigoCotizacion.padStart(4, '0')}`;

            pipeline.push({
                $match: {
                    'cotizacion.codigo_cotizacion': {
                        $regex: escaparRegex(codigoBuscado),
                        $options: 'i'
                    }
                }
            });
        }

        pipeline.push(
            {
                $lookup: {
                    from: Cliente.collection.name,
                    localField: 'cotizacion.id_cliente',
                    foreignField: 'id_cliente',
                    as: 'clienteDatos'
                }
            },
            {
                $unwind: '$clienteDatos'
            },
            ...ordenarPorFechaReciente({ $ifNull: ['$fecha_actualizacion', '$fecha_creacion'] }, 'id_ot'),
            {
                $facet: {
                    registros: [
                        {
                            $project: {
                                _id: 0,
                                id_ot: 1,
                                codigo_ot: 1,
                                id_cotizacion: 1,
                                codigo_cotizacion:
                                    '$cotizacion.codigo_cotizacion',
                                cliente: '$clienteDatos.nombre',
                                tipo_producto:
                                    '$cotizacion.tipo_producto',
                                cantidad: '$cotizacion.cantidad',
                                estado: 1,
                                prioridad: 1,
                                fecha_requerida: 1,
                                hora_requerida: 1,
                                fecha_creacion: 1,
                                fecha_actualizacion: 1
                            }
                        }
                    ],
                    conteo: [
                        { $count: 'total' }
                    ]
                }
            }
        );

        const [resultado] =
            await OrdenTrabajo.aggregate(pipeline);

        const totalRegistros =
            resultado.conteo[0]?.total || 0;

        const totalPaginas = Math.max(
            1,
            Math.ceil(totalRegistros / porPagina)
        );

        const paginaFinal =
            Math.min(pagina, totalPaginas);

        const offset =
            (paginaFinal - 1) * porPagina;

        const ordenes = resultado.registros.slice(
            offset,
            offset + porPagina
        );

        console.log(
            `✅ Página ${paginaFinal}/${totalPaginas} - ` +
            `${ordenes.length} órdenes`
        );

        res.json({
            ordenes,
            pagina: paginaFinal,
            porPagina,
            totalRegistros,
            totalPaginas
        });

    } catch (error) {

        console.error(
            '❌ Error al consultar órdenes de trabajo:',
            error.message
        );

        res.status(500).json({
            error: 'Error al consultar las órdenes de trabajo',
            detalle: error.message
        });
    }
});

/*
========================================
GET - OBTENER OT POR ID
========================================
*/
app.get('/api/ordenes-trabajo/:id',
    permitirRoles(
        'administrador',
        'cotizador',
        'diseñador',
        'maquinista'
    ),
    async (req, res) => {

    try {

        const ot = await OrdenTrabajo.findOne({
            id_ot: Number(req.params.id)
        })
        .select(
            'id_ot codigo_ot id_cotizacion estado ' +
            'prioridad fecha_requerida hora_requerida -_id'
        )
        .lean();

        if (!ot) {

            return res.status(404).json({
                error: 'Orden de trabajo no encontrada'
            });

        }

        res.json({ ...ot, area_responsable: areaResponsableOT(ot.estado) });

    } catch (error) {

        console.error(
            '❌ Error obteniendo OT:',
            error.message
        );

        res.status(500).json({
            error: 'Error al obtener la orden de trabajo',
            detalle: error.message
        });

    }

});

/*
========================================
PATCH - APROBAR COTIZACIÓN Y CREAR OT
========================================
*/

app.patch('/api/cotizaciones/:id/aprobar',
    permitirRoles('administrador', 'cotizador'),
    async (req, res) => {

        const idCotizacion = Number(req.params.id);
        const idUsuario = req.session.user.id;

        if (!Number.isSafeInteger(idCotizacion) || idCotizacion < 1) {
            return res.status(400).json({
                error: 'ID de cotización inválido'
            });
        }

        const session = await mongoose.startSession();

        try {
            let resultado;

            await session.withTransaction(async () => {

                const cotizacion = await Cotizacion.findOne({
                    id_cotizacion: idCotizacion
                }).session(session);

                if (!cotizacion) {
                    const error = new Error('Cotización no encontrada');
                    error.status = 404;
                    throw error;
                }

                if (cotizacion.estado === 'Aprobada') {
                    const error = new Error('La cotización ya está aprobada');
                    error.status = 400;
                    throw error;
                }

                if (cotizacion.estado === 'Rechazada') {
                    const error = new Error(
                        'Una cotización rechazada no puede ser aprobada'
                    );
                    error.status = 400;
                    throw error;
                }

                if (cotizacion.estado !== 'Pendiente' ||
                    cotizacion.costos?.estado_evaluacion !== 'Propuesta enviada') {
                    const error = new Error(
                        'Solo se puede aprobar una cotización pendiente con una propuesta de mano de obra enviada'
                    );
                    error.status = 400;
                    throw error;
                }

                const otExistente = await OrdenTrabajo.findOne({
                    id_cotizacion: idCotizacion
                }).session(session);

                if (otExistente) {
                    const error = new Error(
                        `La cotización ya tiene asociada la OT ${otExistente.codigo_ot}`
                    );
                    error.status = 400;
                    throw error;
                }

                const prioridad = calcularPrioridad(
                    cotizacion.fecha_requerida,
                    cotizacion.hora_requerida
                );

                const fechaActual = fechaHoraLima();

                const contador = await Contador.findOneAndUpdate(
                    { _id: 'ot' },
                    { $inc: { secuencia: 1 } },
                    {
                        returnDocument: 'after',
                        upsert: true,
                        session
                    }
                );

                const idOT = contador.secuencia;

                const codigoOT =
                    `OT-${String(idOT).padStart(4, '0')}`;

                cotizacion.estado = 'Aprobada';
                cotizacion.fecha_actualizacion = fechaActual;

                await cotizacion.save({ session });

                await OrdenTrabajo.create([{
                    id_ot: idOT,
                    codigo_ot: codigoOT,
                    id_cotizacion: idCotizacion,
                    estado: 'Pendiente',
                    prioridad,
                    fecha_requerida: cotizacion.fecha_requerida,
                    hora_requerida: cotizacion.hora_requerida,
                    fecha_creacion: fechaActual,
                    fecha_actualizacion: fechaActual
                }], { session });

                const contadorLog = await Contador.findOneAndUpdate(
                    { _id: 'log_ot' },
                    { $inc: { secuencia: 1 } },
                    {
                        returnDocument: 'after',
                        upsert: true,
                        session
                    }
                );

                await LogOT.create([{
                    id_logs: contadorLog.secuencia,
                    id_ot: idOT,
                    id_usuario: idUsuario,
                    tipo_evento: 'OT_CREADA',
                    estado_anterior: null,
                    estado_nuevo: 'Pendiente',
                    detalle_evento:
                        `Generada desde ${cotizacion.codigo_cotizacion}`,
                    fecha_hora: fechaActual
                }], { session });

                resultado = {
                    idOT,
                    codigoOT,
                    prioridad
                };
            });

            res.json({
                mensaje: 'Cotización aprobada y OT creada correctamente',
                id_cotizacion: idCotizacion,
                id_ot: resultado.idOT,
                codigo_ot: resultado.codigoOT,
                prioridad: resultado.prioridad
            });

        } catch (error) {
            console.error('❌ Error al aprobar cotización:', error);

            res.status(error.status || 500).json({
                error: error.status
                    ? error.message
                    : 'Error al aprobar cotización y crear OT'
            });

        } finally {
            await session.endSession();
        }
    }
);


// ========================================
// PATCH - RECHAZAR COTIZACIÓN
// ========================================


app.patch('/api/cotizaciones/:id/rechazar',
    permitirRoles('administrador', 'cotizador'),
    async (req, res) => {

        const idCotizacion = Number(req.params.id);

        if (!Number.isSafeInteger(idCotizacion) || idCotizacion < 1) {
            return res.status(400).json({ error: 'ID de cotización inválido' });
        }

        try {
            const cotizacion = await Cotizacion.findOneAndUpdate(
                { id_cotizacion: idCotizacion, estado: 'Pendiente' },
                {
                    $set: {
                        estado: 'Rechazada',
                        fecha_actualizacion: fechaHoraLima()
                    }
                },
                { returnDocument: 'after' }
            ).select('id_cotizacion codigo_cotizacion estado').lean();

            if (!cotizacion) {
                const actual = await Cotizacion.findOne({ id_cotizacion: idCotizacion })
                    .select('estado').lean();
                if (!actual) {
                    return res.status(404).json({ error: 'Cotización no encontrada' });
                }
                if (actual.estado === 'Aprobada') {
                    return res.status(400).json({
                        error: 'Una cotización aprobada no puede ser rechazada'
                    });
                }
                if (actual.estado === 'Rechazada') {
                    return res.status(400).json({ error: 'La cotización ya está rechazada' });
                }
                return res.status(400).json({
                    error: 'Solo se puede rechazar una cotización pendiente'
                });
            }

            console.log(
                `❌ ${cotizacion.codigo_cotizacion} rechazada correctamente.`
            );

            res.json({
                mensaje: 'Cotización rechazada correctamente',
                id_cotizacion: idCotizacion,
                codigo_cotizacion: cotizacion.codigo_cotizacion,
                estado: 'Rechazada'
            });

        } catch (error) {

            console.error(
                '❌ Error al rechazar cotización:',
                error
            );

            res.status(500).json({
                error: 'Error al rechazar cotización',
                detalle: error.message
            });
        }
    }
);


/*
========================================
GET - LOGS DE UNA ORDEN DE TRABAJO
========================================
*/
app.get('/api/ordenes-trabajo/:id/logs',
    permitirRoles(...rolesHistorialOT),
    async (req, res) => {

    const idOT = Number(req.params.id);
    res.set('Cache-Control', 'private, no-store');
    if (!Number.isSafeInteger(idOT) || idOT < 1) {
        return res.status(400).json({ error: 'ID de orden de trabajo inválido' });
    }

    console.log(`🔥 Consultando logs de OT ${idOT}`);

    try {

        // Verificar que la OT exista
        const ot = await OrdenTrabajo.findOne({
            id_ot: idOT
        })
        .select('id_ot codigo_ot id_cotizacion estado -_id')
        .lean();

        if (!ot) {
            return res.status(404).json({
                error: 'Orden de trabajo no encontrada'
            });
        }

        if (!await puedeConsultarHistorialOT(req.session.user, ot, { Cotizacion, LogOT })) {
            return res.status(403).json({ error: 'No tienes permiso para consultar el historial de esta OT.' });
        }

        // Obtener únicamente los logs de esta OT
        const logs = await LogOT.aggregate([
            {
                $match: {
                    id_ot: idOT
                }
            },
            {
                $lookup: {
                    from: OrdenTrabajo.collection.name,
                    localField: 'id_ot',
                    foreignField: 'id_ot',
                    as: 'ot'
                }
            },
            {
                $unwind: '$ot'
            },
            {
                $lookup: {
                    from: Usuario.collection.name,
                    localField: 'id_usuario',
                    foreignField: 'id_usuario',
                    as: 'usuarioInfo'
                }
            },
            {
                $unwind: '$usuarioInfo'
            },
            {
                $sort: {
                    fecha_hora: -1,
                    id_logs: -1
                }
            },
            {
                $project: {
                    _id: 0,
                    id_logs: 1,
                    id_ot: 1,
                    codigo_ot: '$ot.codigo_ot',
                    id_usuario: 1,
                    usuario: '$usuarioInfo.usuario',
                    tipo_evento: 1,
                    estado_anterior: 1,
                    estado_nuevo: 1,
                    detalle_evento: 1,
                    fecha_hora: 1
                }
            }
        ]);

        console.log(
            `✅ Logs encontrados para ${ot.codigo_ot}:`,
            logs.length
        );

        res.json({
            orden_trabajo: { id_ot: ot.id_ot, codigo_ot: ot.codigo_ot },
            logs: logs
        });

    } catch (error) {

        console.error(
            '❌ Error al consultar logs:',
            error.message
        );

        res.status(500).json({
            error: 'Error al consultar los logs de la orden de trabajo',
            detalle: error.message
        });

    }

});


/*
========================================
GET - IMPRESIONES DE UNA OT
========================================
*/
app.post('/api/ordenes-trabajo/:id/impresion',
    permitirRoles('administrador', 'maquinista'),
    async (req, res) => {

    const idOT = Number(req.params.id);

    const {
        id_diseño,
        codigo_maquina,
        cantidad_impresa,
        observaciones
    } = req.body;

    const id_usuario = req.session.user.id;

    try {
        // Verificar que la OT exista
        const ot = await OrdenTrabajo.findOne({
            id_ot: idOT
        }).select('id_ot codigo_ot estado -_id').lean();

        if (!ot) {
            return res.status(404).json({
                error: 'Orden de trabajo no encontrada'
            });
        }

        // Validar campos obligatorios
        if (!id_diseño || !codigo_maquina || !cantidad_impresa) {
            return res.status(400).json({
                error: 'id_diseño, codigo_maquina y cantidad_impresa son obligatorios'
            });
        }

        const unidades = typeof cantidad_impresa === 'string' ? Number(cantidad_impresa) : cantidad_impresa;
        if (!Number.isSafeInteger(unidades) || unidades <= 0) {
            return res.status(400).json({ error: 'La cantidad impresa debe ser un número entero mayor que cero.' });
        }

        // Verificar que el diseño pertenezca a esta OT
        const diseño = await Diseno.findOne({
            id_diseño: Number(id_diseño),
            id_ot: idOT
        }).select('id_diseño id_ot nombre_diseño archivo_diseño -_id').lean();

        if (!diseño) {
            return res.status(400).json({
                error: 'El diseño no existe o no pertenece a esta OT'
            });
        }

        // Verificar usuario
        const usuario = await Usuario.findOne({
            id_usuario: id_usuario
        }).select('id_usuario usuario -_id').lean();

        if (!usuario) {
            return res.status(400).json({
                error: 'El usuario indicado no existe'
            });
        }

        const nueva = await guardarTrabajoEnOT(idOT, async session => {
            const contadorImpresion = await Contador.findOneAndUpdate(
                { _id: 'impresion' },
                { $inc: { secuencia: 1 } },
                { returnDocument: 'after', upsert: true, session }
            );

            if (!contadorImpresion) throw new Error('Contador de impresiones no inicializado');

            const [impresion] = await Impresion.create([{
                id_impresion: contadorImpresion.secuencia,
                id_ot: idOT,
                id_diseño: Number(id_diseño),
                id_usuario,
                codigo_maquina,
                cantidad_impresa: unidades,
                observaciones: observaciones || null,
                fecha_impresion: fechaHoraLima()
            }], { session });

            await registrarLog(idOT, id_usuario, 'IMPRESION_REGISTRADA', null, null, unidades + ' unidades - ' + codigo_maquina, session);
            return impresion;
        });

        if (!nueva) {
            return res.status(409).json({ error: 'La orden ya está finalizada o entregada y no admite nuevas impresiones.' });
        }

        res.status(201).json({
            mensaje: 'Impresión registrada correctamente',
            impresion: {
                id_impresion: nueva.id_impresion,
                id_ot: nueva.id_ot,
                codigo_ot: ot.codigo_ot,
                id_diseño: nueva.id_diseño,
                nombre_diseño: diseño.nombre_diseño,
                id_usuario: nueva.id_usuario,
                usuario: usuario.usuario,
                codigo_maquina: nueva.codigo_maquina,
                cantidad_impresa: nueva.cantidad_impresa,
                fecha_impresion: nueva.fecha_impresion,
                observaciones: nueva.observaciones
            }
        });

    } catch (error) {
        console.error('❌ Error al registrar impresión:', error.message);

        res.status(500).json({
            error: 'Error al registrar la impresión',
            detalle: error.message
        });
    }
});

const Impresion = mongoose.model(
    'Impresion',
    new mongoose.Schema(
        {
            id_impresion: Number,
            id_ot: Number,
            id_diseño: Number,
            id_usuario: Number,
            codigo_maquina: String,
            cantidad_impresa: Number,
            observaciones: String,
            fecha_impresion: String
        },
        { collection: 'impresiones' }
    )
);



app.get('/api/ordenes-trabajo/:id/impresiones',
    permitirRoles('administrador', 'cotizador', 'diseñador', 'maquinista'),
    async (req, res) => {
        try {
            const idOT = Number(req.params.id);

            if (!Number.isSafeInteger(idOT) || idOT < 1) {
                return res.status(400).json({
                    error: 'ID de orden de trabajo inválido'
                });
            }

            const ot = await OrdenTrabajo.findOne({
                id_ot: idOT
            }).select('id_ot codigo_ot -_id').lean();

            if (!ot) {
                return res.status(404).json({
                    error: 'Orden de trabajo no encontrada'
                });
            }

            const impresiones = await Impresion.aggregate([
                { $match: { id_ot: idOT } },
                ...ordenarPorFechaReciente('$fecha_impresion', 'id_impresion'),
                { $project: { _id: 0, __v: 0 } }
            ]);

            res.json({
                orden_trabajo: ot,
                impresiones
            });

        } catch (error) {
            console.error(
                '❌ Error consultando impresiones:',
                error.message
            );

            res.status(500).json({
                error: 'Error al consultar las impresiones'
            });
        }
    }
);


/*
========================================
PATCH - ACTUALIZAR ESTADO DE OT
========================================
*/
app.patch('/api/ordenes-trabajo/:id/estado',
    permitirRoles('administrador', 'cotizador', 'diseñador', 'maquinista'),
    async (req, res) => {

    const idOT = Number(req.params.id);
    const { estado_nuevo } = req.body;
    const id_usuario = req.session.user.id;

    try {
        const ot = await OrdenTrabajo.findOne({ id_ot: idOT }).lean();

        if (!ot) {
            return res.status(404).json({
                error: 'Orden de trabajo no encontrada'
            });
        }

        if (!estadosOT.includes(estado_nuevo)) {
            return res.status(400).json({
                error: 'Estado no válido',
                estado_recibido: estado_nuevo,
                estados_permitidos: estadosOT
            });
        }

        const rolUsuario = req.session.user.rol.toLowerCase();

        if (ot.estado === estado_nuevo) {
            return res.status(400).json({
                error: 'La OT ya se encuentra en ese estado',
                estado_actual: ot.estado
            });
        }

        if (!permiteCambiarEstadoOT(rolUsuario, ot.estado, estado_nuevo)) {
            return res.status(400).json({
                error: 'Transición de estado no permitida',
                estado_actual: ot.estado,
                estado_solicitado: estado_nuevo
            });
        }

        const { motivo, error: errorMotivo } = validarMotivoDevolucion(ot.estado, estado_nuevo, req.body.motivo);
        if (errorMotivo) {
            return res.status(400).json({ error: errorMotivo });
        }

        const requisitoPendiente = esSuperadmin(rolUsuario)
            ? null
            : await comprobarRequisitosAvance({
                idOT,
                idCotizacion: ot.id_cotizacion,
                Cotizacion,
                estadoActual: ot.estado,
                estadoNuevo: estado_nuevo,
                Diseno,
                Impresion,
                LogOT
            });
        if (requisitoPendiente) {
            return res.status(400).json({ error: requisitoPendiente });
        }

        const estadoAnterior = ot.estado;
        const versionEstado = ot.version_estado ?? { $exists: false };
        const cambio = 'La OT cambió de ' + estadoAnterior + ' a ' + estado_nuevo;
        let detalle = motivo ? cambio + '. Motivo: ' + motivo : cambio;
        if (estado_nuevo === 'Finalizada') detalle = 'Conformidad registrada. ' + cambio;
        if (estado_nuevo === 'Entregada') detalle = 'Entrega al cliente registrada. ' + cambio;

        // Guardar juntos el cambio de estado y su historial, incluida la justificación.
        const actualizada = await mongoose.connection.transaction(async session => {
            const fecha = fechaHoraLima();
            const resultado = await OrdenTrabajo.updateOne(
                { id_ot: idOT, estado: estadoAnterior, version_estado: versionEstado },
                {
                    $set: { estado: estado_nuevo, fecha_actualizacion: fecha },
                    $inc: { version_estado: 1 }
                },
                { session }
            );
            if (resultado.modifiedCount !== 1) return false;

            const contadorLog = await Contador.findOneAndUpdate(
                { _id: 'log_ot' },
                { $inc: { secuencia: 1 } },
                { returnDocument: 'after', upsert: true, session }
            );

            if (!contadorLog) {
                throw new Error('Contador de logs no inicializado');
            }

            await LogOT.create([{
                id_logs: contadorLog.secuencia,
                id_ot: idOT,
                id_usuario,
                tipo_evento: 'ESTADO_CAMBIADO',
                estado_anterior: estadoAnterior,
                estado_nuevo,
                detalle_evento: detalle,
                fecha_hora: fecha
            }], { session });

            return true;
        });

        if (!actualizada) {
            return res.status(400).json({
                error: 'Transición de estado no permitida',
                estado_actual: (await OrdenTrabajo.findOne({ id_ot: idOT }).lean())?.estado,
                estado_solicitado: estado_nuevo
            });
        }

        const otActualizada = await OrdenTrabajo.findOne({
            id_ot: idOT
        }).select(
            'id_ot codigo_ot id_cotizacion estado prioridad fecha_requerida hora_requerida fecha_creacion fecha_actualizacion -_id'
        ).lean();

        res.json({
            mensaje: 'Estado de la OT actualizado correctamente',
            orden_trabajo: otActualizada
        });

    } catch (error) {
        console.error('❌ Error actualizando estado de OT:', error);

        res.status(500).json({
            error: 'Error interno al actualizar el estado de la OT'
        });
    }
});

/*
========================================
INICIAR SERVIDOR
========================================
*/


async function iniciarServidor() {
    try {
        await conectarMongoDB();

        await inicializarContadorUsuarios();

        await actualizarPrioridades();

        setInterval(() => {
            actualizarPrioridades();
        }, 60 * 1000);

        const intervaloCorreo = Number(process.env.MONITOREO_EMAIL_INTERVAL_MS);
        if (intervaloCorreo > 0) {
            setInterval(() => {
                obtenerMetricasProcesos({
                    OrdenTrabajo,
                    LogOT,
                    mapaCpu: obtenerMapaCpu(),
                    mapaRecursos: obtenerMapaRecursos()
                }).catch(error => {
                    console.error('❌ Correo periódico monitoreo:', error.message);
                });
            }, intervaloCorreo);
        }

        app.listen(PORT, () => {
            console.log(`🚀 Servidor ejecutándose en el puerto ${PORT}`);
            console.log('🍃 Base de datos: MongoDB');
            try {
                const { estadoConfiguracionCorreo } = require('./alertas-email-monitoreo');
                const correo = estadoConfiguracionCorreo();
                if (correo.destinatarios) {
                    console.log(
                        correo.habilitado
                            ? `📧 Alertas correo: activas (${correo.destinatarios} destinatario(s))`
                            : '📧 Alertas correo: destinatario definido; complete SMTP en .env'
                    );
                }
            } catch {
                // Opcional
            }
        });

    } catch (error) {
        console.error(
            '❌ No se pudo iniciar el servidor:',
            error.message
        );

        process.exit(1);
    }
}

iniciarServidor();

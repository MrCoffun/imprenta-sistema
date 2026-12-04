const test = require('node:test');
const assert = require('node:assert/strict');
const {
    armarCuerpoCorreo,
    asuntoCorreo,
    notificarCorreoDesdeMetricas,
    reiniciarThrottleCorreo
} = require('../src/alertas-email-monitoreo');

test.beforeEach(() => {
    reiniciarThrottleCorreo();
});

test('el módulo del reporte de APIs lentas carga con el SDK de Resend', () => {
    const { enviarCorreoApisLentas } = require('../src/servicios/correo');
    const { Resend } = require('resend');
    assert.equal(typeof enviarCorreoApisLentas, 'function');
    assert.equal(typeof Resend, 'function');
});

test('arma correo con APIs lentas y rotas', () => {
    const cuerpo = armarCuerpoCorreo({
        lentas: [
            {
                metodo: 'GET',
                ruta: '/api/ordenes-trabajo',
                duracionMs: 2500,
                estado: 200
            }
        ],
        fallos: {
            recientes: [
                {
                    metodo: 'POST',
                    ruta: '/api/cotizaciones',
                    estado: 500,
                    motivo: 'Error interno'
                }
            ],
            porApi: [{ api: 'POST /api/cotizaciones', cantidad: 2 }]
        },
        apisFallidasHttp: []
    });
    assert.ok(cuerpo);
    assert.match(cuerpo, /APIs lentas/);
    assert.match(cuerpo, /ordenes-trabajo/);
    assert.match(cuerpo, /fallidas recientes/);

    const asunto = asuntoCorreo({
        lentas: [{ duracionMs: 2500 }],
        fallos: { recientes: [{ estado: 500 }] }
    });
    assert.match(asunto, /lenta/);
    assert.match(asunto, /fallo/);
});

test('no arma correo si no hay lentas ni fallos', () => {
    const cuerpo = armarCuerpoCorreo({ lentas: [], fallos: { recientes: [], porApi: [] } });
    assert.equal(cuerpo, null);
});

function configurarSmtpDePrueba(t) {
    const variables = {
        MONITOREO_EMAIL_ENABLED: 'true',
        MONITOREO_ALERTAS_EMAIL: 'operaciones@imprenta.example; soporte@imprenta.example',
        MONITOREO_SMTP_HOST: 'smtp.imprenta.invalid',
        MONITOREO_SMTP_PORT: '465',
        MONITOREO_SMTP_USER: 'alertas@imprenta.example',
        MONITOREO_SMTP_PASS: 'clave-ficticia-solo-test',
        MONITOREO_SMTP_FROM: 'alertas@imprenta.example'
    };
    const anteriores = Object.fromEntries(
        Object.keys(variables).map(nombre => [nombre, process.env[nombre]])
    );
    t.after(() => {
        for (const [nombre, valor] of Object.entries(anteriores)) {
            if (valor === undefined) delete process.env[nombre];
            else process.env[nombre] = valor;
        }
    });
    Object.assign(process.env, variables);
    return variables;
}

test('compone el correo de prueba con Nodemailer sin conectar a SMTP', async t => {
    const nodemailer = require('nodemailer');
    const { enviarCorreoPruebaMonitoreo } = require('../src/alertas-email-monitoreo');
    const variables = configurarSmtpDePrueba(t);
    const crearTransporte = nodemailer.createTransport.bind(nodemailer);
    let configuracion;
    let mensaje;
    t.mock.method(nodemailer, 'createTransport', opciones => {
        configuracion = opciones;
        const transporteLocal = crearTransporte({ streamTransport: true, buffer: true });
        return {
            async sendMail(opcionesMensaje) {
                mensaje = await transporteLocal.sendMail(opcionesMensaje);
                return mensaje;
            }
        };
    });

    const resultado = await enviarCorreoPruebaMonitoreo();

    assert.deepEqual(resultado, { ok: true });
    assert.equal(configuracion.host, variables.MONITOREO_SMTP_HOST);
    assert.equal(configuracion.port, 465);
    assert.equal(configuracion.secure, true);
    assert.deepEqual(configuracion.auth, {
        user: variables.MONITOREO_SMTP_USER,
        pass: variables.MONITOREO_SMTP_PASS
    });
    assert.deepEqual(mensaje.envelope, {
        from: 'alertas@imprenta.example',
        to: ['operaciones@imprenta.example', 'soporte@imprenta.example']
    });
    assert.ok(Buffer.isBuffer(mensaje.message));
    const contenido = mensaje.message.toString('utf8');
    assert.match(contenido, /Subject: \[Imprenta\] Prueba de alertas de monitoreo/);
    assert.match(contenido, /No es una alerta real/);
});

test('envía una sola alerta cuando coinciden dos evaluaciones', async t => {
    configurarSmtpDePrueba(t);
    const nodemailer = require('nodemailer');
    const datos = { fallos: { recientes: [{ metodo: 'GET', ruta: '/qa', estado: 500 }] } };
    const { promise, resolve } = Promise.withResolvers();
    let envios = 0;
    t.mock.method(nodemailer, 'createTransport', () => ({
        async sendMail() {
            envios++;
            if (envios === 1) await promise;
        }
    }));

    const primero = notificarCorreoDesdeMetricas(datos);
    const duplicado = await notificarCorreoDesdeMetricas(datos);
    resolve();

    assert.deepEqual(await primero, { ok: true });
    assert.equal(duplicado.motivo, 'throttle');
    assert.equal((await notificarCorreoDesdeMetricas(datos)).motivo, 'throttle');
    assert.equal(envios, 1);
});

test('permite reintentar una alerta cuando falla el transporte SMTP', async t => {
    configurarSmtpDePrueba(t);
    const nodemailer = require('nodemailer');
    const datos = { fallos: { recientes: [{ metodo: 'GET', ruta: '/qa', estado: 500 }] } };
    let envios = 0;
    t.mock.method(console, 'error', () => {});
    t.mock.method(nodemailer, 'createTransport', () => ({
        async sendMail() {
            envios++;
            if (envios === 1) throw new Error('Fallo de prueba');
        }
    }));
    assert.equal((await notificarCorreoDesdeMetricas(datos)).motivo, 'error_smtp');
    assert.deepEqual(await notificarCorreoDesdeMetricas(datos), { ok: true });
    assert.equal(envios, 2);
});

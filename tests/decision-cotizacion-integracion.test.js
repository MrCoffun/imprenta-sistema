const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const net = require('node:net');
const path = require('node:path');
const { setTimeout: esperar } = require('node:timers/promises');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');

// Ejecutar con MONGODB_URI_PRUEBA_COTIZACIONES apuntando a un replica set local.
const uriPrueba = process.env.MONGODB_URI_PRUEBA_COTIZACIONES;

async function puertoLocal() {
    const servidor = net.createServer();
    servidor.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    const { port } = servidor.address();
    servidor.close();
    await once(servidor, 'close');
    return port;
}

async function abrirSesion(base, usuario, contraseña) {
    const inicial = await fetch(base + '/api/csrf-token');
    const cookie = inicial.headers.get('set-cookie').split(';')[0];
    const { csrfToken } = await inicial.json();
    const ingreso = await fetch(base + '/api/login', {
        method: 'POST',
        headers: { Cookie: cookie, 'X-CSRF-Token': csrfToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ usuario, contraseña })
    });
    assert.equal(ingreso.status, 200, await ingreso.text());
    const cookieActiva = ingreso.headers.get('set-cookie').split(';')[0];
    const tokenActivo = await fetch(base + '/api/csrf-token', { headers: { Cookie: cookieActiva } });
    return { Cookie: cookieActiva, 'X-CSRF-Token': (await tokenActivo.json()).csrfToken };
}

test('CU-05 exige la propuesta y mantiene una sola decisión bajo concurrencia',
    { skip: !uriPrueba, timeout: 60_000 }, async t => {
        const destino = new URL(uriPrueba);
        assert.equal(destino.protocol, 'mongodb:');
        assert.equal(destino.hostname, '127.0.0.1');
        destino.pathname = '/cotizaciones_prueba_' + randomUUID().replaceAll('-', '');
        const conexion = await mongoose.createConnection(destino.toString(), {
            serverSelectionTimeoutMS: 5_000
        }).asPromise();
        let servidor;
        let detenido;
        t.after(async () => {
            try {
                if (servidor) {
                    servidor.kill();
                    await detenido;
                }
            } finally {
                try {
                    await conexion.dropDatabase();
                } finally {
                    await conexion.close();
                }
            }
        });
        const cotizaciones = conexion.collection('cotizaciones');
        const ordenes = conexion.collection('ordenes_trabajo');
        const historial = conexion.collection('logs_ot');
        await conexion.createCollection('logs_ot');

        const usuario = 'cotizador_prueba';
        const contraseña = randomUUID();
        await conexion.collection('usuarios').insertOne({
            id_usuario: 1, nombres: 'Cuenta', apellidos: 'de prueba', usuario,
            contraseña: await bcrypt.hash(contraseña, 4), rol: 'cotizador', estado: true
        });

        async function registrar(id, evaluacion) {
            const cotizacion = {
                id_cotizacion: id, codigo_cotizacion: 'COT-' + id, id_cliente: 1, id_usuario: 1,
                tipo_producto: 'Volante', tamaño: 'A4', material: 'Papel', impresion: 'Digital',
                color: 'Color', cantidad: 1000, fecha_requerida: '2099-12-31', hora_requerida: '18:00',
                estado: 'Pendiente'
            };
            if (evaluacion) {
                cotizacion.costos = {
                    id_tarifa: 1, cantidad_millares: 1, costo_produccion: 100,
                    mano_obra_diseño: 20, total: 120, estado_evaluacion: evaluacion
                };
            }
            await cotizaciones.insertOne(cotizacion);
        }

        const puerto = await puertoLocal();
        const base = 'http://127.0.0.1:' + puerto;
        const repo = path.resolve(__dirname, '..');
        servidor = spawn(process.execPath, ['src/server-mongodb.js'], {
            cwd: repo,
            env: {
                ...process.env, NODE_ENV: 'test', PORT: String(puerto), MONGODB_URI: destino.toString(),
                MONITOREO_EMAIL_ENABLED: 'false', MONITOREO_EMAIL_INTERVAL_MS: '0'
            },
            stdio: ['ignore', 'pipe', 'pipe']
        });
        detenido = once(servidor, 'exit');
        let inicializado = false;
        let errores = '';
        servidor.stdout.on('data', buffer => {
            if (buffer.toString().includes('puerto ' + puerto)) inicializado = true;
        });
        servidor.stderr.on('data', buffer => { errores += buffer.toString(); });
        for (let intento = 0; intento < 100 && !inicializado && servidor.exitCode === null; intento++) {
            await esperar(100);
        }
        assert.ok(inicializado, errores || 'El servidor de prueba no inició');

        const aprobador = await abrirSesion(base, usuario, contraseña);
        const quienRechaza = await abrirSesion(base, usuario, contraseña);
        async function decidir(id, decision, sesion) {
            const respuesta = await fetch(base + '/api/cotizaciones/' + id + '/' + decision, {
                method: 'PATCH', headers: sesion
            });
            return { estadoHttp: respuesta.status, datos: await respuesta.json() };
        }

        await t.test('la propuesta debe existir y estar enviada', async () => {
            await registrar(1);
            await registrar(2, 'Pendiente');
            for (const id of [1, 2]) {
                const respuesta = await decidir(id, 'aprobar', aprobador);
                assert.equal(respuesta.estadoHttp, 400);
                assert.match(respuesta.datos.error, /propuesta de mano de obra enviada/);
                assert.equal((await cotizaciones.findOne({ id_cotizacion: id })).estado, 'Pendiente');
                assert.equal(await ordenes.countDocuments({ id_cotizacion: id }), 0);
            }
            assert.equal(await historial.countDocuments({ tipo_evento: 'OT_CREADA' }), 0);
            assert.equal((await decidir(1, 'rechazar', quienRechaza)).estadoHttp, 200);
        });

        await t.test('las dos decisiones concurrentes conservan una sola resolución', async t => {
            let aprobadas = 0;
            for (let id = 10; id < 22; id++) {
                await registrar(id, 'Propuesta enviada');
                const decisiones = [
                    () => decidir(id, 'aprobar', aprobador),
                    () => decidir(id, 'rechazar', quienRechaza)
                ];
                if (id % 2 !== 0) decisiones.reverse();
                // Variar el orden de llegada además de enviar pares sin demora.
                const demora = id < 14 ? 0 : (id < 18 ? 4 : 8);
                const [primera, segunda] = decisiones;
                const respuestas = await Promise.all([
                    primera(), demora ? esperar(demora).then(segunda) : segunda()
                ]);
                assert.deepEqual(respuestas.map(r => r.estadoHttp).sort(), [200, 400], JSON.stringify(respuestas));

                const actual = await cotizaciones.findOne({ id_cotizacion: id });
                const ot = await ordenes.find({ id_cotizacion: id }).toArray();
                const ganador = respuestas.find(r => r.estadoHttp === 200).datos;
                if (actual.estado === 'Aprobada') {
                    aprobadas++;
                    assert.equal(ot.length, 1);
                    assert.equal(ot[0].id_ot, ganador.id_ot);
                    assert.equal(ot[0].estado, 'Pendiente');
                    assert.equal(await historial.countDocuments({ id_ot: ot[0].id_ot, tipo_evento: 'OT_CREADA' }), 1);
                } else {
                    assert.equal(actual.estado, 'Rechazada');
                    assert.equal(ganador.estado, 'Rechazada');
                    assert.equal(ot.length, 0);
                }
            }
            // Comprueba las dos resoluciones finales aunque una gane todas las carreras.
            await registrar(30, 'Propuesta enviada');
            assert.equal((await decidir(30, 'aprobar', aprobador)).estadoHttp, 200);
            assert.equal((await decidir(30, 'rechazar', quienRechaza)).estadoHttp, 400);
            assert.equal(await ordenes.countDocuments({ id_cotizacion: 30 }), 1);
            await registrar(31, 'Propuesta enviada');
            assert.equal((await decidir(31, 'rechazar', quienRechaza)).estadoHttp, 200);
            assert.equal((await decidir(31, 'aprobar', aprobador)).estadoHttp, 400);
            assert.equal(await ordenes.countDocuments({ id_cotizacion: 31 }), 0);
            assert.equal(await historial.countDocuments({ tipo_evento: 'OT_CREADA' }), aprobadas + 1);
            t.diagnostic('12 decisiones concurrentes. Aprobaciones: ' + aprobadas + '. Rechazos: ' + (12 - aprobadas) + '.');
        });
    });

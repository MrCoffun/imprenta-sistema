// nicole estubo aqui: alertas por correo (APIs lentas / rotas)
const UMBRAL_LENTA_MS = Number(process.env.MONITOREO_UMBRAL_LENTA_MS) || 2000;
const INTERVALO_MIN_MS = Number(process.env.MONITOREO_EMAIL_MIN_INTERVAL_MS) || 15 * 60 * 1000;

let ultimoEnvioMs = 0;
let ultimaFirma = '';
const firmasEnCurso = new Set();

function listaDestinatarios() {
    const crudo = process.env.MONITOREO_ALERTAS_EMAIL || '';
    return crudo
        .split(/[,;]/)
        .map(item => item.trim())
        .filter(item => item.includes('@'));
}

function smtpConfigurado() {
    return Boolean(
        process.env.MONITOREO_SMTP_HOST &&
            process.env.MONITOREO_SMTP_USER &&
            process.env.MONITOREO_SMTP_PASS
    );
}

function correoHabilitado() {
    if (process.env.MONITOREO_EMAIL_ENABLED === 'false') return false;
    return listaDestinatarios().length > 0 && smtpConfigurado();
}

function armarCuerpoCorreo(datos = {}) {
    const lentas = (datos.lentas || []).filter(item => Number(item.duracionMs) >= UMBRAL_LENTA_MS);
    const fallosRecientes = datos.fallos?.recientes || [];
    const httpRotas = fallosRecientes.filter(item => Number(item.estado) >= 400);
    const porApiFallos = datos.fallos?.porApi || [];
    const apisHttp = datos.apisFallidasHttp || [];
    const apisTecnicas = datos.apisFallidasTecnicas || [];

    const lineas = [];
    lineas.push('Sistema Imprenta — alerta de monitoreo');
    lineas.push(`Generado: ${new Date().toLocaleString('es-PE', { timeZone: 'America/Lima' })}`);
    lineas.push('');

    if (lentas.length) {
        lineas.push(`APIs lentas (≥ ${UMBRAL_LENTA_MS} ms): ${lentas.length}`);
        lentas.slice(0, 20).forEach(item => {
            lineas.push(
                `  · ${item.metodo} ${item.ruta} — ${item.duracionMs} ms — HTTP ${item.estado}`
            );
        });
        lineas.push('');
    }

    if (httpRotas.length) {
        lineas.push(`Peticiones fallidas recientes: ${httpRotas.length}`);
        httpRotas.slice(0, 15).forEach(item => {
            lineas.push(
                `  · ${item.metodo} ${item.ruta} — ${item.estado} — ${item.motivo || item.tipo || '—'}`
            );
        });
        lineas.push('');
    }

    if (porApiFallos.length) {
        lineas.push('Agregado por API (fallos / lentas):');
        porApiFallos.slice(0, 12).forEach(item => {
            lineas.push(`  · ${item.api} × ${item.cantidad}`);
        });
        lineas.push('');
    }

    if (apisHttp.length || apisTecnicas.length) {
        lineas.push('Ventana 5 min — APIs con más problemas:');
        [...apisHttp, ...apisTecnicas].slice(0, 10).forEach(item => {
            lineas.push(`  · ${item.api} × ${item.cantidad} (último HTTP ${item.ultimoEstado})`);
        });
        lineas.push('');
    }

    const latencias = (datos.errores || []).filter(
        item => !item.insuficiente && ['WARNING', 'ERROR'].includes(item.nivel)
    );
    if (latencias.length) {
        lineas.push('Métricas en WARNING/ERROR:');
        latencias.forEach(item => {
            lineas.push(`  · ${item.nombre}: ${item.valor}${item.unidad || ''} (${item.nivel})`);
        });
        lineas.push('');
    }

    if (lentas.length === 0 && httpRotas.length === 0 && porApiFallos.length === 0) {
        return null;
    }

    lineas.push('Revise Gestión de procesos → Operaciones / Fallos / Alertas.');
    return lineas.join('\n');
}

function firmaCorreo(datos, cuerpo) {
    const lentas = (datos.lentas || []).length;
    const fallos = (datos.fallos?.recientes || []).length;
    const apis = (datos.fallos?.porApi || [])
        .slice(0, 5)
        .map(item => `${item.api}:${item.cantidad}`)
        .join('|');
    return `${lentas}:${fallos}:${apis}:${cuerpo?.length || 0}`;
}

function asuntoCorreo(datos) {
    const nLentas = (datos.lentas || []).filter(item => Number(item.duracionMs) >= UMBRAL_LENTA_MS).length;
    const nFallos = (datos.fallos?.recientes || []).filter(item => Number(item.estado) >= 400).length;
    const partes = [];
    if (nLentas) partes.push(`${nLentas} lenta(s)`);
    if (nFallos) partes.push(`${nFallos} fallo(s)`);
    if (!partes.length) partes.push('revisión monitoreo');
    return `[Imprenta] APIs: ${partes.join(' · ')}`;
}

async function enviarCorreoMonitoreo({ asunto, texto }) {
    if (!correoHabilitado()) return { ok: false, motivo: 'correo_no_configurado' };

    let nodemailer;
    try {
        nodemailer = require('nodemailer');
    } catch {
        console.warn(
            '⚠️ MONITOREO_ALERTAS_EMAIL definido pero falta npm install nodemailer'
        );
        return { ok: false, motivo: 'sin_nodemailer' };
    }

    const puerto = Number(process.env.MONITOREO_SMTP_PORT) || 587;
    const transport = nodemailer.createTransport({
        host: process.env.MONITOREO_SMTP_HOST,
        port: puerto,
        secure: puerto === 465,
        auth: {
            user: process.env.MONITOREO_SMTP_USER,
            pass: process.env.MONITOREO_SMTP_PASS
        }
    });

    const from =
        process.env.MONITOREO_SMTP_FROM ||
        process.env.MONITOREO_SMTP_USER;

    await transport.sendMail({
        from,
        to: listaDestinatarios().join(', '),
        subject: asunto,
        text: texto
    });

    return { ok: true };
}

async function notificarCorreoDesdeMetricas(datos = {}) {
    if (!listaDestinatarios().length) {
        return { ok: false, motivo: 'sin_destinatarios' };
    }

    const cuerpo = armarCuerpoCorreo(datos);
    if (!cuerpo) {
        return { ok: false, motivo: 'sin_problemas' };
    }

    const firma = firmaCorreo(datos, cuerpo);
    const ahora = Date.now();
    if (firmasEnCurso.has(firma) ||
        (firma === ultimaFirma && ahora - ultimoEnvioMs < INTERVALO_MIN_MS)) {
        return { ok: false, motivo: 'throttle' };
    }

    firmasEnCurso.add(firma);
    try {
        const resultado = await enviarCorreoMonitoreo({
            asunto: asuntoCorreo(datos),
            texto: cuerpo
        });
        if (resultado.ok) {
            ultimoEnvioMs = Date.now();
            ultimaFirma = firma;
            console.log(
                `📧 Alerta monitoreo enviada a ${listaDestinatarios().join(', ')}`
            );
        }
        return resultado;
    } catch (error) {
        console.error('❌ No se pudo enviar correo de monitoreo:', error.message);
        return { ok: false, motivo: 'error_smtp', error: error.message };
    } finally {
        firmasEnCurso.delete(firma);
    }
}

function estadoConfiguracionCorreo() {
    return {
        habilitado: correoHabilitado(),
        destinatarios: listaDestinatarios().length,
        smtp: smtpConfigurado(),
        umbralLentaMs: UMBRAL_LENTA_MS,
        intervaloMinMs: INTERVALO_MIN_MS
    };
}

function reiniciarThrottleCorreo() {
    ultimoEnvioMs = 0;
    ultimaFirma = '';
}

async function enviarCorreoPruebaMonitoreo() {
    const cuando = new Date().toLocaleString('es-PE', { timeZone: 'America/Lima' });
    const destinos = listaDestinatarios().join(', ') || '(sin destinatario)';
    const texto = [
        'Sistema Imprenta — correo de prueba',
        `Generado: ${cuando}`,
        '',
        'Si recibes este mensaje, las alertas de monitoreo (APIs lentas y fallos HTTP) están bien configuradas.',
        `Destinatario configurado: ${destinos}`,
        '',
        'No es una alerta real; solo validación SMTP.'
    ].join('\n');

    try {
        return await enviarCorreoMonitoreo({
            asunto: '[Imprenta] Prueba de alertas de monitoreo',
            texto
        });
    } catch (error) {
        return { ok: false, motivo: 'error_smtp', error: error.message };
    }
}

module.exports = {
    UMBRAL_LENTA_MS,
    armarCuerpoCorreo,
    asuntoCorreo,
    notificarCorreoDesdeMetricas,
    estadoConfiguracionCorreo,
    reiniciarThrottleCorreo,
    listaDestinatarios,
    enviarCorreoPruebaMonitoreo
};

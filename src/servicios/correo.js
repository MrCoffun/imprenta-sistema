const { Resend } = require('resend');
const nodemailer = require('nodemailer');

const CORREO_NICOLE = 'nicole.hernandez@sanna.pe';

function correoHabilitado() {
    return String(process.env.MAIL_ENABLED || 'true').toLowerCase() !== 'false';
}

function correoDestino() {
    return (process.env.MAIL_TO || CORREO_NICOLE).trim();
}

function remitenteResend() {
    // Sin dominio propio, Resend permite este remitente de prueba.
    return process.env.MAIL_FROM || 'Imprenta Nicole <onboarding@resend.dev>';
}

async function enviarConResend({ para, asunto, texto, html }) {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
        return null;
    }

    const resend = new Resend(apiKey);
    const { data, error } = await resend.emails.send({
        from: remitenteResend(),
        to: [para],
        subject: asunto,
        text: texto,
        html: html || undefined
    });

    if (error) {
        throw new Error(error.message || JSON.stringify(error));
    }

    console.log(`📧 Correo enviado con Resend a ${para} · id=${data?.id}`);
    return { messageId: data?.id, proveedor: 'resend' };
}

async function enviarConEthereal({ para, asunto, texto, html }) {
    const testAccount = await nodemailer.createTestAccount();
    const transporter = nodemailer.createTransport({
        host: 'smtp.ethereal.email',
        port: 587,
        secure: false,
        auth: {
            user: testAccount.user,
            pass: testAccount.pass
        }
    });

    const info = await transporter.sendMail({
        from: 'Imprenta Nicole <noreply@imprenta.local>',
        to: para,
        subject: asunto,
        text: texto,
        html: html || undefined
    });

    const preview = nodemailer.getTestMessageUrl(info);
    console.log('📧 Sin RESEND_API_KEY: correo de prueba Ethereal');
    if (preview) {
        console.log(`📧 Vista previa: ${preview}`);
    }

    return { messageId: info.messageId, preview, proveedor: 'ethereal' };
}

async function enviarCorreo({ para, asunto, texto, html }) {
    if (!correoHabilitado()) {
        console.log(`📧 Correo deshabilitado. Destino: ${para} · ${asunto}`);
        return { omitido: true };
    }

    const destino = (para || correoDestino()).trim();
    if (!destino.includes('@')) {
        console.warn(`📧 Destino inválido: ${destino}`);
        return { omitido: true, motivo: 'destino_invalido' };
    }

    if (process.env.RESEND_API_KEY) {
        return enviarConResend({ para: destino, asunto, texto, html });
    }

    return enviarConEthereal({ para: destino, asunto, texto, html });
}

/** APIs más lentas registradas en las pruebas k6 del sistema. */
function apisMasLentas() {
    return [
        {
            api: 'PATCH /api/cotizaciones/:id/aprobar',
            escenario: 'Cotizador 5 VUs',
            p95: '5.52 s',
            max: '5.97 s'
        },
        {
            api: 'GET listado OT (consultas por rol)',
            escenario: 'Equipo 1000 OT',
            p95: '1.13 s',
            max: '4.01 s'
        },
        {
            api: 'POST /api/cotizaciones (guardar)',
            escenario: 'Cotizador total',
            p95: '1.24 s',
            max: '1.72 s'
        },
        {
            api: 'PATCH actualizar estado OT',
            escenario: 'Equipo 1000 OT',
            p95: '986 ms',
            max: '1.41 s'
        },
        {
            api: 'HTTP global (req duration)',
            escenario: 'Equipo 1000 OT',
            p95: '847 ms',
            max: '4.01 s'
        }
    ];
}

async function enviarCorreoApisLentas() {
    const apis = apisMasLentas();
    const asunto = 'APIs lentas de sistema de imprenta';

    const lineas = apis.map(
        (a, i) =>
            `${i + 1}. ${a.api}\n   Escenario: ${a.escenario}\n   p95: ${a.p95} · máx: ${a.max}`
    );

    const texto = [
        'Reporte de APIs más lentas — Sistema Imprenta Nicole',
        '',
        ...lineas,
        '',
        'Fuente: pruebas k6 (cotizador + equipo concurrente).',
        'Umbral de referencia: p95 < 3 s.'
    ].join('\n');

    const filasHtml = apis.map((a) => `
      <tr>
        <td style="padding:8px;border:1px solid #ddd;">${escapeHtml(a.api)}</td>
        <td style="padding:8px;border:1px solid #ddd;">${escapeHtml(a.escenario)}</td>
        <td style="padding:8px;border:1px solid #ddd;text-align:right;">${escapeHtml(a.p95)}</td>
        <td style="padding:8px;border:1px solid #ddd;text-align:right;">${escapeHtml(a.max)}</td>
      </tr>
    `).join('');

    const html = `
      <h2>APIs lentas de sistema de imprenta</h2>
      <p>Reporte de las APIs más lentas detectadas en las pruebas k6.</p>
      <table style="border-collapse:collapse;font-family:Segoe UI,Arial,sans-serif;font-size:14px;">
        <thead>
          <tr style="background:#111827;color:#fff;">
            <th style="padding:8px;border:1px solid #ddd;text-align:left;">API</th>
            <th style="padding:8px;border:1px solid #ddd;text-align:left;">Escenario</th>
            <th style="padding:8px;border:1px solid #ddd;text-align:right;">p95</th>
            <th style="padding:8px;border:1px solid #ddd;text-align:right;">Máx</th>
          </tr>
        </thead>
        <tbody>${filasHtml}</tbody>
      </table>
      <p style="color:#555;font-size:13px;">Umbral de referencia: p95 &lt; 3 s.</p>
    `;

    return enviarCorreo({
        para: correoDestino(),
        asunto,
        texto,
        html
    });
}

function escapeHtml(valor) {
    return String(valor)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

module.exports = {
    CORREO_NICOLE,
    enviarCorreo,
    enviarCorreoApisLentas,
    apisMasLentas
};

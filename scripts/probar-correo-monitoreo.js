require('dotenv').config();
const {
    estadoConfiguracionCorreo,
    enviarCorreoPruebaMonitoreo,
    listaDestinatarios
} = require('../src/alertas-email-monitoreo');

async function main() {
    const estado = estadoConfiguracionCorreo();
    console.log('Configuración:', estado);
    console.log('Destinatarios:', listaDestinatarios().join(', ') || '(ninguno)');

    const resultado = await enviarCorreoPruebaMonitoreo();
  if (resultado.ok) {
        console.log('✅ Correo de prueba enviado.');
        return;
    }
    console.error('❌ No se envió:', resultado.motivo, resultado.error || '');
    if (resultado.motivo === 'correo_no_configurado') {
        console.log(
            '\nComplete en .env: MONITOREO_SMTP_HOST, MONITOREO_SMTP_USER, MONITOREO_SMTP_PASS'
        );
        console.log('Gmail: contraseña de aplicación (no la clave normal de la cuenta).');
    }
    process.exitCode = 1;
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
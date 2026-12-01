require('dotenv').config();

const { enviarCorreoApisLentas } = require('../src/servicios/correo');

enviarCorreoApisLentas()
    .then((resultado) => {
        console.log('Listo:', resultado);
        process.exit(0);
    })
    .catch((error) => {
        console.error('Error enviando correo de APIs lentas:', error.message);
        process.exit(1);
    });

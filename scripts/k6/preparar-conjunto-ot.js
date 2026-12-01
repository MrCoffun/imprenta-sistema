require('dotenv').config();

const mongoose = require('mongoose');
const conectarMongoDB = require('../../src/mongodb');
const OrdenTrabajo = require('../../src/models/OrdenTrabajo');
const Cotizacion = require('../../src/models/Cotizacion');
const Cliente = require('../../src/models/Cliente');
const Tarifa = require('../../src/models/Tarifa');
const Usuario = require('../../src/models/Usuario');
const Diseno = require('../../src/models/Diseno');
const Impresion = require('../../src/models/Impresion');
const LogOT = require('../../src/models/LogOT');
const Contador = require('../../src/models/Contador');

const TAG_PRUEBA = 'k6-conjunto-equipo';

function padCodigo(numero, prefijo) {
    return `${prefijo}-${String(numero).padStart(4, '0')}`;
}

async function obtenerSiguienteContador(nombre, incremento = 1) {
    const doc = await Contador.findOneAndUpdate(
        { _id: nombre },
        { $inc: { secuencia: incremento } },
        { returnDocument: 'after', upsert: true }
    );
    return doc.secuencia;
}

async function prepararConjunto(objetivoTotal) {
    await conectarMongoDB();

    const actual = await OrdenTrabajo.countDocuments();
    console.log(`📊 Órdenes de trabajo actuales en la base de datos: ${actual}`);

    if (actual >= objetivoTotal) {
        console.log(`✅ Ya existen ${actual} OT (suficiente para el conjunto de ${objetivoTotal}).`);
        await mongoose.disconnect();
        return;
    }

    const faltantes = objetivoTotal - actual;
    console.log(`⚙️ Sembrando ${faltantes} nuevas OT para alcanzar el conjunto de ${objetivoTotal}...`);

    // Obtener usuarios base para asignar
    const admin = await Usuario.findOne({ rol: 'administrador' }).lean();
    const cotizador = await Usuario.findOne({ rol: 'cotizador' }).lean();
    const disenador = await Usuario.findOne({ rol: 'diseñador' }).lean();
    const maquinista = await Usuario.findOne({ rol: 'maquinista' }).lean();

    const idAdmin = admin?.id_usuario || 1;
    const idCotizador = cotizador?.id_usuario || 1;
    const idDisenador = disenador?.id_usuario || 1;
    const idMaquinista = maquinista?.id_usuario || 1;

    // Asegurar cliente y tarifa
    let cliente = await Cliente.findOne().lean();
    if (!cliente) {
        const idCli = await obtenerSiguienteContador('cliente');
        cliente = await Cliente.create({
            id_cliente: idCli,
            nombre: 'Cliente Base K6',
            telefono: '999111222',
            correo: 'cliente.base@k6.test'
        });
    }

    let tarifa = await Tarifa.findOne({ activo: true }).lean();
    if (!tarifa) {
        const idTar = await obtenerSiguienteContador('tarifa');
        tarifa = await Tarifa.create({
            id_tarifa: idTar,
            tipo_producto: 'Volante',
            tamaño: 'A5',
            material: 'Couché 150g',
            tipo_impresion: 'Full color',
            caras: 'Frente',
            precio_millar: 100,
            activo: true
        });
    }

    // Reservar contadores en bloque
    const ultimoCot = await obtenerSiguienteContador('cotizacion', faltantes);
    const inicioCot = ultimoCot - faltantes + 1;

    const ultimoOT = await obtenerSiguienteContador('orden_trabajo', faltantes);
    const inicioOT = ultimoOT - faltantes + 1;

    const estadosDistribucion = [
        'Pendiente',
        'En Diseño',
        'En Impresión',
        'En Revisión',
        'Finalizada'
    ];

    const cotizacionesNuevas = [];
    const otsNuevas = [];
    const disenosNuevos = [];
    const impresionesNuevas = [];
    const logsNuevos = [];

    const ahora = new Date().toISOString();

    for (let i = 0; i < faltantes; i++) {
        const idCot = inicioCot + i;
        const idOt = inicioOT + i;
        const codigoCot = padCodigo(idCot, 'COT');
        const codigoOt = padCodigo(idOt, 'OT');
        const estado = estadosDistribucion[i % estadosDistribucion.length];

        cotizacionesNuevas.push({
            id_cotizacion: idCot,
            codigo_cotizacion: codigoCot,
            id_cliente: cliente.id_cliente,
            id_usuario: idCotizador,
            id_tarifa: tarifa.id_tarifa,
            nombre_proyecto: `Proyecto Carga ${idOt}`,
            tipo_producto: tarifa.tipo_producto,
            tamaño: tarifa.tamaño,
            material: tarifa.material,
            impresion: tarifa.tipo_impresion || 'Full color',
            color: 'Full color',
            caras: tarifa.caras,
            cantidad: 1000,
            fecha_requerida: '2026-11-20',
            hora_requerida: '17:00',
            costo_material: 80,
            costo_mano_obra: 20,
            costo_total: 100,
            estado: 'Aprobada',
            fecha_creacion: ahora,
            etiqueta: TAG_PRUEBA
        });

        otsNuevas.push({
            id_ot: idOt,
            codigo_ot: codigoOt,
            id_cotizacion: idCot,
            estado: estado,
            prioridad: 'Media',
            fecha_requerida: '2026-11-15',
            hora_requerida: '18:00',
            fecha_creacion: ahora,
            fecha_actualizacion: ahora,
            etiqueta: TAG_PRUEBA
        });

        // Log inicial de creación de OT
        logsNuevos.push({
            id_logs: 0, // se asignará con contador
            id_ot: idOt,
            id_usuario: idAdmin,
            tipo_evento: 'OT_CREADA',
            estado_anterior: null,
            estado_nuevo: 'Pendiente',
            detalle_evento: `Orden de trabajo ${codigoOt} generada desde ${codigoCot}`,
            fecha_hora: ahora
        });

        // Si el estado avanzó más allá de Pendiente, agregar diseño y logs
        if (['En Diseño', 'En Impresión', 'En Revisión', 'Finalizada'].includes(estado)) {
            disenosNuevos.push({
                id_diseño: 0, // se asignará
                id_ot: idOt,
                nombre_diseño: `Diseño ${codigoOt}`,
                archivo_diseño: `diseno-${codigoOt}.pdf`,
                descripcion: 'Diseño para prueba de carga',
                fecha_carga: ahora
            });

            logsNuevos.push({
                id_logs: 0,
                id_ot: idOt,
                id_usuario: idDisenador,
                tipo_evento: 'DISEÑO_CARGADO',
                estado_anterior: 'Pendiente',
                estado_nuevo: 'En Diseño',
                detalle_evento: `Diseño cargado para ${codigoOt}`,
                fecha_hora: ahora
            });

            logsNuevos.push({
                id_logs: 0,
                id_ot: idOt,
                id_usuario: idDisenador,
                tipo_evento: 'ESTADO_CAMBIADO',
                estado_anterior: 'Pendiente',
                estado_nuevo: 'En Diseño',
                detalle_evento: `La OT cambió de Pendiente a En Diseño`,
                fecha_hora: ahora
            });
        }

        if (['En Impresión', 'En Revisión', 'Finalizada'].includes(estado)) {
            logsNuevos.push({
                id_logs: 0,
                id_ot: idOt,
                id_usuario: idDisenador,
                tipo_evento: 'ESTADO_CAMBIADO',
                estado_anterior: 'En Diseño',
                estado_nuevo: 'En Impresión',
                detalle_evento: `La OT cambió de En Diseño a En Impresión`,
                fecha_hora: ahora
            });
        }

        if (['En Revisión', 'Finalizada'].includes(estado)) {
            impresionesNuevas.push({
                id_impresion: 0,
                id_ot: idOt,
                id_diseño: 1,
                id_usuario: idMaquinista,
                codigo_maquina: 'MQ-OFFSET-01',
                cantidad_impresa: 1000,
                observaciones: 'Impresión OK k6',
                fecha_impresion: ahora
            });

            logsNuevos.push({
                id_logs: 0,
                id_ot: idOt,
                id_usuario: idMaquinista,
                tipo_evento: 'IMPRESION_REGISTRADA',
                estado_anterior: 'En Impresión',
                estado_nuevo: 'En Revisión',
                detalle_evento: `Impresión registrada para ${codigoOt}`,
                fecha_hora: ahora
            });

            logsNuevos.push({
                id_logs: 0,
                id_ot: idOt,
                id_usuario: idMaquinista,
                tipo_evento: 'ESTADO_CAMBIADO',
                estado_anterior: 'En Impresión',
                estado_nuevo: 'En Revisión',
                detalle_evento: `La OT cambió de En Impresión a En Revisión`,
                fecha_hora: ahora
            });
        }

        if (estado === 'Finalizada') {
            logsNuevos.push({
                id_logs: 0,
                id_ot: idOt,
                id_usuario: idAdmin,
                tipo_evento: 'ESTADO_CAMBIADO',
                estado_anterior: 'En Revisión',
                estado_nuevo: 'Finalizada',
                detalle_evento: `La OT cambió de En Revisión a Finalizada`,
                fecha_hora: ahora
            });
        }
    }

    // Insertar cotizaciones y OTs
    if (cotizacionesNuevas.length) await Cotizacion.insertMany(cotizacionesNuevas);
    if (otsNuevas.length) await OrdenTrabajo.insertMany(otsNuevas);

    // Contadores e inserción para diseños
    if (disenosNuevos.length) {
        const ultDiseno = await obtenerSiguienteContador('diseno', disenosNuevos.length);
        const inicioDiseno = ultDiseno - disenosNuevos.length + 1;
        disenosNuevos.forEach((d, idx) => { d.id_diseño = inicioDiseno + idx; });
        await Diseno.insertMany(disenosNuevos);
    }

    // Contadores e inserción para impresiones
    if (impresionesNuevas.length) {
        const ultImp = await obtenerSiguienteContador('impresion', impresionesNuevas.length);
        const inicioImp = ultImp - impresionesNuevas.length + 1;
        impresionesNuevas.forEach((imp, idx) => { imp.id_impresion = inicioImp + idx; });
        await Impresion.insertMany(impresionesNuevas);
    }

    // Contadores e inserción para logs
    if (logsNuevos.length) {
        const ultLog = await obtenerSiguienteContador('log_ot', logsNuevos.length);
        const inicioLog = ultLog - logsNuevos.length + 1;
        logsNuevos.forEach((l, idx) => { l.id_logs = inicioLog + idx; });
        await LogOT.insertMany(logsNuevos);
    }

    const totalFinal = await OrdenTrabajo.countDocuments();
    console.log(`🎉 Conjunto de OT preparado con éxito: ${totalFinal} órdenes disponibles.`);
    await mongoose.disconnect();
}

async function limpiarConjuntos() {
    await conectarMongoDB();
    console.log('🧹 Limpiando datos de prueba con etiqueta:', TAG_PRUEBA);

    const ots = await OrdenTrabajo.find({ etiqueta: TAG_PRUEBA }).select('id_ot id_cotizacion').lean();
    const idsOt = ots.map(o => o.id_ot);
    const idsCot = ots.map(o => o.id_cotizacion);

    await OrdenTrabajo.deleteMany({ id_ot: { $in: idsOt } });
    await Cotizacion.deleteMany({ id_cotizacion: { $in: idsCot } });
    await Diseno.deleteMany({ id_ot: { $in: idsOt } });
    await Impresion.deleteMany({ id_ot: { $in: idsOt } });
    await LogOT.deleteMany({ id_ot: { $in: idsOt } });

    console.log(`✅ Eliminadas ${idsOt.length} órdenes y sus historiales.`);
    await mongoose.disconnect();
}

const arg = process.argv[2] || '100';
if (arg === 'limpiar') {
    limpiarConjuntos().catch(e => { console.error(e); process.exit(1); });
} else {
    const num = parseInt(arg, 10) || 100;
    prepararConjunto(num).catch(e => { console.error(e); process.exit(1); });
}

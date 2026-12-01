require('dotenv').config();

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const conectarMongoDB = require('../../src/mongodb');
const Usuario = require('../../src/models/Usuario');
const Cliente = require('../../src/models/Cliente');
const Tarifa = require('../../src/models/Tarifa');
const Contador = require('../../src/models/Contador');

const NOMBRE_CLIENTE_K6 = 'Cliente K6 Carga';

const ROLES_PRUEBA = [
    {
        rol: 'cotizador',
        nombres: 'Cotizador',
        prefijo: 'cotizador',
        cantidad: 5,
        contraseña: 'Cotizador123'
    },
    {
        rol: 'diseñador',
        nombres: 'Diseñador',
        prefijo: 'disenador',
        cantidad: 3,
        contraseña: 'Diseno123'
    },
    {
        rol: 'maquinista',
        nombres: 'Maquinista',
        prefijo: 'maquinista',
        cantidad: 3,
        contraseña: 'Maquina123'
    }
];

const TARIFAS_MINIMAS = [
    {
        tipo_producto: 'Volante',
        tamaño: 'A5',
        material: 'Couché 150g',
        tipo_impresion: 'Full color',
        caras: 'Frente',
        precio_millar: 100
    },
    {
        tipo_producto: 'Volante',
        tamaño: 'A5',
        material: 'Couché 150g',
        tipo_impresion: 'Full color',
        caras: 'Frente y vuelta',
        precio_millar: 110
    },
    {
        tipo_producto: 'Afiche',
        tamaño: 'A3',
        material: 'Couché 150g',
        tipo_impresion: 'Full color',
        caras: 'Frente',
        precio_millar: 140
    },
    {
        tipo_producto: 'Afiche',
        tamaño: 'A3',
        material: 'Couché 150g',
        tipo_impresion: 'Full color',
        caras: 'Frente y vuelta',
        precio_millar: 150
    }
];

async function siguienteId(nombre, campo, Modelo) {
    const ultimo = await Modelo.findOne()
        .sort({ [campo]: -1 })
        .select(campo)
        .lean();
    const actual = Number(ultimo?.[campo] || 0);

    const contador = await Contador.findOneAndUpdate(
        { _id: nombre },
        { $max: { secuencia: actual } },
        { upsert: true, returnDocument: 'after' }
    );

    const siguiente = await Contador.findOneAndUpdate(
        { _id: nombre },
        { $inc: { secuencia: 1 } },
        { returnDocument: 'after' }
    );

    return siguiente?.secuencia || (contador.secuencia + 1);
}

async function asegurarCuentasRol(definicion) {
    const hash = await bcrypt.hash(definicion.contraseña, 10);
    const creados = [];

    for (let n = 1; n <= definicion.cantidad; n += 1) {
        const usuario = `${definicion.prefijo}${n}`;
        const apellidos = `K6 ${n}`;
        const existente = await Usuario.findOne({
            $expr: {
                $eq: [{ $toLower: '$usuario' }, usuario]
            }
        });

        if (existente) {
            await Usuario.updateOne(
                { _id: existente._id },
                {
                    $set: {
                        nombres: definicion.nombres,
                        apellidos,
                        rol: definicion.rol,
                        estado: true,
                        contraseña: hash
                    }
                }
            );
            creados.push({ usuario, rol: definicion.rol, accion: 'actualizado' });
            continue;
        }

        const idUsuario = await siguienteId('usuario', 'id_usuario', Usuario);
        await Usuario.create({
            id_usuario: idUsuario,
            nombres: definicion.nombres,
            apellidos,
            usuario,
            contraseña: hash,
            rol: definicion.rol,
            estado: true
        });
        creados.push({ usuario, rol: definicion.rol, accion: 'creado' });
    }

    return creados;
}

async function asegurarClienteK6() {
    const existente = await Cliente.findOne({ nombre: NOMBRE_CLIENTE_K6 }).lean();
    if (existente) {
        return existente;
    }

    const idCliente = await siguienteId('cliente', 'id_cliente', Cliente);
    return Cliente.create({
        id_cliente: idCliente,
        nombre: NOMBRE_CLIENTE_K6,
        telefono: '999000001',
        correo: 'k6.carga@imprenta.test'
    });
}

async function asegurarTarifas() {
    const resultadas = [];

    for (const tarifa of TARIFAS_MINIMAS) {
        const existente = await Tarifa.findOne({
            tipo_producto: tarifa.tipo_producto,
            tamaño: tarifa.tamaño,
            material: tarifa.material,
            tipo_impresion: tarifa.tipo_impresion,
            caras: tarifa.caras
        });

        if (existente) {
            existente.activo = true;
            existente.precio_millar = tarifa.precio_millar;
            await existente.save();
            resultadas.push({ ...tarifa, accion: 'activa' });
            continue;
        }

        const idTarifa = await siguienteId('tarifa', 'id_tarifa', Tarifa);
        await Tarifa.create({
            id_tarifa: idTarifa,
            ...tarifa,
            activo: true
        });
        resultadas.push({ ...tarifa, accion: 'creada' });
    }

    return resultadas;
}

async function main() {
    await conectarMongoDB();

    const cuentas = [];
    for (const definicion of ROLES_PRUEBA) {
        cuentas.push(...await asegurarCuentasRol(definicion));
    }
    const cliente = await asegurarClienteK6();
    const tarifas = await asegurarTarifas();
    const tarifasActivas = await Tarifa.countDocuments({ activo: true });

    console.log('Base:', mongoose.connection.name);
    console.log('Cuentas K6:', JSON.stringify(cuentas, null, 2));
    console.log('Cliente K6:', {
        id_cliente: cliente.id_cliente,
        nombre: cliente.nombre
    });
    console.log('Tarifas mínimas:', JSON.stringify(tarifas, null, 2));
    console.log('Tarifas activas en total:', tarifasActivas);
    console.log('Passwords: cotizador*=Cotizador123  disenador*=Diseno123  maquinista*=Maquina123');

    await mongoose.disconnect();
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});

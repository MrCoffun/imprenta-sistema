const mongoose = require('mongoose');

const muestraTraficoApiSchema = new mongoose.Schema(
    {
        dia: {
            type: String,
            required: true,
            maxlength: 10,
            match: /^\d{4}-\d{2}-\d{2}$/
        },
        en: {
            type: Date,
            required: true
        },
        metodo: {
            type: String,
            required: true,
            maxlength: 12
        },
        ruta: {
            type: String,
            required: true,
            maxlength: 280
        },
        estado: {
            type: Number,
            required: true
        },
        duracionMs: {
            type: Number,
            required: true
        },
        operacion: {
            type: String,
            default: null,
            maxlength: 8
        },
        mensaje: {
            type: String,
            default: null,
            maxlength: 300
        },
        codigoError: {
            type: String,
            default: null,
            maxlength: 80
        }
    },
    {
        collection: 'muestras_trafico_api',
        versionKey: false,
        autoCreate: true
    }
);

muestraTraficoApiSchema.index({ dia: 1, en: -1 });
muestraTraficoApiSchema.index({ dia: 1, metodo: 1, ruta: 1 });

module.exports = mongoose.model('MuestraTraficoApi', muestraTraficoApiSchema);
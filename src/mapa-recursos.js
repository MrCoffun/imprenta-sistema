// nicole estubo aqui
const os = require('os');
const fs = require('fs');
const { spawn } = require('child_process');
const { obtenerMapaCpu } = require('./mapa-cpu');

const LIMITE_HISTORIAL = 60;
const historial = [];
let muestreoIniciado = false;
let muestreoEnCurso = false;

let ioActual = {
    discoMBs: null,
    redMbps: null,
    disponible: false,
    detalle: 'Disco y red aún no medidos.'
};

function redondear(valor, decimales = 1) {
    const factor = 10 ** decimales;
    return Math.round(Number(valor) * factor) / factor;
}

function memoriaSistema() {
    const total = os.totalmem();
    const libre = os.freemem();
    const usada = total - libre;
    return {
        totalMb: redondear(total / (1024 * 1024), 1),
        usadaMb: redondear(usada / (1024 * 1024), 1),
        libreMb: redondear(libre / (1024 * 1024), 1),
        porcentaje: total ? redondear((usada / total) * 100, 1) : null
    };
}

function espacioDisco() {
    try {
        if (typeof fs.statfsSync !== 'function') {
            return null;
        }
        const raiz = process.platform === 'win32' ? 'C:\\' : '/';
        const info = fs.statfsSync(raiz);
        const total = Number(info.blocks) * Number(info.bsize);
        const libre = Number(info.bavail) * Number(info.bsize);
        const usada = total - libre;
        return {
            ruta: raiz,
            totalGb: redondear(total / (1024 ** 3), 2),
            usadaGb: redondear(usada / (1024 ** 3), 2),
            libreGb: redondear(libre / (1024 ** 3), 2),
            porcentaje: total ? redondear((usada / total) * 100, 1) : null
        };
    } catch {
        return null;
    }
}

function leerContadoresWindows() {
    return new Promise(resolver => {
        if (process.platform !== 'win32') {
            resolver({
                ok: false,
                detalle: 'Disco y red en MB/s solo están disponibles en Windows por ahora.'
            });
            return;
        }

        const comando =
            "$disco=0; $red=0; " +
            "try { $disco=[double]((Get-Counter '\\PhysicalDisk(_Total)\\Disk Bytes/sec' -ErrorAction Stop).CounterSamples[0].CookedValue) } catch {}; " +
            "try { $red=[double](((Get-Counter '\\Network Interface(*)\\Bytes Total/sec' -ErrorAction Stop).CounterSamples | Measure-Object CookedValue -Sum).Sum) } catch {}; " +
            "@{ discoBytes=$disco; redBytes=$red } | ConvertTo-Json -Compress";

        const proceso = spawn(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-Command', comando],
            { windowsHide: true }
        );

        let salida = '';
        let error = '';
        const temporizador = setTimeout(() => {
            proceso.kill();
            resolver({
                ok: false,
                detalle: 'La lectura de disco/red tardó demasiado.'
            });
        }, 8000);

        proceso.stdout.on('data', dato => {
            salida += String(dato);
        });
        proceso.stderr.on('data', dato => {
            error += String(dato);
        });
        proceso.on('error', () => {
            clearTimeout(temporizador);
            resolver({
                ok: false,
                detalle: 'No se pudo ejecutar PowerShell para disco y red.'
            });
        });
        proceso.on('close', codigo => {
            clearTimeout(temporizador);
            if (codigo !== 0) {
                resolver({
                    ok: false,
                    detalle: error.trim() || 'No se pudieron leer los contadores de disco y red.'
                });
                return;
            }

            try {
                const datos = JSON.parse(salida.trim() || '{}');
                const discoBytes = Number(datos.discoBytes) || 0;
                const redBytes = Number(datos.redBytes) || 0;
                resolver({
                    ok: true,
                    discoMBs: redondear(discoBytes / (1024 * 1024), 2),
                    redMbps: redondear((redBytes * 8) / 1_000_000, 2),
                    detalle: 'Contadores de Windows (PhysicalDisk y Network Interface).'
                });
            } catch {
                resolver({
                    ok: false,
                    detalle: 'La respuesta de disco/red no se pudo interpretar.'
                });
            }
        });
    });
}

async function tomarMuestraRecursos() {
    if (muestreoEnCurso) return obtenerMapaRecursos();
    muestreoEnCurso = true;

    try {
        const cpu = obtenerMapaCpu();
        const memoria = memoriaSistema();
        const discoEspacio = espacioDisco();
        const io = await leerContadoresWindows();

        if (io.ok) {
            ioActual = {
                discoMBs: io.discoMBs,
                redMbps: io.redMbps,
                disponible: true,
                detalle: io.detalle
            };
        } else if (!ioActual.disponible) {
            ioActual = {
                discoMBs: null,
                redMbps: null,
                disponible: false,
                detalle: io.detalle
            };
        }

        let motivo = 'Variación normal de CPU (no es un error): el servidor no estaba atendiendo cotizaciones ni órdenes en ese momento';
        try {
            const { describirActividadEn } = require('./metricas-procesos');
            motivo = describirActividadEn(Date.now());
        } catch {
            // Si aún no carga el módulo de métricas, se conserva el motivo básico.
        }

        const muestra = {
            en: new Date().toISOString(),
            cpuSistema: cpu.resumen.usoSistema,
            cpuProceso: cpu.resumen.usoProceso,
            memoriaPorcentaje: memoria.porcentaje,
            memoriaUsadaMb: memoria.usadaMb,
            discoMBs: ioActual.discoMBs,
            redMbps: ioActual.redMbps,
            motivo
        };

        if (muestra.cpuSistema !== null || memoria.porcentaje !== null) {
            historial.push(muestra);
            if (historial.length > LIMITE_HISTORIAL) {
                historial.splice(0, historial.length - LIMITE_HISTORIAL);
            }
        }

        return obtenerMapaRecursos();
    } finally {
        muestreoEnCurso = false;
    }
}

function obtenerMapaRecursos() {
    const cpu = obtenerMapaCpu();
    const memoria = memoriaSistema();
    const proceso = process.memoryUsage();
    const discoEspacio = espacioDisco();

    return {
        sistema: {
            nombre: 'Sistema',
            estado: 'Activo',
            cpu: cpu.resumen.usoSistema,
            memoriaPorcentaje: memoria.porcentaje,
            memoriaMb: memoria.usadaMb,
            memoriaTotalMb: memoria.totalMb,
            discoMBs: ioActual.discoMBs,
            redMbps: ioActual.redMbps,
            discoEspacio
        },
        proceso: {
            nombre: 'Proceso del sistema (Node)',
            estado: 'Activo',
            cpu: cpu.resumen.usoProceso,
            memoriaPorcentaje: memoria.totalMb
                ? redondear((proceso.rss / (os.totalmem())) * 100, 2)
                : null,
            memoriaMb: redondear(proceso.rss / (1024 * 1024), 1),
            discoMBs: null,
            redMbps: null,
            nota: 'Disco y red por proceso no se miden aquí.'
        },
        detalleIO: ioActual.detalle,
        historial: [...historial].reverse(),
        historialCpu: cpu.historial
    };
}

function iniciarMuestreoRecursos() {
    if (muestreoIniciado) return;
    muestreoIniciado = true;
    tomarMuestraRecursos();
    setInterval(tomarMuestraRecursos, 5000);
}

module.exports = {
    memoriaSistema,
    espacioDisco,
    tomarMuestraRecursos,
    obtenerMapaRecursos,
    iniciarMuestreoRecursos
};

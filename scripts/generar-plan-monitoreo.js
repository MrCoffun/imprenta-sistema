const fs = require('node:fs');
const path = require('node:path');
const { listarPoliticasMonitoreo } = require('../src/politicas-monitoreo');

const { planOperativo: plan, reglas } = listarPoliticasMonitoreo();
const celda = valor => String(valor || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const texto = [
    `# ${plan.titulo}`, '', plan.objetivo, '',
    '## Alcance y cobertura', '', plan.alcance, '', plan.cobertura, '',
    '## Responsables y revisión del turno', '', plan.asignacionTurno, '',
    ...plan.responsables.map(item => `- **${item.rol}:** ${item.funcion}`), '',
    plan.revisionOperativa, '',
    '## Métricas supervisadas', '',
    '| Métrica y ámbito | Umbrales | Captura y evaluación | Responsable y escalamiento | Acción y lugar de consulta |',
    '| --- | --- | --- | --- | --- |',
    ...reglas.map(regla => `| ${celda(regla.nombre)} (${celda(regla.ambito)}). ${celda(regla.metrica)} | ${Object.entries(regla.niveles).map(([nivel, texto]) => `${nivel}: ${celda(texto)}`).join('; ')} | Captura: ${celda(regla.periodicidad.captura)}. Evaluación: ${celda(regla.periodicidad.evaluacion)}. Revisión: ${celda(regla.periodicidad.revisionOperativa)}. | ${celda(regla.responsable)}. Escalar a ${celda(regla.escalamiento)}. | ${celda(regla.accion)} Consulta: ${celda(regla.canal)}. |`), '',
    'El p95 de cada operación crítica se calcula sobre una ventana de 5 minutos. Se priorizan respuestas exitosas; si solo existen respuestas 4xx, se muestran como validaciones y no como éxito de negocio. Con menos de 20 observaciones se informa INSUFICIENTE. Las tasas de fallos HTTP y errores técnicos también requieren 20 peticiones.', '',
    'La alerta de memoria se refiere a RAM ocupada del sistema. El RSS de Node en MB permite diagnosticar el proceso, pero no es el porcentaje de RAM al que se aplican los umbrales de 70 y 85 %. Los niveles de recursos se consultan en Recursos; no generan eventos persistidos en Alertas.', '',
    '## Atención y escalamiento', '',
    ...plan.respuestaPorNivel.map(item => `- **${item.nivel}. ${item.plazo}:** ${item.accion}`), '',
    'Los plazos de atención son objetivos de este plan y requieren que el administrador mantenga la rutina de revisión. Las notificaciones a soporte y operación se realizan manualmente por el canal acordado al iniciar el turno.', '',
    '## Recuperación y evidencia', '', plan.recuperacion, '', plan.evidencia, '',
    'Los eventos y las evidencias se almacenan en archivos locales del servidor, con hasta 200 registros por archivo. Exportar los informes y conservar la evidencia de incidentes antes de limpiar el monitoreo. La recuperación se registra manualmente; no se infiere automáticamente por ausencia de alertas.', '',
    '## Mantenimiento del plan', '', plan.mantenimiento, '',
    'La planificación operativa supervisa el servicio durante el turno. Las ejecuciones k6 validan capacidad de forma controlada; sus criterios PASS y FAIL no sustituyen la vigilancia operativa.', '',
    '## Trazabilidad de implementación', '',
    '- Plan y políticas: `src/politicas-monitoreo.js` y `GET /api/procesos/politicas`.',
    '- Métricas y clasificación: `src/metricas-procesos.js`.',
    '- Muestreo local cada 5 segundos: `src/mapa-cpu.js` y `src/mapa-recursos.js`.',
    '- Presentación: Gestión de procesos, pestaña Monitoreo 12.2.',
    '- Regeneración de este plan: `node scripts/generar-plan-monitoreo.js`; verificación de vigencia: agregar `--check`.', ''
].join('\n');
const destino = path.join(__dirname, '..', 'docs', 'plan-monitoreo-operativo.md');
if (process.argv.includes('--check')) {
    if (!fs.existsSync(destino) || fs.readFileSync(destino, 'utf8') !== texto) {
        console.error('El plan de monitoreo debe regenerarse.');
        process.exitCode = 1;
    } else console.log('Plan de monitoreo vigente y consistente con las políticas.');
} else {
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, texto);
    console.log('Plan de monitoreo operativo generado en docs/plan-monitoreo-operativo.md.');
}

# Plan de monitoreo operativo

Detectar degradación en cotizaciones y órdenes de trabajo, asignar atención y dejar evidencia de la recuperación durante la operación.

## Alcance y cobertura

Servidor Node y máquina local de la imprenta, APIs del flujo operativo e integridad de OT en MongoDB.

El servidor captura solicitudes y muestrea recursos mientras está encendido. Evalúa los eventos al consultar Gestión de procesos y también periódicamente si se configura un intervalo. El envío de alertas por correo requiere habilitar SMTP y configurar destinatarios.

## Responsables y revisión del turno

Al iniciar el turno, registrar en una evidencia Preparar la persona titular y suplente del rol administrador, y el contacto de soporte técnico designado.

- **Administrador del sistema:** Consultar el panel, evaluar el impacto, registrar la atención y verificar la recuperación.
- **Soporte técnico designado:** Diagnosticar errores, recursos e integridad y ejecutar correcciones autorizadas.
- **Responsable de operación de la imprenta:** Priorizar pedidos afectados y coordinar continuidad cuando exista impacto operativo.

El administrador revisa el panel al iniciar y cerrar el turno, cada 5 minutos durante la operación y después de una alerta, un cambio o una prueba de capacidad.

## Métricas supervisadas

| Métrica y ámbito | Umbrales | Captura y evaluación | Responsable y escalamiento | Acción y lugar de consulta |
| --- | --- | --- | --- | --- |
| Latencia de operaciones críticas (p95) (Operación). p95 de respuesta | INFO: < 2 s; WARNING: ≥ 2 s y < 3 s; ERROR: ≥ 3 s | Captura: Cada respuesta de las APIs críticas. Evaluación: Al consultar métricas; ventana de 5 minutos y mínimo 20 observaciones por operación. Revisión: El administrador revisa el panel al iniciar y cerrar el turno, cada 5 minutos durante la operación y después de una alerta, un cambio o una prueba de capacidad.. | Administrador del sistema. Escalar a Soporte técnico designado; responsable de operación si hay pedidos afectados. | Revisar Tráfico y Respuestas lentas; si hay prueba de carga, bajar VUs o investigar cuellos de botella. Consulta: Tráfico, Fallos y Alertas. |
| Tasa de peticiones HTTP fallidas (Operación). % de respuestas ≥ 400 | INFO: < 2 %; WARNING: ≥ 2 % y < 5 %; ERROR: ≥ 5 % | Captura: Cada respuesta HTTP. Evaluación: Al consultar métricas; ventana de 5 minutos y mínimo 20 peticiones. Revisión: El administrador revisa el panel al iniciar y cerrar el turno, cada 5 minutos durante la operación y después de una alerta, un cambio o una prueba de capacidad.. | Administrador del sistema. Escalar a Soporte técnico designado; responsable de operación si hay pedidos afectados. | Abrir Fallos, ver motivo/estado y corregir sesión, CSRF o validación. Consulta: Fallos y Alertas. |
| Errores técnicos del servidor (Operación). % de respuestas ≥ 500 | INFO: < 2 %; WARNING: ≥ 2 % y < 5 %; ERROR: ≥ 5 % | Captura: Cada respuesta HTTP. Evaluación: Al consultar métricas; ventana de 5 minutos y mínimo 20 peticiones. Revisión: El administrador revisa el panel al iniciar y cerrar el turno, cada 5 minutos durante la operación y después de una alerta, un cambio o una prueba de capacidad.. | Administrador del sistema. Escalar a Soporte técnico designado; responsable de operación si hay pedidos afectados. | Revisar logs del servidor Node y detalle de Fallos técnicos. Consulta: Fallos y Alertas. |
| CPU del proceso Node (Operación). % CPU del proceso | INFO: < 70 %; WARNING: ≥ 70 % y < 85 %; ERROR: ≥ 85 % | Captura: Cada 5 segundos mientras el servidor está activo. Evaluación: Última muestra al consultar métricas. Revisión: El administrador revisa el panel al iniciar y cerrar el turno, cada 5 minutos durante la operación y después de una alerta, un cambio o una prueba de capacidad.. | Administrador del sistema. Escalar a Soporte técnico designado; responsable de operación si hay pedidos afectados. | Bajar intensidad de la prueba o revisar procesos concurrentes en la máquina. Consulta: Recursos; el nivel no genera un evento persistido en Alertas. |
| Memoria RAM ocupada del sistema (Operación). % de RAM ocupada de la máquina; RSS de Node en MB como dato de diagnóstico | INFO: < 70 %; WARNING: ≥ 70 % y < 85 %; ERROR: ≥ 85 % | Captura: Cada 5 segundos; RSS de Node se consulta al solicitar métricas. Evaluación: Última muestra al consultar métricas; el umbral se aplica a RAM ocupada de la máquina. Revisión: El administrador revisa el panel al iniciar y cerrar el turno, cada 5 minutos durante la operación y después de una alerta, un cambio o una prueba de capacidad.. | Administrador del sistema. Escalar a Soporte técnico designado; responsable de operación si hay pedidos afectados. | Revisar RAM del sistema y RSS de Node, identificar procesos que consumen memoria y escalar a soporte si la presión continúa. Consulta: Recursos; el nivel no genera un evento persistido en Alertas. |
| Identificadores de OT duplicados (Operación). Grupos duplicados de id_ot y codigo_ot en MongoDB | INFO: 0 duplicados; WARNING: No aplica; ERROR: > 0 duplicados | Captura: Consulta de OT almacenadas en MongoDB. Evaluación: Al abrir o actualizar el panel. Revisión: El administrador revisa el panel al iniciar y cerrar el turno, cada 5 minutos durante la operación y después de una alerta, un cambio o una prueba de capacidad.. | Administrador del sistema. Escalar a Soporte técnico designado; responsable de operación si hay pedidos afectados. | Registrar las OT afectadas y escalar a soporte para revisar contadores e índices. Corregir los datos con respaldo y autorización. Consulta: Integridad y Alertas. |
| Coincidencia entre estado e historial de OT (Operación). % de OT cuyo estado coincide con el último registro del historial | INFO: 100 %; WARNING: ≥ 99 % y < 100 %; ERROR: < 99 % | Captura: Consulta de OT y su último historial en MongoDB. Evaluación: Al abrir o actualizar el panel; sin OT: INSUFICIENTE. Revisión: El administrador revisa el panel al iniciar y cerrar el turno, cada 5 minutos durante la operación y después de una alerta, un cambio o una prueba de capacidad.. | Administrador del sistema. Escalar a Soporte técnico designado; responsable de operación si hay pedidos afectados. | Identificar las OT discrepantes, contrastar su historial y escalar a soporte. Registrar la recuperación después de verificar nuevamente. Consulta: Integridad y Alertas. |
| Operaciones completadas por minuto (Operación). Escrituras exitosas de cotización, aprobación y cambio de estado; no equivale a pedidos completos | INFO: Conteo observado; WARNING: Sin umbral de demanda definido; ERROR: Sin umbral de demanda definido | Captura: Cada escritura HTTP exitosa clasificada. Evaluación: Al consultar métricas; conteo del último minuto. Revisión: El administrador revisa el panel al iniciar y cerrar el turno, cada 5 minutos durante la operación y después de una alerta, un cambio o una prueba de capacidad.. | Administrador del sistema. Escalar a Soporte técnico designado; responsable de operación si hay pedidos afectados. | Comparar con la demanda del turno y revisar latencia y fallos antes de atribuir una caída a falta de capacidad. Consulta: Métricas del flujo; dato informativo sin alerta por baja demanda. |
| Veredicto de prueba de capacidad (Validación de capacidad). error % y p95 ms del panel de pruebas | INFO: PASS (error ≤ 1 % y p95 ≤ 3000 ms); WARNING: Cancelada o insuficiente (sin llamadas o sin p95); ERROR: FAIL (supera umbrales) | Captura: Durante cada ejecución de k6 o del motor de pruebas. Evaluación: Al terminar o cancelar la prueba. Revisión: En cada prueba y después de restablecer el entorno. | Administrador del sistema. Escalar a Soporte técnico designado; responsable de operación si hay pedidos afectados. | Conservar evidencia en Monitoreo 12.2 y registrar recuperación al normalizar métricas. Consulta: Panel de pruebas, informe y evidencia de monitoreo. |

El p95 de cada operación crítica se calcula sobre una ventana de 5 minutos. Se priorizan respuestas exitosas; si solo existen respuestas 4xx, se muestran como validaciones y no como éxito de negocio. Con menos de 20 observaciones se informa INSUFICIENTE. Las tasas de fallos HTTP y errores técnicos también requieren 20 peticiones.

La alerta de memoria se refiere a RAM ocupada del sistema. El RSS de Node en MB permite diagnosticar el proceso, pero no es el porcentaje de RAM al que se aplican los umbrales de 70 y 85 %. Los niveles de recursos se consultan en Recursos; no generan eventos persistidos en Alertas.

## Atención y escalamiento

- **INFO. Revisión ordinaria cada 5 minutos:** Continuar la operación y conservar el seguimiento habitual.
- **WARNING. Objetivo de atención: dentro de 15 minutos desde su detección:** El administrador revisa la métrica y las APIs afectadas, registra evidencia y escala a soporte si persiste o afecta pedidos.
- **ERROR. Objetivo de atención: inmediata, dentro de 5 minutos desde su detección:** El administrador contacta a soporte y al responsable de operación, identifica el impacto y coordina la contención autorizada.
- **INSUFICIENTE. En la revisión actual:** Comprobar que exista tráfico o datos suficientes; no declarar normalidad con muestras ausentes.

Los plazos de atención son objetivos de este plan y requieren que el administrador mantenga la rutina de revisión. Las notificaciones a soporte y operación se realizan manualmente por el canal acordado al iniciar el turno.

## Recuperación y evidencia

Actualizar las métricas y confirmar dos revisiones consecutivas sin superar el umbral de la alerta. Registrar manualmente la evidencia Restablecer con hora, métrica antes y después, acción realizada y responsable. Si la muestra es insuficiente, mantener la verificación pendiente.

Registrar fecha y hora de Lima, métrica y valor, nivel, APIs u OT afectadas, responsable que atendió, acciones, escalamiento y resultado. Conservar el informe de k6 cuando corresponda.

Los eventos y las evidencias se almacenan en archivos locales del servidor, con hasta 200 registros por archivo. Exportar los informes y conservar la evidencia de incidentes antes de limpiar el monitoreo. La recuperación se registra manualmente; no se infiere automáticamente por ausencia de alertas.

## Mantenimiento del plan

Revisar el plan mensualmente y después de incidentes o cambios de capacidad. Los umbrales de operación y los criterios PASS/FAIL de k6 tienen propósitos distintos.

La planificación operativa supervisa el servicio durante el turno. Las ejecuciones k6 validan capacidad de forma controlada; sus criterios PASS y FAIL no sustituyen la vigilancia operativa.

## Trazabilidad de implementación

- Plan y políticas: `src/politicas-monitoreo.js` y `GET /api/procesos/politicas`.
- Métricas y clasificación: `src/metricas-procesos.js`.
- Muestreo local cada 5 segundos: `src/mapa-cpu.js` y `src/mapa-recursos.js`.
- Presentación: Gestión de procesos, pestaña Monitoreo 12.2.
- Regeneración de este plan: `node scripts/generar-plan-monitoreo.js`; verificación de vigencia: agregar `--check`.

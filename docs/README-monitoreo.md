# Módulo de monitoreo y pruebas de capacidad

Panel **Gestión de procesos** (administrador): métricas en vivo, tráfico HTTP, fallos, integridad de OT, recursos (CPU/RAM), políticas 12.2, evidencias y pruebas de carga alineadas al documento de capacidad (Propuesta 1 y 2).

Documento operativo detallado: [`plan-monitoreo-operativo.md`](./plan-monitoreo-operativo.md).

---

## Librerías y herramientas

| Componente | Tecnología | Uso en monitoreo |
|------------|------------|------------------|
| **Backend** | Express 5, Node.js | APIs `/api/procesos/*`, middleware de captura HTTP |
| **Persistencia** | Mongoose / MongoDB | OT, logs, tráfico diario (`MuestraTraficoApi`) |
| **Sesión / seguridad** | express-session, helmet, express-rate-limit | Solo administrador en panel de procesos; CSRF en escrituras |
| **Gráficos (UI)** | [Chart.js](https://www.chartjs.org/) 4.x | Gráficos en pestaña Operaciones / recursos (`public/js/vendor/chart.umd.js`) |
| **Pruebas de carga** | **k6** (externo, CLI) + motor **Node** interno | `scripts/k6/prueba-capacidad.js`; detección con `k6Disponible()` |
| **Informes** | HTML (`informe-pruebas.js`), opcional DOCX (`docx`) | Exportación tras culminar prueba |
| **Tests** | Node `node:test` | `tests/*monitoreo*`, `tests/pruebas-carga.test.js`, etc. |

No se usa un APM comercial (Datadog, New Relic, etc.). El monitoreo es **embebido**: muestras en memoria, agregados en consulta, y persistencia selectiva en MongoDB/archivos JSON locales.

---

## Arquitectura (capas)

```
Navegador (public/index.html + public/js/app.js)
    │  Chart.js, fetch /api/procesos/*
    ▼
Express (src/server-mongodb.js)
    │  Middleware: registrarLlamadaApi + registrarMuestra (excepto /api/procesos/*)
    ├── mapa-apis.js          → mapa y agregado de APIs (memoria, ventana corta)
    ├── metricas-procesos.js  → M-02…M-12, p95, fallos, integridad OT, eventos
    ├── mapa-cpu.js / mapa-recursos.js → muestreo ~5 s (CPU proceso, RAM sistema)
    ├── trafico-api-persistencia.js  → tráfico por día en MongoDB (opcional)
    ├── politicas-monitoreo.js       → reglas, alertas, evidencias 12.2
    ├── pruebas-carga.js             → escenarios, k6, multirrol y veredicto de capacidad
    ├── propuesta-capacidad-doc.js   → Propuesta 1 / 2, lotes, fichas documento
    ├── sesion-prueba-carga.js       → login k6 por rol (PRUEBA_* en .env)
    ├── limpieza-monitoreo.js        → POST /api/procesos/limpiar
    └── informe-pruebas.js           → HTML de informe de gestión
```

**Flujo de una petición API (negocio):** al terminar la respuesta, se registra duración, estado y ruta normalizada. Las operaciones críticas se clasifican (cotización, aprobación OT, listado OT, cambio estado) para latencias **p95** en ventana de **5 minutos**.

**Flujo de prueba de capacidad:** el panel envía `POST /api/procesos/pruebas/ejecutar` con escenario, VU, duración, `propuestaCapacidadId`, `loteCapacidadId`. El servidor planifica rol simple o multirrol (Propuesta 2), ejecuta k6 o motor Node y expone estado en `/api/procesos/pruebas/estado`.

---

## Dónde está cada cosa (mapa de archivos)

### Backend (`src/`)

| Archivo | Responsabilidad |
|---------|-----------------|
| `server-mongodb.js` | Montaje de rutas `/api/procesos/*`, middleware de métricas, inicio muestreo CPU/recursos |
| `metricas-procesos.js` | Métricas M-02–M-12, fallos, lentas ≥2 s, integridad (duplicados OT, coincidencia historial) |
| `mapa-apis.js` | Registro en memoria de llamadas API para mapa y tablas de tráfico |
| `mapa-cpu.js` | Historial CPU del proceso Node |
| `mapa-recursos.js` | RAM sistema, disco, RSS Node |
| `politicas-monitoreo.js` | Umbrales INFO/WARNING/ERROR, políticas documentadas |
| `pruebas-carga.js` | Escenarios k6/Node, Propuesta 1/2, plan multirrol, umbrales PASS (p95, error %) |
| `propuesta-capacidad-doc.js` | Metadatos documento Word: lotes 1/3/5 cotizadores, 100/500/1000 OT |
| `sesion-prueba-carga.js` | Credenciales de prueba por rol |
| `trafico-api-persistencia.js` | Persistencia tráfico por día (`GET /api/procesos/trafico-dia`) |
| `limpieza-monitoreo.js` | Limpieza memoria + tráfico del día + estado última prueba |
| `informe-pruebas.js` | Generación informe HTML |
| `informe-pruebas-docx.js` | Variante DOCX (dependencia `docx`) |
| `fecha-historial.js` | Filtros y normalización de fechas |
| `models/MuestraTraficoApi.js` | Esquema MongoDB muestras de tráfico |

### Frontend (`public/`)

| Archivo | Responsabilidad |
|---------|-----------------|
| `index.html` | Vista **Gestión de procesos**: pestañas Resumen, Operaciones, Fallos, Recursos, Alertas, Integridad, panel pruebas k6, Propuesta 1/2 |
| `js/app.js` | `cargarMapaApis`, gráficos, panel pruebas, propuestas capacidad, fallos enriquecidos, utilidades consola PNF (`pruebaSesionPnf06`, etc.) |
| `css/styles.css` | Estilos panel procesos y pruebas |
| `js/vendor/chart.umd.js` | Chart.js empaquetado |

### Scripts y datos

| Ruta | Uso |
|------|-----|
| `scripts/k6/prueba-capacidad.js` | Script k6 por escenario y rol |
| `scripts/generar-plan-monitoreo.js` | Regenera `docs/plan-monitoreo-operativo.md` |
| `scripts/extraer-docx.js` | Utilidad local (extracción texto Word) |
| `data/eventos-procesos.json` | Historial eventos/alertas (límite ~200) |
| `data/evidencias-monitoreo.json` | Evidencias 12.2 registradas |
| `data/ultima-prueba-capacidad.json` | Snapshot última prueba |

### Tests (`tests/`)

`metricas-procesos.test.js`, `mapa-apis.test.js`, `mapa-cpu.test.js`, `mapa-recursos.test.js`, `politicas-monitoreo.test.js`, `pruebas-carga.test.js`, `propuesta-capacidad-doc.test.js`, `trafico-api-persistencia.test.js`, `limpieza-monitoreo.test.js`, `informe-pruebas.test.js`, `sesion-prueba-carga.test.js`, `plan-monitoreo-operativo.test.js`.

---

## APIs REST (rol administrador)

| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | `/api/procesos/mapa` | Mapa de APIs visto en UI |
| GET | `/api/procesos/cpu` | Muestras CPU proceso |
| GET | `/api/procesos/metricas` | Métricas completas (operaciones, integridad, resumen) |
| GET | `/api/procesos/alertas` | Alertas derivadas de políticas |
| GET | `/api/procesos/politicas` | Texto/reglas del plan |
| GET | `/api/procesos/evidencias` | Listado evidencias 12.2 |
| POST | `/api/procesos/evidencias` | Registrar evidencia (p. ej. restablecer) |
| POST | `/api/procesos/limpiar` | Limpiar monitoreo para nueva ronda |
| GET | `/api/procesos/trafico-dia` | Histórico agregado por día (MongoDB) |
| GET | `/api/procesos/pruebas` | Catálogo escenarios, propuestas capacidad, k6 |
| GET | `/api/procesos/pruebas/estado` | Estado prueba en curso / última |
| POST | `/api/procesos/pruebas/ejecutar` | Iniciar prueba |
| POST | `/api/procesos/pruebas/cancelar` | Cancelar prueba |
| GET | `/api/procesos/pruebas/informe` | Descargar informe HTML |

Las rutas bajo `/api/procesos/` **no** pasan por el middleware que duplica muestra en métricas (evita recursión).

---

## Interfaz: pestañas del panel

1. **Resumen** — KPIs y estado general  
2. **Operaciones** — APIs usadas (día), tiempos críticos, respuestas lentas ≥ 2 s  
3. **Fallos** — HTTP fallidos; en FAIL de k6, APIs agregadas y lentas de la prueba  
4. **Recursos** — CPU y memoria  
5. **Alertas** — según `politicas-monitoreo.js`  
6. **Integridad** — duplicados OT (M-10), coincidencia estado/historial (M-11)  
7. **Panel flotante pruebas de capacidad** — Propuesta 1 (1/3/5 cotizadores, 10 min) y Propuesta 2 (100/500/1000 OT, 4 roles en paralelo)

---

## Propuesta de capacidad (documento Word)

Definida en `src/propuesta-capacidad-doc.js` y reflejada en el formulario del panel:

- **Propuesta 1:** escenario `propuesta-1-registro-cotizacion-ot`, rol cotizador, lotes VU 1 / 3 / 5, 600 s.  
- **Propuesta 2:** multirrol `PASOS_MULTIRROL_DOCUMENTO_P2` (cotizador, diseñador, maquinista, administrador), 4 VU total, lotes por volumen OT.

Lógica de ejecución: `planEjecucionPrueba()` en `pruebas-carga.js`.

---

## Cómo ejecutar

```bash
# Servidor (puerto en .env, ej. 3003)
npm start

# Tests del módulo
npm test

# Regenerar plan documental
node scripts/generar-plan-monitoreo.js

# k6 (opcional, en PATH)
k6 version
```

En la app: menú **Gestión de procesos** (usuario **administrador**). Variables de prueba por rol: `.env.example` (`PRUEBA_*_USUARIO`, `PRUEBA_*_PASSWORD`).

---

## Utilidades de consola (localhost, PNF)

En `public/js/app.js` (solo `localhost` / `127.0.0.1`), tras F12 → Consola:

- `pruebaApiProtegida()` / `pruebaApiPerfil()`  
- `pruebaSesionPnf06()` — secuencia logout y comprobación 401  
- `pruebaSinSesionPnf03()` — rutas sin sesión (ventana privada)

---

## Cambios recientes relevantes (resumen de implementación)

- Formulario **Propuesta 1 / 2** con lotes, modo documento vs prueba libre, catálogo de reserva en frontend.  
- Multirrol Propuesta 2 con **1 VU por rol**.  
- Fallos de prueba: tablas **APIs ejecutadas** y **más lentas** si FAIL con p95 y sin errores HTTP.  
- Persistencia tráfico diario en MongoDB (API disponible; bloque UI “histórico del día” retirado a petición).  
- Comandos de consola para evidencias PNF-03 / PNF-06.

---

## Alertas por correo (APIs lentas / rotas)

Archivo: `src/alertas-email-monitoreo.js` (dependencia **nodemailer**).

Se envía un correo cuando, al calcular métricas, hay **APIs ≥ 2 s** o **fallos HTTP** en la ventana actual. Se dispara al **actualizar Gestión de procesos** (`GET /api/procesos/metricas`) y, opcionalmente, con un **intervalo en segundo plano**.

Variables en `.env` (ver `.env.example`):

- `MONITOREO_EMAIL_ENABLED=true` — habilita el envío operativo.
- `MONITOREO_ALERTAS_EMAIL` — destinatarios separados por comas o punto y coma.
- `MONITOREO_SMTP_HOST`, `MONITOREO_SMTP_PORT`, `MONITOREO_SMTP_USER`, `MONITOREO_SMTP_PASS`, `MONITOREO_SMTP_FROM`
- `MONITOREO_EMAIL_INTERVAL_MS` — ej. `300000` (cada 5 min) o `0` para solo al abrir el panel
- `MONITOREO_EMAIL_MIN_INTERVAL_MS` — anti-spam entre correos iguales (default 15 min)

## Mantenimiento

- Umbrales k6 (PASS): error ≤ 1 %, p95 ≤ 3000 ms (`pruebas-carga.js`).  
- Sin medición de p95, el veredicto es **INSUFICIENTE** y se informan los errores HTTP observados.
- Umbrales operativos 5 min: ver `politicas-monitoreo.js`.  
- Tras cambios en backend del panel de pruebas: **reiniciar Node** y **Ctrl+F5** en el navegador (`app.js?v=…` en `index.html`).

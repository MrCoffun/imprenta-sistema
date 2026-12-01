# Pruebas K6 por rol

Cada rol tiene su carpeta. Las consultas se editan en `consultas.js`.
Tiempo y usuarios se cambian por variables, sin tocar el script.

```
tests/k6/
  lib/                 login, opciones, cuentas
  roles/admin/         lecturas de administrador
  roles/cotizador/     lecturas + flujo crear cotización/OT
  roles/disenador/     lecturas de diseñador
  roles/maquinista/    lecturas de maquinista
  results/             reportes
```

## Preparar cuentas

```
npm run k6:preparar
```

Crea `cotizador1..5`, `disenador1..3`, `maquinista1..3` y el cliente K6.

## Comandos

| Qué | Comando |
|---|---|
| Admin lecturas | `npm run k6:admin` |
| Cotizador lecturas | `npm run k6:cotizador` |
| Cotizador crea COT+OT | `npm run k6:cotizador:flujo` |
| Diseñador lecturas | `npm run k6:disenador` |
| Maquinista lecturas | `npm run k6:maquinista` |
| Versión corta (1 VU, 20s) | agrega `:corto`, ej. `npm run k6:admin:corto` |

PowerShell con knobs:

```
powershell -File scripts/k6/correr.ps1 -Rol admin -Vus 3 -Duration 2m
powershell -File scripts/k6/correr.ps1 -Rol cotizador -Tipo flujo -Vus 2 -Duration 5m
powershell -File scripts/k6/correr.ps1 -Rol disenador -Consultas "perfil,ordenes-trabajo" -Vus 3 -Duration 1m
```

## Variables

| Variable | Efecto | Ejemplo |
|---|---|---|
| `BASE_URL` | entorno | `http://localhost:3003` |
| `K6_VUS` | usuarios virtuales | `3` |
| `K6_DURATION` | duración | `2m` / `10m` |
| `K6_THINK` | pausa entre ciclos (lecturas) | `1` |
| `K6_CONSULTAS` | ids de `consultas.js` | `dashboard,usuarios` |
| `K6_CICLO_MS` | espera del flujo COT+OT | `60000` |
| `K6_CORTO=1` | 1 VU, prueba rápida | |

Ejemplo directo:

```
k6 run -e BASE_URL=http://localhost:3003 -e K6_VUS=5 -e K6_DURATION=10m -e K6_CONSULTAS=ordenes-trabajo,cotizaciones tests/k6/roles/admin/lecturas.js
```

# Guía y Checklist de Capturas del Proyecto POS Odoo 20

> **Nota de política ([AGENTS.md](../AGENTS.md) — SDD-03.2):** Por política permanente del proyecto, el agente tiene prohibido controlar navegadores o interfaces gráficas (Chrome, Edge, Brave, Playwright, Selenium, Puppeteer, Computer Use) y no puede afirmar validación visual. Las capturas del navegador y de la interfaz gráfica deben ser tomadas manualmente por el usuario y guardadas en esta carpeta con los nombres sugeridos abajo.

---

## Preparación antes de tomar las capturas

1. **Levantar Odoo y PostgreSQL (sin reinicializar ni borrar volúmenes):**
   ```powershell
   docker compose -p patrones-semana3 --env-file infra/.env -f infra/docker-compose.yml -f infra/compose.env.local up -d
   ```
2. **Levantar Backend .NET (Terminal 1, puerto 5038):**
   ```powershell
   py -B scripts/run-week3.py
   ```
3. **Levantar Frontend React (Terminal 2, puerto 5173):**
   ```powershell
   npm --prefix frontend run dev -- --host localhost --port 5173 --strictPort
   ```

> **Recordatorio:** En las capturas de cobro, detenerse antes de confirmar el registro final salvo que exista autorización explícita para registrar una venta real en Odoo.

---

## Checklist de Capturas Recomendadas

### 1. Infraestructura y Servicios
| Archivo sugerido | Qué mostrar | Cómo obtenerlo |
|---|---|---|
| `01_docker_servicios.png` | Contenedores `patrones-semana3` activos (Odoo 20 y PostgreSQL 16) | Terminal: `docker compose -p patrones-semana3 --env-file infra/.env -f infra/docker-compose.yml -f infra/compose.env.local ps` |
| `02_backend_frontend_activos.png` | API .NET escuchando en `5038` y Vite escuchando en `5173` | Captura de las dos terminales activas |

### 2. Autenticación JWT y Roles (Admin vs. Cajero)
| Archivo sugerido | Qué mostrar | URL / Acción |
|---|---|---|
| `03_login_pos.png` | Pantalla inicial de inicio de sesión POS | `http://localhost:5173` |
| `04_sesion_cajero.png` | Vista POS autenticado como rol **Cajero** (sin acceso al panel de reportes globales) | Iniciar sesión con operador Cajero |
| `05_sesion_admin.png` | Vista POS autenticado como rol **Administrador** (con acceso visible a Reportes) | Iniciar sesión con operador Admin |

### 3. Flujo POS Ágil tipo Odoo
| Archivo sugerido | Qué mostrar | URL / Acción |
|---|---|---|
| `06_catalogo_busqueda.png` | Búsqueda instantánea en catálogo real de Odoo con debounce y resultados filtrados | Escribir nombre o código en el buscador del POS |
| `07_carrito_cliente_cantidades.png` | Carrito con varios productos, selector de cliente y botones de ajuste rápido (`+1`, `+5`) | Agregar productos, cambiar cantidad y seleccionar cliente |
| `08_descuentos_strategy.png` | Aplicación de política de descuento (`promo-10` o `bulk-15`) reflejando subtotal y descuento provisional | Seleccionar política de descuento autorizada |

### 4. Cotización Fiscal, Calculadora de Vuelto e Idempotencia
| Archivo sugerido | Qué mostrar | URL / Acción |
|---|---|---|
| `09_cobro_cotizacion_vuelto.png` | Pantalla de cobro con total oficial con impuestos de Odoo, billetes rápidos y cálculo reactivo del vuelto | Pasar a **Cobro** e ingresar efectivo recibido (sin confirmar venta si no está autorizado) |
| `10_operaciones_pendientes.png` | Vista de operaciones pendientes / conciliación sin duplicación | Mostrar sección de estado/conciliación |

### 5. Historial Filtrado por Cajero y Detalle de Venta
| Archivo sugerido | Qué mostrar | URL / Acción |
|---|---|---|
| `11_historial_cajero.png` | Historial paginado del cajero autenticado con barra de búsqueda por referencia | `http://localhost:5173/#historial` |
| `12_detalle_venta.png` | Modal con el detalle real de líneas, precios, impuestos y pago de una orden | Hacer clic en una venta del historial |

### 6. Reportes Globales Consolidados (Solo Administrador)
| Archivo sugerido | Qué mostrar | URL / Acción |
|---|---|---|
| `13_reportes_admin.png` | Vista `AdminReportPage` con ventas totales, desglose por cajero, métodos de pago y filtro de fechas | Acceder a **Reportes** con sesión Admin |
| `14_permiso_denegado_403.png` | Respuesta `403 Forbidden` al intentar consultar `/api/v1/reports/sales` con token de Cajero | Probar en Swagger UI o terminal con `curl`/`Invoke-RestMethod` |

### 7. OpenAPI 3.0 / Swagger UI y Versionamiento (`v1`)
| Archivo sugerido | Qué mostrar | URL / Acción |
|---|---|---|
| `15_swagger_ui_endpoints.png` | Interfaz Swagger UI mostrando endpoints versionados `/api/v1/...` y esquemas | `http://localhost:5038/swagger` |
| `16_swagger_authorize_jwt.png` | Modal **Authorize** de Swagger con autenticación Bearer JWT y respuesta `200` con header `X-Api-Version: 1.0` | Autorizar con token JWT y ejecutar `GET /api/v1/discounts` |

### 8. Rendimiento con 1,000,000 de Registros ($\le 3$ s)
| Archivo sugerido | Qué mostrar | Cómo obtenerlo |
|---|---|---|
| `17_benchmark_1m_conteo.png` | Conteo real de 1,000,000 registros por tabla (5,000,000 filas totales) en `infra/pos_perf_1m.db` | Terminal con consulta `SELECT COUNT(*)` sobre `infra/pos_perf_1m.db` |
| `18_benchmark_1m_resultados.png` | Tabla de latencias (< 1 s) y planes `EXPLAIN QUERY PLAN` (Keyset vs. Offset) | Abrir `docs/BENCHMARK_1M.md` o `docs/evidencias/benchmark_1m_report.json` |

### 9. Despliegue en Red Local (LAN Multi-PC)
| Archivo sugerido | Qué mostrar | Cómo obtenerlo |
|---|---|---|
| `19_lan_servidor_inicio.png` | Salida de `scripts/start_lan.ps1` mostrando IP LAN detectada y servicios en `0.0.0.0` | Terminal en PC Servidor: `powershell -ExecutionPolicy Bypass -File scripts/start_lan.ps1` |
| `20_lan_cliente_verificacion.png` | Acceso al POS desde la segunda PC (`http://<IP_SERVIDOR>:5173`) y salida de `scripts/verify_lan.py` | Navegador en PC Cliente + terminal con `py -B scripts/verify_lan.py --server-ip <IP> --client-ip <IP>` |

### 10. Suite Completa de Pruebas Automatizadas (306 OK) y Builds
| Archivo sugerido | Qué mostrar | Comando |
|---|---|---|
| `21_tests_backend_dotnet.png` | 139 pruebas .NET aprobadas (111 unitarias + 28 contrato/E2E) | `$a = Join-Path ([IO.Path]::GetTempPath()) ('pos-' + [guid]::NewGuid().ToString('N')); dotnet test backend/tests/Pos.UnitTests --artifacts-path $a` |
| `22_tests_frontend_build.png` | 156 pruebas Vitest aprobadas (14 archivos) + `vite build` limpio | `npm --prefix frontend test -- --run; npm --prefix frontend run build` |
| `23_tests_python.png` | 6 pruebas del lanzador + 5 pruebas de scripts LAN aprobadas | `py -B scripts/test_run_week3.py; py -B scripts/test_lan_scripts.py` |

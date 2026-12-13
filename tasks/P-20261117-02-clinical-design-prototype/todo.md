# Tareas: P-20261117-02-clinical-design-prototype

**Plan:** [plan.md](plan.md)  
**Updated:** 2026-11-17

Cada tarea usa las primitivas del prototipo. Verificación común: sintaxis de archivos cambiados, pruebas enfocadas y diff sin errores; recorrido visual cuando sea posible. Tamaño M, sin trabajo paralelo.

## T01: Ficha clínica y navegación
**Status:** Done
- [x] Entrada desde paciente/cita, secciones y catálogo sin romper rutas previas.
- [x] Identidad, contexto y estilos del prototipo conservados.
**Verification:** `node --check design-prototype/clinical.js`; prueba del despachador de las 83 rutas; revisión de ficha y retorno.
**Dependencies:** Ninguna. **Files:** index.html, app.js, clinical.js, clinical.css.

## T02: Perfil, condiciones y alergias
**Status:** Done
- [x] Registro/edición y fuente; revisión distingue desconocido, no preguntado y ninguno conocido.
- [x] Fechas parciales y anulación terminal con confirmación.
**Verification:** sintaxis, pruebas de reglas; recorrer alta, edición y anulación.
**Dependencies:** T01. **Files:** clinical.js, clinical.css.

## C01: Ficha y referencia clínica
- [x] Comprobaciones técnicas: 48 pruebas correctas; alcance y límites en [evidencia](evidence/verification.md).
- [ ] Revisión visual del usuario pendiente.

## T03: Atenciones y notas
**Status:** Done
- [x] Atención sin cita o vinculada; no planificar, firmar ni cerrar.
- [x] Notas independientes/vinculadas; última visita solo desde atención válida.
**Verification:** sintaxis y pruebas de independencia; recorrer ambas altas y detalle.
**Dependencies:** T02. **Files:** clinical.js, app.js.

## T04: Antecedentes
**Status:** Done
- [x] Personal/familiar/otro, fuente y fecha parcial; familiar exige persona relacionada.
- [x] Edición/anulación conserva versiones y no crea condiciones.
**Verification:** sintaxis y reglas; recorrer antecedente familiar.
**Dependencies:** T03. **Files:** clinical.js.

## C02: Atención y relato
- [x] Comprobaciones técnicas: 48 pruebas correctas; alcance y límites en [evidencia](evidence/verification.md).
- [ ] Revisión visual del usuario pendiente.

## T05: Mediciones
**Status:** Done
- [x] Cinco tipos, unidades, resumen y serie sin IMC ni umbrales clínicos.
- [x] Nueva toma y corrección son distintas; ausencia no equivale a cero.
**Verification:** sintaxis y límites/componentes; recorrer corrección y serie.
**Dependencies:** T04. **Files:** clinical.js, clinical.css.

## T06: Vacunas
**Status:** Done
- [x] Administración aquí exige atención válida del paciente; declaración histórica no la exige.
- [x] Fecha parcial, detalle, edición y anulación.
**Verification:** sintaxis y vínculos; recorrer administración y declaración.
**Dependencies:** T05. **Files:** clinical.js.

## C03: Datos estructurados
- [x] Comprobaciones técnicas: 48 pruebas correctas; alcance y límites en [evidencia](evidence/verification.md).
- [ ] Revisión visual del usuario pendiente.

## T07: Historial y versiones
**Status:** Done
- [x] Historial filtra permisos antes de contar; detalle revalida sección.
- [x] Historias online, estado actual local y cambios de nacimiento separados.
**Verification:** sintaxis y filtros; recorrer historia sin conexión.
**Dependencies:** T06. **Files:** clinical.js.

## T08: Permisos clínicos del equipo
**Status:** Done
- [x] Ocho secciones con sin acceso/lectura/edición, solo dueña y online.
- [x] Lecturas/escrituras y accesos directos respetan permisos simulados.
**Verification:** sintaxis y matriz; recorrer dueña/asistente y cambio sin red.
**Dependencies:** T07. **Files:** clinical.js, app.js.

## C04: Historia y privacidad
- [x] Comprobaciones técnicas: 48 pruebas correctas; alcance y límites en [evidencia](evidence/verification.md).
- [ ] Revisión visual del usuario pendiente.

## T09: Estados y recuperación
**Status:** Done
- [x] Carga, no descargado, error, solo lectura y resultado desconocido reproducibles.
- [x] Conflictos conservan intención; salida protege formularios y resultados inciertos no duplican.
**Verification:** sintaxis y escenarios; recorrer error, conflicto y salida.
**Dependencies:** T08. **Files:** clinical.js, app.js.

## T10: Verificación y entrega
**Status:** Done
- [x] Catálogo, README y evidencia describen rutas reales y límites.
- [x] Pruebas enfocadas y regresiones pasan; revisión visual y accesibilidad pendientes se declaran.
**Verification:** `node --test tests/ui/*.test.mjs`, sintaxis y `git diff --check`; matriz final.
**Dependencies:** T09. **Files:** README.md del prototipo, evidencia y pruebas del plan.

## C05: Entrega de ampliación
- [x] Evidencia técnica final.
- [ ] Aceptación visual del usuario pendiente.

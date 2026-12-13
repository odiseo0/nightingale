# P-20261117-02-clinical-design-prototype: Registro clínico en el prototipo

**Status:** Implemented; user visual acceptance pending  
**Created:** 2026-11-17  
**Task list:** [todo.md](todo.md)

## Objetivo y autorización

Ampliar `design-prototype/index.html` con las ocho secciones clínicas de API v1.3, historias, permisos y estados. Mejorar ficha de paciente, detalle de cita y equipo conservando el estilo claro actual. El usuario pidió proceder con la implementación tras revisar el inventario de áreas; esa instrucción autoriza esta ejecución continua. Las revisiones visuales del usuario siguen pendientes y no se marcarán como aceptadas por una comprobación técnica.

Este plan registra el alcance presentado en el chat. No sustituye P-20261111-01, sus C08/C09, ni los planes del producto P-20261116-01 y P-20261117-01. Los hallazgos H01–H07 ajenos al registro clínico conservan su estado.

## Fuentes

- `docs/specifications/desktop-api-v1.3.md`, §§5–14.
- `docs/contracts/api-v1/nightingale-api.md`, §§8–9.
- Plan Maestro, SRS, arquitectura y ADR de tres proyectos; sus notas vigentes de 2026-11-16.
- `docs/design-master-plan.md`, `DESIGN.md`, `DESIGN-RULES.md` y `.agents/laws-of-ux/`.
- Prototipo actual y evidencia del 2026-11-12; referencias visuales facilitadas por el usuario.

## Arquitectura y límites

- Propietario funcional objetivo: `clinical_records`; pacientes/citas conservan su dominio administrativo. `identity` posee permisos efectivos, `account` sus cambios online y `sync` transporte y recuperación.
- Casos nativos objetivo: consultar, registrar, corregir y anular hechos por sección; dominio Rust y SQLite en el producto. Este plan solo simula esos recorridos en memoria del navegador: recargar restablece datos. No afirma persistencia tras reinicio.
- Reutilizar shell, enlaces hash, modal nativo, formularios, foco, fuentes e iconos existentes. Un archivo clínico separado evita ampliar el gran despachador administrativo. Sin paquetes nuevos.
- Trabajo local simulado con última autorización válida; consulta remota de historias y cambio de permisos requieren conexión. Vacío, sin permiso y no descargado son estados distintos. Los conflictos conservan ambas propuestas y no sobrescriben.
- El contrato HTTPS y sus JSON siguen intactos. No se llaman servicios, no se activa `includeClinical`, no se añaden migraciones, IPC ni código Rust/React.
- Sin recetas, plantillas clínicas, odontograma, IMC, curvas OMS, alertas, archivos, diagnósticos automáticos ni analítica clínica. Hub y comunicaciones no reciben contenido clínico. Los micrositios pertenecen al proyecto Hub y quedan fuera de esta ampliación.
- Un solo integrador y tareas secuenciales: `app.js`, estado clínico, `clinical.js`, `clinical.css`, catálogo y README tienen un único propietario.

## Dirección visual

Ficha con identidad estable, pestañas de Datos/Citas y Registro clínico; navegación de secciones y contenido principal. Tablas y listas con separadores, resúmenes sobrios y acciones en contexto. Montserrat/Mulish, azul propio y Phosphor. Jakob justifica patrones ya conocidos; proximidad agrupa datos y acciones; carga cognitiva mantiene paciente y contexto visibles. No añadir una tarjeta por dato ni otra navegación global.

## Orden

T01 → T02 → C01 → T03 → T04 → C02 → T05 → T06 → C03 → T07 → T08 → C04 → T09 → T10 → C05.

## Comprobaciones

Comandos existentes: `node --check design-prototype/app.js`, `node --test tests/ui/*.test.mjs`, `git diff --check -- design-prototype tasks/P-20261117-02-clinical-design-prototype`.
T01 definirá las comprobaciones específicas del archivo clínico. Revisión visual en navegador si el entorno lo permite; si no, registrar el bloqueo y no contar el control como aprobado. Comprobar datos ficticios, permisos por sección, navegación, edición conservada, errores, anulaciones, fechas parciales y mediciones sin interpretación clínica.

## Riesgos

- Confundir marcar cita atendida con crear atención: acciones y textos distintos.
- Mostrar datos desde otra sección: permiso antes de filas, resúmenes, historia y detalle.
- Falsa historia offline: estado actual local separado de historias completas online.
- Pérdida de formulario: salida protegida y campos conservados al fallar.
- Entorno visual limitado: evidencia técnica no se presenta como observación visual ni accesibilidad completa.

## Tareas y revisiones

El estado y los criterios están en `todo.md`. C01–C05 son revisiones técnicas de bloques; la aceptación visual del usuario se registra por separado.

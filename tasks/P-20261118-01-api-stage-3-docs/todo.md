# Task List: P-20261118-01-api-stage-3-docs

**Plan:** [plan.md](plan.md)
**Status del plan:** Completed
**Updated:** 2026-11-18

## Instrucción vigente

El usuario aprobó el plan y ordenó no modificar código todavía, incluidas pruebas Rust y fixtures. Una tarea a la vez, sin trabajo paralelo y con revisión en C01–C04. No modificar producto, prototipo, planes históricos, `docs-for-desktop/` ni artefactos importados.

**Orden:** T01 → T02 → C01 → T03 → C02 → T04 → C03 → T05 → C04.

## T01: Importar el bundle contractual completo

**Status:** Done

**Description:** Sustituir `docs/contracts/` por la exportación completa aportada, conservando juntas guía, ejemplos y artefactos.

**Acceptance criteria:**
- [x] `examples.json` y los siete archivos de `api-v1/` son copia byte por byte de `docs-for-desktop/contracts/`; `README.md` solo adapta el enlace relativo de la guía Rust a este repositorio.
- [x] Las cinco huellas del manifiesto son válidas.
- [x] El manifiesto fija `api-v1.3`, contrato 1, 113 rutas, 176 esquemas y `sourceHead=8b72ccce2dc0c9fa6164f893e0d7a62434e16e80`.
- [x] No se editó ningún JSON importado ni se mezclaron archivos de cortes distintos.

**Verification:**
- [x] Comparación SHA-256 de artefactos y ejemplos origen/destino; enlace del índice README comprobado por separado.
- [x] Validación programática de manifiesto y referencias JSON.

**Dependencies:** Aprobación del plan.

**Files likely touched:**
- `docs/contracts/README.md`
- `docs/contracts/examples.json`
- `docs/contracts/api-v1/*`

## T02: Validar el bundle sin modificar código

**Status:** Done

**Description:** Comprobar la estructura y el delta del nuevo contrato sin tocar pruebas Rust, fixtures ni otro código.

**Acceptance criteria:**
- [x] `sourceHead` y `sourceSha256` corresponden al paquete aportado.
- [x] El catálogo contiene 104 acciones y las 42 administrativas anteriores se conservan.
- [x] Se confirman 113 rutas, 176 esquemas, doce permisos y 37 proyecciones, sin retiradas frente al corte anterior.
- [x] Las referencias JSON locales se resuelven y no se añadió soporte ficticio de Etapa 3.

**Verification:**
- [x] Script estructural de solo lectura correcto.
- [x] `git status` confirma que no cambió código ni fixtures.

**Dependencies:** T01.

**Files likely touched:**
- `tasks/P-20261118-01-api-stage-3-docs/{plan,todo}.md`

## C01: Revisión del bundle y su referencia

- [x] Usuario revisa procedencia, integridad, diferencias y límites del bundle.
- [x] Usuario autoriza comenzar la revisión de la especificación.

## T03: Revisar la especificación del escritorio para Etapas 1–3

**Status:** Done

**Description:** Actualizar el borrador de consumo y objetivo clínico sin convertirlo en evidencia de implementación.

**Acceptance criteria:**
- [x] Versión 0.2, fecha y origen del paquete/manifiesto correctos.
- [x] Delta anterior conservado como histórico y nuevo delta 78→113, 127→176, 66→104, 8→12 permisos y 25→37 proyecciones documentado.
- [x] Los seis bloques nuevos tienen rutas/acciones/modelos o referencia directa a los artefactos que los fijan.
- [x] Doce permisos documentados; `clinicalAnalytics` y `LinkReportAttachment` no aparecen como capacidades publicadas.
- [x] Medicación declarada no equivale a prescripción/consumo; completar acción no evalúa objetivo; corrección de informe sustituye resultados vigentes con historia.
- [x] Plantillas conservan versión; odontología usa FDI/superficies/tipos contratados.
- [x] Adjuntos sincronizan solo metadatos permitidos; bytes requieren descarga autorizada. Series/crecimiento e historias completas son online.
- [x] Analítica individual usa `measurements`, explica límites OMS y no diagnostica.
- [x] `includeClinical=false` permanece como regla objetivo hasta cubrir todo el alcance seleccionado.
- [x] Nuevos criterios usan IDs añadidos; los IDs del plan de Etapas 1–2 no se renumeran.

**Verification:**
- [x] Todos los nombres/recuentos contrastados con JSON y resumen del paquete.
- [x] Revisión manual de estado actual frente a objetivo y exclusiones.

**Dependencies:** C01.

**Files likely touched:**
- `docs/specifications/desktop-api-v1.3.md`

## C02: Revisión de la especificación

- [x] Usuario revisa alcance funcional, offline/online, privacidad y criterios de aceptación.
- [x] Usuario autoriza alinear las fuentes generales.

## T04: Alinear las fuentes vigentes del producto

**Status:** Done

**Description:** Actualizar índice, fuentes de verdad y reglas de diseño con el nuevo corte y objetivo.

**Acceptance criteria:**
- [x] `AGENTS.md` identifica corte 2026-11-18 y Etapas 1–3 en el objetivo.
- [x] Los índices fijan commit del paquete y `sourceHead` del manifiesto sin confundirlos.
- [x] SRS, Plan Maestro y arquitectura ya no excluyen las funciones de Etapa 3 adoptadas.
- [x] Plan de Diseño incluye el objetivo sin declarar pantallas diseñadas ni cambiar el prototipo.
- [x] Se conservan exclusiones de prescripción, automatización diagnóstica, integración de laboratorios y exposición clínica fuera del escritorio autorizado.
- [x] Las guías narrativas desactualizadas tienen advertencia y los JSON figuran como autoridad.

**Verification:**
- [x] Búsqueda de cortes, recuentos y exclusiones obsoletas en fuentes vigentes.
- [x] Enlaces nuevos/modificados correctos y revisión de coherencia entre documentos. Los enlaces Hub preexistentes a `patient-hub-docs/` siguen sin resolver porque esa carpeta no está presente; no se modificaron en esta tarea.

**Dependencies:** C02.

**Files likely touched:**
- `AGENTS.md`, `README.md`
- `docs/README.md`, `docs/specifications/nightingale-api.md`
- `docs/master-plan.md`, `docs/srs.md`, `docs/technical-architecture.md`
- `docs/design-master-plan.md`

## C03: Revisión de fuentes generales

- [x] Usuario confirma que el alcance y las exclusiones reflejan su decisión.
- [x] Usuario autoriza cerrar guías de componentes y verificación final.

## T05: Alinear guías de componentes y verificar la entrega

**Status:** Done

**Description:** Distinguir implementación actual de objetivo y ejecutar todos los controles documentales/contractuales.

**Acceptance criteria:**
- [x] `clinical-records.md` describe ocho secciones/nueve vistas actuales y Etapa 3 como pendiente, no implementada.
- [x] `identity.md` y `account.md` distinguen ocho permisos persistidos actuales de doce en el nuevo contrato.
- [x] `sync.md` distingue nueve proyectores clínicos actuales de 21 objetivo y registra la brecha del nuevo bundle.
- [x] Desarrollo/ADR conservan evidencia anterior sin atribuirla al nuevo corte.
- [x] Ninguna guía afirma compatibilidad completa, C12, API/OIDC real, S3 real, OMS completo o producción.

**Verification:**
- [x] Huellas, conteos y referencias JSON correctos.
- [x] Enlaces Markdown nuevos o modificados correctos; el enlace del índice de contratos se adaptó a este repositorio.
- [x] `git diff --check` correcto; solo avisos de conversión LF/CRLF.
- [x] Pruebas Rust y `pnpm quality` no ejecutados por la instrucción de no tocar código; sus referencias al corte anterior quedan documentadas para el plan de consumo.
- [x] `git status` revisado; ningún archivo de código cambiado, sin residuos propios y trabajo previo conservado.

**Dependencies:** C03.

**Files likely touched:**
- `docs/technical/components/clinical-records.md`
- `docs/technical/components/identity.md`
- `docs/technical/components/account.md`
- `docs/technical/components/sync.md`
- `docs/operations/development.md`
- `docs/decisions/desktop-core-engine.md` solo si su referencia lo requiere
- `tasks/P-20261118-01-api-stage-3-docs/{plan,todo}.md`

## C04: Revisión final

- [x] Usuario revisa diff y evidencia completa.
- [x] Usuario decide si acepta el cierre documental.
- [x] Cualquier implementación posterior requiere planes nuevos y aprobación expresa.

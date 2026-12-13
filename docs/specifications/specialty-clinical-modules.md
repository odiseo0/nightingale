# Especificación futura del escritorio: Módulos clínicos de especialidad

**Versión:** 0.1
**Fecha:** 2026-12-11
**Estado:** Borrador para revisión del usuario (Fase 0 de alineación documental; no autoriza implementación ni cambios de contrato).
**Plan propietario:** [P-20261206-01-clinical-research-alignment](../../tasks/P-20261206-01-clinical-research-alignment/plan.md)

## 1. Propósito, estado y precedencia

Este documento define la arquitectura local-first en el escritorio (`Rust` / `SQLite` / `React`), la matriz de brechas reales frente a la base actual, la estrategia de verificación clínica y la hoja de ruta ordenada de cortes sucesores para incorporar los módulos clínicos completos de **Pediatría**, **Odontología**, **Odontopediatría** y la **activación modular por cuenta**.

Se apoya directamente en la consolidación de dominio upstream de `nightingale-api` ([specialty-clinical-domains.md](file:///C:/Users/Pedro/Documents/GitHub/nightingale-api/docs/specialty-clinical-domains.md)) y respeta las fuentes de verdad vigentes del escritorio:

- [Plan Maestro de Desarrollo](../master-plan.md) y [Arquitectura técnica](../technical-architecture.md).
- [Especificación del escritorio para API v1.3](desktop-api-v1.3.md) y copia fija del [contrato Nightingale API v1](../contracts/api-v1/nightingale-api.md).
- [Plan Maestro de Diseño e Interfaz](../design-master-plan.md) (§35 `Propuesta UX · Pendiente`).
- [Reglas de planes y comprobaciones de arquitectura](../../tasks/README.md) (§§94–111).

**Estado actual que no debe confundirse:**
- El escritorio ya completó y verificó en Windows `P-20261126-01-open-design-desktop` (`C02–C15`), `P-20261206-02-clinical-documents-desktop` (`Completed`) y `P-20261206-03-vademecum-desktop-ui` (`Completed`).
- Este documento **no modifica** `docs/contracts/api-v1/`, `docs/technical/components/clinical-records.md`, migraciones SQLite ni código Rust/React. Toda nueva ruta HTTP, migración o acción de sincronización requiere primero aprobación y exportación oficial desde `nightingale-api`.

---

## 2. Matriz de alineación contra la base actual del escritorio (`T01`)

### 2.1 Defectos y brechas verificadas hoy en el código del escritorio

| Archivo / símbolo verificado | Comportamiento actual | Brecha o defecto real |
|---|---|---|
| `src-tauri/src/components/clinical_records/dentistry.rs` (`valid_tooth_fdi`) | Valida `(1..=8).contains(&quadrant) && (1..=8).contains(&tooth)`. | **Bug de paridad FDI temporal:** permite guardar piezas `56–88` en local, mientras `nightingale-api` (`_valid_fdi`) restringe cuadrantes `5..=8` a `1..=5`. |
| `src/features/clinical/pediatric-helpers.ts` (`PEDIATRIC_MARKER`, `GROWTH_INDICATORS`, `isInfantEligibleForFirstPediatricVisit`) | Serializa el control pediátrico dentro de texto en `encounters`; `GROWTH_INDICATORS` asigna eje X `"Edad (meses)"` a `weight_for_length` y omite `head_circumference_for_age`; primer control limitado a `<366` días. | Faltan mediciones tipadas (`length`, `height`, `head_circumference`, `respiratory_rate`), datos perinatales (`<37 sem`), eje de longitud/talla en `cm` para `P/L-T` y tablas OMS/CDC completas. |
| `src/features/clinical/specialty-helpers.ts` (`DentitionMode`, `SPECIALTY_NAME_LABELS`) | `DentitionMode = "permanent" | "temporary"`; `SPECIALTY_NAME_LABELS` solo define `"dentistry"`. | Falta modo `"mixed"` simultáneo (6–12 años), capas preexistente/activa/realizada separadas y `specialty="pediatrics"`. |
| `accounts` / `identity` y navegación React | No existe configuración de módulos clínicos activos por cuenta. | Todas las cuentas comparten la misma navegación clínica; falta aislamiento Pediatría vs. Odontología y composición Odontopediatría. |
| `src/features/vademecum/` (`P-20261206-03`) | Consulta online aislada de solo lectura sin SQLite ni Outbox. | Debe mantenerse estrictamente como guía de referencia; jamás auto-llenar dosis en `clinical_documents`. |

### 2.2 Clasificación «Extender existente vs. Módulo tipado nuevo»

| Capacidad | Propietario API | Propietario Escritorio | Estrategia |
|---|---|---|---|
| Activación modular por cuenta (`pediatrics`, `dentistry`, sub-especialidades) | `accounts` / `authorization` | `accounts`, `identity`, `src/app/` | **Extender** perfil de cuenta, proyección en SQLite e invisibilidad de UI/atajos. |
| Paridad FDI temporal `1..=5` + mediciones `length`/`height`/`head_circumference`/`respiratory_rate` + perinatales | `specialties`, `clinical_records` | `clinical_records` | **Extender** dominio Rust, migraciones SQLite e IPC tipado. |
| Motor LMS en días, `|Z|>3`, salto `0.7 cm`, edad corregida, velocidad y carriles | `analytics` | `clinical_records` (y activos estáticos SHA-256 si `SC-O06` lo aprueba) | **Extender** lectura online y evaluación offline verificada. |
| Inmunizaciones (`CVX`, lote/vencimiento, público/privado, intervalos, 28d vivas, rotavirus) | `clinical_records` | `clinical_records` | **Extender** esquema de inmunizaciones + reglas locales puras en Rust. |
| Neurodesarrollo (4 esferas) y tamizajes puntuados (`M-CHAT-R/F`, `ASQ-3`, `PHQ-9A`, `EPDS`) | `clinical_records` / módulo pediátrico | `clinical_records` + `src/features/clinical/` | **Módulo tipado nuevo** (no `specialty_templates`). |
| Dosificación ponderal asistida (`mg/kg` $\rightarrow$ `ml`, techo adulto, frascos) y entregables | `clinical_documents` (`SC-O02`, `SC-O04`) | `clinical_records` / documentos clínicos + PDF | **Extender** borradores/emisión documental; Vademecum queda aislado. |
| Odontograma 3 capas + dentición mixta + Periodontograma 6 puntos | `specialties` | `clinical_records` + `src/features/clinical/` | **Extender** odontograma + **Módulo tipado nuevo** para periodontograma. |
| Plan en 5 fases + `Plan A/B/C` sin finanzas + provisionales | `care_plans` | `clinical_records` | **Extender** planes de cuidados locales y sincronización Outbox. |
| Evolución técnica dental por sesión + laboratorio dental + imagenología dental | `specialties`, `diagnostic_results` | `clinical_records` | **Módulo tipado nuevo** (sesión/laboratorio) + **Extender** informes/adjuntos S3. |
| Sinergia Agenda $\leftrightarrow$ Clínica | `appointments`, `clinical_records` | `appointments` + `clinical_records` | **Extender** sugerencias editables locales sin copia clínica a citas. |

---

## 3. Comprobaciones de arquitectura local-first por módulo (`T03`, `tasks/README.md` §§94–111)

### 3.1 Activación modular por cuenta (`SC-O01`)

- **Propietarios:** `accounts` e `identity` en Rust; navegación y Configuración en React.
- **Datos SQLite y offline:** última configuración aceptada de módulos habilitados almacenada en SQLite por cuenta; disponible offline tras el primer snapshot.
- **Contrato y nube:** `nightingale-api` es la autoridad para activar/desactivar módulos por cuenta (`online-only` o mutación con versión esperada). Desactivar un módulo oculta la captura activa en escritorio y **conserva en solo lectura** el historial existente.
- **Exclusiones:** React no concede acceso ni deduce módulos desde roles; no hay SQL directo ni credenciales PostgreSQL en escritorio.

### 3.2 Base común y cierre de deuda `C11`/`C12`

- **Propietario:** `clinical_records` en Rust.
- **Datos SQLite y offline:** corrección local inmediata de `valid_tooth_fdi` (`1..=5` en cuadrantes `5..=8`); vistas aceptadas e intenciones Outbox para nuevas mediciones (`length`, `height`, `head_circumference`, `respiratory_rate`), datos perinatales y `specialty="pediatrics"`, sobreviviendo reinicios.
- **Contrato y nube:** depende de la exportación oficial de `nightingale-api` que amplíe `MeasurementKind`, perfil perinatal, `Indicator` (`head_circumference_for_age`) y `SpecialtyTemplateFields`.

### 3.3 Módulo de Pediatría (`2A–2D`)

- **Propietario:** `clinical_records` en Rust (`src/features/clinical/` en React).
- **Qué funciona sin red:** captura y edición offline de antropometría, edad corregida, vacunas con validación local de intervalos/vivas/rotavirus, neurodesarrollo, tamizajes puntuados y calculadora aritmética ponderal en borradores; si **`SC-O06`** aprueba replicar las tablas LMS oficiales verificadas con SHA-256 en el binario de escritorio, el cálculo de Z-score y curvas también funciona 100% offline.
- **Sincronización y recuperación:** toda creación/corrección escribe vista provisional + `sync_outbox` en transacción `IMMEDIATE` con `operationId` idempotente y dependencias ordenadas; ante caída o timeout recupera resultado autorizado sin duplicar vacunas ni mediciones.
- **Exclusiones críticas:** Vademecum (`src/features/vademecum/`) permanece estrictamente online-only y de solo lectura sin enlace automático al calculador ponderal; ningún dato pediátrico ni entregable a padres sale por Patient Hub público o WhatsApp.

### 3.4 Módulo de Odontología (`3A–3D`)

- **Propietario:** `clinical_records` en Rust (`appointments` solo para lectura/sugerencia de citas de prueba o control).
- **Qué funciona sin red:** captura rápida por teclado de odontograma en 3 capas + dentición mixta, periodontograma de 6 puntos con cálculo local de NIC/BOP, planes en 5 fases con `Plan A/B/C`, nota técnica por sesión, órdenes a laboratorio dental y detección local de señales de cruce sistémico (usando condiciones y alergias ya descargadas).
- **Dependencia online obligatoria:** subida/descarga de bytes de imagenología dental (`diagnostic_results` S3 privado con verificación SHA-256) y emisión oficial/firma documental de consentimientos si extienden `clinical_documents` (`SC-O04`).
- **Exclusiones críticas:** nunca mezclar presupuestos o cobros en el módulo clínico (`patient-billing.md`); nunca copiar notas técnicas dentales a `appointment_histories`.

### 3.5 Odontopediatría y Sinergia Agenda $\leftrightarrow$ Clínica

- **Propietarios:** `clinical_records` y `appointments` en Rust, coordinados mediante comandos tipados sin acoplar tablas SQLite ajenas.
- **Comportamiento offline:** el cálculo de tope ponderal ($\text{mg/kg}$) para anestésicos locales usa el último peso válido local; las sugerencias de próximo control crean únicamente un **borrador editable en la UI de Agenda** que exige confirmación explícita del usuario antes de encolar una cita en Outbox.

---

## 4. Estrategia de testing clínico y verificación en escritorio (`T03`)

1. **Paridad matemática y de reglas contra oráculos:**
   - Contrastar el cálculo LMS en Rust/API sobre $\ge 50$ casos límite (prematuro 32 sem, corte 24 meses, salto $0.7\text{ cm}$, $|Z|>3$ con `SD23`, velocidad neonatal, cruce de $\ge 2$ carriles) contra **`WHO anthro`** y el macro **CDC SAS/R** (tolerancia $\le 0.0001$).
   - Contrastar reglas inmunológicas locales (*catch-up* sin reinicio, vivas `<28d`, rotavirus) contra casos públicos **CDC CDSi**.
   - Verificar en Rust: paridad FDI `1..=5` temporal, techo dosis adulto en calculadora ponderal, redondeo `0.5 ml`, cálculo `NIC = sondaje + recesión` (incluyendo margen negativo) y cruce sistémico (anticoagulantes, bifosfonatos, alergia a penicilina, embarazo).
2. **Matriz offline, reinicio, conflictos y permisos:**
   - Guardar consulta completa de Niño Sano o sesión dental multisesión sin red $\rightarrow$ reiniciar proceso Tauri $\rightarrow$ reconectar y simular timeout de red $\rightarrow$ verificar recuperación idempotente sin duplicados.
   - Revocar permisos por sección o desactivar un módulo en cuenta mientras existen borradores offline y comprobar rechazo limpio / conservación en solo lectura.
3. **Accesibilidad y ergonomía de teclado:**
   - Captura completa de periodontograma de 6 puntos y odontograma mixto únicamente con teclado; verificación con lector de pantalla en tablas accesibles de crecimiento y alertas no bloqueantes.
4. **Prueba del Consultorio (6 escenarios clínicos cronometrados punta a punta):**
   1. Lactante prematuro de 32 semanas en control de 4 meses con esquema vacunal atrasado.
   2. Preescolar de 18 meses con regresión de lenguaje y `M-CHAT-R/F` en riesgo medio.
   3. Niño febril de 4 años con otitis media (cálculo ponderal + receta explícita en `ml` + hoja de signos de alarma).
   4. Adulto nuevo en odontología con capa preexistente, periodontitis localizada y `Plan A` vs. `Plan B`.
   5. Endodoncia multisesión + orden de corona a laboratorio dental en paciente anticoagulado y alérgico a penicilina.
   6. Odontopediatría (niño de 7 años, dentición mixta) con tope ponderal de anestésico local.

---

## 5. Hoja de ruta ordenada de cortes de implementación sucesores (`T04`)

No se crean carpetas `tasks/` prematuras hasta aprobar cada corte. Los planes `P-20261206-02-clinical-documents-desktop` y `P-20261206-03-vademecum-desktop-ui` ya están **Completed** y no se duplican aquí.

| Corte sucesor | Alcance en escritorio | Prerrequisitos exactos |
|---|---|---|
| **Corte 1 · Activación modular + deuda `C11`/`C12` + base antropométrica** | Selector de módulos por cuenta, fix `valid_tooth_fdi` (`1..=5`), mediciones pediátricas faltantes, datos perinatales, motor LMS oficial (con activos SHA-256 offline si `SC-O06` se aprueba) y `specialty="pediatrics"`. | Cierre de `SC-O01` y `SC-O06` + exportación oficial de contrato desde `nightingale-api` (Fase 1). |
| **Corte 2 · Módulo de Pediatría (`2A–2D`)** | Flujo Niño Sano por edad, 5 curvas OMS/CDC + velocidad/carriles + PA por talla, motor inmunológico, neurodesarrollo/tamizajes, calculadora ponderal editable (`SC-O02`) + entregables (`SC-O04`). | Corte 1 completado + cierre `SC-O02`, `SC-O03`, `SC-O04`, `SC-O05` + exportación API Fase 2 + paridad `WHO anthro` / `CDC CDSi`. |
| **Corte 3 · Módulo de Odontología (`3A–3D`)** | Odontograma 3 capas + mixta, periodontograma 6 puntos por teclado, 5 fases + `Plan A/B/C` + provisionales, sesión técnica + laboratorio dental, imagenología comparativa, consentimientos y cruce sistémico. | Corte 1 completado + cierre `SC-O03`, `SC-O04`, `SC-O05` + exportación API Fase 3. |
| **Corte 4 · Odontopediatría, Sinergia Agenda $\leftrightarrow$ Clínica y Validación** | Composición mixta + tope `mg/kg` AAPD, sugerencias editables Agenda $\leftrightarrow$ Clínica, 6 escenarios cronometrados, validación de campo y contraste con 3ra especialidad. | Cortes 2 y 3 completados + exportación API Fase 4. |

# P-20261221-01-pediatrics-ve-clinical-record-desktop: Historia Clínica Pediátrica Integral (Venezuela) y UI Pediátrica de Pacientes

**Status:** Completed (synced with todo.md — 2026-12-23)
**Created:** 2026-12-21
**Updated:** 2026-12-23
**Task list:** [todo.md](todo.md)

## Overview

Consumir la exportación oficial del contrato `api-v1` de [P-20261221-01-pediatrics-ve-clinical-record-api](file:///c:/Users/Usuario/Documents/Github/nightingale-api/tasks/P-20261221-01-pediatrics-ve-clinical-record-api/plan.md) (`C04` aceptado) y transformar **tanto la UI de gestión de pacientes** (`PatientsPage`, `PatientEditorPage`, `PatientRecordPage`) **como la historia clínica** (`ClinicalRecordPage`, `ClinicalRecordHeader`, `ClinicalOverviewPanel`, `ClinicalPediatricSection`, curvas OMS/Fenton PMA, consulta dual unificada, examen físico por etapa, vacunas Venezuela PAI/SVPP + carné PDF `VAC` y Medicina del Adolescente LOPNNA).

El objetivo es que **al activar `pediatrics` en una cuenta, toda la experiencia de pacientes y consulta en Nightingale se adapte de forma coherente a un consultorio pediátrico venezolano** — rápido, visual y local-first —, y que al desactivarlo la UI regrese limpiamente al modo general u odontológico conservando el historial en solo lectura.

**Hard prerequisite (met 2026-12-21):** `nightingale-api/tasks/P-20261221-01-pediatrics-ve-clinical-record-api` **`C04` accepted** y exportación oficial del paquete `api-v1` completada (`211 paths, 452 HTTP schemas, 174 batch actions`).

## Source of Truth

- [AGENTS.md](../../AGENTS.md) y [tasks/README.md](../README.md) (comprobaciones de arquitectura §§94–111).
- [docs/master-plan.md](../../docs/master-plan.md) y [docs/specifications/specialty-clinical-modules.md](../../docs/specifications/specialty-clinical-modules.md).
- [DESIGN.md](../../DESIGN.md), [DESIGN-RULES.md](../../DESIGN-RULES.md), [.agents/laws-of-ux/SKILL.md](../../.agents/laws-of-ux/SKILL.md) y **Modern Web Guidance** (obligatorio en todo cambio React/HTML/CSS).
- [docs/contracts/README.md](../../docs/contracts/README.md) y copia fijada en `docs/contracts/api-v1/`.
- Planes precedentes completados: [P-20261211-01-desktop-specialty-foundation](../P-20261211-01-desktop-specialty-foundation/plan.md), [P-20261213-01-pediatrics-module-desktop](../P-20261213-01-pediatrics-module-desktop/plan.md) y [P-20261214-01-pediatric-dentistry-synergy-desktop](../P-20261214-01-pediatric-dentistry-synergy-desktop/plan.md).
- Plan espejo upstream: [P-20261221-01-pediatrics-ve-clinical-record-api](file:///c:/Users/Usuario/Documents/Github/nightingale-api/tasks/P-20261221-01-pediatrics-ve-clinical-record-api/plan.md).

## Architecture Checks (`tasks/README.md` §§94–111)

- **Propietarios e interfaces públicas:**
  - `patients` (`src-tauri/src/components/patients/`): `school_id`, `birth_certificate`, `home_address`, `medical_record_number` (`HC-000001`, nullable offline hasta aceptación remota) y etapa etaria/representante legal en UI administrativa.
  - `clinical_records` (`src-tauri/src/components/clinical_records/`): perfil perinatal ampliado, categorías de `antecedents`, `reaction_severity`, `medication_category`, consulta dual ortogonal (`general|well_child|morbidity` + `is_adolescent_confidential`) con `informant_contact_id` e ICE/SOCRATES, `pediatric_physical_exams`, `pediatric_adolescent_assessments` (`tannerTesticularVolumeMl` + 7 campos `headsss*`), `who_lms.rs` (bandas OMS muestreadas + Fenton/INTERGROWTH-21st PMA SHA-256), `immunization_rules.rs` (`ve_pai_svpp` con `polio`/`dtap_hib` separados + Influenza móvil 12m + `cdc_cdsi`) y 4 mediciones complementarias.
  - `clinical_documents` (`src-tauri/src/components/clinical_documents/`): certificado/carné de vacunación (`VAC`), `dose_basis_mode` (`per_day`/`per_dose`) y plantillas rápidas por edad para `parent_guidance`.
  - `sync` (`src-tauri/src/components/sync/`): snapshot/delta/Outbox para nuevas entidades/campos y **manejo de redacción/tombstone confidencial LOPNNA** para asistentes.
  - `account` / `identity`: activación modular (`pediatrics`, `neonatology`, `adolescent_medicine`) sin deducir permisos ni módulos desde roles en React.
  - `vademecum` (`src/features/vademecum/`): se mantiene 100% aislado, online-only y de solo lectura.
- **SQLite local, offline y recuperación:**
  - Nuevas migraciones SQLite (`0033+`) conservan vistas aceptadas e intenciones locales por `account_id`/`user_id`/`device_id`.
  - **Funciona 100% sin red:** alta/edición de paciente pediátrico y tutor legal (`medical_record_number` se muestra como *"Pendiente de sincronizar"* hasta sync), consulta dual Niño Sano/Morbilidad con somatometría en lote, curvas OMS y Fenton/INTERGROWTH-21st PMA con bandas visuales (tablas SHA-256 embebidas), evaluación `ve_pai_svpp`, examen físico estructurado (`"No examinado"`), hitos del Niño Sano, calculadora ponderal (`mg/kg/dosis` y `mg/kg/día`), plantillas de guías anticipatorias y Tanner/HEADSSS.
  - **Excepción online obligatoria:** emisión oficial y descarga de PDF de documentos clínicos (`REC`, `ORD`, `GUI`, `VAC`) en `clinical_documents`.
  - Toda mutación local corre en transacción `IMMEDIATE` con `sync_outbox` idempotente y sobrevive reinicios.
- **Propietario en nube y exclusiones:**
  - `nightingale-api` posee PostgreSQL, aceptación transaccional, permisos vigentes, asignación de `medical_record_number`, emisión de PDF y todo el servidor de Patient Hub; cero credenciales SQL en escritorio.
  - El directorio administrativo (`PatientsPage`) **solo** muestra campos administrativos (`birth_date`, etapa etaria, tutor legal en `contact_people`) — **cero datos clínicos**.
  - Los registros `is_adolescent_confidential` quedan excluidos de entregables a padres (`parent_guidance`, `VAC`), búsqueda administrativa, Hub y SQLite de asistentes (vía redacción/tombstone de `sync`).
  - Gobernanza visual obligatoria: solo tema claro, Montserrat/Mulish, Phosphor Icons, `tabular-nums`, sin comunicar significado clínico solo por color, y default explícito `"No examinado"` en examen físico (`R17`).

## Dependency Order

```text
T01 (Contrato API + SQLite 0033 + Rust patients/sync VE)
  └──► T02 (SQLite 0034 + Rust clinical_records/clinical_documents/sync + tombstone LOPNNA)
         ├──► T03 (UI de Pacientes Pediátrica: Editor, Directorio y Ficha Admin)
         └──► T04 (Cabecera/Resumen Pediátrico + flujo unificado de "Registrar atención")
                └──► C01 (Revisión UI Pacientes, Cabecera, Resumen y punto único de entrada)
                       ├──► T05 (Curvas visuales OMS/Fenton PMA + 4 mediciones + PA/PAM <3a)
                       ├──► T06 (Consulta dual Niño Sano/Morbilidad + lote + HPI al crear)
                       └──► T07 (Perinatal Día 0 opt-in, antecedentes, alergias/OTC y Examen Físico)
                              └──► C02 (Revisión curvas, consulta dual, perinatal y examen físico)
                                     ├──► T08 (Vacunas VE PAI/SVPP + dosis rápida + Carné VAC)
                                     ├──► T09 (Hitos VPCD, calc peso/mg/kg/dosis, plantillas GUI)
                                     └──► T10 (Adolescencia: Tanner I–V, HEADSSS y candado LOPNNA)
                                            └──► T11 (Pruebas UI/Rust, desactivación y sync confidencial)
                                                   └──► T12 (4 escenarios VE, docs y quality gate)
                                                          └──► C03 (Aceptación final Escritorio)
```

## Task List

### Phase 1: Contrato, Base Rust/SQLite y UI Pediátrica de Pacientes y Cabecera Clínica
- [x] T01: Importar paquete oficial `api-v1`, actualizar `sync::contract_tests` y añadir migración SQLite `0033` + Rust `patients`/`sync` (`school_id`, `birth_certificate`, `home_address`, `medical_record_number` nullable offline)
- [x] T02: Añadir migración SQLite `0034` + Rust `clinical_records`/`clinical_documents`/`sync` (perinatal, antecedentes VE, alergias/OTC, consulta dual, examen físico, adolescencia, `VAC`, `dose_basis_mode` y tombstone confidencial para asistentes)
- [x] T03: Transformar la UI de Pacientes cuando `pediatrics` está activo (`PatientEditorPage.tsx`, `PatientsPage.tsx`, `PatientRecordPage.tsx`) con representante legal LOPNNA `<18` años, edad exacta, etapa etaria, Cédula Escolar/Partida, domicilio y N° de expediente (*"Pendiente de sincronizar"* si offline)
- [x] T04: Transformar cabecera y resumen clínico cuando `pediatrics` está activo (`ClinicalRecordHeader.tsx`, `ClinicalOverviewPanel.tsx`) unificando *"Registrar atención"* hacia el flujo pediátrico dual y actualizando `findPediatricEncounters` (nuevo `encounterKind` + lectura legacy `PEDIATRIC_MARKER`)

### C01: Revisión de UI Pediátrica de Pacientes, Cabecera, Resumen y Punto Único de Entrada
- [x] Transformación de UI activa vs. desactivada, cero fugas clínicas en directorio administrativo, punto único de entrada a consulta pediátrica y auditoría `DESIGN.md` / Laws of UX / Modern Web Guidance aprobadas por el usuario (2026-12-21)

### Phase 2: Curvas OMS/Fenton PMA Visuales, Consulta Pediátrica Dual y Examen Físico
- [x] T05: Implementar bandas muestreadas OMS 2006/2007 y curvas prematuros Fenton/INTERGROWTH-21st PMA (`27–64w` / `189–448d`, solo Peso/Longitud/PC) en `who_lms.rs` y SVG de `ClinicalGrowthPanel.tsx` + 4 mediciones complementarias + PA/PAM `<3a` y umbral de hipotensión en `ClinicalPediatricVitalsPanel.tsx`
- [x] T06: Reemplazar el flujo heredado `ClinicalPediatricVisitModal.tsx` (retirando `PEDIATRIC_MARKER` para nuevas capturas) por consulta dual **Niño Sano / Morbilidad** con selector real de tutor/informante, captura en lote de somatometría/vitales, SOAP completo con SOCRATES/ICE opcionales y `historyPresentIllness` visible al crear en `ClinicalEditorEncounterFields.tsx`
- [x] T07: Implementar Historia Perinatal completa con opción Día 0 (crear mediciones opt-in sin duplicación automática), antecedentes pediátricos tipados, severidad de alergias, categoría OTC/herbal y `ClinicalPediatricPhysicalExamPanel.tsx` con default `"No examinado"`

### C02: Revisión de Curvas Visuales, Consulta Dual, Perinatal y Examen Físico
- [ ] Paridad offline/API de PMA/OMS/bandas, flujo real de consulta dual sin `PEDIATRIC_MARKER`, opt-in Día 0 y auditoría UI/a11y aprobadas por el usuario

### Phase 3: Vacunas VE (PAI/SVPP), Hitos Niño Sano, Adolescencia LOPNNA y Verificación
- [ ] T08: Actualizar `immunization_rules.rs` a paridad `ve_pai_svpp` (`polio`/`dtap_hib` separados, `meningococcal`, Influenza móvil 12m `<9a`, PAI/SVPP), añadir acción rápida *"Registrar dosis"* en `ClinicalImmunizationSchedulePanel.tsx` y flujo imprimible de **Carné / Certificado de Vacunación (`VAC`)** en `ClinicalDocumentsSection.tsx`
- [ ] T09: Añadir checklist interactivo de hitos VPCD, calendario longitudinal y funciones ejecutivas (`0–9a`) vinculados a `encounterId` en `ClinicalPediatricDevelopmentPanel.tsx`; precargar último peso + aviso de vigencia + `mg/kg/dosis` en `ClinicalPediatricDosingCalcFieldset.tsx`; y añadir plantillas por edad en `ClinicalParentGuidanceEditorModal.tsx` (incl. pirámide de actividad física `6–9a`)
- [ ] T10: Implementar UI de Medicina del Adolescente (`adolescent_medicine`): **Tanner (I–V)**, hitos gineco-obstétricos, **HEADSSS** y toggle ortogonal `isAdolescentConfidential` con candado visual y aviso LOPNNA
- [ ] T11: Añadir/actualizar pruebas automatizadas (`tests/ui/clinical-pediatrics.test.mjs`, `tests/ui/patients-directory.test.mjs`, pruebas Rust de desactivación modular, offline/reinicio/Outbox y tombstone confidencial en asistentes)
- [ ] T12: Ejecutar los 4 escenarios cronometrados venezolanos, actualizar `docs/technical/components/` y pasar compuerta completa (`pnpm build`, `pnpm test:ui`, `cargo test --workspace --locked` MSVC, `git diff --check`)

### C03: Revisión final Escritorio
- [ ] Evidencia completa de Fases 1–3 en Windows, auditoría visual/accesibilidad y 4 escenarios venezolanos aceptados por el usuario

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Cambios locales previos sin commitear en `PatientEditorPage.tsx`, `record-helpers.ts` y `docs/contracts/api-v1/` | High | Revisar `git status` antes de editar en `T01`–`T03` e integrar sin revertir ni pisar trabajo previo ajeno. |
| Filtrar datos clínicos en `PatientsPage` al adaptar el directorio a Pediatría | High | Mostrar únicamente campos administrativos (`birthDate`, etapa etaria, tutor en `contact_people`); nunca leer ni mostrar diagnósticos, peso o notas en el directorio. |
| Romper flujos de cuentas generales u odontológicas al adaptar la UI de pacientes | High | Condicionar toda adaptación a `isPediatricsModuleEnabled(enabledSpecialtyModules)` y verificar la reversión limpia en `T11`. |
| Copia residual de notas confidenciales adolescentes en SQLite local de asistentes | High | `T02` y `T11` implementan y prueban el procesamiento del tombstone/redacción enviado por `nightingale-api` en `sync` delta. |
| Sobrecarga visual en las curvas SVG OMS/Fenton con múltiples líneas `P3`–`P97` | Medium | Usar trazos diferenciados por patrón/grosor + leyenda accesible + tabla HTML con `tabular-nums` (nunca depender solo del color). |
| Perder visibilidad de controles pediátricos históricos con `PEDIATRIC_MARKER` | Medium | `T04` actualiza `findPediatricEncounters` para leer tanto `encounterKind` nuevo como `PEDIATRIC_MARKER` histórico; `T06` deja de escribir el marcador. |
| Restricción de licencia en tablas LMS Fenton | High | Seguir exactamente la decisión y manifiesto SHA-256 exportados desde `nightingale-api/C01` (Fenton o INTERGROWTH-21st Preterm). |

## Open Questions

- Ninguna propia del escritorio: depende del cierre de `D48`–`D52` en `nightingale-api/tasks/P-20261221-01-pediatrics-ve-clinical-record-api` (`C01`) y de la exportación oficial del contrato en `C04`.

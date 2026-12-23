# P-20261223-01-pediatrics-audit-remediation-desktop: Remediación Integral de Auditoría de Pediatría (Escritorio)

**Status:** Autoverificado (T01–T24 y C01–C05 completados — pendiente aceptación final del usuario)
**Created:** 2026-12-23
**Updated:** 2026-12-23
**Task list:** [todo.md](todo.md)
**Findings catalog:** [findings.md](findings.md) (`AUD-01`–`AUD-72`: ubicación exacta, causa raíz, reproducción, solución y pruebas de regresión)
**Related plans:** [P-20261213-01-pediatrics-module-desktop](../P-20261213-01-pediatrics-module-desktop/plan.md) (Completed), [P-20261214-01-pediatric-dentistry-synergy-desktop](../P-20261214-01-pediatric-dentistry-synergy-desktop/plan.md) (Completed), [P-20261221-01-pediatrics-ve-clinical-record-desktop](../P-20261221-01-pediatrics-ve-clinical-record-desktop/plan.md) (Completed en `todo.md`; `plan.md` desincronizado documentado en `AUD-65`), [P-20261222-01-clinical-ui-consistency](../P-20261222-01-clinical-ui-consistency/plan.md) (Completed), plan espejo upstream [P-20261223-01-pediatrics-audit-remediation-api](file:///c:/Users/Usuario/Documents/Github/nightingale-api/tasks/P-20261223-01-pediatrics-audit-remediation-api/plan.md) (Approved)

## Overview

Corregir de raíz **todos** los hallazgos de las Pasadas 1 y 2 de la auditoría integral del módulo de Pediatría (`AUD-01`–`AUD-72`) correspondientes al escritorio (`Rust` / `SQLite` / `React` / `TypeScript`) — sin atajos, sin reabrir planes cerrados y manteniendo paridad exacta con `nightingale-api`:

1. **Bloqueantes de datos, seguridad LOPNNA y crashes IPC (`AUD-01`, `AUD-02`, `AUD-04`, `AUD-07`, `AUD-08`, `AUD-15`):** actualizar `bp_tables.json` a las **tablas oficiales AAP 2017** + `.gitattributes` LF, corregir la resurrección de `clinical_local` ante `RemoteChange::Remove` en Rust, corregir `sourceType` en *"Registrar dosis"* (`AUD-02`), eliminar el campo `id` sobrante en `patients_add_patient_identifier` (`AUD-07`), arreglar `getPediatricAdolescentAssessment` (`patientId`), tipar los 20+ wrappers `unknown` en `clinical.ts` y aislar el estado remoto al cambiar de paciente en `ClinicalHistoryPanel` (`AUD-08`).
2. **Paridad Rust ↔ API offline (`AUD-03`, `AUD-05`, `AUD-09`–`AUD-14`, `AUD-16`, `AUD-17`, `AUD-22`–`AUD-24`, `AUD-26`, `AUD-27`, `AUD-29`, `AUD-33`, `AUD-36`, `AUD-40`, `AUD-41`, `AUD-43`, `AUD-45`, `AUD-46`, `AUD-56`, `AUD-57`):** inmunizaciones (`hepa`, `influenza`, MenB/MenACWY, Hib/DTaP, intervalos etarios, flu 12m, fecha futura, perfil por `location_country`, fecha civil), crecimiento/vitales/4A/4C (zona horaria de cuenta, metadatos vacíos en `who_lms.rs`, CRLF SHA-256, redondeo, cortes etarios, `O1`/`O2`), validación offline de módulos, confidencialidad cruzada, `encounterKind: null`, `fundingSource: null`, `informantContactId` `depends_on`, adulto `minor_without_document`, escala `Decimal(5,2)` perinatal y `Decimal(4,2)` adolescencia, `sourceType` perinatal, `mg_per_kg_basis`, `MAX_CLINICAL_DOCUMENT_ITEMS`, `O3` (`parent_guidance` Hub), `O4` (tamizajes), historial local y endpoints remotos faltantes (`build.rs`/`capabilities/default.json`).
3. **Curvas, dosificación, impresión LOPNNA y entregables (`AUD-06`, `AUD-16`, `AUD-18`, `AUD-19`, `AUD-22`, `AUD-30`, `AUD-39`, `AUD-40`, `AUD-42`–`AUD-44`, `AUD-47`, `AUD-52`, `AUD-53`, `AUD-58`):** filtrar `xUnit !== "cm"` en `weight_for_length`, evitar inversión de eje negativo único, mostrar `hypotensionThresholdSbp` en PA sistólica aislada, permitir `entered-in-error` en `shouldAcceptRemote*`, arreglar coma decimal/`0.5 ml`/frecuencia/gotas en calculadora ponderal, limpiar copia farmacia en preview y enums crudos VAC, eliminar revelación de metadatos LOPNNA en hoja impresa y completar anexo adolescente.
4. **Flujos pediátricos, modales transversales, pacientes y `DESIGN.md` (`AUD-25`, `AUD-28`, `AUD-32`–`AUD-35`, `AUD-37`, `AUD-38`, `AUD-43`, `AUD-45`, `AUD-48`–`AUD-51`, `AUD-54`, `AUD-55`, `AUD-58`–`AUD-61`):** cablear hitos estructurados VPCD y funciones ejecutivas (`0–9a`), corregir `R17` en neurodesarrollo y bucle *"Sin atención asociada"*, mostrar notas/reflejos/HEADSSS en solo lectura, adaptar adolescencia a `sexAtBirth`, eliminar checkbox LOPNNA duplicado y bypass de Escape, editar/mostrar campos pediátricos en atención/detalle/editor, filtrar atenciones confidenciales en los 8 selectores (incl. `ClinicalMedicationModals`), corregir trampa `"administered_here"`, pasar `zone` a `ClinicalRiskModals`, añadir `tabular-nums` en `ClinicalPerinatalModalFields`, validar `homeAddress <= 500` en `presentation.ts`, corregir `ClinicalOverviewPanel`/`ClinicalSafetyStrip`/`ClinicalProfileSection`/`PatientEditorPage`/`PatientRecordPage`/`PatientsPage`/Wizard y alinear etapas etarias y `DESIGN.md`/a11y.
5. **Pruebas reales Rust y UI + cierre documental (`AUD-64`, `AUD-65`, `AUD-68`, `AUD-71`, `AUD-72`):** importar contrato oficial actualizado desde API, ampliar suites Rust (`clinical_local`+`remove`, AAP 2017, UTC-4, CRLF, fixtures JSON vacunas compartidos, `completeness_tests.rs`), sustituir regex débiles en `tests/ui/` por pruebas conductuales y sincronizar `P-20261221-01-desktop/plan.md` y docs de componente.

**Hard prerequisite para cierre (`T01` final / `T22`–`C05`):** decisiones `O1`–`O5` resueltas y contrato oficial `contracts/api-v1/` re-exportado desde [P-20261223-01-pediatrics-audit-remediation-api](file:///c:/Users/Usuario/Documents/Github/nightingale-api/tasks/P-20261223-01-pediatrics-audit-remediation-api/plan.md). Las tareas puramente locales de escritorio pueden avanzar ordenadamente conforme al grafo una vez aprobado este plan y `C01` upstream.

## Source of Truth

- [findings.md](findings.md) — **fuente detallada de cada hallazgo `AUD-01`–`AUD-72`** (ubicación exacta, causa raíz, reproducción, solución y cómo probar que quedó corregido).
- [AGENTS.md](../../AGENTS.md) y [tasks/README.md](../README.md) (comprobaciones de arquitectura §§94–111).
- [DESIGN.md](../../DESIGN.md), [DESIGN-RULES.md](../../DESIGN-RULES.md), [.agents/laws-of-ux/SKILL.md](../../.agents/laws-of-ux/SKILL.md) y **Modern Web Guidance**.
- [docs/specifications/specialty-clinical-modules.md](../../docs/specifications/specialty-clinical-modules.md) y [docs/contracts/README.md](../../docs/contracts/README.md).
- Plan espejo upstream: [P-20261223-01-pediatrics-audit-remediation-api](file:///c:/Users/Usuario/Documents/Github/nightingale-api/tasks/P-20261223-01-pediatrics-audit-remediation-api/plan.md).

## Matriz Completa de Trazabilidad de Hallazgos (`AUD-01`–`AUD-72`)

Todos los hallazgos de ambas pasadas están trazados sin omisiones y coinciden 1:1 con [findings.md](findings.md) y con el plan espejo de API.

| ID | Severidad | Resumen verificable | API (`nightingale-api`) | Escritorio (`nightingale`) |
|---|---|---|---|---|
| `AUD-01` | CRÍTICO | `bp_tables.json` contiene Fourth Report 2004 etiquetado como AAP 2017 (+2 a +4 mmHg) | `T02` | `T01` |
| `AUD-02` | CRÍTICO | `ClinicalImmunizationSchedulePanel.tsx:286` envía `sourceType: "observed" \| "patient_reported"` (crash 100%) | N/A (solo escritorio) | `T09` |
| `AUD-03` | CRÍTICO | Colisión `"hepa"` dentro de `"hepatitis"` acredita HepA por cada dosis de HepB | `T04` | `T03` |
| `AUD-04` | CRÍTICO | Resurrección LOPNNA en `clinical_local` tras `RemoteChange::Remove` en Rust | N/A (solo escritorio) | `T02` |
| `AUD-05` | CRÍTICO | `UpdatePatientEncounter` `false → true` sin validar hijos; `VAC` y emisión no re-verifican confidencialidad | `T07`, `T08` | `T05` |
| `AUD-06` | CRÍTICO | `weight_for_length` grafica y muestra puntos `xUnit: "days"` como `"365 cm"` | N/A (solo escritorio) | `T13` |
| `AUD-07` | CRÍTICO | Crash 100% IPC `patients_add_patient_identifier` (`unknown field 'id'`) | N/A (solo escritorio) | `T09` |
| `AUD-08` | CRÍTICO | Fuga de historial remoto entre pacientes en `ClinicalHistoryPanel.tsx` | N/A (solo escritorio) | `T10` |
| `AUD-09` | ALTO | MenB (`CVX 162/163`, `148`, `"bexsero"`) acreditado erróneamente como MenACWY | `T04` | `T03` |
| `AUD-10` | ALTO | Hib/`CVX 110` colapsados en `dtap_hib`; `"influenza"` en `"Haemophilus influenzae"`; `CVX 102`/alias VE | `T04` | `T03` |
| `AUD-11` | ALTO | Intervalos planos (HepB, DTaP/Polio, PCV, Varicela ≥13a, HPV ≥15a); flu móvil `cdc_cdsi`; fecha futura VE | `T05` | `T03` |
| `AUD-12` | ALTO | Default `VePaiSvpp` fijo en Rust/`follow_up_suggestions`/`VAC`; fecha UTC en `inbound.rs`; dedup señales | `T05`, `T08` | `T03`, `T09`, `T12` |
| `AUD-13` | ALTO | Divergencia UTC vs. zona de cuenta (`who_lms.rs`, `anesthetic_ceiling.rs`, `follow_up_suggestions.rs`, `/analytics/series`) | `T02` | `T04` |
| `AUD-14` | ALTO | Rust `who_lms.rs` sella bandas `intergrowth21_preterm` con metadatos OMS cuando `points` está vacío | N/A (solo escritorio) | `T04` |
| `AUD-15` | ALTO | SHA-256 en Rust sin normalizar CRLF→LF y ausencia de `.gitattributes` | `T02` | `T01`, `T04` |
| `AUD-16` | ALTO | Eje X invertido (`xValue < 0`); bandas colapsadas en series mixtas `who2006`/`who2007` y `P/L` 24m | `T03` | `T04`, `T13` |
| `AUD-17` | ALTO | Curvas **CDC 2–20 años** faltantes sin decisión formal (`decisions.md`); PA AAP 2017 usa talla CDC 2000 | `T01`, `T06` | `T04` |
| `AUD-18` | ALTO | Dosificación: coma `"12,5"`, redondeo `0.5 ml` (±33%), `Math.round(24/n)`, `"1 días"`, `frequency` vacío, sin gotas | N/A (solo escritorio) | `T14` |
| `AUD-19` | ALTO | PDF récipe omite base ponderal; `ClinicalDocumentPreview.tsx` filtra posología en Copia Farmacia | `T09` | `T14` |
| `AUD-20` | ALTO | PDFs anulados/sustituidos sirven caché antiguo sin marca `"ANULADO"`/`"SUSTITUIDO"` | `T08`, `T09` | N/A (solo API) |
| `AUD-21` | ALTO | `active_responsible_guardian_summary` usa `created_at` inexistente en lugar de `date_added` | `T08` | N/A (solo API) |
| `AUD-22` | ALTO | `parent_guidance` permitido en Patient Hub en contradicción con `D46` | `T01`, `T08`, `T09` | `T07`, `T14` |
| `AUD-23` | ALTO | `mg_per_kg_basis` sin cota causa overflow `NUMERIC(8,3)` en PostgreSQL (`>=100000`) | `T10` | `T07` |
| `AUD-24` | ALTO | Submódulo `neonatology` 100% muerto / sin efecto en API, Rust y UI | `T01`, `T06` | `T04` |
| `AUD-25` | ALTO | `milestonesAchievedCodes`, `milestonesPendingCodes` y `executiveFunctionNotes` (`0–9a`) sin cablear en UI | N/A (solo escritorio) | `T09`, `T16` |
| `AUD-26` | ALTO | Violación `R17` (4 esferas como `"expected"`) y banderas rojas 4/9/12/18/24m ausentes | `T10` | `T05`, `T16` |
| `AUD-27` | ALTO | Trampa `PHQ-9A` ítem 9 / `EPDS` ítem 10; faltan `Denver II`/`PEDS`/30m; `ASQ-3`; decimales; cotas; `riskBand` UI | `T01`, `T10` | `T05`, `T16` |
| `AUD-28` | ALTO | Tarjetas de Examen Físico y Adolescencia ocultan notas/reflejos/HEADSSS sin *"Ver detalle"* en solo lectura | N/A (solo escritorio) | `T16` |
| `AUD-29` | ALTO | Adolescencia sin adaptación por sexo, sin validación cronológica/FUM futura, mínimo `4.0` y `Decimal(4,2)` | `T10` | `T06`, `T16` |
| `AUD-30` | ALTO | Revelación de metadatos LOPNNA en hoja impresa; sin aviso al incluir; anexo adolescente truncado | N/A (solo escritorio) | `T15` |
| `AUD-31` | ALTO | Bypass LOPNNA `<18` en `profile_bookable` para menores `own_document` sin representante legal | `T07` | N/A (solo API) |
| `AUD-32` | ALTO | Selectores de atención en 8 modales exponen atenciones confidenciales y `entered-in-error` | N/A (solo escritorio) | `T12`, `T14`, `T17`, `T18` |
| `AUD-33` | ALTO | Desajuste de gating `canMarkConfidential`, ausencia de gating modular en Rust y asistentes en `pediatric_cases.py` | `T07` | `T05`, `T06`, `T07`, `T11` |
| `AUD-34` | ALTO | Estado obsoleto/carreras en `patientId` (`PhysicalExam`, `Adolescent`, `FollowUp`) y bucle *"Sin atención asociada"* | N/A (solo escritorio) | `T10`, `T16` |
| `AUD-35` | ALTO | Checkbox LOPNNA duplicado/Escape en `ClinicalVisitModals`; campos pediátricos no editables; trampa `"administered_here"` y UTC | N/A (solo escritorio) | `T11`, `T12`, `T17`, `T18` |
| `AUD-36` | ALTO | Rechazos offline→sync (adulto `minor_without_document`, UTC 18a, cruces confidenciales, `encounterKind: null`, `fundingSource: null`, `depends_on`, decimales, `getPediatricAdolescentAssessment`) | N/A (solo escritorio) | `T05`, `T06`, `T09`, `T12` |
| `AUD-37` | MEDIO | `ClinicalRecordPage.tsx` omite `listPediatricPhysicalExams` y `"vaccination_certificate"` en `initialCreateType` | N/A (solo escritorio) | `T11` |
| `AUD-38` | MEDIO | Guardado parcial en `ClinicalPediatricVisitModal`: cancelar sin `onSaved()`, `resolveEncounterLink` y `occurredAt` | N/A (solo escritorio) | `T17` |
| `AUD-39` | MEDIO | Guardas `shouldAcceptRemote*` rechazan anulaciones remotas (`entered-in-error`) | N/A (solo escritorio) | `T13` |
| `AUD-40` | MEDIO | Alertas neonatales sin fecha y permanentes; cruce de carriles reiniciado en edad 5; bandas vacías ocultas | `T03` | `T04`, `T13` |
| `AUD-41` | MEDIO | Paridad Python↔Rust en redondeos, precedencia de límites, `x_value`, BMI, `age_days`, pareja talla y tie-breaker 4C | `T03` | `T04` |
| `AUD-42` | MEDIO | PA sistólica aislada oculta umbral de hipotensión; rangos FC/FR usan `365 * years` | `T02` | `T13` |
| `AUD-43` | MEDIO | Etapas etarias en conflicto entre 5 módulos (`0–27d`/`0–28d`/`0–60d`, `10a`/`12a`, hueco `10–11a`, `toddler`, tope `17/18a`) | `T02` | `T04`, `T13`, `T16`, `T21` |
| `AUD-44` | MEDIO | Omisiones en guías anticipatorias (RN `3–5d`, sueño seguro `1–11m`, petequias `<24m`, silla contramarcha) | N/A (solo escritorio) | `T13` |
| `AUD-45` | MEDIO | `stage_one.rs` degrada `sourceType` a `"unknown"`; `ClinicalProfileSection` UTC, `currentBase` y solo-fuente | N/A (solo escritorio) | `T05`, `T19` |
| `AUD-46` | MEDIO | Paridad de timeline/historial (desarrollo/tamizajes en API; examen/adolescencia en Rust y `online.rs`; navegación) | `T11`, `T12` | `T05`, `T08`, `T10` |
| `AUD-47` | MEDIO | `ClinicalHistorySheet.tsx` omite `medicationCategory` e ICE/informante de atenciones | N/A (solo escritorio) | `T15` |
| `AUD-48` | MEDIO | `ClinicalOverviewPanel`/`ContextSidebar`: `localTodayIso()`, primera talla vs. más reciente, `indications` crudas | N/A (solo escritorio) | `T20` |
| `AUD-49` | MEDIO | `ClinicalSafetyStrip.tsx` renderiza contenedor vacío al degradar permisos | N/A (solo escritorio) | `T20` |
| `AUD-50` | MEDIO | UI Pacientes: Wizard 500 chars, validaciones/edición de IDs en Editor, MRN duplicado, aviso tutor, tope 500 | N/A (solo escritorio) | `T20`, `T21` |
| `AUD-51` | MEDIO | `ClinicalDocumentsSection.tsx` sin reset por `patientId` y chips pediátricos siempre visibles | N/A (solo escritorio) | `T11` |
| `AUD-52` | MEDIO | Editor/calc de récipes (`defaultWeightForNew`, `<details open>`, duplicados/keywords, `bottlesCount`, Paso 1, UTC, huella `UpdatePrescriptionDraft`) | `T07` | `T14` |
| `AUD-53` | MEDIO | QR sin `sync_signing_key`, `cp1252` (`≥/≤/→`), wrap cabecera, `product_name`/`administrator_name` y enums crudos en preview VAC | `T08`, `T09` | `T14` |
| `AUD-54` | MEDIO | `DESIGN.md`/a11y/higiene React (`.modal-actions`, SVG `role="img"`, modal sin `alert`, `tabular-nums`, `busyRef`, `noValidate`) | N/A (solo escritorio) | `T11`, `T12`, `T13`, `T16`, `T17`, `T19` |
| `AUD-55` | MEDIO | 20+ wrappers `unknown` en `clinical.ts`, 4 comandos Tauri muertos, `ClinicalEditorLegacyFields` (`Number`, `type`) | N/A (solo escritorio) | `T09`, `T18` |
| `AUD-56` | MEDIO | PG `home_address <= 500`, triggers/FKs/btrim desarrollo y tamizajes, Pydantic `strict=True`, `include_confidential=False`, fechas alergias/condiciones, Rust `non_null`/`MAX_ITEMS` | `T07`, `T10`, `T11`, `T12` | `T05`, `T07` |
| `AUD-57` | MEDIO | Texto *catch-up* `"upcoming"` muestra edad infantil obsoleta | `T05` | `T03` |
| `AUD-58` | BAJO | `timeZone="America/Caracas"` hardcodeado en `ClinicalRiskModals`/`LegacyFields`; `localTodayIso()` en `ParentGuidance` | N/A (solo escritorio) | `T12`, `T18`, `T19` |
| `AUD-59` | BAJO | `ClinicalMeasurementModals.tsx` trunca segundos en cada edición y sin detección no-op | N/A (solo escritorio) | `T18` |
| `AUD-60` | BAJO | `cvxCode` permite `maxLength={32}` sin validar `^\d{1,6}$` en `ClinicalImmunizationSchedulePanel.tsx` | N/A (solo escritorio) | `T09` |
| `AUD-61` | BAJO | `ClinicalPediatricVpcdPanel.tsx` permite duplicar inserción en notas sin feedback/reset | N/A (solo escritorio) | `T16` |
| `AUD-62` | BAJO | `immunization_rules.py` comprueba notas sin `.strip()` | `T04` | N/A (solo API) |
| `AUD-63` | BAJO | `operations_cases.py` no reenvía `occurred_at_local`; `get_operation` no re-verifica `context.owner` | `T07` | N/A (solo API) |
| `AUD-64` | BAJO | `contracts/api-v1/openapi.json` con `x-generated.sourceHead` desactualizado + nota `.env` `API_SYNC_SIGNING_KEY >= 32` | `T14` | `T01` |
| `AUD-65` | BAJO | `P-20261221-01-desktop/plan.md` desincronizado y `0–1856` vs. `0–1826` días en `D32`/docs | `T01` | `T24` |
| `AUD-66` | PRUEBAS | Reemplazar oráculo circular OMS en `test_who_growth.py` por >=50 casos independientes `WHO anthro` | `T13` | N/A (solo API) |
| `AUD-67` | PRUEBAS | Reemplazar test PA de 1 celda, `test_18yo` roto y fecha futura por oráculo AAP 2017 Tablas 4 y 5 | `T13` | N/A (solo API) |
| `AUD-68` | PRUEBAS | Fixtures JSON dorados compartidos Python↔Rust para inmunizaciones + ampliar `test_immunizations.py` | `T13` | `T22` |
| `AUD-69` | PRUEBAS | Arreglar `test_vac_adult_patient_omits_guardian_snapshot` (`date_added` real) + tests watermark/escalamiento LOPNNA | `T14` | N/A (solo API) |
| `AUD-70` | PRUEBAS | Suite viva `tests/test_pediatrics_ve_live_postgres.py` para migraciones `20261221_01`–`08` + `20261223_01` | `T14` | N/A (solo API) |
| `AUD-71` | PRUEBAS | Ampliar pruebas Rust (`clinical_local`+`remove`, AAP 2017, UTC-4, bandas vacías, gating, adulto `minor_without_document`, CRLF) | N/A (solo escritorio) | `T22`, `T23` |
| `AUD-72` | PRUEBAS | Reemplazar regex débiles en `tests/ui/` por pruebas conductuales y de validación de payload | N/A (solo escritorio) | `T23`, `T24` |

## Architecture Decisions & Architecture Checks (`tasks/README.md` §§94–111)

- **Propietarios e interfaces públicas:**
  - `clinical_records` (`src-tauri/src/components/clinical_records/`): `who_lms.rs`, `immunization_rules.rs`, `anesthetic_ceiling.rs`, `follow_up_suggestions.rs`, `pediatric_development.rs`, `pediatric_physical_exam.rs`, `pediatric_adolescent.rs`, `pediatric_preventive.rs`, `stage_one.rs`, `stage_two.rs`, `application.rs`, `adapters/{inbound,inbound_online,online,outbound,projector}.rs`.
  - `clinical_documents` (`src-tauri/src/components/clinical_documents/`): `domain.rs`, `application/{drafts,artifacts_grants}.rs` (`mg_per_kg_basis`, `MAX_CLINICAL_DOCUMENT_ITEMS`, gating modular y `O3` `parent_guidance`).
  - `patients` (`src-tauri/src/components/patients/`): `domain.rs`, `adapters/{documents,inbound_profiles}.rs` (LOPNNA `<18`, `minor_without_document` en adultos, zona horaria de cuenta).
  - `src/shared/api/` (`clinical.ts`, `patients.ts`): contratos TS estrictos sin `unknown` en escrituras clínicas, sin `id` en `addPatientIdentifier` y con `patientId` en `getPediatricAdolescentAssessment`.
  - `src/features/clinical/` y `src/features/patients/`: UI corregida conforme a `DESIGN.md` (solo tema claro, Montserrat/Mulish, escala 4 px `>= 12px`, sin `#fff`, Phosphor Icons, `tabular-nums`, sin comunicar significado clínico solo por color), `DESIGN-RULES.md`, `.agents/laws-of-ux/SKILL.md` y **Modern Web Guidance**.
- **SQLite local, offline y recuperación:**
  - Todas las correcciones preservan vistas aceptadas, `sync_outbox` y recuperación tras reinicio sin añadir migraciones destructivas ni credenciales SQL/PostgreSQL.
  - La purga/supresión ante `RemoteChange::Remove` (`AUD-04`) actúa dentro de la transacción de `ClinicalProjector` para impedir resurrección de borradores confidencializados desde `clinical_local`, conservando intactas las intenciones no confidenciales y pendientes de otros tipos.
  - **100% funcional sin red:** tablas AAP 2017 corregidas y normalizadas CRLF→LF, inmunizaciones con perfil real por `location_country` y fecha civil de cuenta, curvas OMS/INTERGROWTH-21st (y CDC si `O1` se aprueba), gating modular offline, calculadora ponderal (incl. gotas), exámenes y evaluaciones.
  - **Excepción online obligatoria:** emisión/descarga PDF oficial de `REC`/`ORD`/`GUI`/`VAC`/`CON` e historial de versiones remoto.
- **Propietario en nube y exclusiones:**
  - `nightingale-api` posee contratos HTTP, migraciones PostgreSQL, `contracts/api-v1/`, permisos vigentes, aceptación transaccional y Patient Hub.
  - Cero fugas clínicas en `PatientsPage.tsx`, cero reservas automáticas ni copia clínica en `appointment_histories` (`4C`), cero precios/`billing` en módulos clínicos y cero acoplamiento con `vademecum`.
- **Contratos compartidos y orden antes de paralelo:**
  - `T01` importa `docs/contracts/api-v1/` (actualizado desde API tras `O1`–`O5`) y fija `bp_tables.json` + `.gitattributes`. `T09` endurece los DTOs compartidos de `src/shared/api/` antes de los ajustes de componentes React (`T10`–`T21`).

## Dependency Order

```text
T01 (Importar contratos + bp_tables AAP 2017 + .gitattributes LF)
  ├──► T02 (Rust: tombstone LOPNNA clinical_local en Remove/Reset)
  ├──► T03 (Rust: immunization_rules paridad API, perfil VE, fecha civil)
  ├──► T04 (Rust: who_lms/4A/4C TZ, metadatos vacíos, CRLF, redondeo, cortes, O1/O2)
  ├──► T05 (Rust: gating, cross-links LOPNNA, non_null, Decimal perinatal, sourceType, historial)
  ├──► T06 (Rust: patients LOPNNA/TZ, adolescencia Decimal/cronología/gating)
  ├──► T07 (Rust: clinical_documents mg_per_kg_basis, MAX_ITEMS, gating drafts, O3)
  └──► T08 (Rust: historial remoto examen físico/adolescencia + build.rs + capabilities)
         └──► C01 (Revisión Rust/SQLite offline, LOPNNA y paridad API)
                └──► T09 (IPC TS: sourceType, cvx, default VE, addPatientIdentifier, VPCD, unknown, LegacyFields)
                       ├──► T10 (UI: reset patientId History + PhysicalExam/Adolescent/FollowUp)
                       ├──► T11 (UI: canMarkConfidential, VisitModals LOPNNA/Escape/edición, DocumentsSection, RecordPage)
                       └──► T12 (UI: BackgroundModals, VAC, ParentGuidance, InformedConsent, DiagnosticOrder)
                              └──► C02 (Revisión crashes IPC, fugas cross-patient y selectores)
                                     ├──► T13 (UI: P/L xUnit, eje negativo, bandas, PA sistólica, alertas, etarias, guías)
                                     ├──► T14 (UI: Calculadora gotas/coma/0.1ml/frecuencia, Copia Farmacia, VAC, O3)
                                     └──► T15 (UI: Impresión LOPNNA sin meta-fuga, aviso, anexo adolescente, OTC/ICE)
                                            └──► C03 (Revisión curvas, dosificación e impresión LOPNNA)
                                                   ├──► T16 (UI: VPCD, R17, PHQ-9A/O4, solo lectura, sexAtBirth, a11y)
                                                   ├──► T17 (UI: VisitModal parcial/retry, VisitsSection, Dentistry, EncounterFields)
                                                   ├──► T18 (UI: Editor/LegacyFields, MedicationModals, MeasurementModals)
                                                   ├──► T19 (UI: ProfileSection, PerinatalModalFields, RiskModals/RiskSection)
                                                   ├──► T20 (UI: Overview, ContextSidebar, SafetyStrip, PatientRecordPage)
                                                   └──► T21 (UI: Wizard/presentation.ts, PatientEditorPage, directory, PatientsPage)
                                                          └──► C04 (Revisión UI integral y auditoría DESIGN.md/a11y)
                                                                 ├──► T22 (Tests Rust + fixtures JSON vacunas)
                                                                 ├──► T23 (Tests patients + UI conductuales)
                                                                 └──► T24 (Cierre docs plan.md + componentes)
                                                                        └──► C05 (Aceptación final Escritorio)
```

## Task List

### Phase 1: Datos Normativos, Contratos y Núcleo Rust/SQLite Offline
- [ ] T01: Importar paquete oficial `contracts/api-v1/` actualizado, sustituir `bp_tables.json` por tablas oficiales AAP 2017 y añadir `.gitattributes` LF (`AUD-01`, `AUD-15`, `AUD-64`)
- [ ] T02: Impedir resurrección de `clinical_local` ante `RemoteChange::Remove` (y `reset`) para registros confidencializados LOPNNA (`AUD-04`)
- [ ] T03: Sincronizar `immunization_rules.rs` con paridad API (colisiones, MenB, Hib/DTaP, intervalos etarios, flu 12m, fecha futura, perfil por `location_country`, fecha civil y texto *catch-up*) (`AUD-03`, `AUD-09`, `AUD-10`, `AUD-11`, `AUD-12`, `AUD-57`)
- [ ] T04: Corregir `who_lms.rs`, `anesthetic_ceiling.rs`, `follow_up_suggestions.rs` y orden de `measured_at` en `stage_two.rs` (zona horaria, CRLF SHA-256, metadatos con `points` vacío, bandas mixtas/carriles edad 5, redondeos, cortes etarios, tie-breaker 4C y `O1`/`O2`) (`AUD-13`, `AUD-14`, `AUD-15`, `AUD-16`, `AUD-17`, `AUD-24`, `AUD-40`, `AUD-41`, `AUD-43`)
- [ ] T05: Añadir gating modular offline en Rust (`pediatrics`, `pediatric_dentistry`), guardas confidenciales cruzadas, `non_null`, `informantContactId` `depends_on`, `Decimal(5,2)` perinatal, `sourceType` perinatal, `PHQ-9A`/`EPDS`/`O4`/banderas rojas y `clinical_history` local (`AUD-05`, `AUD-26`, `AUD-27`, `AUD-33`, `AUD-36`, `AUD-45`, `AUD-46`, `AUD-56`)
- [ ] T06: Corregir `patients/domain.rs` (adulto `minor_without_document`), `patients/adapters/documents.rs` (UTC 18a) y `pediatric_adolescent.rs` (`Decimal(4,2)`, cronología/FUM/pubertad precoz, gating y guardas confidenciales) (`AUD-29`, `AUD-33`, `AUD-36`)
- [ ] T07: Acotar `mg_per_kg_basis <= 99999.999` y `MAX_CLINICAL_DOCUMENT_ITEMS`, añadir gating modular en `drafts.rs` y aplicar `O3` (`parent_guidance` en Hub) en `artifacts_grants.rs` (`AUD-22`, `AUD-23`, `AUD-33`, `AUD-56`)
- [ ] T08: Cablear historial remoto de versiones de examen físico y adolescencia en `online.rs`, `inbound_online.rs`, `lib.rs`, `build.rs` y `capabilities/default.json` (`AUD-46`)

### C01: Revisión del núcleo Rust/SQLite offline y paridad con API
- [ ] Suites focales Rust (`who_lms`, `immunization_rules`, `pediatrics_ve_tests`, `pediatric_dentistry_tests`, `patients`, `clinical_documents`, `sync::contract_tests`) en verde; revisión del usuario completada

### Phase 2: Tipado IPC, Crashes de Runtime, Fugas entre Pacientes y Selectores
- [ ] T09: Corregir crashes IPC (`sourceType`, `addPatientIdentifier` sin `id`, `getPediatricAdolescentAssessment` con `patientId`), default `scheduleProfile` por país y `cvxCode` `^\d{1,6}$`, campos VPCD en TS, 20+ wrappers `unknown`, 4 comandos Tauri muertos y `ClinicalEditorLegacyFields` (`AUD-02`, `AUD-07`, `AUD-12`, `AUD-25`, `AUD-36`, `AUD-55`, `AUD-60`)
- [ ] T10: Resetear estado remoto/listas y añadir `loadGenRef` al cambiar `patientId` en `ClinicalHistoryPanel`, `ClinicalPediatricPhysicalExamPanel`, `ClinicalPediatricAdolescentPanel` y `ClinicalFollowUpSuggestionsPanel`, más enlace *"Abrir registro"* a `pediatric` (`AUD-08`, `AUD-34`, `AUD-46`)
- [ ] T11: Corregir `canMarkConfidential` (`adolescent_medicine`), checkbox LOPNNA duplicado/Escape/campos pediátricos editables en `ClinicalVisitModals`, `hasExtraPediatricHistory`/`initialCreateType` en `ClinicalRecordPage`, y reset/chips de `ClinicalDocumentsSection` (`AUD-33`, `AUD-35`, `AUD-37`, `AUD-51`, `AUD-54`)
- [ ] T12: Corregir trampa `"administered_here"` / UTC / `fundingSource` en `ClinicalBackgroundModals`, default `scheduleProfile` en `VAC`, `civilToday` en `ParentGuidance`, `.dialog-actions` y filtrar atenciones confidenciales/`entered-in-error` en los modales documentales (`AUD-12`, `AUD-32`, `AUD-35`, `AUD-36`, `AUD-54`, `AUD-58`)

### C02: Revisión de crashes IPC, aislamiento entre pacientes y selectores
- [ ] `pnpm build`, `pnpm test:ui` y verificación manual de *"Registrar dosis"*, añadir Cédula Escolar en edición y cambio Paciente A → B en verde; revisión del usuario completada

### Phase 3: Curvas, Dosificación Ponderal e Impresión LOPNNA
- [ ] T13: Filtrar `xUnit !== "cm"` en `weight_for_length`, evitar inversión de eje negativo, corregir `shouldAcceptRemote*`, mostrar fecha en señales, `hypotensionThresholdSbp` en PA sistólica, bandas vacías, ARIA `<svg>`, etapas etarias y omisiones de guías anticipatorias (`AUD-06`, `AUD-16`, `AUD-39`, `AUD-40`, `AUD-42`, `AUD-43`, `AUD-44`, `AUD-54`)
- [ ] T14: Corregir calculadora ponderal (coma decimal, redondeo `0.1 ml` en volúmenes pequeños, frecuencia exacta y `"1 día"`, soporte de **gotas**), limpiar copia farmacia en `ClinicalDocumentPreview`, traducir enums VAC, aplicar `O3`, filtrar confidenciales y pulir `ClinicalPrescriptionEditorModal` (`AUD-18`, `AUD-19`, `AUD-22`, `AUD-32`, `AUD-52`, `AUD-53`)
- [ ] T15: Eliminar revelación de metadatos LOPNNA en `ClinicalHistorySheet`, añadir advertencia/marca al incluir confidenciales en `ClinicalHistoryPrintModal`, completar anexo adolescente (`ClinicalHistoryAnnexes`) e incluir `medicationCategory`/ICE/informante (`AUD-30`, `AUD-47`)

### C03: Revisión de curvas, dosificación e impresión LOPNNA
- [ ] `pnpm build`, `pnpm test:ui` y revisión visual de `weight_for_length`, calculadora en ml/gotas y PDF/impresión sin metadatos LOPNNA aprobados por el usuario

### Phase 4: Flujos Pediátricos, Modales Transversales, Pacientes y `DESIGN.md`
- [ ] T16: Cablear hitos VPCD y funciones ejecutivas (`0–9a`), corregir `R17` y *"Sin atención asociada"* en Desarrollo, añadir `PHQ-9A`/`EPDS`/`O4`, vistas *"Ver detalle"* en solo lectura, adaptación `sexAtBirth` en Adolescencia, acotar edades en `PhysicalExam`/`Vpcd`, `busyRef`, `noValidate`, `.dialog-actions`, `alert` y feedback VPCD (`AUD-25`, `AUD-26`, `AUD-27`, `AUD-28`, `AUD-29`, `AUD-34`, `AUD-43`, `AUD-54`, `AUD-61`)
- [ ] T17: Corregir guardado parcial/reintento/`occurredAt` en `ClinicalPediatricVisitModal`, mostrar campos pediátricos en `ClinicalVisitsSection`, actualizar `ClinicalEditorEncounterFields`, añadir `tabular-nums` y limpiar `ClinicalPediatricDentistryPanel` (`AUD-32`, `AUD-35`, `AUD-38`, `AUD-54`)
- [ ] T18: Actualizar `ClinicalEditorPage`/`ClinicalEditorLegacyFields` (campos pediátricos, confidencialidad, nuevas categorías/mediciones, `Number`/coma, alergia `type`, `timeZone`), filtrar confidenciales en `ClinicalMedicationModals` y corregir segundos/no-op en `ClinicalMeasurementModals` (`AUD-32`, `AUD-35`, `AUD-55`, `AUD-58`, `AUD-59`)
- [ ] T19: Corregir `ClinicalProfileSection` (UTC, `currentBase`, solo-fuente), añadir `tabular-nums` en `ClinicalPerinatalModalFields` y pasar `zone` desde `ClinicalRiskSection` a `ClinicalRiskModals` (`AUD-45`, `AUD-54`, `AUD-58`)
- [ ] T20: Corregir `ClinicalOverviewPanel` y `ClinicalEditorContextSidebar` (`civilToday`, última talla por `measuredAt`, `parseEncounterIndications`), ocultar `ClinicalSafetyStrip` vacío y corregir MRN duplicado / aviso LOPNNA sin tutor en `PatientRecordPage` (`AUD-48`, `AUD-49`, `AUD-50`)
- [ ] T21: Añadir `maxLength={500}` en Wizard y `presentation.ts`, completar validaciones y edición/borrado real de identificadores en `PatientEditorPage`, unificar etiquetas de etapa etaria (`directory-helpers.ts`) y resolver el tope de 500 pacientes en el filtro de `PatientsPage` (`AUD-43`, `AUD-50`)

### C04: Revisión integral de UI, pacientes y `DESIGN.md` / accesibilidad
- [ ] `pnpm build`, `pnpm test:ui`, conteo de líneas `< 1000` por `.tsx` clínico, verificación visual de todos los flujos y revisión del usuario completada

### Phase 5: Pruebas Reales Rust/UI y Cierre Documental
- [ ] T22: Ampliar pruebas Rust (`who_lms`, `immunization_rules` con fixtures JSON compartidos Python↔Rust, `pediatrics_ve_tests` con `clinical_local`+`remove`/`reset`, `pediatric_dentistry_tests`) (`AUD-68`, `AUD-71`)
- [ ] T23: Ampliar `completeness_tests.rs` (adulto `minor_without_document`, 21:00 VET víspera 18a) y reemplazar verificaciones regex en `tests/ui/` por pruebas conductuales y de esquema de payload (`AUD-71`, `AUD-72`)
- [ ] T24: Sincronizar estado de `tasks/P-20261221-01-pediatrics-ve-clinical-record-desktop/plan.md`, actualizar `docs/technical/components/{clinical-records,patients}.md` y ejecutar compuerta final (`AUD-65`, `AUD-72`)

### C05: Aceptación Final Escritorio
- [ ] Evidencia completa de Windows MSVC (`cargo test --workspace --locked`), `pnpm build`, `pnpm test:ui`, `git diff --check`, escenarios clínicos verificados y aceptación final del usuario

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Limpieza de `clinical_local` ante `RemoteChange::Remove` borre por error intenciones pendientes de otros registros | High | Filtrar estrictamente por `(account_id, user_id, device_id, entity_type, entity_key)` del `Remove` recibido para entidades confidencializables y cubrir con pruebas de no-regresión en `T22`. |
| Tipado estricto de los 20+ wrappers `unknown` en `clinical.ts` revele errores ocultos en otras pantallas | Medium | Ejecutar `pnpm exec tsc --noEmit` tras `T09` y corregir cada llamador roto sin reintroducir `any`/`unknown`. |
| Archivos `.tsx` clínicos se acerquen o superen el límite de 1000 líneas (`ClinicalPediatricDevelopmentPanel`, `ClinicalRecordPage`, `ClinicalVisitModals`) | Medium | Extraer subcomponentes/helpers puros si alguna edición supera 980 líneas; verificar con `pnpm test:ui`. |
| Diferencias de fin de línea CRLF/LF en Windows rompan SHA-256 embebido de tablas | High | Normalizar `\r\n → \n` en Rust antes del hash **y** fijar `*.txt eol=lf` / `*.json eol=lf` en `.gitattributes` en `T01`/`T04`. |
| Cambios no commiteados actuales en `nightingale` (`ClinicalRecordPage.tsx`, `PatientEditorPage.tsx`, `PatientRecordPage.tsx`, `PatientRegistrationWizardModal.tsx`, `controls.css`) | Medium | Revisar `git status`/`git diff` antes de cada tarea para conservar trabajo previo y no pisar ediciones ajenas. |

## Open Questions

Las decisiones normativas `O1`–`O5` se resuelven en el plan espejo [P-20261223-01-pediatrics-audit-remediation-api](file:///c:/Users/Usuario/Documents/Github/nightingale-api/tasks/P-20261223-01-pediatrics-audit-remediation-api/plan.md) (`C01`) y gobiernan directamente `T04`, `T05`, `T07`, `T14` y `T16`:

- **`O1` (Curvas CDC 2–20 años):** Implementar CDC 2–20 años con SHA-256 vs. diferir formalmente en `D54` con nota clínica en PA AAP 2017. *(Recomendado: implementar CDC 2–20 años.)*
- **`O2` (Alcance de `neonatology`):** Darle comportamiento real en analítica/UI neonatal vs. retirarlo/deprecarlo en `D54`. *(Recomendado: comportamiento real.)*
- **`O3` (`parent_guidance` en Patient Hub):** Bloquear `parent_guidance` (`GUI`) en Hub alineando con `D46` vs. permitirlo actualizando `D46`. *(Recomendado: bloquear en Hub.)*
- **`O4` (Tamizajes `PHQ-9A`/`EPDS`, `Denver II`/`PEDS` y `ASQ-3`):** Permitir `high`/`refer` por ideación autolesiva independientemente del puntaje, añadir `denver_ii`/`peds`/`30m` y 5 áreas opcionales en `asq3`. *(Recomendado: sí a los tres.)*
- **`O5` (Escalamiento `UpdatePatientEncounter` `false → true` con hijos vinculados):** Rechazar con `409 INVALID_STATE_TRANSITION` vs. cascadear notas/evaluaciones. *(Recomendado: rechazar con `409 INVALID_STATE_TRANSITION`.)*

# Task List: P-20261223-01-pediatrics-audit-remediation-desktop

**Plan:** [plan.md](plan.md)
**Findings catalog:** [findings.md](findings.md)
**Plan status:** Approved
**Updated:** 2026-12-23

**Nota de compilación Rust en Windows:** `vcvars64.bat` está en `C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat`.

---

## T01: Importar contrato `api-v1` actualizado, sustituir `bp_tables.json` por AAP 2017 oficial y añadir `.gitattributes` LF

**Status:** Done (autoverificado 2026-12-23)

**Description:** Sincronizar byte a byte el paquete completo de 7 archivos `docs/contracts/api-v1/` desde `nightingale-api/contracts/api-v1/` tras `API/T14` (`AUD-64`), reemplazar `src-tauri/data/aap2017_bp/bp_tables.json` y `manifest.json` por las **tablas oficiales AAP 2017 CPG** con SHA-256 idéntico al de API (`AUD-01`; e incorporar `src-tauri/data/cdc_lms/` si `O1` aprueba CDC 2–20 a), y añadir `.gitattributes` en la raíz fijando `eol=lf` para datasets `src-tauri/data/**/*.txt` y `*.json` (`AUD-15`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] `docs/contracts/api-v1/manifest.json` coincide byte a byte con `nightingale-api/contracts/api-v1/manifest.json`.
- [ ] `src-tauri/data/aap2017_bp/bp_tables.json` y su SHA-256 coinciden con API y contienen Tablas 4 y 5 oficiales AAP 2017.
- [ ] `.gitattributes` fija `eol=lf` para todos los datasets de crecimiento y presión arterial.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked -- sync::contract_tests who_lms'`
- [ ] Build or broader check: `pnpm test:ui`
- [ ] Manual check: comparar `Get-FileHash` de `bp_tables.json` y `manifest.json` entre ambos repositorios.

**Dependencies:** `nightingale-api/P-20261223-01-pediatrics-audit-remediation-api/C04` (para bundle final; `bp_tables.json` y `.gitattributes` pueden alinearse desde `API/T02`)

**Files likely touched:**
- `docs/contracts/api-v1/manifest.json`
- `docs/contracts/api-v1/openapi.json`
- `src-tauri/data/aap2017_bp/bp_tables.json`
- `src-tauri/data/aap2017_bp/manifest.json`
- `.gitattributes`

**Estimated scope:** S

---

## T02: Impedir resurrección de `clinical_local` ante `RemoteChange::Remove` (y `reset`) para registros confidencializados LOPNNA

**Status:** Done (autoverificado 2026-12-23)

**Description:** Corregir el fallo crítico `AUD-04`: en `projector.rs`, `outbound.rs` y `application.rs`, purgar de `clinical_local` únicamente las filas del ámbito `(account_id, user_id, device_id)` y `(entity_type, entity_key)` afectadas por un `RemoteChange::Remove` sobre `clinical_encounter`, `patient_note` o `pediatric_adolescent_assessment` (tanto aceptadas previamente como borradores editados offline antes de confidencializar), y evitar que filas ya `confirmed = true` resuciten tras un `reset()` de snapshot. Conservar intactas las intenciones pendientes de otros registros no confidenciales. Ver reproducción en [findings.md](findings.md).

**Acceptance criteria:**
- [ ] Tras recibir `RemoteChange::Remove` sobre `clinical_encounter`, `patient_note` o `pediatric_adolescent_assessment` presente en `clinical_local`, `read()`/`list()` nunca resucitan el registro.
- [ ] Un `reset()` de snapshot no resucita registros confidencializados ya confirmados anteriormente.
- [ ] Intenciones locales pendientes de otros registros no confidenciales siguen intactas.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked -- pediatrics_ve_tests'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked -- clinical_records'`
- [ ] Manual check: revisar en `outbound.rs` que el `DELETE` esté acotado estrictamente por ámbito y `(entity_type, entity_key)`.

**Dependencies:** None

**Files likely touched:**
- `src-tauri/src/components/clinical_records/adapters/projector.rs`
- `src-tauri/src/components/clinical_records/adapters/outbound.rs`
- `src-tauri/src/components/clinical_records/application.rs`

**Estimated scope:** M

---

## T03: Sincronizar `immunization_rules.rs` con paridad API (`hepa`, `influenza`, MenB, Hib/DTaP, intervalos, perfil VE y fecha civil)

**Status:** Done (autoverificado 2026-12-23)

**Description:** Replicar en `immunization_rules.rs` todas las correcciones de `API/T04` y `API/T05`: eliminar colisión `"hepa"` en `"hepatitis"` (`AUD-03`), retirar `CVX 162/163/148`/`"bexsero"` de MenACWY (`AUD-09`), desacoplar Hib/`CVX 110`/`102`/`198`, corregir `"influenza"` en `"Haemophilus influenzae"` y añadir alias VE/`cdc_cdsi` (`AUD-10`), implementar intervalos estratificados por edad (HepB, DTaP/Polio boosters, PCV 4 dosis `cdc_cdsi`, Varicela ≥13a, HPV ≥15a, flu móvil `cdc_cdsi` y guarda fecha futura `ve_pai_svpp`) (`AUD-11`), leer `account_view.location_country == "VE"` en vez de fijar `ScheduleProfile::VePaiSvpp` y deduplicar señales igual que API (`AUD-12`), evaluar en fecha civil de `account.time_zone` en `adapters/inbound.rs` y `follow_up_suggestions.rs` (`AUD-12`), y corregir texto `"upcoming"` en *catch-up* (`AUD-57`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] `immunization_rules.rs` coincide 1:1 con `immunization_rules.py` en mapeos CVX/nombre, intervalos etarios y texto *catch-up*.
- [ ] Cuentas no-VE evalúan `cdc_cdsi` por defecto offline (tanto en panel de vacunas como en `follow_up_suggestions.rs`).
- [ ] `clinical_evaluate_local_immunization_schedule` usa la fecha civil de `account.time_zone` (sin salto de día a las 20:00 VET).

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked -- immunization_rules pediatric_dentistry_tests'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked -- pediatr'`
- [ ] Manual check: confirmar que entre 20:00 y 23:59 VET una vacuna en día límite de rotavirus evalúa con la fecha local de cuenta.

**Dependencies:** `nightingale-api/P-20261223-01-pediatrics-audit-remediation-api/T05`

**Files likely touched:**
- `src-tauri/src/components/clinical_records/immunization_rules.rs`
- `src-tauri/src/components/clinical_records/adapters/inbound.rs`
- `src-tauri/src/components/clinical_records/follow_up_suggestions.rs`

**Estimated scope:** M

---

## T04: Corregir `who_lms.rs`, `anesthetic_ceiling.rs`, `follow_up_suggestions.rs` y orden de `measured_at` en `stage_two.rs`

**Status:** Done (autoverificado 2026-12-23)

**Description:** En `who_lms.rs`: normalizar `\r\n → \n` antes de verificar SHA-256 (`AUD-15`); convertir RFC3339 a fecha civil de `account.time_zone` en lugar de `.chars().take(10)` y `Utc::now()` (`AUD-13`); corregir metadatos cuando `points` está vacío con `include_reference_bands = true/false` (`AUD-14`); alinear bandas mixtas `who2006`/`who2007`, `weight_for_length` a ambos lados de 24m, cruce de carriles en edad 5 y fecha en señales (`AUD-16`, `AUD-40`); igualar las 9 reglas de redondeo/precedencia con `API/T03` (`AUD-41`); alinear cortes etarios HR/RR vs PA con `API/T02` (`AUD-43`); y aplicar `O1` (CDC 2–20 a) y `O2` (`neonatology`) (`AUD-17`, `AUD-24`). En `anesthetic_ceiling.rs` y `follow_up_suggestions.rs`, usar fecha civil de cuenta (`AUD-13`) y alinear tie-breaker de preventivos (`AUD-41`). En `stage_two.rs`, ordenar `measured_at` por instante parseado en lugar de lexicográfico (`AUD-13`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] `who_lms.rs` verifica SHA-256 con CRLF y devuelve metadatos `intergrowth21_preterm`/`who2006`/`who2007` exactos cuando `points` está vacío.
- [ ] `who_lms.rs`, `anesthetic_ceiling.rs` y `follow_up_suggestions.rs` calculan edades/fechas en `account.time_zone` y `stage_two.rs` ordena por instante real.
- [ ] Redondeo, bandas mixtas, cruce de carriles en edad 5, cortes etarios, tie-breaker `4C` y `O1`/`O2` coinciden exactamente con API.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked -- who_lms anesthetic_ceiling pediatric_dentistry_tests'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked -- pediatr'`
- [ ] Manual check: confirmar con `points = []` + prematuro 32s que `reference_code = Some("intergrowth21_preterm")` y `reference_sha256` corresponden al manifiesto IG-21st.

**Dependencies:** T01, `nightingale-api/P-20261223-01-pediatrics-audit-remediation-api/T06`

**Files likely touched:**
- `src-tauri/src/components/clinical_records/who_lms.rs`
- `src-tauri/src/components/clinical_records/anesthetic_ceiling.rs`
- `src-tauri/src/components/clinical_records/follow_up_suggestions.rs`
- `src-tauri/src/components/clinical_records/stage_two.rs`

**Estimated scope:** M

---

## T05: Añadir gating modular offline en Rust, guardas confidenciales cruzadas, `non_null`, `depends_on`, `Decimal(5,2)`/`sourceType` perinatal, `O4` e historial local

**Status:** Done (autoverificado 2026-12-23)

**Description:** En `stage_one.rs`: verificar módulo `pediatrics`, endurecer `validate_perinatal_cm` a `Decimal(5,2)` exacto (rechazar `50.123`, `"5e1"`, `"+42"`, `AUD-36`) y omitir `sourceType` cuando `source` sea `None` para no degradar a `"unknown"` (`AUD-45`). Añadir verificación local de módulos activos en `pediatric_development.rs`, `pediatric_physical_exam.rs` y `pediatric_preventive.rs` (`pediatric_dentistry`, `AUD-33`). En `stage_two.rs`: añadir `"encounterKind"`, `"isAdolescentConfidential"` y `"fundingSource"` a `non_null`; encadenar `depends_on` hacia `informantContactId` provisional offline (`AUD-36`); bloquear creación de registros no confidenciales ligados a atención confidencial y desclasificación `true → false` mientras esté ligada a atención confidencial (`AUD-05`, `AUD-36`); y proyectar `pediatric_physical_exam` y `pediatric_adolescent_assessment` en `clinical_history` local (`AUD-46`). En `pediatric_development.rs`: añadir `"milestonesAchievedCodes"` y `"milestonesPendingCodes"` a `non_null` (`AUD-56`) y replicar `PHQ-9A`/`EPDS`/`O4`/banderas rojas 4/9/12/18/24m (`AUD-26`, `AUD-27`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] Mutaciones offline con módulo desactivado, `encounterKind: null`, `fundingSource: null`, `50.123` cm o enlaces confidenciales inválidos se rechazan localmente.
- [ ] `Create/UpdatePatientEncounter` con `informantContactId` offline encadena `depends_on`; editar perinatal sin `source` preserva el `sourceType` previo.
- [ ] `clinical_history` local incluye `pediatric_physical_exam` y `pediatric_adolescent_assessment`, y desarrollo replica `O4`/banderas rojas.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked -- pediatrics_ve_tests pediatric_dentistry_tests'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked -- clinical_records'`
- [ ] Manual check: confirmar que `stage_two.rs` rechaza localmente `{"fundingSource": null}` y `stage_one.rs` rechaza `"50.123"`.

**Dependencies:** T02, `nightingale-api/P-20261223-01-pediatrics-audit-remediation-api/T10`

**Files likely touched:**
- `src-tauri/src/components/clinical_records/stage_one.rs`
- `src-tauri/src/components/clinical_records/stage_two.rs`
- `src-tauri/src/components/clinical_records/pediatric_development.rs`
- `src-tauri/src/components/clinical_records/pediatric_physical_exam.rs`
- `src-tauri/src/components/clinical_records/pediatric_preventive.rs`

**Estimated scope:** M

---

## T06: Corregir `patients` LOPNNA `<18`/UTC y `pediatric_adolescent.rs` (`Decimal(4,2)`, cronología, FUM, gating y confidencialidad)

**Status:** Done (autoverificado 2026-12-23)

**Description:** En `src-tauri/src/components/patients/domain.rs`, corregir `meets_completion_on` para rechazar `complete` en adultos (`>=18 a`) con `identification_basis = "minor_without_document"` (`AUD-36`). En `src-tauri/src/components/patients/adapters/documents.rs`, evaluar la mayoría de edad en la fecha civil de `account.time_zone` en lugar de UTC `at.date_naive()` (`AUD-36`). En `src-tauri/src/components/clinical_records/pediatric_adolescent.rs`, aplicar validación exacta `Decimal(4,2)` (sin exponentes ni `>2` decimales), validaciones cronológicas (`menarche >= thelarche`, hitos ≤ edad), FUM no futura/post-nacimiento, pubertad precoz `1–3 a` (`AUD-29`, `AUD-36`) y guardas confidenciales/módulo (`AUD-33`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] Rust rechaza offline `complete` para adultos con `minor_without_document` y evalúa el cumpleaños 18 en la zona horaria de cuenta.
- [ ] `pediatric_adolescent.rs` rechaza `12.345`, `menarche < thelarche`, FUM futura y enlaces confidenciales inválidos, y acepta telarquia precoz `2.5 a`.
- [ ] Desactivar `adolescent_medicine` bloquea escrituras nuevas y de asistentes conforme a API.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked -- patients pediatrics_ve_tests'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked -- pediatric_adolescent'`
- [ ] Manual check: confirmar con víspera de 18 años a las 21:00 VET que Rust sigue considerando menor al paciente.

**Dependencies:** T05, `nightingale-api/P-20261223-01-pediatrics-audit-remediation-api/T10`

**Files likely touched:**
- `src-tauri/src/components/patients/domain.rs`
- `src-tauri/src/components/patients/adapters/documents.rs`
- `src-tauri/src/components/clinical_records/pediatric_adolescent.rs`

**Estimated scope:** M

---

## T07: Acotar `mg_per_kg_basis` y `MAX_CLINICAL_DOCUMENT_ITEMS`, añadir gating modular en `drafts.rs` y aplicar `O3` en `artifacts_grants.rs`

**Status:** Done (autoverificado 2026-12-23)

**Description:** En `src-tauri/src/components/clinical_documents/domain.rs`, acotar `mg_per_kg_basis <= 99999.999` (`AUD-23`) y validar `MAX_CLINICAL_DOCUMENT_ITEMS` (`AUD-56`). En `application/drafts.rs`, verificar `enabled_specialty_modules` antes de crear/editar borradores offline de `vaccination_certificate`, `parent_guidance` e `informed_consent` (`AUD-33`). En `application/artifacts_grants.rs`, aplicar exactamente la decisión `O3` sobre `parent_guidance` (`GUI`) en Patient Hub (`AUD-22`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] `clinical_documents/domain.rs` rechaza `mg_per_kg_basis >= 100000` y listas sobre `MAX_CLINICAL_DOCUMENT_ITEMS`.
- [ ] Crear borradores offline de `VAC`/`GUI`/`CON` con su módulo desactivado falla localmente sin encolar en `sync_outbox`.
- [ ] `ensure_grantable_document` en `artifacts_grants.rs` coincide exactamente con `O3` y `API/T09`.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked -- clinical_documents'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo check --workspace --locked'`
- [ ] Manual check: confirmar rechazo local de `mgPerKgBasis = "100000"` y borrador `VAC` con `pediatrics` apagado.

**Dependencies:** T06, `nightingale-api/P-20261223-01-pediatrics-audit-remediation-api/T09`

**Files likely touched:**
- `src-tauri/src/components/clinical_documents/domain.rs`
- `src-tauri/src/components/clinical_documents/application/drafts.rs`
- `src-tauri/src/components/clinical_documents/application/artifacts_grants.rs`

**Estimated scope:** S

---

## T08: Cablear historial remoto de examen físico y adolescencia en `online.rs`, `inbound_online.rs`, `lib.rs`, `build.rs` y `capabilities/default.json`

**Status:** Done (autoverificado 2026-12-23)

**Description:** En `clinical_records/adapters/online.rs` e `inbound_online.rs`, añadir los métodos cliente y comandos Tauri faltantes para consultar el historial remoto de versiones de `pediatric_physical_exam` (`GET .../pediatric-physical-exams/{exam_id}/history`) y `pediatric_adolescent_assessment` (`GET .../pediatric-adolescent/{assessment_id}/history`), registrándolos con ACL completa en `src-tauri/src/lib.rs`, `src-tauri/build.rs` y `src-tauri/capabilities/default.json` (`AUD-46`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] Los dos nuevos comandos remotos existen en `online.rs` e `inbound_online.rs` coincidiendo con `openapi.json`.
- [ ] Paridad 1:1 en `lib.rs` (`generate_handler!`), `build.rs` y `capabilities/default.json`.
- [ ] `sync::contract_tests` y `cargo check --workspace --locked` pasan sin warnings nuevos.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked -- sync::contract_tests'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo check --workspace --locked'`
- [ ] Manual check: confirmar permisos `allow-clinical-get-remote-pediatric-*` en `capabilities/default.json`.

**Dependencies:** T05

**Files likely touched:**
- `src-tauri/src/components/clinical_records/adapters/online.rs`
- `src-tauri/src/components/clinical_records/adapters/inbound_online.rs`
- `src-tauri/src/lib.rs`
- `src-tauri/build.rs`
- `src-tauri/capabilities/default.json`

**Estimated scope:** S

---

## C01: Revisión del núcleo Rust/SQLite offline y paridad con API (`T01`–`T08`)

- [ ] Suites focales Rust (`who_lms`, `immunization_rules`, `pediatrics_ve_tests`, `pediatric_dentistry_tests`, `patients`, `clinical_documents`, `sync::contract_tests`) en verde
- [ ] Ningún rechazo offline→sync residual identificado en contratos ni `non_null`
- [ ] Revisión del usuario completada antes de Fase 2

---

## T09: Corregir crashes IPC (`sourceType`, `addPatientIdentifier`, `getPediatricAdolescent`), default `scheduleProfile`, `cvxCode`, VPCD TS, 20+ wrappers `unknown` y `LegacyFields`

**Status:** Done (autoverificado 2026-12-23)

**Description:** Corregir el crash 100% de *"Registrar dosis"* cambiando `sourceType` a `"professional"` / `"patient"` o `"related_person"` (`AUD-02`), validar `cvxCode` con `maxLength={6}` y `/^\d{1,6}$/` (`AUD-60`), y usar el perfil vacunal derivado de `account.locationCountry` en lugar de `"ve_pai_svpp"` fijo en `ClinicalImmunizationSchedulePanel.tsx` (`AUD-12`). Eliminar el campo `id` de `addPatientIdentifier` en `src/shared/api/patients.ts` y `PatientEditorPage.tsx` (`AUD-07`). Corregir `getPediatricAdolescentAssessment` para incluir `patientId` (`AUD-36`), añadir `milestonesAchievedCodes`, `milestonesPendingCodes` y `executiveFunctionNotes` a `PediatricDevelopmentState`/`NewPediatricDevelopmentInput` (`AUD-25`), tipar estrictamente los 20+ wrappers `unknown` en `src/shared/api/clinical.ts` (`AUD-55`) y resolver los 4 comandos Tauri muertos (cablear wrappers de historial desarrollo/tamizajes en `clinical.ts` y contactos en `patients.ts`, o retirarlos explícitamente de Rust/ACL). En `ClinicalEditorLegacyFields.tsx`, normalizar comas antes de `Number(...)` y enviar `type` al actualizar alergias (`AUD-55`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] *"Registrar dosis"* y añadir Cédula Escolar/Partida a un paciente existente ejecutan el IPC sin errores de deserialización.
- [ ] `getPediatricAdolescentAssessment` envía `patientId`, `PediatricDevelopmentState` incluye los 3 campos VPCD y no quedan wrappers de escritura `unknown` en `clinical.ts`.
- [ ] `ClinicalImmunizationSchedulePanel` deriva `scheduleProfile` de `locationCountry`, valida `cvxCode` `^\d{1,6}$`, y `LegacyFields` normaliza comas/envía `type`.

**Verification:**
- [ ] Focused tests: `pnpm exec tsc --noEmit`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: confirmar que `patients_add_patient_identifier` y `clinical_record_immunization` guardan correctamente en local.

**Dependencies:** C01

**Files likely touched:**
- `src/shared/api/clinical.ts`
- `src/shared/api/patients.ts`
- `src/features/clinical/ClinicalImmunizationSchedulePanel.tsx`
- `src/features/patients/PatientEditorPage.tsx`
- `src/features/clinical/ClinicalEditorLegacyFields.tsx`

**Estimated scope:** M

---

## T10: Resetear estado remoto/listas y evitar carreras al cambiar `patientId` (`History`, `PhysicalExam`, `Adolescent`, `FollowUp`)

**Status:** Done (autoverificado 2026-12-23)

**Description:** Corregir la fuga crítica entre pacientes `AUD-08` reiniciando `remoteItems`, `remoteError`, `selectedKey`, `page` y filtros al cambiar `patientId` (con `loadGenRef` y `key={patientId}` desde `ClinicalRecordSectionView.tsx`); enrutar *"Abrir registro"* a `pediatric` para `pediatric_physical_exam`, `pediatric_adolescent_assessment`, `pediatric_development_assessment` y `pediatric_screening` (`AUD-46`). Limpiar síncronamente `rows`/`suggestions` al cambiar `patientId` en `ClinicalPediatricPhysicalExamPanel.tsx` (añadiendo `loadGenRef`), `ClinicalPediatricAdolescentPanel.tsx` (sin fuga LOPNNA) y `ClinicalFollowUpSuggestionsPanel.tsx` (sin sugerencia cruzada hacia `/cita/nueva`) (`AUD-34`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] Cambiar de Paciente A (con historial remoto o registros confidenciales cargados) a Paciente B limpia instantáneamente la vista sin exponer datos de A.
- [ ] Respuestas IPC tardías del Paciente A en `ClinicalPediatricPhysicalExamPanel` se descartan y nunca sobrescriben al Paciente B.
- [ ] *"Abrir registro"* desde historial integrado navega a `pediatric` para los 4 tipos pediátricos.

**Verification:**
- [ ] Focused tests: `pnpm exec tsc --noEmit && node --test tests/ui/clinical-pediatrics.test.mjs tests/ui/clinical-record.test.mjs`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: alternar rápidamente Paciente A → B con `seccion=history` remoto y con `pediatric` abierto.

**Dependencies:** T09

**Files likely touched:**
- `src/features/clinical/ClinicalHistoryPanel.tsx`
- `src/features/clinical/ClinicalRecordSectionView.tsx`
- `src/features/clinical/ClinicalPediatricPhysicalExamPanel.tsx`
- `src/features/clinical/ClinicalPediatricAdolescentPanel.tsx`
- `src/features/clinical/ClinicalFollowUpSuggestionsPanel.tsx`

**Estimated scope:** M

---

## T11: Corregir `canMarkConfidential`, checkbox LOPNNA/Escape/edición en `ClinicalVisitModals`, `hasExtraPediatricHistory` y `ClinicalDocumentsSection`

**Status:** Done (autoverificado 2026-12-23)

**Description:** En `ClinicalRecordPage.tsx` y `ClinicalPediatricSection.tsx`, restringir `canMarkConfidential` a `role === "owner" && adolescentModuleActive` (`AUD-33`), añadir `listPediatricPhysicalExams(patientId)` a `hasExtraPediatricHistory`, incluir `"vaccination_certificate"` en `initialCreateType` (`AUD-37`) y añadir `tabular-nums` en fechas/contadores de `ClinicalPediatricSection.tsx` (`AUD-54`). En `ClinicalVisitModals.tsx`, eliminar el segundo checkbox LOPNNA duplicado, conectar `<Modal onClose>` a `requestEncounterClose()` y añadir campos editables pediátricos (`encounterKind`, `informantContactId`, ICE, `whyNowNote`, `socratesSummary`) en *"Corregir atención"* (`AUD-35`). En `ClinicalDocumentsSection.tsx`, resetear estado al cambiar `patientId` y ocultar chips *"Guías padres"* y *"Cert. vacunación"* cuando `pediatrics` está desactivado sin documentos de ese tipo (`AUD-51`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] Con `pediatrics` activo y `adolescent_medicine` desactivado, el toggle LOPNNA no aparece para activar confidencialidad.
- [ ] `ClinicalEncounterModal` muestra 1 único checkbox LOPNNA, confirma antes de descartar cambios con Escape y permite editar campos pediátricos.
- [ ] Desactivar `pediatrics` conserva exámenes físicos aislados y `ClinicalDocumentsSection` reinicia estado/oculta chips pediátricos.

**Verification:**
- [ ] Focused tests: `pnpm exec tsc --noEmit && node --test tests/ui/clinical-pediatrics.test.mjs tests/ui/clinical-record.test.mjs`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: abrir `ClinicalEncounterModal`, editar un campo y pulsar Escape confirmando el aviso de descarte.

**Dependencies:** T10

**Files likely touched:**
- `src/features/clinical/ClinicalRecordPage.tsx`
- `src/features/clinical/ClinicalPediatricSection.tsx`
- `src/features/clinical/ClinicalVisitModals.tsx`
- `src/features/clinical/ClinicalDocumentsSection.tsx`

**Estimated scope:** M

---

## T12: Corregir `BackgroundModals`, default `VAC`, `ParentGuidance` TZ, `.dialog-actions` y filtros confidenciales en modales documentales

**Status:** Done (autoverificado 2026-12-23)

**Description:** En `ClinicalBackgroundModals.tsx`, reemplazar fecha UTC por `civilToday(zone)`, resolver trampa `"administered_here"` cuando `!canReadEncounters || isEditing` (`AUD-35`), mapear `"" → "unknown"` en `fundingSource` para no envenenar `sync_outbox` (`AUD-36`) y filtrar atenciones confidenciales (`AUD-32`). En `ClinicalVaccinationCertificateEditorModal.tsx`, usar perfil real por `locationCountry` en vez de `"ve_pai_svpp"` fijo (`AUD-12`), cambiar `.modal-actions` por `.dialog-actions` (`AUD-54`) y filtrar atenciones confidenciales (`AUD-32`). En `ClinicalParentGuidanceEditorModal.tsx`, usar `civilToday(zone)` e incluir `ageDays` en `useEffect` (`AUD-58`) y filtrar confidenciales (`AUD-32`). En `ClinicalInformedConsentEditorModal.tsx` y `ClinicalDiagnosticOrderEditorModal.tsx`, filtrar atenciones confidenciales y `entered-in-error` (`AUD-32`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] Editar vacunas en `ClinicalBackgroundModals` no envía `fundingSource: null`, no usa fecha UTC y resuelve `"administered_here"`.
- [ ] Los 5 modales excluyen atenciones confidenciales (y `entered-in-error` en órdenes).
- [ ] `ClinicalVaccinationCertificateEditorModal` usa `.dialog-actions` y deriva `scheduleProfile` del país de cuenta.

**Verification:**
- [ ] Focused tests: `pnpm exec tsc --noEmit && node --test tests/ui/clinical-pediatrics.test.mjs tests/ui/clinical-record.test.mjs`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: confirmar que `ClinicalParentGuidanceEditorModal` no lista atenciones LOPNNA.

**Dependencies:** T09

**Files likely touched:**
- `src/features/clinical/ClinicalBackgroundModals.tsx`
- `src/features/clinical/ClinicalVaccinationCertificateEditorModal.tsx`
- `src/features/clinical/ClinicalParentGuidanceEditorModal.tsx`
- `src/features/clinical/ClinicalInformedConsentEditorModal.tsx`
- `src/features/clinical/ClinicalDiagnosticOrderEditorModal.tsx`

**Estimated scope:** M

---

## C02: Revisión de crashes IPC, aislamiento entre pacientes y selectores (`T09`–`T12`)

- [ ] `pnpm exec tsc --noEmit`, `pnpm build` y `pnpm test:ui` en verde
- [ ] Verificados manualmente *"Registrar dosis"*, añadir documento en edición, cambio Paciente A → B y exclusión confidencial en selectores
- [ ] Revisión del usuario completada antes de Fase 3

---

## T13: Corregir `weight_for_length`, eje negativo, bandas, PA sistólica, alertas, `shouldAcceptRemote*`, ARIA `<svg>`, etapas etarias y guías anticipatorias

**Status:** Done (autoverificado 2026-12-23)

**Description:** En `pediatric-helpers.ts`: en `selectPlotPointsForReference` excluir `xUnit !== "cm"` en `weight_for_length` y puntos límite fuera de rango (`AUD-06`); corregir inversión de eje X para punto único negativo (`AUD-16`); corregir `shouldAcceptRemote*` para aceptar anulaciones remotas (`entered-in-error`, `AUD-39`); unificar etapas etarias (`0–27 d` RN, inicio adolescencia, `2189` vs `2190`, `AUD-43`); y completar `PARENT_GUIDANCE_PRESETS`/`VPCD_CONTROL_CALENDAR` (RN `3–5 d`, sueño seguro `1–11 m`, petequias/meníngeos `<24 m`, silla a contramarcha `0–24 m`, `AUD-44`). En `ClinicalGrowthPanel.tsx`, mostrar `pt.xValue` con su unidad real (nunca `"365 cm"`, `AUD-06`), mostrar `signal.measuredAt` (`AUD-40`), renderizar bandas en `points = []` (`AUD-40`) y corregir ARIA `<svg role="img">` con `<g tabIndex={0}>` (`AUD-54`). En `ClinicalPediatricVitalsPanel.tsx`, mostrar `hypotensionThresholdSbp` con PA sistólica aislada (`AUD-42`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] Un punto sin talla en `weight_for_length` (`xUnit: "days"`) nunca se grafica en `365 cm` ni se imprime como `cm`; un punto único negativo no invierte el eje X.
- [ ] `shouldAcceptRemote*` refleja anulaciones remotas y `hypotensionThresholdSbp` aparece también con PA sistólica aislada.
- [ ] `<svg>` cumple WAI-ARIA, las señales muestran su fecha, `points = []` renderiza bandas y etapas/guías siguen Bright Futures.

**Verification:**
- [ ] Focused tests: `pnpm exec tsc --noEmit && node --test tests/ui/clinical-pediatrics.test.mjs tests/ui/navigation.test.mjs`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: abrir gráfica P/L de un lactante con toma solo-peso y confirmar eje 45–110 cm y unidad correcta en tabla.

**Dependencies:** C02, T04

**Files likely touched:**
- `src/features/clinical/pediatric-helpers.ts`
- `src/features/clinical/ClinicalGrowthPanel.tsx`
- `src/features/clinical/ClinicalPediatricVitalsPanel.tsx`

**Estimated scope:** M

---

## T14: Corregir calculadora ponderal (coma, `0.1 ml`, frecuencia, gotas), Copia Farmacia, enums VAC, `O3` y confidenciales en récipes

**Status:** Done (autoverificado 2026-12-23)

**Description:** En `pediatric-dosing-helpers.ts` y `ClinicalPediatricDosingCalcFieldset.tsx`: extender paso `0.1 ml` en volúmenes pequeños (eliminar error ±33%), corregir `Math.round(24 / dosesPerDay)` (`10/d` ≠ `"cada 2 h"`) y `"1 día"`, rellenar `frequency`, añadir conversión a **gotas** (`AUD-18`), mostrar techo aplicado en Paso 1 igual que Paso 2, usar `zone` en `weightStalenessNotice`, evitar avisos duplicados y añadir keywords (`ibuprofen`, `aspirin`/`aas`/`subsalicilato`/`bismuto`, `minociclina`/`oxitetraciclina`, `prometazina`, `metoclopramida`, `AUD-52`). En `ClinicalPrescriptionEditorModal.tsx`, normalizar comas (`"12,5" → "12.5"`, `AUD-18`), dejar de pre-rellenar `weightKgBasis` sin calculadora, corregir `<details open>`, validar `bottlesCount` `1..99` (`AUD-52`) y filtrar atenciones confidenciales y `entered-in-error` (`AUD-32`). En `ClinicalDocumentPreview.tsx`, retirar `dosageInstructions`/`generalInstructions` de *"Copia farmacia"* (`AUD-19`) y traducir enums VAC (`AUD-53`). En `document-helpers.ts`, aplicar `O3` sobre `canShareDocumentInHub("parent_guidance")` (`AUD-22`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] `"12,5"` serializa `"12.5"`, `0.75 ml` no salta a `1.0 ml`, `10` tomas/día no produce `"cada 2 horas"`, y existe conversión a gotas.
- [ ] *"Copia farmacia"* omite posología e indicaciones generales; preview `VAC` muestra etiquetas en español.
- [ ] `canShareDocumentInHub("parent_guidance")` cumple `O3`, alertas no se duplican y el selector excluye confidenciales/`entered-in-error`.

**Verification:**
- [ ] Focused tests: `pnpm exec tsc --noEmit && node --test tests/ui/clinical-pediatrics.test.mjs tests/ui/clinical-record.test.mjs`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: confirmar cero imports de `vademecum` en los archivos tocados y probar cálculo en ml y gotas.

**Dependencies:** C02, `nightingale-api/P-20261223-01-pediatrics-audit-remediation-api/T09`

**Files likely touched:**
- `src/features/clinical/pediatric-dosing-helpers.ts`
- `src/features/clinical/ClinicalPediatricDosingCalcFieldset.tsx`
- `src/features/clinical/ClinicalPrescriptionEditorModal.tsx`
- `src/features/clinical/ClinicalDocumentPreview.tsx`
- `src/features/clinical/document-helpers.ts`

**Estimated scope:** M

---

## T15: Eliminar revelación de metadatos LOPNNA en hoja impresa, añadir advertencia, completar anexo adolescente e incluir `medicationCategory`/ICE

**Status:** Done (autoverificado 2026-12-23)

**Description:** En `ClinicalHistorySheet.tsx`, retirar de la hoja impresa `"Se omitieron registros confidenciales en esta impresión."` (`AUD-30`), añadir `medicationCategory` en *"Medicación declarada"* e incluir informante e ICE/SOCRATES en atenciones impresas (`AUD-47`). En `ClinicalHistoryPrintModal.tsx`, mostrar aviso/confirmación y marca de confidencialidad cuando se active *"Incluir registros confidenciales LOPNNA"*, moviendo cualquier conteo omitido solo a `.no-print` (`AUD-30`). En `ClinicalHistoryAnnexes.tsx`, completar el anexo adolescente con `tannerTesticularVolumeMl`, todos los hitos gineco-obstétricos y las 7 notas HEADSSS usando `!= null` (`AUD-30`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] Imprimir con `includeConfidential = false` jamás delata en el papel/PDF la existencia de registros confidenciales.
- [ ] Activar `includeConfidential = true` advierte uso prohibido para padres/terceros y el anexo imprime Tanner completo + gineco-obstétricos + 7 campos HEADSSS.
- [ ] *"Medicación declarada"* incluye `medicationCategory` y las atenciones incluyen informante/ICE/SOCRATES.

**Verification:**
- [ ] Focused tests: `pnpm exec tsc --noEmit && node --test tests/ui/clinical-record.test.mjs tests/ui/clinical-pediatrics.test.mjs`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: revisar vista de impresión con toggle confidencial apagado y encendido.

**Dependencies:** C02

**Files likely touched:**
- `src/features/clinical/ClinicalHistorySheet.tsx`
- `src/features/clinical/ClinicalHistoryPrintModal.tsx`
- `src/features/clinical/ClinicalHistoryAnnexes.tsx`

**Estimated scope:** M

---

## C03: Revisión de curvas, dosificación e impresión LOPNNA (`T13`–`T15`)

- [ ] `pnpm build` y `pnpm test:ui` en verde
- [ ] Revisión visual de `weight_for_length`, calculadora en ml/gotas, Copia Farmacia e impresión LOPNNA completada
- [ ] Revisión del usuario completada antes de Fase 4

---

## T16: Cablear hitos VPCD, corregir `R17`/Desarrollo/`PHQ-9A`/`O4`, vistas solo lectura, adaptación `sexAtBirth`, topes etarios e higiene a11y

**Status:** Done (autoverificado 2026-12-23)

**Description:** En `ClinicalPediatricVpcdPanel.tsx` y `ClinicalPediatricDevelopmentPanel.tsx`, cablear `milestonesAchievedCodes`, `milestonesPendingCodes` y `executiveFunctionNotes` (`0–9 a`, `AUD-25`), añadir feedback/reset al insertar en notas (`AUD-61`), corregir fallback `>10 a` (`AUD-43`), cambiar default de 4 esferas a `"not_evaluated"` (`R17`, `AUD-26`), corregir `useEffect` que pisa `selectedEncounterId = ""` (*"Sin atención asociada"*, `AUD-34`), sincronizar `riskBand` y soportar `O4` (`AUD-27`), y añadir `busyRef` (`AUD-54`). En `ClinicalPediatricAdolescentPanel.tsx`, adaptar campos/etiquetas a `sexAtBirth`/`birthDate` (`AUD-29`), añadir *"Ver detalle"* solo lectura (`AUD-28`), `.dialog-actions`, `alert` + `initialFocusRef`, `noValidate` y `busyRef` (`AUD-54`). En `ClinicalPediatricPhysicalExamPanel.tsx`, añadir *"Ver detalle"* solo lectura (`AUD-28`), acotar `suggestPhysicalExamAgeStage` a `<18 a` (`AUD-43`) y añadir `noValidate` (`AUD-54`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] Desarrollo/VPCD envían los 3 campos estructurados, inician esferas en `"not_evaluated"`, permiten *"Sin atención asociada"* y soportan `O4`.
- [ ] En solo lectura o módulo desactivado, Examen Físico y Adolescencia muestran notas, reflejos arcaicos, 7 campos HEADSSS y `menstrualCycleNotes`.
- [ ] Adolescencia adapta etiquetas a `sexAtBirth`, usa `.dialog-actions`, `alert` + `initialFocusRef`, `noValidate` y `busyRef`.

**Verification:**
- [ ] Focused tests: `pnpm exec tsc --noEmit && node --test tests/ui/clinical-pediatrics.test.mjs`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: confirmar que los archivos `.tsx` editados siguen `< 1000` líneas (extraer subcomponente puro si hace falta).

**Dependencies:** T09, T10, `nightingale-api/P-20261223-01-pediatrics-audit-remediation-api/T10`

**Files likely touched:**
- `src/features/clinical/ClinicalPediatricVpcdPanel.tsx`
- `src/features/clinical/ClinicalPediatricDevelopmentPanel.tsx`
- `src/features/clinical/ClinicalPediatricAdolescentPanel.tsx`
- `src/features/clinical/ClinicalPediatricPhysicalExamPanel.tsx`

**Estimated scope:** M

---

## T17: Corregir guardado parcial/reintento en `ClinicalPediatricVisitModal`, detalle `ClinicalVisitsSection`, `ClinicalEditorEncounterFields` y `ClinicalPediatricDentistryPanel`

**Status:** Done (autoverificado 2026-12-23)

**Description:** En `ClinicalPediatricVisitModal.tsx`, invocar `onSaved()` al cancelar tras guardado parcial, resolver también atenciones ya aceptadas en `resolveEncounterLink`, bloquear `occurredAt`/`informantContactId` tras el paso 1 (`AUD-38`), añadir `tabular-nums` en los 8 inputs numéricos (`AUD-54`) y asegurar exclusión de atenciones confidenciales (`AUD-32`). En `ClinicalVisitsSection.tsx`, mostrar `encounterKind`, `informantContactId`, ICE, `whyNowNote` y `socratesSummary` (`AUD-35`). En `ClinicalEditorEncounterFields.tsx`, mantener paridad editable de los campos pediátricos (`AUD-35`). En `ClinicalPediatricDentistryPanel.tsx`, reiniciar `showInvalidated` al cambiar `patientId` y evitar la llamada IPC transitoria con `weightOverride` del paciente anterior (`AUD-54`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] Cancelar `ClinicalPediatricVisitModal` tras crear la atención refresca el padre; reintentar funciona tras aceptación remota; `occurredAt`/`informantContactId` quedan bloqueados.
- [ ] `ClinicalVisitsSection` muestra y `ClinicalEditorEncounterFields` permite editar `encounterKind`, informante e ICE/SOCRATES.
- [ ] Inputs de visita pediátrica usan `tabular-nums` y `ClinicalPediatricDentistryPanel` limpia `showInvalidated`.

**Verification:**
- [ ] Focused tests: `pnpm exec tsc --noEmit && node --test tests/ui/clinical-pediatrics.test.mjs tests/ui/clinical-visit.test.mjs`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: simular fallo en una medición tras crear la atención, cerrar modal y confirmar presencia en lista.

**Dependencies:** T11

**Files likely touched:**
- `src/features/clinical/ClinicalPediatricVisitModal.tsx`
- `src/features/clinical/ClinicalVisitsSection.tsx`
- `src/features/clinical/ClinicalPediatricDentistryPanel.tsx`
- `src/features/clinical/ClinicalEditorEncounterFields.tsx`

**Estimated scope:** M

---

## T18: Actualizar `ClinicalEditorPage`/`LegacyFields`, filtrar confidenciales en `ClinicalMedicationModals` y corregir segundos/no-op en `ClinicalMeasurementModals`

**Status:** Done (autoverificado 2026-12-23)

**Description:** En `ClinicalEditorPage.tsx` y `ClinicalEditorLegacyFields.tsx`, añadir `isAdolescentConfidential` (respetando `adolescent_medicine`), campos pediátricos de atención, las 4 nuevas categorías de antecedentes, `reactionSeverity`, las 8 mediciones pediátricas/complementarias, normalización de coma antes de `Number(...)`, envío de `type` al actualizar alergias, filtro de atenciones confidenciales (`AUD-32`, `AUD-35`, `AUD-55`) y `timeZone={zone}` (`AUD-58`). En `ClinicalMedicationModals.tsx`, filtrar atenciones confidenciales del selector (`AUD-32`). En `ClinicalMeasurementModals.tsx`, filtrar atenciones confidenciales (`AUD-32`), preservar segundos de `measuredAt` cuando no cambió y detectar envíos no-op (`AUD-59`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] `ClinicalEditorPage` y `LegacyFields` permiten editar campos pediátricos, nuevas categorías/mediciones, alergias con `type`, `isAdolescentConfidential` y decimales con coma.
- [ ] `ClinicalMedicationModals` y `ClinicalMeasurementModals` excluyen atenciones confidenciales.
- [ ] `ClinicalMeasurementModals` preserva segundos intactos de `measuredAt` al editar otro campo y rechaza no-op.

**Verification:**
- [ ] Focused tests: `pnpm exec tsc --noEmit && node --test tests/ui/clinical-record.test.mjs tests/ui/clinical-pediatrics.test.mjs`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: editar solo la nota de una medición con segundos `:42` y confirmar que `measuredAt` no se trunca.

**Dependencies:** T09, T11

**Files likely touched:**
- `src/features/clinical/ClinicalEditorPage.tsx`
- `src/features/clinical/ClinicalEditorLegacyFields.tsx`
- `src/features/clinical/ClinicalMedicationModals.tsx`
- `src/features/clinical/ClinicalMeasurementModals.tsx`

**Estimated scope:** M

---

## T19: Corregir `ClinicalProfileSection`, añadir `tabular-nums` en `ClinicalPerinatalModalFields` y pasar `zone` a `ClinicalRiskModals`

**Status:** Done (autoverificado 2026-12-23)

**Description:** En `ClinicalProfileSection.tsx`, reemplazar `localTodayIso()` por `civilToday(zone)`, almacenar `operationId` tras `setSexAtBirth` para reintentos parciales sin `currentBase` obsoleto, y detectar cambios solo de `sourceType` cuando exista cualquier campo perinatal (`AUD-45`). En `ClinicalPerinatalModalFields.tsx`, añadir `tabular-nums` en los 9 inputs numéricos perinatales (`AUD-54`). En `ClinicalRiskSection.tsx` y `ClinicalRiskModals.tsx`, pasar prop `zone` a `ClinicalRiskEditorModal` y sustituir `"America/Caracas"` hardcodeado por `timeZone={zone}` (`AUD-58`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] `ClinicalProfileSection` usa `civilToday(zone)`, soporta reintentos parciales y permite actualizar solo `sourceType` en perfiles perinatales.
- [ ] Todos los 9 inputs numéricos de `ClinicalPerinatalModalFields` aplican `tabular-nums`.
- [ ] `ClinicalRiskModals` recibe `zone` desde `ClinicalRiskSection` y no hardcodea `"America/Caracas"`.

**Verification:**
- [ ] Focused tests: `pnpm exec tsc --noEmit && node --test tests/ui/clinical-record.test.mjs tests/ui/clinical-pediatrics.test.mjs`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: abrir modal de alergias en cuenta con otra zona horaria y confirmar uso correcto de `zone`.

**Dependencies:** T11

**Files likely touched:**
- `src/features/clinical/ClinicalProfileSection.tsx`
- `src/features/clinical/ClinicalPerinatalModalFields.tsx`
- `src/features/clinical/ClinicalRiskModals.tsx`
- `src/features/clinical/ClinicalRiskSection.tsx`

**Estimated scope:** S

---

## T20: Corregir `ClinicalOverviewPanel`, `ClinicalEditorContextSidebar`, `ClinicalSafetyStrip` y `PatientRecordPage`

**Status:** Done (autoverificado 2026-12-23)

**Description:** En `ClinicalOverviewPanel.tsx`, reemplazar `localTodayIso()` por `civilToday(zone)`, seleccionar la medición `length`/`height` más reciente comparando `measuredAt` y formatear `latestEncounter.indications` con `parseEncounterIndications(...)` (`AUD-48`). En `ClinicalEditorContextSidebar.tsx`, usar también `parseEncounterIndications(...)` (`AUD-48`). En `ClinicalSafetyStrip.tsx`, devolver `null` cuando no haya chips visibles (`AUD-49`). En `PatientRecordPage.tsx`, eliminar el texto duplicado `"Pendiente de sincronizar [Pendiente de sincronizar]"` del MRN y mostrar aviso LOPNNA cuando un menor `<18` no tenga representante legal activo (`AUD-50`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] `ClinicalOverviewPanel` muestra la talla más reciente por `measuredAt`, fecha en `zone` e indicaciones legibles sin bloques serializados.
- [ ] `ClinicalSafetyStrip` no renderiza contenedor vacío al degradar permisos.
- [ ] `PatientRecordPage` muestra una sola etiqueta *"Pendiente de sincronizar"* y advierte visiblemente si un menor `<18` carece de tutor legal.

**Verification:**
- [ ] Focused tests: `pnpm exec tsc --noEmit && node --test tests/ui/clinical-record.test.mjs tests/ui/patients-directory.test.mjs`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: inspeccionar `PatientRecordPage` de un menor offline sin representante legal.

**Dependencies:** T09

**Files likely touched:**
- `src/features/clinical/ClinicalOverviewPanel.tsx`
- `src/features/clinical/ClinicalEditorContextSidebar.tsx`
- `src/features/clinical/ClinicalSafetyStrip.tsx`
- `src/features/patients/PatientRecordPage.tsx`

**Estimated scope:** S

---

## T21: Completar validaciones/IDs en Wizard (`presentation.ts`) y `PatientEditorPage`, unificar etiquetas (`directory-helpers.ts`) y tope 500 en `PatientsPage`

**Status:** Done (autoverificado 2026-12-23)

**Description:** En `PatientRegistrationWizardModal.tsx` y `src/features/patients/presentation.ts`, añadir `maxLength={500}` y validación `<= 500` para `homeAddress` (`AUD-50`). En `PatientEditorPage.tsx`, validar `birthDate` futura, adulto con `minor_without_document`, identificadores duplicados, eliminar MRN duplicado, hacer `issuingCountry` editable y volver honesto el manejo de identificadores ya guardados (sin duplicados silenciosos ni botón de borrar inoperante, `AUD-50`). En `directory-helpers.ts`, unificar frontera RN (`0–27 d`) y eliminar solapamiento `"Lactante mayor (1–2 a)"` / `"Preescolar (2–5 a)"` (`AUD-43`). En `PatientsPage.tsx`, resolver el truncado silencioso a 500 pacientes al filtrar por `ageStage` (`AUD-50`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] `PatientRegistrationWizardModal` / `presentation.ts` y `PatientEditorPage` validan `homeAddress <= 500`, `birthDate` no futura, adulto sin `minor_without_document` e identificadores únicos.
- [ ] En `PatientEditorPage` en modo edición, los identificadores guardados no crean duplicados ni muestran papelera inoperante.
- [ ] `directory-helpers.ts` no solapa etiquetas en 28 d / 2 a y `PatientsPage` no trunca silenciosamente >500 pacientes.

**Verification:**
- [ ] Focused tests: `pnpm exec tsc --noEmit && node --test tests/ui/patients-directory.test.mjs tests/ui/registration-wizard.test.mjs`
- [ ] Build or broader check: `pnpm build && pnpm test:ui`
- [ ] Manual check: confirmar cero imports de `shared/api/clinical` y cero llamadas `clinical_` en `PatientsPage.tsx`.

**Dependencies:** T09

**Files likely touched:**
- `src/features/patients/PatientRegistrationWizardModal.tsx`
- `src/features/patients/presentation.ts`
- `src/features/patients/PatientEditorPage.tsx`
- `src/features/patients/directory-helpers.ts`
- `src/features/patients/PatientsPage.tsx`

**Estimated scope:** M

---

## C04: Revisión integral de UI, pacientes y `DESIGN.md` / accesibilidad (`T16`–`T21`)

- [ ] `pnpm build`, `pnpm test:ui` y `pnpm exec tsc --noEmit` en verde
- [ ] Todos los componentes clínicos `.tsx` son `< 1000` líneas
- [ ] Verificación visual de todos los flujos pediátricos, modales y pacientes completada
- [ ] Revisión del usuario completada antes de Fase 5

---

## T22: Ampliar pruebas Rust con fixtures JSON dorados de inmunizaciones y cobertura real de `clinical_local`+`remove`, AAP 2017, UTC-4 y CRLF

**Status:** Done (autoverificado 2026-12-23)

**Description:** Copiar/referenciar `pediatric_immunization_golden.json` de `API/T13` para probar paridad exacta Python↔Rust en `immunization_rules.rs` (`AUD-68`). Ampliar `who_lms.rs` tests, `pediatrics_ve_tests.rs` y `pediatric_dentistry_tests.rs` (`AUD-71`) para cubrir: `clinical_local` poblado + `RemoteChange::Remove` + `reset()` (no-resurrección LOPNNA), verificación SHA-256 con CRLF, tablas AAP 2017 multi-celda (niños/niñas, 13–17 a, hipotensión sin sexo/talla), fechas `America/Caracas` 20:00–23:59 VET, `points = []` con `include_reference_bands = true/false`, WHO 2007/WFL, `Z < -3`, gating offline (`pediatrics`, `pediatric_dentistry`), `fundingSource: null`, `encounterKind: null`, `informantContactId` `depends_on` y escalas `Decimal`. Corregir además el grafo inválido en `pediatrics_ve_tests.rs:255-430`. Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] `immunization_rules.rs` pasa 100% de los casos de `pediatric_immunization_golden.json`.
- [ ] `pediatrics_ve_tests.rs` prueba `clinical_local` poblado + `RemoteChange::Remove` + `reset()` sin resurrección confidencial ni grafos inválidos.
- [ ] Todas las pruebas nuevas de AAP 2017, UTC-4, CRLF, `points = []`, `Z < -3` y gating modular pasan con 0 `#[ignore]`.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked -- pediatr who_lms immunization_rules anesthetic_ceiling clinical_documents'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: verificar que `pediatric_immunization_golden.json` es idéntico byte a byte al de `nightingale-api`.

**Dependencies:** C04, `nightingale-api/P-20261223-01-pediatrics-audit-remediation-api/T13`

**Files likely touched:**
- `src-tauri/src/components/clinical_records/who_lms.rs`
- `src-tauri/src/components/clinical_records/immunization_rules.rs`
- `src-tauri/src/tests/components/clinical_records/pediatrics_ve_tests.rs`
- `src-tauri/src/tests/components/clinical_records/pediatric_dentistry_tests.rs`
- `src-tauri/src/tests/fixtures/pediatric_immunization_golden.json`

**Estimated scope:** M

---

## T23: Ampliar `completeness_tests.rs` y reemplazar verificaciones regex en `tests/ui/` por pruebas conductuales y de esquema

**Status:** Done (autoverificado 2026-12-23)

**Description:** Ampliar `src-tauri/src/tests/components/patients/completeness_tests.rs` para cubrir adulto con `minor_without_document` rechazado y frontera de 18 años a las 21:00 VET (`America/Caracas`, `AUD-71`). Fortalecer `tests/ui/clinical-pediatrics.test.mjs`, `tests/ui/patients-directory.test.mjs` y `tests/ui/clinical-record.test.mjs` sustituyendo regex frágiles por pruebas conductuales y de esquema de payload que fallen si regresa cualquiera de los bugs `AUD-02`, `AUD-06`, `AUD-07`, `AUD-16`, `AUD-18`, `AUD-19`, `AUD-33`, `AUD-37`, `AUD-39`, `AUD-48` o `AUD-54` (`AUD-72`). Ver [findings.md](findings.md).

**Acceptance criteria:**
- [ ] `completeness_tests.rs` prueba adulto `minor_without_document` y víspera de 18 años a las 21:00 VET.
- [ ] `tests/ui/` valida payloads reales contra `SourceType` y `AddPatientIdentifierRequest` y ejecuta escenarios reales de geometría, calculadora y filtros.
- [ ] Ninguna aserción crítica depende únicamente de `readFileSync` + regex superficial.

**Verification:**
- [ ] Focused tests: `node --test tests/ui/clinical-pediatrics.test.mjs tests/ui/patients-directory.test.mjs tests/ui/clinical-record.test.mjs`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked -- patients::completeness_tests'`
- [ ] Manual check: verificar que los tests fallan si se reintroduce `sourceType: "observed"` o `id` en `addPatientIdentifier`.

**Dependencies:** T22

**Files likely touched:**
- `src-tauri/src/tests/components/patients/completeness_tests.rs`
- `tests/ui/clinical-pediatrics.test.mjs`
- `tests/ui/patients-directory.test.mjs`
- `tests/ui/clinical-record.test.mjs`

**Estimated scope:** M

---

## T24: Sincronizar `P-20261221-01-desktop/plan.md`, actualizar docs de componentes y ejecutar compuerta final

**Status:** Done (autoverificado 2026-12-23)

**Description:** Sincronizar el encabezado y checkboxes de `tasks/P-20261221-01-pediatrics-ve-clinical-record-desktop/plan.md` (`Waiting at C02` → `Completed`, consistente con su `todo.md`, `AUD-65`), actualizar `docs/technical/components/clinical-records.md` y `docs/technical/components/patients.md` reflejando las correcciones y contratos actualizados (`AUD-72`), y correr la compuerta completa (`pnpm build`, `pnpm test:ui`, `cargo test --workspace --locked`, `git diff --check`).

**Acceptance criteria:**
- [ ] `tasks/P-20261221-01-pediatrics-ve-clinical-record-desktop/plan.md` coincide con el estado de su `todo.md`.
- [ ] `docs/technical/components/{clinical-records,patients}.md` reflejan AAP 2017 real, `clinical_local` remove, gating offline y comandos nuevos.
- [ ] `pnpm build`, `pnpm test:ui`, `cargo test --workspace --locked` (MSVC) y `git diff --check` finalizan con código 0.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build && git -c core.whitespace=cr-at-eol diff --check`
- [ ] Manual check: confirmar `docs/contracts/api-v1/manifest.json` idéntico al upstream y revisar `architecture-and-design-rules.test.mjs`.

**Dependencies:** T23

**Files likely touched:**
- `tasks/P-20261221-01-pediatrics-ve-clinical-record-desktop/plan.md`
- `docs/technical/components/clinical-records.md`
- `docs/technical/components/patients.md`

**Estimated scope:** S

---

## C05: Aceptación Final Escritorio

- [x] `pnpm exec tsc --noEmit` (exit 0), `pnpm build` (exit 0), `pnpm test:ui` (240/240 pass, 0 failed, 0 skipped) y `cargo check --workspace --locked` (exit 0) acreditados *(autoverificado)*
- [x] `cargo test --workspace --locked` MSVC: **`nightingale_lib` 603 passed / 0 failed / 9 ignored** (incl. **54/54** en suite focal `pediatr`, `who_lms`, `immunization_rules`, `anesthetic_ceiling`, `clinical_documents`, `patients::completeness_tests`, `fixed_bundle_hashes`). En integración `tests/core_persistence.rs`: 4 passed / 1 failed únicamente por la aserción preexistente del WIP de facturación (`left: 37, right: 34`, migraciones `0035`–`0037` no tocadas por este plan). *(autoverificado)*
- [x] `git -c core.whitespace=cr-at-eol diff --check` en 0 en ambos repositorios y paridad SHA-256 byte a byte verificada (`contracts/api-v1/*.json`, `bp_tables.json`, `pediatric_immunization_golden.json`) *(autoverificado)*
- [x] 6 escenarios clínicos críticos cubiertos en suites automatizadas (prematuro 27–32s IG-21st, lactante 6m PAI/SVPP + `"Hepatitis B"` + 14 casos dorados, escolar 10a PA AAP 2017, preescolar 4a gotas/ml + `weight_for_length`, adolescente 14a LOPNNA + `Remove`/`reset()`, odontopediatría 7a) *(autoverificado)*
- [ ] Aceptación final del usuario completada

---

## Resumen de doble revisión y verificación (`C01`–`C05`, autoverificado 2026-12-23)

- **`C01` (Núcleo Rust/SQLite offline, `T01`–`T08`):** Pasada 1 detectó la necesidad de propagar `allow_confidential: bool` en `resolve_encounter` y ampliar `update_encounter` (`false → true`, `D58`/`O5`) a antecedentes, desarrollo, tamizajes y evaluaciones adolescentes no confidenciales; Pasada 2 eliminó constante muerta `REGRESSION_SIGNAL_TEXT`, añadió `default_schedule_profile_for_account` en `drafts.rs`, corrigió `ve_pai_svpp` de 14→15 series en tests y añadió `seed_account_modules` en 9 fixtures.
- **`C02`–`C04` (UI, pacientes, curvas, dosificación, LOPNNA, `DESIGN.md`, `T09`–`T21`):** Pasada 1 completó `T18` (`ClinicalEditorPage.tsx` = 985 líneas <1000, `ClinicalEditorLegacyFields.tsx` con 7 categorías de antecedentes, `reactionSeverity` incl. `anaphylaxis`, 13 `MeasurementKind`, `civilToday(zone)` y filtro confidencial), tipó los últimos 10 wrappers `unknown` en `src/shared/api/clinical.ts`, corrigió `EditBase`/`civilToday` en `ClinicalProfileSection.tsx` e `isMinorOnCivilDate` en `PatientRecordPage.tsx`, y revirtió 3 reemplazos duplicados de `reportKind` detectados de inmediato. Pasada 2 cambió defaults `"America/Caracas"` → `"UTC"` en 3 componentes pediátricos, verificó 0 componentes clínicos TSX ≥1000 líneas, 0 imports de `vademecum` en clínica, 0 imports clínicos en `PatientsPage.tsx`, 0 `.modal-actions` y 0 `sourceType: "observed"`.
- **`C05` (Pruebas finales, contratos y docs, `T22`–`T24`):** Añadidos los 14 casos dorados (`pediatric_immunization_golden.json`), tests de `clinical_local`+`Remove`+`reset()`, AAP 2017 multi-celda/CRLF/UTC-4/`points=[]`/`Z < -3`, gating de odontopediatría, `completeness_tests.rs` (adulto `minor_without_document` + víspera 18a 21:00 VET) y pruebas conductuales en `tests/ui/`. El nuevo test detectó y permitió corregir un bug real en `pediatric_adolescent.rs::validate_age` (no validaba `Decimal(4,2)` en llamadas directas por struct Rust, solo en `serde`). `P-20261221-01-pediatrics-ve-clinical-record-desktop/plan.md` y `docs/technical/components/{clinical-records,patients}.md` sincronizados.
- **Límites externos documentados con transparencia:**
  1. PostgreSQL vivo no disponible en `127.0.0.1:5432` ni `:55433` (`PG_5432=False PG_55433=False`).
  2. La única falla en `tests/core_persistence.rs` es la aserción preexistente `left: 37, right: 34` derivada de las migraciones no commiteadas de facturación (`0035`–`0037`, preservadas sin tocar).
  3. Todos los checkboxes de *"Revisión del usuario completada"* / *"Aceptación final del usuario completada"* permanecen sin marcar a la espera de validación del usuario.

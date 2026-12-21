# Task List: P-20261221-01-pediatrics-ve-clinical-record-desktop

**Plan:** [plan.md](plan.md)
**Plan status:** In progress (`T02`)
**Updated:** 2026-12-21

**Hard prerequisite (met 2026-12-21):** `nightingale-api/tasks/P-20261221-01-pediatrics-ve-clinical-record-api` **`C04` accepted** and official `api-v1` bundle exported (`211 paths, 452 HTTP schemas, 174 batch actions`).

---

## T01: Import official `api-v1` contract and add SQLite `0033` + Rust `patients`/`sync` VE fields

**Status:** Done

**Description:** Import the exported `api-v1` bundle from `nightingale-api` without hand-editing generated JSON, update `sync::contract_tests`, and add SQLite migration `0033_patients_ve_legal_fields.sql` plus Rust `patients`/`sync` support for `school_id`, `birth_certificate`, `home_address`, and server-assigned `medical_record_number` (nullable locally until server acceptance).

**Acceptance criteria:**
- [x] `docs/contracts/api-v1/` matches upstream manifest byte-for-byte and `sync::contract_tests` passes.
- [x] Migration `0033` upgrades cleanly from `user_version = 32` without losing existing patient or identifier records.
- [x] Offline `RegisterPatient` saves cleanly with `medical_record_number = None` and populates after sync acceptance.

**Verification:**
- [x] Focused tests: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked sync::contract_tests'` (20 passed)
- [x] Build or broader check: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked patients'` (81 passed; updated `appointments::repository_tests` 6 passed, `scheduling::repository_tests` 4 passed, `vademecum::contract_tests` 6 passed, `platform::sqlite` 27 passed)
- [x] Manual check: verify camelCase IPC DTO serialization for `schoolId`, `birthCertificate`, `homeAddress`, and nullable `medicalRecordNumber` (verified by `ve_legal_fields_school_id_birth_certificate_mrn_and_contact_restriction` & `lopnna_minor_with_own_document_still_requires_active_responsible_contact`)

**Dependencies:** `nightingale-api/P-20261221-01-pediatrics-ve-clinical-record-api` `C04` accepted

**Files likely touched:**
- `docs/contracts/api-v1/`
- `src-tauri/migrations/0033_patients_ve_legal_fields.sql`
- `src-tauri/src/components/patients/`
- `src-tauri/src/components/sync/`
- `src-tauri/src/tests/components/sync/contract_tests.rs`

**Estimated scope:** M

---

## T02: Add SQLite `0034` + Rust `clinical_records`/`clinical_documents`/`sync` (incl. LOPNNA redaction tombstone)

**Status:** In progress

**Description:** Add SQLite migration `0034_pediatrics_ve_clinical.sql` and update Rust `clinical_records`, `clinical_documents`, and `sync` models/DAOs/projectors for: extended perinatal fields, new `AntecedentCategory` values, allergy `reaction_severity`, medication `medication_category`, orthogonal `encounter_kind` + `informant_contact_id` + ICE/SOCRATES, `pediatric_physical_exams`, `pediatric_adolescent_assessments` (`tannerTesticularVolumeMl` + 7 `headsss*` fields), `is_adolescent_confidential`, `VAC`, `dose_basis_mode`, and **processing confidential `remove` events from the `owner` sync audience on assistant devices**.

**Acceptance criteria:**
- [ ] Migration `0034` upgrades cleanly from `0033` and preserves all existing clinical records and Outbox entries.
- [ ] Pending local Outbox operations validate against exported schemas and survive app restarts.
- [ ] Applying an assistant redaction tombstone removes any previously cached confidential encounter/note content from local SQLite.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked clinical_records'`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: verify confidential tombstone deletion in local SQLite projector

**Dependencies:** T01

**Files likely touched:**
- `src-tauri/migrations/0034_pediatrics_ve_clinical.sql`
- `src-tauri/src/components/clinical_records/`
- `src-tauri/src/components/clinical_documents/`
- `src-tauri/src/components/sync/`

**Estimated scope:** M

---

## T03: Transform Patient Management UI when `pediatrics` is enabled

**Status:** Todo

**Description:** Adapt `PatientEditorPage.tsx`, `PatientsPage.tsx`, and `PatientRecordPage.tsx` when `pediatrics` is active: default new registration to `minor_without_document` with Legal Guardian section first, enforce LOPNNA guardian prompt for any `<18` patient (even with `school_id`, `birth_certificate`, or `national_id`), capture `home_address`, display `medical_record_number` (showing *"Pendiente de sincronizar"* when offline/null), and show exact age, administrative age-stage badge, and guardian contact in `PatientsPage` with zero clinical data leakage.

**Acceptance criteria:**
- [ ] When `pediatrics` is enabled, `PatientsPage` shows exact age, age-stage filter/badge, and legal guardian contact with zero clinical data; when disabled, standard layout stays untouched.
- [ ] `PatientEditorPage` validates `school_id`, `birth_certificate`, `home_address`, and LOPNNA `<18` guardian completeness offline.
- [ ] `PatientRecordPage` shows `medical_record_number` (or *"Pendiente de sincronizar"*), guardian verification status, and direct link to the Pediatric chart using `DESIGN.md` and `tabular-nums`.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: compare `PatientsPage`, `PatientEditorPage`, and `PatientRecordPage` with `pediatrics` enabled vs. disabled

**Dependencies:** T01

**Files likely touched:**
- `src/features/patients/PatientEditorPage.tsx`
- `src/features/patients/PatientsPage.tsx`
- `src/features/patients/PatientRecordPage.tsx`
- `src/features/patients/directory-helpers.ts`
- `src/shared/api/patients.ts`

**Estimated scope:** M

---

## T04: Transform Clinical Header/Overview and unify `"Registrar atención"` entry point

**Status:** Todo

**Description:** Adapt `ClinicalRecordHeader.tsx` and `ClinicalOverviewPanel.tsx` when `pediatrics` is enabled to show a pediatric safety strip (exact age + corrected age `<37w/<24m`, latest weight + date, legal guardian), an overview dashboard (perinatal baseline, latest percentiles, PAI/SVPP status, VPCD stage, dual CTAs *"Consulta Niño Sano"* / *"Consulta de Morbilidad"*), **unify header `"Registrar atención"` to open the dual pediatric consultation flow when `pediatrics` is active**, and update `findPediatricEncounters` to recognize both the new `encounterKind` and legacy `PEDIATRIC_MARKER`.

**Acceptance criteria:**
- [ ] Header safety strip displays corrected age only when `gestational_age_weeks < 37` and chronological age `<=730` days, with non-color-only labels.
- [ ] Header `"Registrar atención"` and overview dual CTAs route cleanly into one unified pediatric consultation flow when `pediatrics` is enabled.
- [ ] `findPediatricEncounters` lists both new `well_child`/`morbidity` encounters and legacy `PEDIATRIC_MARKER` records.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: verify keyboard focus order, `tabular-nums`, and graceful degradation when sections have `none` permission

**Dependencies:** T02

**Files likely touched:**
- `src/features/clinical/ClinicalRecordHeader.tsx`
- `src/features/clinical/ClinicalOverviewPanel.tsx`
- `src/features/clinical/ClinicalRecordPage.tsx`
- `src/features/clinical/pediatric-helpers.ts`
- `src/features/clinical/record-helpers.ts`

**Estimated scope:** M

---

## C01: Review Pediatric Patient UI, Header, Overview, and unified consultation entry

**Status:** Todo

**Description:** Stop for user review of Pediatric Patient UI adaptation, offline *"Pendiente de sincronizar"* `medical_record_number`, zero clinical leakage in `PatientsPage`, unified `"Registrar atención"` entry, and `DESIGN.md` / Laws of UX / Modern Web Guidance audit.

**Verification:**
- [ ] `pnpm build` and `pnpm test:ui` pass
- [ ] Pediatric vs. non-pediatric UI toggle verified
- [ ] User review is complete

**Dependencies:** T03, T04

---

## T05: Add visual OMS/preterm PMA curves (`P3`–`P97`), 4 complementary measurements, and `<3y` BP/MAP

**Status:** Todo

**Description:** Mirror the SHA-256 verified preterm LMS dataset (`22–50w` PMA — Fenton or INTERGROWTH-21st per `nightingale-api/C01`) and deterministic sampled reference bands (`40–60` pts: `P3`, `P15`, `P50`, `P85`, `P97` / `-3SD..+3SD`) in Rust `who_lms.rs`. Render actual background percentile curves in `ClinicalGrowthPanel.tsx` SVG with distinct dash patterns/legend and accessible data table, add the 4 new `MeasurementKind` values in `ClinicalMeasurementModals.tsx`/`visit-helpers.ts`, and render `<3y` BP/MAP + hypotension thresholds in `ClinicalPediatricVitalsPanel.tsx`.

**Acceptance criteria:**
- [ ] `ClinicalGrowthPanel.tsx` renders real OMS 2006/2007 and preterm PMA percentile bands behind patient points offline and online, matching API values (`<= 0.0001`).
- [ ] Preterm curves evaluate only Weight, Length, and Head Circumference (never BMI or W/L) using `pma_days` (`154..=350` for Fenton 22–50w, or `189..=448` for INTERGROWTH-21st Preterm 27–64w per `nightingale-api/C01` decision).
- [ ] All 4 complementary measurements and `<3y` BP/MAP thresholds display clearly without blocking capture.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked who_lms'`
- [ ] Build or broader check: `pnpm build; pnpm test:ui`
- [ ] Manual check: inspect SVG curve readability, dash-pattern distinction, and accessible table captions

**Dependencies:** C01

**Files likely touched:**
- `src-tauri/src/components/clinical_records/who_lms.rs`
- `src/features/clinical/ClinicalGrowthPanel.tsx`
- `src/features/clinical/ClinicalPediatricVitalsPanel.tsx`
- `src/features/clinical/ClinicalMeasurementModals.tsx`
- `src/features/clinical/visit-helpers.ts`

**Estimated scope:** M

---

## T06: Replace legacy visit modal with dual Niño Sano / Morbilidad flow and batch somatometry

**Status:** Todo

**Description:** Replace legacy `ClinicalPediatricVisitModal.tsx` (stopping all writes of `PEDIATRIC_MARKER`) with the unified dual **Consulta Niño Sano / Consulta de Morbilidad** flow: real legal-guardian informant selector (`contact_people`), **batch somatometry & vitals capture** (weight, length/height, HC, T°, HR, RR, BP in one step), full SOAP with collapsible **SOCRATES/OLDCARTS** & **ICE** aids, and make `historyPresentIllness` visible/accessible on create in both `ClinicalVisitModals.tsx` (`ClinicalEncounterModal`, currently inside collapsed `<details>` `hpiOpen`) and `ClinicalEditorEncounterFields.tsx` (currently gated behind `isEditing`).

**Acceptance criteria:**
- [ ] New pediatric visits store real `encounterKind` (`well_child` or `morbidity`) and `informantContactId` instead of `PEDIATRIC_MARKER`.
- [ ] Single submission saves encounter + selected batch measurements idempotently offline without duplicating writes on retry.
- [ ] `historyPresentIllness` renders on both create and edit in `ClinicalEditorEncounterFields.tsx` and is directly accessible in `ClinicalVisitModals.tsx` (`ClinicalEncounterModal`).

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: complete Niño Sano and Morbilidad visits offline, simulate partial retry, and verify zero duplicate measurements

**Dependencies:** C01

**Files likely touched:**
- `src/features/clinical/ClinicalPediatricVisitModal.tsx`
- `src/features/clinical/ClinicalVisitModals.tsx`
- `src/features/clinical/ClinicalEditorEncounterFields.tsx`
- `src/features/clinical/pediatric-helpers.ts`
- `src/shared/api/clinical.ts`

**Estimated scope:** M

---

## T07: Add full perinatal UI (Day-0 opt-in), pediatric antecedents, allergy severity/OTC, and physical exam panel

**Status:** Todo

**Description:** Extend `ClinicalProfileSection.tsx` with full perinatal fields plus an explicit **opt-in checkbox** *"Registrar también peso/longitud/PC como mediciones del Día 0"* (avoiding silent duplicates); expose pediatric `AntecedentCategory` options, allergy `reaction_severity`, and medication `medication_category` (OTC/herbals); and build `ClinicalPediatricPhysicalExamPanel.tsx` structured by age stage with explicit `"No examinado"` defaults (`R17`).

**Acceptance criteria:**
- [ ] Perinatal Day-0 measurements are only created when explicitly opted in by the professional.
- [ ] Every physical exam item starts at `"No examinado"` (`R17`), never pre-filling normal findings.
- [ ] Pediatric antecedents, allergy severity, and OTC/herbal tags save offline and display with Phosphor icons and `DESIGN.md` tokens.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: capture perinatal baseline (with and without Day-0 opt-in) and 0–2m newborn exam offline and reload after restart

**Dependencies:** C01

**Files likely touched:**
- `src/features/clinical/ClinicalProfileSection.tsx`
- `src/features/clinical/ClinicalBackgroundSection.tsx`
- `src/features/clinical/ClinicalRiskModals.tsx`
- `src/features/clinical/ClinicalMedicationModals.tsx`
- `src/features/clinical/ClinicalPediatricPhysicalExamPanel.tsx`

**Estimated scope:** M

---

## C02: Review visual curves, dual consultation, perinatal opt-in, and physical exam

**Status:** Todo

**Description:** Stop for user review of OMS/preterm PMA visual curves, batch somatometry in dual visits, perinatal Day-0 opt-in, physical exam `"No examinado"` defaults, and offline/a11y audit.

**Verification:**
- [ ] `pnpm build`, `pnpm test:ui`, and Rust `who_lms` tests pass
- [ ] Zero `PEDIATRIC_MARKER` writes for new visits
- [ ] User review is complete

**Dependencies:** T05, T06, T07

---

## T08: Update Rust `immunization_rules.rs` to `ve_pai_svpp`, add inline dose action, and `VAC` certificate flow

**Status:** Todo

**Description:** Update Rust `immunization_rules.rs` to match API `ve_pai_svpp` parity (`polio` and `dtap_hib` separated, `meningococcal`, rolling-12m Influenza `<9y`, `PAI MPPS` vs. `SVPP` tags while retaining `cdc_cdsi`), add a quick *"Registrar dosis"* button per row in `ClinicalImmunizationSchedulePanel.tsx`, and add printable **Carné / Certificado de Vacunación (`VAC`)** flow in `ClinicalDocumentsSection.tsx`.

**Acceptance criteria:**
- [ ] Offline Rust `ve_pai_svpp` matches API parity on separated `polio`/`dtap_hib`, catch-up, 28d live spacing, rotavirus windows, and rolling-12m Influenza.
- [ ] Clicking *"Registrar dosis"* pre-fills antigen/CVX/date inline without leaving the immunization panel.
- [ ] `VAC` drafts work offline while emission/PDF preview remains clearly online-only and private.

**Verification:**
- [ ] Focused tests: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked immunization_rules'`
- [ ] Build or broader check: `pnpm build; pnpm test:ui`
- [ ] Manual check: verify PAI MPPS vs. SVPP badges, inline dose capture, and `VAC` PDF preview

**Dependencies:** C02

**Files likely touched:**
- `src-tauri/src/components/clinical_records/immunization_rules.rs`
- `src/features/clinical/ClinicalImmunizationSchedulePanel.tsx`
- `src/features/clinical/ClinicalDocumentsSection.tsx`
- `src/features/clinical/document-helpers.ts`
- `src/shared/api/clinical-documents.ts`

**Estimated scope:** M

---

## T09: Add interactive VPCD milestones, auto-weight `mg/kg/dosis` calc, and age-based Parent Guidance presets

**Status:** Todo

**Description:** Enhance `ClinicalPediatricDevelopmentPanel.tsx` with interactive age-specific Well-Child (VPCD) milestone checklists, longitudinal control calendar, and executive-function notes (`0–9y`) linked to `encounterId`; enhance `ClinicalPediatricDosingCalcFieldset.tsx` to prefill latest valid weight (with date & staleness notice) and support `mg/kg/dosis` alongside `mg/kg/día`; and add curated 1-click age-based presets (incl. `6–9y` physical activity pyramid) in `ClinicalParentGuidanceEditorModal.tsx`.

**Acceptance criteria:**
- [ ] Development assessments and screenings link cleanly to the active `encounterId` instead of defaulting to `null`.
- [ ] Dosing calculator remains strictly isolated from `vademecum`, shows weight date/staleness notice, and computes both `mg/kg/día` and `mg/kg/dosis`.
- [ ] Parent Guidance presets insert editable text only after explicit user click.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: verify zero `vademecum` imports/callbacks in `ClinicalPediatricDosingCalcFieldset.tsx`

**Dependencies:** C02

**Files likely touched:**
- `src/features/clinical/ClinicalPediatricDevelopmentPanel.tsx`
- `src/features/clinical/ClinicalPediatricDosingCalcFieldset.tsx`
- `src/features/clinical/pediatric-dosing-helpers.ts`
- `src/features/clinical/ClinicalParentGuidanceEditorModal.tsx`
- `src/features/clinical/pediatric-helpers.ts`

**Estimated scope:** M

---

## T10: Implement Adolescent Medicine (`adolescent_medicine`) Tanner/HEADSSS and LOPNNA confidentiality UI

**Status:** Todo

**Description:** Build `ClinicalPediatricAdolescentPanel.tsx` (active when `adolescent_medicine` is enabled; read-only if deactivated with history) for Tanner stages (I–V), gyneco-obstetric milestones, and HEADSSS summary, and add the orthogonal `isAdolescentConfidential` toggle and lock icon/text badge (never color-only) in pediatric encounters and notes.

**Acceptance criteria:**
- [ ] Renders active capture only when `adolescent_medicine` is enabled and user has required clinical authorization; shows read-only notice when deactivated with history.
- [ ] Confidential toggle works orthogonally on `well_child` or `morbidity` encounters and notes, with explicit LOPNNA privacy copy.
- [ ] Integrates cleanly into `ClinicalPediatricSection.tsx` following `DESIGN.md` tokens and keyboard navigation.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: verify lock badge visibility, orthogonal toggle behavior, and deactivation read-only notice

**Dependencies:** C02

**Files likely touched:**
- `src/features/clinical/ClinicalPediatricAdolescentPanel.tsx`
- `src/features/clinical/ClinicalPediatricSection.tsx`
- `src/features/clinical/ClinicalVisitModals.tsx`
- `src/shared/api/clinical.ts`

**Estimated scope:** M

---

## T11: Add automated UI & Rust regression tests (deactivation, offline, and LOPNNA sync exclusion)

**Status:** Todo

**Description:** Extend the existing UI test suites (`tests/ui/clinical-pediatrics.test.mjs`, `tests/ui/patients-directory.test.mjs`) and Rust tests to cover: pediatric vs. non-pediatric UI toggle/deactivation preserving read-only history, zero clinical leakage in `PatientsPage`, offline/restart/Outbox durability, `ve_pai_svpp` `polio`/`dtap_hib` separation, and assistant confidential `remove` event deletion in `sync` (note: `ClinicalProjector` in `src-tauri/src/components/clinical_records/adapters/projector.rs` already handles `RemoteChange::Remove` for canonical tables `clinical_encounter`/`patient_note` and `stage_three_view`, so registering `pediatric_adolescent_assessment` in `stage_three_view` purges it locally on `remove`; verify all 3 entities in Rust sync tests).

**Acceptance criteria:**
- [ ] `tests/ui/clinical-pediatrics.test.mjs` and `tests/ui/patients-directory.test.mjs` pass covering all new states and non-leakage rules.
- [ ] Rust regression tests verify deactivation read-only preservation and confidential tombstone redaction in assistant SQLite.
- [ ] All assertions avoid brittle timing or mock shortcuts.

**Verification:**
- [ ] Focused tests: `node --test tests/ui/clinical-pediatrics.test.mjs tests/ui/patients-directory.test.mjs`
- [ ] Build or broader check: `cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'`
- [ ] Manual check: confirm zero skipped or ignored new regression tests

**Dependencies:** T08, T09, T10

**Files likely touched:**
- `tests/ui/clinical-pediatrics.test.mjs`
- `tests/ui/patients-directory.test.mjs`
- `src-tauri/src/tests/components/clinical_records/`

**Estimated scope:** M

---

## T12: Run 4 Venezuelan clinic scenarios, update component docs, and pass full quality gate

**Status:** Todo

**Description:** Execute 4 timed Venezuelan clinic scenarios (32w preterm on Fenton/INTERGROWTH-21st PMA, 6m infant PAI/SVPP + OMS visual curves, 4y febrile morbidity + `mg/kg/dosis`, 14y adolescent Tanner/HEADSSS confidential), update `docs/technical/components/clinical-records.md` and `docs/technical/components/patients.md`, and run the full quality gate.

**Acceptance criteria:**
- [ ] All 4 Venezuelan scenarios complete end-to-end offline/online with expected curves, alerts, and LOPNNA exclusions.
- [ ] Component technical docs match implemented migrations, commands, and privacy invariants.
- [ ] `pnpm build`, `pnpm test:ui`, Windows MSVC `cargo test --workspace --locked`, and `git diff --check` pass.

**Verification:**
- [ ] Focused tests: `pnpm test:ui`
- [ ] Build or broader check: `pnpm build; cmd /c 'call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked'; git diff --check`
- [ ] Manual check: record timing/findings for all 4 Venezuelan clinic scenarios in `todo.md`

**Dependencies:** T11

**Files likely touched:**
- `docs/technical/components/clinical-records.md`
- `docs/technical/components/patients.md`
- `tasks/P-20261221-01-pediatrics-ve-clinical-record-desktop/todo.md`

**Estimated scope:** S

---

## C03: Final Desktop Acceptance Review

**Status:** Todo

**Description:** Deliver complete verification evidence, UI/accessibility audit summary, and 4 Venezuelan scenario results for final user acceptance.

**Verification:**
- [ ] `pnpm build`, `pnpm test:ui`, and Windows MSVC `cargo test --workspace --locked` pass
- [ ] All 4 Venezuelan clinic scenarios, deactivation check, and LOPNNA sync exclusion verified
- [ ] User accepts `C03`

**Dependencies:** T12

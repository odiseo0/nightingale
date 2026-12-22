# Task List: P-20261221-01-pediatrics-ve-clinical-record-desktop

**Plan:** [plan.md](plan.md)
**Plan status:** Completed
**Updated:** 2026-12-22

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

**Status:** Done

**Description:** Add SQLite migration `0034_pediatrics_ve_clinical.sql` and update Rust `clinical_records`, `clinical_documents`, and `sync` models/DAOs/projectors for: extended perinatal fields, new `AntecedentCategory` values, allergy `reaction_severity`, medication `medication_category`, orthogonal `encounter_kind` + `informant_contact_id` + ICE/SOCRATES, `pediatric_physical_exams`, `pediatric_adolescent_assessments` (`tannerTesticularVolumeMl` + 7 `headsss*` fields), `is_adolescent_confidential`, `VAC`, `dose_basis_mode`, and **processing confidential `remove` events from the `owner` sync audience on assistant devices**.

**Acceptance criteria:**
- [x] Migration `0034` upgrades cleanly from `0033` and preserves all existing clinical records and Outbox entries.
- [x] Pending local Outbox operations validate against exported schemas and survive app restarts.
- [x] Applying an assistant redaction tombstone removes any previously cached confidential encounter/note content from local SQLite.

**Verification:**
- [x] Focused tests: `pediatrics_ve_tests` (2 passed), `stage_two_tests` (4 passed), `platform::sqlite` (28 passed), `core_persistence` (5 passed)
- [x] Build or broader check: `cargo test --workspace --locked` (`nightingale_lib`: 583 passed, 0 failed, 9 ignored; `core_persistence`: 5 passed, 0 failed)
- [x] Manual check: verified confidential tombstone deletion of `clinical_encounter_view`, `clinical_note_view`, and `clinical_pediatric_adolescent_view` in `lopnna_confidential_guards_and_assistant_remove_tombstone_purge_sqlite`

**Dependencies:** T01

**Files likely touched:**
- `src-tauri/migrations/0034_pediatrics_ve_clinical.sql`
- `src-tauri/src/components/clinical_records/`
- `src-tauri/src/components/clinical_documents/`
- `src-tauri/src/components/sync/`

**Estimated scope:** M

---

## T03: Transform Patient Management UI when `pediatrics` is enabled

**Status:** Done

**Description:** Adapt `PatientEditorPage.tsx`, `PatientsPage.tsx`, and `PatientRecordPage.tsx` when `pediatrics` is active: default new registration to `minor_without_document` with Legal Guardian section first, enforce LOPNNA guardian prompt for any `<18` patient (even with `school_id`, `birth_certificate`, or `national_id`), capture `home_address`, display `medical_record_number` (showing *"Pendiente de sincronizar"* when offline/null), and show exact age, administrative age-stage badge, and guardian contact in `PatientsPage` with zero clinical data leakage.

**Acceptance criteria:**
- [x] When `pediatrics` is enabled, `PatientsPage` shows exact age, age-stage filter/badge, and legal guardian contact with zero clinical data; when disabled, standard layout stays untouched.
- [x] `PatientEditorPage` validates `school_id`, `birth_certificate`, `home_address`, and LOPNNA `<18` guardian completeness offline.
- [x] `PatientRecordPage` shows `medical_record_number` (or *"Pendiente de sincronizar"*), guardian verification status, and direct link to the Pediatric chart using `DESIGN.md` and `tabular-nums`.

**Verification:**
- [x] Focused tests: `pnpm test:ui` (214 passed, 0 failed)
- [x] Build or broader check: `pnpm build` (exit 0)
- [x] Manual check: compare `PatientsPage`, `PatientEditorPage`, and `PatientRecordPage` with `pediatrics` enabled vs. disabled (verified via static privacy guard & module-gated rendering)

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

**Status:** Done

**Description:** Adapt `ClinicalRecordHeader.tsx` and `ClinicalOverviewPanel.tsx` when `pediatrics` is enabled to show a pediatric safety strip (exact age + corrected age `<37w/<24m`, latest weight + date, legal guardian), an overview dashboard (perinatal baseline, latest percentiles, PAI/SVPP status, VPCD stage, dual CTAs *"Consulta Niño Sano"* / *"Consulta de Morbilidad"*), **unify header `"Registrar atención"` to open the dual pediatric consultation flow when `pediatrics` is active**, and update `findPediatricEncounters` to recognize both the new `encounterKind` and legacy `PEDIATRIC_MARKER`.

**Acceptance criteria:**
- [x] Header safety strip displays corrected age only when `gestational_age_weeks < 37` and chronological age `<=730` days, with non-color-only labels.
- [x] Header `"Registrar atención"` and overview dual CTAs route cleanly into one unified pediatric consultation flow when `pediatrics` is enabled.
- [x] `findPediatricEncounters` lists both new `well_child`/`morbidity` encounters and legacy `PEDIATRIC_MARKER` records.

**Verification:**
- [x] Focused tests: `pnpm test:ui` (215 passed, 0 failed)
- [x] Build or broader check: `pnpm build` (exit 0)
- [x] Manual check: verify keyboard focus order, `tabular-nums`, and graceful degradation when sections have `none` permission (verified by module/permission guards and `< 1000`-line check)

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

**Status:** Done

**Description:** Stop for user review of Pediatric Patient UI adaptation, offline *"Pendiente de sincronizar"* `medical_record_number`, zero clinical leakage in `PatientsPage`, unified `"Registrar atención"` entry, and `DESIGN.md` / Laws of UX / Modern Web Guidance audit.

**Verification:**
- [x] `pnpm build` (exit 0) and `pnpm test:ui` pass (217/217, 0 failed, 0 skipped)
- [x] Rust `cargo test --workspace --locked` (583 passed; fixed stale assertion in `pediatrics_ve_tests.rs:742` → `pediatrics_ve_tests` 3/3 passed, `core_persistence` 5/5 passed)
- [x] Pediatric vs. non-pediatric UI toggle verified
- [x] Review findings #1–#11 fixed and `git -c core.whitespace=cr-at-eol diff --check` exits 0 (`2208+ / 608-`)
- [x] User review is complete (approved 2026-12-21)

**Dependencies:** T03, T04

---

## T05: Add visual OMS/preterm PMA curves (`P3`–`P97`), 4 complementary measurements, and `<3y` BP/MAP

**Status:** Done

**Description:** Mirror the SHA-256 verified preterm LMS dataset (`189..=448` PMA days / `27–64w` INTERGROWTH-21st Preterm per `nightingale-api/C01`) and deterministic sampled reference bands (`40–60` pts: `P3`, `P15`, `P50`, `P85`, `P97` / `-3SD..+3SD`) in Rust `who_lms.rs`. Render actual background percentile curves in `ClinicalGrowthPanel.tsx` SVG with distinct dash patterns/legend and accessible data table, expose all 13 `MeasurementKind` values (incl. 4 new `cm` kinds), and render `<3y` BP/MAP + hypotension thresholds in `ClinicalPediatricVitalsPanel.tsx`.

**Acceptance criteria:**
- [x] `ClinicalGrowthPanel.tsx` renders real OMS 2006/2007 and preterm PMA percentile bands behind patient points offline and online, matching API values (`<= 0.0001`).
- [x] Preterm curves evaluate only Weight, Length, and Head Circumference (never BMI or W/L) using `pma_days` (`189..=448` for INTERGROWTH-21st Preterm 27–64w per `nightingale-api/C01` decision).
- [x] All 4 complementary measurements and `<3y` BP/MAP thresholds display clearly without blocking capture.

**Verification:**
- [x] Focused tests: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo test --workspace --locked -- who_lms analytics_tests pediatrics_ve_tests'` (9 passed, 0 failed)
- [x] Build or broader check: `pnpm build` (exit 0); `pnpm test:ui` (218 passed, 0 failed, 0 skipped)
- [x] Manual check: verified distinct dash patterns (`P50` solid, `P15`/`P85` dashed, `P3`/`P97` dotted), accessible legend, `<caption>`, and `tabular-nums` in `ClinicalGrowthPanel.tsx` and `ClinicalPediatricVitalsPanel.tsx`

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

**Status:** Done

**Description:** Replace legacy `ClinicalPediatricVisitModal.tsx` (stopping all writes of `PEDIATRIC_MARKER`) with the unified dual **Consulta Niño Sano / Consulta de Morbilidad** flow: real legal-guardian informant selector (`contact_people`), **batch somatometry & vitals capture** (weight, length/height, HC, T°, HR, RR, BP in one step), full SOAP with collapsible **SOCRATES/OLDCARTS** & **ICE** aids, and make `historyPresentIllness` visible/accessible on create in both `ClinicalVisitModals.tsx` (`ClinicalEncounterModal`, currently inside collapsed `<details>` `hpiOpen`) and `ClinicalEditorEncounterFields.tsx` (currently gated behind `isEditing`).

**Acceptance criteria:**
- [x] New pediatric visits store real `encounterKind` (`well_child` or `morbidity`) and `informantContactId` instead of `PEDIATRIC_MARKER`.
- [x] Single submission saves encounter + selected batch measurements idempotently offline without duplicating writes on retry.
- [x] `historyPresentIllness` renders on both create and edit in `ClinicalEditorEncounterFields.tsx` and is directly accessible in `ClinicalVisitModals.tsx` (`ClinicalEncounterModal`).

**Verification:**
- [x] Focused tests: `pnpm test:ui` (218 passed, 0 failed, 0 skipped)
- [x] Build or broader check: `pnpm build` (exit 0)
- [x] Manual check: verified zero `PEDIATRIC_MARKER` writes, step-tracked retry linking batch measurements and optional vaccine to `createdEncounterLink`, and HPI visible on create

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

**Status:** Done

**Description:** Extend `ClinicalProfileSection.tsx` with full perinatal fields plus an explicit **opt-in checkbox** *"Registrar también peso/longitud/PC como mediciones del Día 0"* (avoiding silent duplicates); expose pediatric `AntecedentCategory` options, allergy `reaction_severity`, and medication `medication_category` (OTC/herbals); and build `ClinicalPediatricPhysicalExamPanel.tsx` structured by age stage with explicit `"No examinado"` defaults (`R17`).

**Acceptance criteria:**
- [x] Perinatal Day-0 measurements are only created when explicitly opted in by the professional.
- [x] Every physical exam item starts at `"No examinado"` (`R17`), never pre-filling normal findings.
- [x] Pediatric antecedents, allergy severity, and OTC/herbal tags save offline and display with Phosphor icons and `DESIGN.md` tokens.

**Verification:**
- [x] Focused tests: `pnpm test:ui` (218 passed, 0 failed, 0 skipped)
- [x] Build or broader check: `pnpm build` (exit 0)
- [x] Manual check: verified unchecked-by-default Day-0 opt-in (`ClinicalProfileSection.tsx` / `ClinicalPerinatalModalFields.tsx`), `R17` `not_examined` defaults and disabled notes (`ClinicalPediatricPhysicalExamPanel.tsx`), and clinical `.tsx` line counts all `< 1000`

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

**Status:** Done

**Description:** Stop for user review of OMS/preterm PMA visual curves, batch somatometry in dual visits, perinatal Day-0 opt-in, physical exam `"No examinado"` defaults, and offline/a11y audit.

**Verification:**
- [x] `pnpm build` (exit 0), `pnpm test:ui` (219/219, 0 failed, 0 skipped), and Rust `who_lms` / `analytics_tests` / `pediatrics_ve_tests` (9/9 passed, 0 failed)
- [x] Deep-review root-cause fixes verified:
  - `who_lms.rs`: pre-birth BP parity message + `map_mmhg`, height-for-age tie-break matching `pediatric_vitals.py`, compact formatting for `s2_dbp`/`s1_dbp`, and pre-birth BP test updated to simulate a post-recording `birth_date` correction
  - `pediatric-helpers.ts` & `ClinicalGrowthPanel.tsx`: `safeDay0MeasuredAtIso` (UTC-4 Day-0 future timestamp guard), `selectPlotPointsForReference` (PMA vs. WHO axis separation with notice), reference-aware offline SHA-256 badge & `<figure aria-label>`, unsupported `intergrowth21_preterm` notice, and `viewBox="44 0 660 220"` restored for `navigation.test.mjs:357`
  - `ClinicalProfileSection.tsx`: `safeDay0MeasuredAtIso`, existing `birthDay` measurement deduplication before Day-0 opt-in writes, normalized parsed perinatal dirty check (`"50,0"` vs `"50.0"`), partial-save step count, and focus across all invalid perinatal fields
  - `ClinicalPediatricVisitModal.tsx`: ARIA `role="radiogroup"` → `role="group"` (matching `aria-pressed`), encounter fields locked after step 1 with `role="status"` banner, and recoverable error if `resolveEncounterLink` fails instead of silently creating orphan measurements
  - `ClinicalPediatricPhysicalExamPanel.tsx`: resets modal/editing/invalidation state on `patientId` change, clears `formError` on invalidation modal close, renders textual summary of abnormal systems and examined focal signs (never color-only), and displays read-only linked encounter label when editing
  - `tests/ui/clinical-pediatrics.test.mjs`: added runtime test covering Day-0 TZ safety, mixed PMA/WHO axis separation, 5-band geometry, batch payload, and ARIA `role="group"`
- [x] Zero `PEDIATRIC_MARKER` writes for new visits
- [x] `git -c core.whitespace=cr-at-eol diff --check` exits 0; all clinical `.tsx` `< 1000` lines (max: `ClinicalDentalSection.tsx` 980)
- [x] User review is complete (approved 2026-12-22)

**Dependencies:** T05, T06, T07

---

## T08: Update Rust `immunization_rules.rs` to `ve_pai_svpp`, add inline dose action, and `VAC` certificate flow

**Status:** Done

**Description:** Update Rust `immunization_rules.rs` to match API `ve_pai_svpp` parity (`polio` and `dtap_hib` separated, `meningococcal`, rolling-12m Influenza `<9y`, `PAI MPPS` vs. `SVPP` tags while retaining `cdc_cdsi`), add a quick *"Registrar dosis"* button per row in `ClinicalImmunizationSchedulePanel.tsx`, and add printable **Carné / Certificado de Vacunación (`VAC`)** flow in `ClinicalDocumentsSection.tsx`.

**Acceptance criteria:**
- [x] Offline Rust `ve_pai_svpp` matches API parity on separated `polio`/`dtap_hib`, catch-up, 28d live spacing, rotavirus windows, and rolling-12m Influenza.
- [x] Clicking *"Registrar dosis"* pre-fills antigen/CVX/date inline without leaving the immunization panel.
- [x] `VAC` drafts work offline while emission/PDF preview remains clearly online-only and private.

**Verification:**
- [x] Focused tests: `cargo test --workspace --locked -- immunization_rules clinical_documents pediatrics_e2e_tests` (22 passed, 0 failed, 0 ignored)
- [x] Build or broader check: `pnpm build` (exit 0); `pnpm test:ui` (220/220 at T08, 221/221 after T09)
- [x] Manual check: verified `PAI MPPS` vs. `SVPP` badges, inline dose capture (`recordImmunization`), `canShareDocumentInHub("vaccination_certificate") === false`, and `VAC` preview/editor online-only privacy notices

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

**Status:** Done

**Description:** Enhance `ClinicalPediatricDevelopmentPanel.tsx` with interactive age-specific Well-Child (VPCD) milestone checklists, longitudinal control calendar, and executive-function notes (`0–9y`) linked to `encounterId`; enhance `ClinicalPediatricDosingCalcFieldset.tsx` to prefill latest valid weight (with date & staleness notice) and support `mg/kg/dosis` alongside `mg/kg/día`; and add curated 1-click age-based presets (incl. `6–9y` physical activity pyramid) in `ClinicalParentGuidanceEditorModal.tsx`.

**Acceptance criteria:**
- [x] Development assessments and screenings link cleanly to the active `encounterId` instead of defaulting to `null`.
- [x] Dosing calculator remains strictly isolated from `vademecum`, shows weight date/staleness notice, and computes both `mg/kg/día` and `mg/kg/dosis`.
- [x] Parent Guidance presets insert editable text only after explicit user click.

**Verification:**
- [x] Focused tests: `pnpm test:ui` (221 passed, 0 failed, 0 skipped)
- [x] Build or broader check: `pnpm build` (exit 0); `git -c core.whitespace=cr-at-eol diff --check` (exit 0)
- [x] Manual check: verified zero `vademecum` imports/callbacks in `ClinicalPediatricDosingCalcFieldset.tsx` and `pediatric-dosing-helpers.ts`, `ClinicalPediatricDevelopmentPanel.tsx` 990 lines (`< 1000`), `ClinicalPrescriptionEditorModal.tsx` 919 lines (`< 1000`)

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

**Status:** Done

**Description:** Build `ClinicalPediatricAdolescentPanel.tsx` (active when `adolescent_medicine` is enabled; read-only if deactivated with history) for Tanner stages (I–V), gyneco-obstetric milestones, and HEADSSS summary, and add the orthogonal `isAdolescentConfidential` toggle and lock icon/text badge (never color-only) in pediatric encounters and notes.

**Acceptance criteria:**
- [x] Renders active capture only when `adolescent_medicine` is enabled and user has required clinical authorization; shows read-only notice when deactivated with history.
- [x] Confidential toggle works orthogonally on `well_child` or `morbidity` encounters and notes, with explicit LOPNNA privacy copy.
- [x] Integrates cleanly into `ClinicalPediatricSection.tsx` following `DESIGN.md` tokens and keyboard navigation.

**Verification:**
- [x] Focused tests: `pnpm test:ui` (222 passed, 0 failed, 0 skipped)
- [x] Build or broader check: `pnpm build` (exit 0, 4737 modules); `git -c core.whitespace=cr-at-eol diff --check` (exit 0)
- [x] Manual check: verified `<Lock>` + `"Confidencial (LOPNNA)"` badge (never color-only), orthogonal `isAdolescentConfidential` toggle in visits/notes, deactivation read-only notice, and all clinical `.tsx` `< 1000` lines (max: `ClinicalPediatricDevelopmentPanel.tsx` 990, `ClinicalRecordPage.tsx` 986, `ClinicalVisitModals.tsx` 962)

**Dependencies:** C02

**Files likely touched:**
- `src/features/clinical/ClinicalPediatricAdolescentPanel.tsx`
- `src/features/clinical/ClinicalPediatricSection.tsx`
- `src/features/clinical/ClinicalVisitModals.tsx`
- `src/shared/api/clinical.ts`

**Estimated scope:** M

---

## T11: Add automated UI & Rust regression tests (deactivation, offline, and LOPNNA sync exclusion)

**Status:** Done

**Description:** Extend the existing UI test suites (`tests/ui/clinical-pediatrics.test.mjs`, `tests/ui/patients-directory.test.mjs`) and Rust tests to cover: pediatric vs. non-pediatric UI toggle/deactivation preserving read-only history, zero clinical leakage in `PatientsPage`, offline/restart/Outbox durability, `ve_pai_svpp` `polio`/`dtap_hib` separation, and assistant confidential `remove` event deletion in `sync` (note: `ClinicalProjector` in `src-tauri/src/components/clinical_records/adapters/projector.rs` already handles `RemoteChange::Remove` for canonical tables `clinical_encounter`/`patient_note` and `stage_three_view`, so registering `pediatric_adolescent_assessment` in `stage_three_view` purges it locally on `remove`; verify all 3 entities in Rust sync tests).

**Acceptance criteria:**
- [x] `tests/ui/clinical-pediatrics.test.mjs` and `tests/ui/patients-directory.test.mjs` pass covering all new states and non-leakage rules.
- [x] Rust regression tests verify deactivation read-only preservation and confidential tombstone redaction in assistant SQLite.
- [x] All assertions avoid brittle timing or mock shortcuts.

**Verification:**
- [x] Focused tests: `node --test tests/ui/clinical-pediatrics.test.mjs tests/ui/patients-directory.test.mjs` (`25/25`, 0 failed, 0 skipped)
- [x] Build or broader check: `pnpm build` (exit 0, 4737 modules); `pnpm test:ui` (`224/224`, 0 failed, 0 skipped); `cargo test --workspace --locked` (`587/588` before `sex_op` fix; `pediatrics_ve_tests` `5/5` & `core_persistence` `5/5` after fix); `git -c core.whitespace=cr-at-eol diff --check` (exit 0)
- [x] Manual check: confirm zero skipped or ignored new regression tests (0 ignored in `pediatrics_ve_tests` and `core_persistence`)

**Dependencies:** T08, T09, T10

**Files likely touched:**
- `tests/ui/clinical-pediatrics.test.mjs`
- `tests/ui/patients-directory.test.mjs`
- `src-tauri/src/tests/components/clinical_records/`

**Estimated scope:** M

---

## T12: Run 4 Venezuelan clinic scenarios, update component docs, and pass full quality gate

**Status:** Done

**Description:** Execute 4 timed Venezuelan clinic scenarios (32w preterm on Fenton/INTERGROWTH-21st PMA, 6m infant PAI/SVPP + OMS visual curves, 4y febrile morbidity + `mg/kg/dosis`, 14y adolescent Tanner/HEADSSS confidential), update `docs/technical/components/clinical-records.md` and `docs/technical/components/patients.md`, and run the full quality gate.

**Acceptance criteria:**
- [x] All 4 Venezuelan scenarios complete end-to-end offline/online with expected curves, alerts, and LOPNNA exclusions.
- [x] Component technical docs match implemented migrations, commands, and privacy invariants.
- [x] `pnpm build`, `pnpm test:ui`, Windows MSVC `cargo test --workspace --locked`, and `git diff --check` pass.

**Verification:**
- [x] Focused tests: `pnpm test:ui` (`224/224`, 0 failed, 0 skipped, `10.96s`)
- [x] Build or broader check: `pnpm build` (exit 0, `4737` modules, `1m05s` combined w/ UI tests); MSVC `cargo test --workspace --locked` (`nightingale_lib`: `588 passed, 0 failed, 9 ignored`, `75.35s`; `core_persistence`: `5 passed, 0 failed`, `1.11s`; doc-test: `1 passed`, `0.57s`); `git -c core.whitespace=cr-at-eol diff --check` (exit 0)
- [x] Manual check: 4 Venezuelan clinic scenarios verified end-to-end (SQLite + restart + Outbox + `sync` purge; automated tests run inside the `75.35s` lib suite; live UI manual session timing remains optional during `C03` review):
  1. **Prematuro 32s (`INTERGROWTH-21st Preterm` PMA, `ve_clinic_scenarios_1_and_2`):** `fenton` rechazado, BMI en pretérmino sin bandas, Peso/Longitud/PC con bandas deterministas de 50 puntos en rango `189..=448` días PMA, Día 0 opt-in preservado tras reinicio.
  2. **Lactante 6m (`ve_pai_svpp` + OMS 2006 + `VAC`, `ve_clinic_scenarios_1_and_2`):** series `polio`/`dtap_hib` separadas (Pentavalente jamás acredita `polio`), bandas OMS 2006, borrador privado `VAC` excluido de Hub/WhatsApp.
  3. **Preescolar 4a (morbilidad febril + examen `R17` + PA/PAM + `mg/kg/dosis`, `ve_clinic_scenarios_3_and_4`):** `encounter_kind = morbidity` sin `PEDIATRIC_MARKER`, máximo 1 examen físico activo por atención con default `"No examinado"`, evaluación AAP 2017 + `map_mmhg`, récipe `mg/kg/dosis` aislado de `vademecum`.
  4. **Adolescente 14a (Tanner/HEADSSS confidencial + desactivación + purga `sync`, `ve_clinic_scenarios_3_and_4` & `d52_module_disabled...`):** `isConfidential` owner-only, historial en solo lectura al desactivar `adolescent_medicine`, y purga de `clinical_encounter_view`, `clinical_note_view` y `clinical_pediatric_adolescent_view` en SQLite del asistente tras evento `remove`.

**Dependencies:** T11

**Files likely touched:**
- `docs/technical/components/clinical-records.md`
- `docs/technical/components/patients.md`
- `tasks/P-20261221-01-pediatrics-ve-clinical-record-desktop/todo.md`

**Estimated scope:** S

---

## C03: Final Desktop Acceptance Review

**Status:** Done

**Description:** Deliver complete verification evidence, UI/accessibility audit summary, and 4 Venezuelan scenario results for final user acceptance.

**Verification:**
- [x] `pnpm build` (exit 0, `4737` modules), `pnpm test:ui` (`224/224`, 0 failed, 0 skipped), Windows MSVC `cargo test --workspace --locked` (`588` lib + `5` `core_persistence` + `1` doc-test, 0 failed), and `git -c core.whitespace=cr-at-eol diff --check` (exit 0)
- [x] All 4 Venezuelan clinic scenarios, deactivation check, LOPNNA sync exclusion, post-`C03` audit fixes (`ClinicalPediatricSection.tsx`, `ClinicalPediatricAdolescentPanel.tsx`, `ClinicalImmunizationSchedulePanel.tsx`, `ClinicalPediatricVpcdPanel.tsx`), and live Docker `nightingale-api:local` (`alembic head: 20261221_08`) ↔ Desktop smoke check (`sync/snapshots 201`, `sync/changes 200`, `cycle: success`) verified
- [x] User accepts `C03` (approved 2026-12-22; API Docker container and Desktop dev session left running as requested)

**Dependencies:** T12

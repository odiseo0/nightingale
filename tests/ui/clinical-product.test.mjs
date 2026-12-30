import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  EMPTY_BATCH_VITALS,
  buildBatchVitalsInputs,
  hasAnyBatchVital,
} from "../../src/features/clinical/vitals-batch-helpers.ts";
import { buildDischargeBundleCandidates } from "../../src/features/clinical/discharge-bundle-helpers.ts";
import {
  buildInitialReportResultInputs,
  createEmptyInitialResultRow,
} from "../../src/features/clinical/report-results-helpers.ts";
import {
  consumeClinicalDocumentPrefill,
  sanitizeDocumentEncounterId,
  saveClinicalDocumentPrefill,
} from "../../src/features/clinical/document-prefill.ts";
const page=[readFileSync('src/features/clinical/ClinicalRecordPage.tsx','utf8'),readFileSync('src/features/clinical/clinical-record-loader.ts','utf8'),readFileSync('src/features/clinical/ClinicalRecordSectionView.tsx','utf8')].join('\n');const editor=[readFileSync('src/features/clinical/ClinicalEditorPage.tsx','utf8'),readFileSync('src/features/clinical/ClinicalEditorEncounterFields.tsx','utf8'),readFileSync('src/features/clinical/ClinicalEditorContextSidebar.tsx','utf8'),readFileSync('src/features/clinical/ClinicalEditorModals.tsx','utf8'),readFileSync('src/features/clinical/ClinicalProfileSection.tsx','utf8'),readFileSync('src/features/clinical/ClinicalRiskModals.tsx','utf8'),readFileSync('src/features/clinical/ClinicalBackgroundModals.tsx','utf8')].join('\n');const team=readFileSync('src/features/settings/TeamClinicalSettingsPage.tsx','utf8');const routes=readFileSync('src/App.tsx','utf8');
test('La ficha real filtra permisos Rust y distingue errores de listas vacías',()=>{assert.match(page,/getClinicalAccess/);assert.match(page,/canReadSection/);assert.match(page,/role="alert"/);assert.match(page,/No hay datos clínicos descargados/);assert.doesNotMatch(page,/none_known.*length/);});
test('El historial real se presenta como estado actual local y por referencias',()=>{assert.match(page,/no una historia completa/);assert.match(page,/sourceSection/);assert.doesNotMatch(page,/String\(item\.(body|substance|value)\)/);});
test('Los editores reales conservan campos y confirman solo persistencia local',()=>{for(const field of['sexAtBirth','onsetDate','reactionDescription','body','relatedPersonDescription','attendingProfessionalId','recordKind'])assert.match(editor,new RegExp(field));assert.match(editor,/Guardar confirma persistencia local, no aceptación remota/);assert.match(editor,/setError\(clinicalErrorMessage/);assert.match(editor,/beforeunload/);});
test('Las rutas clínicas y el enlace administrativo existen en el producto',()=>{assert.match(routes,/paciente\/:patientId\/clinica/);assert.match(routes,/permisos-clinicos/);const adminRecord=[readFileSync('src/features/patients/PatientRecordPage.tsx','utf8'),readFileSync('src/features/patients/PatientRecordHeader.tsx','utf8')].join('\n');assert.match(adminRecord,/Registro clínico/);});
test('Permisos clínicos es online y exclusivo del propietario',()=>{assert.match(team,/role!=="owner"/);assert.match(team,/setMemberClinicalPermissions/);assert.match(team,/expectedMembershipVersion/);assert.match(team,/solo con conexión/);assert.match(team,/<option value="none">Sin acceso<\/option>/);assert.match(team,/<option value="read">Lectura<\/option>/);assert.match(team,/<option value="read_write">Lectura y escritura<\/option>/);assert.match(team,/<option value="granted">Permitido<\/option>/);assert.equal((team.match(/<option value=/g)||[]).length,7);});

test("T14: comandos batch clínicos registrados en Rust/ACL, carga paralela en ficha y ClinicalInvalidateModal unificado", () => {
  const loader = readFileSync("src/features/clinical/clinical-record-loader.ts", "utf8");
  const recordPage = readFileSync("src/features/clinical/ClinicalRecordPage.tsx", "utf8");
  const clinicalApi = readFileSync("src/shared/api/clinical.ts", "utf8");
  const libRs = readFileSync("src-tauri/src/lib.rs", "utf8");
  const buildRs = readFileSync("src-tauri/build.rs", "utf8");
  const caps = readFileSync("src-tauri/capabilities/default.json", "utf8");

  assert.match(loader, /await Promise\.all\(tasks\)/);
  assert.match(recordPage, /loadClinicalSectionsInParallel/);
  assert.match(recordPage, /onlySections\?: ChartSectionId\[\]/);

  for (const modalFile of [
    "src/features/clinical/ClinicalRiskModals.tsx",
    "src/features/clinical/ClinicalBackgroundModals.tsx",
    "src/features/clinical/ClinicalMeasurementModals.tsx",
    "src/features/clinical/ClinicalMedicationModals.tsx",
    "src/features/clinical/CarePlanCoreModals.tsx",
  ]) {
    const src = readFileSync(modalFile, "utf8");
    assert.match(src, /<ClinicalInvalidateModal\b/, `${modalFile} debe delegar a ClinicalInvalidateModal`);
  }

  for (const [cmd, perm] of [
    ["clinical_record_measurements_batch", "allow-clinical-record-measurements-batch"],
    ["clinical_record_immunizations_batch", "allow-clinical-record-immunizations-batch"],
    ["clinical_add_diagnostic_report_results_batch", "allow-clinical-add-diagnostic-report-results-batch"],
  ]) {
    assert.ok(clinicalApi.includes(cmd), `Falta ${cmd} en src/shared/api/clinical.ts`);
    assert.ok(libRs.includes(cmd), `Falta ${cmd} en src-tauri/src/lib.rs`);
    assert.ok(buildRs.includes(`"${cmd}"`), `Falta ${cmd} en src-tauri/build.rs`);
    assert.ok(caps.includes(`"${perm}"`), `Falta ${perm} en src-tauri/capabilities/default.json`);
  }
});

test("T15: signos vitales en lote (R17 + cotas fisiológicas), puente A02/D52/D62, récipes en Medicación y Plan A/B/C sin UUIDv7 manual", () => {
  const visitModal = readFileSync("src/features/clinical/ClinicalVisitModals.tsx", "utf8");
  const consultWorkspace = readFileSync("src/features/clinical/ClinicalConsultationWorkspace.tsx", "utf8");
  const consultModal = readFileSync("src/features/clinical/ClinicalGeneralConsultationModal.tsx", "utf8");
  const consultDocs = readFileSync("src/features/clinical/ConsultationDocumentsPanel.tsx", "utf8");
  const editorPage = readFileSync("src/features/clinical/ClinicalEditorPage.tsx", "utf8");
  const medsSection = readFileSync("src/features/clinical/ClinicalMedicationsSection.tsx", "utf8");
  const careCore = readFileSync("src/features/clinical/CarePlanCoreModals.tsx", "utf8");
  const careSection = readFileSync("src/features/clinical/ClinicalCarePlansSection.tsx", "utf8");

  // R17: EMPTY_BATCH_VITALS strictly empty and physiological bounds match Rust domain.rs
  assert.equal(hasAnyBatchVital(EMPTY_BATCH_VITALS), false);
  for (const val of Object.values(EMPTY_BATCH_VITALS)) {
    assert.equal(val, "");
  }
  assert.ok(
    buildBatchVitalsInputs({
      draft: { ...EMPTY_BATCH_VITALS, systolic: "80", diastolic: "120" },
      patientId: "p1",
      measuredAtIso: "2026-12-30T10:00:00Z",
    }).error,
  );
  assert.ok(
    buildBatchVitalsInputs({
      draft: { ...EMPTY_BATCH_VITALS, systolic: "350", diastolic: "80" },
      patientId: "p1",
      measuredAtIso: "2026-12-30T10:00:00Z",
    }).error,
  );
  assert.ok(
    buildBatchVitalsInputs({
      draft: { ...EMPTY_BATCH_VITALS, oxygenSaturation: "105" },
      patientId: "p1",
      measuredAtIso: "2026-12-30T10:00:00Z",
    }).error,
  );
  assert.ok(
    buildBatchVitalsInputs({
      draft: { ...EMPTY_BATCH_VITALS, temperature: "15" },
      patientId: "p1",
      measuredAtIso: "2026-12-30T10:00:00Z",
    }).error,
  );
  assert.ok(
    buildBatchVitalsInputs({
      draft: { ...EMPTY_BATCH_VITALS, height: "30" },
      patientId: "p1",
      measuredAtIso: "2026-12-30T10:00:00Z",
    }).error,
  );
  const valid = buildBatchVitalsInputs({
    draft: {
      ...EMPTY_BATCH_VITALS,
      systolic: "120",
      diastolic: "80",
      heartRate: "72",
      oxygenSaturation: "98",
      weight: "68.5",
      height: "172",
    },
    patientId: "p1",
    measuredAtIso: "2026-12-30T10:00:00Z",
  });
  assert.equal(valid.error, null);
  assert.equal(valid.inputs.length, 5);
  assert.equal(valid.inputs[0].unit, "mm[Hg]");
  assert.equal(valid.inputs[1].unit, "/min");
  assert.equal(valid.inputs[2].unit, "%");
  assert.equal(valid.inputs[3].unit, "kg");
  assert.equal(valid.inputs[4].unit, "cm");

  // A02 document-prefill behavioral roundtrip with strict patientId & kind scoping
  const store = new Map();
  const prevStorage = globalThis.sessionStorage;
  globalThis.sessionStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  try {
    saveClinicalDocumentPrefill({
      patientId: "pat-1",
      kind: "prescription",
      indications: "Acetaminofén 500 mg c/8h",
      encounterId: "enc-1",
    });
    assert.equal(consumeClinicalDocumentPrefill("pat-2", "prescription"), null);
    assert.equal(consumeClinicalDocumentPrefill("pat-1", "diagnostic_order"), null);
    const consumed = consumeClinicalDocumentPrefill("pat-1", "prescription");
    assert.deepEqual(consumed, {
      patientId: "pat-1",
      kind: "prescription",
      indications: "Acetaminofén 500 mg c/8h",
      encounterId: "enc-1",
    });
    assert.equal(consumeClinicalDocumentPrefill("pat-1", "prescription"), null);
  } finally {
    globalThis.sessionStorage = prevStorage;
  }

  assert.match(visitModal, /professionals\.length !== 1/);
  assert.match(visitModal, /clinicalLockStatus === "closed"/);
  assert.match(visitModal, /<ClinicalVitalsBatchFieldset\b/);
  assert.match(visitModal, /!isAdolescentConfidential/);
  assert.match(visitModal, /handleBridgeToDocument/);
  assert.match(visitModal, /Crear borrador de récipe con estas indicaciones/);
  assert.match(visitModal, /Crear borrador de orden con estas indicaciones/);
  assert.match(visitModal, /ICE \/ SOCRATES/);

  // D52 confidentiality guards across consultation & clinical editor
  assert.match(consultWorkspace, /isConfidentialEncounter=\{c\.isConfidentialEncounter\}/);
  assert.match(consultModal, /isConfidentialEncounter=\{c\.isConfidentialEncounter\}/);
  assert.match(consultDocs, /const effectiveCanDraft = canDraft && !isConfidentialEncounter/);
  assert.match(consultDocs, /syncAndEmitClinicalDocument/);
  assert.match(editorPage, /recordMeasurementsBatch/);
  assert.match(editorPage, /encounter:\s*isConfidential \? null : link/);

  assert.match(medsSection, /Récipes emitidos/);
  assert.match(medsSection, /reviewDeclaredMedication/);
  assert.match(medsSection, /viewMode === "prescriptions" \? null :/);
  assert.match(medsSection, /className=\{canInlineReview \? "chart-record-row" : undefined\}/);
  assert.match(medsSection, /aria-label=\{`Marcar \$\{st\.medicationName\} como revisada`\}/);

  const coreCss = readFileSync(new URL("../../src/styles/clinical-core.css", import.meta.url), "utf8");
  assert.match(coreCss, /\.chart-record-row\s*\{[^}]*display:\s*flex;/s);
  assert.match(coreCss, /\.chart-record-row > \.chart-record-button\.btn\s*\{[^}]*inline-size:\s*auto;/s);
  assert.match(coreCss, /\.chart-record-row-action\.btn\s*\{[^}]*flex:\s*none;/s);
  assert.match(coreCss, /@media\s*\(max-width:\s*44rem\),\s*\(pointer:\s*coarse\)\s*\{[^}]*\.chart-record-row-action\.btn[^}]*min-block-size:\s*44px;/s);

  assert.doesNotMatch(careCore, /care-plan-alt-group-id|Generar UUIDv7|Ej\. UUIDv7/);
  assert.match(careCore, /Nuevo grupo de alternativas/);
  assert.match(careSection, /completeCarePlanAction/);
});

test("T16: Vademécum en récipe, emisión 1-clic, auto-refresco push pending y Paquete de Egreso PDF oficial", () => {
  const rxModal = readFileSync(new URL("../../src/features/clinical/ClinicalPrescriptionEditorModal.tsx", import.meta.url), "utf8");
  const lifecycleModals = readFileSync(new URL("../../src/features/clinical/ClinicalDocumentLifecycleModals.tsx", import.meta.url), "utf8");
  const preview = readFileSync(new URL("../../src/features/clinical/ClinicalDocumentPreview.tsx", import.meta.url), "utf8");
  const docsSection = readFileSync(new URL("../../src/features/clinical/ClinicalDocumentsSection.tsx", import.meta.url), "utf8");
  const bundleModal = readFileSync(new URL("../../src/features/clinical/ClinicalDischargeBundleModal.tsx", import.meta.url), "utf8");

  assert.match(rxModal, /<ClinicalVademecumMedicationField\b/);
  assert.match(rxModal, /fields\.strength/);
  assert.match(rxModal, /fields\.dosageForm/);

  assert.match(lifecycleModals, /syncAndEmitClinicalDocument/);
  assert.doesNotMatch(lifecycleModals, /disabled=\{needsSyncFirst \|\| busy\}/);

  assert.match(preview, /subscribeSyncUpdates/);
  assert.match(preview, /busyRef\.current/);
  assert.match(preview, /requestGenRef\.current/);
  assert.match(preview, /activeArtifact\?\.status === "ready" \|\| isPendingArtifact/);
  assert.doesNotMatch(preview, /\bsetInterval\s*\(/);

  assert.match(docsSection, /Paquete de egreso/);
  assert.match(docsSection, /<ClinicalDischargeBundleModal\b/);
  assert.match(docsSection, /<details className="cd-more-create"/);

  assert.match(bundleModal, /openClinicalDocumentsDischargeBundlePdf/);
  assert.match(bundleModal, /busyRef\.current/);
  assert.match(bundleModal, /requestGenRef\.current/);
  assert.match(bundleModal, /c\.status === "ready" \|\| c\.status === "pending"/);
  assert.doesNotMatch(bundleModal, /item\.status !== "ready"/);
  assert.doesNotMatch(bundleModal, /window\.print/);

  // D52: Shared sanitizeDocumentEncounterId behavioral & regression coverage across all 6 clinical document modals.
  const sampleEncounters = [
    { accepted: { state: { encounterId: "enc-valid", recordStatus: "valid", isAdolescentConfidential: false } } },
    { accepted: { state: { encounterId: "enc-conf", recordStatus: "valid", isAdolescentConfidential: true } } },
    {
      accepted: { state: { encounterId: "enc-prov-conf", recordStatus: "valid", isAdolescentConfidential: false } },
      provisional: { state: { encounterId: "enc-prov-conf", recordStatus: "valid", isAdolescentConfidential: true } },
    },
    { accepted: { state: { encounterId: "enc-err", recordStatus: "entered-in-error", isAdolescentConfidential: false } } },
  ];
  assert.equal(sanitizeDocumentEncounterId(null, sampleEncounters), "");
  assert.equal(sanitizeDocumentEncounterId("   ", sampleEncounters), "");
  assert.equal(sanitizeDocumentEncounterId("enc-valid", sampleEncounters), "enc-valid");
  assert.equal(sanitizeDocumentEncounterId("enc-conf", sampleEncounters), "");
  assert.equal(sanitizeDocumentEncounterId("enc-prov-conf", sampleEncounters), "");
  assert.equal(sanitizeDocumentEncounterId("enc-err", sampleEncounters), "");
  // Hidden confidential encounter (stripped by Rust is_hidden_confidential for non-owners):
  assert.equal(sanitizeDocumentEncounterId("enc-hidden-conf", sampleEncounters), "");
  assert.equal(sanitizeDocumentEncounterId("enc-hidden-conf", [], true), "");
  // User without encounters: read permission (encountersLoaded = false, list empty) preserves valid links:
  assert.equal(sanitizeDocumentEncounterId("enc-unloaded", [], false), "enc-unloaded");
  assert.equal(sanitizeDocumentEncounterId("enc-unloaded", []), "enc-unloaded");
  // Optional recordStatus omitted on non-confidential candidate must not falsely reject:
  assert.equal(
    sanitizeDocumentEncounterId("enc-opt", [{ accepted: { state: { encounterId: "enc-opt" } } }]),
    "enc-opt",
  );
  assert.match(docsSection, /canReadEncounters=\{canReadEncounters\}/);
  const sectionView = readFileSync(new URL("../../src/features/clinical/ClinicalRecordSectionView.tsx", import.meta.url), "utf8");
  assert.match(sectionView, /canReadEncounters=\{canReadSection\(permissions\.encounters\)\}/);
  assert.match(
    sectionView,
    /<ClinicalDocumentsSection[\s\S]*?canReadEncounters=\{canReadSection\(permissions\.encounters\)\s*&&\s*!sectionErrors\.encounters\}/,
  );

  for (const modalFile of [
    "ClinicalPrescriptionEditorModal.tsx",
    "ClinicalDiagnosticOrderEditorModal.tsx",
    "ClinicalInformedConsentEditorModal.tsx",
    "ClinicalParentGuidanceEditorModal.tsx",
    "ClinicalVaccinationCertificateEditorModal.tsx",
    "ClinicalGeneralDocumentEditorModal.tsx",
  ]) {
    const src = readFileSync(new URL(`../../src/features/clinical/${modalFile}`, import.meta.url), "utf8");
    assert.match(src, /sanitizeDocumentEncounterId\(/, `${modalFile} debe sanear encounterId con sanitizeDocumentEncounterId`);
    assert.ok(src.split(/\r?\n/).length <= 1000, `${modalFile} no debe superar 1000 líneas`);
  }
  const generalDocModal = readFileSync(new URL("../../src/features/clinical/ClinicalGeneralDocumentEditorModal.tsx", import.meta.url), "utf8");
  assert.match(generalDocModal, /e\.recordStatus === "valid" && !e\.isAdolescentConfidential/);

  // Responsive .cd-more-create-menu positioning for empty-state and mobile viewports.
  const docsCss = readFileSync(new URL("../../src/styles/clinical-documents.css", import.meta.url), "utf8");
  assert.match(docsCss, /\.cd-empty-state \.cd-more-create-menu\s*\{[^}]*left:\s*0;[^}]*right:\s*auto;/s);
  assert.match(docsCss, /@media\s*\(max-width:\s*44rem\)\s*\{[^}]*\.cd-more-create-menu\s*\{[^}]*max-width:\s*calc\(100vw - 2rem\)/s);

  // Behavioral test of buildDischargeBundleCandidates (order + ready/pending + skip draft)
  const candidates = buildDischargeBundleCandidates([
    {
      documentId: "d-draft",
      accepted: null,
      provisional: null,
      operations: [],
      hasPendingChanges: false,
      visible: {
        id: "d-draft",
        documentType: "prescription",
        status: "draft",
        issuedDate: null,
        issuedAt: null,
        artifacts: [],
      },
    },
    {
      documentId: "d-rx",
      accepted: null,
      provisional: null,
      operations: [],
      hasPendingChanges: false,
      visible: {
        id: "d-rx",
        documentType: "prescription",
        status: "issued",
        documentNumber: "REC-001",
        issuedDate: "2026-12-30",
        issuedAt: "2026-12-30T10:00:00Z",
        artifacts: [
          { copyKind: "pharmacy", status: "ready" },
          { copyKind: "patient", status: "pending" },
        ],
      },
    },
  ]);
  assert.equal(candidates.length, 2);
  assert.equal(candidates[0].copyKind, "pharmacy");
  assert.equal(candidates[0].status, "ready");
  assert.equal(candidates[1].copyKind, "patient");
  assert.equal(candidates[1].status, "pending");
});

test("T17: adjuntos >47KB sin límite legacy, informes multi-fila atómicos e historial con auto-filtrado", () => {
  const attachments = readFileSync(new URL("../../src/features/clinical/ClinicalReportAttachmentsPanel.tsx", import.meta.url), "utf8");
  const reportModals = readFileSync(new URL("../../src/features/clinical/ClinicalDiagnosticReportModals.tsx", import.meta.url), "utf8");
  const initialResults = readFileSync(new URL("../../src/features/clinical/ClinicalReportInitialResultsFieldset.tsx", import.meta.url), "utf8");
  const historyPanel = readFileSync(new URL("../../src/features/clinical/ClinicalHistoryPanel.tsx", import.meta.url), "utf8");

  assert.doesNotMatch(attachments, /MAX_OPERATION_BYTES|estimateUploadEnvelopeBytes|45 KB/);
  assert.match(attachments, /15 MB/);

  assert.match(reportModals, /<ClinicalReportInitialResultsFieldset\b/);
  assert.match(reportModals, /addDiagnosticReportResultsBatch/);
  assert.match(initialResults, /Agregar analito/);
  assert.match(initialResults, /Quitar analito \$\{row\.analyteName\.trim\(\)\}/);
  assert.match(initialResults, /Quitar analito \$\{idx \+ 1\}/);

  assert.doesNotMatch(historyPanel, /Aplicar filtros/);
  assert.match(historyPanel, /!entry\.isConfidential && entry\.details\.length > 0/);
  assert.doesNotMatch(attachments, /Pendiente de subida/);

  // Behavioral test of buildInitialReportResultInputs (skips blank rows, validates numeric unit, builds batch)
  const blankRow = createEmptyInitialResultRow("r1");
  const badNumeric = { ...createEmptyInitialResultRow("r2"), analyteName: "Glucosa", value: "95", unit: "" };
  const okNumeric = { ...createEmptyInitialResultRow("r3"), analyteName: "Hemoglobina", value: "13.5", unit: "g/dL" };
  assert.ok(
    buildInitialReportResultInputs({ rows: [blankRow, badNumeric], patientId: "p1", reportId: "rep-1" }).error,
  );
  const okBatch = buildInitialReportResultInputs({
    rows: [blankRow, okNumeric],
    patientId: "p1",
    reportId: "rep-1",
  });
  assert.equal(okBatch.error, null);
  assert.equal(okBatch.inputs.length, 1);
  assert.equal(okBatch.inputs[0].analyteName, "Hemoglobina");
  assert.equal(okBatch.inputs[0].unit, "g/dL");
});

test("T18: aceleradores de especialidades (pills R17, vacunas en lote, sexAtBirth, odontograma rápido, Realizada hoy y tope AAPD)", () => {
  const physExam = readFileSync(new URL("../../src/features/clinical/ClinicalPediatricPhysicalExamPanel.tsx", import.meta.url), "utf8");
  const devPanel = readFileSync(new URL("../../src/features/clinical/ClinicalPediatricDevelopmentPanel.tsx", import.meta.url), "utf8");
  const immPanel = readFileSync(new URL("../../src/features/clinical/ClinicalImmunizationSchedulePanel.tsx", import.meta.url), "utf8");
  const immBatch = readFileSync(new URL("../../src/features/clinical/ClinicalImmunizationBatchModal.tsx", import.meta.url), "utf8");
  const adolescent = readFileSync(new URL("../../src/features/clinical/ClinicalPediatricAdolescentPanel.tsx", import.meta.url), "utf8");
  const dentalSec = readFileSync(new URL("../../src/features/clinical/ClinicalDentalSection.tsx", import.meta.url), "utf8");
  const dentalQuick = readFileSync(new URL("../../src/features/clinical/ClinicalDentalQuickFindingBar.tsx", import.meta.url), "utf8");
  const dentalModals = readFileSync(new URL("../../src/features/clinical/ClinicalDentalModals.tsx", import.meta.url), "utf8");
  const dentalSessions = readFileSync(new URL("../../src/features/clinical/ClinicalDentalSessionsPanel.tsx", import.meta.url), "utf8");

  assert.match(physExam, /SYSTEM_PILL_LABELS/);
  assert.match(physExam, /!isUnexamined &&/);
  assert.match(physExam, /todayCandidate/);
  assert.match(physExam, /civilOfInstant\(zone, e\.occurredAt\)/);
  assert.doesNotMatch(physExam, /civilOfInstant\(e\.occurredAt,\s*zone\)/);

  assert.match(devPanel, /aria-pressed=\{value === k\}/);

  assert.match(immPanel, /Vacunas de hoy en lote/);
  assert.match(immBatch, /recordImmunizationsBatch/);
  assert.match(immBatch, /selected:\s*false/);
  assert.match(immBatch, /recordKind === "administered_here" && encounterId/);
  assert.match(immBatch, /civilOfInstant\(zone, s\.occurredAt\)/);
  assert.doesNotMatch(immBatch, /civilOfInstant\(s\.occurredAt,\s*zone\)/);

  assert.match(adolescent, /sexAtBirth !== "male"/);
  assert.match(adolescent, /sexAtBirth !== "female"/);

  assert.match(dentalSec, /<ClinicalDentalQuickFindingBar\b/);
  assert.match(dentalQuick, /<section\s+className="dental-quick-bar"\s+aria-label=\{/);
  assert.doesNotMatch(dentalQuick, /<div\s+className="dental-quick-bar"\s+aria-label=/);
  assert.match(dentalQuick, /recordDentalFinding/);
  assert.match(dentalQuick, /aria-label=\{s\.label\}/);
  assert.match(dentalModals, /Realizada hoy/);
  assert.match(dentalSessions, /evaluateLocalDentalAnestheticCeiling/);
  assert.match(dentalSessions, /Referencia AAPD/);

  // CSS cascade: coarse/mobile 44px touch target for .dental-quick-chip must come after base 28px rule.
  const dentalCss = readFileSync(new URL("../../src/styles/clinical-dental.css", import.meta.url), "utf8");
  const baseChipIdx = dentalCss.indexOf(".dental-quick-chip {\n  min-block-size: 28px;");
  const baseChipIdxCrlf = dentalCss.indexOf(".dental-quick-chip {\r\n  min-block-size: 28px;");
  const resolvedBaseIdx = Math.max(baseChipIdx, baseChipIdxCrlf);
  const coarseChipIdx = dentalCss.lastIndexOf(".dental-quick-chip {\n    min-block-size: 44px;");
  const coarseChipIdxCrlf = dentalCss.lastIndexOf(".dental-quick-chip {\r\n    min-block-size: 44px;");
  const resolvedCoarseIdx = Math.max(coarseChipIdx, coarseChipIdxCrlf);
  assert.ok(resolvedBaseIdx >= 0 && resolvedCoarseIdx > resolvedBaseIdx);

  // Concurrency: ClinicalRecordPage separates fullLoadGenRef from per-section sectionGenRef and bumps ALL_LOADER_SECTIONS on full load.
  const recordPage = readFileSync(new URL("../../src/features/clinical/ClinicalRecordPage.tsx", import.meta.url), "utf8");
  assert.match(recordPage, /fullLoadGenRef/);
  assert.match(recordPage, /sectionGenRef/);
  assert.match(recordPage, /for\s*\(const sec of ALL_LOADER_SECTIONS\)/);
});

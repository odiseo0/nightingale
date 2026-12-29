import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  changedVitalsToRecord,
  computeAdultBmi,
  computeInclusiveRestDays,
  createDefaultGeneralExamDraft,
  isGeneralMedicineMode,
  preloadTodayVitals,
} from "../../src/features/clinical/consultation-helpers.ts";
import {
  canShareDocumentInHub,
} from "../../src/features/clinical/document-helpers.ts";
import {
  countConfidentialRecords,
  filterPrintableEncounterDiagnoses,
} from "../../src/features/clinical/history-print-helpers.ts";
import {
  serializeEncounterIndications,
} from "../../src/features/clinical/care-helpers.ts";
import {
  matchesHistoryFilters,
  normalizeHistoryEntityType,
  normalizeRemoteHistoryItems,
  resolveHistoryEntry,
  statusLabelForHistoryReference,
} from "../../src/features/clinical/history-timeline-helpers.ts";

test("Prueba de una tarde end-to-end helper flow and LOPNNA print filtering", () => {
  // 1. GP mode (empty enabled_specialty_modules)
  assert.equal(isGeneralMedicineMode([]), true);

  // 2. Assistant recorded BP today at triage; GP opens consultation -> preloaded, no duplicate.
  const preloaded = preloadTodayVitals(
    [
      {
        measurementId: "triage-bp",
        kind: "blood_pressure",
        systolicValue: 138,
        diastolicValue: 86,
        value: null,
        unit: "mmHg",
        measuredAt: "2026-12-28T14:00:00Z",
        recordStatus: "valid",
      },
    ],
    "2026-12-28",
    "UTC",
  );
  assert.equal(preloaded.draft.systolic, "138");
  assert.equal(changedVitalsToRecord(preloaded.draft, preloaded.sources).length, 0);

  // 3. GP adds weight & height -> informative BMI only, only weight & height written.
  const withAnthro = { ...preloaded.draft, weight: "78", height: "172" };
  assert.equal(computeAdultBmi(withAnthro.weight, withAnthro.height)?.formatted, "26.4");
  const changed = changedVitalsToRecord(withAnthro, preloaded.sources);
  assert.deepEqual(changed.map((c) => c.kind).sort(), ["height", "weight"]);

  // 4. Adult exam starts unexamined and updates only evaluated systems.
  const exam = createDefaultGeneralExamDraft();
  assert.equal(exam.cardiopulmonaryStatus, "not_examined");
  exam.cardiopulmonaryStatus = "normal";

  // 5. Medical leave draft keeps restDays inclusive and Hub excluded.
  assert.equal(computeInclusiveRestDays("2026-12-28", "2026-12-29"), 2);
  assert.equal(canShareDocumentInHub("medical_leave"), false);
  assert.equal(canShareDocumentInHub("medical_certificate"), false);
  assert.equal(canShareDocumentInHub("specialist_referral"), false);

  // 6. LOPNNA confidentiality strictly hides confidential encounter diagnoses unless owner opts in.
  const dxRows = [
    {
      accepted: {
        version: 1,
        state: {
          diagnosisId: "dx-1",
          icd10Code: "I10",
          label: "Hipertensión esencial",
          isAdolescentConfidential: false,
          recordStatus: "valid",
        },
      },
      provisional: null,
      operations: [],
    },
    {
      accepted: {
        version: 1,
        state: {
          diagnosisId: "dx-2",
          icd10Code: "Z32",
          label: "Confidencial",
          isAdolescentConfidential: true,
          recordStatus: "valid",
        },
      },
      provisional: null,
      operations: [],
    },
  ];
  assert.equal(
    filterPrintableEncounterDiagnoses(dxRows, { isOwner: false, includeConfidential: true }).length,
    1,
  );
  assert.equal(
    filterPrintableEncounterDiagnoses(dxRows, { isOwner: true, includeConfidential: false }).length,
    1,
  );
  assert.equal(
    filterPrintableEncounterDiagnoses(dxRows, { isOwner: true, includeConfidential: true }).length,
    2,
  );
  // countConfidentialRecords counts confidential diagnoses without double-counting confidential encounters.
  const confEnc = [
    {
      accepted: { version: 1, state: { encounterId: "enc-c", isAdolescentConfidential: true, recordStatus: "valid" } },
      provisional: null,
      operations: [],
    },
  ];
  const confDx = [
    {
      accepted: { version: 1, state: { diagnosisId: "d-same", encounterId: "enc-c", isAdolescentConfidential: true, recordStatus: "valid" } },
      provisional: null,
      operations: [],
    },
    {
      accepted: { version: 1, state: { diagnosisId: "d-only", encounterId: "enc-open", isAdolescentConfidential: true, recordStatus: "valid" } },
      provisional: null,
      operations: [],
    },
  ];
  assert.equal(
    countConfidentialRecords({
      encounters: confEnc,
      notes: [],
      adolescentAssessments: [],
      encounterDiagnoses: confDx,
    }),
    2,
  );
});

test("strict boundary invariants: PatientsPage clean, print sheet includes CD-O02 and CIE-10, GP overview clean", () => {
  const patientsSrc = readFileSync("src/features/patients/PatientsPage.tsx", "utf8");
  assert.doesNotMatch(patientsSrc, /shared\/api\/clinical/);
  assert.doesNotMatch(patientsSrc, /clinical_/);
  assert.doesNotMatch(patientsSrc, /Icd10Picker|encounter_diagnoses|general_physical_exam/);

  const headerSrc = readFileSync("src/features/clinical/ClinicalRecordHeader.tsx", "utf8");
  assert.match(headerSrc, /!stripData\.pediatricsModuleActive/);
  assert.match(headerSrc, /generalMedicineMode \? "Nueva consulta" : "Registrar atención"/);
  assert.match(headerSrc, /formatGeneralPatientAge/);

  const overviewSrc = readFileSync("src/features/clinical/ClinicalOverviewPanel.tsx", "utf8");
  assert.match(overviewSrc, /Nueva consulta/);
  assert.match(overviewSrc, /Tendencias recientes/);
  assert.doesNotMatch(overviewSrc, /Tendencias recientes \(local-first\)/);
  assert.match(overviewSrc, /REPORT_KIND_LABELS/);
  assert.match(overviewSrc, /gp-overview-trends/);
  assert.match(overviewSrc, /generalMedicineMode && \(canMeasurements \|\| canDiagnosticReports\)/);

  const sheetSrc = readFileSync("src/features/clinical/ClinicalHistorySheet.tsx", "utf8");
  assert.match(sheetSrc, /filterPrintableEncounterDiagnoses/);
  assert.match(sheetSrc, /icd10Code/);
  assert.match(sheetSrc, /licenseMpps/);
  assert.match(sheetSrc, /medicalBoardNumber/);
  assert.match(sheetSrc, /history-print-credentials/);
  assert.doesNotMatch(sheetSrc, /mode === "general" && canReadEncounters/);

  const printModalSrc = readFileSync("src/features/clinical/ClinicalHistoryPrintModal.tsx", "utf8");
  assert.match(printModalSrc, /listEncounterDiagnoses/);
  assert.match(printModalSrc, /listGeneralPhysicalExams/);
  assert.match(printModalSrc, /encounterDiagnoses,/);
  assert.doesNotMatch(printModalSrc, /tabular-nums/);

  const recordPageSrc = readFileSync("src/features/clinical/ClinicalRecordPage.tsx", "utf8");
  assert.match(recordPageSrc, /<ClinicalGeneralConsultationModal/);
  assert.match(recordPageSrc, /initialAppointmentId=\{initialAppointmentId \?\? ""\}/);
  assert.match(recordPageSrc, /generalMedicineMode=\{enabledSpecialtyModules\.length === 0\}/);
  assert.match(recordPageSrc, /professional=\{professionalInfo\}/);

  const profileSecSrc = readFileSync("src/features/clinical/ClinicalProfileSection.tsx", "utf8");
  assert.match(profileSecSrc, /const showPerinatalSteps = Boolean\(pediatricsModuleActive && \(!isAdult \|\| hasExistingPerinatal\)\);/);
  assert.match(profileSecSrc, /\{showPerinatalSteps && \(\s*<ol className="patient-wizard-steps"/);
  assert.match(profileSecSrc, /\{showPerinatalSteps && stepIndex === 1 && \(/);
  assert.match(profileSecSrc, /\{showPerinatalSteps && stepIndex === 2 && \(/);

  const riskModalsSrc = readFileSync("src/features/clinical/ClinicalRiskModals.tsx", "utf8");
  assert.match(riskModalsSrc, /Icd10Picker/);
  assert.match(riskModalsSrc, /icd10Code/);
  assert.match(riskModalsSrc, /icd10Display/);

  const riskSectionSrc = readFileSync("src/features/clinical/ClinicalRiskSection.tsx", "utf8");
  assert.match(riskSectionSrc, /Código CIE-10/);
  assert.match(riskSectionSrc, /state\.icd10Code/);

  const visitsSrc = readFileSync("src/features/clinical/ClinicalVisitsSection.tsx", "utf8");
  const notesSrc = readFileSync("src/features/clinical/ClinicalNotesSection.tsx", "utf8");
  assert.match(visitsSrc, /<EncounterClinicalDetails/);
  assert.match(visitsSrc, /visit-soap-grid/);
  assert.match(visitsSrc, /visit-list-card/);
  assert.match(visitsSrc, /<ClinicalNotesSection/);
  assert.match(notesSrc, /chart-section-panel card clinical-notes-section/);

  const detailsSrc = readFileSync("src/features/clinical/EncounterClinicalDetails.tsx", "utf8");
  assert.match(detailsSrc, /visit-exam-grid/);
  assert.match(detailsSrc, /data-tone=\{isNormal \? "green" : "amber"\}/);
  assert.match(detailsSrc, /CheckCircle/);
  assert.match(detailsSrc, /WarningCircle/);
});

test("ClinicalHistoryPanel resolves human titles, routes exam/diagnosis to parent encounter, and uses .history-detail-card/.field--date", () => {
  const encRow = {
    accepted: {
      version: 1,
      state: {
        encounterId: "enc-1",
        reason: "Control de hipertensión",
        assessment: "Buena adherencia al tratamiento",
        historyPresentIllness: "Sin cefalea ni mareos",
        indications: null,
        findings: null,
        encounterKind: "general",
        recordStatus: "valid",
      },
    },
    provisional: null,
  };
  const examRow = {
    accepted: {
      version: 1,
      state: {
        examId: "exam-1",
        encounterId: "enc-1",
        generalAppearanceStatus: "normal",
        generalAppearanceNote: null,
        headEntStatus: "abnormal",
        headEntNote: "Orofaringe hiperémica",
        neckThyroidStatus: "not_examined",
        neckThyroidNote: null,
        cardiopulmonaryStatus: "not_examined",
        cardiopulmonaryNote: null,
        abdomenStatus: "not_examined",
        abdomenNote: null,
        genitourinaryStatus: "not_examined",
        genitourinaryNote: null,
        musculoskeletalExtremitiesStatus: "not_examined",
        musculoskeletalExtremitiesNote: null,
        neurologicalSkinStatus: "not_examined",
        neurologicalSkinNote: null,
        summaryNotes: "Hidratada",
        recordStatus: "valid",
      },
    },
    provisional: null,
  };
  const dxRow = {
    accepted: {
      version: 1,
      state: {
        diagnosisId: "dx-1",
        encounterId: "enc-1",
        diagnosisRole: "primary",
        icd10Code: "J02.9",
        icd10Display: "Faringitis aguda, no especificada",
        label: "Faringitis aguda",
        recordStatus: "valid",
      },
    },
    provisional: null,
  };

  const sources = {
    encounters: [encRow],
    generalPhysicalExams: [examRow],
    encounterDiagnoses: [dxRow],
  };

  const encEntry = resolveHistoryEntry(
    { entityType: "clinical_encounter", entityId: "enc-1", sourceSection: "encounters", occurredAt: "2026-12-29T10:00:00Z", version: 1, recordStatus: "valid" },
    sources,
  );
  assert.equal(encEntry.entityKindLabel, "Atención");
  assert.equal(encEntry.title, "Control de hipertensión");
  assert.equal(encEntry.targetEntityId, "enc-1");
  assert.equal(encEntry.hasLocalDetail, true);

  const examEntry = resolveHistoryEntry(
    { entityType: "general_physical_exam", entityId: "exam-1", sourceSection: "encounters", occurredAt: "2026-12-29T10:01:00Z", version: 1, recordStatus: "valid" },
    sources,
  );
  assert.equal(examEntry.entityKindLabel, "Examen físico");
  assert.equal(examEntry.title, "Examen físico adulto");
  assert.equal(examEntry.targetEntityId, "enc-1");
  assert.match(examEntry.preview, /Aspecto general: Normal/);

  const dxEntry = resolveHistoryEntry(
    { entityType: "encounter_diagnosis", entityId: "dx-1", sourceSection: "encounters", occurredAt: "2026-12-29T10:00:00Z", version: 1, recordStatus: "valid" },
    sources,
  );
  assert.equal(dxEntry.entityKindLabel, "Diagnóstico");
  assert.equal(dxEntry.title, "J02.9 · Faringitis aguda");
  assert.equal(dxEntry.targetEntityId, "enc-1");

  const dxRef = { entityType: "encounter_diagnosis", entityId: "dx-1", sourceSection: "encounters", occurredAt: "2026-12-29T10:00:00Z", version: 1, recordStatus: "valid" };
  assert.equal(matchesHistoryFilters(dxRef, dxEntry, { query: "j02.9 faringitis", sourceSection: "all", from: "", to: "" }), true);
  assert.equal(matchesHistoryFilters(dxRef, dxEntry, { query: "migraña", sourceSection: "all", from: "", to: "" }), false);

  const panelSrc = readFileSync("src/features/clinical/ClinicalHistoryPanel.tsx", "utf8");
  assert.match(panelSrc, /history-detail-card/);
  assert.match(panelSrc, /history-item-card/);
  assert.match(panelSrc, /field--date/);
  assert.match(panelSrc, /no una historia completa/);
  assert.match(panelSrc, /sourceSection/);

  const cssSrc = readFileSync("src/styles/clinical-core.css", "utf8");
  assert.match(cssSrc, /\.chart-date-filter > \.field--date/);
  assert.match(cssSrc, /\.history-detail-card\s*\{/);
});

test("Resumen clínico y Perfil clínico usan effectiveBirthDate como fallback para la edad", () => {
  const overviewSrc = readFileSync("src/features/clinical/ClinicalOverviewPanel.tsx", "utf8");
  const profileSrc = readFileSync("src/features/clinical/ClinicalProfileSection.tsx", "utf8");

  for (const [name, src] of [
    ["ClinicalOverviewPanel.tsx", overviewSrc],
    ["ClinicalProfileSection.tsx", profileSrc],
  ]) {
    assert.match(
      src,
      /const effectiveBirthDate = profile\?\.birthDate \|\| birthDate \|\| null;/,
      `${name} debe derivar effectiveBirthDate desde profile?.birthDate || birthDate || null`,
    );
    assert.match(
      src,
      /const ageText = formatClinicalAge\(\s*effectiveBirthDate,\s*profile\?\.ageYears \?\? null,\s*todayIso,\s*\);/,
      `${name} debe calcular ageText con effectiveBirthDate`,
    );
    assert.doesNotMatch(
      src,
      /formatClinicalAge\(\s*profile\.birthDate\b/,
      `${name} no debe depender solo de profile.birthDate para calcular ageText`,
    );
  }
  assert.match(
    profileSrc,
    /\{profile \|\| effectiveBirthDate \? \(/,
    "ClinicalProfileSection debe mostrar datos base cuando existe effectiveBirthDate aunque profile sea null",
  );
  assert.match(
    profileSrc,
    /\{profile && \(\s*<details\s+className="clinical-version-history"/,
    "ClinicalProfileSection debe mostrar el historial de versiones solo cuando existe profile",
  );
});

test("Historial clínico resuelve tipos patient_*, normaliza API remoto, filtra en TZ/fechas parciales y evita JSON/inglés", () => {
  const wrap = (state) => ({ accepted: { version: 1, state }, provisional: null });
  const serializedIndications = serializeEncounterIndications("Reposo relativo", [
    { name: "Losartán 50 mg", instructions: "1 tableta al día", author: "Dra. Demo", recordedAt: "2026-12-28T14:00:00Z" },
  ]);
  const sources = {
    encounters: [
      wrap({
        encounterId: "enc-conf",
        reason: "Control confidencial",
        assessment: "Estable",
        historyPresentIllness: null,
        indications: serializedIndications,
        findings: null,
        encounterKind: "general",
        isAdolescentConfidential: true,
        recordStatus: "valid",
      }),
    ],
    notes: [
      wrap({
        noteId: "note-1",
        body: "Paciente refiere mejoría de la cefalea",
        correctionReason: null,
        isAdolescentConfidential: true,
        recordStatus: "valid",
      }),
    ],
    conditions: [
      wrap({
        conditionId: "cond-1",
        name: "Hipertensión esencial",
        clinicalStatus: "active",
        icd10Code: "I10",
        icd10Display: "Hipertensión esencial (primaria)",
        recordStatus: "valid",
      }),
    ],
    allergies: [
      wrap({
        allergyId: "all-1",
        substance: "Penicilina",
        type: "allergy",
        reactionDescription: "Urticaria",
        recordStatus: "valid",
      }),
    ],
    measurements: [
      wrap({
        measurementId: "meas-1",
        kind: "heart_rate",
        value: 74,
        systolicValue: null,
        diastolicValue: null,
        recordStatus: "valid",
      }),
    ],
    immunizations: [
      wrap({
        immunizationId: "imm-1",
        vaccineName: "Influenza",
        route: "IM",
        bodySite: "Deltoides",
        locationText: null,
        recordStatus: "valid",
      }),
    ],
    antecedents: [
      wrap({
        antecedentId: "ant-1",
        content: "Apendicectomía en 2015",
        relatedPersonDescription: null,
        recordStatus: "valid",
      }),
    ],
    diagnosticReports: [
      wrap({
        reportId: "rep-1",
        sourceName: "Hematología completa",
        reportKind: "laboratory",
        clinicalSummary: null,
        recordStatus: "valid",
      }),
    ],
    carePlans: [
      wrap({
        planId: "plan-1",
        title: "Plan antihipertensivo",
        planStatus: "active",
        purpose: null,
        recordStatus: "valid",
      }),
    ],
    specialtyTemplates: [
      wrap({
        templateId: "tpl-1",
        name: "Hábitos",
        fields: [{ fieldKey: "tabaco", label: "Tabaquismo", fieldKind: "boolean", required: false }],
      }),
    ],
    specialtyRecords: [
      wrap({
        recordId: "srec-1",
        templateId: "tpl-1",
        values: [{ fieldKey: "tabaco", valueBoolean: false, valueText: null, valueNumber: null, valueDate: null }],
      }),
    ],
    generalPhysicalExams: [
      wrap({
        examId: "exam-standalone",
        encounterId: null,
        generalAppearanceStatus: "normal",
        generalAppearanceNote: null,
        headEntStatus: "not_examined",
        headEntNote: null,
        neckThyroidStatus: "not_examined",
        neckThyroidNote: null,
        cardiopulmonaryStatus: "not_examined",
        cardiopulmonaryNote: null,
        abdomenStatus: "not_examined",
        abdomenNote: null,
        genitourinaryStatus: "not_examined",
        genitourinaryNote: null,
        musculoskeletalExtremitiesStatus: "not_examined",
        musculoskeletalExtremitiesNote: null,
        neurologicalSkinStatus: "not_examined",
        neurologicalSkinNote: null,
        summaryNotes: "Examen de tamizaje",
        recordStatus: "valid",
      }),
    ],
    encounterDiagnoses: [
      wrap({
        diagnosisId: "dx-conf",
        encounterId: "enc-conf",
        diagnosisRole: "primary",
        label: "Consulta confidencial",
        icd10Code: null,
        icd10Display: null,
        isAdolescentConfidential: true,
        recordStatus: "valid",
      }),
    ],
    clinicalProfile: { patientId: "p-1", sexAtBirth: "female", version: 1 },
  };

  // All 7 local Rust patient_* types + encounter indications without raw JSON
  const encEntry = resolveHistoryEntry(
    { entityType: "clinical_encounter", entityId: "enc-conf", sourceSection: "encounters", occurredAt: "2026-12-29T01:00:00Z", version: 1, recordStatus: "valid" },
    sources,
  );
  assert.equal(encEntry.isConfidential, true);
  assert.doesNotMatch(JSON.stringify(encEntry.details), /\{\s*"name"/);
  assert.match(encEntry.details.map((d) => `${d.label}: ${d.value}`).join(" | "), /Losartán 50 mg/);

  assert.equal(
    resolveHistoryEntry({ entityType: "patient_note", entityId: "note-1", sourceSection: "notes", occurredAt: "2026-12-28", version: 1, recordStatus: "valid" }, sources).isConfidential,
    true,
  );
  assert.match(
    resolveHistoryEntry({ entityType: "patient_note", entityId: "note-1", sourceSection: "notes", occurredAt: "2026-12-28", version: 1, recordStatus: "valid" }, sources).preview,
    /cefalea/,
  );
  const condEntry = resolveHistoryEntry({ entityType: "patient_condition", entityId: "cond-1", sourceSection: "conditions", occurredAt: "2026", version: 1, recordStatus: "valid" }, sources);
  assert.equal(condEntry.title, "I10 · Hipertensión esencial");
  assert.equal(condEntry.details.find((d) => d.label === "Estado clínico")?.value, "Activa");

  const allergyEntry = resolveHistoryEntry({ entityType: "patient_allergy_intolerance", entityId: "all-1", sourceSection: "allergies", occurredAt: "2026-12", version: 1, recordStatus: "valid" }, sources);
  assert.equal(allergyEntry.title, "Penicilina");
  assert.equal(allergyEntry.details.find((d) => d.label === "Tipo")?.value, "Alergia");

  assert.match(
    resolveHistoryEntry({ entityType: "patient_measurement", entityId: "meas-1", sourceSection: "measurements", occurredAt: "2026-12-28T10:00:00Z", version: 1, recordStatus: "valid" }, sources).title,
    /74/,
  );
  assert.equal(
    resolveHistoryEntry({ entityType: "patient_immunization", entityId: "imm-1", sourceSection: "immunizations", occurredAt: "2026-12-28", version: 1, recordStatus: "valid" }, sources).title,
    "Influenza",
  );
  assert.match(
    resolveHistoryEntry({ entityType: "patient_antecedent", entityId: "ant-1", sourceSection: "antecedents", occurredAt: "2015", version: 1, recordStatus: "valid" }, sources).title,
    /Apendicectomía/,
  );
  const profileEntry = resolveHistoryEntry({ entityType: "patient_clinical_profile", entityId: "p-1", sourceSection: "profile", occurredAt: "2026-12-28", version: 1, recordStatus: "valid" }, sources);
  assert.equal(profileEntry.hasLocalDetail, true);
  assert.equal(profileEntry.targetEntityId, "");

  // Specialty record, report/carePlan Spanish labels, addendum & pediatric routing
  const srecEntry = resolveHistoryEntry({ entityType: "specialty_record", entityId: "srec-1", sourceSection: "specialty_record", occurredAt: "2026-12-28", version: 1, recordStatus: "valid" }, sources);
  assert.equal(srecEntry.title, "Hábitos");
  assert.equal(srecEntry.details[0]?.label, "Tabaquismo");
  assert.equal(srecEntry.details[0]?.value, "No");

  assert.equal(
    resolveHistoryEntry({ entityType: "diagnostic_report", entityId: "rep-1", sourceSection: "diagnostic_report", occurredAt: "2026-12-28", version: 1, recordStatus: "valid" }, sources).preview,
    "Laboratorio",
  );
  assert.equal(
    resolveHistoryEntry({ entityType: "care_plan", entityId: "plan-1", sourceSection: "care_plan", occurredAt: "2026-12-28", version: 1, recordStatus: "valid" }, sources).preview,
    "Activo",
  );

  for (const pedType of [
    "pediatric_physical_exam",
    "pediatric_adolescent_assessment",
    "pediatric_development_assessment",
    "pediatric_screening",
  ]) {
    const pedEntry = resolveHistoryEntry({ entityType: pedType, entityId: "ped-1", sourceSection: "encounters", occurredAt: "2026-12-28", version: 1, recordStatus: "valid" }, sources);
    assert.equal(pedEntry.targetSection, "pediatric");
    assert.equal(pedEntry.targetEntityId, "");
  }

  const addendumEntry = resolveHistoryEntry({ entityType: "clinical_encounter_addendum", entityId: "add-1", sourceSection: "encounters", occurredAt: "2026-12-28", version: 1, recordStatus: "valid" }, sources);
  assert.equal(addendumEntry.entityKindLabel, "Adenda clínica");
  assert.equal(addendumEntry.targetEntityId, "");

  // Standalone exam & confidential dx
  const standaloneExam = resolveHistoryEntry({ entityType: "general_physical_exam", entityId: "exam-standalone", sourceSection: "encounters", occurredAt: "2026-12-28", version: 1, recordStatus: "valid" }, sources);
  assert.equal(standaloneExam.canOpen, false);
  assert.equal(
    resolveHistoryEntry({ entityType: "encounter_diagnosis", entityId: "dx-conf", sourceSection: "encounters", occurredAt: "2026-12-28", version: 1, recordStatus: "valid" }, sources).isConfidential,
    true,
  );

  // Remote API normalization (entryType, entryId, entityVersion, occurrenceDate, plural sourceSection, desc sort)
  assert.equal(normalizeHistoryEntityType("encounter"), "clinical_encounter");
  assert.equal(normalizeHistoryEntityType("allergy_intolerance"), "allergy");
  assert.equal(normalizeHistoryEntityType("note"), "clinical_note");
  const normalized = normalizeRemoteHistoryItems([
    { entryType: "care_plan", entryId: "cp-1", entityVersion: 2, sourceSection: "care_plans", occurredAt: null, occurrenceDate: "2026-10-01", recordStatus: "provisional" },
    { entryType: "diagnostic_report", entryId: "dr-1", entityVersion: 3, sourceSection: "diagnostic_reports", occurredAt: "2026-12-20T12:00:00Z", recordStatus: "valid" },
    { entryType: "declared_medication", entryId: "dm-1", entityVersion: 1, sourceSection: "declared_medications", occurredAt: null, occurrenceDate: "2026-11-05", recordStatus: "valid" },
    { entryType: "specialty_record", entryId: "sr-1", entityVersion: 1, sourceSection: "specialty_templates", occurredAt: null, occurrenceDate: "2026-09-01", recordStatus: "valid" },
    { entryType: "clinical_document", entryId: "doc-1", entityVersion: 1, sourceSection: "clinical_documents", occurredAt: "2026-12-01T09:00:00Z", recordStatus: "issued" },
  ]);
  assert.deepEqual(normalized.map((x) => x.entityId), ["dr-1", "doc-1", "dm-1", "cp-1", "sr-1"]);
  assert.deepEqual(
    normalized.map((x) => x.sourceSection),
    ["diagnostic_report", "clinical_document", "declared_medication", "care_plan", "specialty_record"],
  );
  assert.equal(normalized[0].version, 3);
  assert.equal(statusLabelForHistoryReference("provisional").label, "Provisional");
  assert.equal(statusLabelForHistoryReference("unconfirmed").label, "Sin confirmar");
  assert.equal(statusLabelForHistoryReference("differential").label, "Diferencial");
  assert.equal(statusLabelForHistoryReference("presumed").label, "Presunta");

  // Timezone filtering (America/Caracas UTC-4), partial dates, pediatric source filter & detail search
  const lateNightRef = { entityType: "clinical_encounter", entityId: "enc-conf", sourceSection: "encounters", occurredAt: "2026-12-29T01:00:00Z", version: 1, recordStatus: "entered-in-error" };
  assert.equal(
    matchesHistoryFilters(lateNightRef, encEntry, { query: "", sourceSection: "all", from: "2026-12-28", to: "2026-12-28" }, "America/Caracas"),
    true,
  );
  assert.equal(
    matchesHistoryFilters(lateNightRef, encEntry, { query: "", sourceSection: "all", from: "2026-12-29", to: "2026-12-29" }, "America/Caracas"),
    false,
  );
  assert.equal(
    matchesHistoryFilters(lateNightRef, encEntry, { query: "losartán anulada", sourceSection: "all", from: "", to: "" }, "America/Caracas"),
    true,
  );
  const yearOnlyRef = { entityType: "patient_condition", entityId: "cond-1", sourceSection: "conditions", occurredAt: "2026", version: 1, recordStatus: "valid" };
  assert.equal(
    matchesHistoryFilters(yearOnlyRef, condEntry, { query: "", sourceSection: "all", from: "2026-01-01", to: "2026-12-31" }, "America/Caracas"),
    true,
  );
  const pedRef = { entityType: "pediatric_screening", entityId: "ped-1", sourceSection: "encounters", occurredAt: "2026-12-28", version: 1, recordStatus: "valid" };
  const pedResolved = resolveHistoryEntry(pedRef, sources);
  assert.equal(
    matchesHistoryFilters(pedRef, pedResolved, { query: "", sourceSection: "pediatric_screening", from: "", to: "" }, "America/Caracas"),
    true,
  );

  // Guardrails: D43 neutral follow-up reason, wizard mounted panels + docsDirty guard, valid button HTML nesting
  const hookSrc = readFileSync("src/features/clinical/useGeneralConsultation.ts", "utf8");
  assert.match(hookSrc, /const reasonText = "Control de seguimiento";/);
  assert.doesNotMatch(hookSrc, /Seguimiento:\s*\$\{primaryDxLabel\}/);
  assert.match(hookSrc, /if \(docsDirtyRef\.current\)/);

  const modalSrc = readFileSync("src/features/clinical/ClinicalGeneralConsultationModal.tsx", "utf8");
  assert.match(modalSrc, /hidden=\{stepIndex !== 2\}/);
  assert.match(modalSrc, /hidden=\{stepIndex !== 3\}/);
  assert.match(modalSrc, /if \(c\.docsDirty\)/);
  assert.match(modalSrc, /closedBy=\{c\.saving \? "none" : hasUnsaved \? "closerequest" : "any"\}/);

  const visitsSrc = readFileSync("src/features/clinical/ClinicalVisitsSection.tsx", "utf8");
  const visitCardBtn = visitsSrc.match(/<button type="button" className="btn visit-list-card"[\s\S]*?<\/button>/);
  assert.ok(visitCardBtn, "Expected visit-list-card button");
  assert.doesNotMatch(visitCardBtn[0], /<(div|p)\b/);

  // Guardrails against post-fix verification regressions
  assert.match(hookSrc, /initialCitaParamRef\.current = initialCitaParam;/);
  assert.doesNotMatch(
    hookSrc,
    /\[active, patientId, initialEncounterId, initialCitaParam, resetFormState, loadWorkspace\]/,
  );
  const controlsCss = readFileSync("src/styles/controls.css", "utf8");
  assert.match(controlsCss, /\.badge\.badge--plain\[data-tone\]::before/);
  const profileSec = readFileSync("src/features/clinical/ClinicalProfileSection.tsx", "utf8");
  assert.doesNotMatch(profileSec, /profile\?\.sourceType \?\? "unknown"/);
  const historyHelper = readFileSync("src/features/clinical/history-timeline-helpers.ts", "utf8");
  assert.match(historyHelper, /canOpen: Boolean\(exam\.encounterId && exam\.recordStatus === "valid"\)/);

  // Historical specialty template version label resolution
  const versionedEntry = resolveHistoryEntry(
    { entityType: "specialty_record", entityId: "srec-old", sourceSection: "specialty_record", occurredAt: "2026-12-01", version: 1, recordStatus: "valid" },
    {
      specialtyTemplates: [
        wrap({ templateId: "tpl-v", name: "Hábitos v2", version: 2, fields: [{ fieldKey: "cafe", label: "Consumo actual de café", fieldKind: "text", required: false }] }),
      ],
      specialtyTemplateVersions: [
        { templateId: "tpl-v", name: "Hábitos v1", version: 1, fields: [{ fieldKey: "tabaco_old", label: "Tabaquismo previo", fieldKind: "boolean", required: false }] },
      ],
      specialtyRecords: [
        wrap({ recordId: "srec-old", templateId: "tpl-v", templateVersion: 1, values: [{ fieldKey: "tabaco_old", valueBoolean: true, valueText: null, valueNumber: null, valueDate: null }] }),
      ],
    },
  );
  assert.equal(versionedEntry.title, "Hábitos v1");
  assert.equal(versionedEntry.details[0]?.label, "Tabaquismo previo");
  assert.equal(versionedEntry.details[0]?.value, "Sí");

  // CSS cascade & partial-save callback guards
  const coreCss = readFileSync("src/styles/clinical-core.css", "utf8").replace(/\r\n/g, "\n");
  const basePreviewIdx = coreCss.indexOf(".history-item-preview {\n  font-size:");
  const mobilePreviewIdx = coreCss.indexOf("@media (max-width: 48rem) {\n  .history-item-preview {");
  assert.ok(basePreviewIdx > -1 && mobilePreviewIdx > basePreviewIdx, "Mobile .history-item-preview override must follow base rule");
  assert.doesNotMatch(coreCss, /\.clinical-history-list ol\s*\{/);
  assert.match(coreCss, /\.consultation-wizard-step-pane:not\(\[hidden\]\)/);
  assert.match(hookSrc, /await Promise\.resolve\(onSavedRef\.current\?\.\(savedEncounterId\)\)\.catch\(\(\) => \{\}\);/);
  const printCss = readFileSync("src/styles/print.css", "utf8");
  assert.match(printCss, /\.clinical-history-head > \.btn/);
  assert.match(printCss, /\.clinical-notes-head > \.btn/);
});

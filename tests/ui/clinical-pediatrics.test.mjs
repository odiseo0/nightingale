import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readAppCss } from "./_css.mjs";
import {
  computePediatricDosing,
  extractLatestValidWeight,
  formatPediatricDosageInstructions,
  formatPediatricFrequency,
  pediatricAgeSafetyNotices,
  weightStalenessNotice,
} from "../../src/features/clinical/pediatric-dosing-helpers.ts";
import {
  parseEncounterIndications,
  serializeEncounterIndications,
} from "../../src/features/clinical/care-helpers.ts";
import {
  ageDaysOn,
  buildGrowthChartGeometry,
  buildPediatricEncounterPayload,
  buildVpcdSummaryNote,
  dedupeGrowthAxisTicks,
  derivePediatricDentistryDefaults,
  findPediatricEncounters,
  getPediatricReasonPresets,
  hasPediatricVisitClinicalContent,
  formatCorrectedAgeBadge,
  formatGrowthXAxisValue,
  GROWTH_INDICATORS,
  hasProvisionalGrowthMeasurements,
  isInfantEligibleForFirstPediatricVisit,
  mergeRemotePediatricVitals,
  PARENT_GUIDANCE_PRESETS,
  parsePediatricEncounter,
  provisionalMeasurementKinds,
  recommendedGuidancePresetId,
  resolveEncounterKind,
  safeDay0MeasuredAtIso,
  SCREENING_INSTRUMENTS,
  screeningInstrumentLabel,
  selectPlotPointsForReference,
  serializePediatricEncounterFields,
  shouldAcceptRemoteGrowth,
  shouldAcceptRemoteImmunizationSchedule,
  shouldAcceptRemotePediatricVitals,
  suggestScreeningRiskBand,
  validatePediatricAdolescentDraft,
  validatePediatricBatchMeasurements,
  validatePediatricDevelopmentDraft,
  validatePediatricScreeningDraft,
  validatePediatricVisitDraft,
  VPCD_CONTROL_CALENDAR,
  VPCD_MILESTONES_BY_STAGE,
  wellChildAgeStage,
} from "../../src/features/clinical/pediatric-helpers.ts";
import {
  localTodayIso,
  resolveRequestedSection,
} from "../../src/features/clinical/record-helpers.ts";
import {
  canShareDocumentInHub,
  documentTitleOf,
  itemSummaryLabel,
} from "../../src/features/clinical/document-helpers.ts";

test("computes infant eligibility and preserves ongoing pediatric visits after age 1", () => {
  assert.equal(ageDaysOn("2026-10-01", "2026-12-06"), 66);
  assert.equal(
    isInfantEligibleForFirstPediatricVisit("2026-06-01", "2026-12-06"),
    true,
  );
  assert.equal(
    isInfantEligibleForFirstPediatricVisit("2024-01-01", "2026-12-06"),
    false,
  );
  assert.equal(isInfantEligibleForFirstPediatricVisit(null, "2026-12-06"), false);

  const fields = serializePediatricEncounterFields(
    {
      companion: "María Pérez · Madre",
      feeding: "Lactancia materna exclusiva",
      development: "Sostén cefálico firme",
      vaccineReview: "Esquema al día",
      nextDate: "2027-01-06",
      nextAction: "Control de peso y longitud",
    },
    "Control de 2 meses",
  );
  const enc = {
    encounterId: "enc-1",
    patientId: "pat-1",
    appointmentId: null,
    attendingProfessionalId: "prof-1",
    assistantUserId: null,
    occurredAt: "2026-12-06T10:00:00Z",
    endedAt: null,
    capturedAtLocal: "2026-12-06T10:00:00Z",
    reason: fields.reason,
    reasonSourceType: "professional",
    historyPresentIllness: fields.historyPresentIllness,
    findings: fields.findings,
    assessment: fields.assessment,
    indications: fields.indications,
    recordStatus: "valid",
    correctionReason: null,
    version: 1,
  };
  const parsed = parsePediatricEncounter(enc);
  assert.equal(parsed?.companion, "María Pérez · Madre");
  assert.equal(parsed?.nextDate, "2027-01-06");

  const list = findPediatricEncounters([
    { accepted: { version: 1, state: enc }, provisional: null, operations: [] },
  ]);
  assert.equal(list.length, 1);
});

test("validates pediatric visit draft with measurements and declared vaccine bounds", () => {
  const ok = validatePediatricVisitDraft({
    occurredAt: "2026-12-06T10:00:00Z",
    birthDate: "2026-09-01",
    isFirstVisit: true,
    details: {
      companion: "Madre",
      feeding: "Mixta",
      development: "Adecuado",
      vaccineReview: "",
      nextDate: "2027-01-10",
      nextAction: "Control",
    },
    weightKg: "5.4",
    vaccineName: "Pentavalente",
    vaccineDate: "2026-11-01",
    canWriteMeasurements: true,
    canWriteImmunizations: true,
  });
  assert.equal(ok.ok, true);

  const badFutureVax = validatePediatricVisitDraft({
    occurredAt: "2026-12-06T10:00:00Z",
    birthDate: "2026-09-01",
    isFirstVisit: true,
    details: {
      companion: "",
      feeding: "",
      development: "",
      vaccineReview: "",
      nextDate: "",
      nextAction: "",
    },
    weightKg: "",
    vaccineName: "BCG",
    vaccineDate: "2026-12-20",
    canWriteMeasurements: false,
    canWriteImmunizations: true,
  });
  assert.equal(badFutureVax.ok, false);
});

test("covers all 5 growth indicators, cm X-axis for weight_for_length, and daily geometry", () => {
  assert.deepEqual(
    GROWTH_INDICATORS.map((g) => g.id),
    [
      "weight_for_age",
      "length_height_for_age",
      "weight_for_length",
      "bmi_for_age",
      "head_circumference_for_age",
    ],
  );
  const wflMeta = GROWTH_INDICATORS.find((g) => g.id === "weight_for_length");
  assert.equal(wflMeta?.axis, "Longitud / talla (cm)");
  assert.equal(buildGrowthChartGeometry([]), null);

  const geom = buildGrowthChartGeometry([
    {
      measuredAt: "2026-10-01",
      value: "4.2",
      ageDays: 30,
      correctedAgeDays: null,
      xValue: "30",
      xUnit: "days",
      zScore: "-0.3000",
      percentile: "38.21",
      lengthHeightAdjustmentCm: null,
      limitExplanation: null,
      sourceMeasurementId: "m1",
      sourceVersion: 1,
    },
    {
      measuredAt: "2026-12-01",
      value: "5.8",
      ageDays: 91,
      correctedAgeDays: null,
      xValue: "91",
      xUnit: "days",
      zScore: null,
      percentile: null,
      lengthHeightAdjustmentCm: null,
      limitExplanation: "Referencia no disponible",
      sourceMeasurementId: "m2",
      sourceVersion: 1,
    },
  ]);
  assert.ok(geom);
  assert.equal(geom.plotted.length, 2);
  assert.equal(geom.minAge, 30);
  assert.equal(geom.maxAge, 91);

  const wflGeom = buildGrowthChartGeometry([
    {
      measuredAt: "2026-10-01",
      value: "8.4",
      ageDays: 200,
      correctedAgeDays: null,
      xValue: "70.0",
      xUnit: "cm",
      zScore: "0.0000",
      percentile: "50.00",
      lengthHeightAdjustmentCm: null,
      limitExplanation: null,
      sourceMeasurementId: "m3",
      sourceVersion: 1,
    },
    {
      measuredAt: "2026-12-01",
      value: "12.9",
      ageDays: 900,
      correctedAgeDays: null,
      xValue: "90.0",
      xUnit: "cm",
      zScore: "0.0000",
      percentile: "50.00",
      lengthHeightAdjustmentCm: null,
      limitExplanation: null,
      sourceMeasurementId: "m4",
      sourceVersion: 1,
    },
  ]);
  assert.ok(wflGeom);
  assert.equal(wflGeom.minAge, 70);
  assert.equal(wflGeom.maxAge, 90);
});

test("UI audit: settings modules, perinatal profile, and growth table satisfy DESIGN.md and accessibility guards", () => {
  const settings = readFileSync("src/features/settings/AccountSettingsPage.tsx", "utf8");
  const profile =
    readFileSync("src/features/clinical/ClinicalProfileSection.tsx", "utf8") +
    readFileSync("src/features/clinical/ClinicalPerinatalModalFields.tsx", "utf8");
  const growth = readFileSync("src/features/clinical/ClinicalGrowthPanel.tsx", "utf8");
  const vitals = readFileSync("src/features/clinical/ClinicalPediatricVitalsPanel.tsx", "utf8");
  const bgModals = readFileSync("src/features/clinical/ClinicalBackgroundModals.tsx", "utf8");
  const bgSection = readFileSync("src/features/clinical/ClinicalBackgroundSection.tsx", "utf8");
  const immSchedule = readFileSync(
    "src/features/clinical/ClinicalImmunizationSchedulePanel.tsx",
    "utf8",
  );
  const appCss = readAppCss();

  assert.match(settings, /<fieldset className="specialty-modules-group"/);
  assert.doesNotMatch(settings, /fontSize:\s*13/);
  assert.match(profile, /<fieldset className="perinatal-fieldset"/);
  assert.match(profile, /aria-invalid=/);
  assert.match(growth, /role="region"/);
  assert.match(growth, /tabIndex=\{0\}/);
  assert.match(growth, /evaluadas localmente \(OMS \/ INTERGROWTH-21st LMS\)/);
  assert.match(growth, /Longitud \/ talla \(cm\)/);
  assert.match(growth, /velocityGPerDay/);
  assert.match(growth, /pediatric-signals/);

  // 2A vitals + AAP 2017 BP
  assert.match(vitals, /getPediatricVitals/);
  assert.match(vitals, /computeLocalPediatricVitals/);
  assert.match(vitals, /tabular-nums/);
  assert.match(vitals, /role="status"/);

  // 2B extended immunizations + CDC CDSi
  assert.match(bgModals, /<fieldset className="specialty-modules-group">/);
  assert.match(bgModals, /htmlFor="imm-cvx-code"/);
  assert.match(bgModals, /aria-invalid=/);
  assert.match(bgSection, /ESAVI registrado/);
  assert.match(immSchedule, /evaluateImmunizationSchedule/);
  assert.match(immSchedule, /evaluateLocalImmunizationSchedule/);
  assert.match(immSchedule, /role="region"/);
  assert.match(immSchedule, /tabIndex=\{0\}/);
  assert.match(immSchedule, /tabular-nums/);

  // Design system CSS compliance
  assert.doesNotMatch(appCss, /#fff\b|#ffffff\b/i);
  assert.doesNotMatch(appCss, /font-size:\s*(11|13|14|15)px/);
});

test("2C helpers: age stages, 4-sphere validation, and screening score bounds", () => {
  assert.equal(wellChildAgeStage(10).stageLabel, "Recién nacido (0–27 días)");
  assert.equal(wellChildAgeStage(27).stageLabel, "Recién nacido (0–27 días)");
  assert.equal(wellChildAgeStage(28).stageLabel, "Lactante menor (1–11 meses)");
  assert.match(wellChildAgeStage(550).recommendedScreenings, /M-CHAT-R\/F/);
  assert.match(wellChildAgeStage(5000).recommendedScreenings, /PHQ-9A/);

  assert.equal(
    validatePediatricDevelopmentDraft({
      ageMonthsText: "24",
      regressionDetected: true,
      regressionNotes: "Pérdida de palabras",
    }).ok,
    true,
  );
  assert.equal(
    validatePediatricDevelopmentDraft({
      ageMonthsText: "241",
      regressionDetected: false,
      regressionNotes: "",
    }).ok,
    false,
  );

  assert.equal(
    validatePediatricScreeningDraft({
      instrumentCode: "mchat_rf",
      rawScoreText: "20",
    }).ok,
    true,
  );
  assert.equal(
    validatePediatricScreeningDraft({
      instrumentCode: "mchat_rf",
      rawScoreText: "21",
    }).ok,
    false,
  );
  assert.equal(
    validatePediatricScreeningDraft({
      instrumentCode: "phq9a",
      rawScoreText: "28",
    }).ok,
    false,
  );
  assert.equal(
    validatePediatricScreeningDraft({
      instrumentCode: "epds",
      rawScoreText: "31",
    }).ok,
    false,
  );
});

test("2C UI audit: ClinicalPediatricDevelopmentPanel obeys DESIGN.md and accessibility", () => {
  const devPanel = readFileSync(
    "src/features/clinical/ClinicalPediatricDevelopmentPanel.tsx",
    "utf8",
  );
  assert.match(devPanel, /<fieldset className="specialty-modules-group">/);
  assert.match(devPanel, /htmlFor="ped-dev-age-months"/);
  assert.match(devPanel, /htmlFor="ped-scr-instrument"/);
  assert.match(devPanel, /aria-invalid=/);
  assert.match(devPanel, /role="region"/);
  assert.match(devPanel, /tabIndex=\{0\}/);
  assert.match(devPanel, /tabular-nums/);
  assert.match(devPanel, /canWriteEncounters && !moduleInactive/);
});

test("2D dosing calculator: 4-step math, 0.5 ml rounding, adult ceiling, bottles, and zero vademecum coupling", () => {
  const res = computePediatricDosing({
    medicationName: "Amoxicilina",
    weightKg: "16",
    mgPerKgPerDay: "50",
    dosesPerDay: "3",
    concentrationMg: "250",
    concentrationMl: "5",
    durationDays: "7",
    bottleVolumeMl: "60",
    adultMaxDailyMg: "1500",
    patientAgeMonths: 48,
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.result.dailyMg, 800);
    assert.equal(res.result.adultCeilingExceeded, false);
    assert.equal(res.result.roundedDoseMl, 5.5);
    assert.equal(res.result.totalVolumeMl, 115.5);
    assert.equal(res.result.bottlesCount, 2);
  }

  const capped = computePediatricDosing({
    medicationName: "Amoxicilina",
    weightKg: "40",
    mgPerKgPerDay: "50",
    dosesPerDay: "3",
    concentrationMg: "250",
    concentrationMl: "5",
    durationDays: "7",
    adultMaxDailyMg: "1500",
  });
  assert.equal(capped.ok, true);
  if (capped.ok) {
    assert.equal(capped.result.dailyMg, 2000);
    assert.equal(capped.result.effectiveDailyMg, 1500);
    assert.equal(capped.result.adultCeilingExceeded, true);
  }

  const reye = pediatricAgeSafetyNotices("Acido acetilsalicilico / Aspirina", 60);
  assert.equal(reye.length, 1);
  assert.match(reye[0], /Reye/);
  assert.match(formatPediatricDosageInstructions(5.5, 3, 7), /5\.5 ml cada 8 horas por 7 días/);

  // Strict zero-vademecum isolation in dosing calculator, preview & documents section (T16 integrates ClinicalVademecumMedicationField only in ClinicalPrescriptionEditorModal)
  for (const path of [
    "src/features/clinical/pediatric-dosing-helpers.ts",
    "src/features/clinical/ClinicalPediatricDosingCalcFieldset.tsx",
    "src/features/clinical/ClinicalDocumentPreview.tsx",
    "src/features/clinical/ClinicalDocumentsSection.tsx",
  ]) {
    const src = readFileSync(path, "utf8");
    assert.doesNotMatch(
      src,
      /from\s+['"][^'"]*vademecum|vademecum_/i,
      `${path} must not import or invoke vademecum`,
    );
  }
  assert.doesNotMatch(
    readFileSync("src/features/clinical/ClinicalPrescriptionEditorModal.tsx", "utf8"),
    /shared\/api\/vademecum|vademecum_/i,
    "ClinicalPrescriptionEditorModal must only access Vademecum via ClinicalVademecumMedicationField",
  );

  const rxModal = [
    readFileSync("src/features/clinical/ClinicalPrescriptionEditorModal.tsx", "utf8"),
    readFileSync("src/features/clinical/ClinicalPediatricDosingCalcFieldset.tsx", "utf8"),
  ].join("\n");
  const docPreview = readFileSync("src/features/clinical/ClinicalDocumentPreview.tsx", "utf8");
  assert.match(rxModal, /<fieldset className="cd-dosing-calc">/);
  assert.match(rxModal, /tabular-nums/);
  assert.match(rxModal, /safetyNettingNotes/);
  assert.match(docPreview, /Medicamentos de horario fijo/);
  assert.match(docPreview, /Medicamentos condicionales/);
  assert.match(docPreview, /Signos de alarma/);

  // Regression assertions: < 0.5 ml 0.1 ml precision, honey <12m / loperamide <24m notices, sorted chart geometry, exact birthday, resolveRequestedSection
  const microDose = computePediatricDosing({
    medicationName: "Amoxicilina gotas",
    weightKg: "4",
    mgPerKgPerDay: "20",
    dosesPerDay: "2",
    concentrationMg: "100",
    concentrationMl: "1",
    durationDays: "5",
    patientAgeMonths: 2,
  });
  assert.equal(microDose.ok, true);
  if (microDose.ok) {
    assert.equal(microDose.result.roundedDoseMl, 0.4);
    assert.equal(
      microDose.result.notices.some((n) => n.includes("jeringa graduada de 1 ml")),
      true,
    );
  }
  assert.equal(
    pediatricAgeSafetyNotices("Jarabe con miel", 11).some((n) => n.includes("botulismo")),
    true,
  );
  assert.equal(
    pediatricAgeSafetyNotices("Loperamida", 23).some((n) => n.includes("contraindicada")),
    true,
  );
  assert.equal(
    isInfantEligibleForFirstPediatricVisit("2025-12-06", "2026-12-06"),
    false,
  );
  const unsortedGeom = buildGrowthChartGeometry([
    {
      measuredAt: "2026-06-01T00:00:00Z",
      ageDays: 180,
      correctedAgeDays: null,
      xValue: "180",
      value: "7.5",
      zScore: "0",
      percentile: "50",
    },
    {
      measuredAt: "2026-02-01T00:00:00Z",
      ageDays: 60,
      correctedAgeDays: null,
      xValue: "60",
      value: "5.2",
      zScore: "0",
      percentile: "50",
    },
  ]);
  assert.ok(unsortedGeom);
  assert.equal(unsortedGeom.plotted[0].point.xValue, "60");
  assert.equal(unsortedGeom.plotted[1].point.xValue, "180");
  assert.match(localTodayIso(new Date(2026, 0, 5)), /^2026-01-05$/);
  const fullPerms = {
    clinicalProfile: "read",
    conditions: "read",
    allergies: "read",
    encounters: "read",
    notes: "read",
    measurements: "read",
    immunizations: "read",
    antecedents: "read",
    declaredMedications: "read",
    carePlans: "read",
    diagnosticReports: "read",
    specialtyTemplates: "read",
  };
  assert.deepEqual(
    resolveRequestedSection("pediatric", fullPerms, null, { showPediatric: false }),
    { section: "overview", denied: false },
  );
});

test("T04: corrected age badge boundaries (<37w && <=730d) and dual encounterKind + legacy marker parity", () => {
  assert.match(
    formatCorrectedAgeBadge("2026-06-24", 36, "2026-12-21") ?? "",
    /Edad corregida:/,
  );
  // Exactly 730 days old with 36w GA -> still shown (2025 and 2026 are non-leap years)
  assert.match(
    formatCorrectedAgeBadge("2024-12-21", 36, "2026-12-21") ?? "",
    /Edad corregida:/,
  );
  // 731 days old -> hidden
  assert.equal(formatCorrectedAgeBadge("2024-12-20", 36, "2026-12-21"), null);
  // Term infant (37w) -> hidden
  assert.equal(formatCorrectedAgeBadge("2026-09-22", 37, "2026-12-21"), null);
  // Missing GA -> hidden
  assert.equal(formatCorrectedAgeBadge("2026-09-22", null, "2026-12-21"), null);

  const baseEnc = {
    encounterId: "enc-new-well",
    patientId: "pat-1",
    appointmentId: null,
    attendingProfessionalId: "prof-1",
    assistantUserId: null,
    occurredAt: "2026-12-21T10:00:00Z",
    endedAt: null,
    capturedAtLocal: "2026-12-21T10:00:00Z",
    reason: "Evaluación de crecimiento",
    reasonSourceType: "professional",
    historyPresentIllness: null,
    findings: null,
    assessment: "Paciente sano",
    indications: null,
    recordStatus: "valid",
    correctionReason: null,
    version: 1,
  };
  const wellChild = { ...baseEnc, encounterKind: "well_child" };
  const morbidity = { ...baseEnc, encounterId: "enc-new-morb", encounterKind: "morbidity" };
  const legacy = {
    ...baseEnc,
    encounterId: "enc-legacy",
    encounterKind: null,
    assessment: "[Control pediátrico]",
  };
  const general = { ...baseEnc, encounterId: "enc-gen", encounterKind: "general" };

  assert.equal(resolveEncounterKind(wellChild), "well_child");
  assert.equal(resolveEncounterKind(morbidity), "morbidity");
  assert.equal(resolveEncounterKind(legacy), "well_child");
  assert.equal(resolveEncounterKind(general), "general");

  const found = findPediatricEncounters([
    { accepted: { version: 1, state: wellChild }, provisional: null, operations: [] },
    { accepted: { version: 1, state: morbidity }, provisional: null, operations: [] },
    { accepted: { version: 1, state: legacy }, provisional: null, operations: [] },
    { accepted: { version: 1, state: general }, provisional: null, operations: [] },
  ]);
  assert.equal(found.length, 3);

  const recordPage = [
    readFileSync("src/features/clinical/ClinicalRecordPage.tsx", "utf8"),
    readFileSync("src/features/clinical/clinical-record-loader.ts", "utf8"),
  ].join("\n");
  assert.match(recordPage, /openEncounterOrPediatric\(null\)/);
  assert.match(recordPage, /<ClinicalPediatricVisitModal/);
});

test("C01 review fixes: gestationalAgeDays parity, wellChildAgeStage boundaries, and morbidity save", () => {
  // 36+5 weeks, 10 days old -> totalGa = 257d, corrected = 10 - (280 - 257) = -13d, PMA = 267d = 38+1 sem
  assert.equal(
    formatCorrectedAgeBadge("2026-12-11", 36, "2026-12-21", 5),
    "Edad corregida: PMA 38+1 sem (EG 36+5 sem)",
  );
  // 36+5 weeks, 30 days old -> corrected = 30 - 23 = 7d = 1 sem
  assert.equal(
    formatCorrectedAgeBadge("2026-11-21", 36, "2026-12-21", 5),
    "Edad corregida: 1 sem (EG 36+5 sem)",
  );

  // 5 years 1 month (~1855 days) must stay Preschool, NOT jump into School-age
  assert.equal(wellChildAgeStage(1855).stageLabel, "Preescolar (2–5 años)");
  // 30 years (~10957 days) must report Adult, NOT Adolescent
  assert.equal(wellChildAgeStage(10957).stageLabel, "Adulto (≥18 años)");

  // Morbidity mode must not force first-visit <18 well-child guard
  assert.equal(
    validatePediatricVisitDraft({
      occurredAt: "2026-12-21T10:00:00Z",
      birthDate: null,
      isFirstVisit: true,
      encounterKind: "morbidity",
      details: {
        companion: "",
        feeding: "",
        development: "",
        vaccineReview: "",
        nextDate: "",
        nextAction: "",
      },
      weightKg: "",
      vaccineName: "",
      vaccineDate: "",
      canWriteMeasurements: false,
      canWriteImmunizations: false,
    }).ok,
    true,
  );

  const modalSrc = readFileSync("src/features/clinical/ClinicalPediatricVisitModal.tsx", "utf8");
  assert.doesNotMatch(modalSrc, /PEDIATRIC_MARKER/);
  assert.match(modalSrc, /buildPediatricEncounterPayload/);
});

test("T06 & T07: dual visit payload, batch validation, HPI visible, Day-0 opt-in, and R17 physical exam defaults", () => {
  // T06: ClinicalPediatricVisitModal stops writing PEDIATRIC_MARKER; uses structured encounterKind + informantContactId
  const visitModal = readFileSync("src/features/clinical/ClinicalPediatricVisitModal.tsx", "utf8");
  assert.doesNotMatch(visitModal, /PEDIATRIC_MARKER/);
  assert.match(visitModal, /listPatientContacts/);
  assert.match(visitModal, /validatePediatricBatchMeasurements/);

  // T06: HPI visible on create in both ClinicalEditorEncounterFields and ClinicalVisitModals
  const encFields = readFileSync("src/features/clinical/ClinicalEditorEncounterFields.tsx", "utf8");
  assert.doesNotMatch(encFields, /\{isEditing && \(\s*<label className="field">\s*<span>\s*Historia actual/);
  const visitModals = readFileSync("src/features/clinical/ClinicalVisitModals.tsx", "utf8");
  assert.doesNotMatch(visitModals, /hpiOpen/);

  // T07: Perinatal Day-0 opt-in defaults to false (never auto-creates duplicates)
  const profileSrc = readFileSync("src/features/clinical/ClinicalProfileSection.tsx", "utf8");
  assert.match(profileSrc, /useState\(false\).*Day0|const \[recordDay0Measurements, setRecordDay0Measurements\] = useState\(false\)/);
  assert.match(profileSrc, /if \(recordDay0Measurements && showDay0OptIn && profile\?\.birthDate\)/);

  // T07: R17 physical exam defaults EVERY item explicitly to not_examined
  const examSrc = readFileSync("src/features/clinical/ClinicalPediatricPhysicalExamPanel.tsx", "utf8");
  assert.match(examSrc, /generalAppearance: \{ status: "not_examined"/);
  assert.match(examSrc, /anteriorFontanelleStatus: "not_examined"/);
  assert.match(examSrc, /ortolaniBarlowStatus: "not_examined"/);
  assert.match(examSrc, /meningealSignsStatus: "not_examined"/);
  assert.match(examSrc, /reflexRootingStatus: "not_examined"/);
  assert.match(examSrc, /reflexSuckingStatus: "not_examined"/);
  assert.match(examSrc, /reflexMoroStatus: "not_examined"/);
  assert.match(examSrc, /reflexPalmarGraspStatus: "not_examined"/);
  assert.match(examSrc, /!isUnexamined &&/);

  // T07: All 7 antecedent categories, allergy severity, and medication category labels exist
  const visitHelpers = readFileSync("src/features/clinical/visit-helpers.ts", "utf8");
  for (const cat of [
    "personal",
    "family",
    "perinatal",
    "feeding_nutrition",
    "social_biopsychosocial",
    "gyneco_obstetric",
    "other",
  ]) {
    assert.match(visitHelpers, new RegExp(`${cat}:`));
  }
  const recordHelpers = readFileSync("src/features/clinical/record-helpers.ts", "utf8");
  for (const sev of ["mild", "moderate", "severe", "anaphylaxis", "unknown"]) {
    assert.match(recordHelpers, new RegExp(`${sev}:`));
  }
  const careHelpers = readFileSync("src/features/clinical/care-helpers.ts", "utf8");
  for (const mc of ["prescription", "otc", "herbal_supplement", "unknown"]) {
    assert.match(careHelpers, new RegExp(`${mc}:`));
  }

  // T07: ClinicalPediatricSection mounts ClinicalPediatricPhysicalExamPanel
  const pedSection = readFileSync("src/features/clinical/ClinicalPediatricSection.tsx", "utf8");
  assert.match(pedSection, /<ClinicalPediatricPhysicalExamPanel/);
});

test("C02 review runtime checks: Day-0 TZ safety, mixed PMA/WHO axis separation, bands geometry, and batch payload", () => {
  // 1. Newborn born today at 07:00 AM VET (11:00Z) must NOT get a future Day-0 timestamp (12:00Z)
  assert.equal(
    safeDay0MeasuredAtIso("2026-12-21", "2026-12-21T11:00:00.000Z"),
    "2026-12-21T11:00:00.000Z",
  );
  // Historical birth date uses noon UTC safely
  assert.equal(
    safeDay0MeasuredAtIso("2025-05-10", "2026-12-21T11:00:00.000Z"),
    "2025-05-10T12:00:00.000Z",
  );

  // 2. Mixed INTERGROWTH-21st Preterm + WHO 2006 series must NOT mix PMA days with corrected age days on X-axis
  const mixed = selectPlotPointsForReference(
    [
      {
        measuredAt: "2026-01-10",
        value: "2.0",
        ageDays: 10,
        correctedAgeDays: -46,
        postmenstrualWeeks: "33.4",
        xValue: "234",
        xUnit: "days",
        zScore: "0.2986",
        percentile: "61.74",
        lengthHeightAdjustmentCm: null,
        limitExplanation: null,
        referenceCode: "intergrowth21_preterm",
        sourceMeasurementId: "m1",
        sourceVersion: 1,
      },
      {
        measuredAt: "2026-03-10",
        value: "3.4",
        ageDays: 69,
        correctedAgeDays: 13,
        postmenstrualWeeks: "41.9",
        xValue: "13",
        xUnit: "days",
        zScore: "-0.2000",
        percentile: "42.07",
        lengthHeightAdjustmentCm: null,
        limitExplanation: null,
        referenceCode: "who2006",
        sourceMeasurementId: "m2",
        sourceVersion: 1,
      },
    ],
    null,
  );
  assert.equal(mixed.mixedReferences, true);
  assert.equal(mixed.plotReferenceCode, "who2006");
  assert.equal(mixed.plotPoints.length, 1);

  // 3. Growth chart geometry builds all 5 band polylines (P97/P85/P50/P15/P3)
  const bandedGeom = buildGrowthChartGeometry(
    mixed.plotPoints,
    720,
    240,
    [
      {
        xValue: "0",
        xUnit: "days",
        p3: "2.5",
        p15: "2.9",
        p50: "3.3",
        p85: "3.9",
        p97: "4.3",
        sdNeg3: "2.1",
        sdNeg2: "2.5",
        sdNeg1: "2.9",
        sd0: "3.3",
        sdPos1: "3.9",
        sdPos2: "4.4",
        sdPos3: "5.0",
      },
      {
        xValue: "30",
        xUnit: "days",
        p3: "3.4",
        p15: "3.9",
        p50: "4.5",
        p85: "5.1",
        p97: "5.6",
        sdNeg3: "2.9",
        sdNeg2: "3.4",
        sdNeg1: "3.9",
        sd0: "4.5",
        sdPos1: "5.1",
        sdPos2: "5.8",
        sdPos3: "6.6",
      },
    ],
  );
  assert.ok(bandedGeom);
  assert.equal(bandedGeom.bandLines.length, 5);
  assert.deepEqual(
    bandedGeom.bandLines.map((b) => b.key),
    ["p97", "p85", "p50", "p15", "p3"],
  );

  // 4. buildPediatricEncounterPayload never emits PEDIATRIC_MARKER and preserves structured fields
  const payload = buildPediatricEncounterPayload({
    patientId: "019a1234-0000-7000-8000-000000000010",
    attendingProfessionalId: "019a1234-0000-7000-8000-000000000020",
    occurredAt: "2026-12-21T14:00:00Z",
    capturedAtLocal: "2026-12-21T14:00:00Z",
    encounterKind: "morbidity",
    informantContactId: "019a1234-0000-7000-8000-000000000030",
    reason: "Fiebre de 48 h",
    historyPresentIllness: "Inició ayer por la tarde",
    findings: "Orofaríngea congestiva",
    assessment: "Faringoamigdalitis aguda",
    indications: "Hidratación y control en 48 h",
    iceIdeas: "Teme infección bacteriana",
    socratesSummary: "Inicio 48 h, fiebre 38.8 °C",
  });
  assert.equal(payload.encounterKind, "morbidity");
  assert.equal(payload.informantContactId, "019a1234-0000-7000-8000-000000000030");
  assert.equal(payload.assessment, "Faringoamigdalitis aguda");
  assert.equal(JSON.stringify(payload).includes("[Control pediátrico]"), false);

  // 5. Batch somatometry validation accepts comma decimals and rejects out-of-range values
  const okBatch = validatePediatricBatchMeasurements({
    weightKg: "8,45",
    heightOrLengthCm: "70,5",
    heightMode: "length",
    headCircumferenceCm: "44",
    temperatureC: "38,2",
    heartRateBpm: "120",
    respiratoryRateRpm: "30",
    systolicMmhg: "90",
    diastolicMmhg: "",
  });
  assert.equal(okBatch.ok, true);
  if (okBatch.ok) {
    assert.equal(okBatch.items.length, 7);
    assert.equal(okBatch.items.find((i) => i.kind === "weight")?.value, 8.45);
    assert.equal(okBatch.items.find((i) => i.kind === "blood_pressure")?.diastolicValue, null);
  }
  const badBatch = validatePediatricBatchMeasurements({
    weightKg: "8.4",
    heightOrLengthCm: "10",
    heightMode: "length",
    headCircumferenceCm: "",
    temperatureC: "",
    heartRateBpm: "",
    respiratoryRateRpm: "",
    systolicMmhg: "",
    diastolicMmhg: "",
  });
  assert.equal(badBatch.ok, false);

  // 6. ARIA toggle group fix in ClinicalPediatricVisitModal (no role="radiogroup" with aria-pressed)
  const visitModal = readFileSync("src/features/clinical/ClinicalPediatricVisitModal.tsx", "utf8");
  assert.doesNotMatch(visitModal, /role="radiogroup"/);
  assert.match(visitModal, /role="group" aria-label="Tipo de consulta pediátrica"/);
});

test("T08 ve_pai_svpp schedule panel, inline dose capture, and private VAC certificate invariants", () => {
  // 1. Privacy invariant (D50 / D56 O3): VAC, informed consents and parent guidance are NEVER shared in Hub
  assert.equal(canShareDocumentInHub("vaccination_certificate"), false);
  assert.equal(canShareDocumentInHub("informed_consent"), false);
  assert.equal(canShareDocumentInHub("parent_guidance"), false);
  assert.equal(canShareDocumentInHub("prescription"), true);
  assert.equal(canShareDocumentInHub("diagnostic_order"), true);

  // 2. Title & summary helpers for draft vs issued VAC certificates
  const baseVac = {
    id: "doc-1",
    accountId: "acc-1",
    patientId: "pat-1",
    documentType: "vaccination_certificate",
    status: "draft",
    appointmentId: null,
    encounterId: null,
    professionalId: null,
    draftAuthorUserId: "u-1",
    issuedByUserId: null,
    documentNumber: null,
    issuedAt: null,
    issuedDate: null,
    issuedTimeZone: null,
    generalInstructions: null,
    clinicalReason: null,
    scheduleProfile: "ve_pai_svpp",
    headerSnapshot: null,
    professionalSnapshot: null,
    patientSnapshot: null,
    templateVersion: "1",
    supersedesDocumentId: null,
    supersededByDocumentId: null,
    voidedAt: null,
    voidReason: null,
    prescriptionItems: [],
    diagnosticOrderItems: [],
    artifacts: [],
    createdAt: null,
    updatedAt: null,
    version: 1,
  };
  assert.equal(documentTitleOf(baseVac), "Borrador de certificado vacunal");
  assert.equal(itemSummaryLabel(baseVac), "Esquema PAI Venezuela / SVPP");
  assert.equal(
    itemSummaryLabel({ ...baseVac, scheduleProfile: "cdc_cdsi" }),
    "Esquema CDC CDSi",
  );
  assert.equal(
    documentTitleOf({ ...baseVac, status: "issued", documentNumber: "VAC-2026-000001" }),
    "VAC-2026-000001",
  );
  assert.equal(
    itemSummaryLabel({
      ...baseVac,
      status: "issued",
      vaccinationSnapshot: {
        scheduleProfile: "ve_pai_svpp",
        scheduleVersion: "ve-pai-svpp-2026",
        evaluatedOn: "2026-12-22",
        doses: [
          {
            immunizationId: "im-1",
            vaccineName: "BCG",
            occurrenceDate: "2025-01-02",
            recordKind: "reported",
            sourceType: "patient_reported",
          },
          {
            immunizationId: "im-2",
            vaccineName: "Pentavalente",
            occurrenceDate: "2025-03-05",
            recordKind: "reported",
            sourceType: "patient_reported",
          },
        ],
        vaccinationSummary: [],
      },
    }),
    "2 dosis certificadas",
  );

  // 3. Immunization schedule panel guards
  const immPanel = readFileSync(
    "src/features/clinical/ClinicalImmunizationSchedulePanel.tsx",
    "utf8",
  );
  assert.match(immPanel, /ve_pai_svpp/);
  assert.match(immPanel, /cdc_cdsi/);
  assert.match(immPanel, /PAI MPPS/);
  assert.match(immPanel, /SVPP/);
  assert.match(immPanel, /Registrar dosis/);
  assert.match(immPanel, /recordImmunization/);
  assert.match(immPanel, /isAuthOrPermissionError/);
  assert.match(immPanel, /<Select\b/);
  assert.doesNotMatch(immPanel, /<select\b/);
  assert.match(immPanel, /tabular-nums/);

  // 4. VAC certificate editor, preview, and section guards
  const docsSection = readFileSync(
    "src/features/clinical/ClinicalDocumentsSection.tsx",
    "utf8",
  );
  const vacEditor = readFileSync(
    "src/features/clinical/ClinicalVaccinationCertificateEditorModal.tsx",
    "utf8",
  );
  const docPreview = readFileSync(
    "src/features/clinical/ClinicalDocumentPreview.tsx",
    "utf8",
  );
  assert.match(docsSection, /vaccination_certificate/);
  assert.match(docsSection, /Certificado vacunal/);
  assert.match(docsSection, /ClinicalVaccinationCertificateEditorModal/);
  assert.match(vacEditor, /VAC-YYYY-000001/);
  assert.match(vacEditor, /Portal del Paciente/);
  assert.match(vacEditor, /WhatsApp/);
  assert.match(vacEditor, /<Select\b/);
  assert.doesNotMatch(vacEditor, /<select\b/);
  assert.match(docPreview, /vaccination_certificate/);
  assert.match(docPreview, /guardianSnapshot/);
  assert.match(docPreview, /vaccinationSnapshot/);
  assert.match(docPreview, /data-table--cards/);
});

test("T09 VPCD milestones, per-dose dosing calculator isolation, and age-based Parent Guidance presets", () => {
  // 1. VPCD calendar & executive function note (0-9y)
  assert.ok(VPCD_CONTROL_CALENDAR.length >= 12);
  assert.ok(VPCD_MILESTONES_BY_STAGE.some((st) => st.id === "6_9y"));
  const vpcdNote = buildVpcdSummaryNote(
    "Escolar (6–9 años)",
    ["Lectoescritura y comprensión acorde al grado escolar"],
    "Buena atención sostenida en aula.",
  );
  assert.match(vpcdNote, /VPCD \(Escolar \(6–9 años\)\)/);
  assert.match(vpcdNote, /Funciones ejecutivas \/ escolaridad: Buena atención sostenida en aula\./);

  // 2. Dosing calculator supports per_dose mode and adult ceiling cap
  const perDoseOk = computePediatricDosing({
    medicationName: "Amoxicilina",
    weightKg: "10",
    mgPerKgPerDay: "15",
    doseBasisMode: "per_dose",
    dosesPerDay: "3",
    concentrationMg: "250",
    concentrationMl: "5",
    durationDays: "7",
    bottleVolumeMl: "60",
  });
  assert.equal(perDoseOk.ok, true);
  if (perDoseOk.ok) {
    assert.equal(perDoseOk.result.doseMg, 150);
    assert.equal(perDoseOk.result.dailyMg, 450);
    assert.equal(perDoseOk.result.roundedDoseMl, 3);
    assert.equal(perDoseOk.result.totalVolumeMl, 63);
    assert.equal(perDoseOk.result.bottlesCount, 2);
  }
  const perDoseCap = computePediatricDosing({
    medicationName: "Acetaminofén",
    weightKg: "40",
    mgPerKgPerDay: "15",
    doseBasisMode: "per_dose",
    dosesPerDay: "4",
    concentrationMg: "160",
    concentrationMl: "5",
    durationDays: "3",
    adultMaxDailyMg: "2000",
  });
  assert.equal(perDoseCap.ok, true);
  if (perDoseCap.ok) {
    assert.equal(perDoseCap.result.dailyMg, 2400);
    assert.equal(perDoseCap.result.adultCeilingExceeded, true);
    assert.equal(perDoseCap.result.effectiveDailyMg, 2000);
    assert.equal(perDoseCap.result.doseMg, 500);
  }

  // 3. Latest valid weight ignores entered-in-error and staleness thresholds vary by age
  const latestWeight = extractLatestValidWeight([
    {
      accepted: {
        state: {
          kind: "weight",
          recordStatus: "valid",
          value: 8.5,
          measuredAt: "2026-10-01T10:00:00Z",
        },
      },
    },
    {
      accepted: {
        state: {
          kind: "weight",
          recordStatus: "entered-in-error",
          value: 99,
          measuredAt: "2026-12-20T10:00:00Z",
        },
      },
    },
  ]);
  assert.deepEqual(latestWeight, {
    valueKg: "8.5",
    measuredAt: "2026-10-01T10:00:00Z",
  });
  assert.ok(weightStalenessNotice("2026-10-01T10:00:00Z", "2026-11-15", 6)); // 45d > 30d (<12m)
  assert.equal(weightStalenessNotice("2026-10-01T10:00:00Z", "2026-11-15", 24), null); // 45d <= 90d
  assert.ok(weightStalenessNotice("2026-08-01T10:00:00Z", "2026-11-15", 24)); // 106d > 90d
  assert.ok(weightStalenessNotice("2026-01-01T10:00:00Z", "2026-11-15", 96)); // > 180d

  // 4. Strict vademecum isolation in dosing calculator
  const dosingFieldset = readFileSync(
    "src/features/clinical/ClinicalPediatricDosingCalcFieldset.tsx",
    "utf8",
  );
  const dosingHelpers = readFileSync(
    "src/features/clinical/pediatric-dosing-helpers.ts",
    "utf8",
  );
  assert.doesNotMatch(dosingFieldset, /vademecum/i);
  assert.doesNotMatch(dosingHelpers, /from\s+["'].*vademecum/i);
  assert.match(dosingFieldset, /per_dose/);
  assert.match(dosingFieldset, /mg\/kg\/dosis/);
  assert.match(dosingFieldset, /<Select\b/);
  assert.doesNotMatch(dosingFieldset, /<select\b/);

  // 5. Development & screening forms link encounterId instead of hardcoded null
  const devPanel = readFileSync(
    "src/features/clinical/ClinicalPediatricDevelopmentPanel.tsx",
    "utf8",
  );
  assert.doesNotMatch(devPanel, /encounterId:\s*null/);
  assert.match(devPanel, /encounterId:\s*selectedEncounterId \|\| null/);
  assert.match(devPanel, /ClinicalPediatricVpcdPanel/);

  // 6. Parent Guidance age-based presets include 6-9y physical activity pyramid & explicit click insert
  const schoolPreset = PARENT_GUIDANCE_PRESETS.find((p) => p.id === "school_age");
  assert.ok(schoolPreset);
  assert.match(schoolPreset.anticipatoryGuidanceNotes, /Pirámide de actividad física/i);
  assert.equal(recommendedGuidancePresetId(2500), "school_age");
  const guidanceModal = readFileSync(
    "src/features/clinical/ClinicalParentGuidanceEditorModal.tsx",
    "utf8",
  );
  assert.match(guidanceModal, /PARENT_GUIDANCE_PRESETS/);
  assert.match(guidanceModal, /Insertar plantilla editable/);
  assert.match(guidanceModal, /<Select\b/);
  assert.doesNotMatch(guidanceModal, /<select\b/);
});

test("T10 Adolescent Medicine Tanner/HEADSSS panel and orthogonal LOPNNA confidentiality UI", () => {
  // 1. Draft validation bounds (Tanner 1-5, testicular 1-30, ages, FUM)
  const okAdo = validatePediatricAdolescentDraft({
    tannerBreastGenital: "3",
    tannerPubicHair: "3",
    tannerTesticularVolumeMl: "12",
    thelarcheAgeYears: "10,5",
    pubarcheAgeYears: "11",
    menarcheAgeYears: "12,25",
    lastMenstrualPeriodDate: "2026-12-01",
  });
  assert.equal(okAdo.ok, true);
  if (okAdo.ok) {
    assert.equal(okAdo.value.thelarcheAgeYears, 10.5);
    assert.equal(okAdo.value.menarcheAgeYears, 12.25);
  }
  assert.equal(
    validatePediatricAdolescentDraft({
      tannerBreastGenital: "6",
      tannerPubicHair: "",
      tannerTesticularVolumeMl: "",
      thelarcheAgeYears: "",
      pubarcheAgeYears: "",
      menarcheAgeYears: "",
      lastMenstrualPeriodDate: "",
    }).ok,
    false,
  );
  assert.equal(
    validatePediatricAdolescentDraft({
      tannerBreastGenital: "",
      tannerPubicHair: "",
      tannerTesticularVolumeMl: "35",
      thelarcheAgeYears: "",
      pubarcheAgeYears: "",
      menarcheAgeYears: "",
      lastMenstrualPeriodDate: "",
    }).ok,
    false,
  );
  assert.equal(
    validatePediatricAdolescentDraft({
      tannerBreastGenital: "",
      tannerPubicHair: "",
      tannerTesticularVolumeMl: "",
      thelarcheAgeYears: "",
      pubarcheAgeYears: "",
      menarcheAgeYears: "6",
      lastMenstrualPeriodDate: "",
    }).ok,
    false,
  );

  // 2. Orthogonal confidentiality on well_child & morbidity payloads (zero PEDIATRIC_MARKER)
  for (const kind of ["well_child", "morbidity"]) {
    const p = buildPediatricEncounterPayload({
      patientId: "019a1234-0000-7000-8000-000000000010",
      attendingProfessionalId: "019a1234-0000-7000-8000-000000000020",
      occurredAt: "2026-12-22T14:00:00Z",
      capturedAtLocal: "2026-12-22T14:00:00Z",
      encounterKind: kind,
      informantContactId: null,
      reason: "Control adolescente",
      historyPresentIllness: "",
      findings: "",
      assessment: "",
      indications: "",
      isAdolescentConfidential: true,
    });
    assert.equal(p.encounterKind, kind);
    assert.equal(p.isAdolescentConfidential, true);
    assert.equal(JSON.stringify(p).includes("[Control pediátrico]"), false);
  }

  // 3. Panel guards: Tanner I-V, all 7 HEADSSS fields, deactivation read-only notice, Lock badge, Select only
  const adoPanel = readFileSync(
    "src/features/clinical/ClinicalPediatricAdolescentPanel.tsx",
    "utf8",
  );
  assert.match(adoPanel, /adolescentModuleActive/);
  assert.match(adoPanel, /desactivado en esta cuenta/);
  assert.match(adoPanel, /isConfidential/);
  assert.match(adoPanel, /Confidencial \(LOPNNA\)/);
  assert.match(adoPanel, /<Lock\b/);
  for (const key of [
    "headsssHome",
    "headsssEducation",
    "headsssActivities",
    "headsssDrugs",
    "headsssSexuality",
    "headsssSuicideMood",
    "headsssSafety",
  ]) {
    assert.match(adoPanel, new RegExp(key));
  }
  assert.match(adoPanel, /<Select\b/);
  assert.doesNotMatch(adoPanel, /<select\b/);
  assert.match(adoPanel, /tabular-nums/);

  // 4. Orthogonal toggle & Lock badge in visit modals and visits section
  const pedVisitModal = readFileSync(
    "src/features/clinical/ClinicalPediatricVisitModal.tsx",
    "utf8",
  );
  const visitModals = readFileSync(
    "src/features/clinical/ClinicalVisitModals.tsx",
    "utf8",
  );
  const visitsSection = readFileSync(
    "src/features/clinical/ClinicalVisitsSection.tsx",
    "utf8",
  );
  assert.match(pedVisitModal, /isAdolescentConfidential/);
  assert.match(pedVisitModal, /<Lock\b/);
  assert.match(visitModals, /isAdolescentConfidential/);
  assert.match(visitModals, /<Lock\b/);
  assert.match(visitsSection, /Confidencial \(LOPNNA\)/);
  assert.match(visitsSection, /<Lock\b/);
});

test("T11 regression: module deactivation preserves read-only history across pediatric, exam, adolescent, and VAC/guidance flows", () => {
  const pedSection = readFileSync("src/features/clinical/ClinicalPediatricSection.tsx", "utf8");
  const examPanel = readFileSync("src/features/clinical/ClinicalPediatricPhysicalExamPanel.tsx", "utf8");
  const adoPanel = readFileSync("src/features/clinical/ClinicalPediatricAdolescentPanel.tsx", "utf8");
  const docsSection = readFileSync("src/features/clinical/ClinicalDocumentsSection.tsx", "utf8");
  const recordPage = [
    readFileSync("src/features/clinical/ClinicalRecordPage.tsx", "utf8"),
    readFileSync("src/features/clinical/clinical-record-loader.ts", "utf8"),
  ].join("\n");
  const dosingFieldset = readFileSync("src/features/clinical/ClinicalPediatricDosingCalcFieldset.tsx", "utf8");
  const dosingHelpers = readFileSync("src/features/clinical/pediatric-dosing-helpers.ts", "utf8");

  // Deactivation preserves historical read-only views with explicit notices
  assert.match(pedSection, /moduleInactive/);
  assert.match(pedSection, /desactivado en esta cuenta/);
  assert.match(pedSection, /const canStartVisit = canWriteEncounters && !moduleInactive;/);
  assert.match(examPanel, /moduleInactive/);
  assert.match(adoPanel, /!adolescentModuleActive/);
  assert.match(adoPanel, /desactivado en esta cuenta/);
  assert.match(adoPanel, /\(!item\.isConfidential \|\| isOwner\)/);
  assert.match(adoPanel, /\{canCreate && \(/);
  assert.match(adoPanel, /<DatePicker\b/);
  assert.doesNotMatch(adoPanel, /type="date"/);
  const immPanel = readFileSync("src/features/clinical/ClinicalImmunizationSchedulePanel.tsx", "utf8");
  assert.match(immPanel, /<DatePicker\b/);
  assert.doesNotMatch(immPanel, /type="date"/);

  // Document flows gate new/replacement parent_guidance & VAC on pediatricsModuleActive and keep VAC private
  assert.match(docsSection, /initialCreateType === "vaccination_certificate" && pediatricsModuleActive/);
  assert.match(docsSection, /selectedView\?\.visible\.documentType !== "vaccination_certificate"/);
  assert.equal(canShareDocumentInHub("vaccination_certificate"), false);

  // Record page keeps adolescent history discoverable after module deactivation
  assert.match(recordPage, /listPediatricAdolescentAssessments/);
  assert.match(recordPage, /hasExtraPediatricHistory/);

  // Zero vademecum or billing coupling inside pediatric dosing
  assert.doesNotMatch(dosingFieldset, /vademecum|billing/i);
  assert.doesNotMatch(dosingHelpers, /from\s+["'].*(vademecum|billing)/i);
});

test("Phase 2 anti-burnout & chart guards: focused sub-tabs, real chart tokens, no R17/preserveAspectRatio/sync noise", () => {
  // 1. Human X-axis formatting + enhanced growth chart geometry
  assert.equal(formatGrowthXAxisValue(28, "age_days"), "28 d");
  assert.equal(formatGrowthXAxisValue(182.6, "age_days"), "6 m");
  assert.equal(formatGrowthXAxisValue(730.5, "age_days"), "2 a");
  assert.equal(formatGrowthXAxisValue(72.5, "cm"), "72.5 cm");
  assert.equal(formatGrowthXAxisValue(245, "pma_days"), "35 sem");

  const enhanced = buildGrowthChartGeometry(
    [
      {
        measuredAt: "2026-10-01",
        value: "5.0",
        ageDays: 30,
        correctedAgeDays: null,
        xValue: "30",
        xUnit: "days",
        zScore: "0.0",
        percentile: "50",
        lengthHeightAdjustmentCm: null,
        limitExplanation: null,
        sourceMeasurementId: "m1",
        sourceVersion: 1,
      },
      {
        measuredAt: "2026-12-01",
        value: "6.5",
        ageDays: 90,
        correctedAgeDays: null,
        xValue: "90",
        xUnit: "days",
        zScore: "0.0",
        percentile: "50",
        lengthHeightAdjustmentCm: null,
        limitExplanation: null,
        sourceMeasurementId: "m2",
        sourceVersion: 1,
      },
    ],
    760,
    320,
    [
      { xValue: "30", p3: "3.5", p15: "4.0", p50: "4.8", p85: "5.6", p97: "6.2" },
      { xValue: "90", p3: "4.9", p15: "5.5", p50: "6.4", p85: "7.3", p97: "8.0" },
    ],
  );
  assert.ok(enhanced);
  assert.ok(enhanced.corridors?.outerPolygon);
  assert.ok(enhanced.corridors?.innerPolygon);
  assert.equal(enhanced.yTicks.length, 5);
  assert.equal(enhanced.xTicks.length, 5);
  assert.ok(enhanced.bandLines.every((b) => Number.isFinite(b.endX) && Number.isFinite(b.endY)));

  // 2. Pediatrics 4 focused sub-tabs
  const pedSection = readFileSync("src/features/clinical/ClinicalPediatricSection.tsx", "utf8");
  assert.match(pedSection, /role="tablist"/);
  assert.match(pedSection, /Resumen y vitales/);
  assert.match(pedSection, /Crecimiento/);
  assert.match(pedSection, /Vacunas/);
  assert.match(pedSection, /Examen y desarrollo/);

  // 3. Real chart color tokens in tokens.css and zero undefined tokens in clinical-dental.css
  const tokensCss = readFileSync("src/styles/tokens.css", "utf8");
  const dentalCss = readFileSync("src/styles/clinical-dental.css", "utf8");
  assert.match(tokensCss, /--color-chart-median:/);
  assert.match(tokensCss, /--color-chart-band-inner:/);
  assert.doesNotMatch(dentalCss, /--color-status-available-text|--color-status-busy-text/);

  // 4. Clean exam copy (zero R17), collapsed VPCD, vaccine quick filter, dev/scr modals
  const examPanel = readFileSync("src/features/clinical/ClinicalPediatricPhysicalExamPanel.tsx", "utf8");
  const vpcdPanel = readFileSync("src/features/clinical/ClinicalPediatricVpcdPanel.tsx", "utf8");
  const immPanel = readFileSync("src/features/clinical/ClinicalImmunizationSchedulePanel.tsx", "utf8");
  const devPanel = readFileSync("src/features/clinical/ClinicalPediatricDevelopmentPanel.tsx", "utf8");
  assert.doesNotMatch(examPanel, /Por seguridad clínica \(R17\)/);
  assert.doesNotMatch(examPanel, /Guardar confirma persistencia local/);
  assert.doesNotMatch(vpcdPanel, /<details className="cd-disclosure" open=/);
  assert.match(vpcdPanel, /vpcd-current-stage/);
  assert.match(immPanel, /Pendientes \(/);
  assert.match(devPanel, /setDevModalOpen/);
  assert.match(devPanel, /setScrModalOpen/);

  // 5. General Medicine measurements SVG fix and quiet sync copy
  const measSection = readFileSync("src/features/clinical/ClinicalMeasurementsSection.tsx", "utf8");
  assert.doesNotMatch(measSection, /preserveAspectRatio="none"/);
  assert.doesNotMatch(measSection, /Cobertura actual local en este equipo\./);
});

test("C02 review fixes: local-first merge guards, tick dedup, label separation, permission revocation, and modal footer", () => {
  // 1. AUD-39: remote authoritative responses replace local even when count drops (entered-in-error)
  const localGrowth = {
    points: [
      { measuredAt: "2026-12-01T10:00:00Z", value: "5.2" },
      { measuredAt: "2026-12-21T22:22:00Z", value: "12.0" },
    ],
    referenceBands: [{ xValue: "30", p3: "3.5", p15: "4.0", p50: "4.8", p85: "5.6", p97: "6.2" }],
  };
  assert.equal(shouldAcceptRemoteGrowth(localGrowth, { points: [localGrowth.points[0]], referenceBands: localGrowth.referenceBands }), true);
  assert.equal(shouldAcceptRemoteGrowth(localGrowth, { points: [...localGrowth.points, { measuredAt: "2026-12-22T09:00:00Z", value: "12.1" }], referenceBands: localGrowth.referenceBands }), true);
  assert.equal(shouldAcceptRemoteGrowth(localGrowth, { points: [], referenceBands: [] }), true);

  assert.equal(
    shouldAcceptRemoteImmunizationSchedule(
      { series: [{ antigen: "bcg", validDosesRecorded: 1 }] },
      { series: [{ antigen: "bcg", validDosesRecorded: 0 }] },
    ),
    true,
  );
  assert.equal(
    shouldAcceptRemoteImmunizationSchedule(
      { series: [{ antigen: "bcg", validDosesRecorded: 1 }] },
      { series: [{ antigen: "bcg", validDosesRecorded: 1 }] },
    ),
    true,
  );

  assert.equal(
    shouldAcceptRemotePediatricVitals(
      { heartRate: { measuredAt: "2026-12-21T22:00:00Z" }, respiratoryRate: null, bloodPressure: null },
      { heartRate: null, respiratoryRate: null, bloodPressure: null },
    ),
    true,
  );
  assert.equal(
    shouldAcceptRemotePediatricVitals(
      { heartRate: { measuredAt: "2026-12-21T22:00:00Z" }, respiratoryRate: null, bloodPressure: null },
      { heartRate: { measuredAt: "2026-12-20T10:00:00Z" }, respiratoryRate: null, bloodPressure: null },
    ),
    true,
  );
  assert.equal(
    shouldAcceptRemotePediatricVitals(
      { heartRate: { measuredAt: "2026-12-21T22:00:00Z" }, respiratoryRate: null, bloodPressure: null },
      { heartRate: { measuredAt: "2026-12-22T08:00:00Z" }, respiratoryRate: null, bloodPressure: null },
    ),
    true,
  );

  // 2. X-axis tick dedup prevents duplicate formatted labels on narrow intervals
  const deduped = dedupeGrowthAxisTicks(
    [
      { value: 29.1, x: 56 },
      { value: 29.4, x: 180 },
      { value: 30.2, x: 300 },
      { value: 30.4, x: 420 },
    ],
    "age_days",
  );
  assert.deepEqual(deduped.map((t) => t.label), ["29 d", "30 d"]);

  // 3. Outlier point compresses WHO bands, yet labelY maintains >= 12.9px vertical separation inside plot
  const outlierGeom = buildGrowthChartGeometry(
    [
      {
        measuredAt: "2026-12-21",
        value: "12.0",
        ageDays: 30,
        correctedAgeDays: null,
        xValue: "30",
        xUnit: "days",
        zScore: "8.0",
        percentile: "99.9",
        lengthHeightAdjustmentCm: null,
        limitExplanation: null,
        sourceMeasurementId: "m-out",
        sourceVersion: 1,
      },
    ],
    760,
    320,
    [
      { xValue: "25", p3: "3.3", p15: "3.8", p50: "4.4", p85: "5.0", p97: "5.5" },
      { xValue: "35", p3: "3.5", p15: "4.0", p50: "4.6", p85: "5.2", p97: "5.7" },
    ],
  );
  assert.ok(outlierGeom);
  assert.equal(outlierGeom.bandLines.length, 5);
  for (let i = 1; i < outlierGeom.bandLines.length; i += 1) {
    const gap = outlierGeom.bandLines[i].labelY - outlierGeom.bandLines[i - 1].labelY;
    assert.ok(gap >= 12.9, `label gap too small: ${gap}`);
    assert.ok(outlierGeom.bandLines[i].labelY <= outlierGeom.plotBottom);
  }

  // 4. Component source guards for permission revocation, civilToday, form-actions, no nested role="button", and dead CSS removed
  const vitalsPanel = readFileSync("src/features/clinical/ClinicalPediatricVitalsPanel.tsx", "utf8");
  const immPanel = readFileSync("src/features/clinical/ClinicalImmunizationSchedulePanel.tsx", "utf8");
  const devPanel = readFileSync("src/features/clinical/ClinicalPediatricDevelopmentPanel.tsx", "utf8");
  const growthPanel = readFileSync("src/features/clinical/ClinicalGrowthPanel.tsx", "utf8");
  const coreCss = readFileSync("src/styles/clinical-core.css", "utf8");
  const dentalCss = readFileSync("src/styles/clinical-dental.css", "utf8");
  const vpcdPanel = readFileSync("src/features/clinical/ClinicalPediatricVpcdPanel.tsx", "utf8");
  const examPanel = readFileSync("src/features/clinical/ClinicalPediatricPhysicalExamPanel.tsx", "utf8");

  assert.match(vitalsPanel, /isAuthOrPermissionError/);
  assert.match(immPanel, /civilToday\(zone\)/);
  assert.doesNotMatch(immPanel, /className="modal-actions"/);
  assert.match(immPanel, /className="form-actions"/);
  assert.match(devPanel, /civilToday\(zone\)/);
  assert.doesNotMatch(growthPanel, /role="button"/);
  assert.doesNotMatch(growthPanel, /puntos evaluadas/);
  assert.doesNotMatch(coreCss, /\.measurement-plot svg\s*\{[^}]*max-block-size:/s);
  assert.match(dentalCss, /\.growth-chart-wrap svg\s*\{[^}]*max-block-size:\s*26rem;/s);
  assert.doesNotMatch(dentalCss, /\.pediatric-context\s*\{/);
  assert.doesNotMatch(dentalCss, /\.pediatric-plot\s*\{/);
  assert.doesNotMatch(vpcdPanel, /className="vpcd-current-stage"\s+role="status"/);
  assert.doesNotMatch(examPanel, /default: «No examinado»/);
});

test("T23 remediation behavioral checks: AUD-02/06/16/18/22/48", () => {
  // AUD-02: immunization panel never emits sourceType "observed"
  const immPanel = readFileSync("src/features/clinical/ClinicalImmunizationSchedulePanel.tsx", "utf8");
  assert.doesNotMatch(immPanel, /sourceType\s*:\s*["']observed["']/);

  // AUD-06: weight_for_length excludes points where xUnit !== "cm" or limitExplanation is set
  const wflFiltered = selectPlotPointsForReference(
    [
      {
        measuredAt: "2026-06-01",
        value: "8.2",
        ageDays: 365,
        correctedAgeDays: null,
        xValue: "365",
        xUnit: "days",
        zScore: null,
        percentile: null,
        lengthHeightAdjustmentCm: null,
        limitExplanation: "Falta talla para P/L",
        referenceCode: "who2006",
        sourceMeasurementId: "m-no-len",
        sourceVersion: 1,
      },
      {
        measuredAt: "2026-06-02",
        value: "8.4",
        ageDays: 366,
        correctedAgeDays: null,
        xValue: "72.0",
        xUnit: "cm",
        zScore: "-0.4",
        percentile: "34.46",
        lengthHeightAdjustmentCm: null,
        limitExplanation: null,
        referenceCode: "who2006",
        sourceMeasurementId: "m-ok",
        sourceVersion: 1,
      },
    ],
    "who2006",
    "weight_for_length",
  );
  assert.equal(wflFiltered.plotPoints.length, 1);
  assert.equal(wflFiltered.plotPoints[0].sourceMeasurementId, "m-ok");

  // AUD-16: single negative xValue never inverts X-axis (minAge < maxAge)
  const negGeom = buildGrowthChartGeometry([
    {
      measuredAt: "2026-01-01",
      value: "2.1",
      ageDays: 10,
      correctedAgeDays: -20,
      xValue: "-20",
      xUnit: "days",
      zScore: "0.0",
      percentile: "50.0",
      lengthHeightAdjustmentCm: null,
      limitExplanation: null,
      sourceMeasurementId: "m-neg",
      sourceVersion: 1,
    },
  ]);
  assert.ok(negGeom);
  assert.ok(negGeom.minAge < negGeom.maxAge, `inverted axis: min=${negGeom.minAge}, max=${negGeom.maxAge}`);

  // AUD-18: dosing calculator 0.1 ml precision, decimal comma, gotas, and non-divisor frequency
  const smallDose = computePediatricDosing({
    weightKg: "12,5",
    mgPerKgPerDay: "12",
    doseBasisMode: "per_day",
    dosesPerDay: "2",
    concentrationMg: "100",
    concentrationMl: "1",
    durationDays: "5",
    dropsPerMl: "20",
  });
  assert.equal(smallDose.ok, true);
  if (smallDose.ok) {
    assert.equal(smallDose.result.roundedDoseMl, 0.8);
    assert.equal(smallDose.result.dropsPerDose, 15);
    const instr = formatPediatricDosageInstructions(
      smallDose.result.roundedDoseMl,
      2,
      5,
      smallDose.result.dropsPerDose,
    );
    assert.match(instr, /15 gotas/);
    assert.match(instr, /0\.8 ml/);
  }
  assert.equal(formatPediatricFrequency(10), "10 veces al día");

  // AUD-22: parent_guidance and vaccination_certificate cannot be shared in public Hub
  assert.equal(canShareDocumentInHub("parent_guidance"), false);
  assert.equal(canShareDocumentInHub("vaccination_certificate"), false);

  // AUD-48: serialized encounter indications round-trip cleanly without raw markers leaking
  const serialized = serializeEncounterIndications("Reposo relativo", [
    { name: "Acetaminofén", instructions: "5 ml cada 6 horas", author: "Dra. Demo", recordedAt: "2026-12-21T10:00:00Z" },
  ]);
  const parsed = parseEncounterIndications(serialized);
  assert.equal(parsed.generalIndications, "Reposo relativo");
  assert.equal(parsed.medicationInstructions.length, 1);
  assert.equal(parsed.medicationInstructions[0].name, "Acetaminofén");
});

test("second-pass remediation regressions: pediatrics gating, annex alerts, LOPNNA detail, informant label, and civil dates", () => {
  const visitModal = readFileSync("src/features/clinical/ClinicalVisitModals.tsx", "utf8");
  const editorFields = readFileSync("src/features/clinical/ClinicalEditorEncounterFields.tsx", "utf8");
  const annexes = readFileSync("src/features/clinical/ClinicalHistoryAnnexes.tsx", "utf8");
  const adolPanel = readFileSync("src/features/clinical/ClinicalPediatricAdolescentPanel.tsx", "utf8");
  const visitsSec = readFileSync("src/features/clinical/ClinicalVisitsSection.tsx", "utf8");
  const measSec = readFileSync("src/features/clinical/ClinicalMeasurementsSection.tsx", "utf8");
  const dentalModals = readFileSync("src/features/clinical/ClinicalDentalModals.tsx", "utf8");
  const careHelpers = readFileSync("src/features/clinical/care-helpers.ts", "utf8");
  const careActionModal = readFileSync("src/features/clinical/CareActionAndReviewModals.tsx", "utf8");
  const careGoalModal = readFileSync("src/features/clinical/CareGoalModals.tsx", "utf8");
  const editorPage = readFileSync("src/features/clinical/ClinicalEditorPage.tsx", "utf8");
  const noteModal = readFileSync("src/features/clinical/ClinicalNoteModal.tsx", "utf8");

  // Pediatric/ICE/SOCRATES fields gated by pediatricsModuleActive (or existing values)
  assert.match(visitModal, /pediatricsModuleActive\s*\|\|/);
  assert.match(editorFields, /pediatricsModuleActive\s*\|\|/);

  // Printable annex renders self-harm, ASQ-3 domains, milestones, executive notes, red flag
  assert.match(annexes, /Alerta autolesión \(\+\)/);
  assert.match(annexes, /asq3CommunicationScore/);
  assert.match(annexes, /asq3PersonalSocialScore/);
  assert.match(annexes, /milestonesAchievedCodes/);
  assert.match(annexes, /milestonesPendingCodes/);
  assert.match(annexes, /executiveFunctionNotes/);
  assert.match(annexes, /redFlagSignal/);
  assert.match(annexes, /followUpNote/);

  // Adolescent panel clears confidential encounterId on uncheck, keeps Ver detalle visible, uses ROMAN_TANNER
  assert.match(adolPanel, /if \(\s*!next &&[\s\S]*isAdolescentConfidential[\s\S]*setEncounterId\(""\)/);
  assert.match(adolPanel, /\{?\(!item\.isConfidential \|\| isOwner\) && \([\s\S]*Ver detalle/);
  assert.match(adolPanel, /ROMAN_TANNER\[s\.tannerBreastGenital\]/);
  assert.match(adolPanel, /ROMAN_TANNER\[s\.tannerPubicHair\]/);

  // No raw UUID informant label in ClinicalVisitsSection
  assert.doesNotMatch(visitsSec, /Informante \(ID contacto\)/);
  assert.match(visitsSec, /informantLabels/);

  // No residual UTC toISOString().slice(0, 10) or hardcoded America/Caracas
  assert.doesNotMatch(measSec, /toISOString\(\)\.slice\(0,\s*10\)/);
  assert.doesNotMatch(dentalModals, /toISOString\(\)\.slice\(0,\s*10\)/);
  assert.doesNotMatch(careHelpers, /toISOString\(\)\.slice\(0,\s*10\)/);
  assert.doesNotMatch(careActionModal, /"America\/Caracas"/);
  assert.doesNotMatch(careGoalModal, /"America\/Caracas"/);

  // encounterKind defaults to "general" on create and unchanged note body is omitted
  assert.match(editorPage, /value\("encounterKind"\)\s*\|\|\s*"general"/);
  assert.match(editorPage, /if \(noteBody !== origBody\) notePatch\.body = noteBody/);
  assert.match(noteModal, /if \(cleanBody !== current\.body\)/);
});

test("resolvePediatricVisitProfile adapts modal fields by age stage", async () => {
  const { resolvePediatricVisitProfile } = await import(
    "../../src/features/clinical/pediatric-helpers.ts"
  );

  const neonate = resolvePediatricVisitProfile("2026-12-16", "2026-12-26");
  assert.equal(neonate.stage, "neonate");
  assert.equal(neonate.defaultHeightMode, "length");
  assert.equal(neonate.showHeadCircumferencePrimary, true);
  assert.equal(neonate.showBloodPressurePrimary, false);
  assert.equal(neonate.showEarlyChildhoodPrimary, true);
  assert.equal(neonate.showConfidentialPrimary, false);

  const infant = resolvePediatricVisitProfile("2026-06-26", "2026-12-26");
  assert.equal(infant.stage, "infant");
  assert.equal(infant.defaultHeightMode, "length");
  assert.equal(infant.showHeadCircumferencePrimary, true);
  assert.equal(infant.showBloodPressurePrimary, false);
  assert.equal(infant.showEarlyChildhoodPrimary, true);
  assert.equal(infant.showConfidentialPrimary, false);

  const preschool2y = resolvePediatricVisitProfile("2024-12-01", "2026-12-26");
  assert.equal(preschool2y.stage, "preschool");
  assert.equal(preschool2y.defaultHeightMode, "height");
  assert.equal(preschool2y.showHeadCircumferencePrimary, true);
  assert.equal(preschool2y.showBloodPressurePrimary, false);
  assert.equal(preschool2y.showEarlyChildhoodPrimary, true);

  const preschool4y = resolvePediatricVisitProfile("2022-12-01", "2026-12-26");
  assert.equal(preschool4y.stage, "preschool");
  assert.equal(preschool4y.defaultHeightMode, "height");
  assert.equal(preschool4y.showHeadCircumferencePrimary, false);
  assert.equal(preschool4y.showBloodPressurePrimary, true);
  assert.equal(preschool4y.showEarlyChildhoodPrimary, true);

  const school8y = resolvePediatricVisitProfile("2018-06-01", "2026-12-26");
  assert.equal(school8y.stage, "school");
  assert.equal(school8y.defaultHeightMode, "height");
  assert.equal(school8y.showHeadCircumferencePrimary, false);
  assert.equal(school8y.showBloodPressurePrimary, true);
  assert.equal(school8y.showEarlyChildhoodPrimary, false);
  assert.equal(school8y.showConfidentialPrimary, false);

  const adolescent14y = resolvePediatricVisitProfile("2012-06-01", "2026-12-26");
  assert.equal(adolescent14y.stage, "adolescent");
  assert.equal(adolescent14y.defaultHeightMode, "height");
  assert.equal(adolescent14y.showHeadCircumferencePrimary, false);
  assert.equal(adolescent14y.showBloodPressurePrimary, true);
  assert.equal(adolescent14y.showEarlyChildhoodPrimary, false);
  assert.equal(adolescent14y.showConfidentialPrimary, true);

  const unknown = resolvePediatricVisitProfile(null, "2026-12-26");
  assert.equal(unknown.stage, "unknown");
  assert.equal(unknown.showHeadCircumferencePrimary, true);
  assert.equal(unknown.showBloodPressurePrimary, true);
  assert.equal(unknown.showEarlyChildhoodPrimary, true);
  assert.equal(unknown.showConfidentialPrimary, true);
});

test("getPediatricReasonPresets adapts well_child options by age stage and provides morbidity presets", () => {
  const neonatePresets = getPediatricReasonPresets("well_child", "neonate");
  assert.equal(neonatePresets[0], "Control de niño sano");
  assert.ok(neonatePresets.some((p) => /neonatal/i.test(p)));

  const adolescentPresets = getPediatricReasonPresets("well_child", "adolescent");
  assert.equal(adolescentPresets[0], "Control de niño sano");
  assert.ok(adolescentPresets.some((p) => /adolescente/i.test(p)));

  const morbidityPresets = getPediatricReasonPresets("morbidity", "infant");
  assert.equal(morbidityPresets[0], "Consulta de morbilidad");
  assert.ok(morbidityPresets.includes("Fiebre"));

  const stepsSrc = readFileSync("src/features/clinical/ClinicalPediatricVisitSteps.tsx", "utf8");
  const modalSrc = readFileSync("src/features/clinical/ClinicalPediatricVisitModal.tsx", "utf8");
  assert.match(stepsSrc, /\[encounterKind,\s*resetKey\]/);
  assert.match(modalSrc, /<PediatricReasonField[\s\S]*resetKey=\{open\}/);
});

test("provisional-aware pediatric merge preserves unsynced local vitals, growth, and immunizations without breaking AUD-39", () => {
  const localVitals = {
    patientId: "p-1",
    evaluatedOn: "2026-12-26",
    ageDays: 53,
    heartRate: { measuredAt: "2026-12-26", value: "111", status: "within_reference" },
    respiratoryRate: { measuredAt: "2026-12-26", value: "30", status: "within_reference" },
    bloodPressure: { measuredAt: "2026-12-26", systolicMmhg: "80", diastolicMmhg: "70", category: "orientative_under_3y" },
  };
  const staleRemote = {
    patientId: "p-1",
    evaluatedOn: "2026-12-26",
    ageDays: 53,
    heartRate: { measuredAt: "2026-12-22", value: "200", status: "above_reference" },
    respiratoryRate: null,
    bloodPressure: null,
  };

  // All 3 provisional vitals preserved when remote is stale
  const allThreeMerged = mergeRemotePediatricVitals(
    localVitals,
    staleRemote,
    new Set(["heart_rate", "respiratory_rate", "blood_pressure"]),
  );
  assert.equal(allThreeMerged.heartRate.value, "111");
  assert.equal(allThreeMerged.respiratoryRate.value, "30");
  assert.equal(allThreeMerged.bloodPressure.systolicMmhg, "80");

  // Only provisional vital is preserved; non-provisional vital still accepts remote invalidation (null)
  const partialMerged = mergeRemotePediatricVitals(
    localVitals,
    { ...staleRemote, heartRate: null },
    new Set(["respiratory_rate"]),
  );
  assert.equal(partialMerged.heartRate, null);
  assert.equal(partialMerged.respiratoryRate.value, "30");
  assert.equal(partialMerged.bloodPressure, null);

  // Provisional height/length preserves local bloodPressure (AAP 2017 height percentile)
  const heightMerged = mergeRemotePediatricVitals(
    localVitals,
    staleRemote,
    new Set(["height"]),
  );
  assert.equal(heightMerged.heartRate.value, "200");
  assert.equal(heightMerged.bloodPressure.systolicMmhg, "80");

  // Empty provisional set returns remote wholesale (AUD-39)
  assert.equal(mergeRemotePediatricVitals(localVitals, staleRemote, new Set()), staleRemote);

  // Provisional clinical profile (sex/perinatal) preserves local bloodPressure while accepting remote HR/RR
  const profileMerged = mergeRemotePediatricVitals(localVitals, staleRemote, new Set(), true);
  assert.equal(profileMerged.heartRate.value, "200");
  assert.equal(profileMerged.respiratoryRate, null);
  assert.equal(profileMerged.bloodPressure.systolicMmhg, "80");

  // provisionalMeasurementKinds & hasProvisionalGrowthMeasurements
  const sampleMeasurements = [
    { accepted: { state: { kind: "weight" }, version: 1 }, provisional: null, operations: [] },
    {
      accepted: null,
      provisional: { state: { kind: "heart_rate" }, operationId: "op-1", expectedVersion: 0 },
      operations: [],
    },
    {
      accepted: null,
      provisional: { state: { kind: "length" }, operationId: "op-2", expectedVersion: 0 },
      operations: [],
    },
  ];
  const kinds = provisionalMeasurementKinds(sampleMeasurements);
  assert.deepEqual([...kinds].sort(), ["heart_rate", "length"]);
  assert.equal(hasProvisionalGrowthMeasurements("weight_for_age", sampleMeasurements), false);
  assert.equal(hasProvisionalGrowthMeasurements("length_height_for_age", sampleMeasurements), true);
  assert.equal(hasProvisionalGrowthMeasurements("weight_for_length", sampleMeasurements), true);
  assert.equal(hasProvisionalGrowthMeasurements("bmi_for_age", sampleMeasurements), true);
  assert.equal(hasProvisionalGrowthMeasurements("head_circumference_for_age", sampleMeasurements), false);

  // Growth & immunization guards when provisional records exist
  const localGrowth = { points: [{ measuredAt: "2026-12-26", value: "8" }], referenceBands: [] };
  const remoteGrowth = { points: [], referenceBands: [] };
  assert.equal(shouldAcceptRemoteGrowth(localGrowth, remoteGrowth, true), false);
  assert.equal(shouldAcceptRemoteGrowth(null, remoteGrowth, true), true);
  assert.equal(shouldAcceptRemoteGrowth(localGrowth, remoteGrowth, false), true);

  const localImm = { series: [{ antigen: "bcg", validDosesRecorded: 1 }] };
  const remoteImm = { series: [{ antigen: "bcg", validDosesRecorded: 0 }] };
  assert.equal(shouldAcceptRemoteImmunizationSchedule(localImm, remoteImm, true), false);
  assert.equal(shouldAcceptRemoteImmunizationSchedule(null, remoteImm, true), true);
  assert.equal(shouldAcceptRemoteImmunizationSchedule(localImm, remoteImm, false), true);
});

test("T01 D52 & R17: headsss removed from screenings, explicit riskBand, and pediatric dentistry defaults", () => {
  // 1. D52: headsss must not appear in SCREENING_INSTRUMENTS; historical label stays readable
  assert.equal(
    SCREENING_INSTRUMENTS.some((item) => item.code === "headsss"),
    false,
  );
  assert.equal(
    screeningInstrumentLabel("headsss"),
    "Evaluación psicosocial HEADSSS (histórico)",
  );

  // 2. R17: suggestive band guidance never forces selection and handles invalid/out-of-range input
  assert.deepEqual(suggestScreeningRiskBand("mchat_rf", "1"), {
    band: "low",
    rationale: "0–2: riesgo bajo",
  });
  assert.deepEqual(suggestScreeningRiskBand("mchat_rf", "5"), {
    band: "medium",
    rationale: "3–7: seguimiento / entrevista",
  });
  assert.deepEqual(suggestScreeningRiskBand("mchat_rf", "10"), {
    band: "high",
    rationale: "≥8: riesgo alto",
  });
  assert.equal(suggestScreeningRiskBand("mchat_rf", "21"), null);
  assert.equal(suggestScreeningRiskBand("mchat_rf", "-1"), null);
  assert.equal(suggestScreeningRiskBand("mchat_rf", "2.5"), null);
  assert.equal(suggestScreeningRiskBand("mchat_rf", "2,5"), null);
  assert.equal(suggestScreeningRiskBand("mchat_rf", "2")?.band, "low");
  assert.equal(suggestScreeningRiskBand("mchat_rf", "3")?.band, "medium");
  assert.equal(suggestScreeningRiskBand("mchat_rf", "7")?.band, "medium");
  assert.equal(suggestScreeningRiskBand("mchat_rf", "8")?.band, "high");
  assert.deepEqual(suggestScreeningRiskBand("phq9a", "0"), {
    band: "low",
    rationale: "0–4: síntomas mínimos",
  });
  assert.equal(suggestScreeningRiskBand("phq9a", "4")?.band, "low");
  assert.equal(suggestScreeningRiskBand("phq9a", "5")?.band, "medium");
  assert.equal(suggestScreeningRiskBand("phq9a", "9")?.band, "medium");
  assert.equal(suggestScreeningRiskBand("phq9a", "10")?.band, "high");
  assert.equal(suggestScreeningRiskBand("phq9a", "28"), null);
  assert.equal(suggestScreeningRiskBand("phq9a", "4.5"), null);
  assert.deepEqual(suggestScreeningRiskBand("phq9a", "7"), {
    band: "medium",
    rationale: "5–9: leve / seguimiento",
  });
  assert.deepEqual(suggestScreeningRiskBand("phq9a", "15"), {
    band: "high",
    rationale: "≥10: moderado a severo",
  });
  assert.deepEqual(suggestScreeningRiskBand("epds", "9"), {
    band: "low",
    rationale: "0–9: riesgo bajo",
  });
  assert.equal(suggestScreeningRiskBand("epds", "10")?.band, "medium");
  assert.equal(suggestScreeningRiskBand("epds", "12")?.band, "medium");
  assert.equal(suggestScreeningRiskBand("epds", "13")?.band, "high");
  assert.equal(suggestScreeningRiskBand("epds", "31"), null);
  assert.deepEqual(suggestScreeningRiskBand("epds", "11"), {
    band: "medium",
    rationale: "10–12: seguimiento / repetir",
  });
  assert.deepEqual(suggestScreeningRiskBand("epds", "14"), {
    band: "high",
    rationale: "≥13: riesgo alto / derivación",
  });
  assert.equal(suggestScreeningRiskBand("asq3", "10"), null);
  assert.equal(suggestScreeningRiskBand("mchat_rf", ""), null);

  // 2b. D52 defense-in-depth validator rejects headsss programmatically
  const headsssCheck = validatePediatricScreeningDraft({
    instrumentCode: "headsss",
    rawScoreText: "",
  });
  assert.equal(headsssCheck.ok, false);
  if (!headsssCheck.ok) {
    assert.match(headsssCheck.error, /LOPNNA/i);
  }

  // 3. Panel source guards: riskBand starts empty, owner-only HEADSSS CTA, accurate ARIA bindings
  const devPanel = readFileSync("src/features/clinical/ClinicalPediatricDevelopmentPanel.tsx", "utf8");
  assert.match(devPanel, /useState<ScreeningRiskBand \| "">\(""\)/);
  assert.match(devPanel, /if \(!riskBand\)/);
  assert.match(devPanel, /Selecciona resultado \/ banda/);
  assert.match(devPanel, /adolescentModuleActive && role === "owner" && onOpenAdolescentTab/);
  assert.match(devPanel, /Ir a Adolescencia \(HEADSSS\)/);
  assert.match(devPanel, /scrErrorField === "score"/);
  assert.match(devPanel, /scrErrorField === "riskBand"/);
  assert.match(devPanel, /invalidAsq3Field=/);
  const scrFields = readFileSync("src/features/clinical/ClinicalPediatricScreeningFields.tsx", "utf8");
  assert.match(scrFields, /aria-invalid=\{invalidAsq3Field === key \|\| undefined\}/);
  assert.match(scrFields, /aria-describedby=\{invalidAsq3Field === key \? errorId : undefined\}/);
  assert.match(scrFields, /parseOptionalAsq3Score/);
  assert.doesNotMatch(devPanel, /setRiskBand\("low"\)/);
  const pedSection = readFileSync("src/features/clinical/ClinicalPediatricSection.tsx", "utf8");
  assert.match(pedSection, /<ClinicalPediatricDevelopmentPanel[\s\S]*?role=\{role\}/);

  // 4. R17: derivePediatricDentistryDefaults maps all age bands and boundary days accurately
  const today = "2026-12-29";
  assert.deepEqual(derivePediatricDentistryDefaults(null, today), {
    ageGuidanceBand: "",
    eruptionStage: "",
  });
  assert.deepEqual(derivePediatricDentistryDefaults("2027-01-05", today), {
    ageGuidanceBand: "",
    eruptionStage: "",
  });
  assert.deepEqual(derivePediatricDentistryDefaults("2026-12-29", today), {
    ageGuidanceBand: "0_12m",
    eruptionStage: "pre_eruption",
  });
  assert.deepEqual(derivePediatricDentistryDefaults("2026-06-30", today), {
    ageGuidanceBand: "0_12m",
    eruptionStage: "pre_eruption",
  }); // 182 days
  assert.deepEqual(derivePediatricDentistryDefaults("2026-06-29", today), {
    ageGuidanceBand: "0_12m",
    eruptionStage: "primary",
  }); // 183 days
  assert.deepEqual(derivePediatricDentistryDefaults("2025-12-29", today), {
    ageGuidanceBand: "0_12m",
    eruptionStage: "primary",
  }); // 365 days
  assert.deepEqual(derivePediatricDentistryDefaults("2025-12-28", today), {
    ageGuidanceBand: "1_3y",
    eruptionStage: "primary",
  }); // 366 days
  assert.deepEqual(derivePediatricDentistryDefaults("2023-12-30", today), {
    ageGuidanceBand: "1_3y",
    eruptionStage: "primary",
  }); // 1095 days
  assert.deepEqual(derivePediatricDentistryDefaults("2023-12-29", today), {
    ageGuidanceBand: "3_6y",
    eruptionStage: "primary",
  }); // 1096 days
  assert.deepEqual(derivePediatricDentistryDefaults("2020-12-30", today), {
    ageGuidanceBand: "3_6y",
    eruptionStage: "primary",
  }); // 2190 days
  assert.deepEqual(derivePediatricDentistryDefaults("2020-12-29", today), {
    ageGuidanceBand: "6_12y",
    eruptionStage: "mixed",
  }); // 2191 days
  assert.deepEqual(derivePediatricDentistryDefaults("2014-12-30", today), {
    ageGuidanceBand: "6_12y",
    eruptionStage: "mixed",
  }); // 4382 days
  assert.deepEqual(derivePediatricDentistryDefaults("2014-12-29", today), {
    ageGuidanceBand: "12_18y",
    eruptionStage: "permanent",
  }); // 4383 days
  assert.deepEqual(derivePediatricDentistryDefaults("2008-12-29", today), {
    ageGuidanceBand: "12_18y",
    eruptionStage: "permanent",
  }); // 6574 days
  assert.deepEqual(derivePediatricDentistryDefaults("2008-12-28", today), {
    ageGuidanceBand: "",
    eruptionStage: "permanent",
  }); // 6575 days

  // 5. Dentistry panel starts counseling false, cariesRiskLevel blank, and receives birthDate
  const pedDental = readFileSync("src/features/clinical/ClinicalPediatricDentistryPanel.tsx", "utf8");
  assert.match(pedDental, /const \[hygieneGuidance, setHygieneGuidance\] = useState\(false\);/);
  assert.match(pedDental, /const \[dietCounseling, setDietCounseling\] = useState\(false\);/);
  assert.match(pedDental, /useState<CariesRiskLevel \| "">\(""\)/);
  assert.doesNotMatch(pedDental, /setCariesRiskLevel\("moderate"\)/);
  assert.doesNotMatch(pedDental, /setHygieneGuidance\(true\)/);
  assert.doesNotMatch(pedDental, /setDietCounseling\(true\)/);
  assert.match(pedDental, /derivePediatricDentistryDefaults/);
  assert.match(pedDental, /Selecciona etapa de erupción/);
  assert.match(pedDental, /Selecciona riesgo de caries/);
  const dentalSection = readFileSync("src/features/clinical/ClinicalDentalSection.tsx", "utf8");
  assert.match(dentalSection, /<ClinicalPediatricDentistryPanel[\s\S]*?birthDate=\{patientBirthDate\}/);
});

test("hasPediatricVisitClinicalContent rejects empty pediatric visits and accepts any clinical datum", () => {
  assert.equal(hasPediatricVisitClinicalContent({}), false);
  assert.equal(
    hasPediatricVisitClinicalContent({
      historyPresentIllness: "   ",
      findings: "\n",
      assessment: "",
      indications: "",
      feeding: " ",
      development: "",
      nextDate: "",
      nextAction: "",
      vaccineReview: "",
      vaccineName: "",
      vaccineDate: "",
      iceIdeas: "",
      iceConcerns: "",
      iceExpectations: "",
      whyNowNote: "",
      socratesSummary: "",
      measurementsCount: 0,
    }),
    false,
  );

  for (const patch of [
    { historyPresentIllness: "Control sin síntomas" },
    { findings: "Normocoloreado" },
    { assessment: "Eutrófico" },
    { indications: "Continuar lactancia" },
    { feeding: "Lactancia materna exclusiva" },
    { development: "Sostén cefálico" },
    { nextDate: "2027-01-31" },
    { nextAction: "Peso y talla" },
    { vaccineReview: "Al día" },
    { vaccineName: "Pentavalente" },
    { vaccineDate: "2026-12-30" },
    { iceIdeas: "Preocupación por peso" },
    { iceConcerns: "Fiebre" },
    { iceExpectations: "Orientación" },
    { whyNowNote: "Control mensual" },
    { socratesSummary: "Inicio hace 2 días" },
    { measurementsCount: 1 },
  ]) {
    assert.equal(hasPediatricVisitClinicalContent(patch), true);
  }

  const pedModalSrc = readFileSync("src/features/clinical/ClinicalPediatricVisitModal.tsx", "utf8");
  const guardIdx = pedModalSrc.indexOf("hasPediatricVisitClinicalContent(");
  const createIdx = pedModalSrc.indexOf("await createEncounter(");
  assert.ok(guardIdx > -1 && createIdx > guardIdx, "ClinicalPediatricVisitModal must guard before createEncounter");
});

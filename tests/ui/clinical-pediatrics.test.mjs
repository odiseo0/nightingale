import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readAppCss } from "./_css.mjs";
import {
  computePediatricDosing,
  formatPediatricDosageInstructions,
  pediatricAgeSafetyNotices,
} from "../../src/features/clinical/pediatric-dosing-helpers.ts";
import {
  ageDaysOn,
  buildGrowthChartGeometry,
  findPediatricEncounters,
  GROWTH_INDICATORS,
  isInfantEligibleForFirstPediatricVisit,
  parsePediatricEncounter,
  serializePediatricEncounterFields,
  validatePediatricDevelopmentDraft,
  validatePediatricScreeningDraft,
  validatePediatricVisitDraft,
  wellChildAgeStage,
} from "../../src/features/clinical/pediatric-helpers.ts";
import {
  localTodayIso,
  resolveRequestedSection,
} from "../../src/features/clinical/record-helpers.ts";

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
  const profile = readFileSync("src/features/clinical/ClinicalProfileSection.tsx", "utf8");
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
  assert.match(growth, /evaluadas localmente \(OMS LMS\)/);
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
  assert.equal(wellChildAgeStage(10).stageLabel, "Recién nacido (0–28 días)");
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

  // Strict zero-vademecum isolation & DESIGN.md audit
  for (const path of [
    "src/features/clinical/pediatric-dosing-helpers.ts",
    "src/features/clinical/ClinicalPrescriptionEditorModal.tsx",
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

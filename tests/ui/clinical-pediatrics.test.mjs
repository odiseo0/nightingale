import test from "node:test";
import assert from "node:assert/strict";
import {
  ageDaysOn,
  buildGrowthChartGeometry,
  findPediatricEncounters,
  GROWTH_INDICATORS,
  isInfantEligibleForFirstPediatricVisit,
  parsePediatricEncounter,
  serializePediatricEncounterFields,
  validatePediatricVisitDraft,
} from "../../src/features/clinical/pediatric-helpers.ts";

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

test("covers all 4 online growth indicators and plots API points without local curve synthesis", () => {
  assert.deepEqual(
    GROWTH_INDICATORS.map((g) => g.id),
    [
      "weight_for_age",
      "length_height_for_age",
      "weight_for_length",
      "bmi_for_age",
    ],
  );
  assert.equal(buildGrowthChartGeometry([]), null);

  const geom = buildGrowthChartGeometry([
    {
      measuredAt: "2026-10-01T10:00:00Z",
      value: "4.2",
      ageMonths: 1,
      zScore: "-0.3",
      limitExplanation: null,
      sourceMeasurementId: "m1",
      sourceVersion: 1,
    },
    {
      measuredAt: "2026-12-01T10:00:00Z",
      value: "5.8",
      ageMonths: 3,
      zScore: null,
      limitExplanation: "Referencia no disponible",
      sourceMeasurementId: "m2",
      sourceVersion: 1,
    },
  ]);
  assert.ok(geom);
  assert.equal(geom.plotted.length, 2);
  assert.equal(geom.minAge, 1);
  assert.equal(geom.maxAge, 3);
});

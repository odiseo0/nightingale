import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildCorrectionDiff,
  buildMeasurementSeriesPlot,
  eligibleAppointmentsForEncounter,
  encounterLinkFromRow,
  filterMeasurementsByKindAndWindow,
  formatMeasurementReading,
  hasEncounterClinicalContent,
  validateMeasurementDraft,
} from "../../src/features/clinical/visit-helpers.ts";

test("validateMeasurementDraft respeta unidades UCUM, cero explícito y pares incompletos", () => {
  const zeroSat = validateMeasurementDraft({
    kind: "oxygen_saturation",
    valueText: "0",
  });
  assert.equal(zeroSat.ok, true);
  if (zeroSat.ok) {
    assert.equal(zeroSat.values.value, 0);
    assert.equal(zeroSat.values.unit, "%");
  }

  const partialBp = validateMeasurementDraft({
    kind: "blood_pressure",
    systolicText: "120",
    diastolicText: "",
  });
  assert.equal(partialBp.ok, true);
  if (partialBp.ok) {
    assert.equal(partialBp.values.systolicValue, 120);
    assert.equal(partialBp.values.diastolicValue, null);
    assert.equal(partialBp.values.unit, "mm[Hg]");
  }

  const emptyBp = validateMeasurementDraft({
    kind: "blood_pressure",
    systolicText: "",
    diastolicText: "",
  });
  assert.equal(emptyBp.ok, false);

  const outOfRangeTemp = validateMeasurementDraft({
    kind: "temperature",
    valueText: "49",
  });
  assert.equal(outOfRangeTemp.ok, false);
});

test("buildMeasurementSeriesPlot conserva huecos en componentes ausentes y nunca inventa cero", () => {
  const items = [
    {
      measurementId: "m1",
      patientId: "p1",
      encounterId: null,
      kind: "blood_pressure",
      measuredAt: "2026-05-01T10:00:00Z",
      capturedAtLocal: null,
      method: null,
      bodySite: null,
      value: null,
      systolicValue: 120,
      diastolicValue: 80,
      unit: "mm[Hg]",
      recordStatus: "valid",
      correctionReason: null,
      ageYears: 30,
      ageAsOf: "2026-05-01",
      patientVersion: 1,
      version: 1,
    },
    {
      measurementId: "m2",
      patientId: "p1",
      encounterId: null,
      kind: "blood_pressure",
      measuredAt: "2026-05-05T10:00:00Z",
      capturedAtLocal: null,
      method: null,
      bodySite: null,
      value: null,
      systolicValue: 125,
      diastolicValue: null,
      unit: "mm[Hg]",
      recordStatus: "valid",
      correctionReason: null,
      ageYears: 30,
      ageAsOf: "2026-05-05",
      patientVersion: 1,
      version: 1,
    },
    {
      measurementId: "m3",
      patientId: "p1",
      encounterId: null,
      kind: "blood_pressure",
      measuredAt: "2026-05-10T10:00:00Z",
      capturedAtLocal: null,
      method: null,
      bodySite: null,
      value: null,
      systolicValue: 118,
      diastolicValue: 76,
      unit: "mm[Hg]",
      recordStatus: "valid",
      correctionReason: null,
      ageYears: 30,
      ageAsOf: "2026-05-10",
      patientVersion: 1,
      version: 1,
    },
  ];
  const plot = buildMeasurementSeriesPlot(items, true);
  assert.ok(plot);
  const sys = plot.series.find((s) => s.key === "systolic");
  const dia = plot.series.find((s) => s.key === "diastolic");
  assert.equal(sys?.segments.length, 1);
  assert.equal(sys?.points.length, 3);
  assert.equal(dia?.segments.length, 2);
  assert.equal(dia?.points.length, 2);
  assert.equal(formatMeasurementReading(items[1]), "Sistólica 125");
});

test("filterMeasurementsByKindAndWindow excluye anuladas y respeta ventana", () => {
  const rows = [
    {
      accepted: {
        state: {
          measurementId: "m1",
          patientId: "p1",
          encounterId: null,
          kind: "weight",
          measuredAt: "2026-05-10T10:00:00Z",
          capturedAtLocal: null,
          method: null,
          bodySite: null,
          value: 70,
          systolicValue: null,
          diastolicValue: null,
          unit: "kg",
          recordStatus: "valid",
          correctionReason: null,
          ageYears: 30,
          ageAsOf: "2026-05-10",
          patientVersion: 1,
          version: 1,
        },
        version: 1,
      },
      provisional: null,
      operations: [],
    },
    {
      accepted: {
        state: {
          measurementId: "m2",
          patientId: "p1",
          encounterId: null,
          kind: "weight",
          measuredAt: "2026-01-01T10:00:00Z",
          capturedAtLocal: null,
          method: null,
          bodySite: null,
          value: 68,
          systolicValue: null,
          diastolicValue: null,
          unit: "kg",
          recordStatus: "entered-in-error",
          correctionReason: "Error",
          ageYears: 30,
          ageAsOf: "2026-01-01",
          patientVersion: 1,
          version: 2,
        },
        version: 2,
      },
      provisional: null,
      operations: [],
    },
  ];
  const res = filterMeasurementsByKindAndWindow(rows, "weight", "30", "2026-05-15");
  assert.equal(res.newestFirst.length, 1);
});

test("encounterLinkFromRow, eligibleAppointmentsForEncounter y buildCorrectionDiff", () => {
  const provisionalEnc = {
    accepted: null,
    provisional: {
      state: {
        encounterId: "enc-1",
        patientId: "p1",
        appointmentId: null,
        attendingProfessionalId: "prof-1",
        assistantUserId: null,
        occurredAt: "2026-05-10T10:00:00Z",
        endedAt: null,
        capturedAtLocal: "2026-05-10T10:00:00Z",
        reason: "Control",
        reasonSourceType: "professional",
        historyPresentIllness: null,
        findings: null,
        assessment: null,
        indications: null,
        recordStatus: "valid",
        correctionReason: null,
        version: 1,
      },
      operationId: "op-enc-1",
      expectedVersion: 0,
    },
    operations: [],
  };
  assert.deepEqual(encounterLinkFromRow(provisionalEnc), {
    encounterId: "enc-1",
    operationId: "op-enc-1",
  });

  const appts = [
    {
      accepted: {
        state: {
          appointmentId: "a1",
          patientId: "p1",
          patientName: "Ana",
          professionalId: "prof-1",
          professionalName: "Dra",
          serviceId: "s1",
          serviceName: "Consulta",
          startsAt: "2026-05-10T09:00:00Z",
          endsAt: "2026-05-10T09:30:00Z",
          status: "confirmed",
          bookingReason: null,
          responsibleContactId: null,
          locationName: "",
          locationAddress: "",
          locationCity: "",
          locationState: "",
          version: 1,
        },
        version: 1,
      },
      provisional: null,
      operations: [],
    },
    {
      accepted: {
        state: {
          appointmentId: "a2",
          patientId: "p1",
          patientName: "Ana",
          professionalId: "prof-1",
          professionalName: "Dra",
          serviceId: "s1",
          serviceName: "Cancelada",
          startsAt: "2026-05-10T08:00:00Z",
          endsAt: "2026-05-10T08:30:00Z",
          status: "cancelled",
          bookingReason: null,
          responsibleContactId: null,
          locationName: "",
          locationAddress: "",
          locationCity: "",
          locationState: "",
          version: 1,
        },
        version: 1,
      },
      provisional: null,
      operations: [],
    },
  ];
  const eligible = eligibleAppointmentsForEncounter(appts, Date.parse("2026-05-10T10:00:00Z"));
  assert.equal(eligible.length, 1);
  assert.equal(eligible[0].appointmentId, "a1");

  const diff = buildCorrectionDiff(
    { reason: "Original", findings: "" },
    { reason: "Corregido", findings: "" },
    [
      { key: "reason", label: "Motivo" },
      { key: "findings", label: "Hallazgos" },
    ],
  );
  assert.deepEqual(diff, [
    { key: "reason", label: "Motivo", before: "Original", after: "Corregido" },
  ]);
});

test("hasEncounterClinicalContent rejects empty encounters and all creation flows guard against empty saves", () => {
  assert.equal(hasEncounterClinicalContent({}), false);
  assert.equal(
    hasEncounterClinicalContent({
      reason: "   ",
      historyPresentIllness: "\t",
      findings: "",
      assessment: null,
      indications: undefined,
      iceIdeas: " ",
      iceConcerns: "",
      iceExpectations: "",
      whyNowNote: "",
      socratesSummary: "",
      hasMeasurements: false,
      hasExtraClinicalData: false,
    }),
    false,
  );

  for (const patch of [
    { reason: "Cefalea" },
    { historyPresentIllness: "2 días de evolución" },
    { findings: "Afebril" },
    { assessment: "Cefalea tensional" },
    { indications: "Hidratación" },
    { iceIdeas: "Estrés" },
    { iceConcerns: "Migraña" },
    { iceExpectations: "Alivio" },
    { whyNowNote: "Dolor persistente" },
    { socratesSummary: "Frontal, opresivo" },
    { hasMeasurements: true },
    { hasExtraClinicalData: true },
  ]) {
    assert.equal(hasEncounterClinicalContent(patch), true);
  }

  for (const file of [
    "src/features/clinical/ClinicalVisitModals.tsx",
    "src/features/clinical/ClinicalEditorPage.tsx",
    "src/features/clinical/useGeneralConsultation.ts",
  ]) {
    const src = readFileSync(file, "utf8");
    assert.match(src, /hasEncounterClinicalContent\(/, `${file} must guard empty encounters`);
  }

  const gpModalSrc = readFileSync("src/features/clinical/ClinicalGeneralConsultationModal.tsx", "utf8");
  assert.match(gpModalSrc, /allowEmptyEncounterForLinkedRecord:\s*true/);
  const gpWsSrc = readFileSync("src/features/clinical/ClinicalConsultationWorkspace.tsx", "utf8");
  assert.match(gpWsSrc, /allowEmptyEncounterForLinkedRecord:\s*true/);
});

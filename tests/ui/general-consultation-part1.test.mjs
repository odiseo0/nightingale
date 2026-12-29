import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  changedVitalsToRecord,
  computeAdultBmi,
  createDefaultGeneralExamDraft,
  formatGeneralPatientAge,
  GENERAL_EXAM_STATUS_LABELS,
  GENERAL_EXAM_SYSTEMS,
  hasAnyGeneralExamFinding,
  isAdultPatientOn,
  preloadTodayVitals,
  validateConsultationVitals,
} from "../../src/features/clinical/consultation-helpers.ts";

test("preloadTodayVitals preloads valid today entries and changedVitalsToRecord skips unchanged values", () => {
  const todayIso = "2026-12-28";
  const measurements = [
    {
      measurementId: "m-bp-today",
      kind: "blood_pressure",
      systolicValue: 130,
      diastolicValue: 85,
      value: null,
      unit: "mmHg",
      measuredAt: "2026-12-28T13:15:00Z",
      recordStatus: "valid",
    },
    {
      measurementId: "m-weight-old",
      kind: "weight",
      systolicValue: null,
      diastolicValue: null,
      value: 80,
      unit: "kg",
      measuredAt: "2026-12-20T13:15:00Z",
      recordStatus: "valid",
    },
    {
      measurementId: "m-hr-invalid",
      kind: "heart_rate",
      systolicValue: null,
      diastolicValue: null,
      value: 99,
      unit: "lpm",
      measuredAt: "2026-12-28T12:00:00Z",
      recordStatus: "entered-in-error",
    },
    {
      measurementId: "m-height-today",
      kind: "height",
      systolicValue: null,
      diastolicValue: null,
      value: 175,
      unit: "cm",
      measuredAt: "2026-12-28T13:10:00Z",
      recordStatus: "valid",
    },
  ];

  const { draft, sources } = preloadTodayVitals(measurements, todayIso, "UTC");
  assert.equal(draft.systolic, "130");
  assert.equal(draft.diastolic, "85");
  assert.equal(draft.height, "175");
  assert.equal(draft.weight, "");
  assert.equal(draft.heartRate, "");
  assert.equal(sources.blood_pressure?.timeLabel, "13:15");
  assert.equal(sources.height?.timeLabel, "13:10");

  // Unchanged preloaded vitals produce zero new records.
  assert.deepEqual(changedVitalsToRecord(draft, sources), []);

  // Only new/modified vitals are returned with canonical UCUM units.
  const modified = {
    ...draft,
    systolic: "128",
    heartRate: "72",
    respiratoryRate: "16",
    temperature: "36.7",
    oxygenSaturation: "98",
    weight: "72.5",
  };
  const changed = changedVitalsToRecord(modified, sources);
  const byKind = Object.fromEntries(changed.map((c) => [c.kind, c.unit]));
  assert.deepEqual(byKind, {
    blood_pressure: "mm[Hg]",
    heart_rate: "/min",
    respiratory_rate: "/min",
    temperature: "Cel",
    oxygen_saturation: "%",
    weight: "kg",
  });

  const withHeight = changedVitalsToRecord(
    { ...draft, height: "178" },
    sources,
  );
  assert.equal(withHeight.length, 1);
  assert.equal(withHeight[0].kind, "height");
  assert.equal(withHeight[0].unit, "cm");

  // Negative-offset timezone check (America/Caracas UTC-4): 2026-12-29T01:30Z is 2026-12-28 21:30 local.
  const caracas = preloadTodayVitals(
    [
      {
        measurementId: "m-bp-night",
        kind: "blood_pressure",
        systolicValue: 122,
        diastolicValue: 78,
        value: null,
        unit: "mm[Hg]",
        measuredAt: "2026-12-29T01:30:00Z",
        recordStatus: "valid",
      },
    ],
    "2026-12-28",
    "America/Caracas",
  );
  assert.equal(caracas.draft.systolic, "122");
  assert.equal(caracas.draft.diastolic, "78");
  assert.equal(caracas.sources.blood_pressure?.timeLabel, "21:30");

  assert.equal(validateConsultationVitals(modified), null);
  assert.ok(validateConsultationVitals({ ...modified, temperature: "12" }));
  assert.ok(validateConsultationVitals({ ...modified, oxygenSaturation: "150" }));
  assert.ok(validateConsultationVitals({ ...modified, systolic: "999" }));

  // Numeric equality avoids duplicate vitals on trailing zeros ("37.0" === 37, "120.0" === 120).
  const trailingZero = { ...draft, systolic: "130.0", diastolic: "85.0", height: "175.0" };
  assert.deepEqual(changedVitalsToRecord(trailingZero, sources), []);

  // Shared age & adult BMI gating helpers.
  assert.equal(formatGeneralPatientAge("2026-06-28", "2026-12-28"), "6 meses");
  assert.equal(formatGeneralPatientAge("2025-12-28", "2026-12-28"), "1 año");
  assert.equal(formatGeneralPatientAge("2020-01-01", "2026-12-28"), "6 años");
  assert.equal(formatGeneralPatientAge("2025-02-31", "2026-12-28"), null);
  assert.equal(isAdultPatientOn("2008-12-29", "2026-12-28"), false);
  assert.equal(isAdultPatientOn("2008-12-28", "2026-12-28"), true);
  assert.equal(isAdultPatientOn(null, "2026-12-28"), false);
});

test("computeAdultBmi is strictly informative and rejects invalid dimensions", () => {
  const bmi = computeAdultBmi(70, 175);
  assert.ok(bmi !== null);
  assert.equal(bmi.formatted, "22.9");
  assert.deepEqual(Object.keys(bmi).sort(), ["formatted", "value"]);
  assert.equal(computeAdultBmi(0, 175), null);
  assert.equal(computeAdultBmi(70, 30), null);
  assert.equal(computeAdultBmi("abc", 175), null);
});

test("adult physical exam defaults all 8 systems to not_examined with zero specialty/billing leaks", () => {
  assert.equal(GENERAL_EXAM_SYSTEMS.length, 8);
  assert.equal(GENERAL_EXAM_STATUS_LABELS.not_examined, "No examinado");
  const draft = createDefaultGeneralExamDraft();
  for (const sys of GENERAL_EXAM_SYSTEMS) {
    assert.equal(draft[sys.statusField], "not_examined");
    assert.equal(draft[sys.noteField], "");
  }
  assert.equal(hasAnyGeneralExamFinding(draft), false);
  assert.equal(
    hasAnyGeneralExamFinding({ ...draft, cardiopulmonaryStatus: "normal" }),
    true,
  );

  const gpFiles = [
    "src/features/clinical/GeneralConsultationVitalsBlock.tsx",
    "src/features/clinical/GeneralPhysicalExamBlock.tsx",
  ];
  for (const file of gpFiles) {
    const src = readFileSync(file, "utf8");
    assert.doesNotMatch(src, /pediatric|dental|odont|billing/i);
    assert.doesNotMatch(src, /weight=/);
  }
  const examSrc = readFileSync("src/features/clinical/GeneralPhysicalExamBlock.tsx", "utf8");
  assert.match(examSrc, /<details\b/);
  assert.match(examSrc, /consultation-disclosure/);
  assert.match(examSrc, /const committed = setSystemStatus\(/);
  assert.match(examSrc, /if \(committed\)/);

  const hookSrc = readFileSync("src/features/clinical/useGeneralConsultation.ts", "utf8");
  assert.match(hookSrc, /\.filter\(\(m\) => m\.encounterId === targetEncounterId\)\s*\.sort\(\(a, b\) => b\.measuredAt\.localeCompare\(a\.measuredAt\)\)/);
  assert.match(hookSrc, /formatTimeHhMm\(m\.measuredAt, activeZone\)/);
  assert.doesNotMatch(hookSrc, /m\.measuredAt\.slice\(11, 16\)/);
  assert.match(hookSrc, /latestTplById\.get\(rec\.templateId\)\?\.templateStatus \?\? exact\.templateStatus/);

  const vitalsSrc = readFileSync("src/features/clinical/GeneralConsultationVitalsBlock.tsx", "utf8");
  assert.match(vitalsSrc, /source\.dateLabel/);
  assert.match(vitalsSrc, /Registrado hoy · \$\{source\.timeLabel\}/);
});

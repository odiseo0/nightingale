import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  canShareDocumentInHub,
  COPY_KIND_LABELS,
  DOCUMENT_TYPE_LABELS,
} from "../../src/features/clinical/document-helpers.ts";
import {
  DENTAL_QUADRANTS,
  PERIODONTAL_SITE_ORDER,
  computeNicMm,
  dentitionForTooth,
  effectiveOdontogramLayer,
  findCatalogUpdates,
  formatSpecialtyRecordValue,
  hasDuplicateActiveDentalFinding,
  indexTemplateVersions,
  isPreexistingFinding,
  isValidToothFdi,
  nextPeriodontalSiteTarget,
  parseFdiListInput,
  pickSpatialNeighbor,
  quadrantTeeth,
  shouldAutoAdvanceProbing,
  summarizePeriodontalTeethLocal,
  validateSpecialtyRecordValues,
  validateTemplateDraft,
} from "../../src/features/clinical/specialty-helpers.ts";

test("resolves historical template v1 after v2 update and detects remote updates", () => {
  const v1 = {
    templateId: "tpl-1",
    name: "Odontología inicial",
    specialty: "dentistry",
    templateStatus: "active",
    changeNote: null,
    version: 1,
    fields: [
      {
        fieldKey: "motivo",
        label: "Motivo v1",
        fieldKind: "text",
        displayOrder: 1,
        required: true,
        options: null,
      },
    ],
  };
  const v2 = {
    ...v1,
    templateStatus: "retired",
    version: 2,
    fields: [
      {
        fieldKey: "motivo",
        label: "Motivo v2",
        fieldKind: "text",
        displayOrder: 1,
        required: true,
        options: null,
      },
    ],
  };
  const latestRows = [{ accepted: { version: 2, state: v2 }, provisional: null, operations: [] }];
  const resolve = indexTemplateVersions([v1, v2], latestRows);

  assert.equal(resolve("tpl-1", 1)?.fields[0].label, "Motivo v1");
  assert.equal(resolve("tpl-1", 2)?.fields[0].label, "Motivo v2");

  const updates = findCatalogUpdates(
    [{ accepted: { version: 1, state: v1 }, provisional: null, operations: [] }],
    [v2],
  );
  assert.equal(updates.get("tpl-1")?.hasUpdate, true);
  assert.equal(updates.get("tpl-1")?.remoteVersion, 2);
});

test("validates template draft and specialty record values preserving 0, false, and partial dates", () => {
  const draft = validateTemplateDraft({
    name: "Control dental",
    changeNote: "",
    fields: [
      { fieldKey: "", label: "Motivo", fieldKind: "text", required: true, options: "" },
      { fieldKey: "", label: "Piezas", fieldKind: "number", required: false, options: "" },
      { fieldKey: "", label: "Seguimiento", fieldKind: "boolean", required: false, options: "" },
      { fieldKey: "", label: "Fecha control", fieldKind: "date_partial", required: false, options: "" },
    ],
  });
  assert.equal(draft.ok, true);
  if (!draft.ok) return;

  const validated = validateSpecialtyRecordValues(draft.value.fields, {
    motivo: "Revisión",
    piezas: "0",
    seguimiento: "false",
    fecha_control: "2026-11",
  });
  assert.equal(validated.ok, true);
  if (!validated.ok) return;
  assert.equal(validated.values.length, 4);
  assert.equal(
    formatSpecialtyRecordValue(draft.value.fields[1], validated.values[1], "UTC"),
    "0",
  );
  assert.equal(
    formatSpecialtyRecordValue(draft.value.fields[2], validated.values[2], "UTC"),
    "No",
  );

  const missingRequired = validateSpecialtyRecordValues(draft.value.fields, {
    motivo: "",
    piezas: "0",
  });
  assert.equal(missingRequired.ok, false);
});

test("validates FDI permanent and primary teeth, quadrants, and duplicate active findings", () => {
  assert.equal(isValidToothFdi(18), true);
  assert.equal(isValidToothFdi(48), true);
  assert.equal(isValidToothFdi(55), true);
  assert.equal(isValidToothFdi(85), true);
  assert.equal(isValidToothFdi(56), false);
  assert.equal(isValidToothFdi(19), false);
  assert.equal(dentitionForTooth(11), "permanent");
  assert.equal(dentitionForTooth(51), "temporary");
  assert.deepEqual(quadrantTeeth(1, 8, false), [18, 17, 16, 15, 14, 13, 12, 11]);
  assert.deepEqual(quadrantTeeth(6, 5, true), [61, 62, 63, 64, 65]);

  const existing = [
    {
      accepted: {
        version: 1,
        state: {
          findingId: "f1",
          patientId: "p1",
          toothFdi: 16,
          findingKind: "caries",
          surface: "oclusal",
          findingStatus: "active",
          encounterId: null,
          recordedDate: "2026-12-01",
          capturedAtLocal: null,
          note: null,
          recordStatus: "valid",
          correctionReason: null,
          version: 1,
        },
      },
      provisional: null,
      operations: [],
    },
  ];
  assert.equal(
    hasDuplicateActiveDentalFinding(existing, {
      toothFdi: 16,
      findingKind: "caries",
      surface: "oclusal",
    }),
    true,
  );
  assert.equal(
    hasDuplicateActiveDentalFinding(
      existing,
      { toothFdi: 16, findingKind: "caries", surface: "oclusal" },
      "f1",
    ),
    false,
  );
});

test("pickSpatialNeighbor selects aligned neighbor and returns null at boundaries", () => {
  const candidates = [
    { left: 0, right: 36, top: 0, bottom: 40 },   // 0: row 0, col 0
    { left: 40, right: 76, top: 0, bottom: 40 },  // 1: row 0, col 1
    { left: 0, right: 36, top: 60, bottom: 100 }, // 2: row 1, col 0
  ];
  assert.equal(pickSpatialNeighbor(candidates[0], candidates, "ArrowRight"), 1);
  assert.equal(pickSpatialNeighbor(candidates[0], candidates, "ArrowDown"), 2);
  assert.equal(pickSpatialNeighbor(candidates[0], candidates, "ArrowLeft"), null);
  assert.equal(pickSpatialNeighbor(candidates[0], candidates, "ArrowUp"), null);
});

test("3-layer odontogram helpers, mixed dentition, and preexisting immutability", () => {
  assert.equal(DENTAL_QUADRANTS.mixed.length, 8);
  const mixedTeeth = DENTAL_QUADRANTS.mixed.flatMap((q) =>
    quadrantTeeth(q.quadrant, q.size, q.ascending),
  );
  assert.equal(mixedTeeth.length, 52);
  assert.ok(mixedTeeth.includes(11) && mixedTeeth.includes(51) && mixedTeeth.includes(85));

  assert.equal(effectiveOdontogramLayer({}), "active_finding");
  assert.equal(effectiveOdontogramLayer({ layer: "preexisting" }), "preexisting");
  assert.equal(isPreexistingFinding({ layer: "preexisting" }), true);
  assert.equal(isPreexistingFinding({ layer: "active_finding" }), false);

  const preexistingRow = [
    {
      accepted: {
        version: 1,
        state: {
          findingId: "f-pre",
          patientId: "p1",
          layer: "preexisting",
          toothFdi: 16,
          findingKind: "amalgam",
          surface: "oclusal",
          findingStatus: "active",
          encounterId: null,
          recordedDate: "2026-11-20",
          capturedAtLocal: null,
          note: null,
          recordStatus: "valid",
          correctionReason: null,
          version: 1,
        },
      },
      provisional: null,
      operations: [],
    },
  ];
  assert.equal(
    hasDuplicateActiveDentalFinding(preexistingRow, {
      layer: "active_finding",
      toothFdi: 16,
      findingKind: "amalgam",
      surface: "oclusal",
    }),
    false,
  );
  assert.equal(
    hasDuplicateActiveDentalFinding(preexistingRow, {
      layer: "preexisting",
      toothFdi: 16,
      findingKind: "amalgam",
      surface: "oclusal",
    }),
    true,
  );
});

test("periodontogram NIC, % BOP, and keyboard auto-advance parity", () => {
  assert.equal(computeNicMm(4, -2), 2);
  assert.equal(computeNicMm(3, 1), 4);

  const summary = summarizePeriodontalTeethLocal([
    {
      toothFdi: 16,
      isMissing: false,
      isImplant: false,
      mobilityGrade: 1,
      furcationGrade: 0,
      note: null,
      sites: PERIODONTAL_SITE_ORDER.map((siteCode, idx) => ({
        siteCode,
        probingDepthMm: idx === 0 ? 4 : 2,
        gingivalMarginMm: idx === 0 ? -2 : 0,
        bleedingOnProbing: idx === 0,
        suppuration: false,
        plaque: false,
      })),
    },
    {
      toothFdi: 18,
      isMissing: true,
      isImplant: false,
      mobilityGrade: null,
      furcationGrade: null,
      note: null,
      sites: [],
    },
  ]);
  assert.equal(summary.chartedTeethCount, 2);
  assert.equal(summary.missingTeethCount, 1);
  assert.equal(summary.bopPercent, "16.67");
  assert.equal(summary.pocketsGe4MmCount, 1);
  assert.equal(summary.maxNicMm, 2);

  assert.equal(shouldAutoAdvanceProbing("0"), true);
  assert.equal(shouldAutoAdvanceProbing("3"), true);
  assert.equal(shouldAutoAdvanceProbing("1"), false);
  assert.equal(shouldAutoAdvanceProbing("12"), true);
  assert.equal(shouldAutoAdvanceProbing("16"), false);

  const teethOrder = [
    { toothFdi: 18, isMissing: false, isImplant: false, mobilityGrade: null, furcationGrade: null, note: null, sites: [] },
    { toothFdi: 17, isMissing: true, isImplant: false, mobilityGrade: null, furcationGrade: null, note: null, sites: [] },
    { toothFdi: 16, isMissing: false, isImplant: false, mobilityGrade: null, furcationGrade: null, note: null, sites: [] },
  ];
  assert.deepEqual(nextPeriodontalSiteTarget(teethOrder, 18, "MB"), { toothFdi: 18, siteCode: "B" });
  assert.deepEqual(nextPeriodontalSiteTarget(teethOrder, 18, "DL"), { toothFdi: 16, siteCode: "MB" });
  assert.equal(nextPeriodontalSiteTarget(teethOrder, 16, "DL"), null);
});

test("parseFdiListInput parses unique FDI teeth and rejects invalid or duplicate entries", () => {
  assert.deepEqual(parseFdiListInput("16, 26 55"), [16, 26, 55]);
  assert.equal(parseFdiListInput("16, 16"), null);
  assert.equal(parseFdiListInput("19"), null);
  assert.equal(parseFdiListInput("   "), null);
});

test("private informed consents never share in Hub and dental components respect DESIGN.md", () => {
  assert.equal(DOCUMENT_TYPE_LABELS.informed_consent, "Consentimiento informado");
  assert.equal(COPY_KIND_LABELS.informed_consent, "Copia de consentimiento informado");
  assert.equal(canShareDocumentInHub("informed_consent"), false);
  assert.equal(canShareDocumentInHub("prescription"), true);
  assert.equal(canShareDocumentInHub("diagnostic_order"), true);

  for (const rel of [
    "src/features/clinical/ClinicalDentalSystemicBanner.tsx",
    "src/features/clinical/ClinicalInformedConsentEditorModal.tsx",
  ]) {
    const src = fs.readFileSync(path.resolve(rel), "utf8");
    assert.equal(/#fff\b|#ffffff\b/i.test(src), false, `${rel} must not hardcode #fff`);
    assert.equal(src.includes("@phosphor-icons/react"), true, `${rel} must use Phosphor icons`);
  }
});

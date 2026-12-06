import test from "node:test";
import assert from "node:assert/strict";
import {
  dentitionForTooth,
  findCatalogUpdates,
  formatSpecialtyRecordValue,
  hasDuplicateActiveDentalFinding,
  indexTemplateVersions,
  isValidToothFdi,
  pickSpatialNeighbor,
  quadrantTeeth,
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

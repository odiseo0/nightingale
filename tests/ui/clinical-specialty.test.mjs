import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { readAppCss } from "./_css.mjs";
import { resolveAppointmentClinicalSection } from "../../src/features/appointments/appointment-helpers.ts";
import {
  canShareDocumentInHub,
  COPY_KIND_LABELS,
  DOCUMENT_TYPE_LABELS,
  documentTitleOf,
  itemSummaryLabel,
} from "../../src/features/clinical/document-helpers.ts";
import { isPediatricDentistryComposed } from "../../src/features/clinical/record-helpers.ts";
import {
  AGE_GUIDANCE_BAND_LABELS,
  buildFollowUpBookingHref,
  CARIES_RISK_LABELS,
  DENTAL_QUADRANTS,
  ERUPTION_STAGE_LABELS,
  FOLLOW_UP_URGENCY_META,
  PERIODONTAL_SITE_ORDER,
  computeNicMm,
  dentitionForTooth,
  effectiveOdontogramLayer,
  findCatalogUpdates,
  formatSpecialtyRecordValue,
  hasDuplicateActiveDentalFinding,
  indexTemplateVersions,
  isPreexistingFinding,
  isValidPrimaryToothFdi,
  isValidToothFdi,
  nextPeriodontalSiteTarget,
  parseFdiListInput,
  parseFdiTeethInput,
  partitionPediatricDentalPreventive,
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
    "src/features/clinical/ClinicalPediatricDentistryPanel.tsx",
    "src/features/clinical/ClinicalPediatricAapdCeilingCard.tsx",
  ]) {
    const src = fs.readFileSync(path.resolve(rel), "utf8");
    assert.equal(/#fff\b|#ffffff\b/i.test(src), false, `${rel} must not hardcode #fff`);
    assert.equal(src.includes("@phosphor-icons/react"), true, `${rel} must use Phosphor icons`);
  }

  const pedPanelSrc = [
    fs.readFileSync(path.resolve("src/features/clinical/ClinicalPediatricDentistryPanel.tsx"), "utf8"),
    fs.readFileSync(path.resolve("src/features/clinical/ClinicalPediatricAapdCeilingCard.tsx"), "utf8"),
  ].join("\n");
  for (const undefinedClass of ["clinical-stack", "clinical-grid", "clinical-table", "primary-button"]) {
    assert.equal(
      pedPanelSrc.includes(undefinedClass),
      false,
      `ClinicalPediatricDentistryPanel must not reference undefined CSS class ${undefinedClass}`,
    );
  }
  for (const requiredToken of [
    "btn--primary",
    "Modal",
    "<fieldset",
    "<legend>",
    'scope="row"',
    'role="region"',
    "aria-expanded",
    "aria-invalid",
    "tabular-nums",
  ]) {
    assert.equal(
      pedPanelSrc.includes(requiredToken),
      true,
      `ClinicalPediatricDentistryPanel must include ${requiredToken}`,
    );
  }

  const cssSrc = readAppCss();
  assert.equal(cssSrc.includes(".ped-aapd-table-wrap"), true);
  assert.equal(cssSrc.includes(".ped-dental-fieldset"), true);
  assert.equal(cssSrc.includes("@container (width < 600px)"), true);
  assert.equal(/#fff\b|#ffffff\b/i.test(cssSrc), false);
});

test("Fase 4 pediatric dentistry helpers validate composed activation, primary FDI 51-85, and preventive partitioning", () => {
  assert.equal(isPediatricDentistryComposed(["pediatric_dentistry"]), true);
  assert.equal(isPediatricDentistryComposed(["pediatrics", "dentistry"]), true);
  assert.equal(isPediatricDentistryComposed(["dentistry"]), false);
  assert.equal(isPediatricDentistryComposed(["pediatrics"]), false);

  assert.equal(CARIES_RISK_LABELS.high, "Alto");
  assert.equal(ERUPTION_STAGE_LABELS.mixed, "Mixta");
  assert.equal(AGE_GUIDANCE_BAND_LABELS["6_12y"], "6–12 años");

  assert.equal(isValidPrimaryToothFdi(51), true);
  assert.equal(isValidPrimaryToothFdi(85), true);
  assert.equal(isValidPrimaryToothFdi(56), false);
  assert.equal(isValidPrimaryToothFdi(16), false);

  assert.deepEqual(parseFdiTeethInput("", false), { ok: true, teeth: [] });
  assert.deepEqual(parseFdiTeethInput("16, 26 55", false), { ok: true, teeth: [16, 26, 55] });
  assert.deepEqual(parseFdiTeethInput("51, 85", true), { ok: true, teeth: [51, 85] });
  assert.equal(parseFdiTeethInput("16", true).ok, false);
  assert.equal(parseFdiTeethInput("56", true).ok, false);
  assert.equal(parseFdiTeethInput("51, 51", true).ok, false);

  const row = (recordId, recordedAt, recordStatus) => ({
    entityType: "pediatric_dental_preventive_record",
    entityId: recordId,
    accepted: {
      version: 1,
      state: {
        recordId,
        patientId: "p-1",
        encounterId: null,
        recordedAt,
        capturedAtLocal: null,
        cariesRiskLevel: "moderate",
        fluorideVarnishApplied: true,
        fluorideVarnishProduct: "NaF 5%",
        fluorideNextDueDate: null,
        sealantTeethFdi: [16],
        eruptionStage: "mixed",
        eruptingTeethFdi: [],
        exfoliatingTeethFdi: [51],
        hygieneGuidanceGiven: true,
        dietCounselingGiven: true,
        ageGuidanceBand: "6_12y",
        notes: null,
        recordStatus,
        correctionReason: recordStatus === "entered-in-error" ? "Err" : null,
        version: 1,
      },
    },
    provisional: null,
    syncStatus: "accepted",
    pendingOperationCount: 0,
    failedOperationCount: 0,
    operations: [],
  });

  const partitioned = partitionPediatricDentalPreventive([
    row("r-1", "2026-12-10T10:00:00Z", "valid"),
    row("r-2", "2026-12-15T10:00:00Z", "valid"),
    row("r-3", "2026-12-12T10:00:00Z", "entered-in-error"),
  ]);
  assert.deepEqual(
    partitioned.valid.map((item) => item.entityId),
    ["r-2", "r-1"],
  );
  assert.deepEqual(
    partitioned.invalidated.map((item) => item.entityId),
    ["r-3"],
  );
});

test("Fase 4C synergy encodes only neutral draft parameters and resolves Agenda -> Clinic context safely", () => {
  assert.equal(FOLLOW_UP_URGENCY_META.overdue.label, "Atrasado");
  assert.equal(FOLLOW_UP_URGENCY_META.upcoming.label, "Próximo");

  const href = buildFollowUpBookingHref("pat-7y", {
    suggestedDate: "2027-01-10",
    neutralBookingLabel: "Control preventivo odontopediátrico",
  });
  const parsed = new URL(href, "https://nightingale.local");
  assert.equal(parsed.pathname, "/cita/nueva");
  assert.equal(parsed.searchParams.get("paciente"), "pat-7y");
  assert.equal(parsed.searchParams.get("fecha"), "2027-01-10");
  assert.equal(parsed.searchParams.get("motivo"), "Control preventivo odontopediátrico");
  assert.equal(parsed.searchParams.get("origen"), "clinica");

  const fullPerms = {
    clinicalProfile: "read",
    conditions: "read",
    allergies: "read",
    encounters: "read",
    notes: "read",
    measurements: "read",
    immunizations: "read",
    antecedents: "read",
    carePlans: "read",
    declaredMedications: "read",
    diagnosticReports: "read",
    specialtyTemplates: "read",
  };

  assert.equal(
    resolveAppointmentClinicalSection({
      enabledSpecialtyModules: ["pediatric_dentistry"],
      permissions: fullPerms,
      hasLinkedEncounter: true,
      linkedEncounterId: "enc-1",
      patientBirthDate: "2019-06-01",
      todayIso: "2026-12-15",
    }),
    "?seccion=encounters&registro=enc-1",
  );
  assert.equal(
    resolveAppointmentClinicalSection({
      enabledSpecialtyModules: ["pediatric_dentistry"],
      permissions: fullPerms,
      hasLinkedEncounter: false,
      linkedEncounterId: null,
      patientBirthDate: "2019-06-01",
      todayIso: "2026-12-15",
    }),
    "?seccion=dental",
  );
  assert.equal(
    resolveAppointmentClinicalSection({
      enabledSpecialtyModules: ["pediatrics"],
      permissions: fullPerms,
      hasLinkedEncounter: false,
      linkedEncounterId: null,
      patientBirthDate: "2023-06-01",
      todayIso: "2026-12-15",
    }),
    "?seccion=pediatric",
  );
  assert.equal(
    resolveAppointmentClinicalSection({
      enabledSpecialtyModules: ["dentistry"],
      permissions: { ...fullPerms, specialtyTemplates: "none" },
      hasLinkedEncounter: false,
      linkedEncounterId: null,
      patientBirthDate: "1990-01-01",
      todayIso: "2026-12-15",
    }),
    "?seccion=encounters",
  );

  for (const rel of [
    "src/features/clinical/ClinicalFollowUpSuggestionsPanel.tsx",
    "src/features/appointments/AppointmentEditorPage.tsx",
  ]) {
    const src = fs.readFileSync(path.resolve(rel), "utf8");
    assert.equal(/#fff\b|#ffffff\b/i.test(src), false, `${rel} must not hardcode #fff`);
    assert.equal(src.includes("@phosphor-icons/react"), true, `${rel} must use Phosphor icons`);
  }
  const followUpSrc = fs.readFileSync(
    path.resolve("src/features/clinical/ClinicalFollowUpSuggestionsPanel.tsx"),
    "utf8",
  );
  assert.equal(followUpSrc.includes("createAppointment"), false);
  assert.equal(followUpSrc.includes("tabular-nums"), true);

  // Regression assertions: NIC tooltip parity, non-color dental active marker, parent_guidance summary, set-based modulesDirty
  const perioSrc = fs.readFileSync(
    path.resolve("src/features/clinical/ClinicalPeriodontogramPanel.tsx"),
    "utf8",
  );
  assert.equal(perioSrc.includes("positivo en recesión"), true);
  assert.equal(perioSrc.includes("!(draftKey in marginDrafts)"), true);
  const dentalSrc = [
    fs.readFileSync(path.resolve("src/features/clinical/ClinicalDentalSection.tsx"), "utf8"),
    fs.readFileSync(path.resolve("src/features/clinical/ClinicalOdontogramArchGrid.tsx"), "utf8"),
  ].join("\n");
  assert.equal(dentalSrc.includes("chart-tooth-active-mark"), true);
  assert.equal(dentalSrc.includes("toothFindingIdsKey"), true);
  assert.equal(
    documentTitleOf({
      documentType: "parent_guidance",
      documentNumber: null,
    }),
    "Borrador de guía para padres",
  );
  assert.match(
    itemSummaryLabel({
      documentType: "parent_guidance",
      safetyNettingNotes: "Fiebre > 39C",
      anticipatoryGuidanceNotes: null,
      prescriptionItems: [],
      diagnosticOrderItems: [],
    }),
    /signos de alarma/,
  );
  const settingsSrc = fs.readFileSync(
    path.resolve("src/features/settings/AccountSettingsPage.tsx"),
    "utf8",
  );
  assert.equal(settingsSrc.includes("new Set(originalModules)"), true);

  // Dental UI regression assertions: unified underline tabs, silent clean banner, modal Lab creation, print hygiene, non-grid td in periodontogram, sr-only instead of visually-hidden, Guardar button, streamlined session chips
  const appCss = readAppCss();
  assert.match(appCss, /\.dental-tablist\s*\{[^}]*overflow-y:\s*hidden;/s);
  assert.match(appCss, /\.dental-tablist\s*\{[^}]*border-block-end:\s*1px solid var\(--color-border\);/s);
  assert.equal(appCss.includes('.dental-tab[aria-selected="true"]::after'), true);
  assert.equal(dentalSrc.includes('className="dental-tab"'), true);
  assert.equal(dentalSrc.includes("civilToday(zone)"), true);

  const bannerSrc = fs.readFileSync(
    path.resolve("src/features/clinical/ClinicalDentalSystemicBanner.tsx"),
    "utf8",
  );
  assert.match(bannerSrc, /if \(alertCount === 0 && missingCount === 0\)\s*\{\s*return null;/s);
  assert.equal(bannerSrc.includes("Cruce sistémico local sin alertas activas"), false);

  const labSrc = fs.readFileSync(
    path.resolve("src/features/clinical/ClinicalDentalLabPanel.tsx"),
    "utf8",
  );
  assert.match(labSrc, /<Modal[\s\S]*open=\{editorOpen\}/);
  assert.match(labSrc, /formError/);

  const printCss = fs.readFileSync(path.resolve("src/styles/print.css"), "utf8");
  assert.match(printCss, /\.pediatric-subtabs/);
  assert.match(printCss, /\.dental-tablist/);

  const perioCellRule = appCss.match(/\.perio-cell\s*\{[^}]*\}/)?.[0] ?? "";
  assert.equal(perioCellRule.includes("display: grid"), false);
  const perioBodyRule = appCss.match(/\.perio-cell-body\s*\{[^}]*\}/)?.[0] ?? "";
  assert.equal(perioBodyRule.includes("display: grid"), true);

  assert.equal(perioSrc.includes("visually-hidden"), false);
  assert.equal(perioSrc.includes("sr-only"), true);
  assert.equal(perioSrc.includes("Guardar periodontograma"), false);
  assert.equal(perioSrc.includes('"Guardar"'), true);

  const dentalSessionsSrc = fs.readFileSync(
    path.resolve("src/features/clinical/ClinicalDentalSessionsPanel.tsx"),
    "utf8",
  );
  assert.equal(dentalSessionsSrc.includes("dental-quick-chip"), true);
  assert.equal(dentalSessionsSrc.includes("dental-notes-textarea"), true);
});

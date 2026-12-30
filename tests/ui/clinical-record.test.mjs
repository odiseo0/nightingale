import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  availableHistoryPrintModes,
  buildPediatricGrowthRows,
  countConfidentialRecords,
  filterPrintableAdolescentAssessments,
  filterPrintableAllergies,
  filterPrintableConditions,
  filterPrintableEncounters,
  filterPrintableNotes,
  filterPrintableValid,
  resolveDefaultHistoryPrintMode,
  summarizeLatestMeasurements,
} from "../../src/features/clinical/history-print-helpers.ts";
import {
  activeAllergiesOf,
  activeConditionsOf,
  baseOfClinical,
  buildClinicalSafetySummary,
  canonicalNavSection,
  canReadChartSection,
  canWriteChartSection,
  CHART_SECTION_LABELS,
  defaultChartSectionForModules,
  filterHistoryReferences,
  findSectionPair,
  formatClinicalAge,
  formatClinicalShortDate,
  hasAnyClinicalRead,
  hasAnyProfileHubRead,
  isDentistryModuleEnabled,
  isEditableRisk,
  isPediatricsModuleEnabled,
  isProfileHubSection,
  isValidClinicalDate,
  resolveRequestedSection,
  toggleSpecialtyModule,
  visibleChartSectionGroups,
} from "../../src/features/clinical/record-helpers.ts";

const emptyPermissions = {
  clinicalProfile: "none",
  conditions: "none",
  allergies: "none",
  encounters: "none",
  notes: "none",
  measurements: "none",
  immunizations: "none",
  antecedents: "none",
  carePlans: "none",
  declaredMedications: "none",
  diagnosticReports: "none",
  specialtyTemplates: "none",
};

test("permisos independientes por sección ocultan secciones denegadas y bloquean enlaces directos", () => {
  assert.equal(hasAnyClinicalRead(emptyPermissions), false);
  assert.equal(hasAnyProfileHubRead(emptyPermissions), false);
  assert.deepEqual(visibleChartSectionGroups(emptyPermissions), []);
  assert.equal(resolveRequestedSection("allergies", emptyPermissions).denied, true);
  assert.equal(resolveRequestedSection("clinicalProfile", emptyPermissions).denied, true);

  const partial = {
    ...emptyPermissions,
    allergies: "read",
    encounters: "read_write",
    specialtyTemplates: "read",
  };
  assert.equal(hasAnyClinicalRead(partial), true);
  assert.equal(hasAnyProfileHubRead(partial), true);
  assert.equal(canReadChartSection(partial, "clinicalProfile"), false);
  assert.equal(canReadChartSection(partial, "allergies"), true);
  assert.equal(canWriteChartSection(partial, "allergies"), false);
  assert.equal(canReadChartSection(partial, "encounters"), true);
  assert.equal(canWriteChartSection(partial, "encounters"), true);
  assert.equal(canReadChartSection(partial, "conditions"), false);
  assert.equal(canReadChartSection(partial, "dental"), true);

  assert.equal(isProfileHubSection("clinicalProfile"), true);
  assert.equal(isProfileHubSection("allergies"), true);
  assert.equal(isProfileHubSection("conditions"), true);
  assert.equal(isProfileHubSection("antecedents"), true);
  assert.equal(isProfileHubSection("immunizations"), true);
  assert.equal(isProfileHubSection("encounters"), false);

  const deepLinkDenied = resolveRequestedSection("conditions", partial);
  assert.equal(deepLinkDenied.section, "conditions");
  assert.equal(deepLinkDenied.denied, true);

  const deepLinkAllergies = resolveRequestedSection("allergies", partial);
  assert.equal(deepLinkAllergies.section, "allergies");
  assert.equal(deepLinkAllergies.denied, false);

  const deepLinkHub = resolveRequestedSection("clinicalProfile", partial);
  assert.equal(deepLinkHub.section, "clinicalProfile");
  assert.equal(deepLinkHub.denied, false);

  const deepLinkAllowed = resolveRequestedSection("encounters", partial);
  assert.equal(deepLinkAllowed.section, "encounters");
  assert.equal(deepLinkAllowed.denied, false);

  const ids = visibleChartSectionGroups(partial).flatMap((g) => g.items.map((i) => i.id));
  assert.deepEqual(ids, [
    "overview",
    "clinicalProfile",
    "history",
    "dental",
    "encounters",
    "specialtyTemplates",
  ]);
});

test("pares clínicos agrupan navegación solo cuando ambas secciones tienen permiso de lectura", () => {
  const full = Object.fromEntries(
    Object.keys(emptyPermissions).map((k) => [k, "read_write"]),
  );
  const fullDocPerms = {
    clinicalDocumentsRead: "granted",
    clinicalDocumentsDraft: "granted",
  };
  const fullItems = visibleChartSectionGroups(full, false, fullDocPerms, false).flatMap(
    (g) => g.items,
  );
  assert.deepEqual(
    fullItems.map((i) => i.id),
    [
      "overview",
      "clinicalProfile",
      "history",
      "encounters",
      "measurements",
      "declaredMedications",
      "diagnosticReports",
      "specialtyTemplates",
    ],
  );
  assert.equal(fullItems.find((i) => i.id === "encounters")?.label, "Atenciones y notas");
  assert.equal(fullItems.find((i) => i.id === "declaredMedications")?.label, "Medicación y planes");
  assert.equal(fullItems.find((i) => i.id === "diagnosticReports")?.label, "Estudios y documentos");

  assert.equal(findSectionPair("notes")?.primary, "encounters");
  assert.equal(canonicalNavSection("notes", full, fullDocPerms), "encounters");
  assert.equal(canonicalNavSection("carePlans", full, fullDocPerms), "declaredMedications");
  assert.equal(canonicalNavSection("clinicalDocuments", full, fullDocPerms), "diagnosticReports");

  const notesOnly = { ...emptyPermissions, notes: "read" };
  const notesOnlyItems = visibleChartSectionGroups(notesOnly, false, null, false).flatMap(
    (g) => g.items,
  );
  assert.deepEqual(
    notesOnlyItems.map((i) => i.id),
    ["overview", "history", "notes"],
  );
  assert.equal(notesOnlyItems.find((i) => i.id === "notes")?.label, "Notas");
  assert.equal(canonicalNavSection("notes", notesOnly), "notes");
  assert.equal(resolveRequestedSection("encounters", notesOnly).denied, true);

  const docsOnlyItems = visibleChartSectionGroups(emptyPermissions, false, fullDocPerms, false).flatMap(
    (g) => g.items,
  );
  assert.deepEqual(
    docsOnlyItems.map((i) => i.id),
    ["overview", "history", "clinicalDocuments"],
  );
  assert.equal(
    docsOnlyItems.find((i) => i.id === "clinicalDocuments")?.label,
    "Documentos clínicos",
  );
  assert.equal(
    canonicalNavSection("clinicalDocuments", emptyPermissions, fullDocPerms),
    "clinicalDocuments",
  );
  assert.equal(resolveRequestedSection("diagnosticReports", emptyPermissions, fullDocPerms).denied, true);
});

test("módulos por cuenta aíslan Odontología y Pediatría y conservan submódulos con padre", () => {
  const full = {
    ...emptyPermissions,
    encounters: "read_write",
    specialtyTemplates: "read_write",
  };

  assert.equal(isDentistryModuleEnabled(["dentistry"]), true);
  assert.equal(isPediatricsModuleEnabled(["dentistry"]), false);
  assert.equal(isPediatricsModuleEnabled(["pediatrics"]), true);
  assert.equal(isDentistryModuleEnabled(["pediatrics"]), false);
  assert.equal(isPediatricsModuleEnabled(["pediatric_dentistry"]), true);
  assert.equal(isDentistryModuleEnabled(["pediatric_dentistry"]), true);

  assert.deepEqual(toggleSpecialtyModule([], "neonatology", true), []);
  assert.deepEqual(
    toggleSpecialtyModule(["pediatrics", "neonatology"], "pediatrics", false),
    [],
  );

  const pedOnlyIds = visibleChartSectionGroups(full, true, null, false).flatMap((g) =>
    g.items.map((i) => i.id),
  );
  assert.equal(pedOnlyIds.includes("pediatric"), true);
  assert.equal(pedOnlyIds.includes("dental"), false);

  const dentalOnlyIds = visibleChartSectionGroups(full, false, null, true, {
    dentistryModuleActive: true,
  }).flatMap((g) => g.items.map((i) => i.id));
  assert.equal(dentalOnlyIds[0], "dental");
  assert.equal(dentalOnlyIds.includes("pediatric"), false);
  assert.equal(CHART_SECTION_LABELS.dental, "Odontología");
  assert.equal(CHART_SECTION_LABELS.overview, "Resumen clínico");

  // Default landing section & sidebar adaptation across the 4 clinical modes
  assert.equal(
    defaultChartSectionForModules(full, null, {
      pediatricsModuleActive: false,
      dentistryModuleActive: false,
      showPediatric: false,
      showDental: false,
    }),
    "overview",
  );
  assert.equal(
    defaultChartSectionForModules(full, null, {
      pediatricsModuleActive: true,
      dentistryModuleActive: false,
      showPediatric: true,
      showDental: false,
    }),
    "pediatric",
  );
  assert.equal(
    defaultChartSectionForModules(full, null, {
      pediatricsModuleActive: false,
      dentistryModuleActive: true,
      showPediatric: false,
      showDental: true,
    }),
    "dental",
  );
  assert.equal(
    defaultChartSectionForModules(full, null, {
      pediatricsModuleActive: true,
      dentistryModuleActive: true,
      showPediatric: true,
      showDental: true,
    }),
    "dental",
  );

  // Pediatrics omits redundant generic overview when pediatrics is active & readable
  const pedActiveGroup1 = visibleChartSectionGroups(full, true, null, false, {
    pediatricsModuleActive: true,
  })[0].items.map((i) => i.id);
  assert.deepEqual(pedActiveGroup1, ["pediatric", "history"]);

  // Pediatric Dentistry promotes both Odontología and Pediatría to Group 1
  const composedGroup1 = visibleChartSectionGroups(full, true, null, true, {
    pediatricsModuleActive: true,
    dentistryModuleActive: true,
  })[0].items.map((i) => i.id);
  assert.deepEqual(composedGroup1, ["dental", "pediatric", "history"]);

  // Pediatric Dentistry with partial permissions (dental readable, encounters=none) keeps overview
  const dentalOnlyPerms = { ...emptyPermissions, specialtyTemplates: "read" };
  const composedPartialGroup1 = visibleChartSectionGroups(
    dentalOnlyPerms,
    false,
    null,
    true,
    { pediatricsModuleActive: true, dentistryModuleActive: true },
  )[0].items.map((i) => i.id);
  assert.deepEqual(composedPartialGroup1, ["dental", "overview", "history"]);
});

test("condiciones y alergias activas excluyen refutadas, anuladas e inactivas", () => {
  const condRows = [
    {
      accepted: {
        state: {
          conditionId: "c1",
          patientId: "p1",
          name: "Hipertensión",
          clinicalStatus: "active",
          verificationStatus: "confirmed",
          sourceType: "professional",
          onsetDate: "2024-01-10",
          abatementDate: null,
          correctionReason: null,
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
          conditionId: "c2",
          patientId: "p1",
          name: "Asma descartada",
          clinicalStatus: "active",
          verificationStatus: "refuted",
          sourceType: "professional",
          onsetDate: null,
          abatementDate: null,
          correctionReason: null,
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
          conditionId: "c3",
          patientId: "p1",
          name: "Anulada",
          clinicalStatus: "active",
          verificationStatus: "entered-in-error",
          sourceType: "unknown",
          onsetDate: null,
          abatementDate: null,
          correctionReason: "Error",
          version: 2,
        },
        version: 2,
      },
      provisional: null,
      operations: [],
    },
  ];
  assert.equal(activeConditionsOf(condRows).length, 1);
  assert.equal(isEditableRisk("confirmed"), true);
  assert.equal(isEditableRisk("entered-in-error"), false);

  const allergyRows = [
    {
      accepted: null,
      provisional: {
        state: {
          allergyId: "a1",
          patientId: "p1",
          substance: "Penicilina",
          type: "allergy",
          reactionDescription: "Urticaria",
          clinicalStatus: "active",
          verificationStatus: "unconfirmed",
          sourceType: "patient",
          onsetDate: null,
          lastOccurrenceDate: null,
          correctionReason: null,
          version: 1,
        },
        operationId: "op-1",
        expectedVersion: 0,
      },
      operations: [],
    },
    {
      accepted: {
        state: {
          allergyId: "a2",
          patientId: "p1",
          substance: "Látex",
          type: "allergy",
          reactionDescription: null,
          clinicalStatus: "resolved",
          verificationStatus: "confirmed",
          sourceType: "professional",
          onsetDate: null,
          lastOccurrenceDate: null,
          correctionReason: null,
          version: 1,
        },
        version: 1,
      },
      provisional: null,
      operations: [],
    },
  ];
  assert.equal(activeAllergiesOf(allergyRows).length, 1);
});

test("baseOfClinical prioriza operación provisional antes que versión aceptada", () => {
  assert.deepEqual(
    baseOfClinical({
      accepted: { state: {}, version: 2 },
      provisional: { state: {}, operationId: "op-9", expectedVersion: 2 },
      operations: [],
    }),
    { operationId: "op-9" },
  );
  assert.deepEqual(
    baseOfClinical({
      accepted: { state: {}, version: 3 },
      provisional: null,
      operations: [],
    }),
    { acceptedVersion: 3 },
  );
  assert.equal(
    baseOfClinical({
      accepted: { state: {}, version: 0 },
      provisional: null,
      operations: [],
    }),
    undefined,
  );
});

test("fechas clínicas parciales, edad y filtros de historial funcionan con precisión", () => {
  assert.equal(isValidClinicalDate("2024"), true);
  assert.equal(isValidClinicalDate("2024-02"), true);
  assert.equal(isValidClinicalDate("2024-02-29"), true);
  assert.equal(isValidClinicalDate("2025-02-29"), false);
  assert.equal(isValidClinicalDate("2024-13"), false);

  assert.equal(formatClinicalAge("2026-01-15", null, "2026-06-20"), "5 meses");
  assert.equal(formatClinicalAge("2000-06-20", 26, "2026-06-20"), "26 años");

  const refs = [
    {
      entityType: "allergy",
      entityId: "a1",
      patientId: "p1",
      sourceSection: "allergies",
      occurredAt: "2026-05-10",
      datePrecision: "day",
      version: 1,
      recordStatus: "confirmed",
    },
    {
      entityType: "encounter",
      entityId: "e1",
      patientId: "p1",
      sourceSection: "encounters",
      occurredAt: "2026-04-01T10:00:00Z",
      datePrecision: "minute",
      version: 1,
      recordStatus: "valid",
    },
  ];
  assert.equal(
    filterHistoryReferences(refs, {
      query: "alergia",
      sourceSection: "all",
      from: "",
      to: "",
    }).length,
    1,
  );
  assert.equal(
    filterHistoryReferences(refs, {
      query: "",
      sourceSection: "all",
      from: "2026-05-01",
      to: "2026-05-31",
    }).length,
    1,
  );
});

test("formatClinicalShortDate omite la hora y buildClinicalSafetySummary mantiene la tira visible en overview", () => {
  const shortInstant = formatClinicalShortDate("2026-12-21T22:22:00Z", "UTC");
  assert.equal(shortInstant.includes("·"), false);
  assert.equal(shortInstant.includes(":"), false);
  assert.match(shortInstant, /2026/);
  assert.equal(formatClinicalShortDate("2026"), "2026");
  assert.match(formatClinicalShortDate("2026-12"), /2026/);
  assert.match(formatClinicalShortDate("2026-12-21"), /2026/);
  assert.equal(formatClinicalShortDate(null), "Sin fecha");

  const summary = buildClinicalSafetySummary({
    loadState: "ready",
    activeSection: "overview",
    canReadBaseProfile: false,
    clinicalProfile: null,
    canReadAllergies: true,
    allergies: [],
    allergyReview: null,
    canReadConditions: false,
    conditions: [],
    conditionReview: null,
  });
  assert.equal(summary.showSafetyStrip, true);
  assert.equal(summary.allergyChipText, "Alergias: Sin registrar");
});

test("T10 historia clínica imprimible: modos por especialidad, filtros entered-in-error y confidencialidad LOPNNA", () => {
  assert.equal(resolveDefaultHistoryPrintMode([], false, false), "general");
  assert.equal(resolveDefaultHistoryPrintMode(["pediatrics"], false, false), "pediatric");
  assert.equal(resolveDefaultHistoryPrintMode(["dentistry"], false, false), "dental");
  assert.equal(
    resolveDefaultHistoryPrintMode(["pediatric_dentistry"], false, false),
    "pediatric_dentistry",
  );
  assert.equal(
    resolveDefaultHistoryPrintMode(["pediatrics", "dentistry"], false, false),
    "pediatric_dentistry",
  );
  assert.equal(resolveDefaultHistoryPrintMode([], true, false), "pediatric");
  assert.equal(resolveDefaultHistoryPrintMode([], false, true), "dental");
  assert.deepEqual(availableHistoryPrintModes(["pediatrics"], false, false), [
    "pediatric",
    "general",
  ]);
  assert.ok(
    availableHistoryPrintModes(["pediatric_dentistry"], false, false).includes(
      "pediatric_dentistry",
    ),
  );

  const view = (state) => ({
    entityKey: "k",
    accepted: { state, version: 1, acceptedAt: "2026-12-01T00:00:00Z" },
    provisional: null,
  });

  // Excluir entered-in-error en condiciones, alergias y listas con recordStatus
  assert.equal(
    filterPrintableConditions([
      view({ conditionId: "1", name: "Asma", verificationStatus: "confirmed" }),
      view({ conditionId: "2", name: "Errónea", verificationStatus: "entered-in-error" }),
    ]).length,
    1,
  );
  assert.equal(
    filterPrintableAllergies([
      view({ allergyId: "1", substance: "Penicilina", verificationStatus: "confirmed" }),
      view({ allergyId: "2", substance: "Errónea", verificationStatus: "entered-in-error" }),
    ]).length,
    1,
  );
  assert.equal(
    filterPrintableValid([
      view({ id: "1", recordStatus: "valid" }),
      view({ id: "2", recordStatus: "entered-in-error" }),
    ]).length,
    1,
  );

  // Confidencialidad LOPNNA: oculta por defecto y jamás visible para no-titulares
  const encRows = [
    view({ encounterId: "e1", occurredAt: "2026-12-01T10:00:00Z", recordStatus: "valid" }),
    view({
      encounterId: "e2",
      occurredAt: "2026-12-02T10:00:00Z",
      recordStatus: "valid",
      isAdolescentConfidential: true,
    }),
    view({
      encounterId: "e3",
      occurredAt: "2026-12-03T10:00:00Z",
      recordStatus: "entered-in-error",
      isAdolescentConfidential: true,
    }),
  ];
  const noteRows = [
    view({
      noteId: "n1",
      capturedAtLocal: "2026-12-02T12:00:00Z",
      recordStatus: "valid",
      isAdolescentConfidential: true,
    }),
  ];
  const adoRows = [
    view({
      assessmentId: "a1",
      assessedAt: "2026-12-02T13:00:00Z",
      recordStatus: "valid",
      isConfidential: true,
    }),
  ];
  assert.equal(
    filterPrintableEncounters(encRows, { isOwner: false, includeConfidential: true }).length,
    1,
  );
  assert.equal(
    filterPrintableEncounters(encRows, { isOwner: true, includeConfidential: false }).length,
    1,
  );
  assert.equal(
    filterPrintableEncounters(encRows, { isOwner: true, includeConfidential: true }).length,
    2,
  );
  assert.equal(
    filterPrintableNotes(noteRows, { isOwner: false, includeConfidential: true }).length,
    0,
  );
  assert.equal(
    filterPrintableAdolescentAssessments(adoRows, { isOwner: false, includeConfidential: true })
      .length,
    0,
  );
  assert.equal(
    countConfidentialRecords({
      encounters: encRows,
      notes: noteRows,
      adolescentAssessments: adoRows,
    }),
    3,
  );

  // Resúmenes de vitales y crecimiento pediátrico
  const measurements = [
    {
      kind: "weight",
      measuredAt: "2026-11-01T10:00:00Z",
      value: 10,
      systolicValue: null,
      diastolicValue: null,
      unit: "kg",
      recordStatus: "valid",
    },
    {
      kind: "weight",
      measuredAt: "2026-12-01T10:00:00Z",
      value: 12,
      systolicValue: null,
      diastolicValue: null,
      unit: "kg",
      recordStatus: "valid",
    },
    {
      kind: "length",
      measuredAt: "2026-12-01T10:05:00Z",
      value: 80,
      systolicValue: null,
      diastolicValue: null,
      unit: "cm",
      recordStatus: "valid",
    },
    {
      kind: "weight",
      measuredAt: "2026-12-10T10:00:00Z",
      value: 99,
      systolicValue: null,
      diastolicValue: null,
      unit: "kg",
      recordStatus: "entered-in-error",
    },
  ];
  const latest = summarizeLatestMeasurements(measurements);
  assert.equal(latest.find((m) => m.kind === "weight")?.reading, "12");
  const growthRows = buildPediatricGrowthRows(measurements, 10);
  assert.equal(growthRows.length, 2);
  assert.equal(growthRows[0].dateIso, "2026-12-01");
  assert.equal(growthRows[0].weight, "12 kg");
  assert.equal(growthRows[0].lengthOrHeight, "80 cm");

  // Guardas de código y estilos de impresión
  const headerSrc = readFileSync("src/features/clinical/ClinicalRecordHeader.tsx", "utf8");
  const modalSrc = readFileSync("src/features/clinical/ClinicalHistoryPrintModal.tsx", "utf8");
  const sheetSrc = readFileSync("src/features/clinical/ClinicalHistorySheet.tsx", "utf8");
  const printCss = readFileSync("src/styles/print.css", "utf8");
  const docsCss = readFileSync("src/styles/clinical-documents.css", "utf8");

  assert.match(headerSrc, /<Printer\b/);
  assert.match(headerSrc, /Historia clínica/);
  assert.match(modalSrc, /createPortal\(/);
  assert.match(modalSrc, /window\.print\(\)/);
  assert.match(modalSrc, /ch-printing-history/);
  assert.match(modalSrc, /useState\(false\)/);
  assert.match(modalSrc, /canReadSection\(permissions\.specialtyTemplates\)/);
  assert.match(sheetSrc, /formatMedicalRecordNumber/);
  assert.match(sheetSrc, /canReadSection\(permissions\.specialtyTemplates\)/);
  assert.match(sheetSrc, /canReadSection\(permissions\.allergies\)/);
  assert.match(sheetSrc, /canReadSection\(permissions\.immunizations\)/);
  assert.doesNotMatch(sheetSrc, /\b(?:precio|presupuesto|costo|factura|billing|monto|tarifa)\b/i);
  assert.match(printCss, /body\.ch-printing-history/);
  assert.match(printCss, /body\.ch-printing-history dialog\.modal/);
  assert.match(printCss, /\.ch-sheet\s*\{[^}]*display:\s*block;/s);
  assert.doesNotMatch(printCss, /\.ch-section\s*\{[^}]*break-inside:\s*avoid-page;/s);
  assert.match(printCss, /\.ch-print-portal/);
  assert.match(printCss, /break-inside:\s*avoid/);
  assert.doesNotMatch(docsCss, /--font-heading|--type-card/);

  // Regresiones C05: zona horaria, scope confidencial, traducción aislamiento, informes y numeración
  const caracasRows = buildPediatricGrowthRows(
    [
      {
        kind: "weight",
        measuredAt: "2026-12-22T02:30:00Z",
        value: 11,
        systolicValue: null,
        diastolicValue: null,
        unit: "kg",
        recordStatus: "valid",
      },
    ],
    10,
    "America/Caracas",
  );
  assert.equal(caracasRows[0].dateIso, "2026-12-21");

  assert.equal(
    countConfidentialRecords({
      encounters: encRows,
      notes: noteRows,
      adolescentAssessments: adoRows,
      canReadEncounters: true,
      canReadNotes: true,
      includeAdolescent: false,
    }),
    2,
  );
  assert.equal(
    countConfidentialRecords({
      encounters: encRows,
      notes: noteRows,
      adolescentAssessments: adoRows,
      canReadEncounters: false,
      canReadNotes: true,
      includeAdolescent: true,
    }),
    1,
  );

  const annexesSrc = readFileSync("src/features/clinical/ClinicalHistoryAnnexes.tsx", "utf8");
  const recordPageSrc = [
    readFileSync("src/features/clinical/ClinicalRecordPage.tsx", "utf8"),
    readFileSync("src/features/clinical/clinical-record-loader.ts", "utf8"),
  ].join("\n");
  assert.match(annexesSrc, /ISOLATION_KIND_LABELS/);
  assert.match(annexesSrc, /FONTANELLE_LABELS/);
  assert.match(sheetSrc, /canReadSection\(permissions\.diagnosticReports\)/);
  assert.doesNotMatch(sheetSrc, /3\. Perfil perinatal/);
  assert.match(recordPageSrc, /hasAnyClinicalRead\(permissions,\s*null\)/);
  assert.doesNotMatch(recordPageSrc, /localTodayIso\(/);
  assert.match(recordPageSrc, /civilToday\(resolvedZone\)/);

  const controlsCss = readFileSync("src/styles/controls.css", "utf8");
  assert.match(controlsCss, /\.notice\s*>\s*svg\s*\{[^}]*flex:\s*none;/s);
  assert.match(controlsCss, /p\[role="status"\]:has\(>\s*svg\.spin\)\s*\{[^}]*display:\s*inline-flex;/s);
});

test("T23 remediation behavioral checks: Pharmacy copy omits posology, parent_guidance blocked in Hub, and LOPNNA print silence", () => {
  const sheetSrc = readFileSync("src/features/clinical/ClinicalHistorySheet.tsx", "utf8");
  // AUD-19: Pharmacy copy must omit dosageInstructions and generalInstructions
  const previewSrc = readFileSync("src/features/clinical/ClinicalDocumentPreview.tsx", "utf8");
  const pharmacyBlock = previewSrc.split("Copia farmacia")[1] ?? "";
  assert.ok(pharmacyBlock.length > 0, "Pharmacy copy section must exist");
  assert.doesNotMatch(
    pharmacyBlock.slice(0, 1200),
    /dosageInstructions|generalInstructions/,
    "Copia farmacia must not print posology or general instructions",
  );

  // AUD-30: Printed sheet must never leak confidential record omission text on paper
  assert.doesNotMatch(
    sheetSrc,
    /Se omitieron registros confidenciales en esta impresión/,
    "ClinicalHistorySheet must not print confidential omission metadata",
  );

  // AUD-54: No legacy .modal-actions anywhere in clinical components
  const vacModal = readFileSync(
    "src/features/clinical/ClinicalVaccinationCertificateEditorModal.tsx",
    "utf8",
  );
  assert.doesNotMatch(vacModal, /className="modal-actions"/);
  assert.match(vacModal, /className="dialog-actions"/);
});

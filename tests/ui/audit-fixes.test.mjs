import test from "node:test";
import assert from "node:assert/strict";
import { readAppCss } from "./_css.mjs";
import {
  dayRange,
  formatClock24,
  resolveWallClockCandidatesUtcMs,
  shiftCivil,
} from "../../src/features/appointments/presentation.ts";
import {
  computeEndClock,
  resolveSlotForClock,
} from "../../src/features/appointments/booking-helpers.ts";
import {
  fromLocalDateTimeInput,
  toLocalDateTimeInput,
} from "../../src/features/clinical/visit-helpers.ts";
import {
  ageMonthsOn,
  computePediatricDosing,
} from "../../src/features/clinical/pediatric-dosing-helpers.ts";
import { buildGrowthChartGeometry } from "../../src/features/clinical/pediatric-helpers.ts";
import { resolveAttachmentContentType } from "../../src/features/clinical/report-helpers.ts";
import {
  safeFormatDateTime,
  safeTimeZone,
} from "../../src/shared/ui/format.ts";
import { installUserInvalidAriaSync } from "../../src/shared/ui/syncUserInvalidAria.ts";

test("DST shiftCivil, dayRange, and wall-clock slot resolution handle spring-forward and fall-back", () => {
  assert.equal(shiftCivil("America/New_York", "2026-03-08", 1), "2026-03-09");
  assert.equal(shiftCivil("America/New_York", "2026-11-01", 1), "2026-11-02");

  // Spring forward (23h): 2026-03-08 EDT begins at 07:00Z -> next midnight is 04:00Z
  const springRange = dayRange("America/New_York", "2026-03-08");
  const springHours = (Date.parse(springRange.until) - Date.parse(springRange.from)) / 3_600_000;
  assert.equal(springHours, 23);

  // Fall back (25h): 2026-11-01 EST begins at 02:00 local -> next midnight is 05:00Z
  const fallRange = dayRange("America/New_York", "2026-11-01");
  const fallHours = (Date.parse(fallRange.until) - Date.parse(fallRange.from)) / 3_600_000;
  assert.equal(fallHours, 25);

  // Midnight DST spring-forward in America/Santiago (2026-09-06 skips 00:00 -> 01:00 CLST)
  const santiago = dayRange("America/Santiago", "2026-09-06");
  assert.equal(Date.parse(santiago.until) - Date.parse(santiago.from), 23 * 3_600_000);
  assert.equal(formatClock24("America/Santiago", santiago.from), "01:00");

  // Fall-back repeated 01:30 returns 2 UTC candidates (EDT and EST); spring gap 02:30 returns 0
  const repeated = resolveWallClockCandidatesUtcMs("America/New_York", "2026-11-01", "01:30");
  assert.equal(repeated.length, 2);
  assert.equal(
    resolveWallClockCandidatesUtcMs("America/New_York", "2026-03-08", "02:30").length,
    0,
  );

  // Post-DST slot (10:00 EST on fall-back day) resolves accurately against availability interval
  const slot = resolveSlotForClock(
    "America/New_York",
    "2026-11-01",
    [{ startsAt: "2026-11-01T14:00:00.000Z", endsAt: "2026-11-01T18:00:00.000Z" }],
    "10:00",
    30,
  );
  assert.deepEqual(slot, {
    startsAt: "2026-11-01T15:00:00.000Z",
    endsAt: "2026-11-01T15:30:00.000Z",
  });
});

test("computeEndClock allows ending at 24:00 and rejects overflow past midnight", () => {
  assert.equal(computeEndClock("23:30", 30), "24:00");
  assert.equal(computeEndClock("23:30", 45), "");
});

test("fromLocalDateTimeInput rejects invalid calendar dates/times and round-trips valid instants", () => {
  assert.equal(fromLocalDateTimeInput("2026-02-31T99:99", "America/Caracas"), null);
  assert.equal(fromLocalDateTimeInput("2026-02-29T10:00", "America/Caracas"), null);

  const iso = fromLocalDateTimeInput("2026-12-15T14:30", "America/Caracas");
  assert.equal(iso, "2026-12-15T18:30:00.000Z");
  assert.equal(toLocalDateTimeInput(iso, "America/Caracas"), "2026-12-15T14:30");
});

test("computePediatricDosing normalizes comma decimals, validates optionals, guards overflow, and emits age notices", () => {
  const commaRes = computePediatricDosing({
    medicationName: "Ibuprofeno",
    weightKg: "12,5",
    mgPerKgPerDay: "20",
    dosesPerDay: "3",
    concentrationMg: "100",
    concentrationMl: "5",
    durationDays: "5",
    bottleVolumeMl: "60",
    patientAgeMonths: ageMonthsOn("2026-09-01", "2026-12-15"),
  });
  assert.equal(commaRes.ok, true);
  if (commaRes.ok) {
    assert.equal(commaRes.result.dailyMg, 250);
    assert.ok(
      commaRes.result.notices.some((n) => n.includes("< 6 meses")),
    );
  }

  const badCeiling = computePediatricDosing({
    weightKg: "10",
    mgPerKgPerDay: "10",
    dosesPerDay: "2",
    concentrationMg: "100",
    concentrationMl: "5",
    durationDays: "3",
    adultMaxDailyMg: "abc",
  });
  assert.equal(badCeiling.ok, false);

  const badBottle = computePediatricDosing({
    weightKg: "10",
    mgPerKgPerDay: "10",
    dosesPerDay: "2",
    concentrationMg: "100",
    concentrationMl: "5",
    durationDays: "3",
    bottleVolumeMl: "0",
  });
  assert.equal(badBottle.ok, false);

  const overflow = computePediatricDosing({
    weightKg: "10",
    mgPerKgPerDay: "9".repeat(308),
    dosesPerDay: "2",
    concentrationMg: "100",
    concentrationMl: "5",
    durationDays: "3",
  });
  assert.equal(overflow.ok, false);
});

test("buildGrowthChartGeometry ignores empty xValue instead of coercing to 0", () => {
  const geo = buildGrowthChartGeometry([
    {
      sourceMeasurementId: "m-1",
      sourceVersion: 1,
      measuredAt: "2026-12-01T10:00:00Z",
      ageDays: 90,
      correctedAgeDays: null,
      xValue: "",
      value: "6.2",
      zScore: null,
      percentile: null,
      lengthHeightAdjustmentCm: null,
      limitExplanation: null,
    },
    {
      sourceMeasurementId: "m-2",
      sourceVersion: 1,
      measuredAt: "2026-12-15T10:00:00Z",
      ageDays: 104,
      correctedAgeDays: null,
      xValue: "",
      value: "6.5",
      zScore: null,
      percentile: null,
      lengthHeightAdjustmentCm: null,
      limitExplanation: null,
    },
  ]);
  assert.ok(geo);
  assert.equal(geo.minAge, 90);
  assert.equal(geo.maxAge, 104);
});

test("resolveAttachmentContentType falls back by extension when browser MIME is empty", () => {
  assert.equal(resolveAttachmentContentType({ type: "", name: "estudio.PDF" }), "application/pdf");
  assert.equal(resolveAttachmentContentType({ type: "", name: "nota.txt" }), "text/plain");
  assert.equal(resolveAttachmentContentType({ type: "", name: "placa.png" }), "image/png");
  assert.equal(resolveAttachmentContentType({ type: "", name: "foto.jpeg" }), "image/jpeg");
  assert.equal(
    resolveAttachmentContentType({ type: "application/pdf", name: "x.bin" }),
    "application/pdf",
  );
});

test("safeTimeZone and safeFormatDateTime never throw on invalid inputs", () => {
  assert.equal(safeTimeZone("Invalid/Zone"), "UTC");
  assert.equal(safeTimeZone("America/Caracas"), "America/Caracas");
  assert.equal(
    safeFormatDateTime("not-a-date", "es", { timeZone: "Invalid/Zone", dateStyle: "short" }),
    "—",
  );
  const formatted = safeFormatDateTime("2026-12-15T12:00:00Z", "es", {
    timeZone: "Invalid/Zone",
    year: "numeric",
  });
  assert.equal(formatted, "2026");
});

test("installUserInvalidAriaSync clears managed aria-invalid after microtask delivery while preserving external state", async () => {
  const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

  class FakeHTMLElement {
    attrs = new Map();
    listeners = new Map();
    disabled = false;
    observers = [];

    getAttribute(name) {
      return this.attrs.has(name) ? this.attrs.get(name) : null;
    }
    setAttribute(name, value) {
      this.attrs.set(name, String(value));
      if (name === "aria-invalid") {
        for (const obs of this.observers) obs._enqueue(this);
      }
    }
    removeAttribute(name) {
      this.attrs.delete(name);
      if (name === "aria-invalid") {
        for (const obs of this.observers) obs._enqueue(this);
      }
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatch(type, target = this) {
      for (const fn of this.listeners.get(type) ?? []) {
        fn({ target });
      }
    }
    matches() {
      return false;
    }
    querySelectorAll() {
      return [];
    }
  }

  class FakeInput extends FakeHTMLElement {
    type = "text";
    userInvalid = false;
    matches(selector) {
      return selector === ":user-invalid" ? this.userInvalid : false;
    }
  }
  class FakeSelect extends FakeHTMLElement {}
  class FakeTextArea extends FakeHTMLElement {}
  class FakeForm extends FakeHTMLElement {
    elements = [];
  }
  class FakeDialog extends FakeHTMLElement {
    open = false;
    controls = [];
    querySelectorAll() {
      return this.controls;
    }
  }

  const activeObservers = [];
  class FakeMutationObserver {
    constructor(callback) {
      this.callback = callback;
      this.queue = [];
      this.scheduled = false;
    }
    observe(root) {
      this.root = root;
      activeObservers.push(this);
    }
    disconnect() {
      const idx = activeObservers.indexOf(this);
      if (idx >= 0) activeObservers.splice(idx, 1);
      this.queue = [];
    }
    _enqueue(target) {
      this.queue.push({ target });
      if (!this.scheduled) {
        this.scheduled = true;
        queueMicrotask(() => {
          this.scheduled = false;
          const batch = this.queue.splice(0, this.queue.length);
          if (batch.length > 0) this.callback(batch, this);
        });
      }
    }
    takeRecords() {
      return this.queue.splice(0, this.queue.length);
    }
  }

  const fakeDoc = new FakeHTMLElement();
  fakeDoc.documentElement = fakeDoc;
  const attachObservers = (el) => {
    el.observers = activeObservers;
    return el;
  };

  const saved = {
    document: globalThis.document,
    CSS: globalThis.CSS,
    HTMLElement: globalThis.HTMLElement,
    HTMLInputElement: globalThis.HTMLInputElement,
    HTMLSelectElement: globalThis.HTMLSelectElement,
    HTMLTextAreaElement: globalThis.HTMLTextAreaElement,
    HTMLFormElement: globalThis.HTMLFormElement,
    HTMLDialogElement: globalThis.HTMLDialogElement,
    MutationObserver: globalThis.MutationObserver,
  };

  Object.assign(globalThis, {
    document: fakeDoc,
    CSS: { supports: (s) => s === "selector(:user-invalid)" },
    HTMLElement: FakeHTMLElement,
    HTMLInputElement: FakeInput,
    HTMLSelectElement: FakeSelect,
    HTMLTextAreaElement: FakeTextArea,
    HTMLFormElement: FakeForm,
    HTMLDialogElement: FakeDialog,
    MutationObserver: FakeMutationObserver,
  });

  const cleanup = installUserInvalidAriaSync();
  try {
    // 1. Invalid blur -> managed aria-invalid="true" -> microtasks flush -> valid input removes it
    const managedInput = attachObservers(new FakeInput());
    managedInput.userInvalid = true;
    fakeDoc.dispatch("blur", managedInput);
    assert.equal(managedInput.getAttribute("aria-invalid"), "true");

    await flushMicrotasks();

    managedInput.userInvalid = false;
    fakeDoc.dispatch("input", managedInput);
    assert.equal(managedInput.getAttribute("aria-invalid"), null);

    // 2. React/externally managed aria-invalid="true" stays intact when :user-invalid clears
    const externalInput = attachObservers(new FakeInput());
    externalInput.setAttribute("aria-invalid", "true");
    externalInput.userInvalid = true;
    fakeDoc.dispatch("blur", externalInput);
    await flushMicrotasks();
    externalInput.userInvalid = false;
    fakeDoc.dispatch("input", externalInput);
    assert.equal(externalInput.getAttribute("aria-invalid"), "true");

    // 3. External mutation after syncUserInvalidAria relinquishes management
    const handedOffInput = attachObservers(new FakeInput());
    handedOffInput.userInvalid = true;
    fakeDoc.dispatch("blur", handedOffInput);
    assert.equal(handedOffInput.getAttribute("aria-invalid"), "true");
    await flushMicrotasks();
    handedOffInput.setAttribute("aria-invalid", "true");
    await flushMicrotasks();
    handedOffInput.userInvalid = false;
    fakeDoc.dispatch("input", handedOffInput);
    assert.equal(handedOffInput.getAttribute("aria-invalid"), "true");

    // 4. Form reset and dialog close clear only managed aria-invalid
    const resetManaged = attachObservers(new FakeInput());
    resetManaged.userInvalid = true;
    fakeDoc.dispatch("blur", resetManaged);
    const resetExternal = attachObservers(new FakeInput());
    resetExternal.setAttribute("aria-invalid", "true");
    const form = new FakeForm();
    form.elements = [resetManaged, resetExternal];
    fakeDoc.dispatch("reset", form);
    await flushMicrotasks();
    assert.equal(resetManaged.getAttribute("aria-invalid"), null);
    assert.equal(resetExternal.getAttribute("aria-invalid"), "true");

    const dlgManaged = attachObservers(new FakeInput());
    dlgManaged.userInvalid = true;
    fakeDoc.dispatch("blur", dlgManaged);
    const dlgExternal = attachObservers(new FakeInput());
    dlgExternal.setAttribute("aria-invalid", "true");
    const dialog = new FakeDialog();
    dialog.open = false;
    dialog.controls = [dlgManaged, dlgExternal];
    fakeDoc.dispatch("close", dialog);
    await flushMicrotasks();
    assert.equal(dlgManaged.getAttribute("aria-invalid"), null);
    assert.equal(dlgExternal.getAttribute("aria-invalid"), "true");
  } finally {
    cleanup();
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});

test("Phase 5 audit regressions: pediatric first visit <18y, ketorolac query, session branch cleanup, parent_guidance labels, and module gating", async () => {
  const { readFileSync } = await import("node:fs");
  const {
    isInfantEligibleForFirstPediatricVisit,
    validatePediatricVisitDraft,
  } = await import("../../src/features/clinical/pediatric-helpers.ts");
  const {
    documentTitleOf,
    extractPlannedAnalgesicQuery,
    itemSummaryLabel,
  } = await import("../../src/features/clinical/document-helpers.ts");
  const { buildDentalSessionPayload } = await import(
    "../../src/features/clinical/specialty-helpers.ts"
  );

  const baseDetails = {
    chiefComplaint: "",
    vitalTempC: "",
    feedingType: "",
    sleepHours: "",
    developmentMilestoneNote: "",
    redFlags: "",
    indications: "",
    nextDate: "",
  };
  const visitInput = (birthDate, occurredAt = "2026-12-15") => ({
    occurredAt,
    birthDate,
    isFirstVisit: true,
    details: baseDetails,
    weightKg: "",
    vaccineName: "",
    vaccineDate: "",
    canWriteMeasurements: true,
    canWriteImmunizations: true,
  });

  // validatePediatricVisitDraft allows first visits for 18m, 4y, 7y, and 14y (< 18y)
  assert.equal(validatePediatricVisitDraft(visitInput("2025-06-15")).ok, true);
  assert.equal(validatePediatricVisitDraft(visitInput("2022-06-15")).ok, true);
  assert.equal(validatePediatricVisitDraft(visitInput("2019-06-15")).ok, true);
  assert.equal(validatePediatricVisitDraft(visitInput("2012-06-15")).ok, true);

  // Rejects missing, future, or >= 18y birth dates while keeping isInfantEligibleForFirstPediatricVisit unchanged
  assert.equal(validatePediatricVisitDraft(visitInput(null)).ok, false);
  assert.equal(validatePediatricVisitDraft(visitInput("2027-01-01")).ok, false);
  assert.equal(validatePediatricVisitDraft(visitInput("2008-12-15")).ok, false);
  assert.equal(isInfantEligibleForFirstPediatricVisit("2025-06-15", "2026-12-15"), false);

  // extractPlannedAnalgesicQuery extracts Ketorolaco/Ketorolac without leaking default calcDurationDays
  assert.deepEqual(
    extractPlannedAnalgesicQuery([
      { medicationName: "Amoxicilina", duration: "7 días" },
      { medicationName: "Ketorolaco trometamina", duration: "6 días" },
    ]),
    { plannedAnalgesic: "Ketorolaco trometamina", plannedDurationDays: 6 },
  );
  assert.deepEqual(
    extractPlannedAnalgesicQuery([{ medicationName: "Ketorolac", duration: "" }]),
    { plannedAnalgesic: "Ketorolac", plannedDurationDays: null },
  );
  assert.deepEqual(
    extractPlannedAnalgesicQuery([{ medicationName: "Acetaminofén", duration: "5 días" }]),
    { plannedAnalgesic: null, plannedDurationDays: null },
  );

  // buildDentalSessionPayload nulls non-active branch fields
  const opPayload = buildDentalSessionPayload({
    patientId: "pat-1",
    encounterId: null,
    carePlanId: null,
    sessionAt: "2026-12-15T10:00",
    branch: "operative",
    teethFdi: [16],
    anestheticDrug: "Lidocaína 2%",
    anesthesiaCarpules: "1",
    isolationKind: "rubber_dam",
    adhesiveSystem: "Universal",
    resinShade: "A2",
    canalCount: "3",
    workingLengthMm: "21.5",
    irrigant: "NaOCl 2.5%",
    extractionComplexity: "surgical",
    sutureMaterial: "Nylon 4-0",
    implantBrand: "Straumann",
    cementType: "resin",
    postOpBitePrecaution: false,
    postOpExtractionCare: false,
    postOpWhiteDiet: false,
    postOpNotes: "",
    capturedAtLocal: "",
  });
  assert.equal(opPayload.adhesiveSystem, "Universal");
  assert.equal(opPayload.canalCount, null);
  assert.equal(opPayload.workingLengthMm, null);
  assert.equal(opPayload.irrigant, null);
  assert.equal(opPayload.extractionComplexity, null);
  assert.equal(opPayload.implantBrand, null);

  // parent_guidance helpers do not fall through to diagnostic_order labels
  const pgDoc = {
    documentType: "parent_guidance",
    documentNumber: null,
    safetyNettingNotes: "Vigilar fiebre",
    anticipatoryGuidanceNotes: "Hidratación",
    diagnosticOrderItems: [],
    prescriptionItems: [],
  };
  assert.equal(documentTitleOf(pgDoc), "Borrador de guía para padres");
  assert.equal(
    itemSummaryLabel(pgDoc),
    "Guía para padres (signos de alarma y guías anticipatorias)",
  );

  // Targeted TSX regression guards
  const overviewTsx = readFileSync("src/features/clinical/ClinicalOverviewPanel.tsx", "utf8");
  assert.equal(overviewTsx.includes("isInfantEligibleForFirstPediatricVisit"), false);

  const carePlansTsx = readFileSync("src/features/clinical/ClinicalCarePlansSection.tsx", "utf8");
  assert.match(carePlansTsx, /const showPhaseFilter\s*=\s*dentistryModuleActive/);

  const dentalTsx = readFileSync("src/features/clinical/ClinicalDentalSection.tsx", "utf8");
  assert.match(dentalTsx, /writable=\{writable && pediatricDentistryActive\}/);

  const devTsx = readFileSync("src/features/clinical/ClinicalPediatricDevelopmentPanel.tsx", "utf8");
  assert.match(devTsx, /if \(!checked\)\s*(?:\{\s*)?setRegressionNotes\(""\)/);

  const settingsTsx = readFileSync("src/features/settings/AccountSettingsPage.tsx", "utf8");
  assert.match(settingsTsx, /preserveAccountForm:\s*true/);
});

test("Phase 3A/3B audit regressions: dosing <0.05 ml guard, miel word boundary, worst-case Ketorolac, Design System, DESIGN-RULES, and voiding Alert modals", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const {
    computePediatricDosing,
    pediatricAgeSafetyNotices,
  } = await import("../../src/features/clinical/pediatric-dosing-helpers.ts");
  const { extractPlannedAnalgesicQuery } = await import(
    "../../src/features/clinical/document-helpers.ts"
  );

  // 1. Dosing helper rejects <0.05 ml rather than clamping up and matches miel/honey by word boundary
  const tinyDose = computePediatricDosing({
    weightKg: "1.5",
    mgPerKgPerDay: "1",
    dosesPerDay: "3",
    concentrationMg: "100",
    concentrationMl: "1",
    durationDays: "3",
    patientAgeMonths: 1,
  });
  assert.equal(tinyDose.ok, false);

  assert.equal(pediatricAgeSafetyNotices("Miel de abeja", 6).length, 1);
  assert.equal(pediatricAgeSafetyNotices("Sustancia amielínica", 6).length, 0);

  // 2. extractPlannedAnalgesicQuery selects worst-case duration across all Ketorolac rows (capped at 60)
  assert.deepEqual(
    extractPlannedAnalgesicQuery([
      { medicationName: "Ketorolaco trometamina", duration: "3 días" },
      { medicationName: "Ketorolac", duration: "8 días" },
    ]),
    { plannedAnalgesic: "Ketorolac", plannedDurationDays: 8 },
  );
  assert.deepEqual(
    extractPlannedAnalgesicQuery([{ medicationName: "Ketorolac", duration: "90 días" }]),
    { plannedAnalgesic: "Ketorolac", plannedDurationDays: 60 },
  );

  // 3. DESIGN.md / DESIGN-RULES.md CSS guards
  const css = readAppCss();
  assert.doesNotMatch(css, /--color-accent-primary/);
  assert.doesNotMatch(css, /--type-title-m/);
  assert.doesNotMatch(css, /\bmonospace\b/i);
  assert.doesNotMatch(css, /font-weight:\s*700\b/);
  assert.doesNotMatch(css, /border-style:\s*dashed/);

  // 4. Silent sync: no persistent local-sync badges or "Guardado localmente" tags in clinical TSX
  for (const name of readdirSync("src/features/clinical").filter((f) => f.endsWith(".tsx"))) {
    const src = readFileSync(`src/features/clinical/${name}`, "utf8");
    assert.doesNotMatch(src, /badge--local/, `badge--local in ${name}`);
    assert.doesNotMatch(src, /Guardado localmente/, `Guardado localmente badge in ${name}`);
    assert.doesNotMatch(src, /Pendiente de sincronización/, `Pendiente de sincronización in ${name}`);
  }

  // 5. Anular terminology + irreversible <Modal alert initialFocusRef> guards
  const reportsTsx = readFileSync("src/features/clinical/ClinicalDiagnosticReportsSection.tsx", "utf8");
  assert.doesNotMatch(reportsTsx, /\bInvalidar\b|\bInvalidado\b|\bInvalidados\b/);

  for (const modalFile of [
    "src/features/clinical/ClinicalPediatricDevelopmentPanel.tsx",
    "src/features/clinical/ClinicalDentalSessionsPanel.tsx",
    "src/features/clinical/ClinicalDentalLabPanel.tsx",
    "src/features/clinical/ClinicalPeriodontogramHistoryView.tsx",
    "src/features/clinical/ClinicalPediatricDentistryPanel.tsx",
    "src/features/clinical/ClinicalDiagnosticReportModals.tsx",
  ]) {
    const src = readFileSync(modalFile, "utf8");
    assert.match(src, /initialFocusRef=\{/, `Missing initialFocusRef in ${modalFile}`);
    assert.match(src, /Anular por error/, `Missing safe confirmation CTA in ${modalFile}`);
  }

  // 6. DatePicker uses role="group" with aria-labelledby forwarding, Settings drops Lock CTA
  const datePickerTsx = readFileSync("src/components/primitives/DatePicker.tsx", "utf8");
  assert.doesNotMatch(datePickerTsx, /role="grid"/);
  assert.match(datePickerTsx, /"aria-labelledby"\?:/);

  const settingsTsx = readFileSync("src/features/settings/AccountSettingsPage.tsx", "utf8");
  assert.doesNotMatch(settingsTsx, /<Lock\b/);
});

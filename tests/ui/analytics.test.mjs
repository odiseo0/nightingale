import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { activeWorkArea, breadcrumbFor } from "../../src/app/navigation.ts";
import {
  computeAppointmentAnalytics,
  computeInventoryAnalytics,
  computePatientAnalytics,
  formatHours,
  formatPercent,
  parseDecimalToCents,
  presetStartOffset,
} from "../../src/features/analytics/analytics-helpers.ts";

const ROOT = process.cwd();

function read(rel) {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

test("Analítica navigation route resolves workArea and breadcrumb", () => {
  assert.equal(activeWorkArea("/analitica"), "analitica");
  assert.deepEqual(breadcrumbFor("/analitica"), { current: "Analítica" });

  const app = read("src/App.tsx");
  assert.match(app, /const AnalyticsPage = lazy\(\(\) => import\("\.\/features\/analytics\/AnalyticsPage"\)\);/);
  assert.match(app, /path:\s*"\/analitica"/);

  const layout = read("src/app/AppLayout.tsx");
  assert.match(layout, /to="\/analitica"/);
  assert.match(layout, /Analítica/);
});

test("BillingPage no longer hosts Métricas tab and analytics never imports clinical modules", () => {
  const billingPage = read("src/features/billing/BillingPage.tsx");
  assert.doesNotMatch(billingPage, /MetricsTab/);
  assert.doesNotMatch(billingPage, /label:\s*"Métricas"/);

  for (const rel of [
    "src/features/analytics/AnalyticsPage.tsx",
    "src/features/analytics/AnalyticsSectionViews.tsx",
    "src/features/analytics/analytics-helpers.ts",
  ]) {
    const src = read(rel);
    assert.doesNotMatch(src, /shared\/api\/clinical|features\/clinical/);
  }
});

test("computeAppointmentAnalytics calculates attendance, cancellation, hours, and breakdowns", () => {
  const base = {
    professionalId: "prof-1",
    serviceId: "svc-1",
    responsibleContactId: null,
    locationName: "Sede",
    locationAddress: "Dir",
    locationCountry: "VE",
    locationState: "DC",
    locationCity: "Caracas",
    timeZone: "America/Caracas",
  };
  const result = computeAppointmentAnalytics(
    [
      {
        ...base,
        appointmentId: "a1",
        patientId: "p1",
        startsAt: "2026-12-21T14:00:00Z",
        endsAt: "2026-12-21T14:30:00Z",
        status: "completed",
        confirmedAt: "2026-12-20T12:00:00Z",
        serviceName: "Pediatría",
        offeredDurationMinutes: 30,
        professionalName: "Dra. Ana",
      },
      {
        ...base,
        appointmentId: "a2",
        patientId: "p2",
        startsAt: "2026-12-21T15:00:00Z",
        endsAt: "2026-12-21T16:00:00Z",
        status: "no_show",
        confirmedAt: null,
        serviceName: "Control",
        offeredDurationMinutes: 60,
        professionalName: "Dra. Ana",
      },
      {
        ...base,
        appointmentId: "a3",
        patientId: "p1",
        startsAt: "2026-12-22T15:00:00Z",
        endsAt: "2026-12-22T15:30:00Z",
        status: "cancelled",
        confirmedAt: null,
        serviceName: "Pediatría",
        offeredDurationMinutes: 30,
        professionalName: "Dr. Luis",
      },
    ],
    "America/Caracas",
  );

  assert.equal(result.total, 3);
  assert.equal(result.completed, 1);
  assert.equal(result.noShow, 1);
  assert.equal(result.cancelled, 1);
  assert.equal(result.uniquePatients, 2);
  assert.equal(result.attendanceRatePct, 50);
  assert.equal(formatPercent(result.attendanceRatePct), "50,0 %");
  assert.equal(formatHours(result.scheduledHours), "1,5 h");
  assert.equal(formatHours(result.completedHours), "0,5 h");
  assert.equal(result.byService[0].name, "Control");
  assert.equal(result.byService[0].count, 1);
  assert.equal(result.byService[1].name, "Pediatría");
  assert.equal(result.byService[1].count, 1);
  assert.equal(result.byService.reduce((acc, r) => acc + r.hours, 0), result.scheduledHours);
  assert.equal(result.byProfessional.reduce((acc, r) => acc + r.hours, 0), result.scheduledHours);
  assert.equal(result.byProfessional[0].name, "Dra. Ana");
});

test("computePatientAnalytics and computeInventoryAnalytics keep currencies isolated and use exact cents", () => {
  const patients = computePatientAnalytics(
    [
      {
        patientId: "p1",
        fullName: "Nino",
        birthDate: "2024-01-10",
        phoneCode: "+58",
        phone: "4120000001",
        homeAddress: null,
        medicalRecordNumber: null,
        identificationBasis: null,
        completionStatus: "complete",
        status: "active",
      },
      {
        patientId: "p2",
        fullName: "Adulto",
        birthDate: "1990-05-01",
        phoneCode: "+58",
        phone: "4120000002",
        homeAddress: null,
        medicalRecordNumber: null,
        identificationBasis: null,
        completionStatus: "incomplete",
        status: "inactive",
      },
    ],
    new Set(["p1"]),
    "2026-12-26",
  );
  assert.equal(patients.active, 1);
  assert.equal(patients.inactive, 1);
  assert.equal(patients.attendedInPeriod, 1);
  assert.equal(patients.completionRatePct, 50);

  const inv = computeInventoryAnalytics([
    {
      id: "i1",
      accountId: "acc1",
      name: "Guantes",
      sku: null,
      templateItemCode: null,
      itemKind: "consumable",
      category: "ppe_biosafety",
      countingUnit: "box",
      packSizeNote: null,
      locationId: null,
      preferredSupplierId: null,
      currentQty: 3,
      minStock: 2,
      parLevel: 5,
      stockStatus: "ok",
      suggestedReorderQty: 0,
      instrumentStatus: null,
      maintenanceNotes: null,
      nextMaintenanceDate: null,
      lastUnitCost: "10.50",
      costCurrency: "USD",
      notes: null,
      status: "active",
      batches: [],
      createdAt: null,
      updatedAt: null,
      version: 1,
      isProvisional: false,
      localChanges: [],
    },
    {
      id: "i2",
      accountId: "acc1",
      name: "Alcohol",
      sku: null,
      templateItemCode: null,
      itemKind: "consumable",
      category: "wound_care_injection",
      countingUnit: "bottle",
      packSizeNote: null,
      locationId: null,
      preferredSupplierId: null,
      currentQty: 2,
      minStock: 3,
      parLevel: 6,
      stockStatus: "low_stock",
      suggestedReorderQty: 4,
      instrumentStatus: null,
      maintenanceNotes: null,
      nextMaintenanceDate: null,
      lastUnitCost: "200.25",
      costCurrency: "VES",
      notes: null,
      status: "active",
      batches: [],
      createdAt: null,
      updatedAt: null,
      version: 1,
      isProvisional: false,
      localChanges: [],
    },
  ]);

  assert.equal(inv.activeItemsCount, 2);
  assert.equal(inv.valuation.usd, "31.50");
  assert.equal(inv.valuation.ves, "400.50");
  assert.equal(inv.byCategory.length, 2);
});

test("analytics.css uses only valid design tokens and zero pure white", () => {
  const css = read("src/styles/analytics.css");
  const tokens = read("src/styles/tokens.css");
  assert.doesNotMatch(css, /#fff\b|#ffffff\b/i);
  const defined = new Set([...tokens.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
  const used = [...new Set([...css.matchAll(/var\((--[a-z0-9-]+)/gi)].map((m) => m[1]))];
  const missing = used.filter((token) => !defined.has(token));
  assert.deepEqual(missing, [], `Undefined CSS tokens in analytics.css: ${missing.join(", ")}`);
});

test("presetStartOffset, parseDecimalToCents half-up rounding, and AnalyticsPage source guards", () => {
  assert.equal(presetStartOffset(7), -6);
  assert.equal(presetStartOffset(30), -29);
  assert.equal(presetStartOffset(90), -89);

  assert.equal(parseDecimalToCents("10.555"), 1056n);
  assert.equal(parseDecimalToCents("10.554"), 1055n);
  assert.equal(parseDecimalToCents("9.995"), 1000n);
  assert.equal(parseDecimalToCents("10,5"), 1050n);
  assert.equal(parseDecimalToCents("1,234.56"), null);

  const page = read("src/features/analytics/AnalyticsPage.tsx");
  const views = read("src/features/analytics/AnalyticsSectionViews.tsx");
  const metricsTab = read("src/features/billing/MetricsTab.tsx");
  assert.match(page, /NoActiveAccountState/);
  assert.match(page, /externalState=/);
  assert.match(page, /truncationNotices/);
  assert.match(page, /loadReferenceData/);
  assert.match(page, /loadPeriodData/);
  assert.match(page, /Este mes/);
  assert.match(page, /Mes anterior/);
  assert.match(page, /getBookingContext/);
  assert.match(views, /analytics-kpi-link/);
  assert.match(metricsTab, /externalState/);
});

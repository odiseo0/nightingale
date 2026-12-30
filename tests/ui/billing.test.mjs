import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  amountByCurrency,
  billingErrorCode,
  billingErrorMessage,
  CHARGE_HISTORY_ACTION_LABELS,
  convertUsdToVesExact,
  convertVesToUsdExact,
  formatIsoDate,
  formatIsoDateTime,
  generateUuidV7,
  isDecimalInputValid,
  isOfflineConnectivityError,
  normalizeDecimalInput,
} from "../../src/features/billing/presentation.ts";
import { civilMidnightUtc } from "../../src/features/appointments/presentation.ts";

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");

function listSourceFiles(relDir) {
  const root = new URL(`../../${relDir}`, import.meta.url);
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) out.push(full);
    }
  };
  walk(root.pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  return out;
}

test("billing navigation and routes are permission-gated, mobile-ready, and valid HTML", () => {
  const app = read("src/App.tsx");
  assert.match(app, /const BillingPage = lazy\(\(\) => import\("\.\/features\/billing\/BillingPage"\)\);/);
  assert.match(app, /path:\s*"\/facturacion"/);

  const layout = read("src/app/AppLayout.tsx");
  const sessionCtx = read("src/app/SessionAccessContext.tsx");
  assert.match(sessionCtx, /getBillingAccess/);
  assert.match(sessionCtx, /billingAccess\?\.billingRead \|\|\s*billingAccess\?\.billingCharges \|\|\s*billingAccess\?\.billingReview/);
  assert.match(layout, /\{canReadBilling && \(/);
  assert.match(layout, /to="\/facturacion"\s+className="phone-sheet-item"/);
  assert.match(layout, /<li>Facturación:/);
  assert.doesNotMatch(
    layout,
    /<ul className="help-list">[\s\S]*?<Link[^>]*to="\/facturacion"/,
  );

  const nav = read("src/app/navigation.ts");
  assert.match(nav, /"facturacion"/);
  assert.match(nav, /Facturación/);
});

test("billing uses exact 3-permission model and strictly isolates clinical and search modules", () => {
  const settings = read("src/features/settings/TeamMemberPermissionsModal.tsx");
  assert.match(settings, /billingRead/);
  assert.match(settings, /billingCharges/);
  assert.match(settings, /billingReview/);
  assert.match(settings, /getMemberPermissions/);
  assert.match(settings, /updateMemberPermissionsBundle/);
  assert.match(settings, /NO_CHANGES/);

  const page = read("src/features/billing/BillingPage.tsx");
  assert.match(page, /access\.billingRead \|\| access\.billingCharges \|\| access\.billingReview/);
  assert.match(page, /access\.billingRead \|\| access\.billingReview/);
  assert.match(page, /access\.billingReview/);
  assert.match(page, /tabRefs\.current\[nextId\]\?\.focus\(\)/);
  assert.match(page, /event\.key === "Home"/);
  assert.match(page, /event\.key === "End"/);

  const patientPage = read("src/features/patients/PatientRecordPage.tsx");
  assert.match(patientPage, /billingAccess\?\.billingRead \|\| billingAccess\?\.billingCharges/);
  assert.match(patientPage, /<ChargesTab key=\{patientId\}/);

  const patientsDir = read("src/features/patients/PatientsPage.tsx");
  assert.doesNotMatch(
    patientsDir,
    /shared\/api\/billing|features\/billing|billingCharges|billingReview|billingRead/,
  );

  const apptDetail = read("src/features/appointments/AppointmentDetail.tsx");
  assert.match(apptDetail, /billingAccess\?\.billingCharges && state\.status !== "cancelled"/);
  assert.match(apptDetail, /disabled=\{!row\.accepted\}/);
  assert.match(apptDetail, /Crear cargo/);
  assert.match(apptDetail, /initialProfessionalId=\{state\.professionalId\}/);

  for (const dir of ["src/features/clinical", "src/features/search"]) {
    for (const file of listSourceFiles(dir)) {
      const text = readFileSync(file, "utf8");
      assert.doesNotMatch(
        text,
        /shared\/api\/billing|features\/billing|billingCharges|billingReview|billingRead/,
        `Unexpected billing reference in ${file}`,
      );
    }
  }
});

test("annulment UI contains no refund wording (D27) and metrics separate USD/VES", () => {
  const annul = read("src/features/billing/AnnulPaymentModal.tsx");
  assert.doesNotMatch(annul, /reembolso|devoluci[óo]n/i);
  assert.match(annul, /No ejecuta transferencias/);

  const metrics = read("src/features/billing/MetricsTab.tsx");
  const analytics = read("src/features/analytics/AnalyticsPage.tsx");
  assert.match(metrics, /USD/);
  assert.match(metrics, /VES/);
  assert.match(metrics, /nunca se suman entre sí/i);
  assert.match(metrics, /fecha de emisión/i);
  assert.match(metrics, /fecha de aprobación/i);
  assert.match(analytics, /getAccountView/);
  assert.match(analytics, /civilMidnightUtc/);
  assert.match(analytics, /shiftCivil\(activeZone, untilDate, 1\)/);
});

test("billing modals enforce idempotent operationId, clean blob state, and separate date effects", () => {
  const direct = read("src/features/billing/DirectPaymentModal.tsx");
  // The reset effect must depend on [open, charge?.chargeId], NOT paidOn.
  assert.match(direct, /\}, \[open, charge\?\.chargeId\]\);/);
  assert.match(direct, /\}, \[open, charge\?\.chargeId, charge\?\.currency, currency, paidOn, validPaidOn, ratesReloadTick\]\);/);
  assert.match(direct, /charge\.currency !== "USD" \|\| currency !== "VES"/);
  assert.match(direct, /convertVesToUsdExact/);
  assert.match(direct, /ratesError/);
  assert.match(direct, /civilToday/);
  assert.match(direct, /generateUuidV7/);
  assert.match(direct, /operationId:\s*opRef\.current\.id/);

  const form = read("src/features/billing/ChargeFormModal.tsx");
  assert.match(form, /\{!isEditing && \(/);
  assert.doesNotMatch(form, /\{!editingDraft && \(/);
  assert.match(form, /nextExpectedVersion/);
  assert.match(form, /userTouchedManualRef/);
  assert.match(form, /catalog\.offers/);
  assert.match(form, /billingErrorCode\(err\) === "PRICE_NOT_DEFINED"/);
  assert.doesNotMatch(form, /PRICE_NOT_DEFINED" \|\| catalog\.canManage/);
  assert.match(form, /inactiveServiceNote/);
  assert.match(form, /partitionCatalogServices/);
  assert.doesNotMatch(form, /\(inactivo\)/);
  assert.match(form, /selectedPatientRef/);

  const chargesTab = read("src/features/billing/ChargesTab.tsx");
  assert.match(chargesTab, /isOfflineConnectivityError/);
  assert.match(chargesTab, /reqRef\.current !== reqId/);
  assert.match(chargesTab, /if \(access\.billingRead\)/);
  assert.match(chargesTab, /discardLocalDraft/);
  assert.match(chargesTab, /d\.syncStatus === "accepted" && access\.billingRead && !offlineFallback/);
  assert.match(chargesTab, /currencyFilter && d\.currency && d\.currency !== currencyFilter/);
  assert.match(chargesTab, /\{!attentionLabel && \(/);
  assert.match(chargesTab, /missingIds\.slice\(0, PAGE_SIZE\)/);

  const drawer = read("src/features/billing/ChargeDetailDrawer.tsx");
  assert.match(drawer, /result\.status !== "retryable_failure"/);
  assert.match(drawer, /sourceAmount/);
  assert.match(drawer, /access\.billingRead \|\| access\.billingReview/);
  assert.match(drawer, /getLocalCharge/);
  assert.match(drawer, /listLocalPayments/);
  assert.match(drawer, /exchangeRateSource \?\? "BCV"/);
  assert.match(drawer, /Reintentar en línea/);
  assert.match(drawer, /El historial completo no está disponible sin conexión\./);
  assert.match(drawer, /disabled=\{busy \|\| offlineDetail\}/);
  assert.match(drawer, /disabled=\{offlineDetail\}/);
  assert.match(drawer, /\}, \[open, chargeId\]\);/);

  const servicesPage = read("src/features/services/ServicesPage.tsx");
  assert.match(servicesPage, /!canManage && screen\.services\.length === 0 && visibleOffers\.length > 0/);
  assert.match(servicesPage, /aria-label="Ofertas de servicios"/);
  assert.match(servicesPage, /Sin precio de sede/);
  assert.match(servicesPage, /offer\?\.serviceStatus \?\? "active"/);

  const annulModal = read("src/features/billing/AnnulPaymentModal.tsx");
  assert.doesNotMatch(annulModal, /closedBy=\{saving \? "none" : "any"\}/);

  const reviewsTab = read("src/features/billing/ReviewsTab.tsx");
  assert.match(reviewsTab, /access: BillingAccessView/);
  assert.match(reviewsTab, /missingIds\.slice\(0, PAGE_SIZE\)/);

  const teamBilling = read("src/features/settings/TeamMemberPermissionsModal.tsx");
  assert.match(teamBilling, /member:\s*AccountMember\s*\|\s*null/);

  const receiptModal = read("src/features/billing/ReceiptPreviewModal.tsx");
  assert.match(receiptModal, /URL\.revokeObjectURL/);
  assert.match(receiptModal, /setUrl\(null\)/);
  assert.match(receiptModal, /try\s*\{[\s\S]*?frameWin\.print\(\)/);

  const reviewModal = read("src/features/billing/ReviewDetailModal.tsx");
  assert.match(reviewModal, /URL\.revokeObjectURL/);
  assert.match(reviewModal, /setEvidenceUrl\(null\)/);
  assert.match(reviewModal, /getRemoteCharge/);
  assert.match(reviewModal, /rejectMode/);
  assert.match(reviewModal, /generateUuidV7/);
  assert.match(reviewModal, /ratesLoading/);
  assert.match(reviewModal, /ratesError/);
  assert.match(reviewModal, /detail\.status !== "pending" \|\|[\s\S]*?!access\.billingReview/);
  assert.match(reviewModal, /\(ratesLoading \|\| !applicableRate \|\| roundsToZeroUsd\)/);
  assert.match(reviewModal, /BcvRatePreviewBanner/);
  assert.match(reviewModal, /review-modal-split/);
  assert.match(reviewModal, /Aprobar y siguiente/);

  const directRates = read("src/features/billing/DirectPaymentModal.tsx");
  assert.match(directRates, /ratesLoading/);
  assert.match(directRates, /\(ratesLoading \|\| !applicableRate \|\| roundsToZeroUsd\)/);
  assert.match(directRates, /BcvRatePreviewBanner/);
  assert.match(directRates, /convertUsdToVesExact/);
  assert.match(directRates, /METHOD_PRESETS/);
  assert.match(directRates, /NOTE_PRESETS/);

  const rateBanner = read("src/features/billing/BcvRatePreviewBanner.tsx");
  assert.match(rateBanner, /applicableRate\.source/);
  assert.match(rateBanner, /ratesLoading/);
  assert.match(rateBanner, /roundsToZeroUsd/);

  const grantModal = read("src/features/billing/BillingGrantModal.tsx");
  assert.match(grantModal, /confirmRevokeId/);
  assert.match(grantModal, /issued\.duplicate/);
  assert.match(grantModal, /setError\(null\)/);
  assert.match(grantModal, /generateUuidV7/);

  const billingPage = read("src/features/billing/BillingPage.tsx");
  assert.doesNotMatch(billingPage, /Tasas BCV/);
});

test("billing CSS custom properties are all defined in tokens.css and meet responsive rules", () => {
  const css = read("src/styles/billing.css");
  const tokens = read("src/styles/tokens.css");
  const defined = new Set([...tokens.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
  const used = [...new Set([...css.matchAll(/var\((--[a-z0-9-]+)/gi)].map((m) => m[1]))];
  const missing = used.filter((token) => !defined.has(token));
  assert.deepEqual(missing, [], `Undefined CSS tokens in billing.css: ${missing.join(", ")}`);
  assert.doesNotMatch(css, /minmax\(\d+px,\s*1fr\)/, "Use min(100%, Npx) inside minmax()");
  assert.doesNotMatch(css, /\.billing-form-grid-2/);
  assert.doesNotMatch(css, /\.billing-meta-num/);
  assert.match(css, /\.billing-compare-box h3\s*\{[^}]*var\(--type-base\)/);
});

test("billing presentation helpers handle exact math, UUIDv7, errors, history labels, and dates", () => {
  const id1 = generateUuidV7();
  const id2 = generateUuidV7();
  assert.match(
    id1,
    /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  assert.notEqual(id1, id2);

  assert.equal(convertVesToUsdExact("400.00", "400.000000"), "1.00");
  assert.equal(convertVesToUsdExact("100.00", "40.000000"), "2.50");
  assert.equal(convertVesToUsdExact("0.01", "500.000000"), "0.00");
  assert.equal(convertVesToUsdExact("1.00", "0.000000"), null);
  assert.equal(convertVesToUsdExact("abc", "40.000000"), null);
  assert.equal(convertUsdToVesExact("10.00", "40.250000"), "402.50");
  assert.equal(convertUsdToVesExact("1.00", "40.125000"), "40.13");
  assert.equal(convertUsdToVesExact("0.00", "40.000000"), "0.00");
  assert.equal(convertUsdToVesExact("1.00", "0.000000"), null);

  assert.equal(CHARGE_HISTORY_ACTION_LABELS.draft_updated, "Borrador actualizado");
  assert.equal(CHARGE_HISTORY_ACTION_LABELS.amount_adjusted, "Monto ajustado manualmente");

  assert.equal(billingErrorMessage({ message: "Cuenta suspendida" }), "Cuenta suspendida");
  assert.match(billingErrorMessage({}), /No se pudo completar/);
  assert.equal(billingErrorCode({ code: "SUBSCRIPTION_SUSPENDED" }), "SUBSCRIPTION_SUSPENDED");
  assert.equal(isOfflineConnectivityError({ code: "TEMPORARY_FAILURE" }), true);
  assert.equal(isOfflineConnectivityError({ code: "SERVICE_UNAVAILABLE" }), true);
  assert.equal(isOfflineConnectivityError({ code: "PERMISSION_DENIED" }), false);
  assert.equal(isOfflineConnectivityError({ code: "SUBSCRIPTION_SUSPENDED" }), false);

  const formatted = formatIsoDate("2026-12-23");
  assert.match(formatted, /23/);
  assert.match(formatted, /2026/);
  assert.equal(formatIsoDate(null), "—");
  assert.equal(formatIsoDateTime(null), "—");
  assert.equal(formatIsoDate("not-a-date"), "not-a-date");

  assert.equal(isDecimalInputValid("0", true, 2), true);
  assert.equal(isDecimalInputValid("0.00", false, 2), false);
  assert.equal(isDecimalInputValid("-10.00", true, 2), false);
  assert.equal(isDecimalInputValid("+10.00", true, 2), false);
  assert.equal(isDecimalInputValid("10.123", true, 2), false);
  assert.equal(isDecimalInputValid("10.", true, 2), false);
  assert.equal(isDecimalInputValid(".5", true, 2), false);
  assert.equal(isDecimalInputValid("1,234,56", true, 2), false);
  assert.equal(isDecimalInputValid("   ", true, 2), false);
  assert.equal(isDecimalInputValid("9999999999.99", false, 2), true);
  assert.equal(isDecimalInputValid("10000000000.00", false, 2), false);
  assert.equal(isDecimalInputValid("123456789012.123456", false, 6, 12), true);
  assert.equal(normalizeDecimalInput("0040,5", 2), "40.50");
  assert.equal(normalizeDecimalInput("400,25", 6), "400.250000");

  assert.equal(
    amountByCurrency(
      [
        { currency: "USD", amount: "100.00" },
        { currency: "VES", amount: "4000.00" },
      ],
      "USD",
    ),
    "100.00",
  );
  assert.equal(amountByCurrency([{ currency: "USD", amount: "100.00" }], "VES"), "0.00");
});

test("billing receipts and evidence never write bytes to SQLite", () => {
  const migration = read("src-tauri/migrations/0037_billing.sql");
  assert.doesNotMatch(migration, /\bBLOB\b/i);
  assert.doesNotMatch(migration, /grant_secret|token_hash|receipt_bytes|evidence_bytes/i);
});

test("civilMidnightUtc handles midnight DST spring-forward transitions accurately", () => {
  const santiago = civilMidnightUtc("America/Santiago", 2026, 9, 6);
  const santiagoParts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Santiago",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
      .formatToParts(new Date(santiago))
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, p.value]),
  );
  assert.equal(`${santiagoParts.year}-${santiagoParts.month}-${santiagoParts.day}`, "2026-09-06");
  assert.equal(santiagoParts.hour, "01");
  assert.equal(santiagoParts.minute, "00");

  const havana = civilMidnightUtc("America/Havana", 2026, 3, 8);
  const havanaParts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Havana",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
      .formatToParts(new Date(havana))
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, p.value]),
  );
  assert.equal(`${havanaParts.year}-${havanaParts.month}-${havanaParts.day}`, "2026-03-08");
  assert.equal(havanaParts.hour, "01");
  assert.equal(havanaParts.minute, "00");
});

test("T22 billing online create+issue, sync+issue, and row actions have symmetric ACLs", () => {
  const form = read("src/features/billing/ChargeFormModal.tsx");
  assert.match(form, /createAndIssueBillingCharge/);
  assert.match(form, /Crear y emitir ahora/);
  assert.match(form, /Guardar borrador/);

  const chargesTab = read("src/features/billing/ChargesTab.tsx");
  assert.match(chargesTab, /syncAndIssueBillingCharge/);
  assert.match(chargesTab, /onlyWithBalance/);
  assert.match(chargesTab, /Con saldo pendiente/);
  assert.match(chargesTab, /Cobrar/);
  assert.match(chargesTab, /Recibo/);

  const libRs = read("src-tauri/src/lib.rs");
  const buildRs = read("src-tauri/build.rs");
  const caps = read("src-tauri/capabilities/default.json");
  for (const [cmd, perm] of [
    ["billing_sync_and_issue_charge", "allow-billing-sync-and-issue-charge"],
    ["billing_create_and_issue_charge", "allow-billing-create-and-issue-charge"],
  ]) {
    assert.match(libRs, new RegExp(cmd));
    assert.match(buildRs, new RegExp(`"${cmd}"`));
    assert.match(caps, new RegExp(`"${perm}"`));
  }
});

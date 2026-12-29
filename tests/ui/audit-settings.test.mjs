import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  AUDIT_ACTION_OPTIONS,
  buildAuditDateRange,
  formatAuditActionLabel,
  formatAuditObjectKey,
  formatAuditOutcome,
  isAuditOfflineError,
} from "../../src/shared/api/audit.ts";

test("buildAuditDateRange produces half-open RFC3339 intervals including same-day and rejects reversed dates", () => {
  const sameUtc = buildAuditDateRange("2026-12-20", "2026-12-20", "UTC");
  assert.equal(sameUtc.error, undefined);
  assert.equal(sameUtc.from, "2026-12-20T00:00:00Z");
  assert.equal(sameUtc.until, "2026-12-21T00:00:00Z");

  const sameCaracas = buildAuditDateRange("2026-12-20", "2026-12-20", "America/Caracas");
  assert.equal(sameCaracas.error, undefined);
  assert.equal(sameCaracas.from, "2026-12-20T04:00:00Z");
  assert.equal(sameCaracas.until, "2026-12-21T04:00:00Z");

  const reversed = buildAuditDateRange("2026-12-22", "2026-12-20", "UTC");
  assert.match(reversed.error ?? "", /posterior/i);

  const invalid = buildAuditDateRange("2026-02-31", "", "UTC");
  assert.match(invalid.error ?? "", /no es válida/i);

  const localYmd = (iso, tz) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(iso));

  for (const [date, tz] of [
    ["2026-03-08", "America/Havana"],
    ["2026-09-06", "America/Santiago"],
  ]) {
    const range = buildAuditDateRange(date, date, tz);
    assert.equal(range.error, undefined, `${tz} ${date}`);
    assert.ok(range.from && range.until && Date.parse(range.from) < Date.parse(range.until));
    assert.equal(localYmd(range.from, tz), date, `${tz} start must stay on ${date}`);
    assert.notEqual(localYmd(range.until, tz), date, `${tz} end must advance past ${date}`);
  }
});

test("audit helpers classify offline failures and format actions, outcomes, and object keys", () => {
  assert.equal(isAuditOfflineError({ code: "TEMPORARY_FAILURE", message: "" }), true);
  assert.equal(isAuditOfflineError({ code: "SERVICE_UNAVAILABLE", message: "" }), true);
  assert.equal(isAuditOfflineError({ code: "PERMISSION_DENIED", message: "offline" }), false);
  assert.equal(isAuditOfflineError({ code: "AUTHENTICATION_REQUIRED", message: "" }), false);
  assert.equal(isAuditOfflineError("Sin conexión con el servidor"), true);

  assert.equal(formatAuditActionLabel("ClosePatientEncounter"), "Cierre de consulta");
  assert.equal(formatAuditActionLabel("AddPatientEncounterAddendum"), "Adenda de consulta");
  assert.equal(formatAuditActionLabel("CustomAction"), "CustomAction");
  assert.ok(AUDIT_ACTION_OPTIONS.some((opt) => opt.value === "ExportPatientsCsv"));
  assert.ok(AUDIT_ACTION_OPTIONS.some((opt) => opt.value === "ExportPatientClinicalRecord"));

  assert.deepEqual(formatAuditOutcome("accepted"), { label: "Aceptada", tone: "green" });
  assert.deepEqual(formatAuditOutcome("conflict"), { label: "Conflicto", tone: "amber" });
  assert.deepEqual(formatAuditOutcome("rejected"), { label: "Rechazada", tone: "red" });

  assert.equal(formatAuditObjectKey(null), "—");
  assert.equal(formatAuditObjectKey("patient-1"), "patient-1");
  assert.match(formatAuditObjectKey("019a1234-0000-7000-8000-000000000055"), /019a1234…0055/);
  assert.match(
    formatAuditObjectKey({ encounterId: "019a1234-0000-7000-8000-000000000055" }),
    /encounterId: 019a1234…0055/,
  );
  assert.match(formatAuditObjectKey({ version: 3 }), /version: 3/);
});

test("AuditLogSettingsPage enforces owner-only access, calm offline clearing, responsive table a11y, and shared primitives", () => {
  const page = readFileSync("src/features/settings/AuditLogSettingsPage.tsx", "utf8");
  const api = readFileSync("src/shared/api/audit.ts", "utf8");
  const app = readFileSync("src/App.tsx", "utf8");
  const layout = readFileSync("src/features/settings/SettingsLayout.tsx", "utf8");

  assert.match(page, /!isOwner/);
  assert.match(page, /reservada al propietario/i);
  assert.match(page, /accessError/);
  assert.match(page, /className="page-heading"/);
  assert.match(page, /role="status"/);
  assert.match(page, /hourCycle:\s*hourFormat === "12" \? "h12" : "h23"/);
  assert.match(page, /audit-cell-stack/);
  assert.match(page, /Volver a la primera página/);
  assert.match(page, /if \(clamped !== page\)/);
  assert.match(page, /No se guarda copia local en este equipo\./);
  assert.doesNotMatch(page, /No se almacena caché local/);
  assert.doesNotMatch(page, /<section className="settings-panel" role="alert">/);
  assert.match(page, /refreshMemberNames/);
  assert.doesNotMatch(page, /clinicalErrorMessage/);
  assert.doesNotMatch(page, /<label[^>]*>\s*<span>Desde<\/span>\s*<DatePicker/);
  assert.doesNotMatch(page, /<label[^>]*>\s*<span>Hasta<\/span>\s*<DatePicker/);
  assert.match(page, /NoActiveAccountState/);
  assert.match(page, /setPageData\(null\)/);
  assert.match(page, /WifiSlash size=\{24\}/);
  assert.match(page, /Reintentar/);
  assert.match(page, /className="table-scroll"[\s\S]*?tabIndex=\{0\}[\s\S]*?role="region"/);
  assert.match(page, /data-table data-table--cards/);
  assert.match(page, /data-label="/);
  assert.match(page, /<DatePicker\b/);
  assert.match(page, /<Select\b/);
  assert.doesNotMatch(page, /<select\b/);
  assert.match(page, /className="(?:num|[^"]*\btabular\b)"/);
  assert.doesNotMatch(page, /\bfetch\s*\(/);
  assert.doesNotMatch(api, /\bfetch\s*\(/);
  assert.match(api, /"account_list_audit_events"/);
  assert.match(app, /path:\s*"auditoria"/);
  assert.match(layout, /\/configuracion\/auditoria/);
});

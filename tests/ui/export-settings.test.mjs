import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { exportOriginLabel } from "../../src/shared/api/exports.ts";

test("exportOriginLabel distinguishes remote API and local offline backups honestly", () => {
  assert.match(exportOriginLabel("remote"), /Nightingale API/);
  assert.match(exportOriginLabel("local_offline"), /sin conexión|este equipo/i);
});

test("ExportSettingsPage enforces owner-only view, binary attachment notice, Select primitive, and tabular numbers", () => {
  const page = readFileSync("src/features/settings/ExportSettingsPage.tsx", "utf8");
  const api = readFileSync("src/shared/api/exports.ts", "utf8");
  const app = readFileSync("src/App.tsx", "utf8");
  const layout = readFileSync("src/features/settings/SettingsLayout.tsx", "utf8");

  assert.match(page, /viewerRole !== "owner"/);
  assert.match(page, /reservada al propietario/i);
  assert.match(page, /accessError/);
  assert.match(page, /mountedRef/);
  assert.match(page, /csvBusyRef/);
  assert.match(page, /jsonBusyRef/);
  assert.match(page, /selectedIsVisible/);
  assert.match(page, /patientsTruncated/);
  assert.match(page, /directorio de Pacientes/);
  assert.doesNotMatch(page, /Usa el filtro si no aparece el expediente buscado/);
  assert.match(page, /from "\.\.\/\.\.\/shared\/api\/errors"/);
  assert.match(page, /role="status"/);
  assert.match(page, /className="page-heading"/);
  assert.doesNotMatch(page, /<section className="settings-panel" role="alert">/);
  assert.doesNotMatch(page, /clinicalErrorMessage/);
  assert.match(page, /NoActiveAccountState/);
  assert.match(page, /archivos adjuntos binarios.*respaldan aparte/i);
  assert.match(page, /<Select\b/);
  assert.doesNotMatch(page, /<select\b/);
  assert.match(page, /className="tabular"/);
  assert.doesNotMatch(page, /\bfetch\s*\(/);
  assert.doesNotMatch(api, /\bfetch\s*\(/);
  assert.match(api, /"exports_patients_csv"/);
  assert.match(api, /"exports_patient_clinical_json"/);
  assert.match(app, /path:\s*"exportacion"/);
  assert.match(layout, /\/configuracion\/exportacion/);
  assert.match(layout, /isOwner/);
});

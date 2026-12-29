import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isGeneralMedicineMode,
  shouldAutoExpandLevel2,
} from "../../src/features/clinical/consultation-helpers.ts";

test("dedicated consultation routes are declared before generic /:section routes", () => {
  const appSrc = readFileSync("src/App.tsx", "utf8");
  const idxNew = appSrc.indexOf("/paciente/:patientId/clinica/consulta/nueva");
  const idxEdit = appSrc.indexOf("/paciente/:patientId/clinica/consulta/:encounterId");
  const idxSectionNew = appSrc.indexOf("/paciente/:patientId/clinica/:section/nuevo");
  const idxSectionEdit = appSrc.indexOf("/paciente/:patientId/clinica/:section/:entityId/editar");

  assert.ok(idxNew > -1, "Missing new consultation route");
  assert.ok(idxEdit > -1, "Missing edit consultation route");
  assert.ok(idxSectionNew > -1, "Missing generic /:section/nuevo route");
  assert.ok(idxSectionEdit > -1, "Missing generic /:section/:entityId/editar route");
  assert.ok(idxNew < idxSectionNew, "consulta/nueva must precede :section/nuevo");
  assert.ok(idxEdit < idxSectionEdit, "consulta/:encounterId must precede :section/:entityId/editar");
});

test("ClinicalConsultationWorkspace is a dedicated route with slots, blocker, and zero-hidden-data disclosure", () => {
  const wsSrc = readFileSync("src/features/clinical/ClinicalConsultationWorkspace.tsx", "utf8");
  const hookSrc = readFileSync("src/features/clinical/useGeneralConsultation.ts", "utf8");
  const modalSrc = readFileSync("src/features/clinical/ClinicalGeneralConsultationModal.tsx", "utf8");
  const soapSrc = readFileSync("src/features/clinical/ConsultationSoapCard.tsx", "utf8");

  assert.match(wsSrc, /useBlocker\(/);
  assert.match(wsSrc, /ClinicalSafetyStrip/);
  assert.match(wsSrc, /belowHeader=/);
  assert.match(wsSrc, /export interface ConsultationWorkspaceSlots/);
  assert.match(wsSrc, /slots\?\.beforeSoap/);
  assert.match(wsSrc, /slots\?\.afterSoap/);
  assert.match(wsSrc, /slots\?\.afterDiagnoses/);
  // Dedicated route never wraps the workspace inside a <Modal>.
  assert.doesNotMatch(wsSrc, /<Modal[^>]*title="Nueva consulta/);
  assert.doesNotMatch(wsSrc, /<Modal[^>]*title="Consulta médica/);

  // 4-step modal wizard has exactly one top-level <Modal>, inline discard banner, and zero nested <Modal>.
  const modalCodeOnly = modalSrc.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.equal((modalCodeOnly.match(/<Modal\b/g) ?? []).length, 1);
  assert.match(modalSrc, /patient-wizard-steps/);
  assert.match(modalSrc, /patient-wizard-discard/);
  assert.match(modalSrc, /Guardar y finalizar/);

  // Progressive disclosure must use native <details>/<summary> with no headings inside <summary>.
  assert.match(soapSrc, /<details\b/);
  assert.match(soapSrc, /<summary\b/);
  const summaryMatches = [...soapSrc.matchAll(/<summary\b[^>]*>([\s\S]*?)<\/summary>/g)];
  assert.ok(summaryMatches.length >= 1);
  for (const m of summaryMatches) {
    assert.doesNotMatch(m[1], /<h[1-6]\b/i);
  }

  // Root-cause concurrency, encounter patch, indications preservation, and D31 guards in shared hook.
  assert.match(hookSrc, /savingRef/);
  assert.match(hookSrc, /inFlightSaveRef/);
  assert.match(hookSrc, /loadGenRef/);
  assert.match(hookSrc, /parseEncounterIndications/);
  assert.match(hookSrc, /serializeEncounterIndications/);
  assert.match(wsSrc, /\(c\.gpMode \|\| c\.examRow !== null\)/);
  assert.match(wsSrc, /disabled=\{!c\.gpMode \|\| !c\.canWriteEncounters \|\| c\.saving\}/);
  const updateBlock = hookSrc.match(/await api\.updateEncounter\([\s\S]*?\);/);
  assert.ok(updateBlock, "Expected updateEncounter call");
  assert.doesNotMatch(updateBlock[0], /appointmentId/);
  const followUpBlock = hookSrc.match(/async function handleFollowUp\([\s\S]*?\n  \}/);
  assert.ok(followUpBlock, "Expected async handleFollowUp function");
  assert.match(followUpBlock[0], /await saveConsultationCore\(/);
  assert.doesNotMatch(followUpBlock[0], /skipBlocker|bypassBlocker/);
  assert.match(wsSrc, /handleFollowUp\(null\)/);
  assert.match(modalSrc, /handleFollowUp\(null\)/);

  // Round-2 root-cause guards: provisionalEncounterOpId, promotion refs, template versions, CSS cascade & print.
  assert.match(hookSrc, /activeEncounterRowRef\.current\?\.provisional\?\.operationId \?\? null/);
  assert.match(wsSrc, /promotedEncounterIdRef/);
  assert.match(wsSrc, /bypassBlockerOnceRef/);
  assert.match(hookSrc, /listSpecialtyTemplateVersions/);
  assert.match(wsSrc, /showAdultBmi=/);
  assert.match(modalSrc, /showAdultBmi=/);
  assert.match(hookSrc, /occurredAtTouched/);
  assert.doesNotMatch(soapSrc, /gpMode && generalTemplates\.length > 0/);

  const dxSrc = readFileSync("src/features/clinical/EncounterDiagnosesBlock.tsx", "utf8");
  assert.match(dxSrc, /busyRef/);
  assert.match(dxSrc, /createdCondition/);

  const detailsSrc = readFileSync("src/features/clinical/EncounterClinicalDetails.tsx", "utf8");
  assert.match(detailsSrc, /setDiagnoses\(\[\]\);\s*setExam\(null\);/);

  const cssSrc = readFileSync("src/styles/clinical-core.css", "utf8").replace(/\r\n/g, "\n");
  const baseAnchorsIdx = cssSrc.indexOf(".consultation-workspace__anchors {\n  position: sticky;");
  const media900Idx = cssSrc.indexOf("@media (max-width: 900px) {");
  assert.ok(baseAnchorsIdx > -1 && media900Idx > baseAnchorsIdx, "@media (max-width: 900px) must follow base .consultation-workspace__anchors");
  assert.match(cssSrc, /@media \(max-width: 44rem\), \(pointer: coarse\)[\s\S]*?\.general-exam-chip/);
  assert.match(cssSrc, /line-height: 1\.67;/);

  const printSrc = readFileSync("src/styles/print.css", "utf8");
  assert.match(printSrc, /\.consultation-workspace__anchors/);
  assert.match(printSrc, /\.consultation-footer-bar/);
});

test("isGeneralMedicineMode and shouldAutoExpandLevel2 enforce GP isolation and zero hidden data", () => {
  assert.equal(isGeneralMedicineMode([]), true);
  assert.equal(isGeneralMedicineMode(null), true);
  assert.equal(isGeneralMedicineMode(undefined), true);
  assert.equal(isGeneralMedicineMode(["pediatrics"]), false);
  assert.equal(isGeneralMedicineMode(["dentistry"]), false);

  assert.equal(shouldAutoExpandLevel2({ a: "", b: "   ", c: null, d: false }), false);
  assert.equal(shouldAutoExpandLevel2({ a: "", b: "Cefalea frontal" }), true);
  assert.equal(shouldAutoExpandLevel2({ n: 42 }), true);
  assert.equal(shouldAutoExpandLevel2({ list: ["x"] }), true);
  assert.equal(shouldAutoExpandLevel2({ list: [] }), false);
});

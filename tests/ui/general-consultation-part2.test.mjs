import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  addDaysIso,
  computeInclusiveRestDays,
} from "../../src/features/clinical/consultation-helpers.ts";
import {
  canShareDocumentInHub,
  DOCUMENT_TYPE_LABELS,
  DOCUMENT_TYPE_SHORT_LABELS,
  documentTitleOf,
  itemSummaryLabel,
  parseInitialCreateDocumentType,
} from "../../src/features/clinical/document-helpers.ts";

test("medical leave inclusive rest days and follow-up date math are accurate", () => {
  assert.equal(computeInclusiveRestDays("2026-12-28", "2026-12-28"), 1);
  assert.equal(computeInclusiveRestDays("2026-12-28", "2026-12-30"), 3);
  assert.equal(computeInclusiveRestDays("2026-12-30", "2026-12-28"), null);
  assert.equal(computeInclusiveRestDays("2026-02-31", "2026-03-02"), null);
  assert.equal(addDaysIso("2026-12-28", 7), "2027-01-04");
  assert.equal(addDaysIso("2026-12-28", 15), "2027-01-12");
  assert.equal(addDaysIso("2026-12-28", 30), "2027-01-27");
});

test("REP, CST, and REF helpers label properly and stay excluded from Patient Hub", () => {
  for (const docType of ["medical_leave", "medical_certificate", "specialist_referral"]) {
    assert.equal(canShareDocumentInHub(docType), false);
    assert.equal(parseInitialCreateDocumentType(docType), docType);
    assert.ok(DOCUMENT_TYPE_LABELS[docType]);
    assert.ok(DOCUMENT_TYPE_SHORT_LABELS[docType]);
  }
  assert.equal(parseInitialCreateDocumentType("unknown_type"), null);
  assert.equal(parseInitialCreateDocumentType("toString"), null);
  assert.equal(parseInitialCreateDocumentType("__proto__"), null);

  assert.equal(
    documentTitleOf({ documentType: "medical_leave", documentNumber: null }),
    "Borrador de reposo médico",
  );
  assert.equal(
    itemSummaryLabel({
      documentType: "medical_leave",
      medicalLeave: { restDays: 3 },
      prescriptionItems: [],
      diagnosticOrderItems: [],
    }),
    "3 días de reposo",
  );
  assert.equal(
    itemSummaryLabel({
      documentType: "specialist_referral",
      specialistReferral: { targetSpecialty: "Cardiología" },
      prescriptionItems: [],
      diagnosticOrderItems: [],
    }),
    "Referencia a Cardiología",
  );
});

test("ConsultationDocumentsPanel stays inline without nested Modal and defaults includeDiagnosis to false", () => {
  const panelSrc = readFileSync("src/features/clinical/ConsultationDocumentsPanel.tsx", "utf8");
  assert.doesNotMatch(panelSrc, /<Modal\b/);
  assert.match(panelSrc, /useState\(false\).*includeDiagnosis|const \[includeDiagnosis, setIncludeDiagnosis\] = useState\(false\)/);
  assert.match(panelSrc, /desactivado por defecto/);

  const hookSrc = readFileSync("src/features/clinical/useGeneralConsultation.ts", "utf8");
  assert.match(hookSrc, /new URLSearchParams\(\{\s*paciente:\s*patientId/);
  assert.match(hookSrc, /origen:\s*"clinica"/);
  assert.match(hookSrc, /if \(days !== null\)\s*\{\s*params\.set\("fecha",/);
  assert.match(hookSrc, /onScheduleFollowUpRef\.current\?\.\(`\/cita\/nueva\?\$\{params\.toString\(\)\}`\)/);
  assert.match(hookSrc, /await saveConsultationCore\(\{ silentToast: true \}\)/);

  const modalSrc = readFileSync("src/features/clinical/ClinicalGeneralDocumentEditorModal.tsx", "utf8");
  assert.match(modalSrc, /const \[includeDiagnosis, setIncludeDiagnosis\] = useState\(false\)/);
  assert.match(modalSrc, /ml\?\.includeDiagnosis === true/);
  assert.match(modalSrc, /busyRef/);
  assert.match(modalSrc, /consultation-fieldset/);
  assert.match(modalSrc, /formatClinicalKnownDate/);
  assert.match(modalSrc, /includeDiagnosis && !diagnosisText\.trim\(\)/);

  // Silent sync & gating checks on ConsultationDocumentsPanel.
  assert.match(panelSrc, /if \(!canRead && !canDraft\)/);
  assert.match(panelSrc, /validateActiveForm\(\)/);
  assert.match(panelSrc, /syncAndEmitDocument/);
  assert.match(panelSrc, /await syncNow\(\)/);
  assert.match(panelSrc, /emitClinicalDocument/);
  assert.match(panelSrc, /isOwner/);
  assert.doesNotMatch(panelSrc, /Pendiente de sincronizar|offline|online|local-first/i);

  const previewSrc = readFileSync("src/features/clinical/ClinicalDocumentPreview.tsx", "utf8");
  assert.match(previewSrc, /professionalSubtitle/);
  assert.match(previewSrc, /formatClinicalKnownDate\(doc\.medicalLeave\.startDate/);

  // Cross-tab dirty tracking and diagnostic_order input bounds.
  assert.doesNotMatch(panelSrc, /if \(!activeKind\) return false;/);
  assert.match(panelSrc, /id=\{`\$\{baseId\}-exam`\}\s*maxLength=\{200\}/);
  assert.match(panelSrc, /id=\{`\$\{baseId\}-ereason`\}\s*maxLength=\{500\}/);
  assert.match(panelSrc, /id=\{`\$\{baseId\}-examnotes`\}\s*rows=\{2\}\s*maxLength=\{2000\}/);
});

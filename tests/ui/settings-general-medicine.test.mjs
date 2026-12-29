import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SPECIALTY_NAME_LABELS,
  validateTemplateDraft,
} from "../../src/features/clinical/specialty-helpers.ts";

test("specialty-helpers supports general custom fields scope without breaking dentistry/pediatrics", () => {
  assert.equal(SPECIALTY_NAME_LABELS.general, "Campos personalizados");
  assert.equal(SPECIALTY_NAME_LABELS.dentistry, "Odontología");
  assert.equal(SPECIALTY_NAME_LABELS.pediatrics, "Pediatría");

  const gpDraft = validateTemplateDraft({
    name: "Hábitos de consulta",
    specialty: "general",
    changeNote: "",
    fields: [
      { fieldKey: "tabaquismo", label: "Tabaquismo", fieldKind: "boolean", required: false, options: "" },
    ],
  });
  assert.equal(gpDraft.ok, true);
  if (gpDraft.ok) {
    assert.equal(gpDraft.value.specialty, "general");
  }

  const defaultDraft = validateTemplateDraft({
    name: "Ficha dental",
    changeNote: "",
    fields: [
      { fieldKey: "oclusion", label: "Oclusión", fieldKind: "text", required: false, options: "" },
    ],
  });
  assert.equal(defaultDraft.ok, true);
  if (defaultDraft.ok) {
    assert.equal(defaultDraft.value.specialty, "dentistry");
  }
});

test("AccountSettingsPage exposes CD-O02 credentials and ClinicalTemplateSettingsPage preserves ?seccion= fallback", () => {
  const accountSrc = readFileSync("src/features/settings/AccountSettingsPage.tsx", "utf8");
  assert.match(accountSrc, /updateProfessionalProfile/);
  assert.match(accountSrc, /licenseMpps/);
  assert.match(accountSrc, /medicalBoardNumber/);
  assert.match(accountSrc, /specialtyTitle/);
  assert.match(accountSrc, /professionalSubtitle/);
  assert.match(accountSrc, /profDirty/);
  assert.match(accountSrc, /accountDirty/);
  assert.match(accountSrc, /preserveAccountForm/);
  assert.match(accountSrc, /preserveProfForm/);
  assert.match(accountSrc, /professionalErrorMessage/);
  assert.doesNotMatch(accountSrc, /Pendiente de sincronizar/);
  assert.match(accountSrc, /Cambios guardados/);
  assert.match(accountSrc, /specialty-module-general/);
  assert.match(accountSrc, /Medicina General \(consulta base\)/);
  assert.match(accountSrc, /modules\.length === 0/);
  assert.match(accountSrc, /setModules\(\[\]\)/);

  const tplSrc = readFileSync("src/features/settings/ClinicalTemplateSettingsPage.tsx", "utf8");
  assert.match(tplSrc, /searchParams\.get\("seccion"\)\s*\|\|\s*searchParams\.get\("section"\)/);
  assert.match(tplSrc, /isDentistryModuleEnabled\(modules\)/);
  assert.match(tplSrc, /isPediatricsModuleEnabled\(modules\)/);
  assert.match(tplSrc, /<option value="general">\{SPECIALTY_NAME_LABELS\.general\}<\/option>/);

  for (const path of [
    "src/features/clinical/ClinicalSpecialtySection.tsx",
    "src/features/clinical/ClinicalPediatricSection.tsx",
  ]) {
    const src = readFileSync(path, "utf8");
    assert.match(src, /[?&]seccion=/);
  }
});

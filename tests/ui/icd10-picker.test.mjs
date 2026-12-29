import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canPickIcd10Query,
  clearIcd10Selection,
  formatIcd10Option,
  freeTextIcd10Selection,
  moveActiveOptionIndex,
  selectIcd10Entry,
} from "../../src/components/clinical/icd10-picker-helpers.ts";

test("ICD-10 picker helpers support code selection, free text, clear, and keyboard navigation", () => {
  assert.equal(canPickIcd10Query("I"), false);
  assert.equal(canPickIcd10Query("I1"), true);
  assert.equal(canPickIcd10Query("  "), false);

  const selected = selectIcd10Entry({
    code: "I10",
    display: "HIPERTENSIÓN ESENCIAL (PRIMARIA)",
  });
  assert.deepEqual(selected, {
    icd10Code: "I10",
    icd10Display: "HIPERTENSIÓN ESENCIAL (PRIMARIA)",
    label: "HIPERTENSIÓN ESENCIAL (PRIMARIA)",
  });
  assert.equal(
    formatIcd10Option({ code: "I10", display: "HIPERTENSIÓN ESENCIAL (PRIMARIA)" }),
    "I10 — HIPERTENSIÓN ESENCIAL (PRIMARIA)",
  );

  assert.deepEqual(freeTextIcd10Selection("  Cefalea tensional  "), {
    icd10Code: null,
    icd10Display: null,
    label: "Cefalea tensional",
  });
  assert.deepEqual(clearIcd10Selection(), {
    icd10Code: null,
    icd10Display: null,
    label: "",
  });

  assert.equal(moveActiveOptionIndex(-1, "ArrowDown", 3), 0);
  assert.equal(moveActiveOptionIndex(0, "ArrowDown", 3), 1);
  assert.equal(moveActiveOptionIndex(2, "ArrowDown", 3), 0);
  assert.equal(moveActiveOptionIndex(0, "ArrowUp", 3), 2);
  assert.equal(moveActiveOptionIndex(1, "Home", 3), 0);
  assert.equal(moveActiveOptionIndex(0, "End", 3), 2);
  assert.equal(moveActiveOptionIndex(0, "ArrowDown", 0), -1);
});

test("Icd10Picker exposes ARIA combobox semantics and tabular-nums codes", () => {
  const src = readFileSync("src/components/clinical/Icd10Picker.tsx", "utf8");
  assert.match(src, /role="combobox"/);
  assert.match(src, /role="listbox"/);
  assert.match(src, /role="option"/);
  assert.match(src, /aria-activedescendant=/);
  assert.match(src, /aria-autocomplete="list"/);
  assert.match(src, /tabular/);
  assert.match(src, /maxLength=\{300\}/);
  assert.match(src, /onBlur=/);
  assert.match(src, /scrollIntoView\(/);
  assert.match(src, /reqSeqRef\.current \+= 1/);
  assert.match(src, /!value\.icd10Code && canPickIcd10Query\(query\)/);
  assert.match(src, /open && query\.trim\(\) && !value\.icd10Code/);
  assert.doesNotMatch(src, /icd10-picker__code-badge/);
  assert.doesNotMatch(src, /<select\b/);
  assert.doesNotMatch(src, /fetch\(/);
});

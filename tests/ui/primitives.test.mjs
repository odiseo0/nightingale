import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  filterComboboxOptions,
  formatCivilToTypedDate,
  isUnambiguousTypedDateTime,
  isUnambiguousTypedTime,
  normalizeSearchText,
  parseTypedDateInput,
  parseTypedTimeInput,
} from "../../src/components/primitives/picker-utils.ts";

test("T10: parseTypedDateInput acepta formatos directos, valida bisiestos y respeta min/max", () => {
  assert.equal(parseTypedDateInput("12/04/1980", "date"), "1980-04-12");
  assert.equal(parseTypedDateInput("12-04-1980", "date"), "1980-04-12");
  assert.equal(parseTypedDateInput("1980-04-12", "date"), "1980-04-12");
  assert.equal(parseTypedDateInput("12041980", "date"), "1980-04-12");
  assert.equal(parseTypedDateInput("29/02/2024", "date"), "2024-02-29");
  assert.equal(parseTypedDateInput("29/02/2025", "date"), null);
  assert.equal(parseTypedDateInput("31/02/2024", "date"), null);
  assert.equal(parseTypedDateInput("29/02/1900", "date"), null);
  assert.equal(parseTypedDateInput("01/01/0999", "date"), null);
  assert.equal(parseTypedDateInput("01/01/0000", "date"), null);
  assert.equal(parseTypedDateInput("1/2/2026", "date"), "2026-02-01");
  assert.equal(
    parseTypedDateInput("10/04/2026", "date", undefined, "2026-04-12"),
    null,
  );
  assert.equal(
    parseTypedDateInput("15/04/2026", "date", undefined, undefined, "2026-04-12"),
    null,
  );
  assert.equal(
    parseTypedDateInput("12/04/2026 09:30", "datetime"),
    "2026-04-12T09:30",
  );
  assert.equal(
    parseTypedDateInput("2026-04-12T2:15 pm", "datetime"),
    "2026-04-12T14:15",
  );
  assert.equal(isUnambiguousTypedDateTime("12/04/2026 1", false), false);
  assert.equal(isUnambiguousTypedDateTime("12/04/2026 09:30", false), true);
  assert.equal(isUnambiguousTypedDateTime("12/04/2026 02:15", true), false);
  assert.equal(isUnambiguousTypedDateTime("12/04/2026 02:15 p. m.", true), true);
});

test("T10: parseTypedTimeInput admite HH:MM, HHMM, minutos exactos y am/pm", () => {
  assert.equal(parseTypedTimeInput("0930"), "09:30");
  assert.equal(parseTypedTimeInput("930"), "09:30");
  assert.equal(parseTypedTimeInput("09:07"), "09:07");
  assert.equal(parseTypedTimeInput("9"), "09:00");
  assert.equal(parseTypedTimeInput("2:15 pm"), "14:15");
  assert.equal(parseTypedTimeInput("12:00 am"), "00:00");
  assert.equal(parseTypedTimeInput("12:00 pm"), "12:00");
  assert.equal(parseTypedTimeInput("24:00"), null);
  assert.equal(parseTypedTimeInput("09:60"), null);
  assert.equal(isUnambiguousTypedTime("09:30", false), true);
  assert.equal(isUnambiguousTypedTime("0", false), false);
  assert.equal(isUnambiguousTypedTime("09", false), false);
  assert.equal(isUnambiguousTypedTime("093", false), false);
  assert.equal(isUnambiguousTypedTime("09:30", true), false);
  assert.equal(isUnambiguousTypedTime("9:30 am", true), true);
  assert.equal(isUnambiguousTypedTime("09:30 am", true), true);
  assert.equal(isUnambiguousTypedTime("02:15 p. m.", true), true);
  assert.equal(isUnambiguousTypedTime("9:30 p. m.", true), true);
  assert.equal(isUnambiguousTypedTime("00:30 am", true), false);
  assert.equal(isUnambiguousTypedTime("13:00 pm", true), false);
  assert.equal(formatCivilToTypedDate("2026-04-12T14:15", "datetime", "12"), "12/04/2026 02:15 p. m.");
  assert.equal(formatCivilToTypedDate("2026-04-12T00:05", "datetime", "12"), "12/04/2026 12:05 a. m.");
});

test("T10: Combobox filtra sin acentos ni distinción de mayúsculas", () => {
  assert.equal(normalizeSearchText("  Médico Pediátrico  "), "medico pediatrico");
  const options = [
    { value: "1", label: "Ácido acetilsalicílico", description: "Analgésico" },
    { value: "2", label: "Amoxicilina", keywords: "antibiotico" },
  ];
  assert.deepEqual(
    filterComboboxOptions(options, "acido").map((o) => o.value),
    ["1"],
  );
  assert.deepEqual(
    filterComboboxOptions(options, "ANALG").map((o) => o.value),
    ["1"],
  );
  assert.deepEqual(
    filterComboboxOptions(options, "antibiótico").map((o) => o.value),
    ["2"],
  );
});

test("T10: DatePicker, TimePicker, Combobox, Modal y ToastHost cumplen contratos de foco, Ctrl+Enter y Top Layer", () => {
  const dp = readFileSync("src/components/primitives/DatePicker.tsx", "utf8");
  const tp = readFileSync("src/components/primitives/TimePicker.tsx", "utf8");
  const cb = readFileSync("src/components/primitives/Combobox.tsx", "utf8");
  const modal = readFileSync("src/components/primitives/Modal.tsx", "utf8");
  const toast = readFileSync("src/components/primitives/ToastHost.tsx", "utf8");
  const primitivesCss = readFileSync("src/styles/primitives.css", "utf8");
  const controlsCss = readFileSync("src/styles/controls.css", "utf8");
  const settingsCss = readFileSync("src/styles/settings.css", "utf8");
  const responsiveCss = readFileSync("src/styles/responsive.css", "utf8");
  const shellCss = readFileSync("src/styles/shell.css", "utf8");
  const wizard = readFileSync("src/features/patients/PatientRegistrationWizardModal.tsx", "utf8");
  const chargesTab = readFileSync("src/features/billing/ChargesTab.tsx", "utf8");

  assert.match(dp, /data-ymd=\{cell\.ymd\}/);
  assert.match(dp, /pendingFocusYmdRef/);
  assert.match(dp, /formattedRef/);
  assert.match(dp, /handleReset/);
  assert.match(dp, /addEventListener\("submit", handleSubmitGuard, true\)/);
  assert.match(dp, /isUnambiguousTypedDateTime/);
  assert.match(dp, /required=\{required\}/);
  assert.doesNotMatch(dp, /validityInputRef|ng-date-validity/);
  assert.match(dp, /isComposing/);
  assert.match(dp, /forwardRef<HTMLInputElement/);
  assert.match(dp, /setValidity\("Fecha inválida"\)/);
  assert.match(dp, /setCustomValidity\(message\)/);
  assert.doesNotMatch(dp, /return \{ ymd, year: 2026/);

  assert.match(tp, /forwardRef<HTMLInputElement/);
  assert.match(tp, /hidePopover\(true\)/);
  assert.match(tp, /pickedPeriodRef/);
  assert.match(tp, /isUnambiguousTypedTime/);
  assert.doesNotMatch(tp, /parsedRef/);
  assert.match(tp, /formattedValueRef/);
  assert.match(tp, /handleReset/);
  assert.match(tp, /addEventListener\("submit", handleSubmitGuard, true\)/);
  assert.match(tp, /required=\{required\}/);
  assert.doesNotMatch(tp, /validityInputRef|ng-date-validity/);
  assert.match(tp, /isComposing/);
  assert.match(tp, /dataset\.pendingCommit/);
  assert.match(tp, /hadPending/);
  assert.match(tp, /pickedHourRef\.current = false/);
  assert.match(tp, /pickedMinuteRef\.current = false/);
  assert.match(tp, /pickedPeriodRef\.current = false/);
  assert.match(tp, /setCustomValidity\("Hora inválida"\)/);
  assert.match(tp, /commitTyped\(typedText\)/);
  assert.match(tp, /reportValidity\(\)/);
  assert.match(tp, /invalid === true \|\| invalid === "true"/);

  assert.match(dp, /invalid === true \|\| invalid === "true"/);
  assert.match(dp, /formatCivilToTypedDate\(value, mode, hourFormat\)/);

  assert.match(cb, /const invalid = ariaInvalid \?\? \(nativeInvalid \? true : undefined\)/);
  assert.match(cb, /aria-invalid=\{invalid\}/);
  assert.match(cb, /skipFocusOpenRef/);
  assert.match(cb, /keyCode === 229/);
  assert.match(cb, /scrollIntoView/);
  assert.match(cb, /onBlur=\{/);
  assert.match(cb, /onClick=\{\(\) => \{\s*if \(!disabled && !open\) openList\(\);/);
  assert.match(cb, /setActiveIndex\(findNextEnabledIndex\(filterComboboxOptions\(options, nextQuery\), 0, 1\)\);/);
  assert.match(cb, /aria-labelledby=/);
  assert.match(cb, /required=\{required\}/);
  assert.doesNotMatch(cb, /validityInputRef|ng-date-validity/);
  assert.match(cb, /onClick=\{\(\) => selectOption\(opt\)\}/);

  assert.match(modal, /event\.key !== "Enter"/);
  assert.match(modal, /pushOpenDialog/);
  assert.match(modal, /popOpenDialog/);
  assert.match(modal, /getTopOpenDialog/);
  assert.match(modal, /button:not\(\[type\]\)/);
  assert.match(modal, /el\.form === form/);
  assert.match(modal, /invalidPicker\.reportValidity\(\)/);
  assert.match(modal, /input\.ng-date-input:not\(:disabled\)/);
  assert.match(modal, /pendingPicker\.setCustomValidity/);
  assert.match(modal, /pendingPicker\.reportValidity\(\)/);
  assert.match(modal, /if \(effectiveClosedBy === "none"\) return;/);
  assert.match(modal, /!returnTarget\.closest\("dialog:not\(\[open\]\)"\)/);
  assert.match(modal, /if \(event\.currentTarget\.open\) return;/);
  assert.match(modal, /form\.requestSubmit\(submitBtn\)/);
  assert.match(modal, /topmostDialog\.contains\(returnTarget\)/);

  assert.doesNotMatch(toast, /MutationObserver/);
  assert.doesNotMatch(toast, /setInterval/);
  assert.doesNotMatch(toast, /hasBlockingLayer/);
  assert.match(toast, /createPortal/);
  assert.match(toast, /hoveredRef/);
  assert.match(toast, /const restoreTarget = remaining\.length === 0 \? priorFocusRef\.current : null/);
  assert.match(toast, /if \(!el\.matches\(":popover-open"\)\)/);
  assert.match(toast, /setTimeout/);
  assert.doesNotMatch(toast, /popoverTarget/);

  assert.match(primitivesCss, /\.ng-date-hybrid > \.ng-date-input::placeholder\s*\{[^}]*var\(--color-text-tertiary\)/);
  assert.doesNotMatch(primitivesCss, /\.ng-date-validity|\.ng-date-value|\.ng-date-placeholder/);
  assert.match(controlsCss, /:not\(\.ng-date-input\)/);
  assert.doesNotMatch(controlsCss, /\.ng-date-trigger|\.ng-date-validity/);
  assert.match(settingsCss, /\.ng-toast-region\s*\{[^}]*position:\s*fixed/);
  assert.doesNotMatch(responsiveCss, /\.ng-date-trigger|\.ng-date-validity/);
  assert.match(responsiveCss, /\.ng-date-hybrid > \.ng-date-input/);
  assert.match(responsiveCss, /max-block-size:\s*calc\(100dvh - 32px\)/);
  assert.match(responsiveCss, /\.ng-combobox-option/);
  assert.match(responsiveCss, /\.ng-date-cal-btn/);
  assert.match(shellCss, /\.shell-popover-menu:popover-open\s*\{\s*display:\s*grid;/);
  assert.match(shellCss, /margin-block:\s*6px;/);
  assert.match(shellCss, /@supports \(position-area: block-end\)/);
  assert.match(shellCss, /@supports not \(position-area: block-end\)/);
  assert.match(wizard, /checkDateInput\(birthDateRef\)/);
  assert.match(wizard, /checkDateInput\(validFromRef\)/);
  assert.match(wizard, /checkDateInput\(validUntilRef\)/);
  const paginationIdx = chargesTab.indexOf("billing-pagination");
  assert.ok(paginationIdx > chargesTab.indexOf("filteredCharges.map"), "ChargesTab debe renderizar paginación fuera del bloque vacío");
});

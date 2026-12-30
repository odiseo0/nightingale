import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shouldTriggerShortcut } from "../../src/shared/ui/useKeyboardShortcuts.ts";
import {
  buildPaletteQuickActions,
  filterQuickActions,
  nextSearchIndex,
} from "../../src/features/search/patient-search.ts";

function makeEvent(overrides = {}) {
  return {
    key: "",
    keyCode: 0,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    defaultPrevented: false,
    target: { tagName: "DIV", isContentEditable: false },
    ...overrides,
  };
}

test("T11: shouldTriggerShortcut protege IME, inputs, diálogos y admite '/' en teclado español", () => {
  // Spanish/LatAm Shift+7 -> "/"
  assert.equal(
    shouldTriggerShortcut(makeEvent({ key: "/", shiftKey: true }), { key: "/" }, false),
    true,
  );
  assert.equal(
    shouldTriggerShortcut(makeEvent({ key: "/", shiftKey: false }), { key: "/" }, false),
    true,
  );
  // Plain letter shortcuts reject Shift and modifiers
  assert.equal(shouldTriggerShortcut(makeEvent({ key: "t" }), { key: "t" }, false), true);
  assert.equal(
    shouldTriggerShortcut(makeEvent({ key: "T", shiftKey: true }), { key: "t" }, false),
    false,
  );
  assert.equal(
    shouldTriggerShortcut(makeEvent({ key: "n", ctrlKey: true }), { key: "n" }, false),
    false,
  );
  // Alt navigation
  assert.equal(
    shouldTriggerShortcut(
      makeEvent({ key: "ArrowLeft", altKey: true }),
      { key: "ArrowLeft", alt: true },
      false,
    ),
    true,
  );
  assert.equal(
    shouldTriggerShortcut(
      makeEvent({ key: "ArrowRight", altKey: true, ctrlKey: true }),
      { key: "ArrowRight", alt: true },
      false,
    ),
    false,
  );
  // IME & defaultPrevented guards
  assert.equal(
    shouldTriggerShortcut(makeEvent({ key: "/", isComposing: true }), { key: "/" }, false),
    false,
  );
  assert.equal(
    shouldTriggerShortcut(makeEvent({ key: "/", keyCode: 229 }), { key: "/" }, false),
    false,
  );
  assert.equal(
    shouldTriggerShortcut(makeEvent({ key: "/", defaultPrevented: true }), { key: "/" }, false),
    false,
  );
  // Editable targets blocked unless allowInInputs
  assert.equal(
    shouldTriggerShortcut(
      makeEvent({ key: "/", target: { tagName: "INPUT" } }),
      { key: "/" },
      false,
    ),
    false,
  );
  assert.equal(
    shouldTriggerShortcut(
      makeEvent({ key: "s", ctrlKey: true, target: { tagName: "TEXTAREA" } }),
      { key: "s", ctrlOrMeta: true, allowInInputs: true, allowInDialog: false },
      false,
    ),
    true,
  );
  assert.equal(
    shouldTriggerShortcut(
      makeEvent({ key: "s", metaKey: true, target: { tagName: "INPUT" } }),
      { key: "s", ctrlOrMeta: true, allowInInputs: true, allowInDialog: false },
      true,
    ),
    false,
  );
  assert.equal(
    shouldTriggerShortcut(
      makeEvent({ key: "/", target: { tagName: "DIV", isContentEditable: true } }),
      { key: "/" },
      false,
    ),
    false,
  );
  assert.equal(
    shouldTriggerShortcut(
      makeEvent({ key: "/", target: { tagName: "DIV", getAttribute: () => "combobox" } }),
      { key: "/" },
      false,
    ),
    false,
  );
  assert.equal(
    shouldTriggerShortcut(
      makeEvent({ key: "/", target: { tagName: "OPTION" } }),
      { key: "/" },
      false,
    ),
    false,
  );
  assert.equal(
    shouldTriggerShortcut(
      makeEvent({
        key: "/",
        target: {
          tagName: "SPAN",
          closest: (sel) => (sel.includes("select") ? {} : null),
        },
      }),
      { key: "/" },
      false,
    ),
    false,
  );
});

test("T11: CommandPalette filtra acciones administrativas sin acentos y respeta permisos", () => {
  const limited = buildPaletteQuickActions({
    canCreate: false,
    canReadBilling: false,
    canReadInventory: false,
  });
  assert.equal(limited.some((a) => a.to === "/facturacion"), false);
  assert.equal(limited.some((a) => a.to === "/inventario"), false);
  assert.equal(limited.some((a) => a.to === "/cita/nueva"), false);

  const full = buildPaletteQuickActions({
    canCreate: true,
    canReadBilling: true,
    canReadInventory: true,
  });
  assert.equal(full.some((a) => a.to === "/facturacion"), true);
  assert.equal(full.some((a) => a.to === "/inventario"), true);
  assert.equal(full.some((a) => a.to === "/pacientes?registrar=1"), true);
  assert.equal(full.some((a) => /clinica/.test(a.to)), false);

  assert.deepEqual(
    filterQuickActions(full, "facturacion").map((a) => a.id),
    ["go-billing"],
  );
  assert.deepEqual(
    filterQuickActions(full, "configuración").map((a) => a.id),
    ["go-settings"],
  );
  assert.equal(nextSearchIndex(-1, 4, "ArrowDown"), 0);
  assert.equal(nextSearchIndex(0, 4, "ArrowUp"), -1);
});

test("T11: CommandPalette usa listPatientsDirectory sin N+1, aísla recents por usuario/cuenta y cablea los 8 módulos", () => {
  const palette = readFileSync("src/features/search/CommandPalette.tsx", "utf8");
  const hooks = readFileSync("src/shared/ui/useKeyboardShortcuts.ts", "utf8");
  const controlsCss = readFileSync("src/styles/controls.css", "utf8");
  const clinicalEditor = readFileSync("src/features/clinical/ClinicalEditorPage.tsx", "utf8");
  const patientEditor = readFileSync("src/features/patients/PatientEditorPage.tsx", "utf8");
  const chargesTab = readFileSync("src/features/billing/ChargesTab.tsx", "utf8");

  assert.match(palette, /listPatientsDirectory/);
  assert.doesNotMatch(palette, /listPatientContacts/);
  assert.doesNotMatch(palette, /clinical/i);
  assert.doesNotMatch(palette, /role="option"/);
  assert.match(palette, /nightingale:palette:recents:/);
  assert.match(palette, /\$\{RECENTS_PREFIX\}\$\{userId\}:\$\{accountId\}/);
  assert.match(palette, /\.to\.startsWith\("\/paciente\/"\)/);
  assert.match(palette, /\/pacientes\?registrar=1&nombre=/);
  assert.match(palette, /is-active/);
  assert.match(palette, /data-active=/);
  assert.match(palette, /trimmedQuery && state === "loading"/);
  assert.match(palette, /inputRef\.current\?\.focus/);
  assert.match(controlsCss, /\.palette-item\.is-active:not\(\.btn--primary\)\s*\{[^}]*var\(--color-accent\)/);
  assert.match(controlsCss, /\.palette-item\.btn--primary\.is-active\s*\{[^}]*var\(--color-accent-hover\)/);
  assert.doesNotMatch(controlsCss, /var\(--color-primary\)/);
  assert.match(hooks, /\.phone-links:not\(\[hidden\]\)/);
  assert.match(hooks, /\[role="menu"\], :popover-open:not\(\.ng-toast-stack\)/);
  assert.match(clinicalEditor, /!isLockedReadOnly && dirty && status !== "saving"/);
  assert.match(clinicalEditor, /enabled:\s*isSupportedSection && !loading/);
  assert.match(patientEditor, /if \(!dirtyRef\.current \|\| saving \|\| statusConfirm\) return;/);
  assert.match(patientEditor, /enabled:\s*phase === "ready"/);
  assert.match(chargesTab, /!patientId/);

  const wiredFiles = [
    "src/features/patients/PatientsPage.tsx",
    "src/features/inventory/InventoryPage.tsx",
    "src/features/vademecum/VademecumPage.tsx",
    "src/features/billing/ChargesTab.tsx",
    "src/features/services/ServicesPage.tsx",
    "src/features/appointments/AgendaPage.tsx",
    "src/features/clinical/ClinicalEditorPage.tsx",
    "src/features/patients/PatientEditorPage.tsx",
  ];
  for (const file of wiredFiles) {
    const src = readFileSync(file, "utf8");
    assert.match(src, /useKeyboardShortcuts/, `Falta useKeyboardShortcuts en ${file}`);
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readAppCss } from "./_css.mjs";
import {
  formatTime,
  formatTimeEnd,
  getDisplayHourFormat,
  setDisplayHourFormat,
} from "../../src/features/appointments/presentation.ts";

test("hourFormat preference switches time formatting between 24h and 12h and restores cleanly", () => {
  const prev = getDisplayHourFormat();
  try {
    setDisplayHourFormat("24");
    assert.equal(formatTime("UTC", "2026-12-06T14:30:00Z"), "14:30");
    assert.equal(formatTimeEnd("UTC", "2026-12-07T00:00:00Z"), "24:00");

    setDisplayHourFormat("12");
    const formatted12 = formatTime("UTC", "2026-12-06T14:30:00Z");
    assert.match(formatted12, /2:30/);
    assert.notEqual(formatTimeEnd("UTC", "2026-12-07T00:00:00Z"), "24:00");
  } finally {
    setDisplayHourFormat(prev);
  }
});

test("all 9 settings routes exist and App.css keeps zero pure white", () => {
  const appTsx = readFileSync("src/App.tsx", "utf8");
  for (const route of [
    "cuenta",
    "servicios",
    "horarios",
    "comunicaciones",
    "permisos-clinicos",
    "dispositivos",
    "plantillas",
    "exportacion",
    "auditoria",
    "suscripcion",
  ]) {
    assert.match(appTsx, new RegExp(`path:\\s*"${route}"`));
  }
  const css = readAppCss();
  assert.doesNotMatch(css, /#fff(?:fff)?\b/i);
  assert.match(css, /transition-behavior:\s*allow-discrete/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});

test("toast store caps at 3 items, ignores empty messages, and dismisses cleanly", async () => {
  const {
    clearToasts,
    dismissToast,
    getToasts,
    showToast,
  } = await import("../../src/shared/ui/toast.ts");

  clearToasts();
  assert.equal(showToast("   "), "");
  assert.equal(getToasts().length, 0);

  const id1 = showToast("Uno");
  const id2 = showToast("Dos", { tone: "info" });
  const id3 = showToast("Tres", { tone: "error" });
  const id4 = showToast("Cuatro");
  assert.deepEqual(
    getToasts().map((item) => item.message),
    ["Dos", "Tres", "Cuatro"],
  );
  assert.notEqual(id1, id4);
  assert.equal(getToasts()[0].id, id2);
  assert.equal(getToasts()[1].id, id3);

  dismissToast(id2);
  assert.deepEqual(
    getToasts().map((item) => item.message),
    ["Tres", "Cuatro"],
  );
  clearToasts();
  assert.equal(getToasts().length, 0);
});

test("AccountSettingsPage uses toast notifications instead of the old top refresh banner", () => {
  const settingsTsx = readFileSync("src/features/settings/AccountSettingsPage.tsx", "utf8");
  const toastHostTsx = readFileSync("src/components/primitives/ToastHost.tsx", "utf8");
  assert.match(settingsTsx, /showToast\(/);
  assert.match(settingsTsx, /syncNow\(/);
  assert.doesNotMatch(settingsTsx, /La vista no se actualizó/);
  assert.doesNotMatch(settingsTsx, /Recargar datos del servidor/);
  assert.match(toastHostTsx, /popover="manual"/);
  assert.match(toastHostTsx, /role="region"/);
  assert.match(toastHostTsx, /ariaNotify/);
});

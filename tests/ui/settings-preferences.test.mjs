import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

test("all 7 settings routes exist and App.css keeps zero pure white", () => {
  const appTsx = readFileSync("src/App.tsx", "utf8");
  for (const route of [
    "cuenta",
    "servicios",
    "horarios",
    "comunicaciones",
    "permisos-clinicos",
    "dispositivos",
    "plantillas",
  ]) {
    assert.match(appTsx, new RegExp(`path:\\s*"${route}"`));
  }
  const css = readFileSync("src/App.css", "utf8");
  assert.doesNotMatch(css, /#fff(?:fff)?\b/i);
});

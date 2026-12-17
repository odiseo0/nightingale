import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  computeEndClock,
  patientIdentityLine,
  pickInitialOffer,
  resolveSlotForClock,
  suggestedStartClocks,
} from "../../src/features/appointments/booking-helpers.ts";
import {
  computeAppointmentActions,
  extractActiveAllergies,
  extractEncounterPreparation,
} from "../../src/features/appointments/appointment-helpers.ts";

test("booking-helpers: suggestedStartClocks expands 15-min slots and caps at 6", () => {
  const intervals = [
    { startsAt: "2026-12-10T12:00:00.000Z", endsAt: "2026-12-10T16:00:00.000Z" },
  ];
  const clocks = suggestedStartClocks("America/Caracas", "2026-12-10", intervals, 30);
  assert.equal(clocks.length, 6);
  assert.equal(clocks[0], "08:00");
  assert.equal(clocks[5], "11:30");

  const withoutCurrent = suggestedStartClocks(
    "America/Caracas",
    "2026-12-10",
    [{ startsAt: "2026-12-10T12:00:00.000Z", endsAt: "2026-12-10T13:00:00.000Z" }],
    30,
    "08:00",
  );
  assert.deepEqual(withoutCurrent, ["08:15", "08:30"]);
});

test("booking-helpers: resolveSlotForClock anchors UTC ISO inside Rust interval", () => {
  const intervals = [
    { startsAt: "2026-12-10T12:00:00.000Z", endsAt: "2026-12-10T14:00:00.000Z" },
  ];
  const slot = resolveSlotForClock("America/Caracas", "2026-12-10", intervals, "08:30", 45);
  assert.deepEqual(slot, {
    startsAt: "2026-12-10T12:30:00.000Z",
    endsAt: "2026-12-10T13:15:00.000Z",
  });

  const outOfBounds = resolveSlotForClock("America/Caracas", "2026-12-10", intervals, "09:30", 45);
  assert.equal(outOfBounds, null);
});

test("booking-helpers: pickInitialOffer, computeEndClock, patientIdentityLine", () => {
  const offers = [
    {
      professionalId: "p1",
      serviceId: "s1",
      name: "Control largo",
      defaultDurationMinutes: 60,
      durationMinutesOverride: null,
      effectiveDurationMinutes: 60,
      serviceStatus: "active",
      status: "active",
      version: 1,
      serviceVersion: 1,
    },
    {
      professionalId: "p1",
      serviceId: "s2",
      name: "Control breve",
      defaultDurationMinutes: 30,
      durationMinutesOverride: null,
      effectiveDurationMinutes: 30,
      serviceStatus: "active",
      status: "active",
      version: 1,
      serviceVersion: 1,
    },
  ];
  assert.equal(pickInitialOffer(offers, "09:00", "09:30")?.serviceId, "s2");
  assert.equal(pickInitialOffer(offers)?.serviceId, "s1");

  assert.equal(computeEndClock("09:15", 45), "10:00");
  assert.equal(computeEndClock("23:45", 30), "");

  assert.equal(patientIdentityLine({ birthDate: "1992-05-04" }, "V-12345678"), "Documento · …5678");
  assert.equal(patientIdentityLine({ birthDate: "2020-05-04" }, null), "Nacimiento · 04/05/2020");
});

test("appointment-helpers: extractActiveAllergies filters refuted, inactive, and entered-in-error", () => {
  const rows = [
    {
      accepted: {
        version: 1,
        state: {
          allergyId: "a1",
          substance: "Penicilina",
          clinicalStatus: "active",
          verificationStatus: "confirmed",
          recordStatus: "valid",
        },
      },
      provisional: null,
      operations: [],
    },
    {
      accepted: {
        version: 1,
        state: {
          allergyId: "a2",
          substance: "Látex",
          clinicalStatus: "active",
          verificationStatus: "unconfirmed",
          recordStatus: "valid",
        },
      },
      provisional: null,
      operations: [],
    },
    {
      accepted: {
        version: 1,
        state: {
          allergyId: "a3",
          substance: "Polen",
          clinicalStatus: "active",
          verificationStatus: "refuted",
          recordStatus: "valid",
        },
      },
      provisional: null,
      operations: [],
    },
    {
      accepted: {
        version: 1,
        state: {
          allergyId: "a4",
          substance: "Error",
          clinicalStatus: "active",
          verificationStatus: "confirmed",
          recordStatus: "entered-in-error",
        },
      },
      provisional: null,
      operations: [],
    },
  ];

  assert.deepEqual(extractActiveAllergies(rows), [
    { id: "a1", substance: "Penicilina", confirmed: true },
    { id: "a2", substance: "Látex", confirmed: false },
  ]);
});

test("appointment-helpers: extractEncounterPreparation detects linked and latest prior encounter", () => {
  const rows = [
    {
      accepted: {
        version: 1,
        state: {
          encounterId: "e1",
          appointmentId: "apt-old-1",
          occurredAt: "2026-11-01T14:00:00.000Z",
          endedAt: "2026-11-01T14:30:00.000Z",
          reason: "Control general",
          recordStatus: "valid",
        },
      },
      provisional: null,
      operations: [],
    },
    {
      accepted: {
        version: 1,
        state: {
          encounterId: "e2",
          appointmentId: "apt-old-2",
          occurredAt: "2026-12-01T14:00:00.000Z",
          endedAt: "2026-12-01T14:30:00.000Z",
          reason: "Seguimiento",
          recordStatus: "valid",
        },
      },
      provisional: null,
      operations: [],
    },
    {
      accepted: {
        version: 1,
        state: {
          encounterId: "e3",
          appointmentId: "apt-current",
          occurredAt: "2026-12-10T14:00:00.000Z",
          endedAt: "2026-12-10T14:30:00.000Z",
          reason: "Actual",
          recordStatus: "valid",
        },
      },
      provisional: null,
      operations: [],
    },
  ];

  const prep = extractEncounterPreparation(rows, "apt-current", "2026-12-10T14:00:00.000Z");
  assert.equal(prep.hasLinkedEncounter, true);
  assert.deepEqual(prep.previousEncounter, { date: "2026-12-01", summary: "Seguimiento" });
});

test("appointment-helpers: computeAppointmentActions enforces time, grace, and clinical independence", () => {
  const start = Date.parse("2026-12-10T14:00:00.000Z");

  // Scheduled before start: primary is Confirmar cita, cannot attend or mark no-show
  const beforeStart = computeAppointmentActions({
    status: "scheduled",
    startsAt: "2026-12-10T14:00:00.000Z",
    noShowGraceMinutes: 15,
    nowMs: start - 60_000,
    canReadEncounters: true,
    canWriteEncounters: true,
    hasLinkedEncounter: false,
  });
  assert.equal(beforeStart.primaryAdmin, "confirm");
  assert.equal(beforeStart.clinicalAction, "record");
  assert.deepEqual(beforeStart.secondaryActions, ["reschedule", "cancel"]);

  // Confirmed after start + 20m grace (grace = 15m): primary is Marcar como atendida, no_show allowed
  const afterGrace = computeAppointmentActions({
    status: "confirmed",
    startsAt: "2026-12-10T14:00:00.000Z",
    noShowGraceMinutes: 15,
    nowMs: start + 20 * 60_000,
    canReadEncounters: true,
    canWriteEncounters: false,
    hasLinkedEncounter: true,
  });
  assert.equal(afterGrace.primaryAdmin, "attend");
  assert.equal(afterGrace.clinicalAction, "view");
  assert.deepEqual(afterGrace.secondaryActions, ["reschedule", "no_show", "cancel"]);

  // Cancelled: terminal, no admin or clinical actions
  const cancelled = computeAppointmentActions({
    status: "cancelled",
    startsAt: "2026-12-10T14:00:00.000Z",
    noShowGraceMinutes: 15,
    nowMs: start + 20 * 60_000,
    canReadEncounters: true,
    canWriteEncounters: true,
    hasLinkedEncounter: false,
  });
  assert.equal(cancelled.primaryAdmin, null);
  assert.equal(cancelled.clinicalAction, null);
  assert.deepEqual(cancelled.secondaryActions, []);
});

test("DESIGN.md / MWG guards: App.css has no pure white and AppointmentDetail keeps silent sync", () => {
  const css = readFileSync("src/App.css", "utf8");
  assert.equal(/#fff\b|#ffffff\b/i.test(css), false, "No pure white allowed in App.css");

  const detail = readFileSync("src/features/appointments/AppointmentDetail.tsx", "utf8");
  assert.equal(detail.includes("badge--local"), false);
  assert.equal(detail.includes("needsReviewOf(row)"), true);
});

test("UI/UX upgrades: custom TimePicker, non-resizable booking textarea, fixed-footer paginated templates modal, and inline patient registration", () => {
  const walkTsx = (dir) => {
    const out = [];
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) out.push(...walkTsx(full));
      else if (full.endsWith(".tsx") || full.endsWith(".ts")) out.push(full);
    }
    return out;
  };
  for (const file of walkTsx("src")) {
    const src = readFileSync(file, "utf8");
    assert.doesNotMatch(src, /type="time"/, `Native time input remains in ${file}`);
  }

  const timePicker = readFileSync("src/components/primitives/TimePicker.tsx", "utf8");
  assert.match(timePicker, /popover="auto"/);
  assert.match(timePicker, /formatDisplayTime24or12/);

  const css = readFileSync("src/App.css", "utf8");
  assert.doesNotMatch(css, /resize:\s*vertical/);
  assert.match(css, /\.booking-reason\s*\{[^}]*resize:\s*none;/);

  const templatesModal = readFileSync("src/features/inventory/InventoryTemplatesModal.tsx", "utf8");
  assert.match(templatesModal, /footer=\{/);
  assert.match(templatesModal, /PAGE_SIZE/);

  const bookingForm = readFileSync("src/features/appointments/BookingForm.tsx", "utf8");
  assert.match(bookingForm, /InlinePatientRegisterForm/);
  assert.doesNotMatch(bookingForm, /\/pacientes\/nueva/);
});

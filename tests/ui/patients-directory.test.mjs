import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readAppCss } from "./_css.mjs";
import {
  buildAgendaReturnState,
  formatPatientPhone,
  pagerChoices,
  partitionPatientAppointments,
  patientResultLabel,
} from "../../src/features/patients/directory-helpers.ts";

test("directory-helpers: patientResultLabel formats counts accurately", () => {
  assert.equal(patientResultLabel(0, 0, 0), "0 pacientes");
  assert.equal(patientResultLabel(1, 1, 0), "1 paciente");
  assert.equal(patientResultLabel(5, 5, 0), "5 pacientes");
  assert.equal(patientResultLabel(8, 24, 8), "9–16 de 24 pacientes");
});

test("directory-helpers: pagerChoices handles short and long page counts", () => {
  assert.deepEqual(pagerChoices(1, 1), []);
  assert.deepEqual(pagerChoices(2, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(pagerChoices(5, 10), [1, "gap", 4, 5, 6, "gap", 10]);
  assert.deepEqual(pagerChoices(1, 10), [1, 2, "gap", 10]);
});

test("directory-helpers: partitionPatientAppointments separates upcoming, latestCompleted, and history", () => {
  const mk = (id, startsAt, status) => ({
    accepted: {
      version: 1,
      state: {
        appointmentId: id,
        patientId: "pat-1",
        professionalId: "prof-1",
        serviceId: "srv-1",
        responsibleContactId: null,
        startsAt,
        endsAt: startsAt,
        status,
        confirmedAt: null,
        serviceName: "Control",
        offeredDurationMinutes: 30,
        professionalName: "Dra. Demo",
        locationName: "Consultorio",
        locationAddress: "Av. 1",
        locationCountry: "VE",
        locationState: "Miranda",
        locationCity: "Caracas",
        timeZone: "America/Caracas",
      },
    },
    provisional: null,
    operations: [],
  });

  const rows = [
    mk("a-past", "2026-12-01T14:00:00.000Z", "completed"),
    mk("a-cancelled-today", "2026-12-06T12:00:00.000Z", "cancelled"),
    mk("a-next-2", "2026-12-08T14:00:00.000Z", "scheduled"),
    mk("a-next-1", "2026-12-07T14:00:00.000Z", "confirmed"),
  ];

  const result = partitionPatientAppointments(rows, "America/Caracas", "2026-12-06");
  assert.equal(result.nextUpcoming?.appointmentId, "a-next-1");
  assert.deepEqual(
    result.followingUpcoming.map((v) => v.appointmentId),
    ["a-next-2"],
  );
  assert.equal(result.latestCompleted?.appointmentId, "a-past");
  assert.deepEqual(
    result.history.map((v) => v.appointmentId),
    ["a-cancelled-today", "a-past"],
  );
});

test("directory-helpers: formatPatientPhone and buildAgendaReturnState", () => {
  assert.equal(formatPatientPhone({ phoneCode: "+58", phone: "4121234567" }), "+58 4121234567");
  assert.equal(formatPatientPhone({ phoneCode: "+58", phone: "" }), "");

  const target = buildAgendaReturnState("America/Caracas", {
    appointmentId: "apt-9",
    startsAt: "2026-12-10T13:00:00.000Z",
  });
  assert.deepEqual(target, {
    civil: "2026-12-10",
    selectedId: "apt-9",
    view: "day",
  });
});

test("C06 guards: PatientRecordPage gates Registro clínico tab and App.css stays clean", () => {
  const recordSource = readFileSync("src/features/patients/PatientRecordPage.tsx", "utf8");
  assert.equal(recordSource.includes("getClinicalAccess()"), true);
  assert.equal(recordSource.includes("canReadClinical &&"), true);

  const css = readAppCss();
  assert.equal(/#fff\b|#ffffff\b/i.test(css), false);
});

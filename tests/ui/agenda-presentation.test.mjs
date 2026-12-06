import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  formatAddressLine,
  formatTimeEnd,
  historyActionLabel,
  showsProfessionalColumn,
} from "../../src/features/appointments/presentation.ts";
import {
  blocksForDay,
  buildDailyTimeline,
  collectAllPages,
  isoWeekdayOf,
  mondayOfWeek,
  monthGridDays,
  shiftMonth,
  weekDays,
  windowsForDay,
} from "../../src/features/appointments/schedule-view.ts";

test("Profesional se oculta solo para el dueño con un único profesional", () => {
  assert.equal(showsProfessionalColumn("owner", 1), false);
  assert.equal(showsProfessionalColumn("owner", 0), false);
  assert.equal(showsProfessionalColumn("owner", 2), true);
  assert.equal(showsProfessionalColumn("assistant", 1), true);
  assert.equal(showsProfessionalColumn("assistant", 2), true);
  assert.equal(showsProfessionalColumn(null, 1), true);
});

test("El fin de intervalo a medianoche se presenta como 24:00", () => {
  assert.equal(formatTimeEnd("UTC", "2026-11-10T00:00:00Z"), "24:00");
  assert.equal(formatTimeEnd("UTC", "2026-11-10T14:30:00Z"), "14:30");
});

test("La dirección de lectura termina en ciudad y estado, sin país", () => {
  assert.equal(
    formatAddressLine({ address: "Calle 5, Edificio Médico", city: "Barquisimeto", state: "Lara", }),
    "Calle 5, Edificio Médico, Barquisimeto, Lara",
  );
  assert.equal(formatAddressLine({ address: "", city: "Barquisimeto", state: "Lara" }), "Barquisimeto, Lara");
  assert.equal(formatAddressLine({ address: null, city: null, state: null }), "");
  assert.equal(formatAddressLine({ address: "Av. 20", city: null, state: "Lara" }), "Av. 20, Lara");
});

test("La actividad de historia se traduce a acciones comprensibles", () => {
  assert.equal(historyActionLabel.created, "Cita creada");
  assert.equal(historyActionLabel.rescheduled, "Cita reprogramada");
  assert.equal(historyActionLabel.no_show, "Ausencia registrada");
});

test("shiftMonth, weekDays y monthGridDays manejan límites de mes y año", () => {
  assert.equal(shiftMonth("2026-01-31", 1), "2026-02-28");
  assert.equal(shiftMonth("2028-01-31", 1), "2028-02-29");
  assert.equal(shiftMonth("2026-12-15", 1), "2027-01-15");
  assert.equal(shiftMonth("2026-01-10", -1), "2025-12-10");

  assert.equal(isoWeekdayOf("America/Caracas", "2026-11-26"), 4);
  assert.equal(mondayOfWeek("America/Caracas", "2026-11-26"), "2026-11-23");
  assert.equal(weekDays("America/Caracas", "2026-11-26").length, 7);

  const feb2026 = monthGridDays("UTC", "2026-02-15");
  assert.equal(feb2026.monthKey, "2026-02");
  assert.equal(feb2026.days[0], "2026-01-26");
  assert.equal(feb2026.days[feb2026.days.length - 1], "2026-03-01");
  assert.equal(feb2026.days.length % 7, 0);
});

test("windowsForDay y blocksForDay aplican reglas, excepciones y visibilidad de bloqueos", () => {
  const rules = [
    {
      accepted: {
        version: 1,
        state: {
          ruleId: "r1",
          professionalId: "prof-1",
          isoWeekday: 4,
          localStartMinute: 9 * 60,
          localEndMinute: 12 * 60,
          validFrom: "2026-01-01",
          validUntil: null,
          status: "active",
        },
      },
      provisional: null,
      operations: [],
    },
    {
      accepted: {
        version: 1,
        state: {
          ruleId: "r2",
          professionalId: "prof-1",
          isoWeekday: 4,
          localStartMinute: 14 * 60,
          localEndMinute: 17 * 60,
          validFrom: "2026-01-01",
          validUntil: null,
          status: "active",
        },
      },
      provisional: null,
      operations: [],
    },
  ];

  const base = windowsForDay("UTC", "2026-11-26", rules, []);
  assert.deepEqual(base.windows, [
    { startMin: 540, endMin: 720 },
    { startMin: 840, endMin: 1020 },
  ]);
  assert.equal(base.closedByException, false);

  const closed = windowsForDay("UTC", "2026-11-26", rules, [
    {
      accepted: {
        version: 1,
        state: {
          exceptionId: "e1",
          professionalId: "prof-1",
          localDate: "2026-11-26",
          kind: "closed",
          localStartMinute: null,
          localEndMinute: null,
          status: "active",
        },
      },
      provisional: null,
      operations: [],
    },
  ]);
  assert.deepEqual(closed.windows, []);
  assert.equal(closed.closedByException, true);

  const blocks = [
    {
      accepted: {
        version: 1,
        state: {
          blockId: "b1",
          professionalId: "prof-1",
          blockAccountId: null,
          startsAt: "2026-11-26T16:00:00Z",
          endsAt: "2026-11-26T16:30:00Z",
          reasonCode: "vacation",
          status: "active",
        },
      },
      provisional: null,
      operations: [],
    },
  ];
  assert.equal(blocksForDay("UTC", "2026-11-26", blocks, undefined, "owner")[0]?.label, "Vacaciones");
  assert.equal(blocksForDay("UTC", "2026-11-26", blocks, undefined, "assistant")[0]?.label, "Bloqueo de agenda");
});

test("buildDailyTimeline ordena citas, huecos, pausas, bloqueos y separa estado de sincronización", () => {
  const rules = [
    {
      accepted: {
        version: 1,
        state: {
          ruleId: "r1",
          professionalId: "prof-1",
          isoWeekday: 4,
          localStartMinute: 9 * 60,
          localEndMinute: 12 * 60,
          validFrom: "2026-01-01",
          validUntil: null,
          status: "active",
        },
      },
      provisional: null,
      operations: [],
    },
    {
      accepted: {
        version: 1,
        state: {
          ruleId: "r2",
          professionalId: "prof-1",
          isoWeekday: 4,
          localStartMinute: 14 * 60,
          localEndMinute: 17 * 60,
          validFrom: "2026-01-01",
          validUntil: null,
          status: "active",
        },
      },
      provisional: null,
      operations: [],
    },
  ];

  const appointment = {
    accepted: {
      version: 1,
      state: {
        appointmentId: "a1",
        patientId: "p1",
        professionalId: "prof-1",
        serviceId: "s1",
        responsibleContactId: null,
        startsAt: "2026-11-26T09:00:00Z",
        endsAt: "2026-11-26T09:30:00Z",
        status: "confirmed",
        confirmedAt: "2026-11-25T10:00:00Z",
        serviceName: "Control",
        offeredDurationMinutes: 30,
        professionalName: "Dra. Elena",
        locationName: "Consulta",
        locationAddress: "",
        locationCountry: "VE",
        locationState: "DC",
        locationCity: "Caracas",
        timeZone: "UTC",
      },
    },
    provisional: {
      operationId: "op1",
      expectedVersion: 1,
      state: {
        appointmentId: "a1",
        patientId: "p1",
        professionalId: "prof-1",
        serviceId: "s1",
        responsibleContactId: null,
        startsAt: "2026-11-26T09:00:00Z",
        endsAt: "2026-11-26T09:30:00Z",
        status: "confirmed",
        confirmedAt: "2026-11-25T10:00:00Z",
        serviceName: "Control",
        offeredDurationMinutes: 30,
        professionalName: "Dra. Elena",
        locationName: "Consulta",
        locationAddress: "",
        locationCountry: "VE",
        locationState: "DC",
        locationCity: "Caracas",
        timeZone: "UTC",
      },
    },
    operations: [{ operationId: "op1", dependsOn: [], status: "conflict", error: null }],
  };

  const result = buildDailyTimeline({
    zone: "UTC",
    civil: "2026-11-26",
    appointments: [appointment],
    rules,
    exceptions: [],
    blocks: [],
    statusFilter: "active",
    minServiceDuration: 30,
    canBook: true,
    viewerRole: "owner",
  });

  assert.equal(result.emptyKind, null);
  assert.deepEqual(
    result.items.map((item) => item.kind),
    ["visit", "free", "break", "free"],
  );
  const visit = result.items[0];
  assert.equal(visit.kind, "visit");
  assert.equal(visit.needsReview, true);
  assert.equal(visit.localPending, false);
  assert.equal(visit.tone, "amber");

  const filteredEmpty = buildDailyTimeline({
    zone: "UTC",
    civil: "2026-11-26",
    appointments: [appointment],
    rules,
    exceptions: [],
    blocks: [],
    statusFilter: "cancelled",
    minServiceDuration: 30,
    canBook: true,
  });
  assert.equal(filteredEmpty.emptyKind, "filtered");

  const closedEmpty = buildDailyTimeline({
    zone: "UTC",
    civil: "2026-11-26",
    appointments: [],
    rules: [],
    exceptions: [],
    blocks: [],
    statusFilter: "active",
    minServiceDuration: 30,
    canBook: true,
  });
  assert.equal(closedEmpty.emptyKind, "closed");
});

test("collectAllPages reúne todas las páginas cuando total supera el tamaño de página", async () => {
  const result = await collectAllPages(async (page) => {
    if (page === 1) return { items: ["a", "b"], total: 3 };
    if (page === 2) return { items: ["c"], total: 3 };
    return { items: [], total: 3 };
  }, 2);
  assert.deepEqual(result, { items: ["a", "b", "c"], total: 3 });
});

test("La sincronización normal es silenciosa en Día, Semana y Mes, conservando Revisar horario", () => {
  const agenda = readFileSync("src/features/appointments/AgendaPage.tsx", "utf8");
  const daily = readFileSync("src/features/appointments/DailyTimeline.tsx", "utf8");
  const week = readFileSync("src/features/appointments/WeekPage.tsx", "utf8");
  const month = readFileSync("src/features/appointments/MonthPage.tsx", "utf8");

  for (const source of [daily, week, month]) {
    assert.doesNotMatch(source, /badge--local/);
    assert.doesNotMatch(source, /week-event--provisional/);
    assert.doesNotMatch(source, /month-appointment--provisional/);
    assert.doesNotMatch(source, /Guardada en este equipo/);
    assert.match(source, /Revisar horario/);
  }

  assert.match(agenda, /role="group" aria-label="Vista de agenda"/);
  assert.doesNotMatch(agenda, /role="tablist"|role="tab"/);
  assert.match(daily, /<ol className="timeline" role="list"/);
  assert.match(month, /<ul className="month-events" role="list"/);
});

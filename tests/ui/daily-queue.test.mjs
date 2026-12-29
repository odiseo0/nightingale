import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildDailyQueue,
  formatWaitMinutes,
  resolveAttendRoute,
  resolveConfirmationChip,
  resolveQueueBillingStatus,
} from "../../src/features/appointments/daily-queue-helpers.ts";
import { computeAppointmentActions } from "../../src/features/appointments/appointment-helpers.ts";
import { arrivalStatusLabel, historyActionLabel } from "../../src/features/appointments/presentation.ts";

function makeAppt(overrides = {}) {
  const state = {
    appointmentId: "019a1234-0000-7000-8000-000000000001",
    patientId: "019a1234-0000-7000-8000-000000000010",
    professionalId: "019a1234-0000-7000-8000-000000000020",
    serviceId: "019a1234-0000-7000-8000-000000000030",
    responsibleContactId: null,
    startsAt: "2026-12-29T13:00:00Z",
    endsAt: "2026-12-29T13:30:00Z",
    status: "confirmed",
    confirmedAt: "2026-12-28T13:00:00Z",
    arrivalStatus: "not_arrived",
    arrivedAt: null,
    consultationStartedAt: null,
    checkedOutAt: null,
    serviceName: "Consulta General",
    offeredDurationMinutes: 30,
    professionalName: "Dra. Demo",
    locationName: "Sede",
    locationAddress: "Av. 1",
    locationCountry: "VE",
    locationState: "Lara",
    locationCity: "Barquisimeto",
    timeZone: "America/Caracas",
    ...overrides,
  };
  return {
    accepted: { state, version: 1 },
    provisional: null,
    operations: [],
  };
}

function makeCharge(overrides = {}) {
  return {
    chargeId: "chg-1",
    patientId: "019a1234-0000-7000-8000-000000000010",
    appointmentId: "019a1234-0000-7000-8000-000000000001",
    encounterId: null,
    serviceId: "019a1234-0000-7000-8000-000000000030",
    description: "Consulta General",
    amount: "40.00",
    currency: "USD",
    priceSource: "base",
    status: "issued",
    balance: { paid: "40.00", outstanding: "0.00", state: "paid" },
    issuedAt: "2026-12-29T13:35:00Z",
    cancelledAt: null,
    createdAt: "2026-12-29T13:30:00Z",
    version: 1,
    ...overrides,
  };
}

test("daily-queue: buildDailyQueue sorts waiting longest-first, excludes cancelled/no_show, and computes counts", () => {
  const nowMs = Date.parse("2026-12-29T13:30:00Z");
  const rows = [
    makeAppt({ appointmentId: "a-cancelled", status: "cancelled" }),
    makeAppt({ appointmentId: "a-noshow", status: "no_show" }),
    makeAppt({ appointmentId: "a-not-arrived", arrivalStatus: "not_arrived", startsAt: "2026-12-29T14:00:00Z" }),
    makeAppt({ appointmentId: "a-wait-short", arrivalStatus: "waiting", arrivedAt: "2026-12-29T13:20:00Z" }),
    makeAppt({ appointmentId: "a-wait-long", arrivalStatus: "waiting", arrivedAt: "2026-12-29T13:05:00Z" }),
    makeAppt({
      appointmentId: "a-in",
      arrivalStatus: "in_consultation",
      arrivedAt: "2026-12-29T13:00:00Z",
      consultationStartedAt: "2026-12-29T13:18:00Z",
    }),
    makeAppt({
      appointmentId: "a-out",
      status: "completed",
      arrivalStatus: "checked_out",
      arrivedAt: "2026-12-29T12:40:00Z",
      consultationStartedAt: "2026-12-29T12:50:00Z",
      checkedOutAt: "2026-12-29T13:15:00Z",
    }),
  ];

  const all = buildDailyQueue(rows, nowMs, "all");
  assert.deepEqual(all.counts, {
    total: 5,
    notArrived: 1,
    waiting: 2,
    inConsultation: 1,
    checkedOut: 1,
  });
  assert.deepEqual(
    all.items.map((item) => item.state.appointmentId),
    ["a-wait-long", "a-wait-short", "a-in", "a-not-arrived", "a-out"],
  );
  assert.equal(all.items[0].waitingMinutes, 25);
  assert.equal(all.items[1].waitingMinutes, 10);
  assert.equal(all.items[2].consultationMinutes, 12);

  assert.equal(formatWaitMinutes(0), "< 1 min");
  assert.equal(formatWaitMinutes(12), "12 min");
  assert.equal(formatWaitMinutes(65), "1 h 05 min");

  const onlyWaiting = buildDailyQueue(rows, nowMs, "waiting");
  assert.equal(onlyWaiting.items.length, 2);

  // Solo-doctor direct completion (status: completed, arrivalStatus: not_arrived)
  // belongs in checkedOut ("Finalizadas"), not "Por llegar".
  const soloCompleted = buildDailyQueue(
    [makeAppt({ appointmentId: "a-solo-done", status: "completed", arrivalStatus: "not_arrived" })],
    nowMs,
    "all",
  );
  assert.deepEqual(soloCompleted.counts, {
    total: 1,
    notArrived: 0,
    waiting: 0,
    inConsultation: 0,
    checkedOut: 1,
  });
  assert.equal(soloCompleted.items[0].queueBucket, "checked_out");
  assert.equal(soloCompleted.items[0].isSoloCompleted, true);
  assert.equal(
    buildDailyQueue(
      [makeAppt({ appointmentId: "a-solo-done", status: "completed", arrivalStatus: "not_arrived" })],
      nowMs,
      "not_arrived",
    ).items.length,
    0,
  );
  assert.equal(
    buildDailyQueue(
      [makeAppt({ appointmentId: "a-solo-done", status: "completed", arrivalStatus: "not_arrived" })],
      nowMs,
      "checked_out",
    ).items.length,
    1,
  );
});

test("daily-queue: billing badge strictly obeys billing_read gate (D25)", () => {
  const checkedOut = makeAppt({
    status: "completed",
    arrivalStatus: "checked_out",
    consultationStartedAt: "2026-12-29T13:00:00Z",
    checkedOutAt: "2026-12-29T13:25:00Z",
  }).accepted.state;
  const paidCharge = makeCharge();
  const unpaidCharge = makeCharge({
    status: "issued",
    balance: { paid: "10.00", outstanding: "30.00", state: "partially_paid" },
  });
  const draftCharge = makeCharge({ status: "draft" });
  const localDraft = {
    chargeId: "chg-local",
    operationId: "op-1",
    patientId: checkedOut.patientId,
    appointmentId: checkedOut.appointmentId,
    encounterId: null,
    serviceId: checkedOut.serviceId,
    description: "Consulta General",
    amount: "40.00",
    currency: "USD",
    adjustReason: null,
    expectedVersion: 0,
    nextExpectedVersion: 1,
    action: "CreatePatientCharge",
    syncStatus: "pending",
    acceptedVersion: null,
    reviewCode: null,
    updatedAt: 1,
  };

  // Without billing_read, NEVER leak financial state
  assert.equal(
    resolveQueueBillingStatus({
      appointment: checkedOut,
      billingRead: false,
      charges: [paidCharge],
      drafts: [localDraft],
    }),
    null,
  );

  // With billing_read = true
  assert.equal(
    resolveQueueBillingStatus({ appointment: checkedOut, billingRead: true, charges: [], drafts: [] })?.label,
    "Listo para cobro",
  );
  assert.equal(
    resolveQueueBillingStatus({ appointment: checkedOut, billingRead: true, charges: [draftCharge], drafts: [] })?.label,
    "Borrador de cobro",
  );
  assert.equal(
    resolveQueueBillingStatus({ appointment: checkedOut, billingRead: true, charges: [], drafts: [localDraft] })?.label,
    "Borrador de cobro",
  );
  assert.equal(
    resolveQueueBillingStatus({ appointment: checkedOut, billingRead: true, charges: [unpaidCharge], drafts: [] })?.label,
    "Cargo emitido",
  );
  assert.equal(
    resolveQueueBillingStatus({ appointment: checkedOut, billingRead: true, charges: [paidCharge], drafts: [] })?.label,
    "Facturado",
  );
});

test("daily-queue: passive D46 confirmation chip and attend route resolution", () => {
  const confirmed = makeAppt({ status: "confirmed" }).accepted.state;
  const scheduled = makeAppt({ status: "scheduled", confirmedAt: null }).accepted.state;

  assert.equal(resolveConfirmationChip(confirmed).label, "Confirmada");
  assert.equal(resolveConfirmationChip(scheduled).label, "Sin confirmar");

  const ext = new Map([[scheduled.appointmentId, { label: "Confirmada por WhatsApp", channelHint: "whatsapp", status: "confirmed" }]]);
  assert.equal(resolveConfirmationChip(scheduled, ext).label, "Confirmada por WhatsApp");
  assert.equal(resolveConfirmationChip(scheduled, ext).channelHint, "whatsapp");
  assert.equal(resolveConfirmationChip(scheduled, ext).status, "confirmed");

  const extNoStatus = new Map([[scheduled.appointmentId, { label: "Recordatorio enviado", channelHint: "whatsapp" }]]);
  assert.equal(resolveConfirmationChip(scheduled, extNoStatus).status, "unconfirmed");

  assert.equal(
    resolveAttendRoute({ patientId: "p1", appointmentId: "a1", enabledSpecialtyModules: [] }),
    "/paciente/p1/clinica/consulta/nueva?cita=a1",
  );
  assert.equal(
    resolveAttendRoute({ patientId: "p1", appointmentId: "a1", enabledSpecialtyModules: ["pediatrics"] }),
    "/paciente/p1/clinica/encounters/nuevo?cita=a1",
  );
});

test("appointment-helpers: cross-state matrix enforces arrivalStatus rules", () => {
  const start = Date.parse("2026-12-29T13:00:00Z");
  const waiting = computeAppointmentActions({
    status: "scheduled",
    arrivalStatus: "waiting",
    startsAt: "2026-12-29T13:00:00Z",
    noShowGraceMinutes: 15,
    nowMs: start + 20 * 60_000,
    canReadEncounters: true,
    canWriteEncounters: true,
    hasLinkedEncounter: false,
  });
  assert.equal(waiting.canConfirm, false);
  assert.equal(waiting.canAttend, false);
  assert.equal(waiting.canMarkNoShow, false);
  assert.equal(waiting.canReschedule, true);
  assert.equal(waiting.canCancel, true);

  const inConsult = computeAppointmentActions({
    status: "confirmed",
    arrivalStatus: "in_consultation",
    startsAt: "2026-12-29T13:00:00Z",
    noShowGraceMinutes: 15,
    nowMs: start + 20 * 60_000,
    canReadEncounters: true,
    canWriteEncounters: true,
    hasLinkedEncounter: false,
  });
  assert.equal(inConsult.canCancel, false);
  assert.equal(inConsult.canReschedule, false);
  assert.equal(inConsult.canMarkNoShow, false);
  assert.equal(inConsult.canAttend, true);

  assert.equal(arrivalStatusLabel.waiting, "En espera");
  assert.equal(arrivalStatusLabel.in_consultation, "En consulta");
  assert.equal(arrivalStatusLabel.checked_out, "Atención finalizada");
  assert.equal(historyActionLabel.checked_in, "Llegada registrada");
  assert.equal(historyActionLabel.consultation_started, "Consulta iniciada");
  assert.equal(historyActionLabel.checked_out, "Salida registrada");
});

test("daily-queue: static isolation, billing gate, silent sync, and agenda.css styling guards", () => {
  const panel = readFileSync("src/features/appointments/DailyQueuePanel.tsx", "utf8");
  const helpers = readFileSync("src/features/appointments/daily-queue-helpers.ts", "utf8");
  const agenda = readFileSync("src/features/appointments/AgendaPage.tsx", "utf8");
  const agendaCss = readFileSync("src/styles/agenda.css", "utf8");
  const workspace = readFileSync("src/features/clinical/ClinicalConsultationWorkspace.tsx", "utf8");
  const modal = readFileSync("src/features/clinical/ClinicalGeneralConsultationModal.tsx", "utf8");

  // Zero clinical imports or fields in DailyQueuePanel / helpers
  for (const src of [panel, helpers]) {
    assert.doesNotMatch(src, /shared\/api\/clinical/);
    assert.doesNotMatch(src, /bookingReason|diagnosis|allergy|icd10|assessment|soap/i);
    assert.doesNotMatch(src, /pendiente de sincronizar|sync_outbox|badge--local/i);
  }

  // Required UX copy and D46 hook
  assert.match(panel, /Registrar llegada/);
  assert.match(panel, /Atender/);
  assert.match(panel, /Finalizar y avisar a recepción/);
  assert.match(panel, /data-d46-confirmation/);
  assert.match(panel, /tabular/);

  // Agenda only fetches billing data when billingRead is true, and subscribes to SSE updates
  assert.match(agenda, /billingRead \? listLocalCharges\(\)/);
  assert.match(agenda, /billingRead \? listLocalDrafts\(\)/);
  assert.match(agenda, /subscribeSyncUpdates\(/);
  assert.match(agenda, /<DailyQueuePanel/);

  // Clinical consultation flows expose checkout handoff button
  assert.match(workspace, /Finalizar y avisar a recepción/);
  assert.match(modal, /Finalizar y avisar a recepción/);

  // Styles live in agenda.css with tabular-nums, 44px mobile touch targets, and no raw hex colors
  assert.match(agendaCss, /\.daily-queue__row/);
  assert.match(agendaCss, /\.daily-queue__patient-btn/);
  assert.match(agendaCss, /tabular-nums/);
  assert.doesNotMatch(agendaCss.replace(/\/\*[\s\S]*?\*\//g, ""), /#[0-9a-fA-F]{3,8}\b/);

  // Regression guards from Wave 2 audits (R1 + R2)
  const hook = readFileSync("src/features/clinical/useGeneralConsultation.ts", "utf8");
  const checkoutHook = readFileSync("src/features/clinical/useLinkedAppointmentCheckout.ts", "utf8");
  const editor = readFileSync("src/features/clinical/ClinicalEditorPage.tsx", "utf8");
  const editorActions = readFileSync("src/features/clinical/ClinicalEditorActions.tsx", "utf8");
  const recordPage = readFileSync("src/features/clinical/ClinicalRecordPage.tsx", "utf8");
  const timeline = readFileSync("src/features/appointments/DailyTimeline.tsx", "utf8");
  const detail = readFileSync("src/features/appointments/AppointmentDetail.tsx", "utf8");
  const syncPres = readFileSync("src/features/sync/presentation.ts", "utf8");

  assert.doesNotMatch(hook, /from:\s*"2000-01-01T00:00:00Z"/);
  assert.doesNotMatch(editor, /from:\s*"2000-01-01T00:00:00Z"/);
  assert.doesNotMatch(recordPage, /from:\s*"2000-01-01T00:00:00Z"/);
  assert.match(checkoutHook, /getAppointment\(/);
  assert.match(checkoutHook, /subscribeSyncUpdates\(/);
  assert.match(checkoutHook, /patientId !== patientId|!== patientId/);
  assert.doesNotMatch(checkoutHook, /refreshLinkedAppointment|linkedAppointmentRow,\s*\n/);
  assert.match(editor, /visibleAppointmentOf\(directAppt\)\?\.patientId === patientId/);
  assert.match(editor, /if \(cancelled\) return;\s*if \(directAppt/);
  assert.match(editor, /appointmentListWindow\(/);
  assert.match(editor, /<ClinicalEditorActions/);
  assert.match(recordPage, /appointmentListWindow\(/);
  assert.match(hook, /appointmentListWindow\(/);
  assert.match(hook, /linkedAppointmentState\.patientId === patientId/);
  assert.match(panel, /Cambio pendiente/);
  assert.match(hook, /canWriteChartSection\(permissions,\s*"encounters"\)\s*&&\s*!isEncounterInvalidated/);
  assert.match(hook, /useLinkedAppointmentCheckout\(/);
  assert.match(editorActions, /useLinkedAppointmentCheckout\(/);
  assert.match(modal, /validateBeforeFinish\(/);
  assert.match(modal, /closeAndSync\(\)/);
  assert.match(detail, /subscribeSyncUpdates\(/);
  assert.match(detail, /resolveAttendRoute\(/);
  assert.match(timeline, /arrivalStatusLabel/);
  assert.match(panel, /data-d46-channel/);
  assert.match(panel, /busyIdsRef/);
  assert.match(panel, /reviewRequired\s*\?/);
  assert.doesNotMatch(panel, /btn--primary/);
  assert.doesNotMatch(panel, /onCreateCharge|ChargeFormModal|billingCharges/);
  assert.doesNotMatch(agenda, /ChargeFormModal/);
  assert.match(panel, /Ir a cobro/);
  assert.match(panel, /Ver cobro/);
  assert.match(panel, /daily-queue__elapsed/);
  assert.match(agendaCss, /\.daily-queue__elapsed/);
  assert.match(syncPres, /CheckOutAppointment:\s*"Finalizar y avisar a recepción"/);
  assert.doesNotMatch(panel, /recepción avisada/i);
  assert.doesNotMatch(hook, /recepción avisada/i);
  assert.doesNotMatch(checkoutHook, /recepción avisada/i);
});

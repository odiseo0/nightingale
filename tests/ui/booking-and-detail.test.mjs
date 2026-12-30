import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { readAppCss } from "./_css.mjs";
import test from "node:test";
import {
  computeEndClock,
  computeInitialSlotEndClock,
  patientIdentityLine,
  pickInitialOffer,
  resolveSlotForClock,
  suggestedStartClocks,
} from "../../src/features/appointments/booking-helpers.ts";
import {
  computeAppointmentActions,
  extractActiveAllergies,
  extractEncounterPreparation,
  resolveQuickTimelineAction,
} from "../../src/features/appointments/appointment-helpers.ts";
import {
  evaluatePatientCompletionFromRows,
  extractContactPersonId,
  normalizeOptionalPhonePair,
  patientMeetsFullCompletion,
  validateResponsibleValidity,
} from "../../src/features/patients/presentation.ts";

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
  assert.equal(pickInitialOffer(offers, "23:30", "24:00")?.serviceId, "s2");
  assert.equal(pickInitialOffer(offers)?.serviceId, "s1");

  assert.equal(computeEndClock("09:15", 45), "10:00");
  assert.equal(computeEndClock("23:45", 30), "");

  assert.equal(computeInitialSlotEndClock("09:00", "13:00", 30), "09:30");
  assert.equal(computeInitialSlotEndClock("09:00", "09:20", 30), "09:20");
  assert.equal(computeInitialSlotEndClock("23:30", "24:00", 60), "23:59");
  assert.equal(computeInitialSlotEndClock("23:45", null, 30), "23:59");
  assert.equal(computeInitialSlotEndClock("09:00", "08:30", 30), "09:30");
  assert.equal(computeInitialSlotEndClock("09:00", "09:45", 0), "09:45");
  assert.equal(computeInitialSlotEndClock("09:00", null, 45), "09:45");
  assert.equal(computeInitialSlotEndClock(null, "24:00", 30), "23:59");

  const bookingFormSrc = readFileSync("src/features/appointments/BookingForm.tsx", "utf8");
  assert.match(bookingFormSrc, /computeInitialSlotEndClock\(/);
  const editorPageSrc = readFileSync("src/features/appointments/AppointmentEditorPage.tsx", "utf8");
  assert.match(editorPageSrc, /key=\{`\$\{presetPatientId \?\? ""\}\|\$\{initialDate \?\? ""\}\|\$\{initialStartClock \?\? ""\}\|\$\{initialEndClock \?\? ""\}\|\$\{initialBookingReason \?\? ""\}`\}/);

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
  const css = readAppCss();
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

  const css = readAppCss();
  assert.doesNotMatch(css, /resize:\s*vertical/);
  assert.match(css, /\.booking-reason\s*\{[^}]*resize:\s*none;/);

  const templatesModal = readFileSync("src/features/inventory/InventoryTemplatesModal.tsx", "utf8");
  assert.match(templatesModal, /footer=\{/);
  assert.match(templatesModal, /PAGE_SIZE/);

  const bookingForm = readFileSync("src/features/appointments/BookingForm.tsx", "utf8");
  assert.match(bookingForm, /PatientForm/);
  assert.doesNotMatch(bookingForm, /InlinePatientRegisterForm/);
  assert.doesNotMatch(bookingForm, /\/pacientes\/nueva/);
  assert.match(bookingForm, /availabilityFresh/);

  const rescheduleForm = readFileSync("src/features/appointments/RescheduleForm.tsx", "utf8");
  assert.match(rescheduleForm, /availabilityFresh/);

  const patientForm = readFileSync("src/features/patients/PatientForm.tsx", "utf8");
  assert.match(patientForm, /onDirtyChange/);
  assert.match(patientForm, /confirmLeaveOrphan/);
  assert.match(patientForm, /isMinorOnCivilDate/);

  const schedulePage =
    readFileSync("src/features/scheduling/ScheduleSettingsPage.tsx", "utf8") +
    "\n" +
    readFileSync("src/features/scheduling/ScheduleEditorModals.tsx", "utf8");
  assert.match(schedulePage, /parseTimeValue/);
  assert.match(schedulePage, /<TimePicker[\s\S]*required/);

  const servicesPage = readFileSync("src/features/services/ServicesPage.tsx", "utf8");
  assert.doesNotMatch(servicesPage, /pendiente de sincronizar/i);
  assert.match(servicesPage, /min=\{1\}/);
  assert.match(servicesPage, /canManagePrices/);

  const syncPres = readFileSync("src/features/sync/presentation.ts", "utf8");
  assert.match(syncPres, /SetServicePrice:/);
  assert.match(syncPres, /service_price:/);

  for (const file of walkTsx("src/features/inventory")) {
    const src = readFileSync(file, "utf8");
    assert.doesNotMatch(src, /type="date"/, `Native date input remains in ${file}`);
  }

  const bookingFields = readFileSync("src/features/appointments/BookingFields.tsx", "utf8");
  assert.match(bookingFields, /<TimePicker[\s\S]*id="booking-end"/);

  const templatesModalSrc = readFileSync("src/features/inventory/InventoryTemplatesModal.tsx", "utf8");
  assert.match(templatesModalSrc, /enabledSpecialtyModules/);
  assert.match(templatesModalSrc, /syncNow/);

  assert.match(css, /\.week-hour-label:first-child\s*\{/);
  assert.match(css, /\.week-event--brief\s*\{[^}]*display:\s*flex;/);

  for (const rel of [
    "src/features/clinical/ClinicalDentalModals.tsx",
    "src/features/clinical/ClinicalDentalLabPanel.tsx",
    "src/features/clinical/ClinicalPeriodontogramPanel.tsx",
    "src/features/clinical/ClinicalPediatricDentistryPanel.tsx",
    "src/features/clinical/ClinicalBackgroundModals.tsx",
    "src/features/clinical/CarePlanCoreModals.tsx",
    "src/features/clinical/CareGoalModals.tsx",
    "src/features/clinical/CareActionAndReviewModals.tsx",
    "src/features/clinical/ClinicalMedicationModals.tsx",
    "src/features/clinical/ClinicalRiskModals.tsx",
    "src/features/clinical/ClinicalSpecialtyModals.tsx",
  ]) {
    const clinicalSrc = readFileSync(rel, "utf8");
    assert.match(clinicalSrc, /<DatePicker\b/, `${rel} must use <DatePicker`);
    assert.doesNotMatch(
      clinicalSrc,
      /placeholder="AAAA(?:-MM(?:-DD)?|, AAAA-MM o AAAA-MM-DD)"/,
      `${rel} must not use plain ISO date placeholder`,
    );
  }
});

test("Draft patients can be selected/booked and PatientEditorPage loads & saves responsible contacts", () => {
  const bookingFields = readFileSync("src/features/appointments/BookingFields.tsx", "utf8");
  assert.match(bookingFields, /const isActive = person\.status === "active";/);
  assert.match(bookingFields, /booking-patient-identity/);
  assert.match(bookingFields, /Por completar/);

  const bookingForm = readFileSync("src/features/appointments/BookingForm.tsx", "utf8");
  assert.doesNotMatch(bookingForm, /Elige una ficha de paciente completa/);

  const editor = readFileSync("src/features/patients/PatientEditorPage.tsx", "utf8");
  const unifiedForm = [
    readFileSync("src/features/patients/PatientForm.tsx", "utf8"),
    readFileSync("src/features/patients/PatientFormFields.tsx", "utf8"),
    readFileSync("src/features/patients/PatientFormFooter.tsx", "utf8"),
    readFileSync("src/features/patients/patient-form-persistence.ts", "utf8"),
  ].join("\n");
  assert.match(editor, /listPatientContacts/);
  assert.match(editor, /<PatientForm\b/);
  assert.match(editor, /patient-profile/);
  assert.match(editor, /contactLoadFailed/);
  assert.match(unifiedForm, /updateContactPerson/);
  assert.match(unifiedForm, /updatePatientContactRelationship/);
  assert.match(unifiedForm, /setPatientCompletion/);
  assert.match(unifiedForm, /contactLoadFailed/);
  assert.doesNotMatch(editor, /editor-summary/);
  assert.doesNotMatch(editor, /as EntityRow<RelationshipView>/);

  const css = readAppCss();
  assert.match(css, /\.booking-match-list[\s\S]*var\(--shadow-card\)/);

  assert.deepEqual(normalizeOptionalPhonePair("+58", ""), { phoneCode: null, phone: null });
  assert.deepEqual(normalizeOptionalPhonePair(" +58 ", " 4121234567 "), {
    phoneCode: "+58",
    phone: "4121234567",
  });
  assert.equal(validateResponsibleValidity("2026-12-20", "2026-12-20") !== null, true);
  assert.equal(validateResponsibleValidity("2026-12-20", "2026-12-21"), null);
  assert.equal(extractContactPersonId("abc-123"), "abc-123");
  assert.equal(extractContactPersonId({ contactPersonId: "def-456" }), "def-456");
  assert.equal(
    patientMeetsFullCompletion({
      basis: "minor_without_document",
      fullName: "Fernanda María",
      birthDate: "2026-12-20",
      phone: "",
      hasOwnDocument: false,
      hasActiveResponsibleWithPhone: true,
      validFrom: "2026-12-20",
      validUntil: "",
      todayCivil: "2026-12-20",
    }),
    true,
  );
  assert.equal(
    patientMeetsFullCompletion({
      basis: "minor_without_document",
      fullName: "Fernanda María",
      birthDate: "",
      phone: "",
      hasOwnDocument: false,
      hasActiveResponsibleWithPhone: true,
      validFrom: "2026-12-20",
      validUntil: "",
      todayCivil: "2026-12-20",
    }),
    false,
  );
  assert.equal(
    patientMeetsFullCompletion({
      basis: "minor_without_document",
      fullName: "Carlos Mayor",
      birthDate: "2008-12-20",
      phone: "",
      hasOwnDocument: false,
      hasActiveResponsibleWithPhone: true,
      validFrom: "2026-12-20",
      validUntil: "",
      todayCivil: "2026-12-20",
    }),
    false,
  );
  assert.equal(
    patientMeetsFullCompletion({
      basis: "minor_without_document",
      fullName: "Carlos Menor",
      birthDate: "2008-12-21",
      phone: "",
      hasOwnDocument: false,
      hasActiveResponsibleWithPhone: true,
      validFrom: "2026-12-20",
      validUntil: "",
      todayCivil: "2026-12-20",
    }),
    true,
  );
  assert.equal(
    evaluatePatientCompletionFromRows({
      profile: {
        fullName: "Ana Invalidada",
        birthDate: "1990-01-01",
        phoneCode: "+58",
        phone: "4121234567",
        identificationBasis: "own_document",
        status: "active",
      },
      identifiers: [{ verificationStatus: "invalidated" }],
      relationships: [],
      todayCivil: "2026-12-20",
    }),
    false,
  );
  assert.equal(
    evaluatePatientCompletionFromRows({
      profile: {
        fullName: "Ana Sin Teléfono",
        birthDate: "1990-01-01",
        phoneCode: null,
        phone: null,
        identificationBasis: "own_document",
        status: "active",
      },
      identifiers: [{ verificationStatus: "declared" }],
      relationships: [
        {
          status: "active",
          isResponsibleContact: true,
          validFromCivil: "2026-12-20",
          validUntilCivil: "",
          contactPhoneCode: "+58",
          contactPhone: "4140000000",
        },
      ],
      todayCivil: "2026-12-20",
    }),
    true,
  );
  assert.equal(
    evaluatePatientCompletionFromRows({
      profile: {
        fullName: "Menor Vigencia",
        birthDate: "2018-05-01",
        phoneCode: null,
        phone: null,
        identificationBasis: "minor_without_document",
        status: "active",
      },
      identifiers: [],
      relationships: [
        {
          status: "active",
          isResponsibleContact: true,
          validFromCivil: "2026-12-20",
          validUntilCivil: "",
          contactPhoneCode: "+58",
          contactPhone: "4140000000",
        },
      ],
      todayCivil: "2026-12-20",
    }),
    true,
  );
  assert.equal(
    evaluatePatientCompletionFromRows({
      profile: {
        fullName: "Menor Vigencia Futura",
        birthDate: "2018-05-01",
        phoneCode: null,
        phone: null,
        identificationBasis: "minor_without_document",
        status: "active",
      },
      identifiers: [],
      relationships: [
        {
          status: "active",
          isResponsibleContact: true,
          validFromCivil: "2026-12-21",
          validUntilCivil: "",
          contactPhoneCode: "+58",
          contactPhone: "4140000000",
        },
      ],
      todayCivil: "2026-12-20",
    }),
    false,
  );
  assert.equal(
    evaluatePatientCompletionFromRows({
      profile: {
        fullName: "Menor Sin Teléfono Responsable",
        birthDate: "2018-05-01",
        phoneCode: null,
        phone: null,
        identificationBasis: "minor_without_document",
        status: "active",
      },
      identifiers: [],
      relationships: [
        {
          status: "active",
          isResponsibleContact: true,
          validFromCivil: "2026-12-20",
          validUntilCivil: "",
          contactPhoneCode: null,
          contactPhone: null,
        },
      ],
      todayCivil: "2026-12-20",
    }),
    false,
  );
});

test("T13: matriz D62 en AppointmentDetail/DailyTimeline, filtro vista Día y modales unificados en Pacientes/Ficha", () => {
  const start = Date.parse("2026-12-10T14:00:00.000Z");

  // D62: cuando arrivalStatus === "waiting", NUNCA se ofrece CompleteAppointment ("attend"); se ofrece "start_consultation"
  const waitingAfterStart = computeAppointmentActions({
    status: "confirmed",
    arrivalStatus: "waiting",
    startsAt: "2026-12-10T14:00:00.000Z",
    noShowGraceMinutes: 15,
    nowMs: start + 25 * 60_000,
    canReadEncounters: true,
    canWriteEncounters: true,
    hasLinkedEncounter: false,
  });
  assert.equal(waitingAfterStart.canAttend, false);
  assert.equal(waitingAfterStart.canStartConsultation, true);
  assert.equal(waitingAfterStart.primaryAdmin, "start_consultation");
  assert.equal(
    resolveQuickTimelineAction({
      status: "confirmed",
      arrivalStatus: "waiting",
      startsAt: "2026-12-10T14:00:00.000Z",
      needsReview: false,
      nowMs: start + 25 * 60_000,
    }),
    "start_consultation",
  );

  // D62: cuando arrivalStatus === "in_consultation" incluso antes de startsAt (llegada temprana), sí se permite "attend"
  const inConsultEarly = computeAppointmentActions({
    status: "confirmed",
    arrivalStatus: "in_consultation",
    startsAt: "2026-12-10T14:00:00.000Z",
    noShowGraceMinutes: 15,
    nowMs: start - 5 * 60_000,
    canReadEncounters: true,
    canWriteEncounters: true,
    hasLinkedEncounter: true,
  });
  assert.equal(inConsultEarly.canAttend, true);
  assert.equal(inConsultEarly.primaryAdmin, "attend");
  assert.equal(
    resolveQuickTimelineAction({
      status: "confirmed",
      arrivalStatus: "in_consultation",
      startsAt: "2026-12-10T14:00:00.000Z",
      needsReview: false,
      nowMs: start - 5 * 60_000,
    }),
    "attend",
  );

  // D62: cuando arrivalStatus === "in_consultation" y ya inició, sí se permite "attend"
  const inConsult = computeAppointmentActions({
    status: "confirmed",
    arrivalStatus: "in_consultation",
    startsAt: "2026-12-10T14:00:00.000Z",
    noShowGraceMinutes: 15,
    nowMs: start + 5 * 60_000,
    canReadEncounters: true,
    canWriteEncounters: true,
    hasLinkedEncounter: true,
  });
  assert.equal(inConsult.canAttend, true);
  assert.equal(inConsult.primaryAdmin, "attend");
  assert.equal(
    resolveQuickTimelineAction({
      status: "confirmed",
      arrivalStatus: "in_consultation",
      startsAt: "2026-12-10T14:00:00.000Z",
      needsReview: false,
      nowMs: start + 5 * 60_000,
    }),
    "attend",
  );

  // En conflicto pendiente, DailyTimeline no expone acción rápida
  assert.equal(
    resolveQuickTimelineAction({
      status: "scheduled",
      arrivalStatus: "not_arrived",
      startsAt: "2026-12-10T14:00:00.000Z",
      needsReview: true,
      nowMs: start - 10 * 60_000,
    }),
    null,
  );

  const lifecycle = readFileSync("src/features/appointments/LifecycleActions.tsx", "utf8");
  const agenda = readFileSync("src/features/appointments/AgendaPage.tsx", "utf8");
  const timeline = readFileSync("src/features/appointments/DailyTimeline.tsx", "utf8");
  const patientsPage = readFileSync("src/features/patients/PatientsPage.tsx", "utf8");
  const recordPage = readFileSync("src/features/patients/PatientRecordPage.tsx", "utf8");
  const recordHeader = readFileSync("src/features/patients/PatientRecordHeader.tsx", "utf8");

  assert.match(lifecycle, /Iniciar consulta/);
  assert.match(lifecycle, /Agendar seguimiento/);
  assert.match(lifecycle, /actions\.canReschedule && \(\s*<button/);
  assert.doesNotMatch(agenda, /view !== "day" &&[\s\S]{0,120}id="agenda-filter"/);
  assert.match(agenda, /agenda-jump-picker/);
  assert.doesNotMatch(agenda, /jumpOpen/);
  assert.match(timeline, /resolveQuickTimelineAction/);
  assert.match(timeline, /event-quick-action/);
  assert.match(patientsPage, /<AppointmentModalsHost\b/);
  assert.doesNotMatch(patientsPage, /\/cita\/nueva/);
  assert.match(recordPage, /<AppointmentModalsHost\b/);
  assert.doesNotMatch(recordPage, /\/cita\/nueva/);
  assert.match(recordHeader, /\{canReadClinical && \(\s*<nav className="record-tabs"/);
});

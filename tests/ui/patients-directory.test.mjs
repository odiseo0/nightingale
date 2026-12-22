import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readAppCss } from "./_css.mjs";
import {
  buildAgendaReturnState,
  formatAdministrativeExactAge,
  formatMedicalRecordNumber,
  formatPatientPhone,
  pagerChoices,
  partitionPatientAppointments,
  patientResultLabel,
  pediatricAgeStageOf,
} from "../../src/features/patients/directory-helpers.ts";
import {
  contactDocumentTypeLabel,
  documentTypeLabel,
  evaluatePatientCompletionFromRows,
  isMinorOnCivilDate,
  patientMeetsFullCompletion,
} from "../../src/features/patients/presentation.ts";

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

test("T03 pediatrics VE: age stages, exact age, and medical record number formatting", () => {
  assert.equal(pediatricAgeStageOf("2026-12-10", "2026-12-21"), "neonate");
  assert.equal(pediatricAgeStageOf("2026-06-21", "2026-12-21"), "infant");
  assert.equal(pediatricAgeStageOf("2025-08-21", "2026-12-21"), "toddler");
  assert.equal(pediatricAgeStageOf("2023-06-21", "2026-12-21"), "preschool");
  assert.equal(pediatricAgeStageOf("2018-01-01", "2026-12-21"), "school");
  assert.equal(pediatricAgeStageOf("2012-01-01", "2026-12-21"), "adolescent");
  assert.equal(pediatricAgeStageOf("2000-01-01", "2026-12-21"), "adult");
  assert.equal(pediatricAgeStageOf(null, "2026-12-21"), "unknown");

  assert.equal(formatAdministrativeExactAge("2026-12-10", "2026-12-21"), "11 días");
  assert.equal(formatAdministrativeExactAge("2026-05-21", "2026-12-21"), "7 meses");
  assert.equal(formatAdministrativeExactAge("2024-08-21", "2026-12-21"), "2 años 4 meses");
  assert.equal(formatAdministrativeExactAge("2017-01-01", "2026-12-21"), "9 años");
  assert.equal(formatAdministrativeExactAge("", "2026-12-21"), "Sin fecha");

  assert.deepEqual(formatMedicalRecordNumber("HC-000042"), {
    text: "HC-000042",
    pending: false,
  });
  assert.deepEqual(formatMedicalRecordNumber(null), {
    text: "Pendiente de sincronizar",
    pending: true,
  });
});

test("T03 LOPNNA <18: minor with own document still requires active responsible contact with phone", () => {
  assert.equal(documentTypeLabel.school_id, "Cédula Escolar");
  assert.equal(documentTypeLabel.birth_certificate, "Partida / Certificado de Nacimiento");
  assert.equal("school_id" in contactDocumentTypeLabel, false);
  assert.equal("birth_certificate" in contactDocumentTypeLabel, false);

  assert.equal(isMinorOnCivilDate("2012-12-21", "2026-12-21"), true);
  assert.equal(isMinorOnCivilDate("2008-12-21", "2026-12-21"), false);

  assert.equal(
    patientMeetsFullCompletion({
      basis: "own_document",
      fullName: "Mateo Silva",
      birthDate: "2015-05-10",
      phone: "4125551234",
      hasOwnDocument: true,
      hasActiveResponsibleWithPhone: false,
      validFrom: "2026-01-01",
      validUntil: "",
      todayCivil: "2026-12-21",
    }),
    false,
  );
  assert.equal(
    patientMeetsFullCompletion({
      basis: "own_document",
      fullName: "Mateo Silva",
      birthDate: "2015-05-10",
      phone: "",
      hasOwnDocument: true,
      hasActiveResponsibleWithPhone: true,
      validFrom: "2026-01-01",
      validUntil: "",
      todayCivil: "2026-12-21",
    }),
    true,
  );

  assert.equal(
    evaluatePatientCompletionFromRows({
      profile: {
        fullName: "Lucía Gómez",
        birthDate: "2014-03-01",
        phoneCode: "+58",
        phone: "4140001122",
        identificationBasis: "own_document",
        status: "active",
      },
      identifiers: [{ verificationStatus: "declared" }],
      relationships: [],
      todayCivil: "2026-12-21",
    }),
    false,
  );
});

test("T03 privacy guard: PatientsPage has zero clinical API imports or clinical_ IPC calls", () => {
  const patientsSource = readFileSync("src/features/patients/PatientsPage.tsx", "utf8");
  assert.equal(patientsSource.includes("shared/api/clinical"), false);
  assert.equal(/\bclinical_/.test(patientsSource), false);
});

test("C01 review fixes: PatientRecordPage uses ?seccion=pediatric and real representationStatus", () => {
  const recordSource = readFileSync("src/features/patients/PatientRecordPage.tsx", "utf8");
  assert.equal(recordSource.includes("?seccion=pediatric"), true);
  assert.equal(recordSource.includes("?section=pediatric"), false);
  assert.equal(recordSource.includes('representationStatus === "verified"'), true);
  assert.equal(recordSource.includes("const verified = row.accepted !== null"), false);

  const patientsPage = readFileSync("src/features/patients/PatientsPage.tsx", "utf8");
  assert.equal(patientsPage.includes("shows: fetchAllForAge ? 500 : PAGE_SIZE"), true);
});

test("T11 regression: pediatric vs non-pediatric toggle reversion, offline MRN placeholder, and zero clinical leakage", () => {
  const patientsPage = readFileSync("src/features/patients/PatientsPage.tsx", "utf8");
  const editorPage = readFileSync("src/features/patients/PatientEditorPage.tsx", "utf8");
  const recordPage = readFileSync("src/features/patients/PatientRecordPage.tsx", "utf8");

  // Module gating on pediatric-only directory/editor/record UI
  assert.match(patientsPage, /pediatricsActive/);
  assert.match(editorPage, /pediatricsActive/);
  assert.match(recordPage, /pediatricsActive/);

  // Offline medical record number placeholder
  assert.match(recordPage, /formatMedicalRecordNumber/);
  assert.match(editorPage, /Pendiente de sincronizar/);

  // Strict privacy: zero clinical API imports, IPC calls, or sensitive adolescent/clinical field references
  assert.equal(patientsPage.includes("shared/api/clinical"), false);
  assert.equal(/\bclinical_/.test(patientsPage), false);
  for (const forbidden of [
    "clinicalProfile",
    "pediatric_adolescent",
    "headsss",
    "tanner",
    "allergies",
    "encounters",
  ]) {
    assert.equal(patientsPage.toLowerCase().includes(forbidden.toLowerCase()), false, forbidden);
  }
});

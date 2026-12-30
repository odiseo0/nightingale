import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readAppCss } from "./_css.mjs";
import {
  formatAdministrativeExactAge,
  formatMedicalRecordNumber,
  formatPatientPhone,
  pagerChoices,
  partitionPatientAppointments,
  patientResultLabel,
  pediatricAgeStageOf,
} from "../../src/features/patients/directory-helpers.ts";
import {
  computeRegistrationWizardSteps,
  contactDocumentTypeLabel,
  documentTypeLabel,
  evaluatePatientCompletionFromRows,
  isMinorOnCivilDate,
  patientMeetsFullCompletion,
  validateWizardDetailsStep,
  validateWizardGuardianStep,
  validateWizardIdentityStep,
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

test("directory-helpers: formatPatientPhone", () => {
  assert.equal(formatPatientPhone({ phoneCode: "+58", phone: "4121234567" }), "+58 4121234567");
  assert.equal(formatPatientPhone({ phoneCode: "+58", phone: "" }), "");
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

test("C01 review fixes: PatientRecordPage uses PatientRecordHeader, prioritizes /clinica with ?vista=datos escape, and keeps real representationStatus", () => {
  const recordSource = readFileSync("src/features/patients/PatientRecordPage.tsx", "utf8");
  const editorSource = readFileSync("src/features/patients/PatientEditorPage.tsx", "utf8");
  const headerSource = readFileSync("src/features/patients/PatientRecordHeader.tsx", "utf8");
  const templateSettingsSource = readFileSync("src/features/settings/ClinicalTemplateSettingsPage.tsx", "utf8");

  // Single shared header with 2 fixed tabs (Registro clínico first, Datos y citas second)
  assert.equal(recordSource.includes("<PatientRecordHeader"), true);
  assert.equal(editorSource.includes("<PatientRecordHeader"), true);
  assert.equal(recordSource.includes("Abrir historia pediátrica"), false);
  assert.equal(headerSource.includes("Registro clínico"), true);
  assert.equal(headerSource.includes("Datos y citas"), true);
  assert.equal(headerSource.includes("?vista=datos"), true);
  assert.ok(headerSource.indexOf("Registro clínico") < headerSource.indexOf("Datos y citas"));

  // Default redirect to clinical record without flash or wasted admin fetches
  assert.equal(recordSource.includes("clinicalAccessChecked"), true);
  assert.equal(recordSource.includes("shouldLoadAdminData"), true);
  assert.equal(recordSource.includes('searchParams.get("vista") === "datos"'), true);
  assert.equal(recordSource.includes("/clinica"), true);
  assert.equal(editorSource.includes("?vista=datos"), true);

  // Pediatric dentistry parity, clean header (no MRN / Ficha por completar), shared ClinicalSafetyStrip, date-only weight chip
  const clinicalHeaderSource = readFileSync("src/features/clinical/ClinicalRecordHeader.tsx", "utf8");
  const safetyStripSource = readFileSync("src/features/clinical/ClinicalSafetyStrip.tsx", "utf8");
  const patientsCssSource = readFileSync("src/styles/patients.css", "utf8");
  assert.equal(recordSource.includes('"pediatric_dentistry"'), true);
  assert.equal(editorSource.includes('"pediatric_dentistry"'), true);
  assert.equal(clinicalHeaderSource.includes("formatMedicalRecordNumber"), false);
  assert.equal(clinicalHeaderSource.includes("Ficha por completar"), false);
  assert.equal(recordSource.includes("Ficha por completar"), false);
  assert.equal(editorSource.includes("Ficha por completar"), false);
  assert.equal(clinicalHeaderSource.includes("<ClinicalSafetyStrip"), true);
  assert.equal(recordSource.includes("<ClinicalSafetyStrip"), true);
  assert.equal(recordSource.includes("enabled: shouldLoadAdminData && canReadClinical"), true);
  assert.equal(safetyStripSource.includes("formatClinicalShortDate"), true);
  assert.equal(clinicalHeaderSource.includes("civilToday(stripData.zone)"), true);
  assert.match(patientsCssSource, /\.record-tabs\s*\{[^}]*overflow-y:\s*hidden;/s);
  assert.match(patientsCssSource, /\.record-tab\[aria-current="page"\]::after/);
  assert.doesNotMatch(patientsCssSource, /\.record-tab\s*\{[^}]*margin-block-end:\s*-1px;/s);

  // Real representationStatus preserved & template back-link uses ?seccion=
  assert.equal(recordSource.includes('representationStatus === "verified"'), true);
  assert.equal(recordSource.includes("const verified = row.accepted !== null"), false);
  assert.equal(templateSettingsSource.includes("?seccion="), true);
  assert.equal(templateSettingsSource.includes("?section="), false);

  const patientsPage = readFileSync("src/features/patients/PatientsPage.tsx", "utf8");
  assert.match(patientsPage, /listPatientsDirectory/);
  assert.doesNotMatch(patientsPage, /listPatientContacts/);
  assert.doesNotMatch(patientsPage, /listAppointments/);
  assert.doesNotMatch(patientsPage, /shows:\s*fetchAllForAge/);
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

test("T09 patient registration wizard: adaptive steps, validation rules, and strict administrative isolation", () => {
  assert.deepEqual(
    computeRegistrationWizardSteps(false).map((s) => s.id),
    ["identity", "details"],
  );
  assert.deepEqual(
    computeRegistrationWizardSteps(true).map((s) => s.id),
    ["identity", "guardian", "details"],
  );

  assert.ok(
    validateWizardIdentityStep({
      fullName: "   ",
      basis: "own_document",
      birthDate: "",
      todayCivil: "2026-12-22",
    }),
  );
  assert.ok(
    validateWizardIdentityStep({
      fullName: "Ana Pérez",
      basis: "own_document",
      birthDate: "2027-01-01",
      todayCivil: "2026-12-22",
    }),
  );
  assert.ok(
    validateWizardIdentityStep({
      fullName: "Carlos Ruiz",
      basis: "minor_without_document",
      birthDate: "2000-01-01",
      todayCivil: "2026-12-22",
    }),
  );
  assert.equal(
    validateWizardIdentityStep({
      fullName: "Lucía Díaz",
      basis: "minor_without_document",
      birthDate: "2024-05-10",
      todayCivil: "2026-12-22",
    }),
    null,
  );

  assert.ok(
    validateWizardGuardianStep({
      contactMode: "new",
      selectedContactId: null,
      contactName: "",
      validFrom: "2026-12-22",
      validUntil: "",
    }),
  );
  assert.ok(
    validateWizardGuardianStep({
      contactMode: "existing",
      selectedContactId: null,
      contactName: "",
      validFrom: "2026-12-22",
      validUntil: "",
    }),
  );
  assert.equal(
    validateWizardGuardianStep({
      contactMode: "new",
      selectedContactId: null,
      contactName: "María Pérez",
      validFrom: "2026-12-22",
      validUntil: "",
    }),
    null,
  );

  assert.ok(
    validateWizardDetailsStep({
      identifiers: [
        { issuingCountry: "VE", documentType: "national_id", documentNumber: "123456" },
        { issuingCountry: "ve", documentType: "national_id", documentNumber: "123456" },
      ],
    }),
  );
  assert.equal(
    validateWizardDetailsStep({
      identifiers: [
        { issuingCountry: "VE", documentType: "national_id", documentNumber: "123456" },
        { issuingCountry: "VE", documentType: "passport", documentNumber: "P99999" },
      ],
    }),
    null,
  );

  const patientsPage = readFileSync("src/features/patients/PatientsPage.tsx", "utf8");
  const wizardModal = readFileSync("src/features/patients/PatientRegistrationWizardModal.tsx", "utf8");
  const patientForm = [
    readFileSync("src/features/patients/PatientForm.tsx", "utf8"),
    readFileSync("src/features/patients/PatientFormFields.tsx", "utf8"),
    readFileSync("src/features/patients/PatientFormFooter.tsx", "utf8"),
    readFileSync("src/features/patients/patient-form-persistence.ts", "utf8"),
  ].join("\n");
  const appSource = readFileSync("src/App.tsx", "utf8");
  assert.match(patientsPage, /<PatientRegistrationWizardModal/);
  assert.match(patientsPage, /data-onboarding-target="patients-new"/);
  assert.equal(wizardModal.includes("shared/api/clinical"), false);
  assert.equal(/\bclinical_/.test(wizardModal), false);
  assert.equal(patientForm.includes("shared/api/clinical"), false);
  assert.equal(/\bclinical_/.test(patientForm), false);
  assert.match(wizardModal, /<Modal\b/);
  assert.match(wizardModal, /<PatientForm\b/);
  assert.match(patientForm, /<Select\b/);
  assert.doesNotMatch(patientForm, /<select\b/);
  assert.match(patientForm, /<DatePicker\b/);
  assert.match(patientForm, /patientMeetsFullCompletion/);
  assert.match(patientForm, /Guardar y agendar cita/);
  assert.match(appSource, /path:\s*"\/pacientes\/nueva",\s*element:\s*<Navigate to="\/pacientes\?registrar=1" replace \/>/);

  // C04 audit regressions: Rules of Hooks in PatientsPage & unified PatientForm safety guards
  const earlyReturnIdx = patientsPage.indexOf('if (phase === "loading")');
  assert.ok(earlyReturnIdx > 0, "PatientsPage loading early return should exist");
  const afterEarlyReturn = patientsPage.slice(earlyReturnIdx);
  assert.doesNotMatch(
    afterEarlyReturn,
    /\b(?:useEffect|useState|useMemo|useCallback|useRef)\s*\(/,
    "PatientsPage must not call React hooks after early returns",
  );

  assert.match(wizardModal, /wasOpenRef/);
  assert.doesNotMatch(wizardModal, /\[\s*open\s*,\s*pediatricsActive\s*,\s*zone\s*\]/);
  assert.match(patientForm, /selectedContactSnapshot/);
  assert.match(patientForm, /\.toUpperCase\(\)/);
  assert.match(
    patientForm,
    /contactPhone\.trim\(\)\s*\?\s*\{\s*phoneCode:\s*contactPhoneCode\.trim\(\)\s*\|\|\s*"\+58",\s*phone:\s*contactPhone\.trim\(\)\s*\}\s*:\s*\{\}/,
  );
  assert.match(patientForm, /patient-wizard-alert/);
  assert.match(patientForm, /basisTouchedRef/);
  assert.match(patientForm, /validFromTouchedRef/);

  const dentalLabPanel = readFileSync("src/features/clinical/ClinicalDentalLabPanel.tsx", "utf8");
  assert.match(dentalLabPanel, /closedBy=\{saving \? "none" : "any"\}/);
  assert.match(dentalLabPanel, /aria-invalid=/);

  // Regresiones post-C05: Rules of Hooks y reset en PatientRecordPage y teléfono opcional en PatientForm
  const recordPage = readFileSync("src/features/patients/PatientRecordPage.tsx", "utf8");
  const recordEarlyReturnIdx = recordPage.indexOf("if (!patientId) {");
  assert.ok(recordEarlyReturnIdx > 0, "PatientRecordPage early return should exist");
  const recordAfterEarlyReturn = recordPage.slice(recordEarlyReturnIdx);
  assert.doesNotMatch(
    recordAfterEarlyReturn,
    /\b(?:useEffect|useState|useMemo|useCallback|useRef|usePatientClinicalStrip)\s*\(/,
    "PatientRecordPage must not call React hooks after early returns",
  );
  assert.match(recordPage, /setHistoryPage\(1\)/);

  const contactCalls = [...patientForm.matchAll(/createContactPerson\(\{[\s\S]*?\}\);/g)];
  assert.ok(contactCalls.length >= 2, "PatientForm should contain both createContactPerson calls");
  for (const [snippet] of contactCalls) {
    assert.match(snippet, /contactPhone\.trim\(\)\s*\?\s*\{/);
  }
});

test("T23 remediation behavioral checks: addPatientIdentifier schema, homeAddress<=500, and non-overlapping age stages", () => {
  // AUD-07: addPatientIdentifier wrapper must not inject forbidden `id` field
  const patientsApiSrc = readFileSync("src/shared/api/patients.ts", "utf8");
  const addIdMatch = patientsApiSrc.match(/addPatientIdentifier\s*=\s*\([^)]*\)\s*=>[\s\S]*?\);/);
  assert.ok(addIdMatch, "addPatientIdentifier must exist in src/shared/api/patients.ts");
  assert.doesNotMatch(addIdMatch[0], /\bid\s*:/, "addPatientIdentifier must not send id");

  // AUD-43: non-overlapping administrative age stage labels at 27d/28d and 23m/24m boundaries
  assert.equal(pediatricAgeStageOf("2026-12-01", "2026-12-28"), "neonate");
  assert.equal(pediatricAgeStageOf("2026-11-30", "2026-12-28"), "infant");
  assert.equal(pediatricAgeStageOf("2025-01-01", "2026-12-28"), "toddler");
  assert.equal(pediatricAgeStageOf("2024-12-28", "2026-12-28"), "preschool");
  const dirSrc = readFileSync("src/features/patients/directory-helpers.ts", "utf8");
  assert.match(dirSrc, /Neonato \(0–27 d\)/);
  assert.match(dirSrc, /Lactante mayor \(12–23 m\)/);

  // AUD-50: homeAddress > 500 chars rejected by wizard validator (returns error string; valid returns null)
  const overAddress = validateWizardDetailsStep({
    fullName: "Niña Prueba",
    birthDate: "2022-05-01",
    identificationBasis: "minor_without_document",
    identifiers: [],
    phoneCode: "+58",
    phone: "",
    homeAddress: "A".repeat(501),
    todayIso: "2026-12-28",
  });
  assert.equal(typeof overAddress, "string");
  assert.match(overAddress, /500/);
  const okAddress = validateWizardDetailsStep({
    fullName: "Niña Prueba",
    birthDate: "2022-05-01",
    identificationBasis: "minor_without_document",
    identifiers: [],
    phoneCode: "+58",
    phone: "",
    homeAddress: "A".repeat(500),
    todayIso: "2026-12-28",
  });
  assert.equal(okAddress, null);
});

test("T12: PatientForm unifica alta/edición con inferencia LOPNNA <18 y retira InlinePatientRegisterForm y /pacientes/nueva", () => {
  assert.throws(
    () => readFileSync("src/features/appointments/InlinePatientRegisterForm.tsx", "utf8"),
    /ENOENT/,
  );
  const patientForm = [
    readFileSync("src/features/patients/PatientForm.tsx", "utf8"),
    readFileSync("src/features/patients/PatientFormFields.tsx", "utf8"),
    readFileSync("src/features/patients/PatientFormFooter.tsx", "utf8"),
    readFileSync("src/features/patients/patient-form-persistence.ts", "utf8"),
  ].join("\n");
  const modal = readFileSync("src/features/patients/PatientRegistrationWizardModal.tsx", "utf8");
  const editor = readFileSync("src/features/patients/PatientEditorPage.tsx", "utf8");
  const booking = readFileSync("src/features/appointments/BookingForm.tsx", "utf8");

  assert.match(patientForm, /const isMinorPatient = isMinorOnCivilDate\(birthDate, todayCivil\)/);
  assert.match(patientForm, /const requiresGuardian = basis === "minor_without_document" \|\| isMinorPatient/);
  assert.match(patientForm, /patient-form-optional/);
  assert.match(patientForm, /Guardar y agendar cita/);
  assert.match(modal, /<PatientForm\b[\s\S]*mode="quick"/);
  assert.match(editor, /<PatientForm\b[\s\S]*mode="edit"/);
  assert.match(booking, /<PatientForm\b[\s\S]*mode="quick"/);
});

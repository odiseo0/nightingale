import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  formatMedicationInstructionsSummary,
  groupPlanAlternatives,
  isProvisionalOverdueLocal,
  parseEncounterIndications,
  partitionCareActions,
  partitionCarePlans,
  partitionDeclaredMedications,
  serializeEncounterIndications,
  sortCareReviews,
  validateMedicationDates,
} from "../../src/features/clinical/care-helpers.ts";
import {
  buildVademecumMedicationOptions,
  extractFormPresentationAutofill,
  extractPosologyAutofill,
  isPediatricPatientByBirthDate,
  rankMonographPosologies,
} from "../../src/features/clinical/vademecum-medication-helpers.ts";

test("validateMedicationDates valida fechas parciales y rechaza fin anterior a inicio", () => {
  assert.deepEqual(validateMedicationDates("2026-04", "2026-05-01"), {
    ok: true,
    start: "2026-04",
    end: "2026-05-01",
  });
  assert.equal(validateMedicationDates("2026-06", "2026-05").ok, false);
  assert.equal(validateMedicationDates("2026-13", "").ok, false);
});

test("parseEncounterIndications y serializeEncounterIndications conservan indicaciones generales y atribuciones", () => {
  const initial = [
    {
      name: "Paracetamol 500 mg",
      instructions: "1 comprimido cada 8 horas por 3 días",
      author: "Dra. Elena",
      recordedAt: "2026-05-10T10:00:00Z",
    },
    {
      name: "Loratadina 10 mg",
      instructions: "1 comprimido en la noche",
      author: "Dra. Elena",
      recordedAt: "2026-05-10T10:01:00Z",
    },
  ];
  const serialized = serializeEncounterIndications("Reposo relativo e hidratación.", initial);
  assert.ok(serialized);
  const parsed = parseEncounterIndications(serialized);
  assert.equal(parsed.generalIndications, "Reposo relativo e hidratación.");
  assert.equal(parsed.medicationInstructions.length, 2);
  assert.equal(parsed.medicationInstructions[1].author, "Dra. Elena");

  // Editar una entrada conserva intacta la otra entrada y su atribución
  const edited = [
    { ...parsed.medicationInstructions[0], instructions: "1 comprimido si hay fiebre" },
    parsed.medicationInstructions[1],
  ];
  const reserialized = serializeEncounterIndications(parsed.generalIndications, edited);
  const reparsed = parseEncounterIndications(reserialized);
  assert.equal(reparsed.medicationInstructions[0].instructions, "1 comprimido si hay fiebre");
  assert.equal(reparsed.medicationInstructions[1].name, "Loratadina 10 mg");
  assert.equal(reparsed.medicationInstructions[1].author, "Dra. Elena");
  assert.match(
    formatMedicationInstructionsSummary(reparsed.medicationInstructions),
    /Loratadina 10 mg/,
  );
});

test("partitionDeclaredMedications separa pendientes y revisados excluyendo anulados", () => {
  const rows = [
    {
      accepted: {
        state: {
          medicationId: "m1",
          patientId: "p1",
          medicationName: "Metformina",
          sourceType: "patient",
          encounterId: null,
          reviewStatus: "declared",
          reviewedAt: null,
          reviewedByUserId: null,
          recordStatus: "valid",
          correctionReason: null,
          doseDescription: null,
          frequencyDescription: null,
          routeDescription: null,
          prescriberName: null,
          startDate: null,
          endDate: null,
          capturedAtLocal: null,
          version: 1,
        },
        version: 1,
      },
      provisional: null,
      operations: [],
    },
    {
      accepted: {
        state: {
          medicationId: "m2",
          patientId: "p1",
          medicationName: "Enalapril",
          sourceType: "document",
          encounterId: null,
          reviewStatus: "reviewed",
          reviewedAt: "2026-05-10T12:00:00Z",
          reviewedByUserId: "u1",
          recordStatus: "valid",
          correctionReason: null,
          doseDescription: null,
          frequencyDescription: null,
          routeDescription: null,
          prescriberName: null,
          startDate: null,
          endDate: null,
          capturedAtLocal: null,
          version: 2,
        },
        version: 2,
      },
      provisional: null,
      operations: [],
    },
    {
      accepted: {
        state: {
          medicationId: "m3",
          patientId: "p1",
          medicationName: "Anulado",
          sourceType: "patient",
          encounterId: null,
          reviewStatus: "declared",
          reviewedAt: null,
          reviewedByUserId: null,
          recordStatus: "entered-in-error",
          correctionReason: "Error",
          doseDescription: null,
          frequencyDescription: null,
          routeDescription: null,
          prescriberName: null,
          startDate: null,
          endDate: null,
          capturedAtLocal: null,
          version: 2,
        },
        version: 2,
      },
      provisional: null,
      operations: [],
    },
  ];
  const { pending, reviewed } = partitionDeclaredMedications(rows);
  assert.equal(pending.length, 1);
  assert.equal(reviewed.length, 1);
});

test("partitionCarePlans, partitionCareActions y sortCareReviews ordenan y filtran correctamente", () => {
  const plans = partitionCarePlans([
    {
      accepted: {
        state: {
          planId: "pl1",
          patientId: "p1",
          title: "Control HTA",
          encounterId: null,
          conditionId: null,
          planStatus: "active",
          statusReason: null,
          purpose: null,
          startDate: null,
          expectedEndDate: null,
          capturedAtLocal: null,
          recordStatus: "valid",
          correctionReason: null,
          version: 1,
        },
        version: 1,
      },
      provisional: null,
      operations: [],
    },
    {
      accepted: {
        state: {
          planId: "pl2",
          patientId: "p1",
          title: "Plan cerrado",
          encounterId: null,
          conditionId: null,
          planStatus: "closed",
          statusReason: "Meta lograda",
          purpose: null,
          startDate: null,
          expectedEndDate: null,
          capturedAtLocal: null,
          recordStatus: "valid",
          correctionReason: null,
          version: 2,
        },
        version: 2,
      },
      provisional: null,
      operations: [],
    },
  ]);
  assert.equal(plans.open.length, 1);
  assert.equal(plans.past.length, 1);

  const actions = partitionCareActions([
    {
      accepted: {
        state: {
          actionId: "a1",
          planId: "pl1",
          goalId: null,
          patientId: "p1",
          description: "Completada",
          completionStatus: "completed",
          completedAt: "2026-05-12T10:00:00Z",
          completionNote: null,
          dueDate: "2026-05-11",
          responsibleUserId: null,
          recordStatus: "valid",
          correctionReason: null,
          version: 2,
        },
        version: 2,
      },
      provisional: null,
      operations: [],
    },
    {
      accepted: {
        state: {
          actionId: "a2",
          planId: "pl1",
          goalId: null,
          patientId: "p1",
          description: "Pendiente",
          completionStatus: "not_completed",
          completedAt: null,
          completionNote: null,
          dueDate: "2026-05-20",
          responsibleUserId: null,
          recordStatus: "valid",
          correctionReason: null,
          version: 1,
        },
        version: 1,
      },
      provisional: null,
      operations: [],
    },
  ]);
  assert.equal(actions.pending.length, 1);
  assert.equal(actions.completed.length, 1);

  const reviews = sortCareReviews([
    {
      accepted: {
        state: {
          reviewId: "r1",
          planId: "pl1",
          patientId: "p1",
          reviewedAt: "2026-05-01T10:00:00Z",
          summary: "Primera",
          findings: null,
          nextReviewDate: null,
          recordStatus: "valid",
          correctionReason: null,
          version: 1,
        },
        version: 1,
      },
      provisional: null,
      operations: [],
    },
    {
      accepted: {
        state: {
          reviewId: "r2",
          planId: "pl1",
          patientId: "p1",
          reviewedAt: "2026-05-10T10:00:00Z",
          summary: "Reciente",
          findings: null,
          nextReviewDate: null,
          recordStatus: "valid",
          correctionReason: null,
          version: 1,
        },
        version: 1,
      },
      provisional: null,
      operations: [],
    },
  ]);
  assert.equal(reviews[0].accepted.state.reviewId, "r2");
});

test("3C helpers: isProvisionalOverdueLocal y groupPlanAlternatives sin finanzas", () => {
  assert.equal(
    isProvisionalOverdueLocal(
      {
        clinicalLifecycleStatus: "in_progress_provisional",
        provisionalDueDate: "2026-12-01",
      },
      "2026-12-14",
    ),
    true,
  );
  assert.equal(
    isProvisionalOverdueLocal(
      {
        clinicalLifecycleStatus: "in_progress_provisional",
        provisionalDueDate: "2026-12",
      },
      "2026-12-14",
    ),
    false,
  );
  assert.equal(
    isProvisionalOverdueLocal(
      {
        clinicalLifecycleStatus: "completed",
        provisionalDueDate: "2026-12-01",
      },
      "2026-12-14",
    ),
    false,
  );

  const grouped = groupPlanAlternatives(
    [
      {
        accepted: {
          version: 1,
          state: {
            planId: "p2",
            patientId: "pt1",
            title: "Plan B · Puente",
            encounterId: null,
            conditionId: null,
            planStatus: "active",
            statusReason: null,
            purpose: null,
            startDate: null,
            expectedEndDate: null,
            capturedAtLocal: null,
            alternativeGroupId: "grp-1",
            alternativeLabel: "plan_b",
            isSelectedAlternative: false,
            recordStatus: "valid",
            correctionReason: null,
            version: 1,
          },
        },
        provisional: null,
        operations: [],
      },
      {
        accepted: {
          version: 1,
          state: {
            planId: "p1",
            patientId: "pt1",
            title: "Plan A · Implante",
            encounterId: null,
            conditionId: null,
            planStatus: "active",
            statusReason: null,
            purpose: null,
            startDate: null,
            expectedEndDate: null,
            capturedAtLocal: null,
            alternativeGroupId: "grp-1",
            alternativeLabel: "plan_a",
            isSelectedAlternative: true,
            recordStatus: "valid",
            correctionReason: null,
            version: 1,
          },
        },
        provisional: null,
        operations: [],
      },
    ],
    "grp-1",
  );
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].alternativeLabel, "plan_a");
  assert.equal(grouped[0].isSelectedAlternative, true);
});

test("vademecum-medication-helpers construye opciones conservando orden, calma mayúsculas y vincula monografías", () => {
  const options = buildVademecumMedicationOptions(
    [
      {
        id: "amoxicilina",
        name: "AMOXICILINA",
        sismedAliases: ["AMOXICILINA", "Amoxil"],
        atc: { code: "J01CA04", description: "Penicilinas de amplio espectro" },
        review: { status: "reviewed", date: null, reviewer: null },
      },
    ],
    [
      {
        registrationNumber: "E.F.12345",
        name: "AMOXIDUO 500 MG",
        activeIngredientText: "AMOXICILINA TRIHIDRATO",
        approvedAt: "2020-01-01",
        validUntil: "2028-01-01",
        representative: "Rep",
        manufacturer: "LABORATORIOS EJEMPLO C.A.",
        monographIds: [],
        combinationMonographIds: ["amoxicilina"],
        canonicalIngredientIds: [],
        ingredientLinkStatus: "complete",
        ingredientResolution: "source_text",
        productReference: null,
      },
    ],
  );

  assert.equal(options.length, 2);
  assert.equal(options[0].key, "m:amoxicilina");
  assert.equal(options[0].label, "Amoxicilina");
  assert.equal(options[0].monographId, "amoxicilina");
  assert.match(options[0].subtitle, /Penicilinas de amplio espectro/);
  assert.match(options[0].subtitle, /Amoxil/);

  assert.equal(options[1].key, "p:E.F.12345");
  assert.equal(options[1].label, "Amoxiduo 500 mg");
  assert.equal(options[1].monographId, "amoxicilina");
  assert.match(options[1].subtitle, /Laboratorios ejemplo C\.A\./);
  assert.ok(options[1].label.length <= 180);
});

test("vademecum-medication-helpers prioriza posología según edad y extrae presentación dentro de 180 caracteres", () => {
  const refNow = new Date(2026, 11, 26);
  assert.equal(isPediatricPatientByBirthDate("2020-05-01", refNow), true);
  assert.equal(isPediatricPatientByBirthDate("1995-05-01", refNow), false);
  assert.equal(isPediatricPatientByBirthDate(null, refNow), null);

  const posologies = [
    {
      population: "Adultos",
      indication: "Infección respiratoria",
      specificIndication: null,
      pharmaceuticalForm: "Cápsulas",
      route: "ORAL",
      usualDose: "500 mg",
      maximumFrequency: "Cada 8 horas",
      commonAdjustments: null,
      monitoring: null,
    },
    {
      population: "Pediatría",
      indication: "Otitis media",
      specificIndication: null,
      pharmaceuticalForm: "Suspensión oral",
      route: "ORAL",
      usualDose: "40-90 mg/kg/día divididos en dosis según criterio clínico",
      maximumFrequency: "Cada 8 a 12 horas",
      commonAdjustments: null,
      monitoring: null,
    },
  ];

  const pedRanked = rankMonographPosologies(posologies, true);
  assert.equal(pedRanked[0].posology.population, "Pediatría");
  assert.equal(pedRanked[0].matchesPatientAge, true);
  assert.equal(pedRanked[0].fields.routeDescription, "Oral");
  assert.equal(pedRanked[0].fields.frequencyDescription, "Cada 8 a 12 horas");

  const adultRanked = rankMonographPosologies(posologies, false);
  assert.equal(adultRanked[0].posology.population, "Adultos");

  const autofill = extractPosologyAutofill({
    ...posologies[0],
    usualDose: "Dosis ".repeat(60),
  });
  assert.ok(autofill.doseDescription.length <= 180);

  const formAutofill = extractFormPresentationAutofill({
    substance: "Amoxicilina",
    pharmaceuticalForm: "SUSPENSIÓN ORAL",
    concentration: "250 MG/5 ML",
  });
  assert.equal(formAutofill.doseDescription, "250 mg/5 ml · Suspensión oral");

  const vademecumField = readFileSync("src/features/clinical/ClinicalVademecumMedicationField.tsx", "utf8");
  assert.match(vademecumField, /userEditedRef\s*=\s*useRef\(false\)/);
});

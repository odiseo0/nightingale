import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activeAllergiesOf,
  activeConditionsOf,
  baseOfClinical,
  canReadChartSection,
  canWriteChartSection,
  filterHistoryReferences,
  formatClinicalAge,
  hasAnyClinicalRead,
  isDentistryModuleEnabled,
  isEditableRisk,
  isPediatricsModuleEnabled,
  isValidClinicalDate,
  resolveRequestedSection,
  toggleSpecialtyModule,
  visibleChartSectionGroups,
} from "../../src/features/clinical/record-helpers.ts";

const emptyPermissions = {
  clinicalProfile: "none",
  conditions: "none",
  allergies: "none",
  encounters: "none",
  notes: "none",
  measurements: "none",
  immunizations: "none",
  antecedents: "none",
  carePlans: "none",
  declaredMedications: "none",
  diagnosticReports: "none",
  specialtyTemplates: "none",
};

test("permisos independientes por sección ocultan secciones denegadas y bloquean enlaces directos", () => {
  assert.equal(hasAnyClinicalRead(emptyPermissions), false);
  assert.deepEqual(visibleChartSectionGroups(emptyPermissions), []);
  assert.equal(resolveRequestedSection("allergies", emptyPermissions).denied, true);

  const partial = {
    ...emptyPermissions,
    allergies: "read",
    encounters: "read_write",
    specialtyTemplates: "read",
  };
  assert.equal(hasAnyClinicalRead(partial), true);
  assert.equal(canReadChartSection(partial, "allergies"), true);
  assert.equal(canWriteChartSection(partial, "allergies"), false);
  assert.equal(canReadChartSection(partial, "encounters"), true);
  assert.equal(canWriteChartSection(partial, "encounters"), true);
  assert.equal(canReadChartSection(partial, "conditions"), false);
  assert.equal(canReadChartSection(partial, "dental"), true);

  const deepLinkDenied = resolveRequestedSection("conditions", partial);
  assert.equal(deepLinkDenied.section, "conditions");
  assert.equal(deepLinkDenied.denied, true);

  const deepLinkAllowed = resolveRequestedSection("encounters", partial);
  assert.equal(deepLinkAllowed.section, "encounters");
  assert.equal(deepLinkAllowed.denied, false);

  const ids = visibleChartSectionGroups(partial).flatMap((g) => g.items.map((i) => i.id));
  assert.deepEqual(ids, [
    "overview",
    "history",
    "allergies",
    "encounters",
    "specialtyTemplates",
    "dental",
  ]);
});

test("módulos por cuenta aíslan Odontología y Pediatría y conservan submódulos con padre", () => {
  const full = {
    ...emptyPermissions,
    encounters: "read_write",
    specialtyTemplates: "read_write",
  };

  assert.equal(isDentistryModuleEnabled(["dentistry"]), true);
  assert.equal(isPediatricsModuleEnabled(["dentistry"]), false);
  assert.equal(isPediatricsModuleEnabled(["pediatrics"]), true);
  assert.equal(isDentistryModuleEnabled(["pediatrics"]), false);
  assert.equal(isPediatricsModuleEnabled(["pediatric_dentistry"]), true);
  assert.equal(isDentistryModuleEnabled(["pediatric_dentistry"]), true);

  assert.deepEqual(toggleSpecialtyModule([], "neonatology", true), []);
  assert.deepEqual(
    toggleSpecialtyModule(["pediatrics", "neonatology"], "pediatrics", false),
    [],
  );

  const pedOnlyIds = visibleChartSectionGroups(full, true, null, false).flatMap((g) =>
    g.items.map((i) => i.id),
  );
  assert.equal(pedOnlyIds.includes("pediatric"), true);
  assert.equal(pedOnlyIds.includes("dental"), false);

  const dentalOnlyIds = visibleChartSectionGroups(full, false, null, true).flatMap((g) =>
    g.items.map((i) => i.id),
  );
  assert.equal(dentalOnlyIds.includes("dental"), true);
  assert.equal(dentalOnlyIds.includes("pediatric"), false);
});

test("condiciones y alergias activas excluyen refutadas, anuladas e inactivas", () => {
  const condRows = [
    {
      accepted: {
        state: {
          conditionId: "c1",
          patientId: "p1",
          name: "Hipertensión",
          clinicalStatus: "active",
          verificationStatus: "confirmed",
          sourceType: "professional",
          onsetDate: "2024-01-10",
          abatementDate: null,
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
          conditionId: "c2",
          patientId: "p1",
          name: "Asma descartada",
          clinicalStatus: "active",
          verificationStatus: "refuted",
          sourceType: "professional",
          onsetDate: null,
          abatementDate: null,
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
          conditionId: "c3",
          patientId: "p1",
          name: "Anulada",
          clinicalStatus: "active",
          verificationStatus: "entered-in-error",
          sourceType: "unknown",
          onsetDate: null,
          abatementDate: null,
          correctionReason: "Error",
          version: 2,
        },
        version: 2,
      },
      provisional: null,
      operations: [],
    },
  ];
  assert.equal(activeConditionsOf(condRows).length, 1);
  assert.equal(isEditableRisk("confirmed"), true);
  assert.equal(isEditableRisk("entered-in-error"), false);

  const allergyRows = [
    {
      accepted: null,
      provisional: {
        state: {
          allergyId: "a1",
          patientId: "p1",
          substance: "Penicilina",
          type: "allergy",
          reactionDescription: "Urticaria",
          clinicalStatus: "active",
          verificationStatus: "unconfirmed",
          sourceType: "patient",
          onsetDate: null,
          lastOccurrenceDate: null,
          correctionReason: null,
          version: 1,
        },
        operationId: "op-1",
        expectedVersion: 0,
      },
      operations: [],
    },
    {
      accepted: {
        state: {
          allergyId: "a2",
          patientId: "p1",
          substance: "Látex",
          type: "allergy",
          reactionDescription: null,
          clinicalStatus: "resolved",
          verificationStatus: "confirmed",
          sourceType: "professional",
          onsetDate: null,
          lastOccurrenceDate: null,
          correctionReason: null,
          version: 1,
        },
        version: 1,
      },
      provisional: null,
      operations: [],
    },
  ];
  assert.equal(activeAllergiesOf(allergyRows).length, 1);
});

test("baseOfClinical prioriza operación provisional antes que versión aceptada", () => {
  assert.deepEqual(
    baseOfClinical({
      accepted: { state: {}, version: 2 },
      provisional: { state: {}, operationId: "op-9", expectedVersion: 2 },
      operations: [],
    }),
    { operationId: "op-9" },
  );
  assert.deepEqual(
    baseOfClinical({
      accepted: { state: {}, version: 3 },
      provisional: null,
      operations: [],
    }),
    { acceptedVersion: 3 },
  );
  assert.equal(
    baseOfClinical({
      accepted: { state: {}, version: 0 },
      provisional: null,
      operations: [],
    }),
    undefined,
  );
});

test("fechas clínicas parciales, edad y filtros de historial funcionan con precisión", () => {
  assert.equal(isValidClinicalDate("2024"), true);
  assert.equal(isValidClinicalDate("2024-02"), true);
  assert.equal(isValidClinicalDate("2024-02-29"), true);
  assert.equal(isValidClinicalDate("2025-02-29"), false);
  assert.equal(isValidClinicalDate("2024-13"), false);

  assert.equal(formatClinicalAge("2026-01-15", null, "2026-06-20"), "5 meses");
  assert.equal(formatClinicalAge("2000-06-20", 26, "2026-06-20"), "26 años");

  const refs = [
    {
      entityType: "allergy",
      entityId: "a1",
      patientId: "p1",
      sourceSection: "allergies",
      occurredAt: "2026-05-10",
      datePrecision: "day",
      version: 1,
      recordStatus: "confirmed",
    },
    {
      entityType: "encounter",
      entityId: "e1",
      patientId: "p1",
      sourceSection: "encounters",
      occurredAt: "2026-04-01T10:00:00Z",
      datePrecision: "minute",
      version: 1,
      recordStatus: "valid",
    },
  ];
  assert.equal(
    filterHistoryReferences(refs, {
      query: "alergia",
      sourceSection: "all",
      from: "",
      to: "",
    }).length,
    1,
  );
  assert.equal(
    filterHistoryReferences(refs, {
      query: "",
      sourceSection: "all",
      from: "2026-05-01",
      to: "2026-05-31",
    }).length,
    1,
  );
});

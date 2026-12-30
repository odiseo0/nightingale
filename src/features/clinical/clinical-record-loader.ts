import type { SpecialtyModule } from "../../shared/api/account";
import * as api from "../../shared/api/clinical";
import {
  listClinicalDocuments,
  type ClinicalDocumentView,
} from "../../shared/api/clinical-documents";
import { civilToday } from "../appointments/presentation";
import { canReadSection, clinicalErrorMessage } from "./presentation";
import {
  isAdolescentMedicineModuleEnabled,
  isDentistryModuleEnabled,
  isPediatricsModuleEnabled,
  type ChartSectionId,
} from "./record-helpers";

export interface ClinicalSectionSetters {
  setClinicalProfile: (v: api.ClinicalProfileState | null) => void;
  setClinicalProfileView: (v: api.EntityView<api.ClinicalProfileState> | null) => void;
  setConditions: (v: api.EntityView<api.ConditionState>[]) => void;
  setConditionReview: (v: api.SectionReviewView | null) => void;
  setAllergies: (v: api.EntityView<api.AllergyState>[]) => void;
  setAllergyReview: (v: api.SectionReviewView | null) => void;
  setEncounters: (v: api.EntityView<api.EncounterState>[]) => void;
  setLastVisit: (v: api.LastVisitState | null) => void;
  setHasExtraPediatricHistory: (v: boolean) => void;
  setMeasurementsSummary: (v: api.MeasurementState[]) => void;
  setMeasurements: (v: api.EntityView<api.MeasurementState>[]) => void;
  setNotes: (v: api.EntityView<api.NoteState>[]) => void;
  setAntecedents: (v: api.EntityView<api.AntecedentState>[]) => void;
  setImmunizations: (v: api.EntityView<api.ImmunizationState>[]) => void;
  setDeclaredMedications: (v: api.EntityView<api.DeclaredMedicationState>[]) => void;
  setCarePlans: (v: api.EntityView<api.CarePlanState>[]) => void;
  setDiagnosticReports: (v: api.EntityView<api.DiagnosticReportState>[]) => void;
  setSpecialtyTemplates: (v: api.EntityView<api.SpecialtyTemplateState>[]) => void;
  setSpecialtyTemplateVersions: (v: api.SpecialtyTemplateState[]) => void;
  setSpecialtyRecords: (v: api.EntityView<api.SpecialtyRecordState>[]) => void;
  setDentalFindings: (v: api.EntityView<api.DentalFindingState>[]) => void;
  setHasExtraDentalHistory: (v: boolean) => void;
  setClinicalDocuments: (v: ClinicalDocumentView[]) => void;
  setHistory: (v: api.HistoryPage | null) => void;
}

export const ALL_LOADER_SECTIONS: readonly ChartSectionId[] = [
  "clinicalProfile",
  "conditions",
  "allergies",
  "encounters",
  "measurements",
  "notes",
  "antecedents",
  "immunizations",
  "declaredMedications",
  "carePlans",
  "diagnosticReports",
  "specialtyTemplates",
  "dental",
  "clinicalDocuments",
  "history",
];

/** Carga en paralelo (`Promise.all`) todas las secciones elegibles o solo un subconjunto selectivo. */
export async function loadClinicalSectionsInParallel(params: {
  patientId: string;
  perms: api.ClinicalPermissions;
  docPerms: api.ClinicalDocumentPermissions | null;
  accountModules: SpecialtyModule[];
  resolvedZone: string;
  stale: (section: ChartSectionId) => boolean;
  setters: ClinicalSectionSetters;
  onlySections?: ChartSectionId[];
}): Promise<Partial<Record<ChartSectionId, string>>> {
  const {
    patientId,
    perms,
    docPerms,
    accountModules,
    resolvedZone,
    stale,
    setters,
    onlySections,
  } = params;
  const want = (sec: ChartSectionId) => !onlySections || onlySections.includes(sec);
  const nextErrors: Partial<Record<ChartSectionId, string>> = {};
  const todayIso = civilToday(resolvedZone);
  const tasks: Promise<void>[] = [];

  if (want("clinicalProfile") && canReadSection(perms.clinicalProfile)) {
    tasks.push(
      Promise.all([
        api.getClinicalProfile(patientId, todayIso) as Promise<api.ClinicalProfileState>,
        (api.getClinicalProfileView(patientId) as Promise<api.EntityView<api.ClinicalProfileState>>).catch(
          () => null,
        ),
      ])
        .then(([prof, profView]) => {
          if (stale("clinicalProfile")) return;
          setters.setClinicalProfile(prof);
          setters.setClinicalProfileView(profView);
        })
        .catch((err: unknown) => {
          if (!stale("clinicalProfile")) nextErrors.clinicalProfile = clinicalErrorMessage(err);
        }),
    );
  }

  if (want("conditions") && canReadSection(perms.conditions)) {
    tasks.push(
      Promise.all([
        api.listConditions(patientId) as Promise<api.EntityView<api.ConditionState>[]>,
        api.getSectionReview(patientId, "conditions"),
      ])
        .then(([condRows, condRev]) => {
          if (stale("conditions")) return;
          setters.setConditions(condRows);
          setters.setConditionReview(condRev);
        })
        .catch((err: unknown) => {
          if (!stale("conditions")) nextErrors.conditions = clinicalErrorMessage(err);
        }),
    );
  }

  if (want("allergies") && canReadSection(perms.allergies)) {
    tasks.push(
      Promise.all([
        api.listAllergies(patientId) as Promise<api.EntityView<api.AllergyState>[]>,
        api.getSectionReview(patientId, "allergies"),
      ])
        .then(([allergyRows, allergyRev]) => {
          if (stale("allergies")) return;
          setters.setAllergies(allergyRows);
          setters.setAllergyReview(allergyRev);
        })
        .catch((err: unknown) => {
          if (!stale("allergies")) nextErrors.allergies = clinicalErrorMessage(err);
        }),
    );
  }

  if (want("encounters") && canReadSection(perms.encounters)) {
    const checkExtraPed =
      !isPediatricsModuleEnabled(accountModules) ||
      !isAdolescentMedicineModuleEnabled(accountModules);
    tasks.push(
      Promise.all([
        api.listEncounters(patientId) as Promise<api.EntityView<api.EncounterState>[]>,
        api.getLastVisit(patientId) as Promise<api.LastVisitState>,
        checkExtraPed ? api.listPediatricDevelopment(patientId).catch(() => []) : Promise.resolve([]),
        checkExtraPed ? api.listPediatricScreenings(patientId).catch(() => []) : Promise.resolve([]),
        checkExtraPed
          ? api.listPediatricAdolescentAssessments(patientId).catch(() => [])
          : Promise.resolve([]),
        checkExtraPed ? api.listPediatricPhysicalExams(patientId).catch(() => []) : Promise.resolve([]),
      ])
        .then(([encRows, last, devRows, scrRows, adoRows, peRows]) => {
          if (stale("encounters")) return;
          setters.setEncounters(encRows);
          setters.setLastVisit(last);
          setters.setHasExtraPediatricHistory(
            devRows.length > 0 || scrRows.length > 0 || adoRows.length > 0 || peRows.length > 0,
          );
        })
        .catch((err: unknown) => {
          if (!stale("encounters")) nextErrors.encounters = clinicalErrorMessage(err);
        }),
    );
  }

  if (want("measurements") && canReadSection(perms.measurements)) {
    tasks.push(
      Promise.all([
        api.getMeasurementSummary(patientId) as Promise<api.MeasurementState[]>,
        api.listMeasurementViews(patientId).catch(() => []),
      ])
        .then(([summary, measViews]) => {
          if (stale("measurements")) return;
          setters.setMeasurementsSummary(summary);
          setters.setMeasurements(measViews);
        })
        .catch((err: unknown) => {
          if (!stale("measurements")) nextErrors.measurements = clinicalErrorMessage(err);
        }),
    );
  }

  if (want("notes") && canReadSection(perms.notes)) {
    tasks.push(
      (api.listNotes(patientId) as Promise<api.EntityView<api.NoteState>[]>)
        .then((noteRows) => {
          if (!stale("notes")) setters.setNotes(noteRows);
        })
        .catch((err: unknown) => {
          if (!stale("notes")) nextErrors.notes = clinicalErrorMessage(err);
        }),
    );
  }

  if (want("antecedents") && canReadSection(perms.antecedents)) {
    tasks.push(
      (api.listAntecedents(patientId) as Promise<api.EntityView<api.AntecedentState>[]>)
        .then((antRows) => {
          if (!stale("antecedents")) setters.setAntecedents(antRows);
        })
        .catch((err: unknown) => {
          if (!stale("antecedents")) nextErrors.antecedents = clinicalErrorMessage(err);
        }),
    );
  }

  if (want("immunizations") && canReadSection(perms.immunizations)) {
    tasks.push(
      (api.listImmunizations(patientId) as Promise<api.EntityView<api.ImmunizationState>[]>)
        .then((immRows) => {
          if (!stale("immunizations")) setters.setImmunizations(immRows);
        })
        .catch((err: unknown) => {
          if (!stale("immunizations")) nextErrors.immunizations = clinicalErrorMessage(err);
        }),
    );
  }

  if (want("declaredMedications") && canReadSection(perms.declaredMedications)) {
    tasks.push(
      (api.listDeclaredMedications(patientId) as Promise<api.EntityView<api.DeclaredMedicationState>[]>)
        .then((medRows) => {
          if (!stale("declaredMedications")) setters.setDeclaredMedications(medRows);
        })
        .catch((err: unknown) => {
          if (!stale("declaredMedications")) nextErrors.declaredMedications = clinicalErrorMessage(err);
        }),
    );
  }

  if (want("carePlans") && canReadSection(perms.carePlans)) {
    tasks.push(
      (api.listCarePlans(patientId) as Promise<api.EntityView<api.CarePlanState>[]>)
        .then((planRows) => {
          if (!stale("carePlans")) setters.setCarePlans(planRows);
        })
        .catch((err: unknown) => {
          if (!stale("carePlans")) nextErrors.carePlans = clinicalErrorMessage(err);
        }),
    );
  }

  if (want("diagnosticReports") && canReadSection(perms.diagnosticReports)) {
    tasks.push(
      (api.listDiagnosticReports(patientId) as Promise<api.EntityView<api.DiagnosticReportState>[]>)
        .then((reportRows) => {
          if (!stale("diagnosticReports")) setters.setDiagnosticReports(reportRows);
        })
        .catch((err: unknown) => {
          if (!stale("diagnosticReports")) nextErrors.diagnosticReports = clinicalErrorMessage(err);
        }),
    );
  }

  if (want("specialtyTemplates") && canReadSection(perms.specialtyTemplates)) {
    tasks.push(
      Promise.all([
        api.listSpecialtyTemplates() as Promise<api.EntityView<api.SpecialtyTemplateState>[]>,
        api.listSpecialtyTemplateVersions().catch(() => []),
        api.listSpecialtyRecords(patientId) as Promise<api.EntityView<api.SpecialtyRecordState>[]>,
      ])
        .then(([tplRows, tplVers, recRows]) => {
          if (stale("specialtyTemplates")) return;
          setters.setSpecialtyTemplates(tplRows);
          setters.setSpecialtyTemplateVersions(tplVers);
          setters.setSpecialtyRecords(recRows);
        })
        .catch((err: unknown) => {
          if (!stale("specialtyTemplates")) nextErrors.specialtyTemplates = clinicalErrorMessage(err);
        }),
    );
  }

  if (want("dental") && canReadSection(perms.specialtyTemplates)) {
    const checkExtraDental = !isDentistryModuleEnabled(accountModules);
    tasks.push(
      Promise.all([
        api.listDentalFindings(patientId) as Promise<api.EntityView<api.DentalFindingState>[]>,
        checkExtraDental
          ? api.listDentalPeriodontalCharts(patientId).catch(() => [])
          : Promise.resolve([]),
        checkExtraDental
          ? api.listDentalSessionNotes(patientId).catch(() => [])
          : Promise.resolve([]),
        checkExtraDental
          ? api.listDentalLabOrders(patientId).catch(() => [])
          : Promise.resolve([]),
        checkExtraDental
          ? api.listPediatricDentalPreventive(patientId).catch(() => [])
          : Promise.resolve([]),
      ])
        .then(([dentalRows, perioRows, sessionRows, labRows, prevRows]) => {
          if (stale("dental")) return;
          setters.setDentalFindings(dentalRows);
          setters.setHasExtraDentalHistory(
            perioRows.length > 0 ||
              sessionRows.length > 0 ||
              labRows.length > 0 ||
              prevRows.length > 0,
          );
        })
        .catch((err: unknown) => {
          if (!stale("dental")) nextErrors.dental = clinicalErrorMessage(err);
        }),
    );
  }

  if (want("clinicalDocuments") && docPerms?.clinicalDocumentsRead === "granted") {
    tasks.push(
      listClinicalDocuments({ patientId })
        .then((docRows) => {
          if (!stale("clinicalDocuments")) setters.setClinicalDocuments(docRows);
        })
        .catch((err: unknown) => {
          if (!stale("clinicalDocuments")) nextErrors.clinicalDocuments = clinicalErrorMessage(err);
        }),
    );
  }

  if (want("history")) {
    tasks.push(
      (api.getClinicalHistory({ patientId, page: 1, shows: 200 }) as Promise<api.HistoryPage>)
        .then((hist) => {
          if (stale("history")) return;
          // Conserva referencias tipadas (sourceSection) para estado actual local, no una historia completa.
          const filteredItems = hist.items.filter((item) => Boolean(item.sourceSection));
          setters.setHistory({ ...hist, items: filteredItems });
        })
        .catch((err: unknown) => {
          if (!stale("history")) nextErrors.history = clinicalErrorMessage(err);
        }),
    );
  }

  await Promise.all(tasks);
  return nextErrors;
}

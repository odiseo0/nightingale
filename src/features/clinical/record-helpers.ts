import type { SpecialtyModule } from "../../shared/api/account.ts";
import type {
  AllergyClinicalStatus,
  AllergyReactionSeverity,
  AllergyState,
  AllergyType,
  AllergyVerificationStatus,
  BloodTypeRh,
  ClinicalDocumentPermissions,
  ClinicalLevel,
  ClinicalPermissions,
  ClinicalProfileState,
  ConditionClinicalStatus,
  ConditionState,
  ConditionVerificationStatus,
  DeliveryMode,
  EditBase,
  EntityView,
  HistoryReference,
  InformationStatus,
  SectionReviewView,
  SexAtBirth,
  SourceType,
} from "../../shared/api/clinical.ts";
import type { IdentifierState, ProfileState } from "../../shared/api/patients.ts";
import { safeFormatDateTime, safeTimeZone } from "../../shared/ui/format.ts";

export type ChartSectionId =
  | "overview"
  | "history"
  | "clinicalProfile"
  | "conditions"
  | "allergies"
  | "antecedents"
  | "immunizations"
  | "encounters"
  | "notes"
  | "measurements"
  | "declaredMedications"
  | "carePlans"
  | "diagnosticReports"
  | "specialtyTemplates"
  | "clinicalDocuments"
  | "dental"
  | "pediatric";

export type ProfileHubSectionId =
  | "clinicalProfile"
  | "allergies"
  | "conditions"
  | "antecedents"
  | "immunizations";

export const PROFILE_HUB_SECTIONS: readonly ProfileHubSectionId[] = [
  "clinicalProfile",
  "allergies",
  "conditions",
  "antecedents",
  "immunizations",
];

export function isProfileHubSection(section: ChartSectionId): section is ProfileHubSectionId {
  return (PROFILE_HUB_SECTIONS as readonly string[]).includes(section);
}

export function hasAnyProfileHubRead(permissions: ClinicalPermissions | null): boolean {
  if (!permissions) return false;
  return PROFILE_HUB_SECTIONS.some((id) => canReadChartSection(permissions, id));
}

export type ChartGlyph =
  | "overview"
  | "profile"
  | "clock"
  | "pediatric"
  | "encounters"
  | "notes"
  | "measurements"
  | "medications"
  | "carePlans"
  | "reports"
  | "documents"
  | "specialty"
  | "dental";

export interface ChartSectionItem {
  id: ChartSectionId;
  label: string;
  glyph: ChartGlyph;
}

export interface ChartSectionGroup {
  label?: string;
  items: ChartSectionItem[];
}

export const CHART_SECTION_GROUPS: ChartSectionGroup[] = [
  {
    items: [
      { id: "overview", label: "Resumen clínico", glyph: "overview" },
      { id: "clinicalProfile", label: "Perfil clínico", glyph: "profile" },
      { id: "history", label: "Historial", glyph: "clock" },
    ],
  },
  {
    label: "Atención y seguimiento",
    items: [
      { id: "encounters", label: "Atenciones", glyph: "encounters" },
      { id: "notes", label: "Notas", glyph: "notes" },
      { id: "measurements", label: "Mediciones", glyph: "measurements" },
      { id: "declaredMedications", label: "Medicación", glyph: "medications" },
      { id: "carePlans", label: "Planes de cuidados", glyph: "carePlans" },
      { id: "diagnosticReports", label: "Informes diagnósticos", glyph: "reports" },
      { id: "clinicalDocuments", label: "Documentos clínicos", glyph: "documents" },
      { id: "specialtyTemplates", label: "Registros de especialidad", glyph: "specialty" },
    ],
  },
];

export const CHART_SECTION_LABELS: Record<ChartSectionId, string> = {
  overview: "Resumen clínico",
  clinicalProfile: "Perfil clínico",
  conditions: "Condiciones",
  allergies: "Alergias e intolerancias",
  antecedents: "Antecedentes",
  immunizations: "Vacunas",
  history: "Historial",
  pediatric: "Pediatría",
  encounters: "Atenciones",
  notes: "Notas",
  measurements: "Mediciones",
  declaredMedications: "Medicación",
  carePlans: "Planes de cuidados",
  diagnosticReports: "Informes diagnósticos",
  clinicalDocuments: "Documentos clínicos",
  specialtyTemplates: "Registros de especialidad",
  dental: "Odontología",
};

const ALL_CHART_SECTIONS = new Set<ChartSectionId>(
  Object.keys(CHART_SECTION_LABELS) as ChartSectionId[],
);

export interface ChartSectionPair {
  primary: ChartSectionId;
  secondary: ChartSectionId;
  combinedLabel: string;
  ariaLabel: string;
}

export const CHART_SECTION_PAIRS: readonly ChartSectionPair[] = [
  {
    primary: "encounters",
    secondary: "notes",
    combinedLabel: "Atenciones y notas",
    ariaLabel: "Atenciones y notas clínicas",
  },
  {
    primary: "declaredMedications",
    secondary: "carePlans",
    combinedLabel: "Medicación y planes",
    ariaLabel: "Medicación y planes de cuidados",
  },
  {
    primary: "diagnosticReports",
    secondary: "clinicalDocuments",
    combinedLabel: "Estudios y documentos",
    ariaLabel: "Informes diagnósticos y documentos clínicos",
  },
];

export function findSectionPair(section: ChartSectionId): ChartSectionPair | null {
  return (
    CHART_SECTION_PAIRS.find(
      (pair) => pair.primary === section || pair.secondary === section,
    ) ?? null
  );
}

export function canonicalNavSection(
  section: ChartSectionId,
  permissions: ClinicalPermissions | null,
  docPermissions: ClinicalDocumentPermissions | null = null,
): ChartSectionId {
  if (isProfileHubSection(section)) return "clinicalProfile";
  const pair = findSectionPair(section);
  if (
    pair &&
    section === pair.secondary &&
    canReadChartSection(permissions, pair.primary, docPermissions)
  ) {
    return pair.primary;
  }
  return section;
}

export function hasAnyClinicalRead(
  permissions: ClinicalPermissions | null,
  docPermissions: ClinicalDocumentPermissions | null = null,
): boolean {
  if (docPermissions?.clinicalDocumentsRead === "granted") return true;
  if (!permissions) return false;
  return Object.values(permissions).some((level) => level !== "none");
}

export function permissionKeyForSection(
  section: ChartSectionId,
): keyof ClinicalPermissions | null {
  if (
    section === "overview" ||
    section === "history" ||
    section === "clinicalDocuments"
  ) {
    return null;
  }
  if (section === "dental") return "specialtyTemplates";
  if (section === "pediatric") return "encounters";
  return section;
}

export function sectionLevel(
  permissions: ClinicalPermissions | null,
  section: ChartSectionId,
  docPermissions: ClinicalDocumentPermissions | null = null,
): ClinicalLevel {
  if (section === "clinicalDocuments") {
    return docPermissions?.clinicalDocumentsRead === "granted" ? "read" : "none";
  }
  if (section === "overview" || section === "history") {
    return hasAnyClinicalRead(permissions, docPermissions) ? "read" : "none";
  }
  if (!permissions) return "none";
  const key = permissionKeyForSection(section);
  if (!key) return "none";
  return permissions[key] ?? "none";
}

export function canReadChartSection(
  permissions: ClinicalPermissions | null,
  section: ChartSectionId,
  docPermissions: ClinicalDocumentPermissions | null = null,
): boolean {
  return sectionLevel(permissions, section, docPermissions) !== "none";
}

export function canWriteChartSection(
  permissions: ClinicalPermissions | null,
  section: ChartSectionId,
): boolean {
  return sectionLevel(permissions, section) === "read_write";
}

export const SPECIALTY_SUBMODULE_PARENTS: Partial<Record<SpecialtyModule, SpecialtyModule>> = {
  neonatology: "pediatrics",
  adolescent_medicine: "pediatrics",
  orthodontics: "dentistry",
  endodontics: "dentistry",
};

export function isPediatricsModuleEnabled(
  modules: readonly SpecialtyModule[] | null | undefined,
): boolean {
  if (!modules?.length) return false;
  return modules.includes("pediatrics") || modules.includes("pediatric_dentistry");
}

export function isAdolescentMedicineModuleEnabled(
  modules: readonly SpecialtyModule[] | null | undefined,
): boolean {
  return Boolean(modules?.includes("adolescent_medicine"));
}

export function isDentistryModuleEnabled(
  modules: readonly SpecialtyModule[] | null | undefined,
): boolean {
  if (!modules?.length) return false;
  return modules.includes("dentistry") || modules.includes("pediatric_dentistry");
}

export function isPediatricDentistryComposed(
  modules: readonly SpecialtyModule[] | null | undefined,
): boolean {
  if (!modules?.length) return false;
  return (
    modules.includes("pediatric_dentistry") ||
    (modules.includes("pediatrics") && modules.includes("dentistry"))
  );
}

export const SPECIALTY_CLUSTERS: {
  id: SpecialtyModule;
  label: string;
  parent: SpecialtyModule | null;
  parentLabel: string | null;
}[][] = [
  [
    { id: "pediatrics", label: "Pediatría", parent: null, parentLabel: null },
    { id: "neonatology", label: "Neonatología", parent: "pediatrics", parentLabel: "Pediatría" },
    { id: "adolescent_medicine", label: "Medicina del Adolescente", parent: "pediatrics", parentLabel: "Pediatría" },
  ],
  [
    { id: "dentistry", label: "Odontología", parent: null, parentLabel: null },
    { id: "orthodontics", label: "Ortodoncia", parent: "dentistry", parentLabel: "Odontología" },
    { id: "endodontics", label: "Endodoncia", parent: "dentistry", parentLabel: "Odontología" },
  ],
  [
    { id: "pediatric_dentistry", label: "Odontopediatría · Activa Pediatría y Odontología", parent: null, parentLabel: null },
  ],
];

export function toggleSpecialtyModule(
  current: readonly SpecialtyModule[],
  module: SpecialtyModule,
  enabled: boolean,
): SpecialtyModule[] {
  const next = new Set<SpecialtyModule>(current);
  if (enabled) {
    const parent = SPECIALTY_SUBMODULE_PARENTS[module];
    if (parent && !next.has(parent)) {
      return [...current];
    }
    next.add(module);
  } else {
    next.delete(module);
    for (const [sub, parent] of Object.entries(SPECIALTY_SUBMODULE_PARENTS) as [
      SpecialtyModule,
      SpecialtyModule,
    ][]) {
      if (parent === module) {
        next.delete(sub);
      }
    }
  }
  return Array.from(next);
}

export function defaultChartSectionForModules(
  permissions: ClinicalPermissions | null,
  docPermissions: ClinicalDocumentPermissions | null = null,
  options: {
    pediatricsModuleActive?: boolean;
    dentistryModuleActive?: boolean;
    showPediatric?: boolean;
    showDental?: boolean;
  } = {},
): ChartSectionId {
  if (
    options.dentistryModuleActive &&
    options.showDental &&
    canReadChartSection(permissions, "dental", docPermissions)
  ) {
    return "dental";
  }
  if (
    options.pediatricsModuleActive &&
    options.showPediatric &&
    canReadChartSection(permissions, "pediatric", docPermissions)
  ) {
    return "pediatric";
  }
  return "overview";
}

export function visibleChartSectionGroups(
  permissions: ClinicalPermissions | null,
  includePediatric = false,
  docPermissions: ClinicalDocumentPermissions | null = null,
  includeDental = true,
  options: {
    pediatricsModuleActive?: boolean;
    dentistryModuleActive?: boolean;
  } = {},
): ChartSectionGroup[] {
  if (!hasAnyClinicalRead(permissions, docPermissions)) return [];
  const pedItem: ChartSectionItem = { id: "pediatric", label: "Pediatría", glyph: "pediatric" };
  const dentalItem: ChartSectionItem = { id: "dental", label: "Odontología", glyph: "dental" };
  const pedReadable = includePediatric && canReadChartSection(permissions, "pediatric", docPermissions);
  const dentalReadable = includeDental && canReadChartSection(permissions, "dental", docPermissions);
  const pedActive = Boolean(options.pediatricsModuleActive);
  const dentalActive = Boolean(options.dentistryModuleActive);

  return CHART_SECTION_GROUPS.map((group, idx) => {
    let baseItems = group.items;
    if (idx === 0) {
      const overviewItem = group.items[0];
      const coreTail = group.items.slice(1);
      if (pedActive && !dentalActive && pedReadable) {
        baseItems = [pedItem, ...coreTail, ...(dentalReadable ? [dentalItem] : [])];
      } else if (dentalActive && !pedActive && dentalReadable) {
        baseItems = [dentalItem, overviewItem, ...coreTail, ...(pedReadable ? [pedItem] : [])];
      } else if (dentalActive && pedActive && (dentalReadable || pedReadable)) {
        baseItems = [
          ...(dentalReadable ? [dentalItem] : []),
          ...(pedReadable ? [pedItem] : [overviewItem]),
          ...coreTail,
        ];
      } else {
        baseItems = [
          overviewItem,
          ...coreTail,
          ...(pedReadable ? [pedItem] : []),
          ...(dentalReadable ? [dentalItem] : []),
        ];
      }
    }
    const readableItems = baseItems.filter((item) => {
      if (item.id === "clinicalProfile") return hasAnyProfileHubRead(permissions);
      return canReadChartSection(permissions, item.id, docPermissions);
    });
    const readableIds = new Set(readableItems.map((item) => item.id));
    const items = readableItems.flatMap((item) => {
      const pair = findSectionPair(item.id);
      if (!pair) return [item];
      const bothReadable =
        readableIds.has(pair.primary) && readableIds.has(pair.secondary);
      if (!bothReadable) return [item];
      if (item.id === pair.secondary) return [];
      return [{ ...item, label: pair.combinedLabel }];
    });
    return {
      ...group,
      items,
    };
  }).filter((group) => group.items.length > 0);
}

export function localTodayIso(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function resolveRequestedSection(
  requested: string | null | undefined,
  permissions: ClinicalPermissions | null,
  docPermissions: ClinicalDocumentPermissions | null = null,
  options: { showPediatric?: boolean; showDental?: boolean; defaultSection?: ChartSectionId } = {},
): { section: ChartSectionId; denied: boolean } {
  const { showPediatric = true, showDental = true, defaultSection = "overview" } = options;
  const fallback: ChartSectionId = ALL_CHART_SECTIONS.has(defaultSection)
    ? defaultSection
    : "overview";
  const candidate =
    requested && ALL_CHART_SECTIONS.has(requested as ChartSectionId)
      ? (requested as ChartSectionId)
      : fallback;
  if (!hasAnyClinicalRead(permissions, docPermissions)) {
    return { section: candidate, denied: true };
  }
  const readable =
    candidate === "clinicalProfile"
      ? hasAnyProfileHubRead(permissions)
      : canReadChartSection(permissions, candidate, docPermissions);
  if (!readable) {
    return { section: candidate, denied: true };
  }
  if ((candidate === "pediatric" && !showPediatric) || (candidate === "dental" && !showDental)) {
    return { section: "overview", denied: false };
  }
  return {
    section: candidate,
    denied: false,
  };
}

export const SEX_AT_BIRTH_LABELS: Record<SexAtBirth, string> = {
  female: "Femenino",
  male: "Masculino",
  other: "Otro",
  unknown: "Desconocido",
};

export const SOURCE_TYPE_LABELS: Record<SourceType, string> = {
  patient: "Paciente",
  related_person: "Responsable",
  professional: "Profesional",
  external_document: "Documento externo",
  unknown: "Sin indicar",
};

export const CONDITION_CLINICAL_STATUS_LABELS: Record<ConditionClinicalStatus, string> = {
  active: "Activa",
  recurrence: "Recurrencia",
  relapse: "Recaída",
  inactive: "Inactiva",
  remission: "Remisión",
  resolved: "Resuelta",
  unknown: "Desconocido",
};

export const CONDITION_VERIFICATION_STATUS_LABELS: Record<ConditionVerificationStatus, string> = {
  unconfirmed: "Sin confirmar",
  provisional: "Provisional",
  differential: "Diferencial",
  confirmed: "Confirmada",
  refuted: "Descartada",
  "entered-in-error": "Anulada por error",
};

export const ALLERGY_TYPE_LABELS: Record<AllergyType, string> = {
  allergy: "Alergia",
  intolerance: "Intolerancia",
  unknown: "Desconocido",
};

export const ALLERGY_REACTION_SEVERITY_LABELS: Record<AllergyReactionSeverity, string> = {
  mild: "Leve",
  moderate: "Moderada",
  severe: "Grave",
  anaphylaxis: "Anafilaxia",
  unknown: "Desconocida",
};

export const DELIVERY_MODE_LABELS: Record<DeliveryMode, string> = {
  vaginal: "Parto vaginal",
  cesarean: "Cesárea",
  assisted: "Parto instrumentado / asistido",
  unknown: "Desconocido",
};

export const BLOOD_TYPE_RH_LABELS: Record<BloodTypeRh, string> = {
  "A+": "A+",
  "A-": "A−",
  "B+": "B+",
  "B-": "B−",
  "AB+": "AB+",
  "AB-": "AB−",
  "O+": "O+",
  "O-": "O−",
  unknown: "Desconocido",
};

export const ALLERGY_CLINICAL_STATUS_LABELS: Record<AllergyClinicalStatus, string> = {
  active: "Activa",
  inactive: "Inactiva",
  resolved: "Resuelta",
};

export const ALLERGY_VERIFICATION_STATUS_LABELS: Record<AllergyVerificationStatus, string> = {
  unconfirmed: "Sin confirmar",
  presumed: "Presunta",
  confirmed: "Confirmada",
  refuted: "Descartada",
  "entered-in-error": "Anulada por error",
};

export const SECTION_REVIEW_LABELS: Record<InformationStatus, string> = {
  not_recorded: "Sin revisión registrada",
  not_asked: "No preguntado",
  unknown: "Información desconocida",
  none_known: "Ninguna conocida",
  has_entries: "Con registros",
};

export const HISTORY_SOURCE_LABELS: Record<
  string,
  {
    label: string;
    plural: string;
    targetSection: ChartSectionId;
    permissionKey: keyof ClinicalPermissions | null;
  }
> = {
  profile: {
    label: "Perfil clínico",
    plural: "Perfil clínico",
    targetSection: "clinicalProfile",
    permissionKey: "clinicalProfile",
  },
  conditions: {
    label: "Condición",
    plural: "Condiciones",
    targetSection: "conditions",
    permissionKey: "conditions",
  },
  allergies: {
    label: "Alergia o intolerancia",
    plural: "Alergias e intolerancias",
    targetSection: "allergies",
    permissionKey: "allergies",
  },
  encounters: {
    label: "Atención",
    plural: "Atenciones",
    targetSection: "encounters",
    permissionKey: "encounters",
  },
  notes: {
    label: "Nota",
    plural: "Notas",
    targetSection: "notes",
    permissionKey: "notes",
  },
  measurements: {
    label: "Medición",
    plural: "Mediciones",
    targetSection: "measurements",
    permissionKey: "measurements",
  },
  immunizations: {
    label: "Vacuna",
    plural: "Vacunas",
    targetSection: "immunizations",
    permissionKey: "immunizations",
  },
  antecedents: {
    label: "Antecedente",
    plural: "Antecedentes",
    targetSection: "antecedents",
    permissionKey: "antecedents",
  },
  declared_medication: {
    label: "Medicación declarada",
    plural: "Medicación declarada",
    targetSection: "declaredMedications",
    permissionKey: "declaredMedications",
  },
  care_plan: {
    label: "Plan de cuidados",
    plural: "Planes de cuidados",
    targetSection: "carePlans",
    permissionKey: "carePlans",
  },
  diagnostic_report: {
    label: "Informe diagnóstico",
    plural: "Informes diagnósticos",
    targetSection: "diagnosticReports",
    permissionKey: "diagnosticReports",
  },
  clinical_document: {
    label: "Documento clínico",
    plural: "Documentos clínicos",
    targetSection: "clinicalDocuments",
    permissionKey: null,
  },
  specialty_record: {
    label: "Registro de especialidad",
    plural: "Registros de especialidad",
    targetSection: "specialtyTemplates",
    permissionKey: "specialtyTemplates",
  },
  pediatric_physical_exam: {
    label: "Examen físico pediátrico",
    plural: "Exámenes físicos pediátricos",
    targetSection: "pediatric",
    permissionKey: "encounters",
  },
  pediatric_adolescent_assessment: {
    label: "Evaluación adolescente",
    plural: "Evaluaciones de adolescencia",
    targetSection: "pediatric",
    permissionKey: "encounters",
  },
  pediatric_development_assessment: {
    label: "Neurodesarrollo / VPCD",
    plural: "Evaluaciones de neurodesarrollo",
    targetSection: "pediatric",
    permissionKey: "encounters",
  },
  pediatric_screening: {
    label: "Tamizaje pediátrico",
    plural: "Tamizajes pediátricos",
    targetSection: "pediatric",
    permissionKey: "encounters",
  },
};

export const SECTION_TO_RUST_HISTORY_SOURCE: Record<string, string> = {
  profile: "profile",
  conditions: "conditions",
  allergies: "allergies",
  encounters: "encounters",
  notes: "notes",
  measurements: "measurements",
  immunizations: "immunizations",
  antecedents: "antecedents",
  declared_medication: "declared_medications",
  care_plan: "care_plans",
  diagnostic_report: "diagnostic_reports",
  specialty_record: "specialty_templates",
  pediatric_physical_exam: "encounters",
  pediatric_adolescent_assessment: "encounters",
  pediatric_development_assessment: "encounters",
  pediatric_screening: "encounters",
};

export function baseOfClinical<T>(view: EntityView<T> | null | undefined): EditBase | undefined {
  if (!view) return undefined;
  if (view.provisional) return { operationId: view.provisional.operationId };
  if (view.accepted && view.accepted.version > 0) {
    return { acceptedVersion: view.accepted.version };
  }
  return undefined;
}

export function isEditableRisk(
  verificationStatus: ConditionVerificationStatus | AllergyVerificationStatus,
): boolean {
  return verificationStatus !== "entered-in-error";
}

export function activeConditionsOf(rows: EntityView<ConditionState>[]): EntityView<ConditionState>[] {
  return rows.filter((row) => {
    const state = row.provisional?.state ?? row.accepted?.state ?? null;
    return (
      state !== null &&
      state.clinicalStatus === "active" &&
      state.verificationStatus !== "refuted" &&
      state.verificationStatus !== "entered-in-error"
    );
  });
}

export function activeAllergiesOf(rows: EntityView<AllergyState>[]): EntityView<AllergyState>[] {
  return rows.filter((row) => {
    const state = row.provisional?.state ?? row.accepted?.state ?? null;
    return (
      state !== null &&
      state.clinicalStatus === "active" &&
      state.verificationStatus !== "refuted" &&
      state.verificationStatus !== "entered-in-error"
    );
  });
}

export function formatClinicalAge(
  birthDate: string | null | undefined,
  ageYears: number | null | undefined,
  todayIso: string,
): string {
  if (ageYears !== null && ageYears !== undefined) {
    if (ageYears > 0) return `${ageYears} ${ageYears === 1 ? "año" : "años"}`;
  }
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return "";
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [ty, tm, td] = todayIso.slice(0, 10).split("-").map(Number);
  if (!Number.isFinite(ty) || !Number.isFinite(tm) || !Number.isFinite(td)) return "";
  let years = ty - by;
  if (tm < bm || (tm === bm && td < bd)) years -= 1;
  if (years < 0) return "";
  if (years > 0) return `${years} ${years === 1 ? "año" : "años"}`;
  const months = 12 * (ty - by) + (tm - bm) - (td < bd ? 1 : 0);
  if (months > 0) return `${months} ${months === 1 ? "mes" : "meses"}`;
  return "Menos de 1 mes";
}

export function isValidClinicalDate(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^[1-9]\d{3}$/.test(trimmed)) return true;
  if (/^[1-9]\d{3}-\d{2}$/.test(trimmed)) {
    const [y, m] = trimmed.split("-").map(Number);
    if (m < 1 || m > 12) return false;
    const d = new Date(Date.UTC(y, m - 1, 1));
    return d.getUTCFullYear() === y && d.getUTCMonth() === m - 1;
  }
  if (/^[1-9]\d{3}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, day] = trimmed.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1, day));
    return (
      d.getUTCFullYear() === y &&
      d.getUTCMonth() === m - 1 &&
      d.getUTCDate() === day
    );
  }
  return false;
}

export function formatClinicalShortDate(value: string | null | undefined, zone = "UTC"): string {
  if (!value) return "Sin fecha";
  const trimmed = value.trim();
  if (/^[1-9]\d{3}$/.test(trimmed)) return trimmed;
  if (/^[1-9]\d{3}-\d{2}$/.test(trimmed)) {
    const [y, m] = trimmed.split("-").map(Number);
    if (m < 1 || m > 12) return trimmed;
    const d = new Date(Date.UTC(y, m - 1, 1));
    return safeFormatDateTime(d, "es", {
      timeZone: "UTC",
      month: "long",
      year: "numeric",
    }, trimmed);
  }
  if (/^[1-9]\d{3}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, day] = trimmed.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1, day));
    if (d.getUTCFullYear() !== y || d.getUTCMonth() !== m - 1 || d.getUTCDate() !== day) {
      return trimmed;
    }
    return safeFormatDateTime(d, "es", {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      year: "numeric",
    }, trimmed);
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return trimmed;
  return safeFormatDateTime(
    new Date(parsed),
    "es",
    {
      timeZone: safeTimeZone(zone),
      day: "numeric",
      month: "short",
      year: "numeric",
    },
    trimmed,
  );
}

export function formatClinicalKnownDate(value: string | null | undefined, zone = "UTC"): string {
  if (!value) return "Sin fecha";
  const trimmed = value.trim();
  if (/^[1-9]\d{3}$/.test(trimmed)) return trimmed;
  if (/^[1-9]\d{3}-\d{2}$/.test(trimmed)) {
    const [y, m] = trimmed.split("-").map(Number);
    if (m < 1 || m > 12) return trimmed;
    const d = new Date(Date.UTC(y, m - 1, 1));
    return safeFormatDateTime(d, "es", {
      timeZone: "UTC",
      month: "long",
      year: "numeric",
    }, trimmed);
  }
  if (/^[1-9]\d{3}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, day] = trimmed.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1, day));
    if (d.getUTCFullYear() !== y || d.getUTCMonth() !== m - 1 || d.getUTCDate() !== day) {
      return trimmed;
    }
    return safeFormatDateTime(d, "es", {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      year: "numeric",
    }, trimmed);
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return trimmed;
  const instant = new Date(parsed);
  const safeZone = safeTimeZone(zone);
  const datePart = safeFormatDateTime(
    instant,
    "es",
    {
      timeZone: safeZone,
      day: "numeric",
      month: "short",
      year: "numeric",
    },
    "",
  );
  const timePart = safeFormatDateTime(
    instant,
    "es",
    {
      timeZone: safeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    },
    "",
  );
  if (!datePart || !timePart) return trimmed;
  return `${datePart} · ${timePart}`;
}

export function clinicalIdentityLine(
  profile: ProfileState | null,
  activeIdentifiers: IdentifierState[],
): string {
  if (!profile) return "";
  const birth = profile.birthDate
    ? `Nacimiento · ${formatClinicalKnownDate(profile.birthDate)}`
    : "";
  const docNumber = activeIdentifiers.find((item) => item.documentNumber.trim())?.documentNumber.trim() ?? "";
  const doc = docNumber ? `Documento · …${docNumber.slice(-4)}` : "";
  const primary = birth || doc;
  const fallback = primary ? "" : `Ficha ${profile.patientId.slice(0, 8).toUpperCase()}`;
  return [primary, fallback].filter(Boolean).join(" · ");
}

export interface HistoryFilterInput {
  query: string;
  sourceSection: string;
  from: string;
  to: string;
}

export function filterHistoryReferences(
  items: HistoryReference[],
  filters: HistoryFilterInput,
): HistoryReference[] {
  const words = filters.query
    .trim()
    .toLocaleLowerCase("es")
    .split(/\s+/)
    .filter(Boolean);
  return items.filter((item) => {
    if (
      filters.sourceSection !== "all" &&
      item.sourceSection !== filters.sourceSection
    ) {
      return false;
    }
    const day = item.occurredAt ? item.occurredAt.slice(0, 10) : "";
    if (filters.from) {
      if (!day || day < filters.from.slice(0, day.length)) return false;
    }
    if (filters.to) {
      if (!day || day > filters.to.slice(0, day.length)) return false;
    }
    if (!words.length) return true;
    const meta = HISTORY_SOURCE_LABELS[item.sourceSection];
    const haystack = [
      meta?.label ?? item.sourceSection,
      meta?.plural ?? "",
      item.occurredAt ?? "",
      item.recordStatus,
      `v${item.version}`,
    ]
      .join(" ")
      .toLocaleLowerCase("es");
    return words.every((word) => haystack.includes(word));
  });
}

export interface ClinicalSafetySummary {
  safetySexLabel: string | null;
  activeAllergyCount: number;
  allergyChipText: string;
  allergyChipTitle: string;
  conditionChipText: string;
  conditionChipTitle: string;
  showSafetyStrip: boolean;
}

export function buildClinicalSafetySummary(input: {
  loadState: "loading" | "ready" | "error";
  activeSection?: ChartSectionId;
  canReadBaseProfile: boolean;
  clinicalProfile: ClinicalProfileState | null;
  canReadAllergies: boolean;
  allergies: EntityView<AllergyState>[];
  allergyReview: SectionReviewView | null;
  canReadConditions: boolean;
  conditions: EntityView<ConditionState>[];
  conditionReview: SectionReviewView | null;
}): ClinicalSafetySummary {
  const activeAllergyNames = input.canReadAllergies
    ? activeAllergiesOf(input.allergies)
        .map((row) => (row.provisional?.state ?? row.accepted?.state)?.substance ?? "")
        .filter(Boolean)
    : [];
  const activeConditionNames = input.canReadConditions
    ? activeConditionsOf(input.conditions)
        .map((row) => (row.provisional?.state ?? row.accepted?.state)?.name ?? "")
        .filter(Boolean)
    : [];
  const safetySexLabel =
    input.canReadBaseProfile && input.clinicalProfile?.sexAtBirth
      ? SEX_AT_BIRTH_LABELS[input.clinicalProfile.sexAtBirth]
      : null;
  const allergyChipText =
    activeAllergyNames.length > 0
      ? `Alergias: ${activeAllergyNames.slice(0, 2).join(", ")}${activeAllergyNames.length > 2 ? ` +${activeAllergyNames.length - 2}` : ""}`
      : input.allergyReview?.review.informationStatus === "none_known"
        ? "Alergias: Ninguna conocida"
        : "Alergias: Sin registrar";
  const allergyChipTitle =
    activeAllergyNames.length > 0
      ? `Alergias: ${activeAllergyNames.join(", ")}`
      : allergyChipText;
  const conditionChipText =
    activeConditionNames.length > 0
      ? `Condiciones: ${activeConditionNames.slice(0, 2).join(", ")}${activeConditionNames.length > 2 ? ` +${activeConditionNames.length - 2}` : ""}`
      : input.conditionReview?.review.informationStatus === "none_known"
        ? "Condiciones: Ninguna conocida"
        : "Condiciones: Sin registrar";
  const conditionChipTitle =
    activeConditionNames.length > 0
      ? `Condiciones: ${activeConditionNames.join(", ")}`
      : conditionChipText;
  const showSafetyStrip =
    input.loadState === "ready" &&
    Boolean(safetySexLabel || input.canReadAllergies || input.canReadConditions);

  return {
    safetySexLabel,
    activeAllergyCount: activeAllergyNames.length,
    allergyChipText,
    allergyChipTitle,
    conditionChipText,
    conditionChipTitle,
    showSafetyStrip,
  };
}

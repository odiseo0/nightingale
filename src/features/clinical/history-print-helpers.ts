import type { AccountView, SpecialtyModule } from "../../shared/api/account.ts";
import type {
  AllergyState,
  ConditionState,
  EncounterAddendumState,
  EncounterDiagnosisState,
  EncounterState,
  EntityView,
  MeasurementState,
  NoteState,
  PediatricAdolescentAssessmentState,
} from "../../shared/api/clinical.ts";
import type { IdentifierState } from "../../shared/api/patients.ts";
import { safeFormatToParts, safeTimeZone } from "../../shared/ui/format.ts";
import { documentTypeLabel } from "../patients/presentation.ts";
import {
  isDentistryModuleEnabled,
  isPediatricDentistryComposed,
  isPediatricsModuleEnabled,
} from "./record-helpers.ts";
import { formatMeasurementReading, MEASUREMENT_DEFINITIONS } from "./visit-helpers.ts";

export type HistoryPrintSpecialtyMode =
  | "general"
  | "pediatric"
  | "dental"
  | "pediatric_dentistry";

export const HISTORY_PRINT_TITLES: Record<HistoryPrintSpecialtyMode, string> = {
  general: "Historia Clínica General",
  pediatric: "Historia Clínica Pediátrica",
  dental: "Historia Clínica Odontológica",
  pediatric_dentistry: "Historia Clínica Odontopediátrica",
};

export const HISTORY_PRINT_MODE_LABELS: Record<HistoryPrintSpecialtyMode, string> = {
  general: "Medicina general",
  pediatric: "Pediatría",
  dental: "Odontología",
  pediatric_dentistry: "Odontopediatría",
};

function rowState<T>(row: EntityView<T>): T | null {
  return row.provisional?.state ?? row.accepted?.state ?? null;
}

export function resolveDefaultHistoryPrintMode(
  modules: readonly SpecialtyModule[],
  hasPediatricHistory = false,
  hasDentalHistory = false,
): HistoryPrintSpecialtyMode {
  const pedActive = isPediatricsModuleEnabled(modules);
  const dentalActive = isDentistryModuleEnabled(modules);
  const composed = isPediatricDentistryComposed(modules);

  if (composed || (pedActive && dentalActive)) {
    return "pediatric_dentistry";
  }
  if (dentalActive || (!pedActive && hasDentalHistory && !hasPediatricHistory)) {
    return "dental";
  }
  if (pedActive || hasPediatricHistory) {
    return "pediatric";
  }
  return "general";
}

export function availableHistoryPrintModes(
  modules: readonly SpecialtyModule[],
  hasPediatricHistory = false,
  hasDentalHistory = false,
): HistoryPrintSpecialtyMode[] {
  const defaultMode = resolveDefaultHistoryPrintMode(
    modules,
    hasPediatricHistory,
    hasDentalHistory,
  );
  const pedRelevant =
    isPediatricsModuleEnabled(modules) ||
    isPediatricDentistryComposed(modules) ||
    hasPediatricHistory;
  const dentalRelevant =
    isDentistryModuleEnabled(modules) ||
    isPediatricDentistryComposed(modules) ||
    hasDentalHistory;

  const modes: HistoryPrintSpecialtyMode[] = [defaultMode];
  const pushUnique = (mode: HistoryPrintSpecialtyMode) => {
    if (!modes.includes(mode)) modes.push(mode);
  };

  if (pedRelevant && dentalRelevant) pushUnique("pediatric_dentistry");
  if (pedRelevant) pushUnique("pediatric");
  if (dentalRelevant) pushUnique("dental");
  pushUnique("general");
  return modes;
}

export function filterPrintableConditions(
  rows: readonly EntityView<ConditionState>[],
): ConditionState[] {
  const out: ConditionState[] = [];
  for (const row of rows) {
    const st = rowState(row);
    if (!st || st.verificationStatus === "entered-in-error") continue;
    out.push(st);
  }
  return out;
}

export function filterPrintableAllergies(
  rows: readonly EntityView<AllergyState>[],
): AllergyState[] {
  const out: AllergyState[] = [];
  for (const row of rows) {
    const st = rowState(row);
    if (!st || st.verificationStatus === "entered-in-error") continue;
    out.push(st);
  }
  return out;
}

export function filterPrintableValid<T extends { recordStatus: "valid" | "entered-in-error" }>(
  rows: readonly EntityView<T>[],
): T[] {
  const out: T[] = [];
  for (const row of rows) {
    const st = rowState(row);
    if (!st || st.recordStatus === "entered-in-error") continue;
    out.push(st);
  }
  return out;
}

export interface ConfidentialFilterOptions {
  isOwner: boolean;
  includeConfidential: boolean;
}

export function filterPrintableEncounters(
  rows: readonly EntityView<EncounterState>[],
  options: ConfidentialFilterOptions,
): EncounterState[] {
  const allowConfidential = options.isOwner && options.includeConfidential;
  return filterPrintableValid(rows)
    .filter((enc) => !(enc.isAdolescentConfidential === true && !allowConfidential))
    .sort((a, b) => (b.occurredAt ?? "").localeCompare(a.occurredAt ?? ""));
}

export function filterPrintableNotes(
  rows: readonly EntityView<NoteState>[],
  options: ConfidentialFilterOptions,
): NoteState[] {
  const allowConfidential = options.isOwner && options.includeConfidential;
  return filterPrintableValid(rows)
    .filter((note) => !(note.isAdolescentConfidential === true && !allowConfidential))
    .sort((a, b) => (b.capturedAtLocal ?? "").localeCompare(a.capturedAtLocal ?? ""));
}

export function filterPrintableAdolescentAssessments(
  rows: readonly EntityView<PediatricAdolescentAssessmentState>[],
  options: ConfidentialFilterOptions,
): PediatricAdolescentAssessmentState[] {
  const allowConfidential = options.isOwner && options.includeConfidential;
  return filterPrintableValid(rows)
    .filter((item) => !(item.isConfidential === true && !allowConfidential))
    .sort((a, b) => (b.assessedAt ?? "").localeCompare(a.assessedAt ?? ""));
}

export function filterPrintableEncounterDiagnoses(
  rows: readonly EntityView<EncounterDiagnosisState>[],
  options: ConfidentialFilterOptions,
): EncounterDiagnosisState[] {
  const allowConfidential = options.isOwner && options.includeConfidential;
  return filterPrintableValid(rows).filter(
    (item) => !(item.isAdolescentConfidential === true && !allowConfidential),
  );
}

export function resolveEncounterAuthorLabel(
  authorUserId: string | null | undefined,
  professional: { userId: string; publicName: string } | null | undefined,
  fallbackLabel: string,
): string {
  if (professional && authorUserId && professional.userId === authorUserId) {
    return professional.publicName.trim() || fallbackLabel;
  }
  return fallbackLabel;
}

export function compareEncounterAddenda(
  a: Pick<EncounterAddendumState, "createdAt" | "addendumId">,
  b: Pick<EncounterAddendumState, "createdAt" | "addendumId">,
): number {
  const ta = Date.parse(a.createdAt ?? "");
  const tb = Date.parse(b.createdAt ?? "");
  const cmp =
    Number.isFinite(ta) && Number.isFinite(tb)
      ? ta - tb
      : (a.createdAt ?? "").localeCompare(b.createdAt ?? "");
  return cmp || (a.addendumId ?? "").localeCompare(b.addendumId ?? "");
}

export function filterPrintableEncounterAddenda(
  rows: readonly EntityView<EncounterAddendumState>[],
  options: ConfidentialFilterOptions,
): EncounterAddendumState[] {
  const allowConfidential = options.isOwner && options.includeConfidential;
  const out: EncounterAddendumState[] = [];
  for (const row of rows) {
    const st = rowState(row);
    if (!st) continue;
    if (st.isAdolescentConfidential === true && !allowConfidential) continue;
    out.push(st);
  }
  return out.sort(compareEncounterAddenda);
}

export function civilDateInZone(
  instant: string | null | undefined,
  zone = "UTC",
): string {
  const raw = instant?.trim() ?? "";
  if (!raw) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw.slice(0, 10);
  const parts = safeFormatToParts(parsed, "en-CA", {
    timeZone: safeTimeZone(zone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const year = parts?.find((p) => p.type === "year")?.value;
  const month = parts?.find((p) => p.type === "month")?.value;
  const day = parts?.find((p) => p.type === "day")?.value;
  if (year && month && day) return `${year}-${month}-${day}`;
  return raw.slice(0, 10);
}

export function countConfidentialRecords(input: {
  encounters: readonly EntityView<EncounterState>[];
  notes: readonly EntityView<NoteState>[];
  adolescentAssessments: readonly EntityView<PediatricAdolescentAssessmentState>[];
  encounterDiagnoses?: readonly EntityView<EncounterDiagnosisState>[];
  encounterAddenda?: readonly EntityView<EncounterAddendumState>[];
  canReadEncounters?: boolean;
  canReadNotes?: boolean;
  includeAdolescent?: boolean;
}): number {
  const canReadEnc = input.canReadEncounters ?? true;
  const canReadNotes = input.canReadNotes ?? true;
  const includeAdo = input.includeAdolescent ?? true;
  const confidentialEncounters = canReadEnc
    ? filterPrintableValid(input.encounters).filter((enc) => enc.isAdolescentConfidential === true)
    : [];
  const confidentialEncounterIds = new Set(confidentialEncounters.map((enc) => enc.encounterId));
  const dxCount = canReadEnc
    ? filterPrintableValid(input.encounterDiagnoses ?? []).filter(
        (dx) =>
          dx.isAdolescentConfidential === true &&
          !confidentialEncounterIds.has(dx.encounterId),
      ).length
    : 0;
  const addendumCount = canReadEnc
    ? (input.encounterAddenda ?? []).filter((row) => {
        const st = rowState(row);
        return (
          st !== null &&
          st.isAdolescentConfidential === true &&
          !confidentialEncounterIds.has(st.encounterId)
        );
      }).length
    : 0;
  const noteCount = canReadNotes
    ? filterPrintableValid(input.notes).filter((note) => note.isAdolescentConfidential === true)
        .length
    : 0;
  const adoCount =
    canReadEnc && includeAdo
      ? filterPrintableValid(input.adolescentAssessments).filter(
          (item) => item.isConfidential === true,
        ).length
      : 0;
  return confidentialEncounters.length + dxCount + addendumCount + noteCount + adoCount;
}

export interface LatestMeasurementSummary {
  kind: MeasurementState["kind"];
  label: string;
  reading: string;
  unit: string;
  measuredAt: string;
}

export function summarizeLatestMeasurements(
  measurements: readonly MeasurementState[],
): LatestMeasurementSummary[] {
  const sorted = [...measurements]
    .filter((m) => m.recordStatus !== "entered-in-error")
    .sort((a, b) => (b.measuredAt ?? "").localeCompare(a.measuredAt ?? ""));

  const seen = new Set<MeasurementState["kind"]>();
  const out: LatestMeasurementSummary[] = [];

  for (const item of sorted) {
    if (seen.has(item.kind)) continue;
    const reading = formatMeasurementReading(item);
    if (!reading) continue;
    seen.add(item.kind);
    const def = MEASUREMENT_DEFINITIONS[item.kind];
    out.push({
      kind: item.kind,
      label: def?.label ?? item.kind,
      reading,
      unit: def?.displayUnit ?? item.unit,
      measuredAt: item.measuredAt,
    });
  }
  return out;
}

export interface PediatricGrowthRow {
  dateIso: string;
  weight: string | null;
  lengthOrHeight: string | null;
  headCircumference: string | null;
}

export function buildPediatricGrowthRows(
  measurements: readonly MeasurementState[],
  limit = 10,
  zone = "UTC",
): PediatricGrowthRow[] {
  const sorted = [...measurements]
    .filter(
      (m) =>
        m.recordStatus !== "entered-in-error" &&
        (m.kind === "weight" ||
          m.kind === "length" ||
          m.kind === "height" ||
          m.kind === "head_circumference"),
    )
    .sort((a, b) => (b.measuredAt ?? "").localeCompare(a.measuredAt ?? ""));

  const byDate = new Map<string, PediatricGrowthRow>();

  for (const item of sorted) {
    const dateIso = civilDateInZone(item.measuredAt, zone);
    if (!dateIso) continue;
    const reading = formatMeasurementReading(item);
    if (!reading) continue;
    const def = MEASUREMENT_DEFINITIONS[item.kind];
    const formatted = `${reading} ${def?.displayUnit ?? item.unit}`.trim();

    let bucket = byDate.get(dateIso);
    if (!bucket) {
      bucket = {
        dateIso,
        weight: null,
        lengthOrHeight: null,
        headCircumference: null,
      };
      byDate.set(dateIso, bucket);
    }
    if (item.kind === "weight" && bucket.weight === null) {
      bucket.weight = formatted;
    } else if ((item.kind === "length" || item.kind === "height") && bucket.lengthOrHeight === null) {
      bucket.lengthOrHeight = formatted;
    } else if (item.kind === "head_circumference" && bucket.headCircumference === null) {
      bucket.headCircumference = formatted;
    }
  }

  return [...byDate.values()]
    .sort((a, b) => b.dateIso.localeCompare(a.dateIso))
    .slice(0, Math.max(1, limit));
}

export function formatPracticeLocation(account: AccountView | null): string {
  if (!account) return "";
  return [
    account.locationName,
    account.locationAddress,
    account.locationCity,
    account.locationState,
    account.locationCountry,
  ]
    .map((part) => part?.trim() ?? "")
    .filter(Boolean)
    .join(" · ");
}

export function formatIdentifiersSummary(identifiers: readonly IdentifierState[]): string {
  const active = identifiers.filter(
    (doc) => doc.verificationStatus !== "invalidated" && doc.documentNumber?.trim(),
  );
  if (active.length === 0) return "Sin documento registrado";
  return active
    .map((doc) => {
      const kind = documentTypeLabel[doc.documentType] ?? doc.documentType;
      const country = doc.issuingCountry?.trim().toUpperCase();
      return country ? `${country} · ${kind}: ${doc.documentNumber}` : `${kind}: ${doc.documentNumber}`;
    })
    .join(" / ");
}

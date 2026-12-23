import { Heartbeat, Pulse, ShieldWarning, UserCircle } from "@phosphor-icons/react";
import { civilToday } from "../appointments/presentation";
import type { MeasurementState } from "../../shared/api/clinical";
import { formatCorrectedAgeBadge } from "./pediatric-helpers";
import { formatClinicalShortDate, type ChartSectionId } from "./record-helpers";

export interface ClinicalSafetyStripData {
  patientId: string;
  pediatricsModuleActive: boolean;
  showSafetyStrip: boolean;
  showPediatricStrip: boolean;
  birthDate: string | null;
  gestationalAgeWeeks: number | null;
  gestationalAgeDays: number | null;
  latestWeight: MeasurementState | null;
  canReadMeasurements: boolean;
  legalGuardianSummary: string | null;
  safetySexLabel: string | null;
  canReadAllergies: boolean;
  activeAllergyCount: number;
  allergyChipText: string;
  allergyChipTitle: string;
  canReadConditions: boolean;
  conditionChipText: string;
  conditionChipTitle: string;
  zone: string;
}

export interface PatientRecordTransitionState {
  patientId: string;
  patientName?: string;
  birthDate?: string | null;
  patientStatus?: string | null;
  clinicalStrip?: ClinicalSafetyStripData | null;
}

export function buildClinicalHeaderStripData(
  input: Omit<ClinicalSafetyStripData, "showPediatricStrip"> & {
    loadReady: boolean;
  },
): ClinicalSafetyStripData {
  const { loadReady, ...rest } = input;
  return {
    ...rest,
    showPediatricStrip:
      loadReady &&
      rest.pediatricsModuleActive &&
      Boolean(rest.birthDate || rest.latestWeight || rest.legalGuardianSummary),
  };
}

interface ClinicalSafetyStripProps {
  data: ClinicalSafetyStripData;
  onSelectSection: (section: ChartSectionId) => void;
  withOnboardingTarget?: boolean;
}

/** Tira compartida de chips de seguridad clínica (Registro clínico y Datos y citas). */
export function ClinicalSafetyStrip({
  data,
  onSelectSection,
  withOnboardingTarget = false,
}: ClinicalSafetyStripProps) {
  const renderSafetyStrip = data.showSafetyStrip || data.showPediatricStrip;
  if (!renderSafetyStrip) return null;

  const todayIso = civilToday(data.zone);
  const correctedAgeBadge = data.showPediatricStrip
    ? formatCorrectedAgeBadge(
        data.birthDate,
        data.gestationalAgeWeeks,
        todayIso,
        data.gestationalAgeDays,
      )
    : null;
  const hasVisibleChip =
    Boolean(data.showPediatricStrip && correctedAgeBadge) ||
    Boolean(
      data.showPediatricStrip &&
        data.canReadMeasurements &&
        data.latestWeight &&
        data.latestWeight.value !== null,
    ) ||
    Boolean(data.showPediatricStrip && data.legalGuardianSummary) ||
    Boolean(data.showSafetyStrip && data.safetySexLabel) ||
    Boolean(data.showSafetyStrip && data.canReadAllergies) ||
    Boolean(data.showSafetyStrip && data.canReadConditions);
  if (!hasVisibleChip) return null;

  return (
    <div
      className="clinical-safety-strip"
      aria-label={
        data.pediatricsModuleActive
          ? "Resumen rápido de seguridad clínica pediátrica"
          : "Resumen rápido de seguridad clínica"
      }
      data-onboarding-target={withOnboardingTarget ? "clinical-safety-strip" : undefined}
    >
      {data.showPediatricStrip && correctedAgeBadge && (
        <span className="badge" data-tone="amber">
          {correctedAgeBadge}
        </span>
      )}
      {data.showPediatricStrip &&
        data.canReadMeasurements &&
        data.latestWeight &&
        data.latestWeight.value !== null && (
          <button
            type="button"
            className="clinical-safety-chip clinical-safety-chip--btn tabular"
            onClick={() => onSelectSection("measurements")}
          >
            <Pulse size={14} aria-hidden="true" />
            <span>
              Peso: {data.latestWeight.value} {data.latestWeight.unit} ·{" "}
              {formatClinicalShortDate(data.latestWeight.measuredAt, data.zone)}
            </span>
          </button>
        )}
      {data.showPediatricStrip && data.legalGuardianSummary && (
        <span className="clinical-safety-chip">
          <UserCircle size={14} aria-hidden="true" />
          <span>Representante: {data.legalGuardianSummary}</span>
        </span>
      )}
      {data.showSafetyStrip && data.safetySexLabel && (
        <span className="clinical-safety-chip">
          <UserCircle size={14} aria-hidden="true" />
          <span>{data.safetySexLabel}</span>
        </span>
      )}
      {data.showSafetyStrip && data.canReadAllergies && (
        <button
          type="button"
          className={`clinical-safety-chip clinical-safety-chip--btn${data.activeAllergyCount > 0 ? " is-alert" : ""}`}
          title={data.allergyChipTitle}
          onClick={() => onSelectSection("allergies")}
        >
          <ShieldWarning size={14} aria-hidden="true" />
          <span>{data.allergyChipText}</span>
        </button>
      )}
      {data.showSafetyStrip && data.canReadConditions && (
        <button
          type="button"
          className="clinical-safety-chip clinical-safety-chip--btn"
          title={data.conditionChipTitle}
          onClick={() => onSelectSection("conditions")}
        >
          <Heartbeat size={14} aria-hidden="true" />
          <span>{data.conditionChipText}</span>
        </button>
      )}
    </div>
  );
}

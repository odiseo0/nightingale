import { Link } from "react-router-dom";
import {
  Baby,
  ClipboardText,
  ClockCounterClockwise,
  Compass,
  Files,
  Flask,
  Heartbeat,
  IdentificationCard,
  ListChecks,
  NotePencil,
  PencilSimple,
  Pill,
  Plus,
  Pulse,
  ShieldWarning,
  SquaresFour,
  Stethoscope,
  Tooth,
  UserCircle,
} from "@phosphor-icons/react";
import { avatarToneFor, initialsFor } from "../../app/navigation";
import { useOptionalOnboarding } from "../onboarding/OnboardingContext";
import type { MeasurementState } from "../../shared/api/clinical";
import { formatCorrectedAgeBadge, formatExactClinicalAge } from "./pediatric-helpers";
import { formatClinicalKnownDate, localTodayIso, type ChartGlyph, type ChartSectionId } from "./record-helpers";

export function renderSectionGlyph(glyph: ChartGlyph) {
  const props = { size: 16, "aria-hidden": true as const };
  switch (glyph) {
    case "overview":
      return <SquaresFour {...props} />;
    case "profile":
      return <IdentificationCard {...props} />;
    case "clock":
      return <ClockCounterClockwise {...props} />;
    case "pediatric":
      return <Baby {...props} />;
    case "encounters":
      return <Stethoscope {...props} />;
    case "notes":
      return <NotePencil {...props} />;
    case "measurements":
      return <Pulse {...props} />;
    case "medications":
      return <Pill {...props} />;
    case "carePlans":
      return <ListChecks {...props} />;
    case "reports":
      return <Flask {...props} />;
    case "documents":
      return <Files {...props} />;
    case "specialty":
      return <ClipboardText {...props} />;
    case "dental":
      return <Tooth {...props} />;
  }
}

interface ClinicalRecordHeaderProps {
  patientId: string;
  patientName: string;
  identityLine: string;
  canWriteNotes: boolean;
  canWriteEncounters: boolean;
  showSafetyStrip: boolean;
  safetySexLabel: string | null;
  canReadAllergies: boolean;
  activeAllergyCount: number;
  allergyChipText: string;
  allergyChipTitle: string;
  canReadConditions: boolean;
  conditionChipText: string;
  conditionChipTitle: string;
  pediatricsModuleActive?: boolean;
  showPediatricStrip?: boolean;
  birthDate?: string | null;
  gestationalAgeWeeks?: number | null;
  gestationalAgeDays?: number | null;
  latestWeight?: MeasurementState | null;
  canReadMeasurements?: boolean;
  zone?: string;
  legalGuardianSummary?: string | null;
  onOpenNewNote: () => void;
  onOpenNewEncounter: () => void;
  onSelectSection: (section: ChartSectionId) => void;
}

export function ClinicalRecordHeader({
  patientId,
  patientName,
  identityLine,
  canWriteNotes,
  canWriteEncounters,
  showSafetyStrip,
  safetySexLabel,
  canReadAllergies,
  activeAllergyCount,
  allergyChipText,
  allergyChipTitle,
  canReadConditions,
  conditionChipText,
  conditionChipTitle,
  pediatricsModuleActive = false,
  showPediatricStrip = false,
  birthDate = null,
  gestationalAgeWeeks = null,
  gestationalAgeDays = null,
  latestWeight = null,
  canReadMeasurements = false,
  zone = "UTC",
  legalGuardianSummary = null,
  onOpenNewNote,
  onOpenNewEncounter,
  onSelectSection,
}: ClinicalRecordHeaderProps) {
  const todayIso = localTodayIso();
  const pediatricExactAge = showPediatricStrip
    ? formatExactClinicalAge(birthDate, todayIso)
    : null;
  const correctedAgeBadge = showPediatricStrip
    ? formatCorrectedAgeBadge(birthDate, gestationalAgeWeeks, todayIso, gestationalAgeDays)
    : null;
  const renderSafetyStrip = showSafetyStrip || showPediatricStrip;
  const onboarding = useOptionalOnboarding();
  const clinicalTour = onboarding?.availableTours.find((tour) => tour.id === "clinical");
  const canStartClinicalTour = Boolean(
    onboarding?.isEligible &&
      clinicalTour &&
      onboarding.isTourAvailableHere(clinicalTour),
  );

  return (
    <div
      className="clinical-patient-bar"
      data-onboarding-target={!renderSafetyStrip ? "clinical-safety-strip" : undefined}
    >
      <header className="profile-header">
        <div className="profile-identity">
          <span
            className={`avatar avatar--tone-${avatarToneFor(patientId)}`}
            aria-hidden="true"
          >
            {initialsFor(patientName)}
          </span>
          <div>
            <h1 id="page-title" tabIndex={-1}>
              {patientName}
            </h1>
            {identityLine && (
              <p className="clinical-identity-meta">{identityLine}</p>
            )}
          </div>
        </div>

        <div
          className="toolbar"
          role="group"
          aria-label="Acciones clínicas"
          data-onboarding-target="clinical-quick-actions"
        >
          {canStartClinicalTour && (
            <button
              type="button"
              className="btn btn--subtle"
              onClick={() => onboarding?.startTour("clinical")}
            >
              <Compass size={16} aria-hidden="true" />
              Guía clínica
            </button>
          )}
          {canWriteNotes && (
            <button
              type="button"
              className="btn"
              onClick={onOpenNewNote}
            >
              <PencilSimple size={16} aria-hidden="true" />
              Nueva nota
            </button>
          )}
          {canWriteEncounters && (
            <button
              type="button"
              className="btn btn--primary"
              onClick={onOpenNewEncounter}
            >
              <Plus size={16} aria-hidden="true" />
              Registrar atención
            </button>
          )}
        </div>
      </header>

      {renderSafetyStrip && (
        <div
          className="clinical-safety-strip"
          aria-label={
            pediatricsModuleActive
              ? "Resumen rápido de seguridad clínica pediátrica"
              : "Resumen rápido de seguridad clínica"
          }
          data-onboarding-target="clinical-safety-strip"
        >
          {showPediatricStrip && pediatricExactAge && (
            <span className="clinical-safety-chip tabular">
              <Baby size={14} aria-hidden="true" />
              <span>{pediatricExactAge}</span>
            </span>
          )}
          {showPediatricStrip && correctedAgeBadge && (
            <span className="badge" data-tone="amber">
              {correctedAgeBadge}
            </span>
          )}
          {showPediatricStrip && canReadMeasurements && latestWeight && latestWeight.value !== null && (
            <button
              type="button"
              className="clinical-safety-chip clinical-safety-chip--btn tabular"
              onClick={() => onSelectSection("measurements")}
            >
              <Pulse size={14} aria-hidden="true" />
              <span>
                Peso: {latestWeight.value} {latestWeight.unit} ·{" "}
                {formatClinicalKnownDate(latestWeight.measuredAt, zone)}
              </span>
            </button>
          )}
          {showPediatricStrip && legalGuardianSummary && (
            <span className="clinical-safety-chip">
              <UserCircle size={14} aria-hidden="true" />
              <span>Representante: {legalGuardianSummary}</span>
            </span>
          )}
          {showSafetyStrip && safetySexLabel && (
            <span className="clinical-safety-chip">
              <UserCircle size={14} aria-hidden="true" />
              <span>{safetySexLabel}</span>
            </span>
          )}
          {showSafetyStrip && canReadAllergies && (
            <button
              type="button"
              className={`clinical-safety-chip clinical-safety-chip--btn${activeAllergyCount > 0 ? " is-alert" : ""}`}
              title={allergyChipTitle}
              onClick={() => onSelectSection("allergies")}
            >
              <ShieldWarning size={14} aria-hidden="true" />
              <span>{allergyChipText}</span>
            </button>
          )}
          {showSafetyStrip && canReadConditions && (
            <button
              type="button"
              className="clinical-safety-chip clinical-safety-chip--btn"
              title={conditionChipTitle}
              onClick={() => onSelectSection("conditions")}
            >
              <Heartbeat size={14} aria-hidden="true" />
              <span>{conditionChipText}</span>
            </button>
          )}
        </div>
      )}

      <nav className="record-tabs" aria-label="Vistas de la ficha del paciente">
        <Link className="btn record-tab" to={`/paciente/${patientId}`}>
          Resumen
        </Link>
        <span className="btn record-tab" aria-current="page">
          Registro clínico
        </span>
      </nav>
    </div>
  );
}

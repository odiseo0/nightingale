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
import type { ChartGlyph, ChartSectionId } from "./record-helpers";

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
  onOpenNewNote,
  onOpenNewEncounter,
  onSelectSection,
}: ClinicalRecordHeaderProps) {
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
      data-onboarding-target={!showSafetyStrip ? "clinical-safety-strip" : undefined}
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

      {showSafetyStrip && (
        <div
          className="clinical-safety-strip"
          aria-label="Resumen rápido de seguridad clínica"
          data-onboarding-target="clinical-safety-strip"
        >
          {safetySexLabel && (
            <span className="clinical-safety-chip">
              <UserCircle size={14} aria-hidden="true" />
              <span>{safetySexLabel}</span>
            </span>
          )}
          {canReadAllergies && (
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
          {canReadConditions && (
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

import {
  Baby,
  ClipboardText,
  ClockCounterClockwise,
  Compass,
  Files,
  Flask,
  IdentificationCard,
  ListChecks,
  NotePencil,
  PencilSimple,
  Pill,
  Plus,
  Printer,
  Pulse,
  SquaresFour,
  Stethoscope,
  Tooth,
} from "@phosphor-icons/react";
import Select from "../../components/primitives/Select";
import { civilToday } from "../appointments/presentation";
import { PatientRecordHeader } from "../patients/PatientRecordHeader";
import {
  formatAdministrativeExactAge,
  PEDIATRIC_AGE_STAGE_LABELS,
  pediatricAgeStageOf,
} from "../patients/directory-helpers";
import { useOptionalOnboarding } from "../onboarding/OnboardingContext";
import {
  ClinicalSafetyStrip,
  type ClinicalSafetyStripData,
  type PatientRecordTransitionState,
} from "./ClinicalSafetyStrip";
import {
  CHART_SECTION_LABELS,
  type ChartGlyph,
  type ChartSectionGroup,
  type ChartSectionId,
} from "./record-helpers";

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
  patientStatus?: string | null;
  canWriteNotes: boolean;
  canWriteEncounters: boolean;
  stripData: ClinicalSafetyStripData;
  onOpenNewNote: () => void;
  onOpenNewEncounter: () => void;
  onOpenPrintHistory?: () => void;
  onSelectSection: (section: ChartSectionId) => void;
}

export function ClinicalRecordHeader({
  patientId,
  patientName,
  patientStatus = null,
  canWriteNotes,
  canWriteEncounters,
  stripData,
  onOpenNewNote,
  onOpenNewEncounter,
  onOpenPrintHistory,
  onSelectSection,
}: ClinicalRecordHeaderProps) {
  const todayIso = civilToday(stripData.zone);
  const renderSafetyStrip = stripData.showSafetyStrip || stripData.showPediatricStrip;
  const showPedBadges = stripData.pediatricsModuleActive && Boolean(stripData.birthDate);
  const adminExactAge = showPedBadges
    ? formatAdministrativeExactAge(stripData.birthDate, todayIso)
    : null;
  const ageStage = showPedBadges
    ? pediatricAgeStageOf(stripData.birthDate, todayIso)
    : null;
  const isInactive = patientStatus !== null && patientStatus !== "active";
  const hasBadges = Boolean((showPedBadges && adminExactAge && ageStage) || isInactive);
  const onboarding = useOptionalOnboarding();
  const clinicalTour = onboarding?.availableTours.find((tour) => tour.id === "clinical");
  const canStartClinicalTour = Boolean(
    onboarding?.isEligible &&
      clinicalTour &&
      onboarding.isTourAvailableHere(clinicalTour),
  );

  const tabLinkState: PatientRecordTransitionState = {
    patientId,
    patientName,
    birthDate: stripData.birthDate,
    patientStatus,
    clinicalStrip: renderSafetyStrip ? stripData : null,
  };

  return (
    <PatientRecordHeader
      patientId={patientId}
      patientName={patientName}
      activeTab="clinical"
      canReadClinical
      sticky
      barOnboardingTarget={!renderSafetyStrip ? "clinical-safety-strip" : undefined}
      actionsAriaLabel="Acciones clínicas"
      tabLinkState={tabLinkState}
      badges={
        hasBadges ? (
          <div className="profile-badges">
            {showPedBadges && adminExactAge && ageStage && (
              <>
                <span className="badge tabular" data-tone="neutral">
                  {adminExactAge}
                </span>
                <span className="badge" data-tone="neutral">
                  {PEDIATRIC_AGE_STAGE_LABELS[ageStage]}
                </span>
              </>
            )}
            {isInactive && (
              <span className="badge" data-tone="neutral">
                Inactivo
              </span>
            )}
          </div>
        ) : undefined
      }
      actions={
        <div className="group" data-onboarding-target="clinical-quick-actions">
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
          {onOpenPrintHistory && (
            <button
              type="button"
              className="btn"
              onClick={onOpenPrintHistory}
            >
              <Printer size={16} aria-hidden="true" />
              Historia clínica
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
      }
      belowHeader={
        renderSafetyStrip ? (
          <ClinicalSafetyStrip
            data={stripData}
            onSelectSection={onSelectSection}
            withOnboardingTarget
          />
        ) : undefined
      }
    />
  );
}

interface ClinicalChartNavProps {
  navGroups: ChartSectionGroup[];
  hasSpecialtyModules: boolean;
  activeSection: ChartSectionId;
  navActiveSection: ChartSectionId;
  sectionDenied: boolean;
  onSelectSection: (section: ChartSectionId) => void;
}

export function ClinicalChartNav({
  navGroups,
  hasSpecialtyModules,
  activeSection,
  navActiveSection,
  sectionDenied,
  onSelectSection,
}: ClinicalChartNavProps) {
  const firstSpecialtyId = hasSpecialtyModules
    ? navGroups
        .flatMap((g) => g.items)
        .find(
          (it) =>
            it.id === "pediatric" ||
            it.id === "dental" ||
            it.id === "specialtyTemplates",
        )?.id
    : undefined;

  return (
    <nav
      className="chart-navigation"
      aria-label="Secciones del registro clínico"
      data-onboarding-target="clinical-sections-nav"
    >
      <div className="chart-section-rail">
        {navGroups.map((group, idx) => (
          <div key={group.label ?? idx} className="chart-nav-group">
            {group.label && <p className="chart-nav-group-label">{group.label}</p>}
            {group.items.map((item) => (
              <button
                key={item.id}
                type="button"
                className="btn chart-section-button"
                data-onboarding-target={
                  item.id === firstSpecialtyId ? "clinical-specialty-section" : undefined
                }
                aria-current={
                  !sectionDenied && navActiveSection === item.id ? "page" : undefined
                }
                onClick={() => onSelectSection(item.id)}
              >
                {renderSectionGlyph(item.glyph)}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        ))}
      </div>

      <label className="field chart-section-select">
        <span>Sección del registro</span>
        <Select
          id="clinical-section-select"
          value={sectionDenied ? "" : navActiveSection}
          onChange={(e) => {
            if (e.target.value) {
              onSelectSection(e.target.value as ChartSectionId);
            }
          }}
        >
          {sectionDenied && (
            <option value="">{CHART_SECTION_LABELS[activeSection]}</option>
          )}
          {navGroups.map((group, idx) =>
            group.label ? (
              <optgroup key={group.label} label={group.label}>
                {group.items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </optgroup>
            ) : (
              group.items.map((item) => (
                <option key={`${idx}-${item.id}`} value={item.id}>
                  {item.label}
                </option>
              ))
            ),
          )}
        </Select>
      </label>
    </nav>
  );
}

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import {
  Baby,
  ClipboardText,
  ClockCounterClockwise,
  Compass,
  DotsThree,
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
import { formatAdministrativeExactAge, PEDIATRIC_AGE_STAGE_LABELS, pediatricAgeStageOf } from "../patients/directory-helpers";
import { formatGeneralPatientAge } from "./consultation-helpers";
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
  generalMedicineMode?: boolean;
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
  generalMedicineMode = false,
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
  const adultAgeYears =
    !stripData.pediatricsModuleActive && stripData.birthDate
      ? formatGeneralPatientAge(stripData.birthDate, todayIso)
      : null;
  const ageStage = showPedBadges
    ? pediatricAgeStageOf(stripData.birthDate, todayIso)
    : null;
  const isInactive = patientStatus !== null && patientStatus !== "active";
  const onboarding = useOptionalOnboarding();
  const clinicalTour = onboarding?.availableTours.find((tour) => tour.id === "clinical");
  const canStartClinicalTour = Boolean(
    onboarding?.isEligible &&
      clinicalTour &&
      onboarding.isTourAvailableHere(clinicalTour),
  );
  const hasOverflowActions = Boolean(onOpenPrintHistory || canStartClinicalTour);

  const stageLabel =
    showPedBadges && ageStage
      ? PEDIATRIC_AGE_STAGE_LABELS[ageStage].replace(/\s*\([^)]*\)\s*$/, "")
      : null;
  const demographicParts = [
    showPedBadges && adminExactAge ? adminExactAge : adultAgeYears,
    stageLabel,
    stripData.safetySexLabel,
    stripData.pediatricsModuleActive && stripData.legalGuardianSummary
      ? `Rep.: ${stripData.legalGuardianSummary}`
      : null,
  ].filter((part): part is string => Boolean(part));
  const demographicSubtitle = demographicParts.length > 0 ? demographicParts.join(" · ") : null;

  const menuTriggerId = useId();
  const menuPopoverId = useId();
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const menuPopoverRef = useRef<HTMLDivElement | null>(null);
  const menuFocusFirstOnOpenRef = useRef(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const popover = menuPopoverRef.current;
    if (!popover) return;
    const onToggle = (event: Event) => {
      const nextOpen = (event as ToggleEvent).newState === "open";
      setMenuOpen(nextOpen);
      if (nextOpen) {
        if (
          typeof CSS !== "undefined" &&
          !CSS.supports("position-area", "block-end") &&
          menuTriggerRef.current
        ) {
          const rect = menuTriggerRef.current.getBoundingClientRect();
          const menuWidth = popover.offsetWidth || 200;
          const left = Math.max(
            8,
            Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8),
          );
          const top = Math.min(rect.bottom + 6, window.innerHeight - (popover.offsetHeight || 96) - 8);
          popover.style.left = `${left}px`;
          popover.style.top = `${top}px`;
        }
        if (menuFocusFirstOnOpenRef.current) {
          menuFocusFirstOnOpenRef.current = false;
          const firstItem = popover.querySelector<HTMLButtonElement>('[role="menuitem"]');
          firstItem?.focus({ preventScroll: true });
        }
      } else {
        menuFocusFirstOnOpenRef.current = false;
      }
    };
    popover.addEventListener("toggle", onToggle);
    return () => popover.removeEventListener("toggle", onToggle);
  }, [hasOverflowActions]);

  function closeMenu() {
    const popover = menuPopoverRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null;
    if (popover?.matches(":popover-open")) {
      popover.hidePopover?.();
    }
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
      menuFocusFirstOnOpenRef.current = true;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        const popover = menuPopoverRef.current as (HTMLDivElement & { showPopover?: () => void }) | null;
        if (popover && !popover.matches(":popover-open")) {
          popover.showPopover?.();
        } else if (popover) {
          popover.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus({ preventScroll: true });
        }
      }
    }
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const popover = menuPopoverRef.current;
    if (!popover) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
      menuTriggerRef.current?.focus({ preventScroll: true });
      return;
    }
    if (event.key === "Tab") {
      closeMenu();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const items = Array.from(popover.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    if (items.length === 0) return;
    event.preventDefault();
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    const nextIndex =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : currentIndex < 0
            ? 0
            : (currentIndex + (event.key === "ArrowUp" ? -1 : 1) + items.length) % items.length;
    items[nextIndex]?.focus({ preventScroll: true });
  }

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
      subtitle={demographicSubtitle}
      badges={
        isInactive ? (
          <div className="profile-badges">
            <span className="badge" data-tone="neutral">
              Inactivo
            </span>
          </div>
        ) : undefined
      }
      actions={
        <div className="group" data-onboarding-target="clinical-quick-actions">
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
              {generalMedicineMode ? "Nueva consulta" : "Registrar atención"}
            </button>
          )}
          {hasOverflowActions && (
            <div className="header-actions-overflow">
              <button
                ref={menuTriggerRef}
                id={menuTriggerId}
                type="button"
                className="icon-btn header-actions-trigger"
                aria-label="Más acciones"
                title="Más acciones"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                popoverTarget={menuPopoverId}
                onKeyDown={handleTriggerKeyDown}
              >
                <DotsThree size={18} aria-hidden="true" />
              </button>
              <div
                ref={menuPopoverRef}
                id={menuPopoverId}
                popover="auto"
                className="header-actions-popover"
              >
                <div
                  className="header-actions-menu"
                  role="menu"
                  aria-labelledby={menuTriggerId}
                  onKeyDown={handleMenuKeyDown}
                >
                  {onOpenPrintHistory && (
                    <button
                      type="button"
                      role="menuitem"
                      className="header-actions-menu__item"
                      onClick={() => {
                        closeMenu();
                        onOpenPrintHistory();
                      }}
                    >
                      <Printer size={16} aria-hidden="true" />
                      <span>Historia clínica</span>
                    </button>
                  )}
                  {canStartClinicalTour && (
                    <button
                      type="button"
                      role="menuitem"
                      className="header-actions-menu__item"
                      onClick={() => {
                        closeMenu();
                        onboarding?.startTour("clinical");
                      }}
                    >
                      <Compass size={16} aria-hidden="true" />
                      <span>Guía clínica</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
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

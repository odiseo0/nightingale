import { useEffect, useRef } from "react";
import {
  ClipboardText,
  Heartbeat,
  IdentificationCard,
  ShieldWarning,
  Syringe,
} from "@phosphor-icons/react";
import {
  visibleClinical,
  type AllergyState,
  type AntecedentState,
  type ClinicalPermissions,
  type ClinicalProfileState,
  type ConditionState,
  type EncounterState,
  type EntityView,
  type ImmunizationState,
  type SectionReviewView,
} from "../../shared/api/clinical";
import ClinicalBackgroundSection from "./ClinicalBackgroundSection";
import ClinicalProfileSection from "./ClinicalProfileSection";
import ClinicalRiskSection from "./ClinicalRiskSection";
import {
  activeAllergiesOf,
  canReadChartSection,
  canWriteChartSection,
  type ChartSectionId,
  type ProfileHubSectionId,
} from "./record-helpers";

interface Props {
  patientId: string;
  patientName: string;
  identityLine: string;
  birthDate?: string | null;
  pediatricsModuleActive?: boolean;
  zone: string;
  permissions: ClinicalPermissions;
  activeSection: ProfileHubSectionId;
  selectedRecordId: string | null;
  scrollNonce?: number;
  profile: ClinicalProfileState | null;
  profileView: EntityView<ClinicalProfileState> | null;
  allergies: EntityView<AllergyState>[];
  allergyReview: SectionReviewView | null;
  conditions: EntityView<ConditionState>[];
  conditionReview: SectionReviewView | null;
  antecedents: EntityView<AntecedentState>[];
  immunizations: EntityView<ImmunizationState>[];
  encounters: EntityView<EncounterState>[];
  sectionErrors: Partial<Record<ChartSectionId, string>>;
  onSelectSubsectionRecord: (
    section: ProfileHubSectionId,
    recordId: string | null,
  ) => void;
  onJumpToRecord: (section: ChartSectionId, recordId: string) => void;
  onChanged: () => Promise<void>;
}

const HUB_DOM_IDS: Record<ProfileHubSectionId, string> = {
  clinicalProfile: "perfil-base",
  allergies: "perfil-alergias",
  conditions: "perfil-condiciones",
  antecedents: "perfil-antecedentes",
  immunizations: "perfil-vacunas",
};

function scrollTargetIntoView(domId: string, moveFocus = false) {
  const el = document.getElementById(domId);
  if (!el) return;
  const reduced =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  if (moveFocus) {
    const focusTarget = document.getElementById(`${domId}-title`) ?? el;
    if (typeof focusTarget.focus === "function") {
      focusTarget.focus({ preventScroll: true });
    }
  }
}

/** Vista unificada de perfil clínico: datos base, alergias, condiciones, antecedentes y vacunas. */
export default function ClinicalProfileHub({
  patientId,
  patientName,
  identityLine,
  birthDate = null,
  pediatricsModuleActive = false,
  zone,
  permissions,
  activeSection,
  selectedRecordId,
  scrollNonce = 0,
  profile,
  profileView,
  allergies,
  allergyReview,
  conditions,
  conditionReview,
  antecedents,
  immunizations,
  encounters,
  sectionErrors,
  onSelectSubsectionRecord,
  onJumpToRecord,
  onChanged,
}: Props) {
  const mountedRef = useRef(false);
  const canReadProfile = canReadChartSection(permissions, "clinicalProfile");
  const canReadAllergies = canReadChartSection(permissions, "allergies");
  const canReadConditions = canReadChartSection(permissions, "conditions");
  const canReadAntecedents = canReadChartSection(permissions, "antecedents");
  const canReadImmunizations = canReadChartSection(permissions, "immunizations");

  const hasActiveAllergies =
    canReadAllergies && activeAllergiesOf(allergies).length > 0;
  const allergiesCount = canReadAllergies
    ? allergies.filter((row) => visibleClinical(row) !== null).length
    : 0;
  const conditionsCount = canReadConditions
    ? conditions.filter((row) => visibleClinical(row) !== null).length
    : 0;
  const antecedentsCount = canReadAntecedents
    ? antecedents.filter((row) => visibleClinical(row) !== null).length
    : 0;
  const immunizationsCount = canReadImmunizations
    ? immunizations.filter((row) => visibleClinical(row) !== null).length
    : 0;

  const visibleBlockCount = [
    canReadProfile,
    canReadAllergies,
    canReadConditions,
    canReadAntecedents,
    canReadImmunizations,
  ].filter(Boolean).length;

  useEffect(() => {
    if (typeof requestAnimationFrame !== "function") return;
    if (activeSection === "clinicalProfile" && !selectedRecordId) {
      if (!mountedRef.current) {
        mountedRef.current = true;
        return;
      }
      const raf = requestAnimationFrame(() => {
        scrollTargetIntoView("clinical-section-title", false);
      });
      return () => cancelAnimationFrame(raf);
    }
    mountedRef.current = true;
    const domId = HUB_DOM_IDS[activeSection];
    if (!domId) return;
    const raf = requestAnimationFrame(() => {
      scrollTargetIntoView(domId, !selectedRecordId);
    });
    return () => cancelAnimationFrame(raf);
  }, [activeSection, selectedRecordId, scrollNonce]);

  return (
    <section
      className="chart-section-panel card clinical-profile-hub"
      aria-labelledby="clinical-section-title"
    >
      <div className="clinical-profile-hub__header">
        <h2 id="clinical-section-title" tabIndex={-1}>
          Perfil clínico
        </h2>

        {visibleBlockCount > 1 && (
          <nav
            className="clinical-profile-hub__nav"
            aria-label="Bloques del perfil clínico"
          >
            {canReadProfile && (
              <button
                type="button"
                className="btn clinical-profile-hub__pill"
                onClick={() => scrollTargetIntoView(HUB_DOM_IDS.clinicalProfile, true)}
              >
                <IdentificationCard size={14} aria-hidden="true" />
                <span>Datos base</span>
              </button>
            )}
            {canReadAllergies && (
              <button
                type="button"
                className={`btn clinical-profile-hub__pill${hasActiveAllergies ? " clinical-profile-hub__pill--alert" : ""}`}
                onClick={() => scrollTargetIntoView(HUB_DOM_IDS.allergies, true)}
              >
                <ShieldWarning size={14} aria-hidden="true" />
                <span>Alergias ({allergiesCount})</span>
              </button>
            )}
            {canReadConditions && (
              <button
                type="button"
                className="btn clinical-profile-hub__pill"
                onClick={() => scrollTargetIntoView(HUB_DOM_IDS.conditions, true)}
              >
                <Heartbeat size={14} aria-hidden="true" />
                <span>Condiciones ({conditionsCount})</span>
              </button>
            )}
            {canReadAntecedents && (
              <button
                type="button"
                className="btn clinical-profile-hub__pill"
                onClick={() => scrollTargetIntoView(HUB_DOM_IDS.antecedents, true)}
              >
                <ClipboardText size={14} aria-hidden="true" />
                <span>Antecedentes ({antecedentsCount})</span>
              </button>
            )}
            {canReadImmunizations && (
              <button
                type="button"
                className="btn clinical-profile-hub__pill"
                onClick={() => scrollTargetIntoView(HUB_DOM_IDS.immunizations, true)}
              >
                <Syringe size={14} aria-hidden="true" />
                <span>Vacunas ({immunizationsCount})</span>
              </button>
            )}
          </nav>
        )}
      </div>

      <div className="clinical-profile-hub__blocks">
        {canReadProfile && (
          <ClinicalProfileSection
            embedded
            sectionDomId={HUB_DOM_IDS.clinicalProfile}
            patientId={patientId}
            patientName={patientName}
            identityLine={identityLine}
            birthDate={birthDate}
            pediatricsModuleActive={pediatricsModuleActive}
            zone={zone}
            writable={canWriteChartSection(permissions, "clinicalProfile")}
            canWriteMeasurements={canWriteChartSection(permissions, "measurements")}
            profile={profile}
            profileView={profileView}
            error={sectionErrors.clinicalProfile ?? null}
            onChanged={onChanged}
          />
        )}

        {canReadAllergies && (
          <ClinicalRiskSection
            embedded
            sectionDomId={HUB_DOM_IDS.allergies}
            section="allergies"
            patientId={patientId}
            patientName={patientName}
            identityLine={identityLine}
            zone={zone}
            writable={canWriteChartSection(permissions, "allergies")}
            rows={allergies}
            reviewView={allergyReview}
            error={sectionErrors.allergies ?? null}
            selectedId={activeSection === "allergies" ? selectedRecordId : null}
            onSelectId={(id) => onSelectSubsectionRecord("allergies", id)}
            onChanged={onChanged}
          />
        )}

        {canReadConditions && (
          <ClinicalRiskSection
            embedded
            sectionDomId={HUB_DOM_IDS.conditions}
            section="conditions"
            patientId={patientId}
            patientName={patientName}
            identityLine={identityLine}
            zone={zone}
            writable={canWriteChartSection(permissions, "conditions")}
            rows={conditions}
            reviewView={conditionReview}
            error={sectionErrors.conditions ?? null}
            selectedId={activeSection === "conditions" ? selectedRecordId : null}
            onSelectId={(id) => onSelectSubsectionRecord("conditions", id)}
            onChanged={onChanged}
          />
        )}

        {canReadAntecedents && (
          <ClinicalBackgroundSection
            embedded
            sectionDomId={HUB_DOM_IDS.antecedents}
            section="antecedents"
            patientId={patientId}
            patientName={patientName}
            identityLine={identityLine}
            zone={zone}
            writable={canWriteChartSection(permissions, "antecedents")}
            canReadEncounters={canReadChartSection(permissions, "encounters")}
            encounters={encounters}
            rows={antecedents}
            error={sectionErrors.antecedents ?? null}
            selectedId={activeSection === "antecedents" ? selectedRecordId : null}
            onSelectId={(id) => onSelectSubsectionRecord("antecedents", id)}
            onJumpToRecord={onJumpToRecord}
            onChanged={onChanged}
          />
        )}

        {canReadImmunizations && (
          <ClinicalBackgroundSection
            embedded
            sectionDomId={HUB_DOM_IDS.immunizations}
            section="immunizations"
            patientId={patientId}
            patientName={patientName}
            identityLine={identityLine}
            zone={zone}
            writable={canWriteChartSection(permissions, "immunizations")}
            canReadEncounters={canReadChartSection(permissions, "encounters")}
            encounters={encounters}
            rows={immunizations}
            error={sectionErrors.immunizations ?? null}
            selectedId={activeSection === "immunizations" ? selectedRecordId : null}
            onSelectId={(id) => onSelectSubsectionRecord("immunizations", id)}
            onJumpToRecord={onJumpToRecord}
            onChanged={onChanged}
          />
        )}
      </div>
    </section>
  );
}

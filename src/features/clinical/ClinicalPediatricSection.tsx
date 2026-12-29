import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Plus, SlidersHorizontal } from "@phosphor-icons/react";
import { civilToday } from "../appointments/presentation";
import {
  listPediatricAdolescentAssessments,
  visibleClinical,
  type AllergyState,
  type ConditionState,
  type EncounterState,
  type EntityView,
  type ImmunizationState,
  type MeasurementState,
  type SexAtBirth,
} from "../../shared/api/clinical";
import ClinicalGrowthPanel from "./ClinicalGrowthPanel";
import ClinicalImmunizationSchedulePanel from "./ClinicalImmunizationSchedulePanel";
import ClinicalPediatricAdolescentPanel from "./ClinicalPediatricAdolescentPanel";
import ClinicalPediatricDevelopmentPanel from "./ClinicalPediatricDevelopmentPanel";
import ClinicalPediatricPhysicalExamPanel from "./ClinicalPediatricPhysicalExamPanel";
import ClinicalPediatricVitalsPanel from "./ClinicalPediatricVitalsPanel";
import ClinicalPediatricVisitModal from "./ClinicalPediatricVisitModal";
import {
  formatClinicalAge,
  formatClinicalKnownDate,
  type ChartSectionId,
} from "./record-helpers";
import {
  ageDaysOn,
  findPediatricEncounters,
} from "./pediatric-helpers";

type PediatricSubTabId =
  | "summary"
  | "growth"
  | "immunizations"
  | "development"
  | "adolescent";

interface Props {
  patientId: string;
  patientName: string;
  identityLine: string;
  birthDate: string | null;
  sexAtBirth?: SexAtBirth | null;
  zone: string;
  locationCountry?: string | null;
  canReadEncounters?: boolean;
  canWriteEncounters: boolean;
  canReadConditions: boolean;
  canReadAllergies: boolean;
  canReadMeasurements: boolean;
  canWriteMeasurements: boolean;
  canReadImmunizations: boolean;
  canWriteImmunizations: boolean;
  moduleInactive?: boolean;
  adolescentModuleActive?: boolean;
  role?: string;
  encounters: EntityView<EncounterState>[];
  conditions: EntityView<ConditionState>[];
  allergies: EntityView<AllergyState>[];
  immunizations: EntityView<ImmunizationState>[];
  measurements?: EntityView<MeasurementState>[];
  hasProvisionalProfile?: boolean;
  onJumpToRecord: (section: ChartSectionId, recordId: string) => void;
  onChanged: () => Promise<void>;
  onOpenPediatricVisit?: (kind: "well_child" | "morbidity") => void;
}

/** Espacio clínico de Pediatría organizado en sub-pestañas enfocadas para uso diario sin sobrecarga. */
export default function ClinicalPediatricSection({
  patientId,
  patientName,
  identityLine,
  birthDate,
  sexAtBirth = null,
  zone,
  locationCountry = null,
  canReadEncounters = true,
  canWriteEncounters,
  canReadMeasurements,
  canWriteMeasurements,
  canReadImmunizations,
  canWriteImmunizations,
  moduleInactive = false,
  adolescentModuleActive = false,
  role = "",
  encounters,
  immunizations,
  measurements = [],
  hasProvisionalProfile = false,
  onJumpToRecord,
  onChanged,
  onOpenPediatricVisit,
}: Props) {
  const [activeTab, setActiveTab] = useState<PediatricSubTabId>("summary");
  const [hasAdolescentHistory, setHasAdolescentHistory] = useState(false);
  const [visitModalOpen, setVisitModalOpen] = useState(false);
  const tabRefs = useRef<Partial<Record<PediatricSubTabId, HTMLButtonElement | null>>>({});

  useEffect(() => {
    setActiveTab("summary");
  }, [patientId]);

  useEffect(() => {
    if (adolescentModuleActive || !canReadEncounters) {
      setHasAdolescentHistory(false);
      return;
    }
    let cancelled = false;
    listPediatricAdolescentAssessments(patientId, false)
      .then((rows) => {
        if (!cancelled) setHasAdolescentHistory(rows.length > 0);
      })
      .catch(() => {
        if (!cancelled) setHasAdolescentHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [patientId, adolescentModuleActive, canReadEncounters]);

  const tabs = useMemo(() => {
    const items: { id: PediatricSubTabId; label: string }[] = [
      { id: "summary", label: "Resumen y vitales" },
    ];
    if (canReadMeasurements) {
      items.push({ id: "growth", label: "Crecimiento" });
    }
    if (canReadImmunizations) {
      items.push({ id: "immunizations", label: "Vacunas" });
    }
    if (canReadEncounters) {
      items.push({ id: "development", label: "Examen y desarrollo" });
      if (adolescentModuleActive || hasAdolescentHistory) {
        items.push({ id: "adolescent", label: "Adolescencia" });
      }
    }
    return items;
  }, [
    canReadMeasurements,
    canReadImmunizations,
    canReadEncounters,
    adolescentModuleActive,
    hasAdolescentHistory,
  ]);

  const effectiveTab = tabs.some((t) => t.id === activeTab)
    ? activeTab
    : (tabs[0]?.id ?? "summary");

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const target = tabs[nextIndex];
    setActiveTab(target.id);
    tabRefs.current[target.id]?.focus();
  }

  const pediatricVisits = findPediatricEncounters(encounters);
  const latestVisit = pediatricVisits[0] ?? null;
  const todayIso = civilToday(zone);
  const ageDays = ageDaysOn(birthDate, todayIso);
  const ageLabel =
    ageDays !== null && ageDays < 31
      ? `${ageDays} ${ageDays === 1 ? "día" : "días"}`
      : formatClinicalAge(birthDate, null, todayIso) || "Edad sin registrar";

  const canStartVisit = canWriteEncounters && !moduleInactive;
  const validImmunizationsCount = immunizations.filter(
    (i) => visibleClinical(i)?.recordStatus !== "entered-in-error",
  ).length;

  return (
    <section
      className="chart-section-panel card"
      aria-labelledby="clinical-section-title"
    >
      <div className="pediatric-workspace">
        <header className="pediatric-header">
          <div>
            <h2 id="clinical-section-title" tabIndex={-1}>
              Pediatría
            </h2>
            <p className="muted">{identityLine || ageLabel}</p>
          </div>
          <div className="group">
            <Link
              className="btn small-button"
              to={`/configuracion/plantillas?patientId=${patientId}&seccion=pediatric`}
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              Plantillas clínicas
            </Link>
            {canStartVisit && (
              <button
                type="button"
                className="btn btn--primary small-button"
                onClick={() => {
                  if (onOpenPediatricVisit) {
                    onOpenPediatricVisit("well_child");
                  } else {
                    setVisitModalOpen(true);
                  }
                }}
              >
                <Plus size={14} aria-hidden="true" />
                {latestVisit ? "Registrar control" : "Registrar primer control"}
              </button>
            )}
          </div>
        </header>

        {moduleInactive && (
          <p className="notice" role="status">
            El módulo de Pediatría está desactivado en esta cuenta. Los registros históricos se conservan en solo lectura.
          </p>
        )}

        <div
          className="pediatric-subtabs"
          role="tablist"
          aria-label="Secciones de Pediatría"
        >
          {tabs.map((tab, idx) => {
            const selected = tab.id === effectiveTab;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                id={`pediatric-tab-${tab.id}`}
                type="button"
                role="tab"
                className="pediatric-subtab"
                aria-selected={selected}
                aria-controls={`pediatric-panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div
          id={`pediatric-panel-${effectiveTab}`}
          className="pediatric-tab-panel"
          role="tabpanel"
          aria-labelledby={`pediatric-tab-${effectiveTab}`}
        >
          {effectiveTab === "summary" && (
            <>
              <div className="pediatric-continuity">
                <section className="pediatric-summary">
                  <h3>Último control</h3>
                  {latestVisit ? (
                    <>
                      <p>
                        <strong className="tabular-nums">
                          {formatClinicalKnownDate(latestVisit.state.occurredAt, zone)}
                        </strong>
                      </p>
                      {latestVisit.state.reason && <p>{latestVisit.state.reason}</p>}
                      {latestVisit.details.companion && (
                        <p className="small muted">
                          Acompañante: {latestVisit.details.companion}
                        </p>
                      )}
                      <button
                        type="button"
                        className="btn small-button"
                        onClick={() =>
                          onJumpToRecord("encounters", latestVisit.state.encounterId)
                        }
                      >
                        Ver atención
                        <ArrowRight size={14} aria-hidden="true" />
                      </button>
                    </>
                  ) : (
                    <p className="muted">Aún no hay controles pediátricos.</p>
                  )}
                </section>

                <section className="pediatric-summary">
                  <h3>Próximo control</h3>
                  {latestVisit?.details.nextDate && (
                    <p>
                      <strong className="tabular-nums">
                        {formatClinicalKnownDate(latestVisit.details.nextDate, zone)}
                      </strong>
                    </p>
                  )}
                  <p className={latestVisit?.details.nextAction ? "" : "muted"}>
                    {latestVisit?.details.nextAction ||
                      (latestVisit?.details.nextDate
                        ? "Sin acción pendiente registrada."
                        : "Sin seguimiento acordado.")}
                  </p>
                </section>

                {canReadImmunizations && (
                  <section className="pediatric-summary">
                    <h3>Vacunas</h3>
                    <p className={latestVisit?.details.vaccineReview ? "" : "muted"}>
                      {latestVisit?.details.vaccineReview ||
                        "Sin revisión en el último control."}
                    </p>
                    <button
                      type="button"
                      className="btn small-button tabular-nums"
                      onClick={() => setActiveTab("immunizations")}
                    >
                      Ver vacunas ({validImmunizationsCount})
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </section>
                )}
              </div>

              {canReadMeasurements && (
                <ClinicalPediatricVitalsPanel
                  patientId={patientId}
                  zone={zone}
                  measurements={measurements}
                  hasProvisionalProfile={hasProvisionalProfile}
                />
              )}
            </>
          )}

          {effectiveTab === "growth" && canReadMeasurements && (
            <ClinicalGrowthPanel
              patientId={patientId}
              zone={zone}
              birthDate={birthDate}
              sexAtBirth={sexAtBirth}
              canWriteMeasurements={canWriteMeasurements}
              canReadEncounters={canReadEncounters}
              encounters={encounters}
              measurements={measurements}
              hasProvisionalProfile={hasProvisionalProfile}
              onChanged={onChanged}
              onJumpToRecord={onJumpToRecord}
            />
          )}

          {effectiveTab === "immunizations" && canReadImmunizations && (
            <ClinicalImmunizationSchedulePanel
              patientId={patientId}
              birthDate={birthDate}
              zone={zone}
              locationCountry={locationCountry}
              immunizations={immunizations}
              canWriteImmunizations={canWriteImmunizations}
              moduleInactive={moduleInactive}
              encounters={encounters}
              onChanged={onChanged}
            />
          )}

          {effectiveTab === "development" && canReadEncounters && (
            <>
              <ClinicalPediatricPhysicalExamPanel
                patientId={patientId}
                birthDate={birthDate}
                zone={zone}
                encounters={encounters}
                canWriteEncounters={canWriteEncounters}
                moduleInactive={moduleInactive}
                onChanged={onChanged}
              />
              <ClinicalPediatricDevelopmentPanel
                patientId={patientId}
                birthDate={birthDate}
                zone={zone}
                canReadEncounters={canReadEncounters}
                canWriteEncounters={canWriteEncounters}
                moduleInactive={moduleInactive}
                role={role}
                adolescentModuleActive={adolescentModuleActive}
                onOpenAdolescentTab={
                  adolescentModuleActive ? () => setActiveTab("adolescent") : undefined
                }
                encounters={encounters}
              />
            </>
          )}

          {effectiveTab === "adolescent" &&
            canReadEncounters &&
            (adolescentModuleActive || hasAdolescentHistory) && (
              <ClinicalPediatricAdolescentPanel
                patientId={patientId}
                zone={zone}
                sexAtBirth={sexAtBirth}
                encounters={encounters}
                role={role}
                canReadEncounters={canReadEncounters}
                canWriteEncounters={canWriteEncounters}
                adolescentModuleActive={adolescentModuleActive}
                onChanged={onChanged}
              />
            )}
        </div>
      </div>

      {!onOpenPediatricVisit && (
        <ClinicalPediatricVisitModal
          open={visitModalOpen}
          patientId={patientId}
          patientName={patientName}
          zone={zone}
          birthDate={birthDate}
          isFirstVisit={latestVisit === null}
          canWriteMeasurements={canWriteMeasurements}
          canReadImmunizations={canReadImmunizations}
          canWriteImmunizations={canWriteImmunizations}
          canMarkConfidential={role === "owner" && adolescentModuleActive}
          immunizations={immunizations}
          previousNextAction={latestVisit?.details.nextAction}
          previousNextDate={latestVisit?.details.nextDate}
          onClose={() => setVisitModalOpen(false)}
          onSaved={onChanged}
        />
      )}
    </section>
  );
}

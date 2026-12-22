import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Plus, SlidersHorizontal } from "@phosphor-icons/react";
import {
  visibleClinical,
  type AllergyState,
  type ConditionState,
  type EncounterState,
  type EntityView,
  type ImmunizationState,
} from "../../shared/api/clinical";
import ClinicalGrowthPanel from "./ClinicalGrowthPanel";
import ClinicalImmunizationSchedulePanel from "./ClinicalImmunizationSchedulePanel";
import ClinicalPediatricAdolescentPanel from "./ClinicalPediatricAdolescentPanel";
import ClinicalPediatricDevelopmentPanel from "./ClinicalPediatricDevelopmentPanel";
import ClinicalPediatricPhysicalExamPanel from "./ClinicalPediatricPhysicalExamPanel";
import ClinicalPediatricVitalsPanel from "./ClinicalPediatricVitalsPanel";
import ClinicalPediatricVisitModal from "./ClinicalPediatricVisitModal";
import {
  activeAllergiesOf,
  activeConditionsOf,
  formatClinicalAge,
  formatClinicalKnownDate,
  type ChartSectionId,
} from "./record-helpers";
import {
  ageDaysOn,
  findPediatricEncounters,
} from "./pediatric-helpers";

interface Props {
  patientId: string;
  patientName: string;
  identityLine: string;
  birthDate: string | null;
  zone: string;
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
  onJumpToRecord: (section: ChartSectionId, recordId: string) => void;
  onChanged: () => Promise<void>;
  onOpenPediatricVisit?: (kind: "well_child" | "morbidity") => void;
}

/** T34–T36 · Espacio clínico de Pediatría con elegibilidad, control compuesto y crecimiento en línea. */
export default function ClinicalPediatricSection({
  patientId,
  patientName,
  identityLine,
  birthDate,
  zone,
  canReadEncounters = true,
  canWriteEncounters,
  canReadConditions,
  canReadAllergies,
  canReadMeasurements,
  canWriteMeasurements,
  canReadImmunizations,
  canWriteImmunizations,
  moduleInactive = false,
  adolescentModuleActive = false,
  role = "",
  encounters,
  conditions,
  allergies,
  immunizations,
  onJumpToRecord,
  onChanged,
  onOpenPediatricVisit,
}: Props) {
  const [visitModalOpen, setVisitModalOpen] = useState(false);

  const pediatricVisits = findPediatricEncounters(encounters);
  const latestVisit = pediatricVisits[0] ?? null;
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const ageDays = ageDaysOn(birthDate, todayIso);
  const ageLabel =
    ageDays !== null && ageDays < 31
      ? `${ageDays} ${ageDays === 1 ? "día" : "días"}`
      : formatClinicalAge(birthDate, null, todayIso) || "Edad sin registrar";

  const activeConditions = canReadConditions ? activeConditionsOf(conditions) : [];
  const activeAllergies = canReadAllergies ? activeAllergiesOf(allergies) : [];
  const canStartVisit = canWriteEncounters && !moduleInactive;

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
            <p className="muted">
              {ageLabel}
              {identityLine ? ` · ${identityLine}` : ""}
            </p>
          </div>
          <div className="group">
            <Link
              className="btn small-button"
              to={`/configuracion/plantillas?patientId=${patientId}&section=pediatric`}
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

        <dl className="pediatric-context">
          <div>
            <dt>Acompañante del último control</dt>
            <dd>{latestVisit?.details.companion || "Sin registrar"}</dd>
          </div>
          {canReadConditions && (
            <div>
              <dt>Condiciones activas</dt>
              <dd>
                {activeConditions.length === 0 ? (
                  "Sin registros activos"
                ) : (
                  <button
                    type="button"
                    className="btn small-button"
                    onClick={() => onJumpToRecord("conditions", "")}
                  >
                    {activeConditions.length} activa(s)
                  </button>
                )}
              </dd>
            </div>
          )}
          {canReadAllergies && (
            <div>
              <dt>Alergias activas</dt>
              <dd>
                {activeAllergies.length === 0 ? (
                  "Sin registros activos"
                ) : (
                  <button
                    type="button"
                    className="btn small-button"
                    onClick={() => onJumpToRecord("allergies", "")}
                  >
                    {activeAllergies.length} activa(s)
                  </button>
                )}
              </dd>
            </div>
          )}
        </dl>

        {canReadMeasurements && (
          <>
            <ClinicalGrowthPanel
              patientId={patientId}
              zone={zone}
              birthDate={birthDate}
              onJumpToRecord={onJumpToRecord}
            />
            <ClinicalPediatricVitalsPanel patientId={patientId} zone={zone} />
          </>
        )}

        <div className="pediatric-continuity">
          <section className="pediatric-summary">
            <h3>Último control</h3>
            {latestVisit ? (
              <>
                <p>
                  <strong>
                    {formatClinicalKnownDate(latestVisit.state.occurredAt, zone)}
                  </strong>
                </p>
                {latestVisit.state.reason && <p>{latestVisit.state.reason}</p>}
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
                <strong>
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
                className="btn small-button"
                onClick={() => onJumpToRecord("immunizations", "")}
              >
                Ver vacunas ({immunizations.filter((i) => visibleClinical(i)?.recordStatus !== "entered-in-error").length})
              </button>
            </section>
          )}
        </div>

        {canReadImmunizations && (
          <ClinicalImmunizationSchedulePanel
            patientId={patientId}
            birthDate={birthDate}
            zone={zone}
            canWriteImmunizations={canWriteImmunizations}
            moduleInactive={moduleInactive}
            encounters={encounters}
            onChanged={onChanged}
          />
        )}

        {canReadEncounters && (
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
              encounters={encounters}
            />
            <ClinicalPediatricAdolescentPanel
              patientId={patientId}
              zone={zone}
              encounters={encounters}
              role={role}
              canReadEncounters={canReadEncounters}
              canWriteEncounters={canWriteEncounters}
              adolescentModuleActive={adolescentModuleActive}
              onChanged={onChanged}
            />
          </>
        )}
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
        canMarkConfidential={role === "owner" && (!moduleInactive || adolescentModuleActive)}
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

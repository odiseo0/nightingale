import { Link } from "react-router-dom";
import { ArrowRight, ShieldWarning } from "@phosphor-icons/react";
import {
  visibleClinical,
  type AllergyState,
  type CarePlanState,
  type ClinicalPermissions,
  type ClinicalProfileState,
  type ConditionState,
  type EncounterState,
  type EntityView,
  type LastVisitState,
  type MeasurementState,
  type SectionReviewView,
} from "../../shared/api/clinical";
import { partitionCarePlans } from "./care-helpers";
import ClinicalFollowUpSuggestionsPanel from "./ClinicalFollowUpSuggestionsPanel";
import { findPediatricEncounters } from "./pediatric-helpers";
import {
  activeAllergiesOf,
  activeConditionsOf,
  ALLERGY_VERIFICATION_STATUS_LABELS,
  canReadChartSection,
  canWriteChartSection,
  CONDITION_VERIFICATION_STATUS_LABELS,
  formatClinicalAge,
  formatClinicalKnownDate,
  localTodayIso,
  SEX_AT_BIRTH_LABELS,
  SOURCE_TYPE_LABELS,
  type ChartSectionId,
} from "./record-helpers";

interface Props {
  patientId: string;
  zone: string;
  permissions: ClinicalPermissions;
  profile: ClinicalProfileState | null;
  conditions: EntityView<ConditionState>[];
  allergies: EntityView<AllergyState>[];
  conditionReview?: SectionReviewView | null;
  allergyReview?: SectionReviewView | null;
  encounters: EntityView<EncounterState>[];
  carePlans: EntityView<CarePlanState>[];
  lastVisit: LastVisitState | null;
  measurementsSummary: MeasurementState[];
  dentalFindingsCount?: number;
  pediatricsModuleActive?: boolean;
  hasPediatricHistory?: boolean;
  onSelectSection: (section: ChartSectionId, recordId?: string) => void;
  onEditEncounter?: (row: EntityView<EncounterState>) => void;
}

const MEASUREMENT_LABELS: Record<MeasurementState["kind"], { label: string; unit: string }> = {
  blood_pressure: { label: "Presión arterial", unit: "mmHg" },
  heart_rate: { label: "Frecuencia cardíaca", unit: "lpm" },
  weight: { label: "Peso", unit: "kg" },
  temperature: { label: "Temperatura", unit: "°C" },
  oxygen_saturation: { label: "Saturación", unit: "%" },
  length: { label: "Longitud", unit: "cm" },
  height: { label: "Talla (de pie)", unit: "cm" },
  head_circumference: { label: "Perímetro cefálico", unit: "cm" },
  respiratory_rate: { label: "Frecuencia respiratoria", unit: "rpm" },
};

function formatMeasurementValue(item: MeasurementState): string {
  if (item.kind !== "blood_pressure") {
    return item.value !== null && item.value !== undefined ? String(item.value) : "";
  }
  if (item.systolicValue !== null && item.diastolicValue !== null) {
    return `${item.systolicValue}/${item.diastolicValue}`;
  }
  if (item.systolicValue !== null) return `Sistólica ${item.systolicValue}`;
  if (item.diastolicValue !== null) return `Diastólica ${item.diastolicValue}`;
  return "";
}

/** T20 · Resumen clínico con visibilidad estrictamente limitada a secciones legibles. */
export default function ClinicalOverviewPanel({
  patientId,
  zone,
  permissions,
  profile,
  conditions,
  allergies,
  conditionReview = null,
  allergyReview = null,
  encounters,
  carePlans,
  lastVisit,
  measurementsSummary,
  dentalFindingsCount = 0,
  pediatricsModuleActive = false,
  hasPediatricHistory = false,
  onSelectSection,
  onEditEncounter,
}: Props) {
  const canProfile = canReadChartSection(permissions, "clinicalProfile");
  const canConditions = canReadChartSection(permissions, "conditions");
  const canAllergies = canReadChartSection(permissions, "allergies");
  const canEncounters = canReadChartSection(permissions, "encounters");
  const canWriteEncounters = canWriteChartSection(permissions, "encounters");
  const canMeasurements = canReadChartSection(permissions, "measurements");

  const activeConditions = canConditions ? activeConditionsOf(conditions) : [];
  const activeAllergies = canAllergies ? activeAllergiesOf(allergies) : [];
  const todayIso = localTodayIso();
  const pediatricVisits = canEncounters ? findPediatricEncounters(encounters) : [];
  const showPediatricCard =
    canEncounters &&
    (pediatricsModuleActive || hasPediatricHistory || pediatricVisits.length > 0);

  const latestEncounterRow = canEncounters
    ? encounters
        .map((row) => ({ row, state: visibleClinical(row) }))
        .filter(
          (entry): entry is { row: EntityView<EncounterState>; state: EncounterState } =>
            entry.state !== null && entry.state.recordStatus !== "entered-in-error",
        )
        .sort((a, b) => b.state.occurredAt.localeCompare(a.state.occurredAt))[0] ?? null
    : null;

  const latestEncounter = latestEncounterRow?.state ?? null;
  const highlights = latestEncounter
    ? (
        [
          ["Valoración", latestEncounter.assessment],
          ["Indicaciones", latestEncounter.indications],
          ["Hallazgos", latestEncounter.findings],
          ["Motivo", latestEncounter.reason],
        ] as [string, string | null][]
      )
        .filter(([, value]) => Boolean(value && value.trim()))
        .slice(0, 2)
    : [];

  const ageText = profile
    ? formatClinicalAge(profile.birthDate, profile.ageYears, todayIso)
    : "";

  return (
    <div className="clinical-overview">
      <h2 id="clinical-section-title" tabIndex={-1}>
        Resumen clínico
      </h2>

      {canProfile && (
        <section className="chart-profile-summary" aria-labelledby="chart-profile-title">
          <h3 id="chart-profile-title">Perfil clínico</h3>
          <dl>
            <div>
              <dt>Sexo</dt>
              <dd>
                {profile?.sexAtBirth
                  ? SEX_AT_BIRTH_LABELS[profile.sexAtBirth]
                  : "Sin registrar"}
              </dd>
            </div>
            <div>
              <dt>Edad</dt>
              <dd>{ageText || "Sin registrar"}</dd>
            </div>
          </dl>
          <button
            type="button"
            className="btn btn--subtle small-button clinical-context-link"
            onClick={() => onSelectSection("clinicalProfile")}
          >
            Ver perfil
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </section>
      )}

      {(canConditions || canAllergies) && (
        <div className="chart-safety-row">
          {canConditions && (
            <section className="clinical-context-group" aria-labelledby="overview-conditions-title">
              <h3 id="overview-conditions-title">Condiciones activas</h3>
              {activeConditions.length === 0 ? (
                <p className="small muted">
                  {conditionReview?.review.informationStatus === "none_known"
                    ? "Ninguna conocida."
                    : "Sin registros disponibles."}
                </p>
              ) : (
                <ul>
                  {activeConditions.map((row) => {
                    const item = visibleClinical(row);
                    if (!item) return null;
                    const tone = item.verificationStatus === "confirmed" ? "neutral" : "amber";
                    return (
                      <li key={item.conditionId}>
                        <div className="clinical-risk-name">
                          <strong>{item.name}</strong>
                          <span className="badge" data-tone={tone}>
                            {CONDITION_VERIFICATION_STATUS_LABELS[item.verificationStatus]}
                          </span>
                        </div>
                        <p className="small muted">
                          {[
                            SOURCE_TYPE_LABELS[item.sourceType],
                            item.onsetDate ? formatClinicalKnownDate(item.onsetDate, zone) : "",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
              <button
                type="button"
                className="btn btn--subtle small-button clinical-context-link"
                onClick={() => onSelectSection("conditions")}
              >
                Ver condiciones
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </section>
          )}

          {canAllergies && (
            <section
              className={`clinical-allergy-strip${activeAllergies.length ? " has-entries" : ""}`}
              aria-labelledby="clinical-allergy-title"
            >
              <h3 id="clinical-allergy-title">
                <ShieldWarning size={16} aria-hidden="true" />
                Alergias activas
              </h3>
              {activeAllergies.length === 0 ? (
                <p className="small muted">
                  {allergyReview?.review.informationStatus === "none_known"
                    ? "Ninguna conocida."
                    : "Sin registros disponibles."}
                </p>
              ) : (
                <ul>
                  {activeAllergies.map((row) => {
                    const item = visibleClinical(row);
                    if (!item) return null;
                    const tone = item.verificationStatus === "confirmed" ? "neutral" : "amber";
                    return (
                      <li key={item.allergyId}>
                        <div className="clinical-risk-name">
                          <strong>{item.substance}</strong>
                          <span className="badge" data-tone={tone}>
                            {ALLERGY_VERIFICATION_STATUS_LABELS[item.verificationStatus]}
                          </span>
                        </div>
                        {item.reactionDescription && (
                          <p className="small muted">{item.reactionDescription}</p>
                        )}
                        <p className="small muted">
                          {[
                            SOURCE_TYPE_LABELS[item.sourceType],
                            item.onsetDate ? formatClinicalKnownDate(item.onsetDate, zone) : "",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
              <button
                type="button"
                className="btn btn--subtle small-button clinical-context-link"
                onClick={() => onSelectSection("allergies")}
              >
                Ver alergias
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </section>
          )}
        </div>
      )}

      {showPediatricCard && (
        <section className="pediatric-start" aria-label="Pediatría">
          <div>
            <h3>{pediatricVisits.length > 0 ? "Pediatría" : "Control pediátrico"}</h3>
            <p className="small muted">
              {pediatricVisits.length > 0
                ? "Crecimiento en línea, controles y seguimiento."
                : "Guarda el primer control para activar la vista pediátrica en esta ficha."}
            </p>
          </div>
          <button
            type="button"
            className="btn small-button"
            onClick={() => onSelectSection("pediatric")}
          >
            {pediatricVisits.length > 0 ? "Abrir Pediatría" : "Ir a Pediatría"}
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </section>
      )}

      {canEncounters && (
        <section
          className="clinical-context-group clinical-last"
          aria-labelledby="clinical-last-title"
        >
          <div className="clinical-history-head">
            <h3 id="clinical-last-title">Última atención</h3>
            {latestEncounter && (
              <div className="group">
                {canWriteEncounters &&
                  (onEditEncounter && latestEncounterRow?.row ? (
                    <button
                      type="button"
                      className="btn small-button"
                      onClick={() => onEditEncounter(latestEncounterRow.row)}
                    >
                      Corregir atención
                    </button>
                  ) : (
                    <Link
                      className="btn small-button"
                      to={`/paciente/${patientId}/clinica/encounters/${latestEncounter.encounterId}/editar`}
                      state={{ row: latestEncounterRow?.row }}
                    >
                      Corregir atención
                    </Link>
                  ))}
                <button
                  type="button"
                  className="btn btn--subtle small-button clinical-context-link"
                  onClick={() => onSelectSection("encounters", latestEncounter.encounterId)}
                >
                  Ver atención completa
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          {latestEncounter ? (
            <>
              <div className="clinical-last-identity">
                <strong>{latestEncounter.reason || "Atención clínica"}</strong>
                <time className="small muted" dateTime={latestEncounter.occurredAt}>
                  {formatClinicalKnownDate(latestEncounter.occurredAt, zone)}
                </time>
              </div>
              {highlights.length > 0 && (
                <dl className="clinical-highlights">
                  {highlights.map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </>
          ) : lastVisit?.provisionalAt || lastVisit?.acceptedAt ? (
            <div className="clinical-last-identity">
              <strong>Atención registrada</strong>
              <span className="small muted">
                {lastVisit.provisionalAt
                  ? `Provisional: ${formatClinicalKnownDate(lastVisit.provisionalAt, zone)}`
                  : lastVisit.acceptedAt
                    ? formatClinicalKnownDate(lastVisit.acceptedAt, zone)
                    : ""}
              </span>
            </div>
          ) : (
            <p className="small muted">Sin atenciones registradas.</p>
          )}
        </section>
      )}

      {canReadChartSection(permissions, "carePlans") && (() => {
        const activePlans = partitionCarePlans(carePlans).open
          .map((row) => visibleClinical(row))
          .filter((p): p is CarePlanState => p !== null && p.planStatus === "active");
        if (activePlans.length === 0) return null;
        return (
          <section className="clinical-context-group care-overview" aria-labelledby="care-overview-title">
            <div className="clinical-history-head">
              <h3 id="care-overview-title">Seguimiento</h3>
              <button
                type="button"
                className="btn btn--subtle small-button clinical-context-link"
                onClick={() => onSelectSection("carePlans", activePlans[0].planId)}
              >
                Abrir plan
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
            <div>
              <strong>{activePlans[0].title}</strong>
              {activePlans[0].purpose && (
                <p className="small muted">{activePlans[0].purpose}</p>
              )}
            </div>
          </section>
        );
      })()}

      {canMeasurements && (
        <section
          className="clinical-context-group clinical-measurement-group"
          aria-labelledby="overview-measurements-title"
        >
          <h3 id="overview-measurements-title">Mediciones recientes</h3>
          {measurementsSummary.length === 0 ? (
            <p className="small muted">Sin mediciones registradas.</p>
          ) : (
            <dl className="clinical-measurements">
              {measurementsSummary.map((item) => {
                const meta = MEASUREMENT_LABELS[item.kind];
                const reading = formatMeasurementValue(item);
                if (!reading) return null;
                return (
                  <div key={item.measurementId}>
                    <dt>{meta?.label ?? item.kind}</dt>
                    <dd>
                      <strong className="tabular">
                        {reading} <span className="small">{meta?.unit ?? item.unit}</span>
                      </strong>
                      <time className="small muted" dateTime={item.measuredAt}>
                        {formatClinicalKnownDate(item.measuredAt, zone)}
                      </time>
                    </dd>
                  </div>
                );
              })}
            </dl>
          )}
          <button
            type="button"
            className="btn btn--subtle small-button clinical-context-link"
            onClick={() => onSelectSection("measurements")}
          >
            Ver mediciones
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </section>
      )}

      <ClinicalFollowUpSuggestionsPanel
        patientId={patientId}
        zone={zone}
        refreshSignal={encounters.length + carePlans.length + dentalFindingsCount}
      />
    </div>
  );
}

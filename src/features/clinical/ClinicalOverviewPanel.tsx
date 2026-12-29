import { Link } from "react-router-dom";
import { ArrowRight, Plus, ShieldWarning } from "@phosphor-icons/react";
import {
  visibleClinical,
  type AllergyState,
  type CarePlanState,
  type ClinicalPermissions,
  type ClinicalProfileState,
  type ConditionState,
  type DiagnosticReportState,
  type EncounterState,
  type EntityView,
  type ImmunizationState,
  type LastVisitState,
  type MeasurementState,
  type SectionReviewView,
} from "../../shared/api/clinical";
import { civilToday } from "../appointments/presentation";
import { parseEncounterIndications, partitionCarePlans } from "./care-helpers";
import ClinicalFollowUpSuggestionsPanel from "./ClinicalFollowUpSuggestionsPanel";
import { computeAdultBmi, isAdultPatientOn } from "./consultation-helpers";
import { ageDaysOn, findPediatricEncounters, wellChildAgeStage } from "./pediatric-helpers";
import { REPORT_KIND_LABELS } from "./report-helpers";
import {
  activeAllergiesOf,
  activeConditionsOf,
  ALLERGY_VERIFICATION_STATUS_LABELS,
  canReadChartSection,
  canWriteChartSection,
  CONDITION_VERIFICATION_STATUS_LABELS,
  formatClinicalAge,
  formatClinicalKnownDate,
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
  measurements?: EntityView<MeasurementState>[];
  diagnosticReports?: EntityView<DiagnosticReportState>[];
  dentalFindingsCount?: number;
  generalMedicineMode?: boolean;
  pediatricsModuleActive?: boolean;
  hasPediatricHistory?: boolean;
  birthDate?: string | null;
  immunizations?: EntityView<ImmunizationState>[];
  onSelectSection: (section: ChartSectionId, recordId?: string) => void;
  onEditEncounter?: (row: EntityView<EncounterState>) => void;
  onOpenNewConsultation?: () => void;
  onOpenPediatricVisit?: (kind: "well_child" | "morbidity") => void;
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
  mid_upper_arm_circumference: { label: "Circunferencia braquial (MUAC)", unit: "cm" },
  abdominal_circumference: { label: "Perímetro abdominal", unit: "cm" },
  thoracic_circumference: { label: "Perímetro torácico", unit: "cm" },
  anterior_fontanelle: { label: "Fontanela anterior", unit: "cm" },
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
  measurements = [],
  diagnosticReports = [],
  dentalFindingsCount = 0,
  generalMedicineMode = false,
  pediatricsModuleActive = false,
  hasPediatricHistory = false,
  birthDate = null,
  immunizations = [],
  onSelectSection,
  onEditEncounter,
  onOpenNewConsultation,
  onOpenPediatricVisit,
}: Props) {
  const canProfile = canReadChartSection(permissions, "clinicalProfile");
  const canConditions = canReadChartSection(permissions, "conditions");
  const canAllergies = canReadChartSection(permissions, "allergies");
  const canEncounters = canReadChartSection(permissions, "encounters");
  const canWriteEncounters = canWriteChartSection(permissions, "encounters");
  const canMeasurements = canReadChartSection(permissions, "measurements");
  const canImmunizations = canReadChartSection(permissions, "immunizations");

  const activeConditions = canConditions ? activeConditionsOf(conditions) : [];
  const activeAllergies = canAllergies ? activeAllergiesOf(allergies) : [];
  const todayIso = civilToday(zone);
  const effectiveBirthDate = profile?.birthDate || birthDate || null;
  const ageDays = ageDaysOn(effectiveBirthDate, todayIso);
  const vpcdStage = wellChildAgeStage(ageDays);
  const validImmunizationsCount = canImmunizations
    ? immunizations.filter((row) => visibleClinical(row)?.recordStatus !== "entered-in-error").length
    : 0;
  const latestWeightItem = canMeasurements
    ? measurementsSummary
        .filter((m) => m.kind === "weight")
        .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))[0] ?? null
    : null;
  const latestStatureItem = canMeasurements
    ? measurementsSummary
        .filter((m) => m.kind === "length" || m.kind === "height")
        .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))[0] ?? null
    : null;
  const latestHeadItem = canMeasurements
    ? measurementsSummary
        .filter((m) => m.kind === "head_circumference")
        .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))[0] ?? null
    : null;
  const pediatricVisits = canEncounters ? findPediatricEncounters(encounters) : [];
  const hasAnyPediatricDataRead =
    canProfile || canMeasurements || canImmunizations || canEncounters;
  const showPediatricCard = pediatricsModuleActive
    ? hasAnyPediatricDataRead
    : canEncounters && (hasPediatricHistory || pediatricVisits.length > 0);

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
  const parsedIndications = latestEncounter
    ? parseEncounterIndications(latestEncounter.indications).generalIndications
    : "";
  const highlights = latestEncounter
    ? (
        [
          ["Valoración", latestEncounter.assessment],
          ["Indicaciones", parsedIndications || null],
          ["Hallazgos", latestEncounter.findings],
          ["Motivo", latestEncounter.reason],
        ] as [string, string | null][]
      )
        .filter(([, value]) => Boolean(value && value.trim()))
        .slice(0, 2)
    : [];

  const ageText = formatClinicalAge(
    effectiveBirthDate,
    profile?.ageYears ?? null,
    todayIso,
  );

  const canDiagnosticReports = canReadChartSection(permissions, "diagnosticReports");
  const bpTrend = generalMedicineMode && canMeasurements
    ? measurements
        .map((row) => visibleClinical(row))
        .filter(
          (m): m is MeasurementState =>
            m !== null &&
            m.recordStatus === "valid" &&
            m.kind === "blood_pressure" &&
            (m.systolicValue !== null || m.diastolicValue !== null),
        )
        .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))
        .slice(0, 5)
    : [];
  const isAdult = isAdultPatientOn(effectiveBirthDate, todayIso);
  const latestAdultHeightCm = generalMedicineMode && isAdult && canMeasurements
    ? measurements
        .map((row) => visibleClinical(row))
        .filter(
          (m): m is MeasurementState =>
            m !== null &&
            m.recordStatus === "valid" &&
            m.kind === "height" &&
            m.value !== null,
        )
        .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))[0]?.value ??
      measurementsSummary
        .filter((m) => m.recordStatus === "valid" && m.kind === "height" && m.value !== null)
        .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))[0]?.value ??
      null
    : null;
  const weightTrend = generalMedicineMode && canMeasurements
    ? measurements
        .map((row) => visibleClinical(row))
        .filter(
          (m): m is MeasurementState =>
            m !== null && m.recordStatus === "valid" && m.kind === "weight" && m.value !== null,
        )
        .sort((a, b) => b.measuredAt.localeCompare(a.measuredAt))
        .slice(0, 5)
    : [];
  const recentReports = generalMedicineMode && canDiagnosticReports
    ? diagnosticReports
        .map((row) => visibleClinical(row))
        .filter((r): r is DiagnosticReportState => r !== null && r.recordStatus === "valid")
        .sort((a, b) => (b.issuedDate ?? b.sampleDate ?? "").localeCompare(a.issuedDate ?? a.sampleDate ?? ""))
        .slice(0, 3)
    : [];

  return (
    <div className="clinical-overview">
      <div className="clinical-history-head">
        <h2 id="clinical-section-title" tabIndex={-1}>
          Resumen clínico
        </h2>
        {generalMedicineMode && canWriteEncounters && onOpenNewConsultation && (
          <button
            type="button"
            className="btn btn--primary small-button"
            onClick={onOpenNewConsultation}
          >
            <Plus size={14} aria-hidden="true" />
            Nueva consulta
          </button>
        )}
      </div>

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
              <dd className="tabular-nums">{ageText || "Sin registrar"}</dd>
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

      {generalMedicineMode && (canMeasurements || canDiagnosticReports) && (
        <section className="clinical-context-group" aria-labelledby="overview-gp-trends-title">
          <div className="clinical-history-head">
            <h3 id="overview-gp-trends-title">Tendencias recientes</h3>
          </div>
          <div className="gp-overview-trends">
            {canMeasurements && (
              <div>
                <h4>Presión arterial (últimas 5)</h4>
                {bpTrend.length === 0 ? (
                  <p className="small muted">Sin tomas de presión registradas.</p>
                ) : (
                  <ul className="gp-trend-list">
                    {bpTrend.map((m) => (
                      <li key={m.measurementId} className="gp-trend-row tabular">
                        <strong>{formatMeasurementValue(m)} mmHg</strong>
                        <span className="small muted">
                          {formatClinicalKnownDate(m.measuredAt, zone)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {canMeasurements && (
              <div>
                <h4>{isAdult ? "Peso e IMC adulto informativo (últimos 5)" : "Peso (últimos 5)"}</h4>
                {weightTrend.length === 0 ? (
                  <p className="small muted">Sin registros de peso.</p>
                ) : (
                  <ul className="gp-trend-list">
                    {weightTrend.map((m) => {
                      const bmi = isAdult ? computeAdultBmi(m.value, latestAdultHeightCm) : null;
                      return (
                        <li key={m.measurementId} className="gp-trend-row tabular">
                          <span>
                            <strong>{m.value} kg</strong>
                            {bmi ? ` · IMC ${bmi.formatted} kg/m²` : ""}
                          </span>
                          <span className="small muted">
                            {formatClinicalKnownDate(m.measuredAt, zone)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>
          {canDiagnosticReports && (
            <div>
              <h4>Últimos resultados diagnósticos</h4>
              {recentReports.length === 0 ? (
                <p className="small muted">Sin informes diagnósticos registrados.</p>
              ) : (
                <ul className="gp-trend-list">
                  {recentReports.map((r) => (
                    <li key={r.reportId}>
                      <button
                        type="button"
                        className="btn btn--subtle small-button"
                        onClick={() => onSelectSection("diagnosticReports", r.reportId)}
                      >
                        <span className="tabular">
                          {formatClinicalKnownDate(r.issuedDate ?? r.sampleDate, zone)}
                        </span>{" "}
                        · {r.sourceName || REPORT_KIND_LABELS[r.reportKind] || r.reportKind}
                        {r.clinicalSummary ? ` — ${r.clinicalSummary}` : ""}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      )}

      {showPediatricCard && pediatricsModuleActive && (
        <section className="clinical-context-group" aria-labelledby="overview-pediatric-title">
          <div className="clinical-history-head">
            <div>
              <h3 id="overview-pediatric-title">Resumen pediátrico</h3>
              <p className="small muted">{vpcdStage.stageLabel}</p>
            </div>
            <div className="toolbar">
              {canWriteEncounters && onOpenPediatricVisit && (
                <>
                  <button
                    type="button"
                    className="btn btn--primary small-button"
                    onClick={() => onOpenPediatricVisit("well_child")}
                  >
                    Consulta Niño Sano
                  </button>
                  <button
                    type="button"
                    className="btn small-button"
                    onClick={() => onOpenPediatricVisit("morbidity")}
                  >
                    Consulta de Morbilidad
                  </button>
                </>
              )}
              {canEncounters && (
                <button
                  type="button"
                  className="btn btn--subtle small-button"
                  onClick={() => onSelectSection("pediatric")}
                >
                  Abrir Pediatría
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          {hasAnyPediatricDataRead && (
          <dl className="clinical-measurements">
            {canProfile && (
              <div>
                <dt>Base perinatal</dt>
                <dd className="tabular">
                  {profile?.gestationalAgeWeeks !== null && profile?.gestationalAgeWeeks !== undefined
                    ? `EG ${profile.gestationalAgeWeeks} sem`
                    : "EG sin registrar"}
                  {profile?.birthWeightG !== null && profile?.birthWeightG !== undefined
                    ? ` · ${profile.birthWeightG} g`
                    : ""}
                  {profile?.apgar1min !== null && profile?.apgar1min !== undefined
                    ? ` · Apgar ${profile.apgar1min}/${profile.apgar5min ?? "—"}`
                    : ""}
                </dd>
              </div>
            )}
            {canMeasurements && (
              <div>
                <dt>Somatometría reciente</dt>
                <dd className="tabular">
                  {[
                    latestWeightItem?.value !== null && latestWeightItem?.value !== undefined
                      ? `Peso ${latestWeightItem.value} kg`
                      : "",
                    latestStatureItem?.value !== null && latestStatureItem?.value !== undefined
                      ? `${latestStatureItem.kind === "length" ? "Long." : "Talla"} ${latestStatureItem.value} cm`
                      : "",
                    latestHeadItem?.value !== null && latestHeadItem?.value !== undefined
                      ? `PC ${latestHeadItem.value} cm`
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" · ") || "Sin registros"}
                </dd>
              </div>
            )}
            {canImmunizations && (
              <div>
                <dt>PAI / SVPP</dt>
                <dd className="tabular">
                  {validImmunizationsCount}{" "}
                  {validImmunizationsCount === 1 ? "dosis registrada" : "dosis registradas"}
                </dd>
              </div>
            )}
            {canEncounters && (
              <div>
                <dt>Etapa VPCD</dt>
                <dd>
                  {vpcdStage.recommendedScreenings}
                </dd>
              </div>
            )}
          </dl>
          )}
        </section>
      )}

      {showPediatricCard && !pediatricsModuleActive && (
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
                  latestEncounter.clinicalLockStatus !== "closed" &&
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

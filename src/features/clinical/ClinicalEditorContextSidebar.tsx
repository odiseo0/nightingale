import * as api from "../../shared/api/clinical";
import { parseEncounterIndications } from "./care-helpers";
import {
  ALLERGY_VERIFICATION_STATUS_LABELS,
  canReadChartSection,
  CONDITION_VERIFICATION_STATUS_LABELS,
  formatClinicalKnownDate,
} from "./record-helpers";
import {
  formatMeasurementReading,
  MEASUREMENT_DEFINITIONS,
} from "./visit-helpers";

interface ClinicalEditorContextSidebarProps {
  permissions: api.ClinicalPermissions | null;
  activeAllergies: api.EntityView<api.AllergyState>[];
  activeConditions: api.EntityView<api.ConditionState>[];
  latestEncounter: api.EncounterState | null;
  measurementsSummary: api.MeasurementState[];
  zone: string;
}

export function ClinicalEditorContextSidebar({
  permissions,
  activeAllergies,
  activeConditions,
  latestEncounter,
  measurementsSummary,
  zone,
}: ClinicalEditorContextSidebarProps) {
  return (
    <aside className="clinical-context card" aria-label="Contexto clínico">
      <h2>Contexto clínico</h2>

      {canReadChartSection(permissions, "allergies") && (
        <section className="clinical-context-group">
          <h3>Alergias activas</h3>
          {activeAllergies.length === 0 ? (
            <p className="small muted">Sin registros disponibles.</p>
          ) : (
            <ul>
              {activeAllergies.map((row) => {
                const item = api.visibleClinical(row);
                if (!item) return null;
                return (
                  <li key={item.allergyId}>
                    <div className="clinical-risk-name">
                      <strong>{item.substance}</strong>
                      <span
                        className="badge"
                        data-tone={
                          item.verificationStatus === "confirmed" ? "neutral" : "amber"
                        }
                      >
                        {ALLERGY_VERIFICATION_STATUS_LABELS[item.verificationStatus]}
                      </span>
                    </div>
                    {item.reactionDescription && (
                      <p className="small muted">{item.reactionDescription}</p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {canReadChartSection(permissions, "conditions") && (
        <section className="clinical-context-group">
          <h3>Condiciones activas</h3>
          {activeConditions.length === 0 ? (
            <p className="small muted">Sin registros disponibles.</p>
          ) : (
            <ul>
              {activeConditions.map((row) => {
                const item = api.visibleClinical(row);
                if (!item) return null;
                return (
                  <li key={item.conditionId}>
                    <div className="clinical-risk-name">
                      <strong>{item.name}</strong>
                      <span
                        className="badge"
                        data-tone={
                          item.verificationStatus === "confirmed" ? "neutral" : "amber"
                        }
                      >
                        {CONDITION_VERIFICATION_STATUS_LABELS[item.verificationStatus]}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <section className="clinical-context-group">
        <h3>Última atención</h3>
        {!canReadChartSection(permissions, "encounters") ? (
          <p className="small muted">Acceso restringido.</p>
        ) : latestEncounter ? (
          <>
            <p>
              <strong>{latestEncounter.reason || "Atención clínica"}</strong>
            </p>
            <time className="small muted" dateTime={latestEncounter.occurredAt}>
              {formatClinicalKnownDate(latestEncounter.occurredAt, zone)}
            </time>
            <details className="clinical-prior">
              <summary>Consultar registro anterior</summary>
              <dl className="clinical-entry-fields">
                {latestEncounter.findings && (
                  <div>
                    <dt>Hallazgos</dt>
                    <dd>{latestEncounter.findings}</dd>
                  </div>
                )}
                {latestEncounter.assessment && (
                  <div>
                    <dt>Valoración</dt>
                    <dd>{latestEncounter.assessment}</dd>
                  </div>
                )}
                {latestEncounter.indications && (() => {
                  const parsed = parseEncounterIndications(latestEncounter.indications);
                  return (
                    <div>
                      <dt>Indicaciones</dt>
                      <dd>{parsed.generalIndications || "Ver detalle de medicación"}</dd>
                    </div>
                  );
                })()}
              </dl>
            </details>
          </>
        ) : (
          <p className="small muted">Sin atenciones registradas.</p>
        )}
      </section>

      {canReadChartSection(permissions, "measurements") && (
        <section className="clinical-context-group">
          <h3>Mediciones recientes</h3>
          {measurementsSummary.length === 0 ? (
            <p className="small muted">Sin mediciones registradas.</p>
          ) : (
            <dl className="clinical-measurements">
              {measurementsSummary.map((m) => {
                const def = MEASUREMENT_DEFINITIONS[m.kind];
                const reading = formatMeasurementReading(m);
                if (!reading) return null;
                return (
                  <div key={m.measurementId}>
                    <dt>{def.label}</dt>
                    <dd>
                      <strong className="tabular">
                        {reading} <span className="small">{def.displayUnit}</span>
                      </strong>
                    </dd>
                  </div>
                );
              })}
            </dl>
          )}
        </section>
      )}
    </aside>
  );
}

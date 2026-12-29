import { useEffect, useRef, useState } from "react";
import { ArrowRight, CircleNotch, Heartbeat, Plus, ShieldWarning } from "@phosphor-icons/react";
import {
  getRemoteAllergyHistory,
  getRemoteConditionHistory,
  setSectionReview,
  visibleClinical,
  type AllergyState,
  type ConditionState,
  type EntityView,
  type SectionReviewView,
} from "../../shared/api/clinical";
import {
  ClinicalRiskEditorModal,
  ClinicalRiskInvalidateModal,
} from "./ClinicalRiskModals";
import { clinicalErrorMessage } from "./presentation";
import {
  activeAllergiesOf,
  ALLERGY_CLINICAL_STATUS_LABELS,
  ALLERGY_REACTION_SEVERITY_LABELS,
  ALLERGY_TYPE_LABELS,
  ALLERGY_VERIFICATION_STATUS_LABELS,
  baseOfClinical,
  CONDITION_CLINICAL_STATUS_LABELS,
  CONDITION_VERIFICATION_STATUS_LABELS,
  formatClinicalKnownDate,
  isEditableRisk,
  SECTION_REVIEW_LABELS,
  SOURCE_TYPE_LABELS,
} from "./record-helpers";

interface Props {
  section: "conditions" | "allergies";
  patientId: string;
  patientName: string;
  identityLine: string;
  zone: string;
  writable: boolean;
  rows: EntityView<ConditionState>[] | EntityView<AllergyState>[];
  reviewView: SectionReviewView | null;
  error: string | null;
  selectedId: string | null;
  onSelectId: (id: string | null) => void;
  onChanged: () => Promise<void>;
  embedded?: boolean;
  sectionDomId?: string;
}

type RiskRow = EntityView<ConditionState> | EntityView<AllergyState>;

function visibleRisk(row: RiskRow): ConditionState | AllergyState | null {
  return visibleClinical(row as EntityView<ConditionState | AllergyState>);
}

function isAllergyState(state: ConditionState | AllergyState): state is AllergyState {
  return "allergyId" in state;
}

/** T21 · Sección compartida de condiciones y alergias/intolerancias con revisión explícita. */
export default function ClinicalRiskSection({
  section,
  patientId,
  patientName,
  identityLine,
  zone,
  writable,
  rows,
  reviewView,
  error,
  selectedId,
  onSelectId,
  onChanged,
  embedded = false,
  sectionDomId,
}: Props) {
  const isAllergy = section === "allergies";
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<
    EntityView<ConditionState> | EntityView<AllergyState> | null
  >(null);
  const [invalidateOpen, setInvalidateOpen] = useState(false);
  const [reviewSaving, setReviewSaving] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const reviewBusyRef = useRef(false);

  const [remoteHistory, setRemoteHistory] = useState<Record<string, unknown>[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  useEffect(() => {
    setRemoteHistory(null);
    setHistoryError(null);
    setHistoryLoading(false);
  }, [section, selectedId, patientId]);

  const idOf = (row: RiskRow): string => {
    const state = visibleRisk(row);
    if (!state) return "";
    return isAllergyState(state) ? state.allergyId : state.conditionId;
  };

  const selectedRow =
    rows.find((row) => idOf(row) === selectedId) ?? null;
  const selectedState = selectedRow ? visibleRisk(selectedRow) : null;

  async function handleReview(status: "none_known" | "not_asked" | "unknown") {
    if (!writable || reviewBusyRef.current) return;
    reviewBusyRef.current = true;
    setReviewSaving(true);
    setReviewError(null);
    try {
      await setSectionReview(
        {
          patientId,
          section,
          status,
          source: "professional",
        },
        baseOfClinical(reviewView?.view),
      );
      await onChanged();
    } catch (err: unknown) {
      setReviewError(clinicalErrorMessage(err));
    } finally {
      reviewBusyRef.current = false;
      setReviewSaving(false);
    }
  }

  async function loadRecordHistory(open: boolean) {
    if (!open || !selectedId || remoteHistory !== null || historyLoading) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const response = (await (isAllergy
        ? getRemoteAllergyHistory(patientId, selectedId)
        : getRemoteConditionHistory(patientId, selectedId))) as
        | { items?: Record<string, unknown>[] }
        | Record<string, unknown>[];
      setRemoteHistory(Array.isArray(response) ? response : response.items ?? []);
    } catch (err: unknown) {
      setHistoryError(clinicalErrorMessage(err));
    } finally {
      setHistoryLoading(false);
    }
  }

  const review = reviewView?.review ?? null;
  const visibleCount = rows.filter((row) => visibleRisk(row) !== null).length;
  const hasActiveAllergies =
    isAllergy && activeAllergiesOf(rows as EntityView<AllergyState>[]).length > 0;
  const headingId = embedded
    ? sectionDomId
      ? `${sectionDomId}-title`
      : `clinical-${section}-block-title`
    : "clinical-section-title";
  const DetailHeading = embedded ? "h4" : "h3";

  return (
    <section
      id={sectionDomId}
      className={
        embedded
          ? `clinical-hub-block${hasActiveAllergies ? " clinical-hub-block--attention" : ""}`
          : "chart-section-panel card"
      }
      aria-labelledby={headingId}
    >
      <div className="clinical-history-head">
        {embedded ? (
          <h3 id={headingId} tabIndex={-1} className="clinical-hub-block__heading">
            {isAllergy ? (
              <ShieldWarning size={16} aria-hidden="true" />
            ) : (
              <Heartbeat size={16} aria-hidden="true" />
            )}
            <span>{isAllergy ? "Alergias e intolerancias" : "Condiciones"}</span>
            {visibleCount > 0 && (
              <span className="clinical-hub-block__count">({visibleCount})</span>
            )}
          </h3>
        ) : (
          <h2 id={headingId} tabIndex={-1}>
            {isAllergy ? "Alergias e intolerancias" : "Condiciones"}
          </h2>
        )}
        {selectedRow ? (
          <button
            type="button"
            className="btn btn--subtle small-button"
            onClick={() => onSelectId(null)}
          >
            Volver a la lista
          </button>
        ) : (
          writable && (
            <button
              type="button"
              className={embedded ? "btn small-button" : "btn btn--primary small-button"}
              onClick={() => {
                setEditingRow(null);
                setEditorOpen(true);
              }}
            >
              <Plus size={14} aria-hidden="true" />
              {embedded
                ? isAllergy
                  ? "Registrar alergia"
                  : "Registrar condición"
                : isAllergy
                  ? "Registrar alergia o intolerancia"
                  : "Registrar condición"}
            </button>
          )
        )}
      </div>

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {!selectedRow && review && (
        <div className="clinical-section-review">
          <div className="clinical-section-review-meta">
            <div className="group">
              <strong className="small">Revisión de información:</strong>
              <span className="small">
                {SECTION_REVIEW_LABELS[review.informationStatus] ?? review.informationStatus}
              </span>
            </div>
            {review.reviewedAt && (
              <span className="small muted">
                Última revisión: {formatClinicalKnownDate(review.reviewedAt, zone)}
              </span>
            )}
          </div>

          {writable && review.activeCount === 0 && (
            <div className="group">
              <button
                type="button"
                className="btn small-button"
                disabled={reviewSaving}
                onClick={() => void handleReview("none_known")}
              >
                Ninguna conocida
              </button>
              <button
                type="button"
                className="btn small-button"
                disabled={reviewSaving}
                onClick={() => void handleReview("not_asked")}
              >
                No preguntado
              </button>
              <button
                type="button"
                className="btn small-button"
                disabled={reviewSaving}
                onClick={() => void handleReview("unknown")}
              >
                Desconocida
              </button>
            </div>
          )}
        </div>
      )}

      {reviewError && (
        <p className="notice" role="alert">
          {reviewError}
        </p>
      )}

      {selectedRow && selectedState ? (
        <article
          id="clinical-detail"
          className="clinical-detail chart-section-detail"
          aria-labelledby="clinical-detail-title"
        >
          <div className="clinical-history-head">
            <div className="group">
              <DetailHeading id="clinical-detail-title" tabIndex={-1}>
                {isAllergyState(selectedState)
                  ? selectedState.substance
                  : selectedState.name}
              </DetailHeading>
            </div>
            {writable && isEditableRisk(selectedState.verificationStatus) && (
              <div className="group">
                <button
                  type="button"
                  className="btn small-button"
                  onClick={() => {
                    setEditingRow(selectedRow);
                    setEditorOpen(true);
                  }}
                >
                  Editar registro
                </button>
                <button
                  type="button"
                  className="btn btn--danger small-button"
                  onClick={() => setInvalidateOpen(true)}
                >
                  Anular por error
                </button>
              </div>
            )}
          </div>

          <dl className="clinical-entry-fields">
            {isAllergyState(selectedState) && (
              <div>
                <dt>Tipo</dt>
                <dd>{ALLERGY_TYPE_LABELS[selectedState.type]}</dd>
              </div>
            )}
            {isAllergyState(selectedState) && selectedState.reactionSeverity && (
              <div>
                <dt>Gravedad de reacción</dt>
                <dd>
                  <span
                    className="badge"
                    data-tone={
                      selectedState.reactionSeverity === "severe" ||
                      selectedState.reactionSeverity === "anaphylaxis"
                        ? "amber"
                        : "neutral"
                    }
                  >
                    <ShieldWarning size={14} aria-hidden="true" />
                    {ALLERGY_REACTION_SEVERITY_LABELS[selectedState.reactionSeverity]}
                  </span>
                </dd>
              </div>
            )}
            {!isAllergyState(selectedState) && selectedState.icd10Code && (
              <div>
                <dt>Código CIE-10</dt>
                <dd className="tabular">
                  {selectedState.icd10Code}
                  {selectedState.icd10Display ? ` — ${selectedState.icd10Display}` : ""}
                </dd>
              </div>
            )}
            <div>
              <dt>Estado clínico</dt>
              <dd>
                {isAllergyState(selectedState)
                  ? ALLERGY_CLINICAL_STATUS_LABELS[selectedState.clinicalStatus]
                  : CONDITION_CLINICAL_STATUS_LABELS[selectedState.clinicalStatus]}
              </dd>
            </div>
            <div>
              <dt>Verificación</dt>
              <dd>
                {isAllergyState(selectedState)
                  ? ALLERGY_VERIFICATION_STATUS_LABELS[selectedState.verificationStatus]
                  : CONDITION_VERIFICATION_STATUS_LABELS[selectedState.verificationStatus]}
              </dd>
            </div>
            {isAllergyState(selectedState) && selectedState.reactionDescription && (
              <div>
                <dt>Reacción registrada</dt>
                <dd>{selectedState.reactionDescription}</dd>
              </div>
            )}
            <div>
              <dt>Fuente</dt>
              <dd>{SOURCE_TYPE_LABELS[selectedState.sourceType]}</dd>
            </div>
            {selectedState.onsetDate && (
              <div>
                <dt>Inicio conocido</dt>
                <dd>{formatClinicalKnownDate(selectedState.onsetDate, zone)}</dd>
              </div>
            )}
            {isAllergyState(selectedState) && selectedState.lastOccurrenceDate && (
              <div>
                <dt>Última ocurrencia</dt>
                <dd>
                  {formatClinicalKnownDate(selectedState.lastOccurrenceDate, zone)}
                </dd>
              </div>
            )}
            {!isAllergyState(selectedState) && selectedState.abatementDate && (
              <div>
                <dt>Resolución</dt>
                <dd>
                  {formatClinicalKnownDate(selectedState.abatementDate, zone)}
                </dd>
              </div>
            )}
            {selectedState.correctionReason && (
              <div>
                <dt>Motivo de corrección</dt>
                <dd>{selectedState.correctionReason}</dd>
              </div>
            )}
          </dl>

          <details
            className="clinical-version-history"
            onToggle={(e) => void loadRecordHistory(e.currentTarget.open)}
          >
            <summary>Historial de versiones en línea</summary>
            <div className="clinical-version-content">
              {historyLoading && (
                <p className="small muted" role="status">
                  <CircleNotch size={14} className="spin" aria-hidden="true" /> Consultando historial…
                </p>
              )}
              {historyError && (
                <p className="small muted" role="alert">
                  {historyError}
                </p>
              )}
              {remoteHistory && remoteHistory.length === 0 && (
                <p className="small muted">Sin cambios remotos registrados.</p>
              )}
              {remoteHistory && remoteHistory.length > 0 && (
                <ol>
                  {remoteHistory.map((entry, idx) => (
                    <li key={idx} className="small">
                      Versión {String(entry.version ?? idx + 1)} ·{" "}
                      {String(entry.clinicalStatus ?? "")} ·{" "}
                      {String(entry.verificationStatus ?? "")}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </details>
        </article>
      ) : visibleCount === 0 ? (
        <p className={embedded ? "clinical-hub-empty" : "clinical-empty muted"}>
          {embedded
            ? isAllergy
              ? "Sin alergias ni intolerancias registradas."
              : "Sin condiciones registradas."
            : "No hay datos clínicos descargados o guardados en esta sección."}
        </p>
      ) : (
        <ul className="chart-record-list">
          {rows.map((row) => {
            const state = visibleRisk(row);
            if (!state) return null;
            const id = idOf(row);
            const title = isAllergyState(state) ? state.substance : state.name;
            const clinicalLabel = isAllergyState(state)
              ? ALLERGY_CLINICAL_STATUS_LABELS[state.clinicalStatus]
              : CONDITION_CLINICAL_STATUS_LABELS[state.clinicalStatus];
            const verificationLabel = isAllergyState(state)
              ? ALLERGY_VERIFICATION_STATUS_LABELS[state.verificationStatus]
              : CONDITION_VERIFICATION_STATUS_LABELS[state.verificationStatus];
            const metaParts = [
              clinicalLabel,
              verificationLabel,
              isAllergyState(state) && state.reactionSeverity && state.reactionSeverity !== "unknown"
                ? `Gravedad: ${ALLERGY_REACTION_SEVERITY_LABELS[state.reactionSeverity]}`
                : "",
              `Fuente: ${SOURCE_TYPE_LABELS[state.sourceType]}`,
              state.onsetDate ? formatClinicalKnownDate(state.onsetDate, zone) : "",
            ].filter(Boolean);
            return (
              <li key={id}>
                <button
                  type="button"
                  className="btn chart-record-button"
                  onClick={() => onSelectId(id)}
                >
                  <span className="chart-record-meta">
                    <span className="group">
                      <strong>{title}</strong>
                      {!isAllergyState(state) && state.icd10Code && (
                        <span className="badge tabular" data-tone="blue">
                          {state.icd10Code}
                        </span>
                      )}
                    </span>
                    <span className="small muted">{metaParts.join(" · ")}</span>
                  </span>
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <ClinicalRiskEditorModal
        open={editorOpen}
        section={section}
        patientId={patientId}
        zone={zone}
        patientName={patientName}
        identityLine={identityLine}
        editingRow={editingRow}
        onClose={() => setEditorOpen(false)}
        onSaved={onChanged}
      />

      <ClinicalRiskInvalidateModal
        open={invalidateOpen}
        section={section}
        row={selectedRow}
        onClose={() => setInvalidateOpen(false)}
        onInvalidated={async () => {
          onSelectId(null);
          await onChanged();
        }}
      />
    </section>
  );
}

import { useEffect, useState } from "react";
import { ArrowRight, CircleNotch, ClipboardText, Plus, Syringe } from "@phosphor-icons/react";
import {
  getRemoteAntecedentHistory,
  getRemoteImmunizationHistory,
  visibleClinical,
  type AntecedentState,
  type EncounterState,
  type EntityView,
  type ImmunizationState,
} from "../../shared/api/clinical";
import {
  ClinicalBackgroundEditorModal,
  ClinicalBackgroundInvalidateModal,
} from "./ClinicalBackgroundModals";
import { clinicalErrorMessage } from "./presentation";
import {
  formatClinicalKnownDate,
  SOURCE_TYPE_LABELS,
  type ChartSectionId,
} from "./record-helpers";
import {
  ANTECEDENT_CATEGORY_LABELS,
  IMMUNIZATION_KIND_LABELS,
} from "./visit-helpers";

interface Props {
  section: "antecedents" | "immunizations";
  patientId: string;
  patientName: string;
  identityLine: string;
  zone: string;
  writable: boolean;
  canReadEncounters: boolean;
  encounters: EntityView<EncounterState>[];
  rows: EntityView<AntecedentState>[] | EntityView<ImmunizationState>[];
  error: string | null;
  selectedId: string | null;
  onSelectId: (id: string | null) => void;
  onJumpToRecord: (section: ChartSectionId, recordId: string) => void;
  onChanged: () => Promise<void>;
  embedded?: boolean;
  sectionDomId?: string;
}

type BackgroundRow = EntityView<AntecedentState> | EntityView<ImmunizationState>;

function visibleBackground(row: BackgroundRow): AntecedentState | ImmunizationState | null {
  return visibleClinical(row as EntityView<AntecedentState | ImmunizationState>);
}

function isImmunization(state: AntecedentState | ImmunizationState): state is ImmunizationState {
  return "immunizationId" in state;
}

/** T23 · Secciones de antecedentes clínicos y vacunas con historial y edición offline. */
export default function ClinicalBackgroundSection({
  section,
  patientId,
  patientName,
  identityLine,
  zone,
  writable,
  canReadEncounters,
  encounters,
  rows,
  error,
  selectedId,
  onSelectId,
  onJumpToRecord,
  onChanged,
  embedded = false,
  sectionDomId,
}: Props) {
  const isVaccine = section === "immunizations";
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<BackgroundRow | null>(null);
  const [invalidateOpen, setInvalidateOpen] = useState(false);

  const [remoteHistory, setRemoteHistory] = useState<Record<string, unknown>[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  useEffect(() => {
    setRemoteHistory(null);
    setHistoryLoading(false);
    setHistoryError(null);
  }, [section, selectedId, patientId]);

  const idOf = (state: AntecedentState | ImmunizationState): string =>
    isImmunization(state) ? state.immunizationId : state.antecedentId;

  const selectedRow =
    rows.find((row) => {
      const state = visibleBackground(row);
      return state !== null && idOf(state) === selectedId;
    }) ?? null;
  const selectedState = selectedRow ? visibleBackground(selectedRow) : null;

  async function loadHistory(open: boolean) {
    if (!open || !selectedId || remoteHistory !== null || historyLoading) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const response = (await (isVaccine
        ? getRemoteImmunizationHistory(patientId, selectedId)
        : getRemoteAntecedentHistory(patientId, selectedId))) as
        | { items?: Record<string, unknown>[] }
        | Record<string, unknown>[];
      setRemoteHistory(Array.isArray(response) ? response : response.items ?? []);
    } catch (err: unknown) {
      setHistoryError(clinicalErrorMessage(err));
    } finally {
      setHistoryLoading(false);
    }
  }

  const visibleCount = rows.filter((row) => visibleBackground(row) !== null).length;
  const headingId = embedded
    ? sectionDomId
      ? `${sectionDomId}-title`
      : `clinical-${section}-block-title`
    : "clinical-section-title";
  const DetailHeading = embedded ? "h4" : "h3";

  return (
    <section
      id={sectionDomId}
      className={embedded ? "clinical-hub-block" : "chart-section-panel card"}
      aria-labelledby={headingId}
    >
      <div className="clinical-history-head">
        {embedded ? (
          <h3 id={headingId} tabIndex={-1} className="clinical-hub-block__heading">
            {isVaccine ? (
              <Syringe size={16} aria-hidden="true" />
            ) : (
              <ClipboardText size={16} aria-hidden="true" />
            )}
            <span>{isVaccine ? "Vacunas" : "Antecedentes"}</span>
            {visibleCount > 0 && (
              <span className="clinical-hub-block__count">({visibleCount})</span>
            )}
          </h3>
        ) : (
          <h2 id={headingId} tabIndex={-1}>
            {isVaccine ? "Vacunas" : "Antecedentes"}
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
              {isVaccine ? "Registrar vacuna" : "Registrar antecedente"}
            </button>
          )
        )}
      </div>

      {error && (
        <p className="notice" role="alert">
          {error}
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
                {isImmunization(selectedState)
                  ? selectedState.vaccineName
                  : `Antecedente · ${ANTECEDENT_CATEGORY_LABELS[selectedState.category]}`}
              </DetailHeading>
              {selectedState.recordStatus === "entered-in-error" && (
                <span className="badge" data-tone="neutral">
                  Anulada por error
                </span>
              )}
            </div>
            {writable && selectedState.recordStatus !== "entered-in-error" && (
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

          {isImmunization(selectedState) ? (
            <dl className="clinical-entry-fields">
              <div>
                <dt>Registro</dt>
                <dd>{IMMUNIZATION_KIND_LABELS[selectedState.recordKind]}</dd>
              </div>
              {selectedState.productName && (
                <div>
                  <dt>Producto</dt>
                  <dd>{selectedState.productName}</dd>
                </div>
              )}
              <div>
                <dt>Fuente</dt>
                <dd>{SOURCE_TYPE_LABELS[selectedState.sourceType]}</dd>
              </div>
              <div>
                <dt>Fecha conocida</dt>
                <dd>{formatClinicalKnownDate(selectedState.occurrenceDate, zone)}</dd>
              </div>
              {selectedState.doseDescription && (
                <div>
                  <dt>Dosis</dt>
                  <dd>{selectedState.doseDescription}</dd>
                </div>
              )}
              {selectedState.lotNumber && (
                <div>
                  <dt>Lote</dt>
                  <dd>{selectedState.lotNumber}</dd>
                </div>
              )}
              {selectedState.route && (
                <div>
                  <dt>Vía</dt>
                  <dd>{selectedState.route}</dd>
                </div>
              )}
              {selectedState.bodySite && (
                <div>
                  <dt>Sitio</dt>
                  <dd>{selectedState.bodySite}</dd>
                </div>
              )}
              {selectedState.locationText && (
                <div>
                  <dt>Lugar</dt>
                  <dd>{selectedState.locationText}</dd>
                </div>
              )}
              {selectedState.administratorName && (
                <div>
                  <dt>Administró</dt>
                  <dd>{selectedState.administratorName}</dd>
                </div>
              )}
              {selectedState.cvxCode && (
                <div>
                  <dt>Código CVX</dt>
                  <dd className="tabular-nums">{selectedState.cvxCode}</dd>
                </div>
              )}
              {selectedState.manufacturer && (
                <div>
                  <dt>Fabricante</dt>
                  <dd>{selectedState.manufacturer}</dd>
                </div>
              )}
              {selectedState.expirationDate && (
                <div>
                  <dt>Vencimiento</dt>
                  <dd className="tabular-nums">{selectedState.expirationDate}</dd>
                </div>
              )}
              {selectedState.fundingSource && (
                <div>
                  <dt>Origen / financiamiento</dt>
                  <dd>
                    {selectedState.fundingSource === "public"
                      ? "Público"
                      : selectedState.fundingSource === "private"
                        ? "Privado"
                        : "Desconocido"}
                  </dd>
                </div>
              )}
              {selectedState.adverseEventNote && (
                <div>
                  <dt>ESAVI</dt>
                  <dd>
                    <span className="badge" data-tone="amber">
                      ESAVI registrado
                    </span>{" "}
                    {selectedState.adverseEventNote}
                  </dd>
                </div>
              )}
              {selectedState.contraindicationNote && (
                <div>
                  <dt>Contraindicación</dt>
                  <dd>
                    <span className="badge" data-tone="amber">
                      Contraindicación
                    </span>{" "}
                    {selectedState.contraindicationNote}
                  </dd>
                </div>
              )}
            </dl>
          ) : (
            <dl className="clinical-entry-fields">
              <div>
                <dt>Tipo</dt>
                <dd>{ANTECEDENT_CATEGORY_LABELS[selectedState.category]}</dd>
              </div>
              {selectedState.relatedPersonDescription && (
                <div>
                  <dt>Persona relacionada</dt>
                  <dd>{selectedState.relatedPersonDescription}</dd>
                </div>
              )}
              <div>
                <dt>Relato</dt>
                <dd>{selectedState.content}</dd>
              </div>
              <div>
                <dt>Fuente</dt>
                <dd>{SOURCE_TYPE_LABELS[selectedState.sourceType]}</dd>
              </div>
              {selectedState.occurrenceDate && (
                <div>
                  <dt>Fecha conocida</dt>
                  <dd>{formatClinicalKnownDate(selectedState.occurrenceDate, zone)}</dd>
                </div>
              )}
            </dl>
          )}

          {selectedState.encounterId && canReadEncounters && (
            <button
              type="button"
              className="btn btn--subtle small-button clinical-context-link"
              onClick={() => onJumpToRecord("encounters", selectedState.encounterId!)}
            >
              Ver atención vinculada
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}

          <details
            className="clinical-version-history"
            onToggle={(e) => void loadHistory(e.currentTarget.open)}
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
                      {String(entry.recordStatus ?? "valid")}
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
            ? isVaccine
              ? "Sin vacunas registradas."
              : "Sin antecedentes registrados."
            : "No hay datos clínicos descargados o guardados en esta sección."}
        </p>
      ) : (
        <ul className="chart-record-list">
          {rows.map((row) => {
            const state = visibleBackground(row);
            if (!state) return null;
            const id = idOf(state);
            const title = isImmunization(state)
              ? state.vaccineName
              : `Antecedente · ${ANTECEDENT_CATEGORY_LABELS[state.category]}`;
            const dateText = isImmunization(state)
              ? formatClinicalKnownDate(state.occurrenceDate, zone)
              : formatClinicalKnownDate(state.occurrenceDate ?? state.capturedAtLocal, zone);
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
                      {state.recordStatus === "entered-in-error" && (
                        <span className="badge" data-tone="neutral">
                          Anulada por error
                        </span>
                      )}
                    </span>
                    <span className="small muted">{dateText}</span>
                  </span>
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <ClinicalBackgroundEditorModal
        open={editorOpen}
        section={section}
        patientId={patientId}
        patientName={patientName}
        identityLine={identityLine}
        zone={zone}
        encounters={encounters}
        canReadEncounters={canReadEncounters}
        editingRow={editingRow}
        onClose={() => setEditorOpen(false)}
        onSaved={onChanged}
      />

      <ClinicalBackgroundInvalidateModal
        open={invalidateOpen}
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

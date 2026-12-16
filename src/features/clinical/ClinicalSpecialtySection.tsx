import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Plus, SlidersHorizontal } from "@phosphor-icons/react";
import {
  getRemoteSpecialtyRecordHistory,
  visibleClinical,
  type EncounterState,
  type EntityView,
  type SpecialtyRecordState,
  type SpecialtyTemplateState,
} from "../../shared/api/clinical";
import {
  SpecialtyRecordEditorModal,
  SpecialtyRecordInvalidateModal,
} from "./ClinicalSpecialtyModals";
import { clinicalErrorMessage } from "./presentation";
import { formatClinicalKnownDate, type ChartSectionId } from "./record-helpers";
import {
  formatSpecialtyRecordValue,
  indexTemplateVersions,
  partitionSpecialtyRecords,
  sortTemplateFields,
} from "./specialty-helpers";

interface Props {
  patientId: string;
  patientName: string;
  zone: string;
  writable: boolean;
  canReadEncounters: boolean;
  encounters: EntityView<EncounterState>[];
  templates: EntityView<SpecialtyTemplateState>[];
  templateVersions: SpecialtyTemplateState[];
  rows: EntityView<SpecialtyRecordState>[];
  error: string | null;
  selectedId: string | null;
  onSelectId: (id: string | null) => void;
  onJumpToRecord: (section: ChartSectionId, recordId: string) => void;
  onChanged: () => Promise<void>;
}

/** T32 · Registros de especialidad versionados, preservando el esquema exacto de cada versión aplicada. */
export default function ClinicalSpecialtySection({
  patientId,
  patientName,
  zone,
  writable,
  canReadEncounters,
  encounters,
  templates,
  templateVersions,
  rows,
  error,
  selectedId,
  onSelectId,
  onJumpToRecord,
  onChanged,
}: Props) {
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRow, setEditingRow] =
    useState<EntityView<SpecialtyRecordState> | null>(null);
  const [invalidateRow, setInvalidateRow] =
    useState<EntityView<SpecialtyRecordState> | null>(null);

  const [historyItems, setHistoryItems] = useState<Record<string, unknown>[] | null>(
    null,
  );
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const resolveTemplate = indexTemplateVersions(templateVersions, templates);
  const acceptedActiveTemplates = templates
    .filter((row) => row.accepted && row.accepted.state.templateStatus === "active")
    .map((row) => row.accepted!.state);

  const { valid, invalidated } = partitionSpecialtyRecords(rows);
  const selectedRow =
    rows.find((r) => visibleClinical(r)?.recordId === selectedId) ?? null;
  const selectedRecord = selectedRow ? visibleClinical(selectedRow) : null;

  useEffect(() => {
    setHistoryItems(null);
    setHistoryError(null);
  }, [selectedId]);

  useEffect(() => {
    if (selectedId && selectedRecord) return;
    const first = valid[0] ? visibleClinical(valid[0]) : null;
    if (first) onSelectId(first.recordId);
  }, [selectedId, selectedRecord, valid, onSelectId]);

  const selectedTemplate = selectedRecord
    ? resolveTemplate(selectedRecord.templateId, selectedRecord.templateVersion)
    : null;
  const recordValid =
    selectedRecord !== null && selectedRecord.recordStatus !== "entered-in-error";

  const linkedEncounter = selectedRecord?.encounterId
    ? encounters
        .map((e) => visibleClinical(e))
        .find((e) => e?.encounterId === selectedRecord.encounterId) ?? null
    : null;

  async function loadHistory() {
    if (!selectedRecord) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = (await getRemoteSpecialtyRecordHistory(
        patientId,
        selectedRecord.recordId,
      )) as { items?: Record<string, unknown>[] };
      setHistoryItems(Array.isArray(res?.items) ? res.items : []);
    } catch (err: unknown) {
      setHistoryError(clinicalErrorMessage(err));
    } finally {
      setHistoryLoading(false);
    }
  }

  return (
    <section
      className="chart-section-panel card"
      aria-labelledby="clinical-section-title"
    >
      <div className="clinical-history-head">
        <h2 id="clinical-section-title" tabIndex={-1}>
          Registros de especialidad
        </h2>
        <div className="group">
          <Link
            className="btn small-button"
            to={`/configuracion/plantillas?patientId=${patientId}&section=specialtyTemplates`}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            Plantillas clínicas
          </Link>
          {writable && acceptedActiveTemplates.length > 0 && (
            <button
              type="button"
              className="btn btn--primary small-button"
              onClick={() => {
                setEditingRow(null);
                setEditorOpen(true);
              }}
            >
              <Plus size={14} aria-hidden="true" />
              Nuevo registro
            </button>
          )}
        </div>
      </div>

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {writable && acceptedActiveTemplates.length === 0 && (
        <p className="notice">
          No hay una plantilla aceptada y activa instalada en este equipo.{" "}
          <Link
            to={`/configuracion/plantillas?patientId=${patientId}&section=specialtyTemplates`}
          >
            Ir a Plantillas clínicas
          </Link>{" "}
          para sincronizar o activar una plantilla.
        </p>
      )}

      {valid.length === 0 && invalidated.length === 0 ? (
        <p className="clinical-empty muted">
          No hay registros de especialidad capturados para este paciente.
        </p>
      ) : (
        <div className="clinical-split">
          <div className="clinical-split-list">
            <ul className="chart-record-list">
              {valid.map((row) => {
                const state = visibleClinical(row);
                if (!state) return null;
                const tpl = resolveTemplate(state.templateId, state.templateVersion);
                const active = state.recordId === selectedId;
                return (
                  <li key={state.recordId}>
                    <button
                      type="button"
                      className="btn chart-record-button"
                      aria-current={active ? "true" : undefined}
                      onClick={() => onSelectId(state.recordId)}
                    >
                      <span className="chart-record-meta">
                        <span className="group">
                          <strong>{tpl?.name ?? "Plantilla clínica"}</strong>
                          <span className="badge" data-tone="neutral">
                            v{state.templateVersion}
                          </span>
                        </span>
                        <span className="muted">
                          {formatClinicalKnownDate(state.recordedAt, zone)}
                        </span>
                      </span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>

            {invalidated.length > 0 && (
              <details className="care-disclosure">
                <summary>Registros anulados ({invalidated.length})</summary>
                <ul className="chart-record-list">
                  {invalidated.map((row) => {
                    const state = visibleClinical(row);
                    if (!state) return null;
                    const tpl = resolveTemplate(state.templateId, state.templateVersion);
                    return (
                      <li key={state.recordId}>
                        <button
                          type="button"
                          className="btn chart-record-button"
                          aria-current={
                            state.recordId === selectedId ? "true" : undefined
                          }
                          onClick={() => onSelectId(state.recordId)}
                        >
                          <span className="chart-record-meta">
                            <span className="group">
                              <strong>{tpl?.name ?? "Plantilla clínica"}</strong>
                              <span className="badge" data-tone="neutral">
                                Anulado
                              </span>
                            </span>
                            {state.correctionReason && (
                              <span className="muted">
                                Motivo: {state.correctionReason}
                              </span>
                            )}
                          </span>
                          <ArrowRight size={14} aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </details>
            )}
          </div>

          <div className="clinical-split-detail">
            {selectedRecord && selectedRow ? (
              <article className="clinical-detail chart-section-detail">
                <div className="clinical-history-head">
                  <div className="care-overview">
                    <h3>
                      {selectedTemplate?.name ?? "Plantilla clínica"} · Versión{" "}
                      {selectedRecord.templateVersion}
                    </h3>
                    {selectedTemplate?.templateStatus === "retired" && (
                      <span className="badge" data-tone="neutral">
                        Plantilla retirada (esquema histórico conservado)
                      </span>
                    )}
                  </div>

                  {writable && recordValid && selectedTemplate && (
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
                        className="btn small-button"
                        onClick={() => setInvalidateRow(selectedRow)}
                      >
                        Anular
                      </button>
                    </div>
                  )}
                </div>

                {!recordValid && selectedRecord.correctionReason && (
                  <p className="notice">
                    Registro anulado: {selectedRecord.correctionReason}
                  </p>
                )}

                <dl className="clinical-entry-fields">
                  <div>
                    <dt>Fecha de registro</dt>
                    <dd>{formatClinicalKnownDate(selectedRecord.recordedAt, zone)}</dd>
                  </div>
                  <div>
                    <dt>Versión aplicada</dt>
                    <dd>Versión {selectedRecord.templateVersion}</dd>
                  </div>
                  {selectedRecord.encounterId && canReadEncounters && (
                    <div>
                      <dt>Consulta vinculada</dt>
                      <dd>
                        <button
                          type="button"
                          className="btn small-button"
                          onClick={() =>
                            onJumpToRecord("encounters", selectedRecord.encounterId!)
                          }
                        >
                          {linkedEncounter
                            ? formatClinicalKnownDate(linkedEncounter.occurredAt, zone)
                            : "Ver consulta"}
                          <ArrowRight size={14} aria-hidden="true" />
                        </button>
                      </dd>
                    </div>
                  )}

                  {(selectedTemplate
                    ? sortTemplateFields(selectedTemplate.fields).map((field) => {
                        const val = selectedRecord.values.find(
                          (v) => v.fieldKey === field.fieldKey,
                        );
                        return {
                          key: field.fieldKey,
                          label: field.label,
                          display: val
                            ? formatSpecialtyRecordValue(field, val, zone)
                            : "Sin registrar",
                        };
                      })
                    : selectedRecord.values.map((val) => ({
                        key: val.fieldKey,
                        label: val.fieldKey,
                        display: formatSpecialtyRecordValue(undefined, val, zone),
                      }))
                  ).map((item) => (
                    <div key={item.key}>
                      <dt>{item.label}</dt>
                      <dd>{item.display}</dd>
                    </div>
                  ))}
                </dl>

                <details
                  className="clinical-version-history"
                  onToggle={(e) => {
                    if (
                      (e.currentTarget as HTMLDetailsElement).open &&
                      historyItems === null &&
                      !historyLoading
                    ) {
                      void loadHistory();
                    }
                  }}
                >
                  <summary>Historial remoto de versiones</summary>
                  {historyLoading && <p className="muted">Consultando historial...</p>}
                  {historyError && (
                    <p className="muted" role="alert">
                      {historyError}
                    </p>
                  )}
                  {historyItems && historyItems.length === 0 && (
                    <p className="muted">Sin versiones remotas registradas.</p>
                  )}
                  {historyItems && historyItems.length > 0 && (
                    <ol>
                      {historyItems.map((entry, idx) => (
                        <li key={idx}>
                          Versión {String(entry.version ?? idx + 1)} ·{" "}
                          {String(entry.recordedAt ?? "")}
                        </li>
                      ))}
                    </ol>
                  )}
                </details>
              </article>
            ) : (
              <p className="clinical-empty muted">
                Seleccione un registro de especialidad para ver sus detalles.
              </p>
            )}
          </div>
        </div>
      )}

      <SpecialtyRecordEditorModal
        open={editorOpen}
        patientId={patientId}
        patientName={patientName}
        zone={zone}
        encounters={encounters}
        canReadEncounters={canReadEncounters}
        acceptedActiveTemplates={acceptedActiveTemplates}
        resolveTemplate={resolveTemplate}
        editingRow={editingRow}
        onClose={() => setEditorOpen(false)}
        onSaved={onChanged}
      />

      <SpecialtyRecordInvalidateModal
        row={invalidateRow}
        patientName={patientName}
        onClose={() => setInvalidateRow(null)}
        onInvalidated={onChanged}
      />
    </section>
  );
}

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CaretLeft,
  CaretRight,
  CircleNotch,
  ClipboardText,
  Clock,
  CloudArrowDown,
  FileText,
  Heartbeat,
  IdentificationCard,
  Lock,
  NotePencil,
  Pill,
  Pulse,
  ShieldWarning,
  Stethoscope,
  Syringe,
  X,
} from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Select from "../../components/primitives/Select";
import {
  getRemoteClinicalHistory,
  listEncounterAddenda,
  listEncounterDiagnoses,
  listGeneralPhysicalExams,
  type AllergyState,
  type AntecedentState,
  type CarePlanState,
  type ClinicalDocumentPermissions,
  type ClinicalPermissions,
  type ClinicalProfileState,
  type ConditionState,
  type DeclaredMedicationState,
  type DiagnosticReportState,
  type EncounterAddendumState,
  type EncounterDiagnosisState,
  type EncounterState,
  type EntityView,
  type GeneralPhysicalExamState,
  type HistoryPage,
  type HistoryReference,
  type ImmunizationState,
  type MeasurementState,
  type NoteState,
  type SpecialtyRecordState,
  type SpecialtyTemplateState,
} from "../../shared/api/clinical";
import type { ClinicalDocumentView } from "../../shared/api/clinical-documents";
import {
  matchesHistoryFilters,
  normalizeRemoteHistoryItems,
  resolveHistoryEntry,
  statusLabelForHistoryReference,
  type HistoryIconKey,
} from "./history-timeline-helpers";
import { clinicalErrorMessage } from "./presentation";
import {
  canReadChartSection,
  formatClinicalKnownDate,
  HISTORY_SOURCE_LABELS,
  type ChartSectionId,
} from "./record-helpers";

interface Props {
  patientId: string;
  zone: string;
  permissions: ClinicalPermissions;
  clinicalDocumentPermissions?: ClinicalDocumentPermissions | null;
  localHistory: HistoryPage | null;
  localError: string | null;
  encounters?: readonly EntityView<EncounterState>[];
  notes?: readonly EntityView<NoteState>[];
  conditions?: readonly EntityView<ConditionState>[];
  allergies?: readonly EntityView<AllergyState>[];
  measurements?: readonly EntityView<MeasurementState>[];
  antecedents?: readonly EntityView<AntecedentState>[];
  immunizations?: readonly EntityView<ImmunizationState>[];
  declaredMedications?: readonly EntityView<DeclaredMedicationState>[];
  carePlans?: readonly EntityView<CarePlanState>[];
  diagnosticReports?: readonly EntityView<DiagnosticReportState>[];
  clinicalDocuments?: readonly ClinicalDocumentView[];
  specialtyRecords?: readonly EntityView<SpecialtyRecordState>[];
  specialtyTemplates?: readonly EntityView<SpecialtyTemplateState>[];
  specialtyTemplateVersions?: readonly SpecialtyTemplateState[];
  clinicalProfile?: ClinicalProfileState | null;
  onOpenReference: (targetSection: ChartSectionId, entityId?: string) => void;
}

const HISTORY_PAGE_SIZE = 10;

function HistoryIcon({ iconKey }: { iconKey: HistoryIconKey }) {
  switch (iconKey) {
    case "encounter":
    case "exam":
      return <Stethoscope size={16} aria-hidden="true" />;
    case "diagnosis":
    case "condition":
      return <Heartbeat size={16} aria-hidden="true" />;
    case "note":
      return <NotePencil size={16} aria-hidden="true" />;
    case "measurement":
      return <Pulse size={16} aria-hidden="true" />;
    case "allergy":
      return <ShieldWarning size={16} aria-hidden="true" />;
    case "document":
    case "report":
      return <FileText size={16} aria-hidden="true" />;
    case "medication":
      return <Pill size={16} aria-hidden="true" />;
    case "immunization":
      return <Syringe size={16} aria-hidden="true" />;
    case "profile":
      return <IdentificationCard size={16} aria-hidden="true" />;
    case "carePlan":
    case "antecedent":
    case "template":
    default:
      return <ClipboardText size={16} aria-hidden="true" />;
  }
}

/** T20 · Historial clínico legible con filtros, cobertura local explícita y consulta remota bajo demanda. */
export default function ClinicalHistoryPanel({
  patientId,
  zone,
  permissions,
  clinicalDocumentPermissions = null,
  localHistory,
  localError,
  encounters,
  notes,
  conditions,
  allergies,
  measurements,
  antecedents,
  immunizations,
  declaredMedications,
  carePlans,
  diagnosticReports,
  clinicalDocuments,
  specialtyRecords,
  specialtyTemplates,
  specialtyTemplateVersions,
  clinicalProfile,
  onOpenReference,
}: Props) {
  const [queryInput, setQueryInput] = useState("");
  const historyFilterId = useId();
  const [sourceInput, setSourceInput] = useState("all");
  const [fromInput, setFromInput] = useState("");
  const [toInput, setToInput] = useState("");
  const [page, setPage] = useState(1);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const rangeError =
    fromInput && toInput && fromInput > toInput
      ? "La fecha final debe ser igual o posterior a la inicial."
      : null;

  const applied = useMemo(
    () => ({
      query: queryInput.trim(),
      sourceSection: sourceInput,
      from: rangeError ? "" : fromInput,
      to: rangeError ? "" : toInput,
    }),
    [queryInput, sourceInput, fromInput, toInput, rangeError],
  );

  const [remoteItems, setRemoteItems] = useState<HistoryReference[] | null>(null);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [encounterDiagnoses, setEncounterDiagnoses] = useState<EntityView<EncounterDiagnosisState>[]>([]);
  const [encounterAddenda, setEncounterAddenda] = useState<EntityView<EncounterAddendumState>[]>([]);
  const [generalPhysicalExams, setGeneralPhysicalExams] = useState<EntityView<GeneralPhysicalExamState>[]>([]);
  const loadGenRef = useRef(0);
  const detailTitleRef = useRef<HTMLHeadingElement | null>(null);
  const lastTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (selectedKey) {
      requestAnimationFrame(() => detailTitleRef.current?.focus({ preventScroll: true }));
    }
  }, [selectedKey]);

  useEffect(() => {
    loadGenRef.current += 1;
    setQueryInput("");
    setSourceInput("all");
    setFromInput("");
    setToInput("");
    setPage(1);
    setSelectedKey(null);
    setRemoteItems(null);
    setRemoteLoading(false);
    setRemoteError(null);
  }, [patientId]);

  useEffect(() => {
    setPage(1);
    setSelectedKey(null);
  }, [queryInput, sourceInput, fromInput, toInput]);

  useEffect(() => {
    if (!canReadChartSection(permissions, "encounters")) {
      setEncounterDiagnoses([]);
      setEncounterAddenda([]);
      setGeneralPhysicalExams([]);
      return;
    }
    let cancelled = false;
    setEncounterDiagnoses([]);
    setEncounterAddenda([]);
    setGeneralPhysicalExams([]);
    void Promise.all([
      listEncounterDiagnoses(patientId, null, true).catch(() => []),
      listEncounterAddenda(patientId, null, true).catch(() => []),
      listGeneralPhysicalExams(patientId, true).catch(() => []),
    ]).then(([dxRows, addRows, examRows]) => {
      if (cancelled) return;
      setEncounterDiagnoses(dxRows as EntityView<EncounterDiagnosisState>[]);
      setEncounterAddenda(addRows as EntityView<EncounterAddendumState>[]);
      setGeneralPhysicalExams(examRows as EntityView<GeneralPhysicalExamState>[]);
    });
    return () => {
      cancelled = true;
    };
  }, [patientId, permissions, localHistory]);

  const readableSourceOptions = Object.entries(HISTORY_SOURCE_LABELS).filter(([, meta]) =>
    canReadChartSection(permissions, meta.targetSection, clinicalDocumentPermissions),
  );

  const lookupSources = useMemo(
    () => ({
      encounters,
      notes,
      conditions,
      allergies,
      measurements,
      antecedents,
      immunizations,
      declaredMedications,
      carePlans,
      diagnosticReports,
      clinicalDocuments,
      specialtyRecords,
      specialtyTemplates,
      specialtyTemplateVersions,
      clinicalProfile,
      encounterDiagnoses,
      encounterAddenda,
      generalPhysicalExams,
    }),
    [
      encounters,
      notes,
      conditions,
      allergies,
      measurements,
      antecedents,
      immunizations,
      declaredMedications,
      carePlans,
      diagnosticReports,
      clinicalDocuments,
      specialtyRecords,
      specialtyTemplates,
      specialtyTemplateVersions,
      clinicalProfile,
      encounterDiagnoses,
      encounterAddenda,
      generalPhysicalExams,
    ],
  );

  const activeItems = remoteItems ?? localHistory?.items ?? [];
  const keyOf = (item: HistoryReference) =>
    `${item.sourceSection}:${item.entityType}:${item.entityId}:v${item.version}`;

  const resolvedRows = useMemo(
    () =>
      activeItems
        .map((item) => ({ item, entry: resolveHistoryEntry(item, lookupSources) }))
        .filter(({ item, entry }) => matchesHistoryFilters(item, entry, applied, zone)),
    [activeItems, lookupSources, applied, zone],
  );

  const totalPages = Math.max(1, Math.ceil(resolvedRows.length / HISTORY_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleRows = resolvedRows.slice(
    (safePage - 1) * HISTORY_PAGE_SIZE,
    safePage * HISTORY_PAGE_SIZE,
  );

  const selected = visibleRows.find(({ item }) => keyOf(item) === selectedKey) ?? null;

  function clearFilters() {
    setQueryInput("");
    setSourceInput("all");
    setFromInput("");
    setToInput("");
    setPage(1);
    setSelectedKey(null);
  }

  async function loadRemoteHistory() {
    if (remoteLoading) return;
    const gen = ++loadGenRef.current;
    setRemoteLoading(true);
    setRemoteError(null);
    try {
      const response = (await getRemoteClinicalHistory(patientId)) as
        | { items?: HistoryReference[] }
        | HistoryReference[];
      if (gen !== loadGenRef.current) return;
      const rawItems = Array.isArray(response) ? response : response.items ?? [];
      setRemoteItems(normalizeRemoteHistoryItems(rawItems, patientId));
      setPage(1);
      setSelectedKey(null);
    } catch (error: unknown) {
      if (gen !== loadGenRef.current) return;
      setRemoteError(clinicalErrorMessage(error));
    } finally {
      if (gen === loadGenRef.current) {
        setRemoteLoading(false);
      }
    }
  }

  const hasFilters =
    Boolean(applied.query) ||
    Boolean(applied.from) ||
    Boolean(applied.to) ||
    applied.sourceSection !== "all";

  return (
    <section className="clinical-history card" aria-labelledby="clinical-section-title">
      <div className="clinical-history-head">
        <div>
          <h2 id="clinical-section-title" tabIndex={-1}>
            Historial clínico
          </h2>
          <p className="small muted">
            {remoteItems !== null
              ? "Historial cronológico completo consultado en línea."
              : "Vista cronológica actual en este equipo (no una historia completa en línea)."}
          </p>
        </div>
        <div className="group">
          {remoteItems !== null && (
            <button
              type="button"
              className="btn btn--subtle small-button"
              onClick={() => {
                setRemoteItems(null);
                setRemoteError(null);
                setPage(1);
                setSelectedKey(null);
              }}
            >
              Volver a vista local
            </button>
          )}
          <button
            type="button"
            className="btn small-button"
            disabled={remoteLoading}
            onClick={() => void loadRemoteHistory()}
          >
            {remoteLoading ? (
              <CircleNotch size={14} className="spin" aria-hidden="true" />
            ) : (
              <CloudArrowDown size={14} aria-hidden="true" />
            )}
            {remoteLoading ? "Consultando…" : "Consultar historial en línea"}
          </button>
        </div>
      </div>

      {localError && remoteItems === null && (
        <p className="notice" role="alert">
          {localError}
        </p>
      )}
      {remoteError && (
        <p className="notice" role="alert">
          {remoteError}
        </p>
      )}

      <search className="chart-date-filter" aria-label="Filtrar historial clínico">
        <label className="field field--search">
          <span>Buscar en el historial</span>
          <input
            type="search"
            name="query"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="Motivo, diagnóstico, tipo o fecha…"
            maxLength={160}
          />
        </label>

        <label className="field">
          <span>Tipo de registro</span>
          <Select
            name="filter"
            value={sourceInput}
            onChange={(e) => setSourceInput(e.target.value)}
            options={[
              { value: "all", label: "Todos" },
              ...readableSourceOptions.map(([key, meta]) => ({ value: key, label: meta.plural })),
            ]}
          />
        </label>

        <div className="field field--date">
          <label htmlFor={`${historyFilterId}-from`}>Desde</label>
          <DatePicker
            id={`${historyFilterId}-from`}
            name="from"
            timeZone={zone}
            value={fromInput}
            onChange={setFromInput}
          />
        </div>

        <div className="field field--date">
          <label htmlFor={`${historyFilterId}-to`}>Hasta</label>
          <DatePicker
            id={`${historyFilterId}-to`}
            name="to"
            timeZone={zone}
            value={toInput}
            onChange={setToInput}
          />
        </div>

        {hasFilters && (
          <div className="chart-date-actions">
            <button
              type="button"
              className="btn btn--subtle small-button"
              onClick={clearFilters}
            >
              Limpiar filtros
            </button>
          </div>
        )}

        {rangeError && (
          <p className="field-error small" role="alert">
            {rangeError}
          </p>
        )}
      </search>

      {hasFilters && (
        <p className="clinical-history-count small muted tabular" role="status">
          {resolvedRows.length} {resolvedRows.length === 1 ? "registro" : "registros"}
        </p>
      )}

      {visibleRows.length === 0 ? (
        <p className="clinical-empty muted">
          {applied.query
            ? "No hay registros que coincidan con la búsqueda y los filtros."
            : applied.from || applied.to
              ? "Sin registros en el intervalo seleccionado."
              : applied.sourceSection !== "all"
                ? "Aún no hay registros de este tipo."
                : "No hay referencias en las secciones legibles."}
        </p>
      ) : (
        <div className={`clinical-history-body${selected ? " has-detail" : ""}`}>
          <div className="clinical-history-list">
            <ol className="history-timeline-list">
              {visibleRows.map(({ item, entry }) => {
                const key = keyOf(item);
                const isSelected = selected !== null && keyOf(selected.item) === key;
                const statusInfo = statusLabelForHistoryReference(item.recordStatus);
                const showStatusBadge = item.recordStatus !== "valid" && item.recordStatus !== "confirmed";
                return (
                  <li key={key}>
                    <button
                      type="button"
                      className="btn history-item-card"
                      aria-pressed={isSelected}
                      aria-controls={isSelected ? "clinical-detail" : undefined}
                      onClick={(e) => {
                        lastTriggerRef.current = e.currentTarget;
                        setSelectedKey(key);
                      }}
                    >
                      <span className="history-item-icon" aria-hidden="true">
                        <HistoryIcon iconKey={entry.iconKey} />
                      </span>
                      <span className="history-item-body">
                        <span className="history-item-top">
                          <span className="history-item-title-group">
                            <strong className="history-item-title">{entry.title}</strong>
                            <span className="badge badge--plain" data-tone="neutral">
                              {entry.entityKindLabel}
                            </span>
                            {entry.isConfidential && (
                              <span className="badge" data-tone="amber">
                                <Lock size={14} aria-hidden="true" />
                                Confidencial (LOPNNA)
                              </span>
                            )}
                            {showStatusBadge && (
                              <span className="badge" data-tone={statusInfo.tone}>
                                {statusInfo.label}
                              </span>
                            )}
                          </span>
                          <time className="history-item-date tabular" dateTime={item.occurredAt ?? undefined}>
                            {formatClinicalKnownDate(item.occurredAt, zone)}
                          </time>
                        </span>
                        {(() => {
                          const excerpt =
                            entry.preview ||
                            (!entry.isConfidential && entry.details.length > 0
                              ? entry.details
                                  .slice(0, 2)
                                  .map((d) => `${d.label}: ${d.value}`)
                                  .join(" · ")
                              : "");
                          return excerpt ? (
                            <span className="history-item-preview">{excerpt}</span>
                          ) : null;
                        })()}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>

            {totalPages > 1 && (
              <nav
                id="clinical-pager"
                className="directory-pager"
                aria-label="Páginas del registro clínico"
              >
                <button
                  type="button"
                  className="btn btn--subtle small-button"
                  disabled={safePage <= 1}
                  onClick={() => {
                    setSelectedKey(null);
                    setPage((p) => Math.max(1, p - 1));
                  }}
                >
                  <CaretLeft size={14} aria-hidden="true" />
                  Anterior
                </button>
                <span className="small muted tabular">
                  Página {safePage} de {totalPages}
                </span>
                <button
                  type="button"
                  className="btn btn--subtle small-button"
                  disabled={safePage >= totalPages}
                  onClick={() => {
                    setSelectedKey(null);
                    setPage((p) => Math.min(totalPages, p + 1));
                  }}
                >
                  Siguiente
                  <CaretRight size={14} aria-hidden="true" />
                </button>
              </nav>
            )}
          </div>

          {selected && (
            <article
              id="clinical-detail"
              className="history-detail-card"
              aria-labelledby="clinical-detail-title"
            >
              <header className="history-detail-card__head">
                <div className="history-detail-card__badges">
                  <span className="badge badge--plain" data-tone="blue">
                    {selected.entry.entityKindLabel}
                  </span>
                  {selected.entry.isConfidential && (
                    <span className="badge" data-tone="amber">
                      <Lock size={14} aria-hidden="true" />
                      Confidencial (LOPNNA)
                    </span>
                  )}
                  <span
                    className="badge"
                    data-tone={statusLabelForHistoryReference(selected.item.recordStatus).tone}
                  >
                    {statusLabelForHistoryReference(selected.item.recordStatus).label}
                  </span>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Cerrar detalle"
                  onClick={() => {
                    setSelectedKey(null);
                    requestAnimationFrame(() => lastTriggerRef.current?.focus({ preventScroll: true }));
                  }}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </header>

              <div className="history-detail-card__title-block">
                <h3 ref={detailTitleRef} id="clinical-detail-title" tabIndex={-1}>
                  {selected.entry.title}
                </h3>
                <p className="history-detail-card__time tabular">
                  <Clock size={14} aria-hidden="true" />
                  <time dateTime={selected.item.occurredAt ?? undefined}>
                    {formatClinicalKnownDate(selected.item.occurredAt, zone)}
                  </time>
                </p>
              </div>

              {selected.entry.details.length > 0 ? (
                <dl className="visit-field-list history-detail-card__fields">
                  {selected.entry.details.map((field, idx) => (
                    <div key={`${idx}-${field.label}`} className="visit-field">
                      <dt className="visit-field__label">{field.label}</dt>
                      <dd className="visit-field__value">{field.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="small muted">
                  Abre el registro para consultar su contenido completo.
                </p>
              )}

              <footer className="history-detail-card__footer">
                <span className="small muted tabular">
                  Versión v{selected.item.version} ·{" "}
                  {remoteItems !== null ? "Historial en línea" : "Vista local actual"}
                </span>
                {selected.entry.canOpen && (
                  <button
                    type="button"
                    className="btn btn--primary small-button"
                    onClick={() =>
                      onOpenReference(
                        selected.entry.targetSection,
                        selected.entry.targetEntityId || undefined,
                      )
                    }
                  >
                    {selected.entry.openLabel}
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                )}
              </footer>
            </article>
          )}
        </div>
      )}
    </section>
  );
}

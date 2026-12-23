import { FormEvent, useEffect, useId, useRef, useState } from "react";
import { ArrowRight, CaretLeft, CaretRight, CircleNotch, CloudArrowDown } from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Select from "../../components/primitives/Select";
import {
  getRemoteClinicalHistory,
  type ClinicalDocumentPermissions,
  type ClinicalPermissions,
  type HistoryPage,
  type HistoryReference,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";
import {
  canReadChartSection,
  filterHistoryReferences,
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
  onOpenReference: (targetSection: ChartSectionId, entityId: string) => void;
}

const HISTORY_PAGE_SIZE = 6;

function statusLabelForReference(status: string): { label: string; tone: "neutral" | "amber" } {
  if (status === "entered-in-error") return { label: "Anulada por error", tone: "neutral" };
  if (status === "confirmed" || status === "valid") return { label: "Vigente", tone: "neutral" };
  if (status === "refuted") return { label: "Descartada", tone: "neutral" };
  if (status === "issued") return { label: "Emitido", tone: "neutral" };
  if (status === "superseded") return { label: "Sustituido", tone: "amber" };
  if (status === "voided") return { label: "Anulado", tone: "neutral" };
  if (status === "draft") return { label: "Borrador", tone: "amber" };
  return { label: status, tone: "amber" };
}

/** T20 · Historial clínico con filtros, cobertura local explícita y consulta remota bajo demanda. */
export default function ClinicalHistoryPanel({
  patientId,
  zone,
  permissions,
  clinicalDocumentPermissions = null,
  localHistory,
  localError,
  onOpenReference,
}: Props) {
  const [queryInput, setQueryInput] = useState("");
  const historyFilterId = useId();
  const [sourceInput, setSourceInput] = useState("all");
  const [fromInput, setFromInput] = useState("");
  const [toInput, setToInput] = useState("");

  const [applied, setApplied] = useState({
    query: "",
    sourceSection: "all",
    from: "",
    to: "",
  });
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const [remoteItems, setRemoteItems] = useState<HistoryReference[] | null>(null);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const loadGenRef = useRef(0);

  useEffect(() => {
    loadGenRef.current += 1;
    setQueryInput("");
    setSourceInput("all");
    setFromInput("");
    setToInput("");
    setRangeError(null);
    setApplied({ query: "", sourceSection: "all", from: "", to: "" });
    setPage(1);
    setSelectedKey(null);
    setRemoteItems(null);
    setRemoteLoading(false);
    setRemoteError(null);
  }, [patientId]);

  const readableSourceOptions = Object.entries(HISTORY_SOURCE_LABELS).filter(([, meta]) =>
    canReadChartSection(permissions, meta.targetSection, clinicalDocumentPermissions),
  );

  const activeItems = remoteItems ?? localHistory?.items ?? [];
  const filtered = filterHistoryReferences(activeItems, applied);
  const totalPages = Math.max(1, Math.ceil(filtered.length / HISTORY_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleRows = filtered.slice(
    (safePage - 1) * HISTORY_PAGE_SIZE,
    safePage * HISTORY_PAGE_SIZE,
  );

  const keyOf = (item: HistoryReference) => `${item.sourceSection}:${item.entityId}`;
  const selected = visibleRows.find((item) => keyOf(item) === selectedKey) ?? null;

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    if (fromInput && toInput && fromInput > toInput) {
      setRangeError("La fecha final debe ser igual o posterior a la inicial.");
      return;
    }
    setRangeError(null);
    setApplied({
      query: queryInput.trim(),
      sourceSection: sourceInput,
      from: fromInput,
      to: toInput,
    });
    setPage(1);
  }

  function clearFilters() {
    setQueryInput("");
    setSourceInput("all");
    setFromInput("");
    setToInput("");
    setRangeError(null);
    setApplied({ query: "", sourceSection: "all", from: "", to: "" });
    setPage(1);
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
      const items = Array.isArray(response) ? response : response.items ?? [];
      setRemoteItems(items);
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
              ? "Historial remoto completo consultado en línea."
              : "Estado actual local, no una historia completa."}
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
              Ver cobertura local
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
            {remoteLoading ? "Consultando…" : "Consultar historial completo en línea"}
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

      <form className="chart-date-filter" onSubmit={applyFilters}>
        <label className="field field--search">
          <span>Buscar en el historial</span>
          <input
            type="search"
            name="query"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="Tipo de registro o fecha"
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

        <div className="field">
          <label htmlFor={`${historyFilterId}-from`}>Desde</label>
          <DatePicker
            id={`${historyFilterId}-from`}
            name="from"
            timeZone={zone}
            value={fromInput}
            onChange={setFromInput}
          />
        </div>

        <div className="field">
          <label htmlFor={`${historyFilterId}-to`}>Hasta</label>
          <DatePicker
            id={`${historyFilterId}-to`}
            name="to"
            timeZone={zone}
            value={toInput}
            onChange={setToInput}
          />
        </div>

        <div className="chart-date-actions">
          <button type="submit" className="btn small-button">
            Aplicar filtros
          </button>
          {hasFilters && (
            <button
              type="button"
              className="btn btn--subtle small-button"
              onClick={clearFilters}
            >
              Limpiar filtros
            </button>
          )}
        </div>

        {rangeError && (
          <p className="field-error small" role="alert">
            {rangeError}
          </p>
        )}
      </form>

      {hasFilters && (
        <p className="clinical-history-count small muted" role="status">
          {filtered.length} {filtered.length === 1 ? "registro" : "registros"}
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
            <ol>
              {visibleRows.map((item) => {
                const meta = HISTORY_SOURCE_LABELS[item.sourceSection];
                const key = keyOf(item);
                const isSelected = selected !== null && keyOf(selected) === key;
                return (
                  <li key={key}>
                    <button
                      type="button"
                      className="btn clinical-history-item"
                      aria-pressed={isSelected}
                      aria-controls="clinical-detail"
                      onClick={() => setSelectedKey(key)}
                    >
                      <span className="clinical-history-row">
                        <strong>{meta?.label ?? item.sourceSection}</strong>
                        <span className="small muted">
                          <time dateTime={item.occurredAt ?? undefined}>
                            {formatClinicalKnownDate(item.occurredAt, zone)}
                          </time>
                          {` · v${item.version}`}
                        </span>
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
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <CaretLeft size={14} aria-hidden="true" />
                  Anterior
                </button>
                <span className="small muted">
                  Página {safePage} de {totalPages}
                </span>
                <button
                  type="button"
                  className="btn btn--subtle small-button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Siguiente
                  <CaretRight size={14} aria-hidden="true" />
                </button>
              </nav>
            )}
          </div>

          {selected && (
            <div className="chart-history-detail">
              <button
                type="button"
                className="btn btn--subtle small-button"
                onClick={() => setSelectedKey(null)}
              >
                Cerrar detalle
              </button>
              <article
                id="clinical-detail"
                className="clinical-detail"
                aria-labelledby="clinical-detail-title"
              >
                <p className="small muted">
                  {HISTORY_SOURCE_LABELS[selected.sourceSection]?.label ??
                    selected.sourceSection}{" "}
                  · {formatClinicalKnownDate(selected.occurredAt, zone)}
                </p>
                <h3 id="clinical-detail-title" tabIndex={-1}>
                  {HISTORY_SOURCE_LABELS[selected.sourceSection]?.plural ??
                    selected.sourceSection}
                </h3>
                <dl className="clinical-entry-fields">
                  <div>
                    <dt>Versión</dt>
                    <dd>v{selected.version}</dd>
                  </div>
                  <div>
                    <dt>Estado</dt>
                    <dd>
                      <span
                        className="badge"
                        data-tone={statusLabelForReference(selected.recordStatus).tone}
                      >
                        {statusLabelForReference(selected.recordStatus).label}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt>Cobertura</dt>
                    <dd>
                      {remoteItems !== null
                        ? "Historial completo en línea"
                        : "Estado actual local"}
                    </dd>
                  </div>
                </dl>
                {HISTORY_SOURCE_LABELS[selected.sourceSection] && (
                  <button
                    type="button"
                    className="btn small-button clinical-context-link"
                    onClick={() =>
                      onOpenReference(
                        HISTORY_SOURCE_LABELS[selected.sourceSection].targetSection,
                        selected.entityId,
                      )
                    }
                  >
                    Abrir registro
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                )}
              </article>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

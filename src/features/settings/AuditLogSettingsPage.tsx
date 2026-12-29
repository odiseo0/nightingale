import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  ArrowCounterClockwise,
  CaretLeft,
  CaretRight,
  Lock,
  ShieldCheck,
  WifiSlash,
} from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Select from "../../components/primitives/Select";
import {
  getAccountView,
  listAccountMembers,
  type AccountScreen,
} from "../../shared/api/account";
import {
  AUDIT_ACTION_OPTIONS,
  buildAuditDateRange,
  formatApiError,
  formatAuditActionLabel,
  formatAuditObjectKey,
  formatAuditObjectTypeLabel,
  formatAuditOutcome,
  isAuditOfflineError,
  listAuditEvents,
  type AuditEvent,
  type AuditEventsPage,
} from "../../shared/api/audit";
import { safeFormatDateTime } from "../../shared/ui/format";
import NoActiveAccountState, { isNoActiveAccountError } from "./NoActiveAccountState";

const PAGE_SIZE = 50;

function formatActor(
  event: AuditEvent,
  memberNames: Map<string, string>,
): string {
  if (event.actorKind === "staff") {
    if (event.actorUserId) {
      const known = memberNames.get(event.actorUserId);
      if (known) return known;
      return `Miembro ${event.actorUserId.slice(0, 8)}…`;
    }
    return "Personal de la consulta";
  }
  if (event.actorKind === "operator") {
    return event.operatorRef ? `Operador (${event.operatorRef})` : "Operador del sistema";
  }
  return "Sin sesión";
}

/** T14 · Visor sobrio de auditoría en línea (`owner`-only, sin caché local engañosa). */
export default function AuditLogSettingsPage() {
  const [screen, setScreen] = useState<AccountScreen | null>(null);
  const [accessLoading, setAccessLoading] = useState(true);
  const [noSession, setNoSession] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);

  const [fromDraft, setFromDraft] = useState("");
  const [untilDraft, setUntilDraft] = useState("");
  const [actionDraft, setActionDraft] = useState("");
  const [appliedFilters, setAppliedFilters] = useState({
    fromDate: "",
    untilDate: "",
    action: "",
  });
  const [page, setPage] = useState(1);

  const [pageData, setPageData] = useState<AuditEventsPage | null>(null);
  const [memberNames, setMemberNames] = useState<Map<string, string>>(() => new Map());
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [offlineMessage, setOfflineMessage] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const fromId = useId();
  const untilId = useId();
  const actionId = useId();
  const accessGenRef = useRef(0);
  const eventsGenRef = useRef(0);
  const membersLoadedRef = useRef(false);
  const membersInFlightRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshMemberNames = useCallback(async () => {
    if (membersInFlightRef.current || membersLoadedRef.current) return;
    membersInFlightRef.current = true;
    try {
      const members = await listAccountMembers({ page: 1, shows: 500 });
      if (!mountedRef.current) return;
      const next = new Map<string, string>();
      for (const item of members.items) {
        if (item.displayName.trim()) {
          next.set(item.userId, item.displayName.trim());
        }
      }
      membersLoadedRef.current = true;
      setMemberNames(next);
    } catch {
      if (!mountedRef.current) return;
      membersLoadedRef.current = false;
    } finally {
      membersInFlightRef.current = false;
    }
  }, []);

  const loadAccess = useCallback(async () => {
    const gen = ++accessGenRef.current;
    const isStale = () => !mountedRef.current || gen !== accessGenRef.current;
    setAccessLoading(true);
    setNoSession(false);
    setAccessError(null);
    membersLoadedRef.current = false;
    try {
      const view = await getAccountView();
      if (isStale()) return;
      setScreen(view);
      if (view.viewerRole === "owner") {
        void refreshMemberNames();
      } else {
        setPageData(null);
      }
    } catch (err: unknown) {
      if (isStale()) return;
      if (isNoActiveAccountError(err)) {
        setNoSession(true);
      } else {
        setAccessError(formatApiError(err, "No se pudo verificar el acceso a auditoría."));
      }
    } finally {
      if (!isStale()) {
        setAccessLoading(false);
      }
    }
  }, [refreshMemberNames]);

  useEffect(() => {
    void loadAccess();
  }, [loadAccess]);

  const timeZone = screen?.account?.timeZone;
  const hourFormat = screen?.preferences.hourFormat === "12" ? "12" : "24";
  const isOwner = screen?.viewerRole === "owner";

  const fetchEvents = useCallback(async () => {
    if (!isOwner) return;
    const range = buildAuditDateRange(
      appliedFilters.fromDate,
      appliedFilters.untilDate,
      timeZone,
    );
    if (range.error) {
      setFilterError(range.error);
      return;
    }
    const gen = ++eventsGenRef.current;
    const isStale = () => !mountedRef.current || gen !== eventsGenRef.current;
    setLoadingEvents(true);
    setFilterError(null);
    setOfflineMessage(null);
    setLoadError(null);
    try {
      const response = await listAuditEvents({
        page,
        shows: PAGE_SIZE,
        ...(range.from ? { from: range.from } : {}),
        ...(range.until ? { until: range.until } : {}),
        ...(appliedFilters.action ? { action: appliedFilters.action } : {}),
      });
      if (isStale()) return;
      if (response.items.length === 0 && response.total > 0 && page > 1) {
        const clamped = Math.max(1, Math.ceil(response.total / PAGE_SIZE));
        if (clamped !== page) {
          setPage(clamped);
          return;
        }
      }
      setPageData(response);
      if (!membersLoadedRef.current) {
        void refreshMemberNames();
      }
    } catch (err: unknown) {
      if (isStale()) return;
      // Nunca mostramos filas previas en caché cuando falla la consulta en línea.
      setPageData(null);
      if (isAuditOfflineError(err)) {
        setOfflineMessage(
          "El registro de auditoría requiere conexión con Nightingale API. Cuando recuperes conexión podrás volver a consultarlo.",
        );
      } else if (isNoActiveAccountError(err)) {
        setNoSession(true);
      } else {
        setLoadError(formatApiError(err, "No se pudo consultar el registro de auditoría."));
      }
    } finally {
      if (!isStale()) {
        setLoadingEvents(false);
      }
    }
  }, [isOwner, appliedFilters, page, timeZone, refreshMemberNames]);

  useEffect(() => {
    if (isOwner) {
      void fetchEvents();
    }
  }, [isOwner, fetchEvents]);

  function handleApplyFilters() {
    const range = buildAuditDateRange(fromDraft, untilDraft, timeZone);
    if (range.error) {
      setFilterError(range.error);
      return;
    }
    setFilterError(null);
    const sameFilters =
      appliedFilters.fromDate === fromDraft &&
      appliedFilters.untilDate === untilDraft &&
      appliedFilters.action === actionDraft;
    if (sameFilters && page === 1) {
      void fetchEvents();
      return;
    }
    setPage(1);
    setAppliedFilters({
      fromDate: fromDraft,
      untilDate: untilDraft,
      action: actionDraft,
    });
  }

  function handleClearFilters() {
    setFromDraft("");
    setUntilDraft("");
    setActionDraft("");
    setFilterError(null);
    setPage(1);
    setAppliedFilters({ fromDate: "", untilDate: "", action: "" });
  }

  if (noSession) {
    return <NoActiveAccountState />;
  }

  if (accessLoading) {
    return (
      <p className="muted" role="status">
        Cargando registro de auditoría…
      </p>
    );
  }

  if (accessError) {
    return (
      <section className="settings-panel">
        <div className="settings-block-head">
          <div className="settings-block-head-copy">
            <h1 className="page-heading">Auditoría</h1>
            <p role="alert">{accessError}</p>
          </div>
          <button type="button" className="btn" onClick={() => void loadAccess()}>
            Reintentar
          </button>
        </div>
      </section>
    );
  }

  if (!isOwner) {
    return (
      <section className="settings-panel">
        <div className="settings-block-head">
          <div className="settings-block-head-copy">
            <h1 className="page-heading">Auditoría</h1>
            <p className="settings-inline-heading" role="alert">
              <Lock size={14} aria-hidden="true" /> Esta sección está reservada al propietario de la cuenta.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const items = pageData?.items ?? [];
  const total = pageData?.total ?? 0;
  const startRow = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const endRow = Math.min(page * PAGE_SIZE, total);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-heading">Auditoría</h1>
          <p className="muted">
            Historial cronológico en línea de acciones relevantes y accesos registrados en esta cuenta.
          </p>
        </div>
        <button
          type="button"
          className="btn small-button"
          disabled={loadingEvents}
          onClick={() => void fetchEvents()}
        >
          <ArrowCounterClockwise size={14} aria-hidden="true" />
          {loadingEvents ? "Consultando…" : "Actualizar"}
        </button>
      </div>

      <div className="settings-stack">
        <section className="settings-panel" aria-labelledby="audit-filters-heading">
          <div className="settings-block-head">
            <div className="settings-block-head-copy">
              <h2 id="audit-filters-heading" className="settings-inline-heading">
                <ShieldCheck size={18} aria-hidden="true" /> Filtros de consulta
              </h2>
              <p>Acota el historial por rango de fechas o tipo de acción registrada.</p>
            </div>
          </div>

          <div className="audit-filters">
            <div className="field">
              <label htmlFor={fromId}>Desde</label>
              <DatePicker
                id={fromId}
                mode="date"
                value={fromDraft}
                timeZone={timeZone}
                placeholder="Cualquier fecha"
                onChange={setFromDraft}
              />
            </div>
            <div className="field">
              <label htmlFor={untilId}>Hasta</label>
              <DatePicker
                id={untilId}
                mode="date"
                value={untilDraft}
                timeZone={timeZone}
                placeholder="Cualquier fecha"
                onChange={setUntilDraft}
              />
            </div>
            <label className="field" htmlFor={actionId}>
              <span>Acción</span>
              <Select
                id={actionId}
                value={actionDraft}
                onChange={(e) => setActionDraft(e.target.value)}
                placeholder="Todas las acciones"
                options={[...AUDIT_ACTION_OPTIONS]}
              />
            </label>
            <div className="audit-filter-actions">
              <button
                type="button"
                className="btn btn--primary"
                disabled={loadingEvents}
                onClick={handleApplyFilters}
              >
                Aplicar
              </button>
              <button
                type="button"
                className="btn"
                disabled={loadingEvents}
                onClick={handleClearFilters}
              >
                Limpiar
              </button>
            </div>
          </div>

          {filterError && (
            <p className="field-error small" role="alert">
              {filterError}
            </p>
          )}
        </section>

        <section className="settings-panel" aria-labelledby="audit-events-heading">
          <div className="settings-block-head">
            <div className="settings-block-head-copy">
              <h2 id="audit-events-heading">Eventos registrados</h2>
              <p>Solo lectura directa desde Nightingale API. No se guarda copia local en este equipo.</p>
            </div>
            {pageData !== null && (
              <span className="muted small tabular">
                {total} {total === 1 ? "evento" : "eventos"}
              </span>
            )}
          </div>

          {loadingEvents ? (
            <div className="state-block" role="status" aria-live="polite">
              <p className="muted">Consultando eventos de auditoría…</p>
            </div>
          ) : offlineMessage ? (
            <div className="state-block" role="status" aria-live="polite">
              <WifiSlash size={24} aria-hidden="true" />
              <p>Sin conexión para consultar auditoría</p>
              <p className="muted">{offlineMessage}</p>
              <button
                type="button"
                className="btn"
                onClick={() => void fetchEvents()}
              >
                Reintentar
              </button>
            </div>
          ) : loadError ? (
            <div className="state-block" role="alert">
              <p>{loadError}</p>
              <button
                type="button"
                className="btn"
                onClick={() => void fetchEvents()}
              >
                Reintentar
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="state-block" role="status">
              <p>No hay eventos para los filtros seleccionados.</p>
              <p className="muted">
                Prueba ampliando el rango de fechas o limpiando el filtro de acción.
              </p>
              {page > 1 && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => setPage(1)}
                >
                  Volver a la primera página
                </button>
              )}
            </div>
          ) : (
            <>
              <div
                className="table-scroll"
                tabIndex={0}
                role="region"
                aria-label="Registro de auditoría de la cuenta"
              >
                <table className="data-table data-table--cards">
                  <thead>
                    <tr>
                      <th scope="col">Fecha y hora</th>
                      <th scope="col">Acción</th>
                      <th scope="col">Resultado</th>
                      <th scope="col">Actor</th>
                      <th scope="col">Objeto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((event) => {
                      const outcome = formatAuditOutcome(event.outcome);
                      const formattedTime = safeFormatDateTime(event.occurredAt, "es", {
                        timeZone,
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                        hourCycle: hourFormat === "12" ? "h12" : "h23",
                      });
                      const objectSummary = formatAuditObjectKey(event.objectKey);
                      return (
                        <tr key={event.id}>
                          <td className="num" data-label="Fecha y hora">
                            {formattedTime}
                          </td>
                          <th scope="row">
                            <span>{formatAuditActionLabel(event.action)}</span>
                            <span className="audit-subcode">{event.action}</span>
                          </th>
                          <td data-label="Resultado">
                            <span className="badge" data-tone={outcome.tone}>
                              {outcome.label}
                            </span>
                          </td>
                          <td data-label="Actor">
                            {formatActor(event, memberNames)}
                          </td>
                          <td data-label="Objeto">
                            <div className="audit-cell-stack">
                              <span>{formatAuditObjectTypeLabel(event.objectType)}</span>
                              {objectSummary !== "—" && (
                                <span className="audit-subcode tabular">{objectSummary}</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <nav className="audit-pagination" aria-label="Paginación de auditoría">
                <p className="muted small tabular">
                  Mostrando {startRow}–{endRow} de {total} · Página {page} de {totalPages}
                </p>
                <div className="group">
                  <button
                    type="button"
                    className="btn small-button"
                    disabled={page <= 1 || loadingEvents}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <CaretLeft size={14} aria-hidden="true" />
                    Anterior
                  </button>
                  <button
                    type="button"
                    className="btn small-button"
                    disabled={page >= totalPages || loadingEvents}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Siguiente
                    <CaretRight size={14} aria-hidden="true" />
                  </button>
                </div>
              </nav>
            </>
          )}
        </section>
      </div>
    </>
  );
}

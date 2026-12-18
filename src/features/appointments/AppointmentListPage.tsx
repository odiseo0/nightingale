import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { CaretLeft, CaretRight, MagnifyingGlass } from "@phosphor-icons/react";
import {
  listAppointments,
  type AppointmentState, type AppointmentStatus, type BookingContext, type EntityRow,
  visibleOf,
} from "../../shared/api/appointments";
import {
  civilToday, dayRange, errorMessage, formatDateFull, formatTime, formatTimeEnd,
  patientNameOf, statusLabel,
} from "./presentation";
import Select from "../../components/primitives/Select";

const PAGE_SIZE = 15;

interface Props {
  zone: string;
  context: BookingContext | null;
  professionals: { professionalId: string; publicName: string }[];
  serviceNames: Map<string, string>;
  showProfessional: boolean;
}

const LIST_KEY = "listaCitas:estado";

/** T02 · Vista Lista: citas próximas e historial con búsqueda, periodo,
 * filtros y paginación real. Canceladas/pasadas solo por filtro/contexto. */
export default function AppointmentListPage({ zone, context, professionals, serviceNames, showProfessional }: Props) {
  const [draft, setDraft] = useState({ q: "", status: "", window: "next" as "next" | "past", professionalId: "", serviceId: "" });
  const [applied, setApplied] = useState(draft);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<EntityRow<AppointmentState>[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const rowsRef = useRef<EntityRow<AppointmentState>[] | null>(null);

  /* Restaurar búsqueda/filtros/página al volver de una cita. */
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(LIST_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { draft?: typeof draft; applied?: typeof applied; page?: number };
        if (saved.draft) setDraft(saved.draft);
        if (saved.applied) setApplied(saved.applied);
        if (saved.page) setPage(saved.page);
      }
    } catch { /* estado previo ilegible: se ignora */ }
  }, []);

  useEffect(() => {
    sessionStorage.setItem(LIST_KEY, JSON.stringify({ draft, applied, page }));
  }, [draft, applied, page]);

  const rangeOf = useCallback((window: "next" | "past") => {
    const today = civilToday(zone);
    if (window === "next") {
      const start = dayRange(zone, today).from;
      const until = new Date(Date.parse(start) + 60 * 86_400_000).toISOString();
      return { from: start, until };
    }
    const end = dayRange(zone, today).from;
    const from = new Date(Date.parse(end) - 365 * 86_400_000).toISOString();
    return { from, until: end };
  }, [zone]);

  const load = useCallback(async () => {
    const request = ++generation.current;
    try {
      const result = await listAppointments({
        ...rangeOf(applied.window),
        page,
        shows: PAGE_SIZE,
        ...(applied.status ? { status: applied.status as AppointmentStatus } : {}),
        ...(applied.professionalId ? { professionalId: applied.professionalId } : {}),
        ...(applied.serviceId ? { serviceId: applied.serviceId } : {}),
      });
      if (request !== generation.current) return;
      rowsRef.current = result.items;
      setRows(result.items);
      setTotal(result.total);
      setError(null);
    } catch (loadError: unknown) {
      if (request !== generation.current) return;
      if (rowsRef.current === null) setError(errorMessage(loadError));
    }
  }, [applied, page, rangeOf]);

  useEffect(() => { void load(); }, [load]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setApplied({ ...draft });
  }

  /* Búsqueda local por texto sobre las fichas descargadas (el contrato de
     citas no acepta q; se filtra solo dentro de los resultados cargados). */
  const visibleRows = (rows ?? [])
    .map((row) => ({ row, state: visibleOf(row) }))
    .filter((item): item is { row: EntityRow<AppointmentState>; state: AppointmentState } =>
      item.state !== null)
    .filter(({ state }) => !applied.q
      || patientNameOf(context, state.patientId).toLowerCase().includes(applied.q.toLowerCase())
      || state.serviceName.toLowerCase().includes(applied.q.toLowerCase()));

  const filterActive = applied.q !== "" || applied.status !== "" || applied.professionalId !== "" || applied.serviceId !== "";
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <form className="toolbar appointment-list-filters" role="search" aria-label="Filtros de la lista" onSubmit={submit}>
        <MagnifyingGlass size={16} aria-hidden="true" className="muted appointment-list-search-icon" />
        <label className="field-label">
          Buscar
          <input
            type="search"
            className="input-text appointment-list-search-input"
            placeholder="Paciente o servicio"
            value={draft.q}
            onChange={(event) => setDraft({ ...draft, q: event.target.value })}
          />
        </label>
        <label className="field-label">
          Periodo
          <Select
            className="select"
            value={draft.window}
            onChange={(event) => setDraft({ ...draft, window: event.target.value as "next" | "past" })}
          >
            <option value="next">Próximas citas</option>
            <option value="past">Historial (último año)</option>
          </Select>
        </label>
        <label className="field-label">
          Estado
          <Select
            className="select"
            value={draft.status}
            onChange={(event) => setDraft({ ...draft, status: event.target.value })}
          >
            <option value="">Todos</option>
            {Object.entries(statusLabel).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </Select>
        </label>
        {showProfessional && (
          <label className="field-label">
            Profesional
            <Select
              className="select"
              value={draft.professionalId}
              onChange={(event) => setDraft({ ...draft, professionalId: event.target.value })}
            >
              <option value="">Todos</option>
              {professionals.map((p) => (
                <option key={p.professionalId} value={p.professionalId}>{p.publicName}</option>
              ))}
            </Select>
          </label>
        )}
        <label className="field-label">
          Servicio
          <Select
            className="select"
            value={draft.serviceId}
            onChange={(event) => setDraft({ ...draft, serviceId: event.target.value })}
          >
            <option value="">Todos</option>
            {[...serviceNames].map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </Select>
        </label>
        <button type="submit" className="btn btn--primary">Buscar</button>
        {filterActive && (
          <button type="button" className="btn" onClick={() => { const clean = { q: "", status: "", window: draft.window, professionalId: "", serviceId: "" }; setDraft(clean); setApplied(clean); setPage(1); }}>
            Limpiar
          </button>
        )}
      </form>

      <p role="status" className="muted" aria-live="polite">
        {applied.q
          ? `${visibleRows.length} cita(s) de esta página coinciden con «${applied.q}»; ${total} cita(s) en el periodo. La búsqueda solo cubre los datos cargados en este equipo.`
          : `${total} cita(s) en el periodo, datos disponibles en este equipo.`}
      </p>

      {error && rows === null && (
        <div className="state-block" role="alert">
          <p>No se pudo leer la lista local.</p>
          <p className="muted">{error}</p>
          <button type="button" className="btn" onClick={() => void load()}>Reintentar</button>
        </div>
      )}

      {rows !== null && visibleRows.length === 0 && (
        <div className="state-block">
          {filterActive ? (
            <>
              <p>Ninguna cita coincide con la búsqueda en los datos cargados.</p>
              <button type="button" className="btn" onClick={() => { const clean = { q: "", status: "", window: applied.window, professionalId: "", serviceId: "" }; setDraft(clean); setApplied(clean); setPage(1); }}>
                Limpiar búsqueda y filtros
              </button>
            </>
          ) : (
            <p>Sin citas en este periodo en los datos disponibles en este equipo.</p>
          )}
        </div>
      )}

      {visibleRows.length > 0 && (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Lista de citas">
          <table className="data-table data-table--cards">
            <thead>
              <tr>
                <th scope="col">Fecha</th>
                <th scope="col">Intervalo</th>
                <th scope="col">Paciente</th>
                <th scope="col">Servicio</th>
                {showProfessional && <th scope="col">Profesional</th>}
                <th scope="col">Estado</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map(({ state }) => (
                <tr key={state.appointmentId}>
                  <td data-label="Fecha">
                    <Link to={`/cita/${state.appointmentId}`}>{formatDateFull(zone, state.startsAt)}</Link>
                  </td>
                  <td className="num" data-label="Intervalo">
                    {formatTime(zone, state.startsAt)}–{formatTimeEnd(zone, state.endsAt)}
                  </td>
                  <td data-label="Paciente">{patientNameOf(context, state.patientId)}</td>
                  <td data-label="Servicio">{state.serviceName}</td>
                  {showProfessional && <td data-label="Profesional">{state.professionalName}</td>}
                  <td data-label="Estado"><span className="badge">{statusLabel[state.status] ?? state.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > PAGE_SIZE && (
        <div className="toolbar" role="group" aria-label="Paginación">
          <button type="button" className="btn" disabled={page <= 1}
            onClick={() => setPage(page - 1)}>
            <CaretLeft size={16} aria-hidden="true" />
            Anterior
          </button>
          <span className="muted num" aria-live="polite">Página {page} de {totalPages}</span>
          <button type="button" className="btn" disabled={page >= totalPages}
            onClick={() => setPage(page + 1)}>
            Siguiente
            <CaretRight size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}

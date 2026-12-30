import { useEffect, useRef, useState } from "react";
import {
  getAppointment, getBookingContext, getHistory, listAppointments,
  type AppointmentState, type EntityRow, type HistoryView, visibleOf,
} from "../../shared/api/appointments";
import {
  subscribeAccountChanges,
  subscribeOutboxChanges,
  subscribeSyncUpdates,
} from "../../shared/api/sync-events";
import { errorMessage, statusLabel } from "./BookingPanel";
import AppointmentActions from "./AppointmentActions";
import { civilToday, dayRange, shiftCivil } from "./presentation";

export default function AgendaPanel() {
  const [zone, setZone] = useState("UTC");
  const [civil, setCivil] = useState(() => civilToday("UTC"));
  const [rows, setRows] = useState<EntityRow<AppointmentState>[]>([]);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [accountTick, setAccountTick] = useState(0);
  const generation = useRef(0);
  const zoneGenRef = useRef(0);

  useEffect(() => {
    let active = true;
    const loadZone = () => {
      const request = ++zoneGenRef.current;
      void getBookingContext()
        .then((context) => {
          if (!active || request !== zoneGenRef.current) return;
          setZone(context.timeZone);
          setCivil(civilToday(context.timeZone));
        })
        .catch(() => { /* session not ready */ });
    };
    loadZone();
    const offAccount = subscribeAccountChanges(() => {
      generation.current += 1;
      setSelected(null);
      setRows([]);
      setTotal(0);
      setMessage("");
      setAccountTick((n) => n + 1);
      loadZone();
    });
    return () => {
      active = false;
      zoneGenRef.current += 1;
      offAccount();
    };
  }, []);

  async function load(day: string) {
    const request = ++generation.current;
    try {
      const page = await listAppointments({ ...dayRange(zone, day), shows: 500 });
      if (request !== generation.current) return;
      setRows(page.items);
      setTotal(page.total);
      setMessage("");
    } catch (error: unknown) {
      if (request === generation.current) setMessage(errorMessage(error));
    }
  }

  useEffect(() => { void load(civil); }, [zone, civil, accountTick]);
  useEffect(() => {
    const onChange = () => {
      void load(civil);
    };
    const offSync = subscribeSyncUpdates(onChange);
    const offOutbox = subscribeOutboxChanges(onChange);
    return () => {
      ++generation.current;
      offSync();
      offOutbox();
    };
  }, [zone, civil]);

  const today = civilToday(zone);
  const tomorrow = shiftCivil(zone, today, 1);

  return (
    <section aria-labelledby="agenda-heading" className="space-y-4">
      <h3 id="agenda-heading" className="section-heading">Agenda de citas</h3>
      <p className="small muted">
        Día civil según la zona de la cuenta ({zone}). Hoy y mañana se calculan con esa zona;
        un * marca citas provisionales, que no son aceptación remota.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setCivil(today)} disabled={civil === today}>Hoy</button>
        <button type="button" onClick={() => setCivil(tomorrow)} disabled={civil === tomorrow}>Mañana</button>
        <label className="flex items-center gap-2 small">
          Día
          <input type="date" value={civil} onChange={(e) => setCivil(e.target.value)} />
        </label>
        <span className="small muted">{total} cita(s) en el día.</span>
      </div>
      <p role="status">{message}</p>

      <ul className="dev-list">
        {rows.map((row) => {
          const state = visibleOf(row);
          if (!state) return null;
          return (
            <li key={state.appointmentId} className="dev-item space-y-1">
              <button type="button" className="text-left" onClick={() => setSelected(state.appointmentId)}>
                <strong>{state.startsAt.slice(11, 16)}–{state.endsAt.slice(11, 16)}</strong>{" "}
                {state.serviceName} · {state.professionalName} ·{" "}
                {statusLabel[state.status] ?? state.status}
                {row.provisional && <em> *</em>}
              </button>
              {selected === state.appointmentId && (
                <AppointmentDetail appointmentId={state.appointmentId} onChanged={setMessage} />
              )}
            </li>
          );
        })}
        {!rows.length && <li>Sin citas en este día.</li>}
      </ul>
    </section>
  );
}

function AppointmentDetail({
  appointmentId, onChanged,
}: {
  appointmentId: string;
  onChanged: (message: string) => void;
}) {
  const [row, setRow] = useState<EntityRow<AppointmentState> | null>(null);
  const [history, setHistory] = useState<HistoryView | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [detail, hist] = await Promise.all([
          getAppointment(appointmentId),
          getHistory(appointmentId),
        ]);
        if (!cancelled) { setRow(detail); setHistory(hist); }
      } catch (error: unknown) {
        if (!cancelled) onChanged(errorMessage(error));
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [appointmentId]);

  if (!row) return <p className="small">Cargando detalle…</p>;
  const state = visibleOf(row);

  return (
    <div className="dev-detail">
      {state && (
        <dl className="grid gap-2 sm:grid-cols-2 small">
          <div><dt className="muted">Paciente</dt><dd className="tabular">{state.patientId}</dd></div>
          <div><dt className="muted">Servicio</dt><dd>{state.serviceName} ({state.offeredDurationMinutes} min ofrecidos)</dd></div>
          <div><dt className="muted">Profesional</dt><dd>{state.professionalName}</dd></div>
          <div><dt className="muted">Lugar</dt>
            <dd>{state.locationName} · {state.locationAddress} · {state.locationCity}, {state.locationState}, {state.locationCountry} · {state.timeZone}</dd></div>
          <div><dt className="muted">Intervalo (UTC)</dt><dd className="tabular">{state.startsAt} – {state.endsAt}</dd></div>
          <div><dt className="muted">Responsable</dt>
            <dd className="tabular">{state.responsibleContactId ?? "—"}</dd></div>
          <div><dt className="muted">Confirmación del servidor</dt>
            <dd>{state.confirmedAt ? <code>{state.confirmedAt}</code> : "sin confirmar (nunca se presenta la hora local como confirmación)"}</dd></div>
        </dl>
      )}
      <AppointmentActions row={row} onChanged={onChanged} />

      <div className="space-y-1">
        <h4 className="text-strong">Historia aceptada (inmutable)</h4>
        {!history || !history.accepted.length ? (
          <p className="small muted">
            Sin historia aceptada descargada; no se presenta una historia local como si fuera aceptada.
          </p>
        ) : (
          <ol className="list-decimal pl-5 small">
            {history.accepted.map((entry) => (
              <li key={entry.version}>
                v{entry.version} · {entry.action} · {statusLabel[entry.status] ?? entry.status} ·{" "}
                <code>{entry.changedAt}</code>
                {entry.changeReason ? ` · “${entry.changeReason}”` : ""}
              </li>
            ))}
          </ol>
        )}
        {history && history.operations.length > 0 && (
          <p className="small muted">
            Operaciones locales pendientes de aceptación: {history.operations.length} (separadas de la historia aceptada).
          </p>
        )}
      </div>
    </div>
  );
}

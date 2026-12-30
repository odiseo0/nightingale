import { useEffect, useRef, useState } from "react";
import { useBlocker, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, CircleNotch } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import { useOptionalSessionAccess } from "../../app/SessionAccessContext";
import {
  getAppointment,
  getBookingContext,
  visibleOf,
  type AppointmentState,
  type BookingContext,
  type EntityRow,
} from "../../shared/api/appointments";
import { AGENDA_MESSAGE_KEY, AGENDA_STATE_KEY } from "./booking-helpers";
import { errorMessage, patientNameOf } from "./presentation";
import RescheduleForm from "./RescheduleForm";

/** R02 · Ruta propia de reprogramación (/cita/:appointmentId/reprogramar). */
export default function ReschedulePage() {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const navigate = useNavigate();
  const sessionAccess = useOptionalSessionAccess();
  const agendaStateKey = sessionAccess?.coreAccountId
    ? `${AGENDA_STATE_KEY}:${sessionAccess.coreAccountId}`
    : AGENDA_STATE_KEY;
  const [row, setRow] = useState<EntityRow<AppointmentState> | null>(null);
  const [context, setContext] = useState<BookingContext | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const dirtyRef = useRef(false);
  const savedRef = useRef(false);
  const blockerSafeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!appointmentId) return;
    let cancelled = false;
    Promise.all([getAppointment(appointmentId), getBookingContext()])
      .then(([detail, booking]) => {
        if (cancelled) return;
        setRow(detail);
        setContext(booking);
        setLoadState("ready");
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadState("error");
        setLoadError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [appointmentId]);

  const blocker = useBlocker(() => dirtyRef.current && !savedRef.current);

  useEffect(() => {
    if (!dirty || savedRef.current) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  if (!appointmentId) {
    return (
      <div className="state-block" role="alert">
        <p>El identificador de cita no es válido.</p>
        <button type="button" className="btn" onClick={() => navigate("/agenda")}>
          Volver a la agenda
        </button>
      </div>
    );
  }

  if (loadState === "loading") {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Preparando la reprogramación…</p>
      </div>
    );
  }

  if (loadState === "error") {
    return (
      <div className="state-block" role="alert">
        <p>No se pudo leer la cita para reprogramar.</p>
        <p className="muted">{loadError}</p>
        <button type="button" className="btn" onClick={() => navigate(`/cita/${appointmentId}`)}>
          Volver al detalle
        </button>
      </div>
    );
  }

  const state = row ? visibleOf(row) : null;
  if (!row || !state) {
    return (
      <div className="state-block" role="alert">
        <p>La cita no está disponible en los datos locales.</p>
        <button type="button" className="btn" onClick={() => navigate("/agenda")}>
          Volver a la agenda
        </button>
      </div>
    );
  }

  const zone = context?.timeZone ?? state.timeZone ?? "UTC";
  const canReschedule = state.status === "scheduled" || state.status === "confirmed";
  const patientName = patientNameOf(context, state.patientId);

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-heading">Reprogramar cita</h1>
          <p className="muted">
            {patientName} · {state.serviceName} · {state.professionalName}
          </p>
        </div>
        <button type="button" className="btn" onClick={() => navigate(`/cita/${appointmentId}`)}>
          <ArrowLeft size={16} aria-hidden="true" />
          Volver al detalle
        </button>
      </div>

      {!canReschedule ? (
        <div className="notice" role="alert">
          <p>
            Esta cita está{" "}
            {state.status === "cancelled"
              ? "cancelada"
              : state.status === "completed"
                ? "atendida"
                : "marcada como ausencia"}
            ; no admite reprogramación.
          </p>
        </div>
      ) : (
        <section className="panel">
          <RescheduleForm
            row={row}
            zone={zone}
            patientName={patientName}
            onDirtyChange={(next) => {
              dirtyRef.current = next;
              setDirty(next);
            }}
            onCancel={() => navigate(`/cita/${appointmentId}`)}
            onSaved={(newCivil, newAppointmentId) => {
              savedRef.current = true;
              const targetId = newAppointmentId ?? state.appointmentId;
              try {
                const raw = sessionStorage.getItem(agendaStateKey);
                const stored = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
                sessionStorage.setItem(
                  agendaStateKey,
                  JSON.stringify({ ...stored, civil: newCivil, selectedId: targetId }),
                );
                sessionStorage.setItem(AGENDA_MESSAGE_KEY, "Reprogramación guardada.");
              } catch {
                /* opcional */
              }
              navigate(`/cita/${targetId}`);
            }}
          />
        </section>
      )}

      <Modal
        open={blocker.state === "blocked"}
        onClose={() => blocker.reset?.()}
        alert
        initialFocusRef={blockerSafeBtnRef}
        labelledBy="descartar-reprog"
      >
        <h2 id="descartar-reprog">Cambios sin guardar</h2>
        <p className="muted">
          Si sales ahora, el nuevo horario elegido no se guardará.
        </p>
        <div className="form-actions">
          <button ref={blockerSafeBtnRef} type="button" className="btn btn--primary" onClick={() => blocker.reset?.()}>
            Seguir editando
          </button>
          <button type="button" className="btn" onClick={() => blocker.proceed?.()}>
            Descartar y salir
          </button>
        </div>
      </Modal>
    </>
  );
}

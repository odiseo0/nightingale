import { useRef, useState } from "react";
import { CircleNotch } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  discardAppointmentConflict,
  type AppointmentState,
  type EntityRow,
} from "../../shared/api/appointments";
import { formatDateFull, formatTime, formatTimeEnd, mutationErrorMessage } from "./presentation";

interface Props {
  open: boolean;
  onClose: () => void;
  row: EntityRow<AppointmentState> | null;
  patientName: string;
  zone: string;
  onKeptAccepted: (message: string, discardedDraft?: boolean) => void;
  onChooseAnotherTime: () => void;
}

/** T15: comparación entre horario vigente aceptado y propuesta local con recuperación nativa. */
export default function ConflictReviewModal({
  open,
  onClose,
  row,
  patientName,
  zone,
  onKeptAccepted,
  onChooseAnotherTime,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  const accepted = row?.accepted?.state ?? null;
  const proposed = row?.provisional?.state ?? null;
  const appointmentId = accepted?.appointmentId ?? proposed?.appointmentId ?? null;
  const serviceName = accepted?.serviceName ?? proposed?.serviceName ?? "Cita";
  const effectiveZone = accepted?.timeZone ?? proposed?.timeZone ?? zone;

  async function keepAccepted() {
    if (!appointmentId || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await discardAppointmentConflict(appointmentId);
      const discardedDraft = result.restoredAcceptedVersion === null;
      onKeptAccepted(
        discardedDraft
          ? "Se descartó la propuesta local pendiente."
          : "Se conservó el horario vigente en este equipo.",
        discardedDraft,
      );
    } catch (err: unknown) {
      setError(mutationErrorMessage(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (busy) return;
        setError(null);
        onClose();
      }}
      title="Revisar horario"
      maxWidth={520}
    >
      {row && (
        <div className="od-stack">
          <p>
            {patientName} · {serviceName}
          </p>

          <div className="conflict-compare">
            <div>
              <strong>Horario vigente</strong>
              {accepted ? (
                <>
                  <span className="tabular">
                    {formatDateFull(effectiveZone, accepted.startsAt)} ·{" "}
                    {formatTime(effectiveZone, accepted.startsAt)}–
                    {formatTimeEnd(effectiveZone, accepted.endsAt)}
                  </span>
                  <small className="muted">La cita sigue en este horario.</small>
                </>
              ) : (
                <small className="muted">Sin horario aceptado previo en este equipo.</small>
              )}
            </div>

            <div>
              <strong>Propuesta</strong>
              {proposed ? (
                <>
                  <span className="tabular">
                    {formatDateFull(effectiveZone, proposed.startsAt)} ·{" "}
                    {formatTime(effectiveZone, proposed.startsAt)}–
                    {formatTimeEnd(effectiveZone, proposed.endsAt)}
                  </span>
                  <small className="muted">El intervalo requiere revisión.</small>
                </>
              ) : (
                <small className="muted">Sin propuesta provisional activa.</small>
              )}
            </div>
          </div>

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}

          <div className="form-actions">
            {appointmentId && (
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => void keepAccepted()}
              >
                {busy ? (
                  <>
                    <CircleNotch size={16} className="spin" aria-hidden="true" />
                    {accepted ? "Conservando…" : "Descartando…"}
                  </>
                ) : accepted ? (
                  "Conservar horario vigente"
                ) : (
                  "Descartar propuesta local"
                )}
              </button>
            )}
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy}
              onClick={onChooseAnotherTime}
            >
              Elegir otro horario
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

import { useEffect, useRef, useState } from "react";
import { CircleNotch, DotsThree } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  cancelAppointment,
  completeAppointment,
  confirmAppointment,
  markNoShow,
  startAppointmentConsultation,
  visibleOf,
  type AppointmentState,
  type EntityRow,
} from "../../shared/api/appointments";
import { computeAppointmentActions } from "./appointment-helpers";
import {
  baseOf,
  formatDateFull,
  formatTime,
  formatTimeEnd,
  mutationErrorMessage,
} from "./presentation";

interface Props {
  row: EntityRow<AppointmentState>;
  zone: string;
  noShowGraceMinutes: number;
  patientLabel: string;
  canReadEncounters: boolean;
  canWriteEncounters: boolean;
  hasLinkedEncounter: boolean;
  onReschedule: () => void;
  onBookFollowUp?: () => void;
  onOpenClinical: (mode: "view" | "record") => void;
  onMutated: (message: string) => void;
  onError: (message: string) => void;
}

type DialogKind = "cancel" | "no_show" | null;

/** Acciones de ciclo de vida (Open Design + comandos versionados de Rust). */
export default function LifecycleActions({
  row,
  zone,
  noShowGraceMinutes,
  patientLabel,
  canReadEncounters,
  canWriteEncounters,
  hasLinkedEncounter,
  onReschedule,
  onBookFollowUp,
  onOpenClinical,
  onMutated,
  onError,
}: Props) {
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [reason, setReason] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const busyRef = useRef(false);
  const menuWrapRef = useRef<HTMLDivElement>(null);
  const safeCancelBtnRef = useRef<HTMLButtonElement>(null);

  const state = visibleOf(row);

  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (menuWrapRef.current && !menuWrapRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        const openDialog = document.querySelector("dialog[open]");
        if (openDialog && !menuWrapRef.current?.closest("dialog[open]")) return;
        event.preventDefault();
        event.stopPropagation();
        setMenuOpen(false);
      }
    }
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [menuOpen]);

  if (!state) return null;

  const actions = computeAppointmentActions({
    status: state.status,
    arrivalStatus: state.arrivalStatus,
    startsAt: state.startsAt,
    noShowGraceMinutes,
    nowMs: Date.now(),
    canReadEncounters,
    canWriteEncounters,
    hasLinkedEncounter,
  });

  const showFollowUp = state.status === "completed" && Boolean(onBookFollowUp);
  const overflowActions = actions.secondaryActions.filter(
    (item) => item === "no_show" || item === "cancel",
  );

  if (
    overflowActions.length === 0 &&
    !actions.canReschedule &&
    !actions.canAttend &&
    actions.clinicalAction === null &&
    actions.primaryAdmin === null &&
    !showFollowUp
  ) {
    return null;
  }

  const base = baseOf(row);
  const busy = busyAction !== null;

  async function run(action: string, work: () => Promise<unknown>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyAction(action);
    setMenuOpen(false);
    try {
      await work();
      setDialog(null);
      setReason("");
      onMutated("Cita guardada.");
    } catch (error: unknown) {
      onError(mutationErrorMessage(error));
    } finally {
      busyRef.current = false;
      setBusyAction(null);
    }
  }

  const timeRangeLabel = `${formatTime(zone, state.startsAt)} – ${formatTimeEnd(zone, state.endsAt)}`;
  const dateLabel = formatDateFull(zone, state.startsAt);

  return (
    <>
      <div className="appointment-detail-actions">
        {overflowActions.length > 0 && (
          <div className="action-menu-wrap" ref={menuWrapRef}>
            <button
              type="button"
              className="btn btn--subtle"
              disabled={busy}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              <DotsThree size={18} aria-hidden="true" />
              Más acciones
            </button>
            {menuOpen && (
              <div className="action-menu" role="menu" aria-label="Más acciones para la cita">
                {overflowActions.includes("no_show") && (
                  <button
                    type="button"
                    role="menuitem"
                    className="action-menu-option"
                    disabled={busy}
                    onClick={() => {
                      setMenuOpen(false);
                      setDialog("no_show");
                    }}
                  >
                    Marcar como inasistencia
                  </button>
                )}
                {overflowActions.includes("cancel") && (
                  <button
                    type="button"
                    role="menuitem"
                    className="action-menu-option danger"
                    disabled={busy}
                    onClick={() => {
                      setMenuOpen(false);
                      setDialog("cancel");
                    }}
                  >
                    Cancelar cita
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {actions.canReschedule && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={onReschedule}
          >
            Reprogramar
          </button>
        )}

        {actions.clinicalAction && (
          <button
            type="button"
            className={`btn${actions.primaryAdmin || showFollowUp ? "" : " btn--primary"}`}
            disabled={busy}
            onClick={() => onOpenClinical(actions.clinicalAction!)}
          >
            {actions.clinicalAction === "view" ? "Ver atención clínica" : "Registrar atención"}
          </button>
        )}

        {showFollowUp && (
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy}
            onClick={onBookFollowUp}
          >
            Agendar seguimiento
          </button>
        )}

        {actions.primaryAdmin === "start_consultation" && (
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy}
            onClick={() =>
              void run("start_consultation", () =>
                startAppointmentConsultation(state.appointmentId, base),
              )
            }
          >
            {busyAction === "start_consultation" ? (
              <>
                <CircleNotch size={16} className="spin" aria-hidden="true" />
                Iniciando…
              </>
            ) : (
              "Iniciar consulta"
            )}
          </button>
        )}

        {actions.primaryAdmin === "confirm" && (
          <button
            type="button"
            className="btn btn--primary"
            disabled={busy}
            onClick={() =>
              void run("confirm", () => confirmAppointment(state.appointmentId, base))
            }
          >
            {busyAction === "confirm" ? (
              <>
                <CircleNotch size={16} className="spin" aria-hidden="true" />
                Confirmando…
              </>
            ) : (
              "Confirmar cita"
            )}
          </button>
        )}

        {actions.canAttend && actions.primaryAdmin !== "start_consultation" && (
          <button
            type="button"
            className={actions.primaryAdmin === "attend" ? "btn btn--primary" : "btn"}
            disabled={busy}
            onClick={() =>
              void run("attend", () =>
                completeAppointment({ appointmentId: state.appointmentId, base }),
              )
            }
          >
            {busyAction === "attend" ? (
              <>
                <CircleNotch size={16} className="spin" aria-hidden="true" />
                Guardando…
              </>
            ) : (
              "Marcar como atendida"
            )}
          </button>
        )}
      </div>

      <Modal
        open={dialog !== null}
        onClose={() => {
          if (busy) return;
          setDialog(null);
          setReason("");
        }}
        alert
        title={dialog === "cancel" ? "¿Cancelar esta cita?" : "¿Registrar inasistencia?"}
        initialFocusRef={safeCancelBtnRef}
        maxWidth={480}
      >
        {dialog && (
          <div className="od-stack">
            <p>
              <strong>{patientLabel}</strong> · {dateLabel}, <span className="tabular">{timeRangeLabel}</span>
            </p>
            <p className="muted">
              {dialog === "cancel"
                ? "La cita quedará en el historial y el horario volverá a estar disponible."
                : "La cita quedará como «Ausencia» en el historial. El horario seguirá ocupado."}
            </p>

            <label className="field-label" htmlFor="lifecycle-reason">
              <span>Motivo (opcional)</span>
              <input
                id="lifecycle-reason"
                type="text"
                className="input-text"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>

            <div className="form-actions">
              <button
                ref={safeCancelBtnRef}
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => {
                  setDialog(null);
                  setReason("");
                }}
              >
                {dialog === "cancel" ? "Conservar cita" : "Volver a la cita"}
              </button>
              <button
                type="button"
                className={dialog === "cancel" ? "btn btn--danger" : "btn btn--primary"}
                disabled={busy}
                onClick={() => {
                  const trimmed = reason.trim();
                  const withReason = trimmed ? { changeReason: trimmed } : {};
                  if (dialog === "cancel") {
                    void run("cancel", () =>
                      cancelAppointment({ appointmentId: state.appointmentId, base, ...withReason }),
                    );
                  } else {
                    void run("no_show", () =>
                      markNoShow({ appointmentId: state.appointmentId, base, ...withReason }),
                    );
                  }
                }}
              >
                {busy ? (
                  <>
                    <CircleNotch size={16} className="spin" aria-hidden="true" />
                    Guardando…
                  </>
                ) : dialog === "cancel" ? (
                  "Cancelar cita"
                ) : (
                  "Registrar inasistencia"
                )}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

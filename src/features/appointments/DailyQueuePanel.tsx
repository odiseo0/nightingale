import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  CheckCircle,
  Clock,
  Receipt,
  Stethoscope,
  UserCheck,
} from "@phosphor-icons/react";
import {
  checkInAppointment,
  checkOutAppointment,
  startAppointmentConsultation,
  type AppointmentState,
  type BookingContext,
  type EntityRow,
} from "../../shared/api/appointments";
import type { ChargeView, LocalChargeDraftView } from "../../shared/api/billing";
import { syncNow } from "../../shared/api/identity";
import {
  buildDailyQueue,
  formatWaitMinutes,
  resolveConfirmationChip,
  resolveQueueBillingStatus,
  type PassiveConfirmationEntry,
  type QueueFilter,
} from "./daily-queue-helpers";
import {
  arrivalBadgeTone,
  arrivalStatusLabel,
  baseOf,
  formatTime,
  mutationErrorMessage,
  patientNameOf,
} from "./presentation";
import { needsReviewOf } from "./schedule-view";

interface DailyQueuePanelProps {
  rows: EntityRow<AppointmentState>[];
  context: BookingContext | null;
  zone: string;
  showProfessional: boolean;
  /** True solo si el usuario tiene permiso clínico `encounters === "read_write"`. */
  canAttendClinical: boolean;
  /** True solo si `billing_read === granted` (D25). */
  billingRead: boolean;
  charges: ChargeView[];
  drafts: LocalChargeDraftView[];
  /** Gancho pasivo D46 opcional para confirmaciones externas de mensajería. */
  externalConfirmations?: ReadonlyMap<string, PassiveConfirmationEntry>;
  onOpenAppointment: (appointmentId: string) => void;
  onNavigateToConsultation: (state: AppointmentState) => void;
  onMutated: (message: string) => void;
}

const FILTER_OPTIONS: ReadonlyArray<{ id: QueueFilter; label: string }> = [
  { id: "all", label: "Todas" },
  { id: "waiting", label: "En espera" },
  { id: "in_consultation", label: "En consulta" },
  { id: "not_arrived", label: "Por llegar" },
  { id: "checked_out", label: "Finalizadas" },
];

function ArrivalIcon({ status }: { status: AppointmentState["arrivalStatus"] }) {
  switch (status) {
    case "waiting":
      return <Clock size={14} aria-hidden="true" />;
    case "in_consultation":
      return <Stethoscope size={14} aria-hidden="true" />;
    case "checked_out":
      return <CheckCircle size={14} aria-hidden="true" />;
    default:
      return <UserCheck size={14} aria-hidden="true" />;
  }
}

/**
 * Cola del día / Sala de espera (Ola 2 · T11).
 * Aislada estrictamente de datos clínicos y protegida por `billingRead` (D25).
 */
export default function DailyQueuePanel({
  rows,
  context,
  zone,
  showProfessional,
  canAttendClinical,
  billingRead,
  charges,
  drafts,
  externalConfirmations,
  onOpenAppointment,
  onNavigateToConsultation,
  onMutated,
}: DailyQueuePanelProps) {
  const headingId = useId();
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set());
  const [actionError, setActionError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const busyIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const summary = useMemo(
    () => buildDailyQueue(rows, nowMs, filter),
    [rows, nowMs, filter],
  );

  if (summary.counts.total === 0) {
    return null;
  }

  async function runQueueAction(
    appointmentId: string,
    work: () => Promise<unknown>,
    message: string,
    afterSuccess?: () => void,
  ) {
    if (busyIdsRef.current.has(appointmentId)) return;
    busyIdsRef.current.add(appointmentId);
    setBusyIds(new Set(busyIdsRef.current));
    setActionError(null);
    try {
      await work();
      setNowMs(Date.now());
      setAnnouncement(message);
      onMutated(message);
      void syncNow().catch(() => {
        /* sincronización de fondo silenciosa */
      });
      afterSuccess?.();
    } catch (error: unknown) {
      setActionError(mutationErrorMessage(error));
    } finally {
      busyIdsRef.current.delete(appointmentId);
      setBusyIds(new Set(busyIdsRef.current));
    }
  }

  function startAndAttend(
    state: AppointmentState,
    base: ReturnType<typeof baseOf>,
    patientName: string,
  ) {
    void runQueueAction(
      state.appointmentId,
      () => startAppointmentConsultation(state.appointmentId, base),
      `Consulta iniciada para ${patientName}.`,
      () => onNavigateToConsultation(state),
    );
  }

  return (
    <section className="daily-queue" aria-labelledby={headingId}>
      <div className="daily-queue__header">
        <div className="daily-queue__title-group">
          <h2 id={headingId} className="daily-queue__title">
            Cola del día
          </h2>
          <p className="daily-queue__metrics small muted" aria-live="polite">
            <span className="tabular">{summary.counts.waiting}</span> en espera ·{" "}
            <span className="tabular">{summary.counts.inConsultation}</span> en consulta ·{" "}
            <span className="tabular">{summary.counts.checkedOut}</span> finalizadas
          </p>
        </div>

        <div className="daily-queue__filters" role="group" aria-label="Filtrar cola del día">
          {FILTER_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              className="daily-queue__filter"
              aria-pressed={filter === option.id}
              onClick={() => setFilter(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>

      {actionError && (
        <p className="daily-queue__error small" role="alert">
          {actionError}
        </p>
      )}

      {summary.items.length === 0 ? (
        <p className="daily-queue__empty small muted">
          No hay pacientes en este estado por ahora.
        </p>
      ) : (
        <ol
          className="daily-queue__list"
          role="list"
          aria-label="Cola del día y sala de espera"
        >
          {summary.items.map(({ row, state, isSoloCompleted, waitingMinutes, consultationMinutes }) => {
            const patientName = patientNameOf(context, state.patientId);
            const isBusy = busyIds.has(state.appointmentId);
            const reviewRequired = needsReviewOf(row);
            const confirmation = resolveConfirmationChip(state, externalConfirmations);
            const billing = resolveQueueBillingStatus({
              appointment: state,
              billingRead,
              charges,
              drafts,
            });
            const waitText = formatWaitMinutes(waitingMinutes);
            const consultText = formatWaitMinutes(consultationMinutes);
            const base = baseOf(row);

            return (
              <li key={state.appointmentId} className="daily-queue__row">
                <div className="daily-queue__time tabular">
                  <time dateTime={state.startsAt}>{formatTime(zone, state.startsAt)}</time>
                </div>

                <div className="daily-queue__patient">
                  <button
                    type="button"
                    className="daily-queue__patient-btn"
                    onClick={() => onOpenAppointment(state.appointmentId)}
                  >
                    {patientName}
                  </button>
                  <p className="daily-queue__meta small muted">
                    <span>{state.serviceName}</span>
                    {showProfessional && <span> · {state.professionalName}</span>}
                  </p>
                </div>

                <div className="daily-queue__statuses">
                  {isSoloCompleted ? (
                    <span className="badge" data-tone="green">
                      <CheckCircle size={14} aria-hidden="true" />
                      Atendida
                    </span>
                  ) : (
                    <span
                      className="badge"
                      data-tone={arrivalBadgeTone(state.arrivalStatus)}
                    >
                      <ArrivalIcon status={state.arrivalStatus} />
                      {arrivalStatusLabel[state.arrivalStatus] ?? state.arrivalStatus}
                    </span>
                  )}

                  {state.arrivalStatus === "waiting" && waitText && (
                    <span className="daily-queue__wait small tabular">
                      {waitText} en espera
                    </span>
                  )}

                  {state.arrivalStatus === "in_consultation" && consultText && (
                    <span className="daily-queue__elapsed small tabular">
                      {consultText}
                    </span>
                  )}

                  {/* Gancho pasivo D46: no bloquea ni depende de mensajería. */}
                  <span
                    className="badge daily-queue__d46"
                    data-tone={confirmation.status === "confirmed" ? "green" : "neutral"}
                    data-d46-confirmation={confirmation.status}
                    data-d46-channel={confirmation.channelHint ?? undefined}
                  >
                    {confirmation.label}
                    {confirmation.channelHint ? ` · ${confirmation.channelHint}` : ""}
                  </span>

                  {reviewRequired && (
                    <span className="badge" data-tone="amber">
                      Cambio pendiente
                    </span>
                  )}

                  {billing && (
                    <span className="badge" data-tone={billing.tone}>
                      <Receipt size={14} aria-hidden="true" />
                      {billing.label}
                    </span>
                  )}
                </div>

                <div className="daily-queue__actions">
                  {reviewRequired ? (
                    <button
                      type="button"
                      className="btn daily-queue__action"
                      onClick={() => onOpenAppointment(state.appointmentId)}
                    >
                      Revisar horario
                      <span className="sr-only"> — {patientName}</span>
                    </button>
                  ) : (
                    <>
                      {state.arrivalStatus === "not_arrived" && state.status !== "completed" && (
                        <>
                          <button
                            type="button"
                            className="btn daily-queue__action"
                            disabled={isBusy}
                            onClick={() =>
                              void runQueueAction(
                                state.appointmentId,
                                () => checkInAppointment(state.appointmentId, base),
                                `Llegada registrada para ${patientName}.`,
                              )
                            }
                          >
                            Registrar llegada
                            <span className="sr-only"> — {patientName}</span>
                          </button>
                          {canAttendClinical && (
                            <button
                              type="button"
                              className="btn daily-queue__action"
                              disabled={isBusy}
                              onClick={() => startAndAttend(state, base, patientName)}
                            >
                              Atender
                              <span className="sr-only"> — {patientName}</span>
                            </button>
                          )}
                        </>
                      )}

                      {state.arrivalStatus === "waiting" && (
                        canAttendClinical ? (
                          <button
                            type="button"
                            className="btn daily-queue__action"
                            disabled={isBusy}
                            onClick={() => startAndAttend(state, base, patientName)}
                          >
                            Atender
                            <span className="sr-only"> — {patientName}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn daily-queue__action"
                            disabled={isBusy}
                            onClick={() =>
                              void runQueueAction(
                                state.appointmentId,
                                () => startAppointmentConsultation(state.appointmentId, base),
                                `Paciente en consulta: ${patientName}.`,
                              )
                            }
                          >
                            Pasar a consulta
                            <span className="sr-only"> — {patientName}</span>
                          </button>
                        )
                      )}

                      {state.arrivalStatus === "in_consultation" && (
                        <>
                          <button
                            type="button"
                            className="btn daily-queue__action"
                            disabled={isBusy}
                            onClick={() =>
                              void runQueueAction(
                                state.appointmentId,
                                () => checkOutAppointment(state.appointmentId, base),
                                `Salida registrada para ${patientName}.`,
                              )
                            }
                          >
                            Finalizar y avisar a recepción
                            <span className="sr-only"> — {patientName}</span>
                          </button>
                          {canAttendClinical && (
                            <button
                              type="button"
                              className="btn btn--subtle daily-queue__action"
                              disabled={isBusy}
                              onClick={() => onNavigateToConsultation(state)}
                            >
                              Abrir consulta
                              <span className="sr-only"> — {patientName}</span>
                            </button>
                          )}
                        </>
                      )}
                    </>
                  )}

                  {billing && (
                    <Link className="btn btn--subtle daily-queue__action" to="/facturacion">
                      <Receipt size={14} aria-hidden="true" />
                      {billing.kind === "ready" ? "Ir a cobro" : "Ver cobro"}
                      <span className="sr-only"> — {patientName}</span>
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

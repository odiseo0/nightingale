import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Eye } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  checkAccountOperationResult,
  updateAccountPolicy,
  type AccountCommandError,
  type AccountView,
} from "../../shared/api/account";
import { listAppointments, type AppointmentState } from "../../shared/api/appointments";
import { showToast } from "../../shared/ui/toast";
import { formatTime } from "../appointments/presentation";
import { clinicalErrorMessage } from "../clinical/presentation";

interface Props {
  account: AccountView;
  canManage: boolean;
  onRefresh: () => Promise<void>;
  onDirtyChange?: (dirty: boolean) => void;
}

/** T20/T40 · Política compartida de recordatorios y vista previa administrativa sin envío. */
export default function AccountCommunicationsSection({
  account,
  canManage,
  onRefresh,
  onDirtyChange,
}: Props) {
  const [remindersEnabled, setRemindersEnabled] = useState(account.policy.remindersEnabled);
  const [includeLink, setIncludeLink] = useState(
    account.policy.reminderIncludeAppointmentLink,
  );
  const [saving, setSaving] = useState(false);
  const [checkingOp, setCheckingOp] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [sampleVisit, setSampleVisit] = useState<AppointmentState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingOperationId, setPendingOperationId] = useState<string | null>(null);
  const prevAccountIdRef = useRef<string>(account.accountId);

  const dirty =
    remindersEnabled !== account.policy.remindersEnabled ||
    (remindersEnabled && includeLink) !== account.policy.reminderIncludeAppointmentLink;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  useEffect(() => {
    if (prevAccountIdRef.current !== account.accountId) {
      prevAccountIdRef.current = account.accountId;
      setRemindersEnabled(account.policy.remindersEnabled);
      setIncludeLink(account.policy.reminderIncludeAppointmentLink);
      setError(null);
      setPendingOperationId(null);
      setSampleVisit(null);
      setPreviewOpen(false);
      return;
    }
    if (!dirtyRef.current) {
      setRemindersEnabled(account.policy.remindersEnabled);
      setIncludeLink(account.policy.reminderIncludeAppointmentLink);
    }
  }, [
    account.accountId,
    account.policy.remindersEnabled,
    account.policy.reminderIncludeAppointmentLink,
  ]);

  const loadSampleVisit = useCallback(async () => {
    try {
      const appts = await listAppointments({
        from: new Date().toISOString(),
        until: "2100-01-01T00:00:00Z",
        page: 1,
        shows: 20,
      });
      const firstOpen =
        appts.items
          .map((r) => r.provisional?.state ?? r.accepted?.state ?? null)
          .find(
            (a): a is AppointmentState =>
              a !== null &&
              a.status !== "cancelled" &&
              a.status !== "completed" &&
              a.status !== "no_show",
          ) ?? null;
      setSampleVisit(firstOpen);
    } catch {
      setSampleVisit(null);
    }
  }, []);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => () => {
    onDirtyChange?.(false);
  }, [onDirtyChange]);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || saving || !dirty) return;
    setSaving(true);
    setError(null);
    setPendingOperationId(null);
    try {
      const effectiveLink = remindersEnabled && includeLink;
      const result = await updateAccountPolicy({
        expectedVersion: account.version,
        remindersEnabled,
        reminderIncludeAppointmentLink: effectiveLink,
      });
      if (result.status === "accepted") {
        showToast("Preferencias de comunicación guardadas.", { tone: "success" });
        await onRefresh();
      } else {
        setError(
          result.status === "conflict"
            ? "La configuración cambió en otro dispositivo. Recarga antes de volver a guardar."
            : "Nightingale API rechazó el cambio de política.",
        );
      }
    } catch (err: unknown) {
      setPendingOperationId((err as AccountCommandError | null)?.operationId ?? null);
      setError(clinicalErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleCheckOperation() {
    if (!pendingOperationId || checkingOp) return;
    setCheckingOp(true);
    setError(null);
    try {
      const result = await checkAccountOperationResult(pendingOperationId);
      setPendingOperationId(null);
      if (result.status === "accepted") {
        showToast("El cambio pendiente ya fue aceptado por Nightingale API.", {
          tone: "success",
        });
        await onRefresh();
      } else {
        setError(`La operación terminó con estado: ${result.status}.`);
      }
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      setCheckingOp(false);
    }
  }

  return (
    <section
      id="comunicaciones"
      className="settings-panel"
      aria-labelledby="account-comm-title"
    >
      <div className="settings-block-head">
        <div className="settings-block-head-copy">
          <h2 id="account-comm-title">Recordatorios y comunicaciones</h2>
          <p>
            Política compartida de recordatorios administrativos. Abrir la vista previa nunca envía un mensaje y los datos clínicos permanecen excluidos.
          </p>
        </div>
        {remindersEnabled && (
          <button
            type="button"
            className="btn small-button"
            onClick={() => {
              void loadSampleVisit();
              setPreviewOpen(true);
            }}
          >
            <Eye size={14} aria-hidden="true" />
            Ver ejemplo
          </button>
        )}
      </div>

      {error && (
        <div className="notice notice--danger" role="alert">
          <p>{error}</p>
          {pendingOperationId && (
            <button
              type="button"
              className="btn small-button"
              disabled={checkingOp}
              onClick={() => void handleCheckOperation()}
            >
              {checkingOp ? "Comprobando..." : "Comprobar resultado"}
            </button>
          )}
        </div>
      )}

      <form className="settings-form" onSubmit={(e) => void handleSave(e)}>
        <div className="settings-switch-grid">
          <label className="settings-switch-row" htmlFor="comm-reminders-enabled">
            <span>Enviar recordatorios administrativos de cita</span>
            <input
              id="comm-reminders-enabled"
              name="remindersEnabled"
              type="checkbox"
              role="switch"
              className="ng-switch"
              checked={remindersEnabled}
              aria-checked={remindersEnabled}
              disabled={!canManage || saving}
              onChange={(e) => {
                const next = e.target.checked;
                setRemindersEnabled(next);
                if (!next) setIncludeLink(false);
              }}
            />
          </label>
          <label className="settings-switch-row" htmlFor="comm-include-link">
            <span>Incluir enlace personal a la cita</span>
            <input
              id="comm-include-link"
              name="reminderIncludeAppointmentLink"
              type="checkbox"
              role="switch"
              className="ng-switch"
              checked={remindersEnabled && includeLink}
              aria-checked={remindersEnabled && includeLink}
              disabled={!canManage || !remindersEnabled || saving}
              onChange={(e) => setIncludeLink(e.target.checked)}
            />
          </label>
        </div>

        <div className="settings-form-footer">
          {!canManage ? (
            <p className="muted">Solo el propietario puede modificar estas preferencias.</p>
          ) : dirty ? (
            <p className="muted">Cambios pendientes en recordatorios.</p>
          ) : (
            <p className="muted">Requiere conexión para actualizar la política compartida.</p>
          )}
          <div className="group">
            {dirty && canManage && (
              <button
                type="button"
                className="btn"
                disabled={saving}
                onClick={() => {
                  setRemindersEnabled(account.policy.remindersEnabled);
                  setIncludeLink(account.policy.reminderIncludeAppointmentLink);
                  setError(null);
                }}
              >
                Descartar
              </button>
            )}
            <button
              type="submit"
              className="btn btn--primary"
              disabled={!canManage || saving || !dirty}
            >
              {saving ? "Guardando..." : "Guardar recordatorios"}
            </button>
          </div>
        </div>
      </form>

      <Modal
        open={previewOpen}
        title="Ejemplo de recordatorio"
        onClose={() => setPreviewOpen(false)}
        maxWidth={520}
      >
        <p className="muted">
          Vista previa local de configuración. No se envía ningún aviso al abrir este diálogo.
        </p>
        {sampleVisit ? (
          <section className="pediatric-summary">
            <h3>Recordatorio de cita</h3>
            <p>
              <strong>{account.displayName}</strong> · {sampleVisit.serviceName}
            </p>
            <p className="tabular-nums">
              {new Intl.DateTimeFormat("es-VE", {
                timeZone: account.timeZone,
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
              }).format(new Date(sampleVisit.startsAt))}{" "}
              · {formatTime(account.timeZone, sampleVisit.startsAt)} –{" "}
              {formatTime(account.timeZone, sampleVisit.endsAt)}
            </p>
            {remindersEnabled && includeLink && (
              <p className="muted">
                Se incluye un enlace personal limitado a esta cita.
              </p>
            )}
          </section>
        ) : (
          <p className="muted">No hay citas próximas activas para mostrar un ejemplo.</p>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => setPreviewOpen(false)}
          >
            Cerrar
          </button>
        </div>
      </Modal>
    </section>
  );
}

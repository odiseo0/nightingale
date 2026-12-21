import { FormEvent, useCallback, useEffect, useState } from "react";
import { Eye } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  checkAccountOperationResult,
  getAccountView,
  updateAccountPolicy,
  type AccountCommandError,
  type AccountScreen,
} from "../../shared/api/account";
import { listAppointments, type AppointmentState } from "../../shared/api/appointments";
import { formatTime } from "../appointments/presentation";
import { clinicalErrorMessage } from "../clinical/presentation";
import NoActiveAccountState, { isNoActiveAccountError } from "./NoActiveAccountState";

/** T40 · Comunicaciones: política compartida de recordatorios, vista previa administrativa sin envío y comprobación sin repetir. */
export default function CommunicationsSettingsPage() {
  const [screen, setScreen] = useState<AccountScreen | null>(null);
  const [sampleVisit, setSampleVisit] = useState<AppointmentState | null>(null);
  const [loading, setLoading] = useState(true);
  const [noSession, setNoSession] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checkingOp, setCheckingOp] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingOperationId, setPendingOperationId] = useState<string | null>(null);

  const [remindersEnabled, setRemindersEnabled] = useState(true);
  const [includeLink, setIncludeLink] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setNoSession(false);
    try {
      const todayIso = new Date().toISOString();
      const [acc, appts] = await Promise.all([
        getAccountView(),
        listAppointments({
          from: todayIso,
          until: "2100-01-01T00:00:00Z",
          page: 1,
          shows: 20,
        }).catch(() => ({ items: [] })),
      ]);
      setScreen(acc);
      if (acc.account) {
        setRemindersEnabled(acc.account.policy.remindersEnabled);
        setIncludeLink(acc.account.policy.reminderIncludeAppointmentLink);
      }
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
    } catch (err: unknown) {
      if (isNoActiveAccountError(err)) {
        setNoSession(true);
      } else {
        setError(clinicalErrorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const account = screen?.account ?? null;
  const canManage = screen?.canManage ?? false;
  const zone = account?.timeZone ?? "UTC";

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!account || !canManage || saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    setPendingOperationId(null);
    try {
      const effectiveLink = remindersEnabled && includeLink;
      const result = await updateAccountPolicy({
        expectedVersion: account.version,
        remindersEnabled,
        reminderIncludeAppointmentLink: effectiveLink,
      });
      if (result.status === "accepted") {
        setNotice("Preferencias de comunicación guardadas en Nightingale API.");
        await load();
      } else {
        setError(
          result.status === "conflict"
            ? "La configuración cambió en otro dispositivo. Recarga antes de volver a guardar."
            : "Nightingale API rechazó el cambio de política.",
        );
      }
    } catch (err: unknown) {
      const opId = (err as AccountCommandError | null)?.operationId ?? null;
      setPendingOperationId(opId);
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
        setNotice("El cambio pendiente ya fue aceptado por Nightingale API.");
        await load();
      } else {
        setError(`La operación terminó con estado: ${result.status}.`);
      }
    } catch (err: unknown) {
      if (isNoActiveAccountError(err)) {
        setNoSession(true);
      } else {
        setError(clinicalErrorMessage(err));
      }
    } finally {
      setCheckingOp(false);
    }
  }

  if (noSession) {
    return <NoActiveAccountState />;
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-heading">Comunicaciones</h1>
          <p className="muted">
            Preferencias compartidas de recordatorios administrativos y reglas de acceso del paciente a su cita.
          </p>
        </div>
        {remindersEnabled && (
          <button
            type="button"
            className="btn small-button"
            onClick={() => setPreviewOpen(true)}
          >
            <Eye size={14} aria-hidden="true" />
            Ver ejemplo
          </button>
        )}
      </div>

      {error && (
        <div className="notice" role="alert">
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
      {notice && (
        <p className="notice" role="status" aria-live="polite">
          {notice}
        </p>
      )}

      {loading ? (
        <p className="muted">Cargando preferencias de comunicación...</p>
      ) : (
        <div className="settings-stack">
          <section className="settings-panel" aria-label="Recordatorios de cita">
            <div className="settings-block-head">
              <div className="settings-block-head-copy">
                <h2>Recordatorios de cita</h2>
                <p>
                  La vista previa usa únicamente datos administrativos de la consulta y la cita. Abrir la vista previa nunca envía un mensaje.
                </p>
              </div>
              <span className="badge" data-tone={canManage ? "blue" : "neutral"}>
                {canManage ? "Editable" : "Solo lectura"}
              </span>
            </div>
            <form className="settings-form" onSubmit={(e) => void handleSave(e)}>
              <fieldset className="settings-fieldset">
                <legend className="settings-fieldset-legend">
                  Configuración compartida (solo propietario y con conexión)
                </legend>
                <label className="settings-check-row" htmlFor="comm-reminders-enabled">
                  <input
                    id="comm-reminders-enabled"
                    name="remindersEnabled"
                    type="checkbox"
                    checked={remindersEnabled}
                    disabled={!canManage || saving}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setRemindersEnabled(next);
                      if (!next) setIncludeLink(false);
                    }}
                  />
                  <span>Enviar recordatorios administrativos de cita</span>
                </label>
                <label className="settings-check-row" htmlFor="comm-include-link">
                  <input
                    id="comm-include-link"
                    name="reminderIncludeAppointmentLink"
                    type="checkbox"
                    checked={remindersEnabled && includeLink}
                    disabled={!canManage || !remindersEnabled || saving}
                    onChange={(e) => setIncludeLink(e.target.checked)}
                  />
                  <span>Incluir enlace personal a la cita</span>
                </label>
              </fieldset>
              <div className="settings-form-footer">
                {!canManage ? (
                  <p className="muted">
                    Solo el propietario de la cuenta puede modificar estas preferencias compartidas.
                  </p>
                ) : (
                  <p className="muted">
                    Los cambios se aplican a los recordatorios administrativos programados.
                  </p>
                )}
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={!canManage || !account || saving}
                >
                  {saving ? "Guardando..." : "Guardar preferencias"}
                </button>
              </div>
            </form>
          </section>

          <section className="settings-panel" aria-label="Acciones del paciente">
            <div className="settings-block-head">
              <div className="settings-block-head-copy">
                <h2>Política vigente de citas</h2>
                <p>Reglas aplicadas en los enlaces administrativos enviados al paciente.</p>
              </div>
            </div>
            <dl className="clinical-entry-fields">
              <div>
                <dt>Margen de ausencia configurado</dt>
                <dd className="num">
                  {account
                    ? `${account.policy.noShowGraceMinutes} minutos`
                    : "Sin cuenta activa"}
                </dd>
              </div>
              <div>
                <dt>Acciones desde el enlace</dt>
                <dd>Consultar, confirmar, cancelar según política o solicitar reprogramación</dd>
              </div>
              <div>
                <dt>Contenido clínico</dt>
                <dd>Excluido de recordatorios y enlaces públicos</dd>
              </div>
            </dl>
          </section>
        </div>
      )}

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
              <strong>{account?.displayName ?? "Consulta"}</strong> ·{" "}
              {sampleVisit.serviceName}
            </p>
            <p>
              {sampleVisit.startsAt.slice(0, 10)} ·{" "}
              {formatTime(zone, sampleVisit.startsAt)} –{" "}
              {formatTime(zone, sampleVisit.endsAt)}
            </p>
            {remindersEnabled && includeLink && (
              <p className="muted">
                Se incluye un enlace personal limitado a esta cita.
              </p>
            )}
          </section>
        ) : (
          <p className="muted">
            No hay citas próximas activas para mostrar un ejemplo.
          </p>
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
    </>
  );
}

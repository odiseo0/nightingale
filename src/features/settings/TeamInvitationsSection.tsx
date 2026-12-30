import { FormEvent, useEffect, useRef, useState } from "react";
import { Check, Copy, Ticket } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  createInvitation,
  createInvitationCode,
  revokeInvitation,
  type AccountCommandError,
  type AccountInvitation,
} from "../../shared/api/account";
import { subscribeAccountChanges } from "../../shared/api/sync-events";
import { clinicalErrorMessage } from "../clinical/presentation";

const invitationStatusLabels: Record<AccountInvitation["status"], string> = {
  pending: "Pendiente",
  accepted: "Aceptada",
  revoked: "Revocada",
  expired: "Expirada",
};

interface Props {
  invitations: AccountInvitation[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onNotice: (message: string) => void;
  onError: (message: string, operationId?: string) => void;
}

/** T19/T41 · Gestión online de invitaciones de asistentes (código canjeable, UUID opcional, revocar). */
export default function TeamInvitationsSection({
  invitations,
  loading,
  onRefresh,
  onNotice,
  onError,
}: Props) {
  const [inviteeUserId, setInviteeUserId] = useState("");
  const [sending, setSending] = useState(false);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [issuedCode, setIssuedCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState<AccountInvitation | null>(null);
  const revokeCancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    return subscribeAccountChanges(() => {
      setIssuedCode(null);
      setCopiedCode(false);
      setInviteeUserId("");
      setConfirmRevoke(null);
    });
  }, []);

  async function handleGenerateCode() {
    if (generatingCode) return;
    setGeneratingCode(true);
    try {
      const issued = await createInvitationCode();
      if (issued.redeemCode) {
        setIssuedCode({ code: issued.redeemCode, expiresAt: issued.invitation.expiresAt });
        setCopiedCode(false);
        onNotice("Código de invitación generado. Compártelo de forma segura con tu asistente.");
      } else {
        onNotice("Invitación por código registrada en Nightingale API.");
      }
      await onRefresh();
    } catch (err: unknown) {
      onError(clinicalErrorMessage(err), (err as AccountCommandError | null)?.operationId);
    } finally {
      setGeneratingCode(false);
    }
  }

  async function handleCopyCode() {
    if (!issuedCode) return;
    try {
      await navigator.clipboard.writeText(issuedCode.code);
      setCopiedCode(true);
      onNotice("Código de invitación copiado al portapapeles.");
    } catch {
      onError("No se pudo copiar automáticamente. Selecciona el código y cópialo.");
    }
  }

  async function submitInvitation(userId: string) {
    if (sending) return;
    setSending(true);
    try {
      const result = await createInvitation({ inviteeUserId: userId.trim() });
      if (result.status === "accepted") {
        setInviteeUserId("");
        onNotice("Invitación registrada en Nightingale API.");
        await onRefresh();
      } else {
        onError(
          result.code === "SEAT_LIMIT_REACHED"
            ? "Se alcanzó el límite de asientos del plan."
            : "Nightingale API no aceptó la invitación.",
        );
      }
    } catch (err: unknown) {
      onError(clinicalErrorMessage(err), (err as AccountCommandError | null)?.operationId);
    } finally {
      setSending(false);
    }
  }

  async function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submitInvitation(inviteeUserId);
  }

  async function handleConfirmRevoke() {
    if (!confirmRevoke || revoking) return;
    setRevoking(true);
    try {
      const result = await revokeInvitation({
        invitationId: confirmRevoke.id,
        expectedVersion: confirmRevoke.version,
      });
      setConfirmRevoke(null);
      if (result.status === "accepted") {
        onNotice("Invitación revocada.");
        await onRefresh();
      } else {
        onError("La invitación cambió antes de revocarla. Recarga la lista.");
      }
    } catch (err: unknown) {
      setConfirmRevoke(null);
      onError(clinicalErrorMessage(err), (err as AccountCommandError | null)?.operationId);
    } finally {
      setRevoking(false);
    }
  }

  return (
    <section className="settings-panel" aria-label="Invitaciones de asistentes">
      <div className="settings-block-head">
        <div className="settings-block-head-copy">
          <h2>Invitaciones de asistentes</h2>
          <p>
            Genera un código de un solo uso para que tu asistente se una desde su pantalla de registro sin compartir identificadores técnicos. Requiere conexión.
          </p>
        </div>
        <button
          type="button"
          className="btn btn--primary"
          disabled={generatingCode}
          onClick={() => void handleGenerateCode()}
        >
          <Ticket size={16} aria-hidden="true" />
          {generatingCode ? "Generando..." : "Generar código de invitación"}
        </button>
      </div>

      {issuedCode && (
        <div className="settings-inline-editor" role="status" aria-live="polite">
          <div className="team-code-head">
            <div>
              <strong>Código generado (se muestra una sola vez)</strong>
              <p className="small muted tabular-nums">
                Vence el {issuedCode.expiresAt.slice(0, 10)}.
              </p>
            </div>
            <button
              type="button"
              className="btn small-button"
              onClick={() => void handleCopyCode()}
            >
              {copiedCode ? (
                <Check size={14} aria-hidden="true" />
              ) : (
                <Copy size={14} aria-hidden="true" />
              )}
              {copiedCode ? "Copiado" : "Copiar código"}
            </button>
          </div>
          <code className="auth-uuid-code tabular-nums">{issuedCode.code}</code>
        </div>
      )}

      <details className="settings-disclosure">
        <summary>Invitar por identificador de usuario (UUID)</summary>
        <form className="settings-form" onSubmit={(e) => void handleFormSubmit(e)}>
          <div className="settings-grid-2">
            <div className="field">
              <label htmlFor="team-invitee-user-id">UUID del usuario a invitar</label>
              <input
                id="team-invitee-user-id"
                name="inviteeUserId"
                value={inviteeUserId}
                onChange={(e) => setInviteeUserId(e.target.value)}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                required
              />
            </div>
          </div>
          <div className="settings-form-footer">
            <p className="muted">El invitado aceptará la invitación desde su propio acceso.</p>
            <button type="submit" className="btn" disabled={sending}>
              {sending ? "Enviando..." : "Enviar invitación"}
            </button>
          </div>
        </form>
      </details>

      {loading ? (
        <p className="muted">Cargando invitaciones...</p>
      ) : invitations.length === 0 ? (
        <p className="muted">No hay invitaciones registradas en esta cuenta.</p>
      ) : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Listado de invitaciones">
          <table className="data-table data-table--cards">
            <thead>
              <tr>
                <th scope="col">Destinatario</th>
                <th scope="col">Estado</th>
                <th scope="col">Expira</th>
                <th scope="col">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {invitations.map((inv) => {
                const inviteeLabel =
                  inv.inviteeUserId ??
                  (inv.hasRedeemCode ? "Invitación por código" : "Sin destinatario");
                const targetPhrase =
                  inv.inviteeUserId != null
                    ? `para ${inv.inviteeUserId}`
                    : inv.hasRedeemCode
                      ? "con código canjeable"
                      : "sin destinatario";
                const directedInvitee = inv.inviteeUserId;
                return (
                  <tr key={inv.id}>
                    <th scope="row">{inviteeLabel}</th>
                    <td data-label="Estado">
                      <span
                        className="badge"
                        data-tone={
                          inv.status === "accepted"
                            ? "green"
                            : inv.status === "pending"
                              ? "amber"
                              : "neutral"
                        }
                      >
                        {invitationStatusLabels[inv.status]}
                      </span>
                    </td>
                    <td className="num tabular-nums" data-label="Expira">
                      {inv.expiresAt.slice(0, 10)}
                    </td>
                    <td data-label="Acciones">
                      {inv.status === "pending" ? (
                        <button
                          type="button"
                          className="btn small-button"
                          aria-label={`Revocar invitación ${targetPhrase}`}
                          onClick={() => setConfirmRevoke(inv)}
                        >
                          Revocar
                        </button>
                      ) : (inv.status === "revoked" || inv.status === "expired") &&
                        directedInvitee != null ? (
                        <button
                          type="button"
                          className="btn small-button"
                          disabled={sending}
                          aria-label={`Volver a invitar a ${directedInvitee}`}
                          onClick={() => void submitInvitation(directedInvitee)}
                        >
                          Volver a invitar
                        </button>
                      ) : (
                        <span className="small muted" aria-hidden="true">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={confirmRevoke !== null}
        title="Revocar invitación"
        onClose={() => {
          if (!revoking) setConfirmRevoke(null);
        }}
        alert
        initialFocusRef={revokeCancelRef}
        maxWidth={460}
      >
        <p className="muted">
          {confirmRevoke
            ? `La invitación pendiente ${
                confirmRevoke.inviteeUserId != null
                  ? `para ${confirmRevoke.inviteeUserId}`
                  : confirmRevoke.hasRedeemCode
                    ? "con código canjeable"
                    : "sin destinatario"
              } dejará de ser válida.`
            : "La invitación pendiente dejará de ser válida."}
        </p>
        <div className="dialog-actions">
          <button
            ref={revokeCancelRef}
            type="button"
            className="btn"
            disabled={revoking}
            onClick={() => setConfirmRevoke(null)}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={revoking}
            onClick={() => void handleConfirmRevoke()}
          >
            {revoking ? "Revocando..." : "Confirmar revocación"}
          </button>
        </div>
      </Modal>
    </section>
  );
}

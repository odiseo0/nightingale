import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { CircleNotch, Copy, Prohibit, Warning, WarningCircle } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  issueBillingGrant,
  listBillingGrants,
  revokeBillingGrant,
  type ChargeView,
  type GrantAction,
  type GrantView,
} from "../../shared/api/billing";
import {
  billingErrorMessage,
  formatIsoDateTime,
  generateUuidV7,
  GRANT_ACTION_LABELS,
} from "./presentation";

const ALL_ACTIONS: GrantAction[] = [
  "read_charge",
  "submit_report",
  "read_result",
  "read_receipt",
];

interface Props {
  open: boolean;
  charge: ChargeView | null;
  canManage: boolean;
  onClose: () => void;
}

export default function BillingGrantModal({ open, charge, canManage, onClose }: Props) {
  const [grants, setGrants] = useState<GrantView[]>([]);
  const [loading, setLoading] = useState(false);
  const [actions, setActions] = useState<GrantAction[]>([...ALL_ACTIONS]);
  const [oneTimeSecret, setOneTimeSecret] = useState<string | null>(null);
  const [duplicateNotice, setDuplicateNotice] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqRef = useRef(0);
  const opRef = useRef<{ key: string; id: string } | null>(null);

  const chargeId = charge?.chargeId ?? null;

  const load = useCallback(async () => {
    if (!chargeId) return;
    const reqId = ++reqRef.current;
    setLoading(true);
    setError(null);
    try {
      const page = await listBillingGrants({ chargeId, shows: 50 });
      if (reqRef.current === reqId) setGrants(page.items);
    } catch (err: unknown) {
      if (reqRef.current === reqId) setError(billingErrorMessage(err));
    } finally {
      if (reqRef.current === reqId) setLoading(false);
    }
  }, [chargeId]);

  useEffect(() => {
    if (!open || !chargeId) {
      reqRef.current += 1;
      setOneTimeSecret(null);
      setDuplicateNotice(null);
      setConfirmRevokeId(null);
      setCopied(false);
      setGrants([]);
      opRef.current = null;
      return;
    }
    setError(null);
    setOneTimeSecret(null);
    setDuplicateNotice(null);
    setConfirmRevokeId(null);
    setCopied(false);
    setGrants([]);
    setActions([...ALL_ACTIONS]);
    opRef.current = null;
    void load();
    return () => {
      reqRef.current += 1;
    };
  }, [open, chargeId, load]);

  function toggleAction(action: GrantAction) {
    setActions((prev) =>
      prev.includes(action) ? prev.filter((item) => item !== action) : [...prev, action],
    );
  }

  async function handleIssue(event: FormEvent) {
    event.preventDefault();
    if (!charge || busy) return;
    if (actions.length === 0) {
      setError("Selecciona al menos una acción permitida.");
      return;
    }
    const sortedActions = [...actions].sort();
    const payloadKey = JSON.stringify({
      patientId: charge.patientId,
      chargeId: charge.chargeId,
      actions: sortedActions,
    });
    if (!opRef.current || opRef.current.key !== payloadKey) {
      opRef.current = { key: payloadKey, id: generateUuidV7() };
    }
    setBusy(true);
    setError(null);
    setOneTimeSecret(null);
    setDuplicateNotice(null);
    setCopied(false);
    try {
      const issued = await issueBillingGrant({
        operationId: opRef.current.id,
        patientId: charge.patientId,
        chargeId: charge.chargeId,
        actions,
      });
      opRef.current = null;
      if (issued.secret) {
        setOneTimeSecret(issued.secret);
      } else if (issued.duplicate) {
        setDuplicateNotice(
          "Este enlace ya había sido generado anteriormente. Por seguridad, la clave solo se muestra una vez en la emisión inicial.",
        );
      }
      await load();
    } catch (err: unknown) {
      setError(billingErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(grantId: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await revokeBillingGrant(grantId);
      setConfirmRevokeId(null);
      await load();
    } catch (err: unknown) {
      setError(billingErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleCopy() {
    if (!oneTimeSecret) return;
    try {
      await navigator.clipboard.writeText(oneTimeSecret);
      setCopied(true);
    } catch {
      setCopied(false);
      setError("No se pudo copiar al portapapeles. Selecciona y copia la clave manualmente.");
    }
  }

  return (
    <Modal
      open={open && charge !== null}
      title="Enlaces de pago para el paciente"
      closedBy={busy ? "none" : "any"}
      onClose={() => {
        if (!busy) onClose();
      }}
      maxWidth={640}
    >
      <div className="billing-stack">
        {error && (
          <div className="billing-notice billing-notice--error" role="alert">
            <WarningCircle size={18} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {duplicateNotice && (
          <div className="billing-notice billing-notice--warn" role="status">
            <Warning size={18} aria-hidden="true" />
            <span>{duplicateNotice}</span>
          </div>
        )}

        {oneTimeSecret && (
          <div className="billing-notice billing-notice--warn" role="status">
            <Warning size={18} aria-hidden="true" />
            <div className="billing-stack">
              <strong>Clave de acceso generada (solo se muestra una vez)</strong>
              <p className="billing-basis-note">
                Cópiala y compártela de forma segura con el paciente. Por seguridad no se guarda en
                este equipo y no podrá volver a consultarse al cerrar esta ventana.
              </p>
              <div className="billing-secret-box">{oneTimeSecret}</div>
              <div className="billing-actions-row">
                <button type="button" className="btn btn--primary" onClick={() => void handleCopy()}>
                  <Copy size={16} aria-hidden="true" /> {copied ? "Copiado" : "Copiar clave"}
                </button>
              </div>
            </div>
          </div>
        )}

        {canManage && charge?.status === "issued" && (
          <form className="billing-stack" onSubmit={(e) => void handleIssue(e)}>
            <div className="billing-checkbox-list">
              {ALL_ACTIONS.map((action) => (
                <label key={action} className="billing-checkbox-item">
                  <input
                    type="checkbox"
                    checked={actions.includes(action)}
                    onChange={() => toggleAction(action)}
                  />
                  <span>{GRANT_ACTION_LABELS[action]}</span>
                </label>
              ))}
            </div>
            <div>
              <button type="submit" className="btn btn--primary" disabled={busy}>
                {busy ? (
                  <>
                    <CircleNotch size={16} className="spin" aria-hidden="true" /> Generando…
                  </>
                ) : (
                  "Generar nuevo enlace"
                )}
              </button>
            </div>
          </form>
        )}

        <div className="billing-stack">
          <h3 className="billing-section-title">Enlaces emitidos</h3>
          {loading ? (
            <p className="muted" role="status">
              <CircleNotch size={14} className="spin" aria-hidden="true" /> Cargando enlaces…
            </p>
          ) : grants.length === 0 ? (
            <p className="muted">No hay enlaces emitidos para este cargo.</p>
          ) : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Enlaces del cargo">
              <table className="data-table data-table--cards">
                <thead>
                  <tr>
                    <th scope="col">Estado</th>
                    <th scope="col">Permisos</th>
                    <th scope="col">Vence</th>
                    <th scope="col">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {grants.map((grant) => (
                    <tr key={grant.grantId}>
                      <th scope="row" data-label="Estado">
                        {grant.status === "active"
                          ? "Activo"
                          : grant.status === "revoked"
                            ? "Revocado"
                            : "Vencido"}
                      </th>
                      <td data-label="Permisos">
                        {grant.actions.map((a) => GRANT_ACTION_LABELS[a]).join(", ")}
                      </td>
                      <td data-label="Vence" className="tabular-nums">
                        {formatIsoDateTime(grant.expiresAt)}
                      </td>
                      <td data-label="Acciones">
                        {canManage && grant.status === "active" ? (
                          confirmRevokeId === grant.grantId ? (
                            <div className="billing-actions-row">
                              <button
                                type="button"
                                className="btn btn--danger"
                                disabled={busy}
                                onClick={() => void handleRevoke(grant.grantId)}
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                className="btn"
                                disabled={busy}
                                onClick={() => setConfirmRevokeId(null)}
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="btn btn--subtle"
                              disabled={busy}
                              onClick={() => setConfirmRevokeId(grant.grantId)}
                            >
                              <Prohibit size={14} aria-hidden="true" /> Revocar
                            </button>
                          )
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="dialog-actions">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </Modal>
  );
}

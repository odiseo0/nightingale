import { useEffect, useRef, useState, type FormEvent } from "react";
import { CircleNotch, WarningCircle } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  annulBillingPayment,
  type BillingCurrency,
  type ChargePaymentEntry,
} from "../../shared/api/billing";
import { billingErrorMessage, formatMoney, generateUuidV7 } from "./presentation";

interface Props {
  open: boolean;
  payment: ChargePaymentEntry | null;
  onClose: () => void;
  onAnnulled: (message: string) => void;
}

export default function AnnulPaymentModal({ open, payment, onClose, onAnnulled }: Props) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opRef = useRef<{ key: string; id: string } | null>(null);

  useEffect(() => {
    if (!open) {
      opRef.current = null;
      return;
    }
    setReason("");
    setError(null);
    opRef.current = null;
  }, [open, payment?.paymentId]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!payment || saving) return;
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      setError("Indica el motivo de anulación del registro.");
      return;
    }
    const payloadKey = JSON.stringify({
      paymentId: payment.paymentId,
      expectedVersion: payment.version,
      reason: trimmedReason,
    });
    if (!opRef.current || opRef.current.key !== payloadKey) {
      opRef.current = { key: payloadKey, id: generateUuidV7() };
    }
    setSaving(true);
    setError(null);
    try {
      await annulBillingPayment({
        paymentId: payment.paymentId,
        operationId: opRef.current.id,
        expectedVersion: payment.version,
        reason: trimmedReason,
      });
      opRef.current = null;
      onAnnulled("Registro de pago anulado. El saldo del cargo fue recalculado.");
      onClose();
    } catch (err: unknown) {
      setError(billingErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open && payment !== null}
      title="Anular registro de pago"
      closedBy={saving ? "none" : undefined}
      onClose={() => {
        if (!saving) onClose();
      }}
      alert
      maxWidth={460}
    >
      {payment && (
        <form className="billing-stack" noValidate onSubmit={(e) => void handleSubmit(e)}>
          {error && (
            <div className="billing-notice billing-notice--error" role="alert">
              <WarningCircle size={18} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          <p className="billing-basis-note">
            Esta acción anula el registro de{" "}
            <strong className="tabular-nums">
              {formatMoney(payment.amount, payment.currency as BillingCurrency)}
            </strong>{" "}
            en la contabilidad del cargo y conserva el historial completo. No ejecuta transferencias
            ni operaciones bancarias.
          </p>
          <div className="field">
            <label htmlFor="annul-reason">Motivo de anulación</label>
            <input
              id="annul-reason"
              type="text"
              value={reason}
              placeholder="Ej. Registro duplicado o monto incorrecto"
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <div className="dialog-actions">
            <button type="button" className="btn" disabled={saving} onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--danger" disabled={saving}>
              {saving ? (
                <>
                  <CircleNotch size={16} className="spin" aria-hidden="true" /> Anulando…
                </>
              ) : (
                "Confirmar anulación"
              )}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

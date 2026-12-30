import { useEffect, useId, useRef, useState } from "react";
import Modal from "../../components/primitives/Modal";
import { clinicalErrorMessage } from "./presentation";

export interface ClinicalInvalidateModalProps {
  open: boolean;
  title?: string;
  subject?: string | null;
  notice?: string | null;
  description?: string;
  keepLabel?: string;
  confirmLabel?: string;
  requireReason?: boolean;
  onClose: () => void;
  onConfirm: (reason?: string) => Promise<void>;
}

/** Diálogo único y reutilizable de anulación clínica por error (foco seguro en Conservar). */
export function ClinicalInvalidateModal({
  open,
  title = "¿Anular este registro por error?",
  subject = null,
  notice = null,
  description = "El registro quedará marcado como «Anulada por error» y no podrá volver a editarse.",
  keepLabel = "Conservar registro",
  confirmLabel = "Anular por error",
  requireReason = false,
  onClose,
  onConfirm,
}: ClinicalInvalidateModalProps) {
  const inputId = useId();
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (open) {
      setReason("");
      setError(null);
    }
  }, [open]);

  const missingRequiredReason = requireReason && !reason.trim();

  async function handleConfirm() {
    if (busyRef.current) return;
    if (missingRequiredReason) {
      setError("Indique el motivo de anulación.");
      return;
    }
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await onConfirm(reason.trim() || undefined);
      onClose();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      title={title}
      alert
      initialFocusRef={cancelBtnRef}
    >
      <div className="fields">
        {subject && (
          <p>
            <strong>{subject}</strong>
          </p>
        )}
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        <p className="muted">{description}</p>
        <label className="field" htmlFor={inputId}>
          <span>
            Motivo de anulación{" "}
            <small>{requireReason ? "(obligatorio)" : "(opcional)"}</small>
          </span>
          <input
            id={inputId}
            type="text"
            maxLength={300}
            required={requireReason}
            aria-invalid={Boolean(error && missingRequiredReason)}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (error) setError(null);
            }}
          />
        </label>
        {error && (
          <p className="field-error small" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn"
            disabled={saving}
            onClick={onClose}
          >
            {keepLabel}
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={saving || missingRequiredReason}
            onClick={() => void handleConfirm()}
          >
            {saving ? "Anulando…" : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

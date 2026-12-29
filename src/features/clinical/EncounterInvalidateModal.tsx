import { useRef } from "react";
import Modal from "../../components/primitives/Modal";

interface EncounterInvalidateModalProps {
  open: boolean;
  isClosedEncounter: boolean;
  reason: string;
  error: string | null;
  busy: boolean;
  onReasonChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}

/**
 * Modal de anulación por error para atenciones y notas.
 * Si la atención está cerrada, exige motivo obligatorio antes de confirmar.
 */
export function EncounterInvalidateModal({
  open,
  isClosedEncounter,
  reason,
  error,
  busy,
  onReasonChange,
  onClose,
  onConfirm,
}: EncounterInvalidateModalProps) {
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const missingRequiredReason = isClosedEncounter && !reason.trim();

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={isClosedEncounter ? "¿Anular esta atención cerrada?" : "¿Anular este registro por error?"}
      alert
      initialFocusRef={cancelBtnRef}
    >
      <div className="fields">
        <p className="muted">
          {isClosedEncounter
            ? "Esta atención ya fue cerrada formalmente. Al anularla quedará marcada como «Anulada por error», sus adendas dejarán de mostrarse como vigentes y se requiere un motivo obligatorio."
            : "El registro quedará marcado como «Anulada por error» y no podrá volver a editarse."}
        </p>
        <label className="field">
          <span>
            Motivo de anulación{" "}
            <small>{isClosedEncounter ? "(obligatorio)" : "(opcional)"}</small>
          </span>
          <input
            type="text"
            maxLength={300}
            required={isClosedEncounter}
            value={reason}
            onChange={(e) => onReasonChange(e.target.value)}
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
            disabled={busy}
            onClick={onClose}
          >
            Conservar registro
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={busy || missingRequiredReason}
            onClick={() => void onConfirm()}
          >
            {busy ? "Anulando…" : "Anular por error"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

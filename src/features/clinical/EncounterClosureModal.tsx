import { useEffect, useId, useRef, useState } from "react";
import { Lock } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";

interface EncounterClosureModalProps {
  open: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}

/**
 * Modal de cierre formal de consulta con fricción segura (`DESIGN-RULES.md` §6).
 * Explica qué cambia al sellar el encuentro y exige confirmación explícita.
 */
export function EncounterClosureModal({
  open,
  busy,
  error,
  onClose,
  onConfirm,
}: EncounterClosureModalProps) {
  const [acknowledged, setAcknowledged] = useState(false);
  const keepOpenRef = useRef<HTMLButtonElement | null>(null);
  const checkId = useId();

  useEffect(() => {
    if (open) setAcknowledged(false);
  }, [open]);

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title="Cerrar consulta formalmente"
      alert
      initialFocusRef={keepOpenRef}
      maxWidth={500}
    >
      <div className="fields">
        <p className="muted">
          Al cerrar esta consulta se sella el registro clínico original para proteger su integridad médico-legal.
        </p>
        <ul className="encounter-closure-list">
          <li>El texto original, diagnósticos y examen físico quedarán en solo lectura.</li>
          <li>Solo podrás añadir <strong>adendas inmutables</strong> con fecha y autor.</li>
          <li>Anular una consulta cerrada exigirá un motivo obligatorio registrado por el propietario.</li>
          <li>El cierre se guarda en este equipo.</li>
        </ul>
        <label htmlFor={checkId} className="encounter-closure-check">
          <input
            id={checkId}
            type="checkbox"
            checked={acknowledged}
            disabled={busy}
            onChange={(e) => setAcknowledged(e.target.checked)}
          />
          <span>Entiendo que no podré modificar el texto original después de cerrar</span>
        </label>
        {error && (
          <p className="field-error small" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button
            ref={keepOpenRef}
            type="button"
            className="btn"
            disabled={busy}
            onClick={onClose}
          >
            Seguir abierta
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!acknowledged || busy}
            onClick={() => void onConfirm()}
          >
            <Lock size={16} aria-hidden="true" />
            {busy ? "Cerrando…" : "Cerrar consulta"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

interface EncounterClosureInlineConfirmProps {
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

/**
 * Variante inline de fricción segura para el wizard modal (`ClinicalGeneralConsultationModal`),
 * evitando anidar `<Modal>` dentro de `<Modal>`.
 */
export function EncounterClosureInlineConfirm({
  busy,
  error,
  onCancel,
  onConfirm,
}: EncounterClosureInlineConfirmProps) {
  const [acknowledged, setAcknowledged] = useState(false);
  const regionRef = useRef<HTMLDivElement | null>(null);
  const keepOpenRef = useRef<HTMLButtonElement | null>(null);
  const checkId = useId();

  useEffect(() => {
    regionRef.current?.scrollIntoView({ block: "nearest" });
    requestAnimationFrame(() => keepOpenRef.current?.focus());
  }, []);

  return (
    <div
      ref={regionRef}
      className="encounter-closure-inline"
      role="region"
      aria-label="Confirmar cierre de consulta"
    >
      <div className="encounter-closure-inline__head">
        <Lock size={16} aria-hidden="true" />
        <strong>Cerrar consulta formalmente</strong>
      </div>
      <p className="small muted">
        El contenido original quedará en solo lectura. Después solo podrás registrar adendas inmutables o anular por error con motivo obligatorio. El cierre se guarda en este equipo.
      </p>
      <label htmlFor={checkId} className="encounter-closure-check">
        <input
          id={checkId}
          type="checkbox"
          checked={acknowledged}
          disabled={busy}
          onChange={(e) => setAcknowledged(e.target.checked)}
        />
        <span>Entiendo que no podré modificar el texto original después de cerrar</span>
      </label>
      {error && (
        <p className="field-error small" role="alert">
          {error}
        </p>
      )}
      <div className="group">
        <button
          ref={keepOpenRef}
          type="button"
          className="btn small-button"
          disabled={busy}
          onClick={onCancel}
        >
          Seguir abierta
        </button>
        <button
          type="button"
          className="btn btn--primary small-button"
          disabled={!acknowledged || busy}
          onClick={() => void onConfirm()}
        >
          <Lock size={14} aria-hidden="true" />
          {busy ? "Cerrando…" : "Cerrar consulta"}
        </button>
      </div>
    </div>
  );
}

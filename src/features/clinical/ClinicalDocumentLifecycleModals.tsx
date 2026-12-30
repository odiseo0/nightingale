import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ArrowsClockwise, CircleNotch } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  checkClinicalDocumentOperationResult,
  supersedeClinicalDocument,
  syncAndEmitClinicalDocument,
  voidClinicalDocument,
  type ClinicalDocumentCommandError,
  type ClinicalDocumentState,
  type ClinicalDocumentView,
} from "../../shared/api/clinical-documents";
import type { IdentifierState } from "../../shared/api/patients";
import { DOCUMENT_TYPE_LABELS, documentTitleOf, formatDocumentError } from "./document-helpers";
import Select from "../../components/primitives/Select";

interface EmitProps {
  open: boolean;
  view: ClinicalDocumentView | null;
  identifiers: IdentifierState[];
  onClose: () => void;
  onCompleted: (message: string) => void;
}

export function EmitDocumentModal({
  open,
  view,
  identifiers,
  onClose,
  onCompleted,
}: EmitProps) {
  const baseId = useId();
  const [selectedIdentifierId, setSelectedIdentifierId] = useState("");
  const [busy, setBusy] = useState(false);
  const [checkingOp, setCheckingOp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingOpId, setPendingOpId] = useState<string | null>(null);
  const busyRef = useRef(false);
  const checkBusyRef = useRef(false);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const opening = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!opening) return;
    setSelectedIdentifierId(identifiers[0]?.id ?? "");
    busyRef.current = false;
    checkBusyRef.current = false;
    setBusy(false);
    setCheckingOp(false);
    setError(null);
    setPendingOpId(null);
  }, [open, identifiers]);

  const doc = view?.visible ?? null;
  const acceptedVersion = view?.accepted?.version ?? 0;
  const needsSyncFirst = !view || acceptedVersion < 1 || view.hasPendingChanges;

  const identifierOptions = [
    { id: "", label: "Sin identificador en el documento" },
    ...identifiers.map((item) => ({
      id: item.id,
      label: `${item.documentType.toUpperCase()} ${item.documentNumber} (${item.issuingCountry})`,
    })),
  ];

  async function handleEmit(event: FormEvent) {
    event.preventDefault();
    if (!view || !doc || busyRef.current || busy) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await syncAndEmitClinicalDocument({
        documentId: view.documentId,
        selectedPatientIdentifierId: selectedIdentifierId || null,
        operationId: pendingOpId ?? undefined,
      });
      if (result.status === "accepted") {
        onCompleted("Documento emitido en Nightingale API.");
      } else {
        setPendingOpId(result.operationId);
        setError(`La emisión devolvió estado: ${result.status}. Compruebe el resultado.`);
      }
    } catch (err: unknown) {
      const opId = (err as ClinicalDocumentCommandError | null)?.operationId ?? null;
      if (opId) setPendingOpId(opId);
      setError(formatDocumentError(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function handleCheckOperation() {
    if (!pendingOpId || checkBusyRef.current || checkingOp) return;
    checkBusyRef.current = true;
    setCheckingOp(true);
    setError(null);
    try {
      const result = await checkClinicalDocumentOperationResult(pendingOpId);
      if (result.status === "accepted") {
        setPendingOpId(null);
        onCompleted("La emisión pendiente fue confirmada por Nightingale API.");
      } else {
        setError(`Resultado de la operación: ${result.status}.`);
      }
    } catch (err: unknown) {
      setError(formatDocumentError(err));
    } finally {
      checkBusyRef.current = false;
      setCheckingOp(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy && !checkingOp) onClose();
      }}
      closedBy={busy || checkingOp ? "none" : "any"}
      title="Emitir documento clínico"
      maxWidth={540}
    >
      {doc && (
        <form className="cd-form" onSubmit={(e) => void handleEmit(e)}>
          <p className="muted">
            Emitir fija la instantánea clínica de{" "}
            <strong>{DOCUMENT_TYPE_LABELS[doc.documentType]}</strong>, asigna un número
            oficial y genera los PDF privados. Requiere conexión con Nightingale API.
          </p>

          {needsSyncFirst && (
            <p className="notice small" role="status">
              Este borrador se sincronizará automáticamente antes de emitir. Si falla la red, el borrador se conserva localmente.
            </p>
          )}

          {error && (
            <div className="notice small" role="alert">
              <p>{error}</p>
              {pendingOpId && (
                <button
                  type="button"
                  className="btn small-button"
                  disabled={checkingOp}
                  onClick={() => void handleCheckOperation()}
                >
                  {checkingOp ? (
                    <CircleNotch size={14} className="spin" aria-hidden="true" />
                  ) : (
                    <ArrowsClockwise size={14} aria-hidden="true" />
                  )}
                  {checkingOp ? "Comprobando…" : "Comprobar resultado"}
                </button>
              )}
            </div>
          )}

          {identifierOptions.length <= 5 ? (
            <fieldset className="cd-fieldset">
              <legend>Identificador del paciente en el documento</legend>
              <div className="cd-radio-group">
                {identifierOptions.map((opt) => (
                  <div key={opt.id || "none"} className="cd-choice-row">
                    <input
                      id={`${baseId}-ident-${opt.id || "none"}`}
                      type="radio"
                      name="selectedPatientIdentifierId"
                      value={opt.id}
                      checked={selectedIdentifierId === opt.id}
                      disabled={busy}
                      onChange={() => setSelectedIdentifierId(opt.id)}
                    />
                    <label htmlFor={`${baseId}-ident-${opt.id || "none"}`}>{opt.label}</label>
                  </div>
                ))}
              </div>
            </fieldset>
          ) : (
            <div className="field">
              <label htmlFor={`${baseId}-ident-select`}>
                Identificador del paciente en el documento
              </label>
              <Select
                id={`${baseId}-ident-select`}
                value={selectedIdentifierId}
                disabled={busy}
                onChange={(e) => setSelectedIdentifierId(e.target.value)}
              >
                {identifierOptions.map((opt) => (
                  <option key={opt.id || "none"} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>
          )}

          <div className="dialog-actions">
            <button type="button" className="btn" disabled={busy} onClick={onClose}>
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={busy}
            >
              {busy
                ? needsSyncFirst
                  ? "Sincronizando y emitiendo…"
                  : "Emitiendo…"
                : needsSyncFirst
                  ? "Sincronizar y emitir"
                  : "Confirmar emisión online"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

interface SupersedeProps {
  open: boolean;
  view: ClinicalDocumentView | null;
  allRows: ClinicalDocumentView[];
  canCreateReplacement?: boolean;
  onCreateReplacementDraft: (original: ClinicalDocumentState) => void;
  onClose: () => void;
  onCompleted: (message: string) => void;
}

export function SupersedeDocumentModal({
  open,
  view,
  allRows,
  canCreateReplacement = true,
  onCreateReplacementDraft,
  onClose,
  onCompleted,
}: SupersedeProps) {
  const baseId = useId();
  const doc = view?.visible ?? null;
  const acceptedVersion = view?.accepted?.version ?? 0;

  const eligibleReplacements = doc
    ? allRows.filter(
        (item) =>
          item.documentId !== doc.id &&
          item.visible.patientId === doc.patientId &&
          item.visible.documentType === doc.documentType &&
          item.visible.status === "issued" &&
          item.visible.supersedesDocumentId === null,
      )
    : [];

  const [replacementId, setReplacementId] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [checkingOp, setCheckingOp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingOpId, setPendingOpId] = useState<string | null>(null);
  const busyRef = useRef(false);
  const checkBusyRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    setReplacementId(eligibleReplacements[0]?.documentId ?? "");
    setReason("");
    busyRef.current = false;
    checkBusyRef.current = false;
    setBusy(false);
    setCheckingOp(false);
    setError(null);
    setPendingOpId(null);
  }, [open, doc?.id]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current || busy) return;
    if (!doc || !replacementId || !reason.trim() || acceptedVersion < 1) {
      setError("Seleccione el documento sustituto e indique el motivo.");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await supersedeClinicalDocument({
        documentId: doc.id,
        expectedVersion: acceptedVersion,
        replacementDocumentId: replacementId,
        reason: reason.trim(),
        operationId: pendingOpId ?? undefined,
      });
      if (result.status === "accepted") {
        onCompleted("Documento marcado como sustituido en Nightingale API.");
      } else {
        setPendingOpId(result.operationId);
        setError(`La sustitución devolvió estado: ${result.status}. Compruebe el resultado.`);
      }
    } catch (err: unknown) {
      const opId = (err as ClinicalDocumentCommandError | null)?.operationId ?? null;
      if (opId) setPendingOpId(opId);
      setError(formatDocumentError(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function handleCheckOperation() {
    if (!pendingOpId || checkBusyRef.current || checkingOp) return;
    checkBusyRef.current = true;
    setCheckingOp(true);
    setError(null);
    try {
      const result = await checkClinicalDocumentOperationResult(pendingOpId);
      if (result.status === "accepted") {
        setPendingOpId(null);
        onCompleted("Sustitución confirmada por Nightingale API.");
      } else {
        setError(`Resultado de la operación: ${result.status}.`);
      }
    } catch (err: unknown) {
      setError(formatDocumentError(err));
    } finally {
      checkBusyRef.current = false;
      setCheckingOp(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title="Sustituir documento emitido"
      maxWidth={560}
    >
      {doc && (
        <form className="cd-form" onSubmit={(e) => void handleSubmit(e)}>
          <p className="muted">
            Vincule <strong>{documentTitleOf(doc)}</strong> con un documento emitido de reemplazo
            del mismo tipo. Requiere conexión con Nightingale API.
          </p>

          {canCreateReplacement && (
            <div>
              <button
                type="button"
                className="btn small-button"
                onClick={() => onCreateReplacementDraft(doc)}
              >
                Crear borrador prellenado para sustituir
              </button>
            </div>
          )}

          {error && (
            <div className="notice small" role="alert">
              <p>{error}</p>
              {pendingOpId && (
                <button
                  type="button"
                  className="btn small-button"
                  disabled={checkingOp}
                  onClick={() => void handleCheckOperation()}
                >
                  {checkingOp ? "Comprobando…" : "Comprobar resultado"}
                </button>
              )}
            </div>
          )}

          {eligibleReplacements.length === 0 ? (
            <p className="notice small" role="status">
              No hay otro documento emitido disponible del mismo tipo para usar como reemplazo.
              Cree y emita un nuevo borrador primero.
            </p>
          ) : (
            <>
              <div className="field">
                <label htmlFor={`${baseId}-replacement`}>Documento emitido sustituto</label>
                <Select
                  id={`${baseId}-replacement`}
                  value={replacementId}
                  required
                  disabled={busy}
                  onChange={(e) => setReplacementId(e.target.value)}
                >
                  {eligibleReplacements.map((item) => (
                    <option key={item.documentId} value={item.documentId}>
                      {documentTitleOf(item.visible)} (v{item.visible.version})
                    </option>
                  ))}
                </Select>
              </div>

              <div className="field">
                <label htmlFor={`${baseId}-reason`}>
                  Motivo de sustitución <span aria-hidden="true">*</span>
                </label>
                <textarea
                  id={`${baseId}-reason`}
                  rows={2}
                  required
                  maxLength={500}
                  value={reason}
                  disabled={busy}
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
            </>
          )}

          <div className="dialog-actions">
            <button type="button" className="btn" disabled={busy} onClick={onClose}>
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={busy || eligibleReplacements.length === 0 || !reason.trim()}
            >
              {busy ? "Sustituyendo…" : "Confirmar sustitución"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

interface VoidProps {
  open: boolean;
  view: ClinicalDocumentView | null;
  onClose: () => void;
  onCompleted: (message: string) => void;
}

export function VoidDocumentModal({ open, view, onClose, onCompleted }: VoidProps) {
  const baseId = useId();
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const doc = view?.visible ?? null;
  const acceptedVersion = view?.accepted?.version ?? 0;

  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [checkingOp, setCheckingOp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingOpId, setPendingOpId] = useState<string | null>(null);
  const busyRef = useRef(false);
  const checkBusyRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    setReason("");
    busyRef.current = false;
    checkBusyRef.current = false;
    setBusy(false);
    setCheckingOp(false);
    setError(null);
    setPendingOpId(null);
  }, [open, doc?.id]);

  async function handleVoid(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current || busy) return;
    if (!doc || !reason.trim() || acceptedVersion < 1) {
      setError("Indique el motivo de la anulación.");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await voidClinicalDocument({
        documentId: doc.id,
        expectedVersion: acceptedVersion,
        reason: reason.trim(),
        operationId: pendingOpId ?? undefined,
      });
      if (result.status === "accepted") {
        onCompleted("Documento anulado en Nightingale API.");
      } else {
        setPendingOpId(result.operationId);
        setError(`La anulación devolvió estado: ${result.status}. Compruebe el resultado.`);
      }
    } catch (err: unknown) {
      const opId = (err as ClinicalDocumentCommandError | null)?.operationId ?? null;
      if (opId) setPendingOpId(opId);
      setError(formatDocumentError(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function handleCheckOperation() {
    if (!pendingOpId || checkBusyRef.current || checkingOp) return;
    checkBusyRef.current = true;
    setCheckingOp(true);
    setError(null);
    try {
      const result = await checkClinicalDocumentOperationResult(pendingOpId);
      if (result.status === "accepted") {
        setPendingOpId(null);
        onCompleted("Anulación confirmada por Nightingale API.");
      } else {
        setError(`Resultado de la operación: ${result.status}.`);
      }
    } catch (err: unknown) {
      setError(formatDocumentError(err));
    } finally {
      checkBusyRef.current = false;
      setCheckingOp(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Anular documento clínico"
      alert
      initialFocusRef={cancelBtnRef}
      maxWidth={500}
    >
      {doc && (
        <form className="cd-form" onSubmit={(e) => void handleVoid(e)}>
          <p className="muted">
            Esta acción es terminal e irreversible. El documento{" "}
            <strong className="tabular">{documentTitleOf(doc)}</strong> dejará de tener validez
            y mostrará su estado anulado en la verificación pública e historial.
          </p>

          {error && (
            <div className="notice small" role="alert">
              <p>{error}</p>
              {pendingOpId && (
                <button
                  type="button"
                  className="btn small-button"
                  disabled={checkingOp}
                  onClick={() => void handleCheckOperation()}
                >
                  {checkingOp ? "Comprobando…" : "Comprobar resultado"}
                </button>
              )}
            </div>
          )}

          <div className="field">
            <label htmlFor={`${baseId}-void-reason`}>
              Motivo de anulación <span aria-hidden="true">*</span>
            </label>
            <textarea
              id={`${baseId}-void-reason`}
              rows={2}
              required
              maxLength={500}
              value={reason}
              disabled={busy}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>

          <div className="dialog-actions">
            <button
              ref={cancelBtnRef}
              type="button"
              className="btn"
              disabled={busy}
              onClick={onClose}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn--danger"
              disabled={busy || !reason.trim()}
            >
              {busy ? "Anulando…" : "Confirmar anulación"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

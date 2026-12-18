import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Check, CircleNotch, CopySimple, Key, Prohibit } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  createClinicalDocumentGrant,
  getClinicalDocumentHistory,
  listClinicalDocumentGrants,
  revokeClinicalDocumentGrant,
  type ClinicalDocumentHistoryEntry,
  type ClinicalDocumentView,
  type DocumentEventKind,
  type DocumentGrant,
  type DocumentGrantAction,
  type DocumentGrantIssued,
} from "../../shared/api/clinical-documents";
import { documentTitleOf, formatDocumentError } from "./document-helpers";
import { formatClinicalKnownDate } from "./record-helpers";

const EVENT_LABELS: Record<DocumentEventKind, string> = {
  created: "Borrador creado",
  updated: "Borrador actualizado",
  issued: "Emitido",
  superseded: "Sustituido",
  voided: "Anulado",
};

const GRANT_STATUS_LABELS: Record<DocumentGrant["status"], { label: string; tone: string }> = {
  active: { label: "Activo", tone: "success" },
  revoked: { label: "Revocado", tone: "neutral" },
  expired: { label: "Vencido", tone: "amber" },
};

const GRANT_ACTION_LABELS: Record<DocumentGrantAction, string> = {
  read_document: "Consultar documento",
  download_pdf: "Descargar PDF",
};

interface HistoryModalProps {
  open: boolean;
  view: ClinicalDocumentView | null;
  zone: string;
  onClose: () => void;
}

export function DocumentHistoryModal({ open, view, zone, onClose }: HistoryModalProps) {
  const doc = view?.visible ?? null;
  const [items, setItems] = useState<ClinicalDocumentHistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !doc) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setItems([]);

    void getClinicalDocumentHistory({ documentId: doc.id, page: 1, shows: 50 })
      .then((page) => {
        if (!cancelled) setItems(page.items);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(formatDocumentError(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, doc?.id]);

  return (
    <Modal open={open} onClose={onClose} title="Historial del documento clínico" maxWidth={560}>
      {doc && (
        <div className="cd-form">
          <p className="small muted">
            Registro cronológico en Nightingale API para{" "}
            <strong className="tabular">{documentTitleOf(doc)}</strong>.
          </p>

          {loading && (
            <p className="muted" role="status">
              <CircleNotch size={14} className="spin" aria-hidden="true" /> Consultando historial en línea…
            </p>
          )}

          {error && (
            <p className="notice small" role="alert">
              {error}
            </p>
          )}

          {!loading && !error && items.length === 0 && (
            <p className="muted">Sin eventos registrados en línea para este documento.</p>
          )}

          {items.length > 0 && (
            <ol className="cd-history-list">
              {items.map((entry) => (
                <li key={entry.id} className="cd-history-entry">
                  <div className="cd-history-entry-head">
                    <strong>{EVENT_LABELS[entry.eventKind]}</strong>
                    <span className="small muted tabular">
                      v{entry.version} · {formatClinicalKnownDate(entry.occurredAt, zone)}
                    </span>
                  </div>
                  {entry.reason && <p className="small">Motivo: {entry.reason}</p>}
                </li>
              ))}
            </ol>
          )}

          <div className="dialog-actions">
            <button type="button" className="btn" onClick={onClose}>
              Cerrar
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

interface GrantsModalProps {
  open: boolean;
  view: ClinicalDocumentView | null;
  zone: string;
  isOwner: boolean;
  onClose: () => void;
}

export function DocumentGrantsModal({
  open,
  view,
  zone,
  isOwner,
  onClose,
}: GrantsModalProps) {
  const baseId = useId();
  const revokeCancelRef = useRef<HTMLButtonElement | null>(null);
  const doc = view?.visible ?? null;

  const [grants, setGrants] = useState<DocumentGrant[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [allowRead, setAllowRead] = useState(true);
  const [allowDownload, setAllowDownload] = useState(true);
  const [creating, setCreating] = useState(false);
  const [issuedGrant, setIssuedGrant] = useState<DocumentGrantIssued | null>(null);
  const [copied, setCopied] = useState(false);

  const [revokeTarget, setRevokeTarget] = useState<DocumentGrant | null>(null);
  const [revoking, setRevoking] = useState(false);

  const loadGrants = useCallback(async (documentId: string) => {
    setLoading(true);
    setError(null);
    try {
      const page = await listClinicalDocumentGrants(documentId);
      setGrants(page.items);
    } catch (err: unknown) {
      setError(formatDocumentError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open || !doc) {
      setIssuedGrant(null);
      setCopied(false);
      setRevokeTarget(null);
      return;
    }
    setAllowRead(true);
    setAllowDownload(true);
    setIssuedGrant(null);
    setCopied(false);
    setRevokeTarget(null);
    void loadGrants(doc.id);
  }, [open, doc?.id, loadGrants]);

  async function handleCreateGrant(event: FormEvent) {
    event.preventDefault();
    if (!doc || !isOwner || creating) return;
    const actions: DocumentGrantAction[] = [];
    if (allowRead) actions.push("read_document");
    if (allowDownload) actions.push("download_pdf");
    if (actions.length === 0) {
      setError("Seleccione al menos un permiso para generar el acceso.");
      return;
    }
    setCreating(true);
    setError(null);
    setIssuedGrant(null);
    setCopied(false);
    try {
      const issued = await createClinicalDocumentGrant({
        documentId: doc.id,
        actions,
      });
      setIssuedGrant(issued);
      await loadGrants(doc.id);
    } catch (err: unknown) {
      setError(formatDocumentError(err));
    } finally {
      setCreating(false);
    }
  }

  async function handleCopySecret() {
    if (!issuedGrant?.secret) return;
    try {
      await navigator.clipboard.writeText(issuedGrant.secret);
      setCopied(true);
    } catch {
      setError("No se pudo copiar automáticamente; seleccione el código manualmente.");
    }
  }

  async function handleConfirmRevoke() {
    if (!doc || !revokeTarget || revoking) return;
    setRevoking(true);
    setError(null);
    try {
      await revokeClinicalDocumentGrant(revokeTarget.grantId);
      setRevokeTarget(null);
      await loadGrants(doc.id);
    } catch (err: unknown) {
      setRevokeTarget(null);
      setError(formatDocumentError(err));
    } finally {
      setRevoking(false);
    }
  }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Accesos limitados del paciente"
        maxWidth={600}
      >
        {doc && (
          <div className="cd-form">
            <p className="small muted">
              Enlace temporal en línea para que el paciente consulte o descargue{" "}
              <strong className="tabular">{documentTitleOf(doc)}</strong>. Requiere conexión con
              Nightingale API.
            </p>

            {error && (
              <p className="notice small" role="alert">
                {error}
              </p>
            )}

            {issuedGrant && (
              <div className="cd-secret-box" role="status" aria-live="polite">
                <strong>Acceso temporal generado</strong>
                <p className="small">
                  Este código solo se muestra una vez y no se guarda en este equipo.
                </p>
                {issuedGrant.secret ? (
                  <div className="cd-secret-value">
                    <code>{issuedGrant.secret}</code>
                    <button
                      type="button"
                      className="btn small-button"
                      onClick={() => void handleCopySecret()}
                    >
                      {copied ? (
                        <Check size={14} aria-hidden="true" />
                      ) : (
                        <CopySimple size={14} aria-hidden="true" />
                      )}
                      {copied ? "Copiado" : "Copiar código"}
                    </button>
                  </div>
                ) : (
                  <p className="small muted">
                    El código secreto ya había sido emitido en una solicitud previa.
                  </p>
                )}
              </div>
            )}

            {isOwner && (
              <form className="cd-form" onSubmit={(e) => void handleCreateGrant(e)}>
                <fieldset className="cd-fieldset">
                  <legend>Permisos del enlace del paciente</legend>
                  <div className="cd-checkbox-group">
                    <div className="cd-choice-row">
                      <input
                        id={`${baseId}-read`}
                        type="checkbox"
                        checked={allowRead}
                        disabled={creating}
                        onChange={(e) => setAllowRead(e.target.checked)}
                      />
                      <label htmlFor={`${baseId}-read`}>Consultar documento</label>
                    </div>
                    <div className="cd-choice-row">
                      <input
                        id={`${baseId}-download`}
                        type="checkbox"
                        checked={allowDownload}
                        disabled={creating}
                        onChange={(e) => setAllowDownload(e.target.checked)}
                      />
                      <label htmlFor={`${baseId}-download`}>Descargar PDF</label>
                    </div>
                  </div>
                  <div>
                    <button
                      type="submit"
                      className="btn btn--primary small-button"
                      disabled={creating || (!allowRead && !allowDownload)}
                    >
                      <Key size={14} aria-hidden="true" />
                      {creating ? "Generando…" : "Generar acceso temporal"}
                    </button>
                  </div>
                </fieldset>
              </form>
            )}

            <section aria-label="Accesos registrados">
              <h3 className="small">Accesos emitidos</h3>
              {loading ? (
                <p className="muted small" role="status">
                  Consultando accesos…
                </p>
              ) : grants.length === 0 ? (
                <p className="muted small">No hay accesos emitidos para este documento.</p>
              ) : (
                <ul className="cd-grants-list">
                  {grants.map((grant) => {
                    const st = GRANT_STATUS_LABELS[grant.status];
                    return (
                      <li key={grant.grantId} className="cd-grant-entry">
                        <div className="cd-grant-entry-head">
                          <span className="badge" data-tone={st.tone}>
                            {st.label}
                          </span>
                          <span className="small muted tabular">
                            Vence: {formatClinicalKnownDate(grant.expiresAt, zone)}
                          </span>
                        </div>
                        <p className="small">
                          {grant.actions.map((a) => GRANT_ACTION_LABELS[a]).join(" · ")}
                        </p>
                        {isOwner && grant.status === "active" && (
                          <div>
                            <button
                              type="button"
                              className="btn btn--subtle small-button"
                              onClick={() => setRevokeTarget(grant)}
                            >
                              <Prohibit size={14} aria-hidden="true" />
                              Revocar
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <div className="dialog-actions">
              <button type="button" className="btn" onClick={onClose}>
                Cerrar
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={revokeTarget !== null}
        onClose={() => setRevokeTarget(null)}
        title="Revocar acceso temporal"
        alert
        initialFocusRef={revokeCancelRef}
        maxWidth={440}
      >
        <p className="muted">
          El paciente perderá de inmediato el acceso con este enlace temporal. Esta acción no se
          puede deshacer.
        </p>
        <div className="dialog-actions">
          <button
            ref={revokeCancelRef}
            type="button"
            className="btn"
            disabled={revoking}
            onClick={() => setRevokeTarget(null)}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={revoking}
            onClick={() => void handleConfirmRevoke()}
          >
            {revoking ? "Revocando…" : "Revocar acceso"}
          </button>
        </div>
      </Modal>
    </>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import { CircleNotch, DownloadSimple, FilePdf, Printer } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  downloadClinicalDocumentsDischargeBundlePdf,
  openClinicalDocumentsDischargeBundlePdf,
  type ClinicalDocumentView,
  type DischargeBundleItem,
} from "../../shared/api/clinical-documents";
import { subscribeSyncUpdates } from "../../shared/api/sync-events";
import {
  ARTIFACT_STATUS_LABELS,
  formatDocumentError,
} from "./document-helpers";
import {
  buildDischargeBundleCandidates,
  type BundleCandidate,
} from "./discharge-bundle-helpers";
import { formatClinicalKnownDate } from "./record-helpers";

export { buildDischargeBundleCandidates, type BundleCandidate };

interface Props {
  open: boolean;
  rows: ClinicalDocumentView[];
  zone: string;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
  onCompleted: (message: string) => void;
}

/** Paquete de Egreso: fusiona en Rust (`lopdf`) los PDFs oficiales preservando QR y formato Carta. */
export default function ClinicalDischargeBundleModal({
  open,
  rows,
  zone,
  onClose,
  onChanged,
  onCompleted,
}: Props) {
  const candidates = useMemo(() => buildDischargeBundleCandidates(rows), [rows]);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [busy, setBusy] = useState<"open" | "download" | null>(null);
  const busyRef = useRef(false);
  const requestGenRef = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  const hasPending = candidates.some((c) => c.status === "pending");
  const candidatesRef = useRef(candidates);
  candidatesRef.current = candidates;

  useEffect(() => {
    requestGenRef.current += 1;
    busyRef.current = false;
    setBusy(null);
    if (!open) return;
    setError(null);
    const list = candidatesRef.current;
    // API renders pending artifacts on demand when downloaded (D03), so both ready and pending are selectable.
    const selectable = list.filter((c) => c.status === "ready" || c.status === "pending");
    const latestDay = selectable[0]?.issuedDate?.slice(0, 10) ?? null;
    const defaultKeys = latestDay
      ? selectable.filter((c) => (c.issuedDate ?? "").slice(0, 10) === latestDay).map((c) => c.key)
      : selectable.map((c) => c.key);
    setSelectedKeys(defaultKeys.length > 0 ? defaultKeys : selectable.map((c) => c.key));
    return () => {
      requestGenRef.current += 1;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !hasPending) return;
    return subscribeSyncUpdates(() => {
      void onChangedRef.current();
    });
  }, [open, hasPending]);

  function toggleKey(key: string) {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  }

  function selectedItems(): DischargeBundleItem[] {
    return candidates
      .filter((c) => selectedKeys.includes(c.key))
      .map((c) => ({ documentId: c.documentId, copyKind: c.copyKind }));
  }

  async function handleOpenBundle() {
    const items = selectedItems();
    if (items.length === 0 || busyRef.current || busy) return;
    const reqGen = ++requestGenRef.current;
    busyRef.current = true;
    setBusy("open");
    setError(null);
    try {
      const res = await openClinicalDocumentsDischargeBundlePdf({ items });
      if (requestGenRef.current !== reqGen) return;
      void onChangedRef.current();
      onCompleted(`Paquete de egreso abierto (${items.length} copia(s) · ${res.fileName}).`);
      onClose();
    } catch (err: unknown) {
      if (requestGenRef.current !== reqGen) return;
      setError(formatDocumentError(err));
    } finally {
      if (requestGenRef.current === reqGen) {
        busyRef.current = false;
        setBusy(null);
      }
    }
  }

  async function handleDownloadBundle() {
    const items = selectedItems();
    if (items.length === 0 || busyRef.current || busy) return;
    const reqGen = ++requestGenRef.current;
    busyRef.current = true;
    setBusy("download");
    setError(null);
    try {
      const file = await downloadClinicalDocumentsDischargeBundlePdf({ items });
      if (requestGenRef.current !== reqGen) return;
      const blob = new Blob([new Uint8Array(file.bytes)], {
        type: file.contentType || "application/pdf",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = file.fileName;
      anchor.style.display = "none";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      void onChangedRef.current();
      onCompleted(`Paquete de egreso descargado (${items.length} copia(s) · ${file.fileName}).`);
      onClose();
    } catch (err: unknown) {
      if (requestGenRef.current !== reqGen) return;
      setError(formatDocumentError(err));
    } finally {
      if (requestGenRef.current === reqGen) {
        busyRef.current = false;
        setBusy(null);
      }
    }
  }

  const readySelectedCount = selectedItems().length;

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      closedBy={busy ? "none" : "any"}
      title="Paquete de egreso (PDF oficial)"
      maxWidth={600}
    >
      <div className="cd-form">
        <p className="muted">
          Concatena localmente los PDF oficiales emitidos conservando firmas, códigos QR y formato
          Carta oficial en un único archivo listo para imprimir.
        </p>

        {error && (
          <p className="notice small" role="alert">
            {error}
          </p>
        )}

        {hasPending && (
          <p className="notice small" role="status">
            Las copias pendientes se generarán automáticamente al abrir o descargar el paquete.
          </p>
        )}

        {candidates.length === 0 ? (
          <p className="muted">No hay documentos emitidos disponibles para el paquete de egreso.</p>
        ) : (
          <fieldset className="cd-fieldset">
            <legend>Copias incluidas ({readySelectedCount} seleccionadas)</legend>
            <div className="cd-radio-group">
              {candidates.map((item) => {
                const disabled = busy !== null;
                const checked = selectedKeys.includes(item.key);
                return (
                  <label key={item.key} className="cd-choice-row cd-bundle-row">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabled}
                      onChange={() => toggleKey(item.key)}
                    />
                    <FilePdf size={16} aria-hidden="true" />
                    <span className="cd-bundle-meta">
                      <strong className="tabular">{item.title}</strong>
                      <span className="small muted">
                        {[
                          item.copyLabel,
                          item.issuedDate ? formatClinicalKnownDate(item.issuedDate, zone) : "",
                          item.status === "pending"
                            ? "Se generará al abrir"
                            : item.status === "failed"
                              ? ARTIFACT_STATUS_LABELS.failed
                              : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}

        <div className="dialog-actions">
          <button type="button" className="btn" disabled={busy !== null} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn"
            disabled={readySelectedCount === 0 || busy !== null}
            onClick={() => void handleDownloadBundle()}
          >
            {busy === "download" ? (
              <CircleNotch size={14} className="spin" aria-hidden="true" />
            ) : (
              <DownloadSimple size={14} aria-hidden="true" />
            )}
            {busy === "download" ? "Combinando…" : "Descargar PDF"}
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={readySelectedCount === 0 || busy !== null}
            onClick={() => void handleOpenBundle()}
          >
            {busy === "open" ? (
              <CircleNotch size={14} className="spin" aria-hidden="true" />
            ) : (
              <Printer size={14} aria-hidden="true" />
            )}
            {busy === "open" ? "Combinando…" : "Abrir / imprimir paquete"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

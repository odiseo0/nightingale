import { ChangeEvent, useEffect, useId, useRef, useState } from "react";
import { DownloadSimple, Eye, Trash, UploadSimple } from "@phosphor-icons/react";
import {
  downloadReportAttachmentContent,
  uploadReportAttachment,
  visibleClinical,
  type EntityView,
  type ReportAttachmentState,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";
import {
  attachmentRowId,
  bytesToBase64,
  formatByteSize,
  partitionReportAttachments,
  resolveAttachmentContentType,
  sha256Hex,
  validateAttachmentFile,
} from "./report-helpers";
import type { DiagnosticInvalidateTarget } from "./ClinicalDiagnosticReportModals";

interface Props {
  patientId: string;
  reportId: string;
  reportValid: boolean;
  writable: boolean;
  rows: EntityView<ReportAttachmentState>[];
  fallbackRow: EntityView<ReportAttachmentState> | null;
  onInvalidate: (target: DiagnosticInvalidateTarget) => void;
  onChanged: () => Promise<void>;
}

interface EphemeralPreview {
  attachmentId: string;
  fileName: string;
  contentType: string;
  objectUrl: string;
  textContent: string | null;
}

/** T30 · Adjuntos privados verificados por huella y tamaño, con descarga y vista previa efímera bajo demanda. */
export default function ClinicalReportAttachmentsPanel({
  patientId,
  reportId,
  reportValid,
  writable,
  rows,
  fallbackRow,
  onInvalidate,
  onChanged,
}: Props) {
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  const previewGenRef = useRef(0);
  const reportIdRef = useRef(reportId);
  reportIdRef.current = reportId;

  const [uploading, setUploading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [preview, setPreview] = useState<EphemeralPreview | null>(null);

  // Revoke ephemeral Object URLs on replacement, report switch, or unmount.
  useEffect(() => {
    return () => {
      if (preview?.objectUrl) {
        URL.revokeObjectURL(preview.objectUrl);
      }
    };
  }, [preview]);

  useEffect(() => {
    setPreview(null);
    setError(null);
    setStatusMessage(null);
    return () => {
      previewGenRef.current += 1;
    };
  }, [reportId]);

  const { valid, invalidated } = partitionReportAttachments(rows, fallbackRow);

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || busyRef.current) return;

    setError(null);
    setStatusMessage(null);

    const resolvedContentType = resolveAttachmentContentType(file);
    const precheck = validateAttachmentFile({
      fileName: file.name,
      contentType: resolvedContentType,
      byteSize: file.size,
    });
    if (!precheck.ok) {
      setError(precheck.message);
      event.target.value = "";
      return;
    }

    const activeReportId = reportId;
    busyRef.current = true;
    setUploading(true);
    try {
      const buffer = await file.arrayBuffer();
      if (reportIdRef.current !== activeReportId) return;
      const bytes = new Uint8Array(buffer);
      const contentBase64 = bytesToBase64(bytes);
      const sha256 = await sha256Hex(bytes);
      if (reportIdRef.current !== activeReportId) return;

      await uploadReportAttachment({
        patientId,
        reportId: activeReportId,
        fileName: file.name,
        contentType: resolvedContentType,
        byteSize: bytes.byteLength,
        sha256,
        contentBase64,
      });
      if (reportIdRef.current !== activeReportId) return;
      setStatusMessage(`Adjunto "${file.name}" guardado en este equipo.`);
      await onChanged();
    } catch (err: unknown) {
      if (reportIdRef.current === activeReportId) {
        setError(clinicalErrorMessage(err));
      }
    } finally {
      busyRef.current = false;
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  async function handleOpenAttachment(
    row: EntityView<ReportAttachmentState>,
    mode: "preview" | "download",
  ) {
    const attachmentId = attachmentRowId(row);
    const state = visibleClinical(row);
    if (!attachmentId || !state || !row.accepted) return;

    const previewGen = mode === "preview" ? ++previewGenRef.current : previewGenRef.current;
    setDownloadingId(attachmentId);
    setError(null);
    setStatusMessage(null);

    try {
      const result = await downloadReportAttachmentContent(patientId, attachmentId);
      if (mode === "preview" && previewGen !== previewGenRef.current) {
        return;
      }
      const rawBytes = new Uint8Array(result.bytes);
      const mime = result.contentType || state.contentType || "application/octet-stream";
      const blob = new Blob([rawBytes], { type: mime });
      const objectUrl = URL.createObjectURL(blob);

      if (mode === "download") {
        const anchor = document.createElement("a");
        anchor.href = objectUrl;
        anchor.download = result.fileName || state.fileName;
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        setStatusMessage(`Archivo "${state.fileName}" descargado y verificado.`);
        return;
      }

      const textContent =
        mime === "text/plain" ? new TextDecoder().decode(rawBytes) : null;
      setPreview({
        attachmentId,
        fileName: result.fileName || state.fileName,
        contentType: mime,
        objectUrl,
        textContent,
      });
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <section className="diagnostic-results" aria-label="Adjuntos del estudio">
      <div className="clinical-history-head">
        <h4>Adjuntos privados</h4>
      </div>

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {statusMessage && (
        <p className="muted" role="status" aria-live="polite">
          {statusMessage}
        </p>
      )}

      {writable && reportValid && (
        <div className="field">
          <label htmlFor={inputId}>
            <UploadSimple size={14} aria-hidden="true" /> Adjuntar archivo al estudio
          </label>
          <input
            ref={fileInputRef}
            id={inputId}
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.txt,application/pdf,image/png,image/jpeg,text/plain"
            disabled={uploading}
            aria-describedby={`${inputId}-hint`}
            onChange={handleFileSelect}
          />
          <small id={`${inputId}-hint`} className="muted">
            {uploading
              ? "Calculando huella SHA-256 y guardando adjunto local…"
              : "PDF, PNG, JPEG o TXT (hasta 15 MB). Se sube automáticamente al sincronizar el estudio. No se extrae texto ni resultados automáticamente."}
          </small>
        </div>
      )}

      {valid.length === 0 ? (
        <p className="muted">No hay adjuntos registrados en este estudio.</p>
      ) : (
        <ul className="diagnostic-attachment-list">
          {valid.map((row) => {
            const state = visibleClinical(row);
            if (!state) return null;
            const id = attachmentRowId(row);
            const isAccepted = Boolean(row.accepted);
            const isImageOrText =
              state.contentType === "image/png" ||
              state.contentType === "image/jpeg" ||
              state.contentType === "text/plain";
            const busy = downloadingId === id;

            return (
              <li key={id}>
                <div className="care-overview">
                  <strong>{state.fileName}</strong>
                  <p className="muted">
                    {state.contentType} · {formatByteSize(state.byteSize)} · Huella{" "}
                    <code>{state.sha256.slice(0, 12)}…</code>
                  </p>
                </div>

                <div className="care-row-end">
                  {isAccepted ? (
                    <>
                      {isImageOrText && (
                        <button
                          type="button"
                          className="btn small-button"
                          disabled={busy}
                          onClick={() => handleOpenAttachment(row, "preview")}
                        >
                          <Eye size={14} aria-hidden="true" />
                          {busy ? "Cargando..." : "Vista previa"}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn small-button"
                        disabled={busy}
                        onClick={() => handleOpenAttachment(row, "download")}
                      >
                        <DownloadSimple size={14} aria-hidden="true" />
                        {busy ? "Descargando..." : "Descargar"}
                      </button>
                    </>
                  ) : row.operations.some((op) => op.status === "failed") ? (
                    <span className="badge" data-tone="amber">
                      Error al subir adjunto
                    </span>
                  ) : null}

                  {writable && reportValid && id && (
                    <button
                      type="button"
                      className="btn small-button"
                      onClick={() =>
                        onInvalidate({
                          kind: "attachment",
                          row,
                          attachmentId: id,
                          title: state.fileName,
                        })
                      }
                    >
                      <Trash size={14} aria-hidden="true" />
                      Anular
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {preview && (
        <div className="diagnostic-attachment-preview">
          <div className="clinical-history-head">
            <strong>{preview.fileName}</strong>
            <div className="group">
              <a
                className="btn small-button"
                href={preview.objectUrl}
                download={preview.fileName}
              >
                <DownloadSimple size={14} aria-hidden="true" />
                Descargar archivo
              </a>
              <button
                type="button"
                className="btn small-button"
                onClick={() => setPreview(null)}
              >
                Cerrar vista previa
              </button>
            </div>
          </div>

          {preview.textContent !== null ? (
            <pre className="diagnostic-attachment-text">
              {preview.textContent}
            </pre>
          ) : (
            <figure className="measurement-figure">
              <img
                className="diagnostic-attachment-image"
                src={preview.objectUrl}
                alt={preview.fileName}
              />
            </figure>
          )}
        </div>
      )}

      {invalidated.length > 0 && (
        <details className="care-disclosure">
          <summary>Adjuntos anulados ({invalidated.length})</summary>
          <ul className="care-entries">
            {invalidated.map((row) => {
              const state = visibleClinical(row);
              if (!state) return null;
              const id = attachmentRowId(row);
              return (
                <li key={id}>
                  <div>
                    <strong>{state.fileName}</strong>
                    {state.correctionReason && (
                      <p className="muted">Motivo: {state.correctionReason}</p>
                    )}
                  </div>
                  <span className="badge" data-tone="neutral">
                    Anulado
                  </span>
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </section>
  );
}

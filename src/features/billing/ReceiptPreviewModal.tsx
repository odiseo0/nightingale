import { useEffect, useRef, useState } from "react";
import { CircleNotch, DownloadSimple, Printer, WarningCircle } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import { downloadPaymentReceipt } from "../../shared/api/billing";
import { billingErrorMessage } from "./presentation";

interface Props {
  open: boolean;
  paymentId: string | null;
  onClose: () => void;
}

export default function ReceiptPreviewModal({ open, paymentId, onClose }: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState("comprobante.pdf");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!open || !paymentId) {
      setUrl(null);
      setError(null);
      setLoading(false);
      return;
    }
    let activeUrl: string | null = null;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setUrl(null);
    downloadPaymentReceipt(paymentId)
      .then((content) => {
        if (cancelled) return;
        const blob = new Blob([new Uint8Array(content.bytes)], {
          type: content.contentType || "application/pdf",
        });
        activeUrl = URL.createObjectURL(blob);
        setFileName(content.fileName || `comprobante-${paymentId}.pdf`);
        setUrl(activeUrl);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(billingErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
      setUrl(null);
    };
  }, [open, paymentId]);

  function handleDownload() {
    if (!url) return;
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  return (
    <Modal open={open} title="Comprobante de pago" onClose={onClose} maxWidth={760}>
      <div className="billing-stack">
        {loading && (
          <p className="muted" role="status">
            <CircleNotch size={16} className="spin" aria-hidden="true" /> Cargando comprobante PDF…
          </p>
        )}
        {error && (
          <div className="billing-notice billing-notice--error" role="alert">
            <WarningCircle size={18} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        {url && (
          <iframe
            ref={iframeRef}
            src={url}
            title={`Comprobante ${fileName}`}
            className="billing-preview-frame"
          />
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cerrar
          </button>
          {url && (
            <>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  try {
                    const frameWin = iframeRef.current?.contentWindow;
                    if (frameWin) {
                      frameWin.focus();
                      frameWin.print();
                    } else {
                      handleDownload();
                    }
                  } catch {
                    handleDownload();
                  }
                }}
              >
                <Printer size={16} aria-hidden="true" /> Imprimir
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={handleDownload}
              >
                <DownloadSimple size={16} aria-hidden="true" /> Descargar PDF
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

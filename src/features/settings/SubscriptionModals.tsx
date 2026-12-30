import type { RefObject } from "react";
import { CircleNotch, DownloadSimple, WarningCircle } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import type {
  SubscriptionPlanCode,
  SubscriptionReportDetailView,
} from "../../shared/api/subscriptions";
import { formatIsoDate, formatMoney } from "../billing/presentation";

interface Props {
  detailOpen: boolean;
  detailLoading: boolean;
  detailError: string | null;
  detail: SubscriptionReportDetailView | null;
  detailEvidenceUrl: string | null;
  detailEvidenceType: string;
  detailEvidenceName: string;
  reportStatusMeta: Record<string, { label: string; tone: "green" | "amber" | "red" | "neutral" }>;
  planLabels: Record<SubscriptionPlanCode, string>;
  formatDate: (iso: string | null | undefined) => string;
  onCloseDetail: () => void;
  confirmAction: "change_plan" | "cancel" | null;
  targetPlan: SubscriptionPlanCode;
  actionError: string | null;
  actionBusy: boolean;
  safeCancelRef: RefObject<HTMLButtonElement | null>;
  onCloseConfirm: () => void;
  onConfirmAction: () => void;
}

export default function SubscriptionModals({
  detailOpen,
  detailLoading,
  detailError,
  detail,
  detailEvidenceUrl,
  detailEvidenceType,
  detailEvidenceName,
  reportStatusMeta,
  planLabels,
  formatDate,
  onCloseDetail,
  confirmAction,
  targetPlan,
  actionError,
  actionBusy,
  safeCancelRef,
  onCloseConfirm,
  onConfirmAction,
}: Props) {
  return (
    <>
      <Modal
        open={detailOpen}
        title="Detalle del reporte de suscripción"
        maxWidth={720}
        onClose={onCloseDetail}
      >
        {detailError && (
          <div className="billing-notice billing-notice--error" role="alert">
            <WarningCircle size={16} aria-hidden="true" /> <span>{detailError}</span>
          </div>
        )}
        {detailLoading ? (
          <p className="muted" role="status">
            <CircleNotch size={16} className="spin" aria-hidden="true" /> Cargando detalle…
          </p>
        ) : detail ? (
          <div className="billing-stack">
            <dl className="clinical-entry-fields">
              <div>
                <dt>Estado</dt>
                <dd>{reportStatusMeta[detail.status]?.label ?? detail.status}</dd>
              </div>
              <div>
                <dt>Monto declarado</dt>
                <dd className="tabular-nums">
                  {formatMoney(detail.declared.amount.amount, detail.declared.amount.currency)}
                </dd>
              </div>
              <div>
                <dt>Fecha</dt>
                <dd className="tabular-nums">{formatIsoDate(detail.declared.paidOn)}</dd>
              </div>
              <div>
                <dt>Método</dt>
                <dd>{detail.declared.method}</dd>
              </div>
              {detail.review?.grantedPeriod && (
                <div>
                  <dt>Período otorgado</dt>
                  <dd className="tabular-nums">
                    {formatDate(detail.review.grantedPeriod.startsAt)} –{" "}
                    {formatDate(detail.review.grantedPeriod.endsAt)}
                  </dd>
                </div>
              )}
              {detail.review?.reason && (
                <div>
                  <dt>Motivo de revisión</dt>
                  <dd>{detail.review.reason}</dd>
                </div>
              )}
            </dl>
            {detailEvidenceUrl && (
              <div className="billing-stack">
                <div className="billing-pagination">
                  <span className="small muted">Comprobante adjunto</span>
                  <a
                    href={detailEvidenceUrl}
                    download={detailEvidenceName}
                    className="btn small-button"
                  >
                    <DownloadSimple size={14} aria-hidden="true" /> Descargar
                  </a>
                </div>
                {detailEvidenceType.startsWith("image/") ? (
                  <img
                    src={detailEvidenceUrl}
                    alt="Comprobante de pago de suscripción"
                    className="billing-preview-image"
                  />
                ) : (
                  <iframe
                    src={detailEvidenceUrl}
                    title="Comprobante PDF de suscripción"
                    className="billing-preview-frame"
                  />
                )}
              </div>
            )}
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={onCloseDetail}>
                Cerrar
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={confirmAction !== null}
        title={
          confirmAction === "change_plan" ? "Confirmar cambio de plan" : "Cancelar suscripción"
        }
        alert
        initialFocusRef={safeCancelRef}
        maxWidth={460}
        onClose={onCloseConfirm}
      >
        {actionError && (
          <div className="billing-notice billing-notice--error" role="alert">
            <WarningCircle size={16} aria-hidden="true" /> <span>{actionError}</span>
          </div>
        )}
        <p className="muted">
          {confirmAction === "change_plan"
            ? `Se solicitará cambiar el plan actual a ${planLabels[targetPlan] ?? targetPlan}.`
            : "La suscripción pasará a estado cancelado. Podrás reactivarla mediante un nuevo reporte de pago."}
        </p>
        <div className="dialog-actions">
          <button
            ref={safeCancelRef}
            type="button"
            className="btn"
            disabled={actionBusy}
            onClick={onCloseConfirm}
          >
            Volver
          </button>
          <button
            type="button"
            className={confirmAction === "cancel" ? "btn btn--danger" : "btn btn--primary"}
            disabled={actionBusy}
            onClick={onConfirmAction}
          >
            {actionBusy ? "Procesando…" : "Confirmar"}
          </button>
        </div>
      </Modal>
    </>
  );
}

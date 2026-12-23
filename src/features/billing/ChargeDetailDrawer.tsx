import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  CheckCircle,
  CircleNotch,
  LinkSimple,
  Money,
  Prohibit,
  Receipt,
  WarningCircle,
  XCircle,
} from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  cancelBillingCharge,
  getLocalCharge,
  getRemoteCharge,
  issueBillingCharge,
  listLocalPayments,
  type BillingAccessView,
  type BillingCurrency,
  type ChargeDetailView,
  type ChargePaymentEntry,
  type ChargeView,
} from "../../shared/api/billing";
import {
  BALANCE_STATE_LABELS,
  billingErrorMessage,
  CHARGE_HISTORY_ACTION_LABELS,
  CHARGE_STATUS_LABELS,
  formatIsoDate,
  formatIsoDateTime,
  formatMoney,
  generateUuidV7,
  isOfflineConnectivityError,
  PAYMENT_ORIGIN_LABELS,
  PAYMENT_STATUS_LABELS,
  PRICE_SOURCE_LABELS,
} from "./presentation";
import DirectPaymentModal from "./DirectPaymentModal";
import AnnulPaymentModal from "./AnnulPaymentModal";
import ReceiptPreviewModal from "./ReceiptPreviewModal";
import BillingGrantModal from "./BillingGrantModal";

function chargeMutationError(code: string | null, status: string | null, fallback: string): string {
  if (status === "retryable_failure") {
    return "No se pudo confirmar la operación temporalmente. Puedes reintentar con seguridad.";
  }
  switch (code) {
    case "CHARGE_HAS_ACTIVE_PAYMENTS":
      return "No puedes cancelar un cargo con pagos activos. Anula los registros de pago primero.";
    case "CHARGE_NOT_DRAFT":
      return "El cargo ya fue emitido o cancelado.";
    case "CHARGE_NOT_ISSUED":
      return "Solo los cargos emitidos admiten esta acción.";
    case "SUBSCRIPTION_SUSPENDED":
      return "La cuenta se encuentra suspendida comercialmente. Regulariza la suscripción para continuar.";
    case "VERSION_CONFLICT":
      return "El cargo cambió en el servidor. Actualiza la vista e inténtalo de nuevo.";
    case "IDEMPOTENCY_CONFLICT":
      return "Ya existe una operación con el mismo identificador y datos distintos.";
    case "PERMISSION_DENIED":
      return "No tienes permisos para realizar esta acción.";
    case "NOT_FOUND":
      return "El cargo no está disponible en esta cuenta.";
    case "VALIDATION_ERROR":
      return "Revisa los datos ingresados e inténtalo de nuevo.";
    default:
      return fallback;
  }
}

interface Props {
  open: boolean;
  charge: ChargeView | null;
  access: BillingAccessView;
  onClose: () => void;
  onChanged: (message: string) => void;
}

export default function ChargeDetailDrawer({ open, charge, access, onClose, onChanged }: Props) {
  const [detail, setDetail] = useState<ChargeDetailView | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [cancelMode, setCancelMode] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [directOpen, setDirectOpen] = useState(false);
  const [annulTarget, setAnnulTarget] = useState<ChargePaymentEntry | null>(null);
  const [receiptPaymentId, setReceiptPaymentId] = useState<string | null>(null);
  const [grantsOpen, setGrantsOpen] = useState(false);
  const [offlineDetail, setOfflineDetail] = useState(false);
  const reqRef = useRef(0);
  const detailChargeIdRef = useRef<string | null>(null);
  const issueOpRef = useRef<{ key: string; id: string } | null>(null);
  const cancelOpRef = useRef<{ key: string; id: string } | null>(null);
  const chargeId = charge?.chargeId ?? null;

  const loadDetail = useCallback(async () => {
    if (!chargeId) return;
    const reqId = ++reqRef.current;
    setLoading(true);
    setError(null);
    setOfflineDetail(false);
    try {
      const loaded = await getRemoteCharge(chargeId);
      if (reqRef.current === reqId) {
        detailChargeIdRef.current = loaded.chargeId;
        setDetail(loaded);
      }
    } catch (err: unknown) {
      if (reqRef.current !== reqId) return;
      if (isOfflineConnectivityError(err) && access.billingRead) {
        try {
          const [localCharge, localPayments] = await Promise.all([
            getLocalCharge(chargeId),
            listLocalPayments(chargeId),
          ]);
          if (reqRef.current !== reqId) return;
          if (localCharge) {
            detailChargeIdRef.current = localCharge.chargeId;
            setDetail({
              ...localCharge,
              history: [],
              payments: localPayments.map((p) => ({
                paymentId: p.paymentId,
                origin: p.origin,
                amount: p.amount,
                currency: p.currency,
                sourceAmount: null,
                exchangeRate: null,
                exchangeRateDate: null,
                exchangeRateSource: null,
                paidOn: p.paidOn,
                method: "—",
                referenceLast4: null,
                evidenceNote: null,
                status: p.status,
                registeredBy: p.registeredBy,
                annulledAt: null,
                annulmentReason: null,
                createdAt: p.updatedAt,
                version: p.version,
              })),
            });
            setOfflineDetail(true);
            setCancelMode(false);
            return;
          }
        } catch {
          // Fall through to showing the original connectivity error.
        }
      }
      if (detailChargeIdRef.current !== chargeId) {
        setDetail(null);
      }
      setError(billingErrorMessage(err));
    } finally {
      if (reqRef.current === reqId) setLoading(false);
    }
  }, [chargeId, access.billingRead]);

  useEffect(() => {
    reqRef.current += 1;
    detailChargeIdRef.current = null;
    setDetail(null);
    setError(null);
    setNotice(null);
    setOfflineDetail(false);
    setCancelMode(false);
    setCancelReason("");
    setDirectOpen(false);
    setAnnulTarget(null);
    setReceiptPaymentId(null);
    setGrantsOpen(false);
    issueOpRef.current = null;
    cancelOpRef.current = null;
  }, [open, chargeId]);

  useEffect(() => {
    if (!open || !chargeId) return;
    void loadDetail();
  }, [open, chargeId, loadDetail]);

  const current = detail && chargeId && detail.chargeId === chargeId ? detail : charge;

  async function handleIssue() {
    if (!current || busy) return;
    const payloadKey = `${current.chargeId}:${current.version}`;
    if (!issueOpRef.current || issueOpRef.current.key !== payloadKey) {
      issueOpRef.current = { key: payloadKey, id: generateUuidV7() };
    }
    setBusy(true);
    setError(null);
    try {
      const result = await issueBillingCharge(
        current.chargeId,
        current.version,
        issueOpRef.current.id,
      );
      if (result.status === "accepted") {
        issueOpRef.current = null;
        setNotice("Cargo emitido correctamente.");
        onChanged("Cargo emitido correctamente.");
        await loadDetail();
      } else {
        if (result.status !== "retryable_failure") {
          issueOpRef.current = null;
        }
        setError(
          chargeMutationError(
            result.code,
            result.status,
            "No se pudo emitir el cargo. Verifica el estado e inténtalo nuevamente.",
          ),
        );
      }
    } catch (err: unknown) {
      setError(billingErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel(event: FormEvent) {
    event.preventDefault();
    if (!current || busy) return;
    const trimmedReason = cancelReason.trim();
    if (!trimmedReason) {
      setError("Indica el motivo de cancelación del cargo.");
      return;
    }
    const payloadKey = `${current.chargeId}:${current.version}:${trimmedReason}`;
    if (!cancelOpRef.current || cancelOpRef.current.key !== payloadKey) {
      cancelOpRef.current = { key: payloadKey, id: generateUuidV7() };
    }
    setBusy(true);
    setError(null);
    try {
      const result = await cancelBillingCharge(
        current.chargeId,
        current.version,
        trimmedReason,
        cancelOpRef.current.id,
      );
      if (result.status === "accepted") {
        cancelOpRef.current = null;
        setCancelMode(false);
        setCancelReason("");
        setNotice("Cargo cancelado.");
        onChanged("Cargo cancelado.");
        await loadDetail();
      } else {
        if (result.status !== "retryable_failure") {
          cancelOpRef.current = null;
        }
        setError(
          chargeMutationError(
            result.code,
            result.status,
            "No se pudo cancelar el cargo. Anula primero los pagos activos si existen.",
          ),
        );
      }
    } catch (err: unknown) {
      setError(billingErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Modal
        open={open && current !== null}
        title="Detalle del cargo"
        closedBy={busy ? "none" : "any"}
        onClose={() => {
          if (!busy) onClose();
        }}
        maxWidth={780}
      >
        {current && (
          <div className="billing-stack">
            {notice && (
              <div className="billing-notice" role="status">
                {notice}
              </div>
            )}
            {offlineDetail && (
              <div className="billing-notice billing-notice--warn" role="status">
                <span>
                  Mostrando la copia local sincronizada del cargo y sus pagos. El historial completo
                  y las acciones en línea requieren conexión.
                </span>
                <button
                  type="button"
                  className="btn btn--subtle"
                  disabled={loading || busy}
                  onClick={() => void loadDetail()}
                >
                  Reintentar en línea
                </button>
              </div>
            )}
            {error && (
              <div className="billing-notice billing-notice--error" role="alert">
                <WarningCircle size={18} aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="billing-compare-grid">
              <div className="billing-compare-box">
                <h3>Cargo</h3>
                <dl className="billing-dl">
                  <div className="billing-kv">
                    <dt>Descripción</dt>
                    <dd>{current.description}</dd>
                  </div>
                  <div className="billing-kv">
                    <dt>Estado</dt>
                    <dd>{CHARGE_STATUS_LABELS[current.status]}</dd>
                  </div>
                  <div className="billing-kv">
                    <dt>Origen del precio</dt>
                    <dd>{PRICE_SOURCE_LABELS[current.priceSource]}</dd>
                  </div>
                  <div className="billing-kv">
                    <dt>Monto total</dt>
                    <dd>{formatMoney(current.amount, current.currency)}</dd>
                  </div>
                </dl>
              </div>
              <div className="billing-compare-box">
                <h3>Saldo</h3>
                <dl className="billing-dl">
                  <div className="billing-kv">
                    <dt>Estado del saldo</dt>
                    <dd>{BALANCE_STATE_LABELS[current.balance.state]}</dd>
                  </div>
                  <div className="billing-kv">
                    <dt>Pagado</dt>
                    <dd>{formatMoney(current.balance.paid, current.currency)}</dd>
                  </div>
                  <div className="billing-kv">
                    <dt>Pendiente</dt>
                    <dd>{formatMoney(current.balance.outstanding, current.currency)}</dd>
                  </div>
                  <div className="billing-kv">
                    <dt>Emitido</dt>
                    <dd>{formatIsoDateTime(current.issuedAt)}</dd>
                  </div>
                </dl>
              </div>
            </div>

            <div className="billing-actions-row">
              {access.billingCharges && current.status === "draft" && (
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={busy || offlineDetail}
                  onClick={() => void handleIssue()}
                >
                  <CheckCircle size={16} aria-hidden="true" /> Emitir cargo
                </button>
              )}
              {access.billingReview &&
                current.status === "issued" &&
                current.balance.state !== "paid" && (
                  <button
                    type="button"
                    className="btn btn--primary"
                    disabled={busy || offlineDetail}
                    onClick={() => setDirectOpen(true)}
                  >
                    <Money size={16} aria-hidden="true" /> Registrar pago directo
                  </button>
                )}
              {(access.billingRead || access.billingReview) && current.status === "issued" && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy || offlineDetail}
                  onClick={() => setGrantsOpen(true)}
                >
                  <LinkSimple size={16} aria-hidden="true" /> Enlaces de pago
                </button>
              )}
              {access.billingCharges && current.status === "issued" && !cancelMode && (
                <button
                  type="button"
                  className="btn btn--danger"
                  disabled={busy || offlineDetail}
                  onClick={() => setCancelMode(true)}
                >
                  <XCircle size={16} aria-hidden="true" /> Cancelar cargo
                </button>
              )}
            </div>

            {cancelMode && (
              <form
                className="billing-compare-box"
                noValidate
                onSubmit={(e) => void handleCancel(e)}
              >
                <h3>Confirmar cancelación del cargo</h3>
                <p className="billing-basis-note">
                  Solo es posible cancelar cargos sin pagos activos. El historial se conservará.
                </p>
                <div className="field">
                  <label htmlFor="cancel-charge-reason">Motivo de cancelación</label>
                  <input
                    id="cancel-charge-reason"
                    type="text"
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                  />
                </div>
                <div className="billing-actions-row">
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => setCancelMode(false)}
                  >
                    Mantener cargo
                  </button>
                  <button type="submit" className="btn btn--danger" disabled={busy || offlineDetail}>
                    Confirmar cancelación
                  </button>
                </div>
              </form>
            )}

            {loading && (
              <p className="muted" role="status">
                <CircleNotch size={14} className="spin" aria-hidden="true" /> Cargando pagos e
                historial…
              </p>
            )}

            {detail && (
              <>
                <div className="billing-stack">
                  <h3 className="billing-section-title">Pagos registrados</h3>
                  {detail.payments.length === 0 ? (
                    <p className="muted">No hay pagos registrados para este cargo.</p>
                  ) : (
                    <div
                      className="table-scroll"
                      tabIndex={0}
                      role="region"
                      aria-label="Pagos del cargo"
                    >
                      <table className="data-table data-table--cards">
                        <thead>
                          <tr>
                            <th scope="col">Fecha</th>
                            <th scope="col">Origen</th>
                            <th scope="col">Método y referencia</th>
                            <th scope="col">Monto</th>
                            <th scope="col">Estado</th>
                            <th scope="col">Acciones</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detail.payments.map((payment) => (
                            <tr key={payment.paymentId}>
                              <th scope="row" data-label="Fecha" className="tabular-nums">
                                {formatIsoDate(payment.paidOn)}
                              </th>
                              <td data-label="Origen">{PAYMENT_ORIGIN_LABELS[payment.origin]}</td>
                              <td data-label="Método y referencia">
                                <span>{payment.method}</span>
                                {payment.referenceLast4 ? (
                                  <span className="tabular-nums"> · ****{payment.referenceLast4}</span>
                                ) : null}
                                {payment.exchangeRate ? (
                                  <div className="small muted tabular-nums">
                                    {payment.sourceAmount ? `Original: Bs. ${payment.sourceAmount} · ` : ""}
                                    Tasa {payment.exchangeRateSource ?? "BCV"}: {payment.exchangeRate}{" "}
                                    ({payment.exchangeRateDate ?? "—"})
                                  </div>
                                ) : null}
                                {payment.evidenceNote ? (
                                  <div className="small muted">{payment.evidenceNote}</div>
                                ) : null}
                              </td>
                              <td data-label="Monto" className="tabular-nums">
                                {formatMoney(payment.amount, payment.currency as BillingCurrency)}
                              </td>
                              <td data-label="Estado">
                                <span>{PAYMENT_STATUS_LABELS[payment.status]}</span>
                                {payment.status === "annulled" && (
                                  <div className="small muted">
                                    {payment.annulmentReason ?? "Sin motivo"}
                                    {payment.annulledAt ? (
                                      <>
                                        {" · "}
                                        <span className="tabular-nums">
                                          {formatIsoDateTime(payment.annulledAt)}
                                        </span>
                                      </>
                                    ) : null}
                                  </div>
                                )}
                              </td>
                              <td data-label="Acciones">
                                <div className="billing-actions-row">
                                  <button
                                    type="button"
                                    className="btn btn--subtle"
                                    disabled={offlineDetail}
                                    onClick={() => setReceiptPaymentId(payment.paymentId)}
                                  >
                                    <Receipt size={14} aria-hidden="true" /> PDF
                                  </button>
                                  {access.billingReview && payment.status === "active" && (
                                    <button
                                      type="button"
                                      className="btn btn--subtle"
                                      disabled={offlineDetail}
                                      onClick={() => setAnnulTarget(payment)}
                                    >
                                      <Prohibit size={14} aria-hidden="true" /> Anular
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="billing-stack">
                  <h3 className="billing-section-title">Historial del cargo</h3>
                  {detail.history.length === 0 ? (
                    <p className="muted">
                      {offlineDetail
                        ? "El historial completo no está disponible sin conexión."
                        : "Sin entradas de historial."}
                    </p>
                  ) : (
                    <ul className="billing-history-list">
                      {detail.history.map((entry) => (
                        <li key={entry.entryId} className="billing-history-item">
                          <strong>{CHARGE_HISTORY_ACTION_LABELS[entry.action] ?? entry.action}</strong>{" "}
                          · <span className="tabular-nums">v{entry.chargeVersion}</span> ·{" "}
                          <span className="tabular-nums">{formatIsoDateTime(entry.createdAt)}</span>
                          {entry.reason ? ` — ${entry.reason}` : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            )}

            <div className="dialog-actions">
              <button type="button" className="btn" disabled={busy} onClick={onClose}>
                Cerrar
              </button>
            </div>
          </div>
        )}
      </Modal>

      <DirectPaymentModal
        open={directOpen}
        charge={current}
        onClose={() => setDirectOpen(false)}
        onSaved={(msg) => {
          setNotice(msg);
          onChanged(msg);
          void loadDetail();
        }}
      />

      <AnnulPaymentModal
        open={annulTarget !== null}
        payment={annulTarget}
        onClose={() => setAnnulTarget(null)}
        onAnnulled={(msg) => {
          setNotice(msg);
          onChanged(msg);
          void loadDetail();
        }}
      />

      <ReceiptPreviewModal
        open={receiptPaymentId !== null}
        paymentId={receiptPaymentId}
        onClose={() => setReceiptPaymentId(null)}
      />

      <BillingGrantModal
        open={grantsOpen}
        charge={current}
        canManage={access.billingReview}
        onClose={() => setGrantsOpen(false)}
      />
    </>
  );
}

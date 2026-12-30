import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Check,
  CircleNotch,
  DownloadSimple,
  Warning,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import {
  approveBillingReport,
  downloadReportEvidence,
  getBillingReport,
  getRemoteCharge,
  listBillingExchangeRates,
  rejectBillingReport,
  type BillingAccessView,
  type BillingCurrency,
  type BillingRateView,
  type ChargeDetailView,
  type ReviewDetailView,
} from "../../shared/api/billing";
import { getPatient, visibleOf } from "../../shared/api/patients";
import BcvRatePreviewBanner from "./BcvRatePreviewBanner";
import {
  billingErrorMessage,
  convertVesToUsdExact,
  formatIsoDate,
  formatIsoDateTime,
  formatMoney,
  generateUuidV7,
  isDecimalInputValid,
  normalizeDecimalInput,
  REPORT_STATUS_LABELS,
} from "./presentation";

interface Props {
  open: boolean;
  reportId: string | null;
  access: BillingAccessView;
  nextPendingReportId?: string | null;
  onClose: () => void;
  onDecided: (message: string) => void;
  onApprovedAndNext?: (message: string, nextReportId: string) => void;
}

export default function ReviewDetailModal({
  open,
  reportId,
  access,
  nextPendingReportId = null,
  onClose,
  onDecided,
  onApprovedAndNext,
}: Props) {
  const [detail, setDetail] = useState<ReviewDetailView | null>(null);
  const [charge, setCharge] = useState<ChargeDetailView | null>(null);
  const [patientName, setPatientName] = useState<string | null>(null);
  const [rates, setRates] = useState<BillingRateView[]>([]);
  const [ratesLoading, setRatesLoading] = useState(false);
  const [ratesError, setRatesError] = useState<string | null>(null);
  const [ratesReloadTick, setRatesReloadTick] = useState(0);
  const [evidenceUrl, setEvidenceUrl] = useState<string | null>(null);
  const [evidenceType, setEvidenceType] = useState<string>("");
  const [evidenceFileName, setEvidenceFileName] = useState<string>("comprobante");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [verifiedPaidOn, setVerifiedPaidOn] = useState("");
  const [verifiedAmount, setVerifiedAmount] = useState("");
  const [verifiedCurrency, setVerifiedCurrency] = useState<BillingCurrency>("USD");
  const [method, setMethod] = useState("");
  const [referenceLast4, setReferenceLast4] = useState("");
  const [internalNote, setInternalNote] = useState("");
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectReason, setRejectReason] = useState("");

  const approveOpRef = useRef<{ key: string; id: string } | null>(null);
  const rejectOpRef = useRef<{ key: string; id: string } | null>(null);

  useEffect(() => {
    if (!open || !reportId) {
      setDetail(null);
      setCharge(null);
      setPatientName(null);
      setRates([]);
      setRatesError(null);
      setEvidenceUrl(null);
      setEvidenceType("");
      setRejectMode(false);
      setRejectReason("");
      setInternalNote("");
      setError(null);
      approveOpRef.current = null;
      rejectOpRef.current = null;
      return;
    }
    let activeUrl: string | null = null;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setDetail(null);
    setCharge(null);
    setPatientName(null);
    setEvidenceUrl(null);
    setRejectMode(false);
    setRejectReason("");
    setInternalNote("");
    approveOpRef.current = null;
    rejectOpRef.current = null;

    getBillingReport(reportId)
      .then((loaded) => {
        if (cancelled) return;
        setDetail(loaded);
        setVerifiedPaidOn(loaded.declared.paidOn);
        setVerifiedAmount(loaded.declared.amount);
        setVerifiedCurrency(loaded.declared.currency);
        setMethod(loaded.declared.method);
        setReferenceLast4(loaded.declared.referenceLast4 ?? "");

        const contextWork = Promise.all([
          getRemoteCharge(loaded.chargeId)
            .then((loadedCharge) => {
              if (!cancelled) setCharge(loadedCharge);
            })
            .catch(() => undefined),
          getPatient(loaded.patientId)
            .then((row) => {
              const visible = visibleOf(row);
              if (!cancelled && visible?.fullName) setPatientName(visible.fullName);
            })
            .catch(() => undefined),
        ]);

        const evidenceWork = loaded.evidence
          ? downloadReportEvidence(reportId)
              .then((content) => {
                if (cancelled) return;
                const blob = new Blob([new Uint8Array(content.bytes)], {
                  type: content.contentType,
                });
                activeUrl = URL.createObjectURL(blob);
                setEvidenceType(content.contentType);
                setEvidenceFileName(content.fileName || `comprobante-${reportId}`);
                setEvidenceUrl(activeUrl);
              })
              .catch((err: unknown) => {
                if (!cancelled) {
                  setError(`No se pudo cargar el comprobante adjunto: ${billingErrorMessage(err)}`);
                }
              })
          : Promise.resolve();

        return Promise.all([contextWork, evidenceWork]);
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
      setEvidenceUrl(null);
    };
  }, [open, reportId]);

  const validVerifiedPaidOn = /^\d{4}-\d{2}-\d{2}$/.test(verifiedPaidOn);

  useEffect(() => {
    if (
      !open ||
      !detail ||
      detail.status !== "pending" ||
      !access.billingReview ||
      !charge ||
      charge.currency !== "USD" ||
      verifiedCurrency !== "VES" ||
      !validVerifiedPaidOn
    ) {
      setRates([]);
      setRatesError(null);
      setRatesLoading(false);
      return;
    }
    let cancelled = false;
    setRates([]);
    setRatesLoading(true);
    setRatesError(null);
    listBillingExchangeRates({ shows: 100, until: verifiedPaidOn })
      .then((page) => {
        if (!cancelled) {
          setRates(page.items);
          setRatesError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setRates([]);
          setRatesError(billingErrorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled) setRatesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    open,
    detail?.status,
    access.billingReview,
    charge?.chargeId,
    charge?.currency,
    verifiedCurrency,
    verifiedPaidOn,
    validVerifiedPaidOn,
    ratesReloadTick,
  ]);

  const applicableRate =
    charge?.currency === "USD" && verifiedCurrency === "VES"
      ? rates.find((r) => r.rateDate <= verifiedPaidOn) ?? null
      : null;

  const convertedPreview =
    applicableRate && isDecimalInputValid(verifiedAmount, false, 2)
      ? convertVesToUsdExact(normalizeDecimalInput(verifiedAmount, 2), applicableRate.rateVesPerUsd)
      : null;

  const roundsToZeroUsd = convertedPreview === "0.00";
  const isUnsupportedConversion = charge?.currency === "VES" && verifiedCurrency === "USD";

  function handleDownloadEvidence() {
    if (!evidenceUrl) return;
    const link = document.createElement("a");
    link.href = evidenceUrl;
    link.download = evidenceFileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  async function handleApprove(advanceNext: boolean) {
    if (!detail || busy) return;
    if (charge?.currency === "USD" && verifiedCurrency === "VES" && ratesLoading) return;
    setError(null);
    if (isUnsupportedConversion) {
      setError("Los cargos en VES no admiten conversión automática desde USD.");
      return;
    }
    if (!verifiedPaidOn || !/^\d{4}-\d{2}-\d{2}$/.test(verifiedPaidOn)) {
      setError("Indica una fecha verificada válida.");
      return;
    }
    if (!isDecimalInputValid(verifiedAmount, false, 2)) {
      setError("El monto verificado debe ser mayor a cero (hasta 2 decimales).");
      return;
    }
    if (charge?.currency === "USD" && verifiedCurrency === "VES" && !applicableRate) {
      setError("No hay tasa BCV disponible para esa fecha verificada. Reintenta o cambia la fecha antes de aprobar.");
      return;
    }
    if (charge?.currency === "USD" && verifiedCurrency === "VES" && roundsToZeroUsd) {
      setError("El monto verificado en VES redondea a $0.00 USD con la tasa BCV aplicable.");
      return;
    }
    const trimmedRef = referenceLast4.trim();
    if (trimmedRef && !/^\d{4}$/.test(trimmedRef)) {
      setError("La referencia debe tener exactamente los últimos 4 dígitos.");
      return;
    }
    const trimmedMethod = method.trim();
    if (!trimmedMethod) {
      setError("Indica el método verificado.");
      return;
    }
    const normalizedAmount = normalizeDecimalInput(verifiedAmount, 2);
    const trimmedNote = internalNote.trim() || null;
    const payloadKey = JSON.stringify({
      reportId: detail.reportId,
      expectedVersion: detail.version,
      verifiedPaidOn,
      verifiedAmount: normalizedAmount,
      verifiedCurrency,
      method: trimmedMethod,
      referenceLast4: trimmedRef || null,
      internalNote: trimmedNote,
    });
    if (!approveOpRef.current || approveOpRef.current.key !== payloadKey) {
      approveOpRef.current = { key: payloadKey, id: generateUuidV7() };
    }
    setBusy(true);
    try {
      await approveBillingReport({
        reportId: detail.reportId,
        operationId: approveOpRef.current.id,
        expectedVersion: detail.version,
        verifiedPaidOn,
        verifiedAmount: normalizedAmount,
        verifiedCurrency,
        method: trimmedMethod,
        referenceLast4: trimmedRef || null,
        internalNote: trimmedNote,
      });
      approveOpRef.current = null;
      if (advanceNext && nextPendingReportId && onApprovedAndNext) {
        onApprovedAndNext("Reporte aprobado. Abriendo el siguiente pendiente.", nextPendingReportId);
      } else {
        onDecided("Reporte aprobado y pago registrado.");
        onClose();
      }
    } catch (err: unknown) {
      setError(billingErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleReject(event: FormEvent) {
    event.preventDefault();
    if (!detail || busy) return;
    setError(null);
    const trimmedReason = rejectReason.trim();
    if (!trimmedReason) {
      setError("Indica el motivo del rechazo para el paciente.");
      return;
    }
    const trimmedNote = internalNote.trim() || null;
    const payloadKey = JSON.stringify({
      reportId: detail.reportId,
      expectedVersion: detail.version,
      reason: trimmedReason,
      internalNote: trimmedNote,
    });
    if (!rejectOpRef.current || rejectOpRef.current.key !== payloadKey) {
      rejectOpRef.current = { key: payloadKey, id: generateUuidV7() };
    }
    setBusy(true);
    try {
      await rejectBillingReport({
        reportId: detail.reportId,
        operationId: rejectOpRef.current.id,
        expectedVersion: detail.version,
        reason: trimmedReason,
        internalNote: trimmedNote,
      });
      rejectOpRef.current = null;
      onDecided("Reporte rechazado. El paciente podrá enviar un nuevo comprobante.");
      onClose();
    } catch (err: unknown) {
      setError(billingErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const approveDisabled =
    busy ||
    isUnsupportedConversion ||
    (charge?.currency === "USD" &&
      verifiedCurrency === "VES" &&
      (ratesLoading || !applicableRate || roundsToZeroUsd));

  const reviewDetailsBlock = detail ? (
    <div className="billing-stack">
      <div className="billing-compare-box">
        <h3>Declarado por el paciente (inmutable)</h3>
        <dl className="billing-dl">
          <div className="billing-kv">
            <dt>Estado</dt>
            <dd>{REPORT_STATUS_LABELS[detail.status]}</dd>
          </div>
          <div className="billing-kv">
            <dt>Fecha</dt>
            <dd>{formatIsoDate(detail.declared.paidOn)}</dd>
          </div>
          <div className="billing-kv">
            <dt>Monto</dt>
            <dd>{formatMoney(detail.declared.amount, detail.declared.currency)}</dd>
          </div>
          <div className="billing-kv">
            <dt>Método</dt>
            <dd>{detail.declared.method}</dd>
          </div>
          <div className="billing-kv">
            <dt>Referencia (últimos 4)</dt>
            <dd>{detail.declared.referenceLast4 ?? "—"}</dd>
          </div>
          {detail.declared.note && (
            <div className="billing-kv">
              <dt>Nota</dt>
              <dd>{detail.declared.note}</dd>
            </div>
          )}
          {detail.previousReportId && (
            <div className="billing-kv">
              <dt>Reenvío de</dt>
              <dd className="tabular-nums">{detail.previousReportId.slice(0, 8)}…</dd>
            </div>
          )}
          <div className="billing-kv">
            <dt>Recibido</dt>
            <dd>{formatIsoDateTime(detail.createdAt)}</dd>
          </div>
        </dl>
      </div>

      <div className="billing-compare-box">
        <h3>
          {detail.status === "pending"
            ? access.billingReview
              ? "Datos verificados por el equipo"
              : "Revisión (solo lectura)"
            : "Resultado"}
        </h3>
        {detail.status === "pending" && !access.billingReview ? (
          <p className="billing-basis-note">
            Este reporte está pendiente de revisión. Tu permiso actual es de solo lectura; para
            aprobar o rechazar solicita permiso de revisión, pagos y tasas.
          </p>
        ) : detail.status === "pending" ? (
          <div className="billing-stack">
            <div className="billing-form-grid">
              <div className="field">
                <label htmlFor="rev-date">Fecha verificada</label>
                <input
                  id="rev-date"
                  type="date"
                  className="tabular-nums"
                  value={verifiedPaidOn}
                  onChange={(e) => setVerifiedPaidOn(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="rev-amount">Monto verificado</label>
                <input
                  id="rev-amount"
                  type="text"
                  inputMode="decimal"
                  className="tabular-nums"
                  value={verifiedAmount}
                  onChange={(e) => setVerifiedAmount(e.target.value)}
                />
              </div>
            </div>
            <div className="billing-form-grid">
              <div className="field">
                <label htmlFor="rev-currency">Moneda</label>
                <Select
                  id="rev-currency"
                  value={verifiedCurrency}
                  onChange={(e) => setVerifiedCurrency(e.target.value as BillingCurrency)}
                >
                  <option value="USD">USD</option>
                  <option value="VES">VES</option>
                </Select>
              </div>
              <div className="field">
                <label htmlFor="rev-method">Método</label>
                <input
                  id="rev-method"
                  type="text"
                  value={method}
                  onChange={(e) => setMethod(e.target.value)}
                />
              </div>
            </div>
            <div className="billing-form-grid">
              <div className="field">
                <label htmlFor="rev-ref">Últimos 4 dígitos</label>
                <input
                  id="rev-ref"
                  type="text"
                  inputMode="numeric"
                  className="tabular-nums"
                  maxLength={4}
                  value={referenceLast4}
                  onChange={(e) =>
                    setReferenceLast4(e.target.value.replace(/\D/g, "").slice(0, 4))
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="rev-internal">Nota interna (opcional)</label>
                <input
                  id="rev-internal"
                  type="text"
                  value={internalNote}
                  onChange={(e) => setInternalNote(e.target.value)}
                />
              </div>
            </div>
          </div>
        ) : (
          <dl className="billing-dl">
            <div className="billing-kv">
              <dt>Decisión</dt>
              <dd>
                {detail.review
                  ? detail.review.decision === "approved"
                    ? "Aprobado"
                    : "Rechazado"
                  : "—"}
              </dd>
            </div>
            {detail.review?.verifiedAmount && detail.review.verifiedCurrency && (
              <div className="billing-kv">
                <dt>Monto verificado</dt>
                <dd className="tabular-nums">
                  {formatMoney(detail.review.verifiedAmount, detail.review.verifiedCurrency)}
                </dd>
              </div>
            )}
            {detail.review?.verifiedPaidOn && (
              <div className="billing-kv">
                <dt>Fecha verificada</dt>
                <dd className="tabular-nums">
                  {formatIsoDate(detail.review.verifiedPaidOn)}
                </dd>
              </div>
            )}
            <div className="billing-kv">
              <dt>Motivo</dt>
              <dd>{detail.review?.reason ?? "—"}</dd>
            </div>
            <div className="billing-kv">
              <dt>Nota interna</dt>
              <dd>{detail.review?.internalNote ?? "—"}</dd>
            </div>
            <div className="billing-kv">
              <dt>Fecha</dt>
              <dd>{formatIsoDateTime(detail.review?.decidedAt)}</dd>
            </div>
          </dl>
        )}
      </div>

      {detail.status === "pending" &&
        access.billingReview &&
        charge?.currency === "USD" &&
        verifiedCurrency === "VES" && (
          <BcvRatePreviewBanner
            validDate={validVerifiedPaidOn}
            dateLabel="fecha verificada"
            dateValue={verifiedPaidOn}
            ratesLoading={ratesLoading}
            ratesError={ratesError}
            applicableRate={applicableRate}
            convertedPreview={convertedPreview}
            roundsToZeroUsd={roundsToZeroUsd}
            onRetry={() => setRatesReloadTick((t) => t + 1)}
          />
        )}

      {detail.status === "pending" && access.billingReview && isUnsupportedConversion && (
        <div className="billing-notice billing-notice--error">
          <WarningCircle size={18} aria-hidden="true" />
          <span>Los cargos en VES no admiten conversión automática desde USD.</span>
        </div>
      )}

      {detail.status === "pending" && access.billingReview && rejectMode && (
        <form
          className="billing-compare-box"
          noValidate
          onSubmit={(e) => void handleReject(e)}
        >
          <h3>Confirmar rechazo del reporte</h3>
          <p className="billing-basis-note">
            El motivo será visible para el paciente para que pueda enviar un nuevo comprobante.
          </p>
          <div className="field">
            <label htmlFor="rev-reject-reason">Motivo de rechazo</label>
            <input
              id="rev-reject-reason"
              type="text"
              value={rejectReason}
              placeholder="Ej. Comprobante ilegible o monto no recibido"
              onChange={(e) => setRejectReason(e.target.value)}
            />
          </div>
          <div className="billing-actions-row">
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => setRejectMode(false)}
            >
              Cancelar rechazo
            </button>
            <button type="submit" className="btn btn--danger" disabled={busy}>
              Confirmar rechazo
            </button>
          </div>
        </form>
      )}
    </div>
  ) : null;

  return (
    <Modal
      open={open}
      title="Revisión de reporte de pago"
      closedBy={busy ? "none" : "any"}
      onClose={() => {
        if (!busy) onClose();
      }}
      maxWidth={detail?.evidence ? 1120 : 820}
    >
      <div className="billing-stack">
        {loading && (
          <p className="muted" role="status">
            <CircleNotch size={16} className="spin" aria-hidden="true" /> Cargando reporte y
            comprobante…
          </p>
        )}
        {error && (
          <div className="billing-notice billing-notice--error" role="alert">
            <WarningCircle size={18} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        {detail && (
          <>
            {(charge || patientName) && (
              <div className="billing-notice">
                <span>
                  {patientName ? (
                    <>
                      Paciente: <strong>{patientName}</strong>
                      {charge ? " · " : ""}
                    </>
                  ) : null}
                  {charge ? (
                    <>
                      Cargo: <strong>{charge.description}</strong> · Saldo pendiente:{" "}
                      <strong className="tabular-nums">
                        {formatMoney(charge.balance.outstanding, charge.currency)}
                      </strong>{" "}
                      ({charge.currency})
                    </>
                  ) : null}
                </span>
              </div>
            )}

            {detail.referenceWarnings.length > 0 && (
              <div className="billing-notice billing-notice--warn" role="status">
                <Warning size={18} aria-hidden="true" />
                <span>
                  Existen{" "}
                  <span className="tabular-nums">{detail.referenceWarnings.length}</span> reporte(s)
                  con los mismos últimos 4 dígitos de referencia (
                  <span className="tabular-nums">
                    {detail.referenceWarnings
                      .map((w) => `${formatIsoDate(w.declaredPaidOn)} · ${w.declaredAmount}`)
                      .join("; ")}
                  </span>
                  ). Revisa con cuidado antes de aprobar.
                </span>
              </div>
            )}

            {detail.evidence ? (
              <div className="review-modal-split">
                <div className="review-modal-evidence">
                  <div className="billing-pagination">
                    <h3 className="billing-section-title">
                      Comprobante adjunto (
                      <span className="tabular-nums">
                        {Math.max(1, Math.round(detail.evidence.sizeBytes / 1024))} KB ·{" "}
                        {formatIsoDateTime(detail.evidence.uploadedAt)}
                      </span>
                      )
                    </h3>
                    {evidenceUrl && (
                      <button
                        type="button"
                        className="btn btn--subtle"
                        onClick={handleDownloadEvidence}
                      >
                        <DownloadSimple size={16} aria-hidden="true" /> Descargar
                      </button>
                    )}
                  </div>
                  {evidenceUrl &&
                    (evidenceType.startsWith("image/") ? (
                      <img
                        src={evidenceUrl}
                        alt="Comprobante enviado por el paciente"
                        className="billing-preview-image"
                      />
                    ) : (
                      <iframe
                        src={evidenceUrl}
                        title="Comprobante PDF enviado por el paciente"
                        className="billing-preview-frame"
                      />
                    ))}
                </div>
                {reviewDetailsBlock}
              </div>
            ) : (
              reviewDetailsBlock
            )}

            <div className="dialog-actions">
              <button type="button" className="btn" disabled={busy} onClick={onClose}>
                Cerrar
              </button>
              {detail.status === "pending" && access.billingReview && !rejectMode && (
                <>
                  <button
                    type="button"
                    className="btn btn--danger"
                    disabled={busy}
                    onClick={() => setRejectMode(true)}
                  >
                    <X size={16} aria-hidden="true" /> Rechazar
                  </button>
                  <button
                    type="button"
                    className={nextPendingReportId ? "btn" : "btn btn--primary"}
                    disabled={approveDisabled}
                    onClick={() => void handleApprove(false)}
                  >
                    <Check size={16} aria-hidden="true" /> Aprobar y registrar pago
                  </button>
                  {nextPendingReportId && onApprovedAndNext && (
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={approveDisabled}
                      onClick={() => void handleApprove(true)}
                    >
                      <Check size={16} aria-hidden="true" /> Aprobar y siguiente
                    </button>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

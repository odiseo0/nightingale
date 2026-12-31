import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  CircleNotch,
  CreditCard,
  Eye,
  Lock,
  UploadSimple,
  WarningCircle,
} from "@phosphor-icons/react";
import { useOptionalSessionAccess } from "../../app/SessionAccessContext";
import DatePicker from "../../components/primitives/DatePicker";
import Select from "../../components/primitives/Select";
import { getAccountView } from "../../shared/api/account";
import {
  cancelSubscription,
  changeSubscriptionPlan,
  createSubscriptionQuote,
  downloadSubscriptionReportEvidence,
  getPlatformPaymentConfig,
  getSubscriptionReport,
  getSubscriptionStatus,
  listSubscriptionReports,
  submitSubscriptionReport,
  uploadSubscriptionReportEvidence,
  type PlatformPaymentConfigView,
  type PlatformPaymentMethodCode,
  type SubscriptionCurrency,
  type SubscriptionError,
  type SubscriptionPeriodicity,
  type SubscriptionPlanCode,
  type SubscriptionQuoteView,
  type SubscriptionReportDetailView,
  type SubscriptionReportView,
  type SubscriptionStatus,
  type SubscriptionStatusView,
} from "../../shared/api/subscriptions";
import { subscribeAccountChanges } from "../../shared/api/sync-events";
import { civilToday } from "../appointments/presentation";
import {
  convertUsdToEurExact,
  convertUsdToVesExact,
  formatEur,
  formatIsoDate,
  formatMoney,
  generateUuidV7,
  todayIsoDate,
} from "../billing/presentation";
import {
  MultiCurrencyEquivalents,
  PlatformPaymentDetailsCard,
  reconcileSelectedPaymentMethod,
  type PaymentMethodOption,
} from "./PlatformPaymentDetailsCard";
import SubscriptionModals from "./SubscriptionModals";

const MAX_EVIDENCE_BYTES = 6 * 1024 * 1024;
const PLAN_LABELS: Record<SubscriptionPlanCode, string> = {
  independent: "Independiente",
  small_practice: "Consultorio pequeño",
  medical_center: "Centro médico",
};
const PERIODICITY_LABELS: Record<SubscriptionPeriodicity, string> = {
  days_30: "30 días",
  year_1: "1 año",
};
const STATUS_META: Record<SubscriptionStatus, { label: string; tone: "green" | "amber" | "red" | "neutral" }> = {
  active: { label: "Activa", tone: "green" },
  pending_activation: { label: "Pendiente de activación", tone: "amber" },
  grace: { label: "En período de gracia", tone: "amber" },
  suspended: { label: "Suspendida", tone: "red" },
  cancelled: { label: "Cancelada", tone: "neutral" },
};
const REPORT_STATUS_META: Record<string, { label: string; tone: "green" | "amber" | "red" | "neutral" }> = {
  pending: { label: "Pendiente", tone: "amber" },
  approved: { label: "Aprobado", tone: "green" },
  rejected: { label: "Rechazado", tone: "red" },
};

function subErrorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    const msg = String((error as SubscriptionError).message ?? "").trim();
    if (msg) return msg;
  }
  return "No se pudo completar la operación de suscripción.";
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat("es", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

export default function SubscriptionSettingsPage() {
  const session = useOptionalSessionAccess();
  const [fallbackOwner, setFallbackOwner] = useState<boolean | null>(null);
  const [fallbackAccountId, setFallbackAccountId] = useState<string | null>(null);
  const [fallbackTimeZone, setFallbackTimeZone] = useState<string | null>(null);

  const sessionRole = session?.accountScreen?.viewerRole ?? null;
  const sessionLoading = session ? session.loading : fallbackOwner === null;
  const isOwner = session ? sessionRole === "owner" : Boolean(fallbackOwner);
  const activeAccountId =
    session?.accountScreen?.account?.accountId ?? fallbackAccountId ?? null;
  const timeZone =
    session?.accountScreen?.account?.timeZone ?? fallbackTimeZone ?? "UTC";

  useEffect(() => {
    if (session) return;
    let cancelled = false;
    getAccountView()
      .then((screen) => {
        if (cancelled) return;
        setFallbackOwner(screen.viewerRole === "owner");
        setFallbackAccountId(screen.account?.accountId ?? null);
        setFallbackTimeZone(screen.account?.timeZone ?? null);
      })
      .catch(() => {
        if (!cancelled) setFallbackOwner(false);
      });
    return () => {
      cancelled = true;
    };
  }, [session]);

  const [status, setStatus] = useState<SubscriptionStatusView | null>(null);
  const [reports, setReports] = useState<SubscriptionReportView[]>([]);
  const [paymentConfig, setPaymentConfig] = useState<PlatformPaymentConfigView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [quote, setQuote] = useState<SubscriptionQuoteView | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteRefreshTick, setQuoteRefreshTick] = useState(0);

  const [reportPlan, setReportPlan] = useState<SubscriptionPlanCode>("independent");
  const [reportPeriodicity, setReportPeriodicity] = useState<SubscriptionPeriodicity>("days_30");
  const [paidOn, setPaidOn] = useState(() => todayIsoDate());
  const [reportAmount, setReportAmount] = useState("");
  const [selectedMethodCode, setSelectedMethodCode] =
    useState<PlatformPaymentMethodCode>("pago_movil");
  const [reportCurrency, setReportCurrency] = useState<SubscriptionCurrency>("VES");
  const [method, setMethod] = useState("Pago móvil");
  const [refLast4, setRefLast4] = useState("");
  const [note, setNote] = useState("");
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingReportId, setUploadingReportId] = useState<string | null>(null);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detail, setDetail] = useState<SubscriptionReportDetailView | null>(null);
  const [detailEvidenceUrl, setDetailEvidenceUrl] = useState<string | null>(null);
  const [detailEvidenceType, setDetailEvidenceType] = useState("");
  const [detailEvidenceName, setDetailEvidenceName] = useState("comprobante");

  const [targetPlan, setTargetPlan] = useState<SubscriptionPlanCode>("independent");
  const [confirmAction, setConfirmAction] = useState<"change_plan" | "cancel" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const quoteReqRef = useRef(0);
  const quoteRef = useRef<SubscriptionQuoteView | null>(null);
  quoteRef.current = quote;
  const amountEditedManuallyRef = useRef(false);
  const reportCurrencyRef = useRef<SubscriptionCurrency>("VES");
  reportCurrencyRef.current = reportCurrency;
  const selectedMethodCodeRef = useRef<PlatformPaymentMethodCode>("pago_movil");
  selectedMethodCodeRef.current = selectedMethodCode;
  const reportOpRef = useRef<{ key: string; id: string } | null>(null);
  const commercialOpRef = useRef<{ key: string; id: string } | null>(null);
  const detailReqRef = useRef(0);
  const detailEvidenceUrlRef = useRef<string | null>(null);
  detailEvidenceUrlRef.current = detailEvidenceUrl;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const safeCancelRef = useRef<HTMLButtonElement>(null);
  const initializedAccountRef = useRef<string | null>(null);
  const genRef = useRef(0);

  const clearEvidenceUrl = useCallback(() => {
    if (detailEvidenceUrlRef.current) {
      URL.revokeObjectURL(detailEvidenceUrlRef.current);
      detailEvidenceUrlRef.current = null;
    }
    setDetailEvidenceUrl(null);
  }, []);

  const resetAccountScopedState = useCallback(() => {
    genRef.current += 1;
    detailReqRef.current += 1;
    clearEvidenceUrl();
    quoteReqRef.current += 1;
    reportOpRef.current = null;
    commercialOpRef.current = null;
    initializedAccountRef.current = null;
    amountEditedManuallyRef.current = false;
    setStatus(null);
    setReports([]);
    setPaymentConfig(null);
    setQuote(null);
    setQuoteError(null);
    setDetail(null);
    setDetailOpen(false);
    setDetailError(null);
    setConfirmAction(null);
    setActionError(null);
    setNotice(null);
    setError(null);
    setEvidenceFile(null);
    setReportAmount("");
    setSelectedMethodCode("pago_movil");
    setReportCurrency("VES");
    setMethod("Pago móvil");
    setQuoteRefreshTick((t) => t + 1);
    setRefLast4("");
    setNote("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, [clearEvidenceUrl]);

  useEffect(() => {
    if (sessionLoading || !isOwner) return;
    if (activeAccountId && initializedAccountRef.current !== activeAccountId) {
      const today = civilToday(timeZone);
      if (/^\d{4}-\d{2}-\d{2}$/.test(today)) {
        setPaidOn(today);
      }
    }
  }, [activeAccountId, isOwner, sessionLoading, timeZone]);

  const load = useCallback(async () => {
    if (sessionLoading) {
      return;
    }
    if (!isOwner) {
      setLoading(false);
      return;
    }
    const req = ++genRef.current;
    setLoading(true);
    setError(null);
    try {
      const [sub, repPage, cfg] = await Promise.all([
        getSubscriptionStatus(),
        listSubscriptionReports({ page: 1, shows: 25 }),
        getPlatformPaymentConfig().catch(() => null),
      ]);
      if (req !== genRef.current) return;
      setStatus(sub);
      setReports(repPage.items);
      setPaymentConfig(cfg);
      if (cfg?.methods && cfg.methods.length > 0) {
        const reconciled = reconcileSelectedPaymentMethod(
          selectedMethodCodeRef.current,
          cfg.methods,
        );
        if (reconciled.currency !== reportCurrencyRef.current) {
          amountEditedManuallyRef.current = false;
          if (quoteRef.current) {
            setReportAmount(
              reconciled.currency === "USD"
                ? quoteRef.current.amountUsd
                : quoteRef.current.amountVes,
            );
          } else {
            setReportAmount("");
          }
        }
        setSelectedMethodCode(reconciled.code);
        setMethod(reconciled.label);
        setReportCurrency(reconciled.currency);
      }
      const acctKey = activeAccountId ?? "__current__";
      if (initializedAccountRef.current !== acctKey) {
        initializedAccountRef.current = acctKey;
        setReportPlan(sub.plan.code);
        setTargetPlan(sub.plan.code);
      }
    } catch (err: unknown) {
      if (req === genRef.current) setError(subErrorMessage(err));
    } finally {
      if (req === genRef.current) setLoading(false);
    }
  }, [activeAccountId, isOwner, sessionLoading]);

  useEffect(() => {
    void load();
    const off = subscribeAccountChanges(() => {
      resetAccountScopedState();
      if (!session) {
        setFallbackOwner(null);
        getAccountView()
          .then((screen) => {
            setFallbackOwner(screen.viewerRole === "owner");
            setFallbackAccountId(screen.account?.accountId ?? null);
            setFallbackTimeZone(screen.account?.timeZone ?? null);
          })
          .catch(() => setFallbackOwner(false));
      } else {
        void load();
      }
    });
    return () => {
      genRef.current += 1;
      off();
    };
  }, [load, resetAccountScopedState, session]);

  useEffect(() => {
    return () => {
      if (detailEvidenceUrlRef.current) {
        URL.revokeObjectURL(detailEvidenceUrlRef.current);
        detailEvidenceUrlRef.current = null;
      }
    };
  }, []);

  const fetchQuoteFor = useCallback(
    async (planCode: SubscriptionPlanCode, periodicity: SubscriptionPeriodicity) => {
      const req = ++quoteReqRef.current;
      setQuote(null);
      setQuoteError(null);
      setQuoting(true);
      try {
        const res = await createSubscriptionQuote({
          operationId: generateUuidV7(),
          planCode,
          periodicity,
        });
        if (req !== quoteReqRef.current) return;
        setQuote(res);
        setQuoteError(null);
        if (!amountEditedManuallyRef.current) {
          setReportAmount(
            reportCurrencyRef.current === "USD" ? res.amountUsd : res.amountVes,
          );
        }
      } catch (err: unknown) {
        if (req === quoteReqRef.current) {
          setQuote(null);
          setQuoteError(subErrorMessage(err));
        }
      } finally {
        if (req === quoteReqRef.current) setQuoting(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (sessionLoading || !isOwner) return;
    void fetchQuoteFor(reportPlan, reportPeriodicity);
  }, [fetchQuoteFor, isOwner, quoteRefreshTick, reportPeriodicity, reportPlan, sessionLoading]);

  function handleSelectPaymentMethod(
    code: PlatformPaymentMethodCode,
    option: PaymentMethodOption,
  ) {
    setSelectedMethodCode(code);
    setMethod(option.label);
    setReportCurrency(option.currency);
    amountEditedManuallyRef.current = false;
    if (quote) {
      setReportAmount(option.currency === "USD" ? quote.amountUsd : quote.amountVes);
    } else {
      setReportAmount("");
    }
  }

  async function uploadEvidenceFor(reportId: string, file: File) {
    if (file.size > MAX_EVIDENCE_BYTES) {
      throw { message: "El comprobante supera el límite permitido de 6 MB." };
    }
    const buf = await file.arrayBuffer();
    await uploadSubscriptionReportEvidence({
      reportId,
      fileName: file.name,
      bytes: Array.from(new Uint8Array(buf)),
    });
  }

  async function handleSubmitReport(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setNotice(null);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) {
      setError("Indica una fecha de pago válida (AAAA-MM-DD).");
      return;
    }
    if (!reportAmount.trim()) {
      setError("Indica el monto declarado del pago.");
      return;
    }
    if (!method.trim()) {
      setError("Indica el método de pago utilizado.");
      return;
    }
    const trimmedRef = refLast4.trim();
    if (trimmedRef && !/^\d{4}$/.test(trimmedRef)) {
      setError("La referencia debe contener exactamente los últimos 4 dígitos.");
      return;
    }
    if (evidenceFile && evidenceFile.size > MAX_EVIDENCE_BYTES) {
      setError("El comprobante supera el límite permitido de 6 MB.");
      return;
    }

    const key = JSON.stringify({
      reportPlan,
      reportPeriodicity,
      paidOn,
      reportAmount: reportAmount.trim(),
      reportCurrency,
      method: method.trim(),
      trimmedRef,
      note: note.trim(),
    });
    if (!reportOpRef.current || reportOpRef.current.key !== key) {
      reportOpRef.current = { key, id: generateUuidV7() };
    }

    setSubmitting(true);
    try {
      const created = await submitSubscriptionReport({
        operationId: reportOpRef.current.id,
        planCode: reportPlan,
        periodicity: reportPeriodicity,
        declaredPaidOn: paidOn,
        declaredAmount: reportAmount.trim(),
        declaredCurrency: reportCurrency,
        declaredMethod: method.trim(),
        declaredReferenceLast4: trimmedRef || null,
        declaredNote: note.trim() || null,
      });
      reportOpRef.current = null;
      if (evidenceFile) {
        try {
          await uploadEvidenceFor(created.reportId, evidenceFile);
          setNotice("Reporte enviado y comprobante adjuntado correctamente.");
        } catch (uploadErr: unknown) {
          setError(
            `El reporte se registró, pero no se pudo subir el comprobante: ${subErrorMessage(uploadErr)}`,
          );
        }
      } else {
        setNotice("Reporte de pago enviado. Puedes adjuntar el comprobante desde el historial.");
      }
      amountEditedManuallyRef.current = false;
      setReportAmount(
        quote ? (reportCurrency === "USD" ? quote.amountUsd : quote.amountVes) : "",
      );
      setRefLast4("");
      setNote("");
      setEvidenceFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await load();
    } catch (err: unknown) {
      setError(subErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAttachExistingEvidence(reportId: string, file: File | null) {
    if (!file || uploadingReportId) return;
    setUploadingReportId(reportId);
    setError(null);
    setNotice(null);
    try {
      await uploadEvidenceFor(reportId, file);
      setNotice("Comprobante adjuntado al reporte.");
      await load();
    } catch (err: unknown) {
      setError(subErrorMessage(err));
    } finally {
      setUploadingReportId(null);
    }
  }

  async function handleOpenDetail(reportId: string) {
    const req = ++detailReqRef.current;
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError(null);
    setDetail(null);
    clearEvidenceUrl();
    try {
      const loaded = await getSubscriptionReport(reportId);
      if (detailReqRef.current !== req) return;
      setDetail(loaded);
      if (loaded.evidence) {
        const bin = await downloadSubscriptionReportEvidence(reportId);
        const blob = new Blob([new Uint8Array(bin.bytes)], { type: bin.contentType });
        const url = URL.createObjectURL(blob);
        if (detailReqRef.current !== req) {
          URL.revokeObjectURL(url);
          return;
        }
        setDetailEvidenceType(bin.contentType);
        setDetailEvidenceName(bin.fileName);
        setDetailEvidenceUrl(url);
      }
    } catch (err: unknown) {
      if (detailReqRef.current === req) setDetailError(subErrorMessage(err));
    } finally {
      if (detailReqRef.current === req) setDetailLoading(false);
    }
  }

  function closeDetail() {
    detailReqRef.current += 1;
    clearEvidenceUrl();
    setDetailOpen(false);
    setDetailError(null);
    setDetail(null);
  }

  async function handleConfirmCommercialAction() {
    if (!status || !confirmAction || actionBusy) return;
    const key =
      confirmAction === "change_plan"
        ? `plan:${status.subscriptionVersion}:${targetPlan}`
        : `cancel:${status.subscriptionVersion}`;
    if (!commercialOpRef.current || commercialOpRef.current.key !== key) {
      commercialOpRef.current = { key, id: generateUuidV7() };
    }
    setActionBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      if (confirmAction === "change_plan") {
        const updated = await changeSubscriptionPlan({
          operationId: commercialOpRef.current.id,
          expectedVersion: status.subscriptionVersion,
          planCode: targetPlan,
        });
        commercialOpRef.current = null;
        setStatus(updated);
        setNotice(`Plan actualizado a ${updated.plan.name}.`);
      } else {
        const updated = await cancelSubscription({
          operationId: commercialOpRef.current.id,
          expectedVersion: status.subscriptionVersion,
        });
        commercialOpRef.current = null;
        setStatus(updated);
        setNotice("Suscripción cancelada.");
      }
      setConfirmAction(null);
    } catch (err: unknown) {
      setActionError(subErrorMessage(err));
    } finally {
      setActionBusy(false);
    }
  }

  if (sessionLoading) {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Cargando permisos de suscripción…</p>
      </div>
    );
  }

  if (!isOwner) {
    return (
      <div className="state-block" role="alert">
        <Lock size={24} aria-hidden="true" />
        <p>Solo la persona propietaria de la cuenta puede consultar o gestionar la suscripción.</p>
      </div>
    );
  }

  const statusMeta = status ? (STATUS_META[status.status] ?? { label: status.status, tone: "neutral" as const }) : null;

  return (
    <div className="settings-stack">
      <div className="page-header">
        <div>
          <h1 className="page-heading">Suscripción</h1>
          <p className="muted">
            Estado comercial del consultorio, cotización a tasa BCV y reportes de pago.
          </p>
        </div>
      </div>

      {notice && (
        <p className="notice" role="status" aria-live="polite">
          {notice}
        </p>
      )}
      {error && (
        <div className="billing-notice billing-notice--error" role="alert">
          <WarningCircle size={16} aria-hidden="true" /> <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="state-block" role="status">
          <CircleNotch size={24} className="spin" aria-hidden="true" />
          <p>Consultando estado de suscripción…</p>
        </div>
      ) : (
        <>
          {status && (
            <section className="settings-panel" aria-label="Estado comercial actual">
              <div className="settings-block-head">
                <div className="settings-block-head-copy">
                  <h2>
                    <CreditCard size={18} aria-hidden="true" /> {status.plan.name}
                  </h2>
                  <p>
                    Asientos usados: <strong className="tabular-nums">{status.seats.used}</strong> /{" "}
                    <span className="tabular-nums">{status.seats.limit}</span>
                  </p>
                </div>
                {statusMeta && (
                  <span className="badge" data-tone={statusMeta.tone}>
                    {statusMeta.label}
                  </span>
                )}
              </div>
              <dl className="clinical-entry-fields">
                <div>
                  <dt>Plan</dt>
                  <dd>{status.plan.name} ({PLAN_LABELS[status.plan.code] ?? status.plan.code})</dd>
                </div>
                <div>
                  <dt>Tarifa referencia (30 días / 1 año)</dt>
                  <dd className="tabular-nums">
                    ${status.planVersion.price30DUsd} / ${status.planVersion.priceYearUsd} USD
                    {(() => {
                      const rate = paymentConfig?.exchangeRate;
                      if (!rate) return null;
                      const ves30 = convertUsdToVesExact(
                        status.planVersion.price30DUsd,
                        rate.rateVesPerUsd,
                      );
                      const vesYr = convertUsdToVesExact(
                        status.planVersion.priceYearUsd,
                        rate.rateVesPerUsd,
                      );
                      const eur30 = rate.rateVesPerEur
                        ? convertUsdToEurExact(
                            status.planVersion.price30DUsd,
                            rate.rateVesPerUsd,
                            rate.rateVesPerEur,
                          )
                        : null;
                      const eurYr = rate.rateVesPerEur
                        ? convertUsdToEurExact(
                            status.planVersion.priceYearUsd,
                            rate.rateVesPerUsd,
                            rate.rateVesPerEur,
                          )
                        : null;
                      if (!ves30 && !eur30) return null;
                      return (
                        <div className="small muted tabular-nums">
                          {ves30 && vesYr
                            ? `${formatMoney(ves30, "VES")} / ${formatMoney(vesYr, "VES")}`
                            : ""}
                          {ves30 && vesYr && eur30 && eurYr ? " · " : ""}
                          {eur30 && eurYr
                            ? `${formatEur(eur30)} / ${formatEur(eurYr)}`
                            : ""}
                        </div>
                      );
                    })()}
                  </dd>
                </div>
                <div>
                  <dt>Período actual</dt>
                  <dd className="tabular-nums">
                    {status.currentPeriod
                      ? `${formatDate(status.currentPeriod.startsAt)} – ${formatDate(status.currentPeriod.endsAt)}`
                      : "Sin período activo"}
                  </dd>
                </div>
                {status.graceEndsAt && (
                  <div>
                    <dt>Vence período de gracia</dt>
                    <dd className="tabular-nums">{formatDate(status.graceEndsAt)}</dd>
                  </div>
                )}
              </dl>
              <div className="billing-actions-row">
                <Select
                  aria-label="Seleccionar plan para cambio"
                  value={targetPlan}
                  onChange={(e) => setTargetPlan(e.target.value as SubscriptionPlanCode)}
                >
                  <option value="independent">Independiente</option>
                  <option value="small_practice">Consultorio pequeño</option>
                  <option value="medical_center">Centro médico</option>
                </Select>
                  <button
                    type="button"
                    className="btn small-button"
                    disabled={actionBusy || targetPlan === status.plan.code}
                    onClick={() => {
                      setActionError(null);
                      setConfirmAction("change_plan");
                    }}
                  >
                    Cambiar plan
                  </button>
                  {status.status !== "cancelled" && (
                    <button
                      type="button"
                      className="btn btn--danger small-button"
                      disabled={actionBusy}
                      onClick={() => {
                        setActionError(null);
                        setConfirmAction("cancel");
                      }}
                    >
                      Cancelar suscripción
                    </button>
                  )}
              </div>
            </section>
          )}

          <section className="settings-panel" aria-label="Reportar pago">
            <h2>Reportar pago de suscripción</h2>
            <form className="billing-stack" noValidate onSubmit={(e) => void handleSubmitReport(e)}>
              <div className="billing-form-grid">
                <div className="field">
                  <label htmlFor="sub-rep-plan">Plan</label>
                  <Select
                    id="sub-rep-plan"
                    value={reportPlan}
                    onChange={(e) => {
                      amountEditedManuallyRef.current = false;
                      setReportAmount("");
                      setReportPlan(e.target.value as SubscriptionPlanCode);
                    }}
                  >
                    <option value="independent">Independiente</option>
                    <option value="small_practice">Consultorio pequeño</option>
                    <option value="medical_center">Centro médico</option>
                  </Select>
                </div>
                <div className="field">
                  <label htmlFor="sub-rep-period">Periodicidad</label>
                  <Select
                    id="sub-rep-period"
                    value={reportPeriodicity}
                    onChange={(e) => {
                      amountEditedManuallyRef.current = false;
                      setReportAmount("");
                      setReportPeriodicity(e.target.value as SubscriptionPeriodicity);
                    }}
                  >
                    <option value="days_30">30 días</option>
                    <option value="year_1">1 año</option>
                  </Select>
                </div>
                <div className="field">
                  <label htmlFor="sub-rep-date">Fecha de pago</label>
                  <DatePicker
                    id="sub-rep-date"
                    timeZone={timeZone}
                    value={paidOn}
                    onChange={setPaidOn}
                  />
                </div>
              </div>

              <MultiCurrencyEquivalents
                amountUsd={quote?.amountUsd}
                amountVes={quote?.amountVes}
                amountEur={quote?.amountEur}
                activeCurrency={reportCurrency}
                bcvRateUsd={quote?.bcvRate ?? paymentConfig?.exchangeRate?.rateVesPerUsd}
                bcvRateEur={quote?.bcvRateEur ?? paymentConfig?.exchangeRate?.rateVesPerEur}
                bcvRateDate={quote?.bcvRateDate ?? paymentConfig?.exchangeRate?.rateDate}
                loading={quoting}
                quoteError={quoteError}
                onRetryQuote={() => setQuoteRefreshTick((t) => t + 1)}
              />

              <PlatformPaymentDetailsCard
                methods={paymentConfig?.methods}
                selectedCode={selectedMethodCode}
                onSelectCode={handleSelectPaymentMethod}
                loading={loading}
                selectId="sub-rep-method"
              />

              <div className="billing-form-grid">
                <div className="field">
                  <label htmlFor="sub-rep-amount">Monto declarado ({reportCurrency})</label>
                  <input
                    id="sub-rep-amount"
                    type="text"
                    inputMode="decimal"
                    className="tabular-nums"
                    placeholder={
                      reportCurrency === "USD"
                        ? quote?.amountUsd ?? "18.00"
                        : quote?.amountVes ?? "1200.00"
                    }
                    value={reportAmount}
                    onChange={(e) => {
                      amountEditedManuallyRef.current = true;
                      setReportAmount(e.target.value);
                    }}
                  />
                </div>
                <div className="field">
                  <label htmlFor="sub-rep-ref">Últimos 4 dígitos (opcional)</label>
                  <input
                    id="sub-rep-ref"
                    type="text"
                    inputMode="numeric"
                    className="tabular-nums"
                    maxLength={4}
                    value={refLast4}
                    onChange={(e) => setRefLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  />
                </div>
                <div className="field">
                  <label htmlFor="sub-rep-note">Nota (opcional)</label>
                  <input
                    id="sub-rep-note"
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </div>
              </div>
              <div className="billing-form-grid">
                <div className="field">
                  <label htmlFor="sub-rep-file">Comprobante (PNG, JPEG, WebP o PDF · máx. 6 MB)</label>
                  <input
                    ref={fileInputRef}
                    id="sub-rep-file"
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp,.pdf,image/png,image/jpeg,image/webp,application/pdf"
                    onChange={(e) => setEvidenceFile(e.target.files?.[0] ?? null)}
                  />
                </div>
              </div>
              <div className="billing-actions-row">
                <button type="submit" className="btn btn--primary" disabled={submitting}>
                  {submitting ? (
                    <>
                      <CircleNotch size={16} className="spin" aria-hidden="true" /> Enviando…
                    </>
                  ) : (
                    "Enviar reporte de pago"
                  )}
                </button>
              </div>
            </form>
          </section>

          <section className="settings-panel" aria-label="Historial de reportes de pago">
            <h2>Historial de reportes</h2>
            {reports.length === 0 ? (
              <p className="muted">No hay reportes de pago registrados todavía.</p>
            ) : (
              <div
                className="table-scroll"
                tabIndex={0}
                role="region"
                aria-label="Reportes de suscripción"
              >
                <table className="data-table data-table--cards">
                  <thead>
                    <tr>
                      <th scope="col">Fecha</th>
                      <th scope="col">Plan</th>
                      <th scope="col">Monto</th>
                      <th scope="col">Método</th>
                      <th scope="col">Estado</th>
                      <th scope="col">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reports.map((rep) => {
                      const meta = REPORT_STATUS_META[rep.status] ?? {
                        label: rep.status,
                        tone: "neutral" as const,
                      };
                      return (
                        <tr key={rep.reportId}>
                          <th scope="row" className="tabular-nums">
                            {formatIsoDate(rep.declared.paidOn)}
                          </th>
                          <td data-label="Plan">
                            {PLAN_LABELS[rep.planCode] ?? rep.planCode} ·{" "}
                            {PERIODICITY_LABELS[rep.periodicity] ?? rep.periodicity}
                          </td>
                          <td className="tabular-nums" data-label="Monto">
                            {formatMoney(rep.declared.amount.amount, rep.declared.amount.currency)}
                          </td>
                          <td data-label="Método">
                            {rep.declared.method}
                            {rep.declared.referenceLast4 ? ` · ****${rep.declared.referenceLast4}` : ""}
                          </td>
                          <td data-label="Estado">
                            <span className="badge" data-tone={meta.tone}>
                              {meta.label}
                            </span>
                          </td>
                          <td data-label="Acciones">
                            <div className="billing-actions-row">
                              <button
                                type="button"
                                className="btn small-button"
                                onClick={() => void handleOpenDetail(rep.reportId)}
                              >
                                <Eye size={14} aria-hidden="true" /> Ver
                              </button>
                              {!rep.evidence && rep.status === "pending" && (
                                <label className="btn small-button">
                                  <UploadSimple size={14} aria-hidden="true" />{" "}
                                  {uploadingReportId === rep.reportId ? "Subiendo…" : "Adjuntar"}
                                  <input
                                    type="file"
                                    className="sr-only"
                                    accept=".png,.jpg,.jpeg,.webp,.pdf,image/png,image/jpeg,image/webp,application/pdf"
                                    disabled={uploadingReportId !== null}
                                    onChange={(e) => {
                                      const f = e.target.files?.[0] ?? null;
                                      void handleAttachExistingEvidence(rep.reportId, f);
                                      e.target.value = "";
                                    }}
                                  />
                                </label>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <SubscriptionModals
        detailOpen={detailOpen}
        detailLoading={detailLoading}
        detailError={detailError}
        detail={detail}
        detailEvidenceUrl={detailEvidenceUrl}
        detailEvidenceType={detailEvidenceType}
        detailEvidenceName={detailEvidenceName}
        reportStatusMeta={REPORT_STATUS_META}
        planLabels={PLAN_LABELS}
        formatDate={formatDate}
        onCloseDetail={closeDetail}
        confirmAction={confirmAction}
        targetPlan={targetPlan}
        actionError={actionError}
        actionBusy={actionBusy}
        safeCancelRef={safeCancelRef}
        onCloseConfirm={() => {
          if (!actionBusy) {
            setActionError(null);
            setConfirmAction(null);
          }
        }}
        onConfirmAction={() => void handleConfirmCommercialAction()}
      />
    </div>
  );
}

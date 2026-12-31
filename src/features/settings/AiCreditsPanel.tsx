import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  CircleNotch,
  CreditCard,
  Eye,
  Lock,
  ShieldCheck,
  UploadSimple,
} from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Select from "../../components/primitives/Select";
import {
  downloadAiCreditTopupEvidence,
  estimateConsultationsFromMicroUsd,
  formatMicroUsd,
  getAiCreditsBalance,
  getAiCreditsQuote,
  listAiCreditLedger,
  listAiCreditTopupReports,
  parseAiError,
  submitAiCreditTopupReport,
  uploadAiCreditTopupEvidence,
  type AiCreditLedgerEntryView,
  type AiCreditProviderPreference,
  type AiCreditTopupReportView,
  type AiCreditsBalanceView,
  type AiCreditsQuoteView,
} from "../../shared/api/ai";
import {
  getPlatformPaymentConfig,
  type PlatformPaymentConfigView,
  type PlatformPaymentMethodCode,
} from "../../shared/api/subscriptions";
import { subscribeAccountChanges } from "../../shared/api/sync-events";
import { showToast } from "../../shared/ui/toast";
import { civilToday } from "../appointments/presentation";
import {
  convertMicroUsdToEurExact,
  convertMicroUsdToVesExact,
  formatEur,
  formatIsoDate,
  formatMoney,
  generateUuidV7,
  isDecimalInputValid,
  normalizeDecimalInput,
} from "../billing/presentation";
import {
  FALLBACK_PAYMENT_METHODS,
  MultiCurrencyEquivalents,
  PlatformPaymentDetailsCard,
  reconcileSelectedPaymentMethod,
  type PaymentMethodOption,
} from "./PlatformPaymentDetailsCard";

const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024;
const TOPUP_PRESETS = ["5.00", "10.00", "20.00", "50.00"];

const REPORT_STATUS_META: Record<string, { label: string; tone: "green" | "amber" | "red" }> = {
  pending: { label: "Pendiente", tone: "amber" },
  approved: { label: "Aprobado", tone: "green" },
  rejected: { label: "Rechazado", tone: "red" },
};

const PROVIDER_LABELS: Record<AiCreditProviderPreference, string> = {
  openai: "OpenAI",
  google: "Google",
  deepseek: "DeepSeek",
};

interface Props {
  isOwner: boolean;
  timeZone: string;
  creditsProvider: AiCreditProviderPreference;
  onChangeProvider: (provider: AiCreditProviderPreference) => void;
  onSavePreferences: () => void;
  savingConfig: boolean;
}

function formatUsdFixed(raw: string): string {
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed.toFixed(2) : raw;
}

export default function AiCreditsPanel({
  isOwner,
  timeZone,
  creditsProvider,
  onChangeProvider,
  onSavePreferences,
  savingConfig,
}: Props) {
  const baseId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [balance, setBalance] = useState<AiCreditsBalanceView | null>(null);
  const [ledger, setLedger] = useState<AiCreditLedgerEntryView[]>([]);
  const [reports, setReports] = useState<AiCreditTopupReportView[]>([]);
  const [paymentConfig, setPaymentConfig] = useState<PlatformPaymentConfigView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Owner top-up quote & report state
  const [creditUsd, setCreditUsd] = useState("10.00");
  const [selectedMethodCode, setSelectedMethodCode] =
    useState<PlatformPaymentMethodCode>("pago_movil");
  const [currency, setCurrency] = useState<"VES" | "USD">("VES");
  const [declaredMethod, setDeclaredMethod] = useState("Pago móvil");
  const [quote, setQuote] = useState<AiCreditsQuoteView | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteRefreshTick, setQuoteRefreshTick] = useState(0);

  const [paidOn, setPaidOn] = useState(() => civilToday(timeZone));
  const [declaredAmount, setDeclaredAmount] = useState("");
  const [referenceLast4, setReferenceLast4] = useState("");
  const [note, setNote] = useState("");
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingReportId, setUploadingReportId] = useState<string | null>(null);

  const genRef = useRef(0);
  const quoteReqRef = useRef(0);
  const amountEditedManuallyRef = useRef(false);
  const selectedMethodCodeRef = useRef<PlatformPaymentMethodCode>("pago_movil");
  selectedMethodCodeRef.current = selectedMethodCode;
  const reportOpRef = useRef<{ key: string; id: string } | null>(null);

  const loadCreditsData = useCallback(async () => {
    const req = ++genRef.current;
    setLoading(true);
    setError(null);
    try {
      const [bal, led, rep, cfg] = await Promise.all([
        getAiCreditsBalance(),
        listAiCreditLedger({ page: 1, shows: 10 }),
        isOwner
          ? listAiCreditTopupReports({ page: 1, shows: 10 })
          : Promise.resolve({ items: [], total: 0 }),
        isOwner ? getPlatformPaymentConfig().catch(() => null) : Promise.resolve(null),
      ]);
      if (req !== genRef.current) return;
      setBalance(bal);
      setLedger(led.items);
      setReports(rep.items);
      setPaymentConfig(cfg);
      if (cfg?.methods && cfg.methods.length > 0) {
        const reconciled = reconcileSelectedPaymentMethod(
          selectedMethodCodeRef.current,
          cfg.methods,
        );
        if (reconciled.code !== selectedMethodCodeRef.current) {
          amountEditedManuallyRef.current = false;
          setQuote(null);
          setQuoteError(null);
          setDeclaredAmount("");
        }
        setSelectedMethodCode(reconciled.code);
        setDeclaredMethod(reconciled.label);
        setCurrency(reconciled.currency);
      }
    } catch (err: unknown) {
      if (req !== genRef.current) return;
      setError(parseAiError(err).message);
    } finally {
      if (req === genRef.current) setLoading(false);
    }
  }, [isOwner]);

  useEffect(() => {
    void loadCreditsData();
    const unsub = subscribeAccountChanges(() => {
      quoteReqRef.current += 1;
      reportOpRef.current = null;
      amountEditedManuallyRef.current = false;
      setBalance(null);
      setLedger([]);
      setReports([]);
      setPaymentConfig(null);
      setQuote(null);
      setQuoteError(null);
      setSelectedMethodCode("pago_movil");
      setCurrency("VES");
      setDeclaredMethod("Pago móvil");
      setPaidOn(civilToday(timeZone));
      setDeclaredAmount("");
      setReferenceLast4("");
      setNote("");
      setEvidenceFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setQuoteRefreshTick((t) => t + 1);
      void loadCreditsData();
    });
    return () => {
      genRef.current += 1;
      quoteReqRef.current += 1;
      unsub();
    };
  }, [loadCreditsData, timeZone]);

  // Automatic debounced quote whenever creditUsd, payment currency, or account changes
  useEffect(() => {
    if (!isOwner) return;
    quoteReqRef.current += 1;
    setQuote(null);
    setQuoteError(null);

    if (!isDecimalInputValid(creditUsd, false, 2, 5)) {
      setQuoting(false);
      return;
    }
    const normalizedUsd = normalizeDecimalInput(creditUsd, 2);
    if (Number(normalizedUsd) > 10000) {
      setQuoting(false);
      return;
    }
    const req = quoteReqRef.current;
    setQuoting(true);
    const timer = window.setTimeout(async () => {
      try {
        const q = await getAiCreditsQuote({ creditUsd: normalizedUsd, currency });
        if (req !== quoteReqRef.current) return;
        setQuote(q);
        setQuoteError(null);
        if (!amountEditedManuallyRef.current) {
          setDeclaredAmount(q.amountDue);
        }
      } catch (err: unknown) {
        if (req === quoteReqRef.current) {
          setQuote(null);
          setQuoteError(parseAiError(err).message);
        }
      } finally {
        if (req === quoteReqRef.current) setQuoting(false);
      }
    }, 250);
    return () => {
      quoteReqRef.current += 1;
      window.clearTimeout(timer);
    };
  }, [creditUsd, currency, isOwner, quoteRefreshTick]);

  function updateCreditUsd(nextUsd: string) {
    setCreditUsd(nextUsd);
    amountEditedManuallyRef.current = false;
    setDeclaredAmount("");
    reportOpRef.current = null;
  }

  function handleSelectPaymentMethod(
    code: PlatformPaymentMethodCode,
    option: PaymentMethodOption,
  ) {
    setSelectedMethodCode(code);
    setDeclaredMethod(option.label);
    setCurrency(option.currency);
    amountEditedManuallyRef.current = false;
    setDeclaredAmount("");
    reportOpRef.current = null;
  }

  async function handleSubmitReport(event: FormEvent) {
    event.preventDefault();
    if (!isOwner || submitting) return;
    if (!isDecimalInputValid(creditUsd, false, 2, 5)) {
      setError("Indica un monto válido a acreditar (máximo $10,000.00 USD).");
      return;
    }
    const normalizedCreditUsd = normalizeDecimalInput(creditUsd, 2);
    if (Number(normalizedCreditUsd) > 10000) {
      setError("El monto máximo por recarga es $10,000.00 USD.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) {
      setError("Indica una fecha de pago válida.");
      return;
    }
    if (!isDecimalInputValid(declaredAmount, false, 2, 10)) {
      setError(`Indica un monto pagado válido en ${currency}.`);
      return;
    }
    const normalizedDeclaredAmount = normalizeDecimalInput(declaredAmount, 2);

    if (evidenceFile && evidenceFile.size > MAX_EVIDENCE_BYTES) {
      setError("El comprobante supera el límite permitido de 5 MB.");
      return;
    }
    const ref4 = referenceLast4.trim();
    if (ref4.length > 0 && !/^\d{4}$/.test(ref4)) {
      setError("Los últimos 4 dígitos de referencia deben ser exactamente 4 números.");
      return;
    }
    const activeFallback =
      FALLBACK_PAYMENT_METHODS.find((m) => m.code === selectedMethodCode)?.label ?? "Pago móvil";
    const resolvedMethod = declaredMethod.trim() || activeFallback;

    const opKey = JSON.stringify({
      normalizedCreditUsd,
      currency,
      paidOn,
      normalizedDeclaredAmount,
      resolvedMethod,
      ref4,
      note: note.trim(),
    });
    if (!reportOpRef.current || reportOpRef.current.key !== opKey) {
      reportOpRef.current = { key: opKey, id: generateUuidV7() };
    }

    setSubmitting(true);
    setError(null);
    try {
      const created = await submitAiCreditTopupReport({
        operationId: reportOpRef.current.id,
        creditUsd: normalizedCreditUsd,
        paymentCurrency: currency,
        declaredPaidOn: paidOn,
        declaredAmount: normalizedDeclaredAmount,
        declaredMethod: resolvedMethod,
        declaredReferenceLast4: ref4 || undefined,
        declaredNote: note.trim() || undefined,
      });
      reportOpRef.current = null;

      if (evidenceFile) {
        try {
          const buf = new Uint8Array(await evidenceFile.arrayBuffer());
          await uploadAiCreditTopupEvidence({
            reportId: created.reportId,
            fileName: evidenceFile.name,
            bytes: Array.from(buf),
          });
          showToast("Reporte de recarga enviado con comprobante.", { tone: "success" });
        } catch (uploadErr: unknown) {
          setError(
            `La recarga se registró, pero no se pudo subir el comprobante: ${parseAiError(uploadErr).message}. Puedes adjuntarlo en «Recargas recientes».`,
          );
          setEvidenceFile(null);
          if (fileInputRef.current) fileInputRef.current.value = "";
          await loadCreditsData();
          return;
        }
      } else {
        showToast("Reporte de recarga enviado para verificación.", { tone: "success" });
      }

      setReferenceLast4("");
      setNote("");
      setEvidenceFile(null);
      amountEditedManuallyRef.current = false;
      setDeclaredAmount(quote?.amountDue ?? "");
      if (fileInputRef.current) fileInputRef.current.value = "";
      await loadCreditsData();
    } catch (err: unknown) {
      setError(parseAiError(err).message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUploadEvidenceForReport(reportId: string, file: File | null) {
    if (!file || uploadingReportId !== null) return;
    if (file.size > MAX_EVIDENCE_BYTES) {
      setError("El comprobante supera el límite permitido de 5 MB.");
      return;
    }
    setUploadingReportId(reportId);
    setError(null);
    try {
      const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
      await uploadAiCreditTopupEvidence({ reportId, fileName: file.name, bytes });
      showToast("Comprobante adjuntado correctamente.", { tone: "success" });
      await loadCreditsData();
    } catch (err: unknown) {
      setError(parseAiError(err).message);
    } finally {
      setUploadingReportId(null);
    }
  }

  async function handleDownloadEvidence(reportId: string) {
    try {
      const bin = await downloadAiCreditTopupEvidence(reportId);
      const blob = new Blob([new Uint8Array(bin.bytes)], { type: bin.contentType });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = bin.fileName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: unknown) {
      setError(parseAiError(err).message);
    }
  }

  const availableMicro = balance?.availableMicroUsd ?? 0;
  const approxConsults = estimateConsultationsFromMicroUsd(availableMicro);
  const balanceRateVes =
    balance?.bcvRateVes ?? paymentConfig?.exchangeRate?.rateVesPerUsd ?? null;
  const balanceRateEur =
    balance?.bcvRateEur ?? paymentConfig?.exchangeRate?.rateVesPerEur ?? null;
  const availableVes =
    balance !== null && balanceRateVes
      ? convertMicroUsdToVesExact(availableMicro, balanceRateVes)
      : null;
  const availableEur =
    balance !== null && balanceRateVes && balanceRateEur
      ? convertMicroUsdToEurExact(availableMicro, balanceRateVes, balanceRateEur)
      : null;

  const validCreditInput = isDecimalInputValid(creditUsd, false, 2, 5)
    ? normalizeDecimalInput(creditUsd, 2)
    : null;
  const displayUsd =
    quote?.amountUsd ?? (currency === "USD" ? validCreditInput : null);
  const displayVes = quote?.amountVes ?? null;
  const displayEur = quote?.amountEur ?? null;

  return (
    <div className="ai-credits-panel">
      <div className="ai-credits-summary">
        <div className="ai-credits-metric">
          <span className="small muted">Saldo disponible</span>
          <strong className="ai-credits-metric__value tabular">
            {loading ? "…" : balance ? `${formatMicroUsd(availableMicro)} USD` : "—"}
          </strong>
          {!loading && balance && (availableVes || availableEur) && (
            <span className="small muted tabular">
              {availableVes ? formatMoney(availableVes, "VES") : ""}
              {availableVes && availableEur ? " · " : ""}
              {availableEur ? formatEur(availableEur) : ""}
            </span>
          )}
          <span className="small muted tabular">
            {loading
              ? "Consultando saldo…"
              : balance
                ? `~${approxConsults} consultas estimadas`
                : "No se pudo consultar el saldo"}
            {balance && balance.reservedMicroUsd > 0 && (
              <> · {formatMicroUsd(balance.reservedMicroUsd)} reservado</>
            )}
          </span>
        </div>

        <div className="ai-credits-zdr-note">
          <ShieldCheck size={16} aria-hidden="true" />
          <span className="small">
            <strong>Privacidad protegida:</strong> tus notas no se guardan ni se usan para entrenar modelos. Sin límites por persona del equipo.
          </span>
        </div>
      </div>

      {error && (
        <p className="field-error small" role="alert">
          {error}
        </p>
      )}

      <div className="field settings-field-compact">
        <label htmlFor={`${baseId}-provider`}>Asistente preferido</label>
        <Select
          id={`${baseId}-provider`}
          value={creditsProvider}
          onChange={(e) => onChangeProvider(e.target.value as AiCreditProviderPreference)}
          options={[
            { value: "openai", label: "OpenAI" },
            { value: "google", label: "Google" },
            { value: "deepseek", label: "DeepSeek" },
          ]}
        />
        <span className="small muted">
          Nightingale elige automáticamente la mejor opción según cada tarea.
        </span>
      </div>

      <div className="settings-form-footer">
        <p className="muted">Se guarda para todo el consultorio.</p>
        <button
          type="button"
          className="btn btn--primary"
          disabled={savingConfig}
          onClick={onSavePreferences}
        >
          {savingConfig ? <CircleNotch size={14} className="spin" aria-hidden="true" /> : null}
          Guardar cambios
        </button>
      </div>

      <hr className="section-divider" />

      {!isOwner ? (
        <p className="notice small" role="status">
          <Lock size={14} aria-hidden="true" /> Solo la persona titular de la cuenta puede cotizar o reportar recargas de créditos.
        </p>
      ) : (
        <div className="ai-topup-section">
          <h3>
            <CreditCard size={16} aria-hidden="true" /> Recargar créditos
          </h3>

          <div className="ai-topup-presets">
            {TOPUP_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                aria-pressed={creditUsd === preset}
                className={`btn small-button${creditUsd === preset ? " btn--primary" : " btn--subtle"}`}
                onClick={() => updateCreditUsd(preset)}
              >
                <span className="tabular">${preset}</span>
              </button>
            ))}
          </div>

          <div className="field settings-field-compact">
            <label htmlFor={`${baseId}-credit-usd`}>Monto a acreditar (USD)</label>
            <input
              id={`${baseId}-credit-usd`}
              type="text"
              inputMode="decimal"
              className="input-text tabular"
              value={creditUsd}
              onChange={(e) => updateCreditUsd(e.target.value)}
              placeholder="10.00"
            />
          </div>

          <MultiCurrencyEquivalents
            amountUsd={displayUsd}
            amountVes={displayVes}
            amountEur={displayEur}
            activeCurrency={currency}
            bcvRateUsd={quote?.bcvRateVes}
            bcvRateEur={quote?.bcvRateEur}
            effectiveRateVes={currency === "VES" ? quote?.effectiveRateVes : null}
            bcvRateDate={quote?.bcvRateDate}
            loading={quoting}
            quoteError={quoteError}
            onRetryQuote={() => setQuoteRefreshTick((t) => t + 1)}
          />

          <PlatformPaymentDetailsCard
            methods={paymentConfig?.methods}
            selectedCode={selectedMethodCode}
            onSelectCode={handleSelectPaymentMethod}
            loading={loading}
            selectId={`${baseId}-method`}
          />

          <form className="ai-topup-form" onSubmit={handleSubmitReport}>
            <div className="ai-credits-selector-grid">
              <div className="field">
                <label htmlFor={`${baseId}-paid-on`}>Fecha de pago</label>
                <DatePicker
                  id={`${baseId}-paid-on`}
                  value={paidOn}
                  onChange={setPaidOn}
                  required
                />
              </div>
              <label className="field">
                <span>Monto pagado ({currency})</span>
                <input
                  type="text"
                  inputMode="decimal"
                  className="input-text tabular"
                  value={declaredAmount}
                  onChange={(e) => {
                    amountEditedManuallyRef.current = true;
                    setDeclaredAmount(e.target.value);
                  }}
                  placeholder={quote?.amountDue ?? (currency === "USD" ? creditUsd : "")}
                  required
                />
              </label>
              <label className="field">
                <span>Últimos 4 dígitos ref. (opcional)</span>
                <input
                  type="text"
                  inputMode="numeric"
                  className="input-text tabular"
                  value={referenceLast4}
                  onChange={(e) => setReferenceLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  placeholder="1234"
                />
              </label>
            </div>

            <div className="ai-credits-selector-grid">
              <label className="field">
                <span>Nota (opcional)</span>
                <input
                  type="text"
                  className="input-text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={500}
                />
              </label>
              <label className="field">
                <span>Comprobante (JPEG, PNG o PDF · máx. 5 MB)</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,application/pdf"
                  onChange={(e) => setEvidenceFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>

            <div className="settings-form-footer">
              <button type="submit" className="btn btn--primary" disabled={submitting}>
                {submitting ? <CircleNotch size={14} className="spin" aria-hidden="true" /> : null}
                Reportar recarga
              </button>
            </div>
          </form>
        </div>
      )}

      {reports.length > 0 && (
        <div className="ai-credits-history">
          <h3>Recargas recientes</h3>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Recargas recientes">
            <table className="data-table data-table--cards">
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Crédito</th>
                  <th scope="col">Pagado</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Comprobante</th>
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
                      <td data-label="Fecha" className="tabular">
                        {formatIsoDate(rep.declaredPaidOn)}
                      </td>
                      <td data-label="Crédito" className="tabular">
                        ${formatUsdFixed(rep.creditUsd)} USD
                      </td>
                      <td data-label="Pagado" className="tabular">
                        {formatMoney(rep.declaredAmount, rep.paymentCurrency)}
                      </td>
                      <td data-label="Estado">
                        <span className="badge" data-tone={meta.tone}>
                          {meta.label}
                        </span>
                      </td>
                      <td data-label="Comprobante">
                        {rep.evidence ? (
                          isOwner ? (
                            <button
                              type="button"
                              className="btn btn--subtle small-button"
                              onClick={() => void handleDownloadEvidence(rep.reportId)}
                            >
                              <Eye size={14} aria-hidden="true" /> Ver
                            </button>
                          ) : (
                            <span className="small muted">Adjunto</span>
                          )
                        ) : isOwner && rep.status === "pending" ? (
                          <label className="btn btn--subtle small-button">
                            <UploadSimple size={14} aria-hidden="true" />
                            {uploadingReportId === rep.reportId ? "Subiendo…" : "Adjuntar"}
                            <input
                              type="file"
                              className="sr-only"
                              disabled={uploadingReportId !== null}
                              accept="image/jpeg,image/png,application/pdf"
                              onChange={(e) => {
                                const file = e.target.files?.[0] ?? null;
                                void handleUploadEvidenceForReport(rep.reportId, file);
                                e.target.value = "";
                              }}
                            />
                          </label>
                        ) : (
                          <span className="small muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {ledger.length > 0 && (
        <div className="ai-credits-history">
          <h3>Movimientos recientes</h3>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Movimientos de créditos IA">
            <table className="data-table data-table--cards">
              <thead>
                <tr>
                  <th scope="col">Tipo</th>
                  <th scope="col">Proveedor</th>
                  <th scope="col">Fecha</th>
                  <th scope="col">Monto</th>
                  <th scope="col">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((row) => (
                  <tr key={row.entryId}>
                    <td data-label="Tipo">
                      {row.entryKind === "topup" ? "Recarga" : "Uso IA"}
                    </td>
                    <td data-label="Proveedor">
                      {row.providerPreference ? PROVIDER_LABELS[row.providerPreference] : "—"}
                    </td>
                    <td data-label="Fecha" className="tabular">
                      {formatIsoDate(row.createdAt.slice(0, 10))}
                    </td>
                    <td data-label="Monto" className="tabular">
                      {row.entryKind === "topup"
                        ? `+$${formatUsdFixed(row.creditUsd)}`
                        : `-$${formatUsdFixed(row.billedUsd)}`}
                    </td>
                    <td data-label="Saldo" className="tabular">
                      ${formatUsdFixed(row.balanceAfterUsd)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

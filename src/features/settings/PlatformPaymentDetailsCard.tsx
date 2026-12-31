import { useEffect, useId, useRef, useState } from "react";
import { Check, Copy, Info } from "@phosphor-icons/react";
import Select from "../../components/primitives/Select";
import type {
  PlatformPaymentMethodCode,
  PlatformPaymentMethodView,
  SubscriptionCurrency,
} from "../../shared/api/subscriptions";
import { showToast } from "../../shared/ui/toast";
import { formatEur, formatIsoDate, formatMoney } from "../billing/presentation";

export interface PaymentMethodOption {
  code: PlatformPaymentMethodCode;
  label: string;
  currency: SubscriptionCurrency;
}

export const FALLBACK_PAYMENT_METHODS: PaymentMethodOption[] = [
  { code: "binance_usdt", label: "Binance (USDT)", currency: "USD" },
  { code: "pago_movil", label: "Pago móvil", currency: "VES" },
  { code: "bank_transfer", label: "Transferencia", currency: "VES" },
];

export function resolvePaymentMethodOptions(
  methods: PlatformPaymentMethodView[] | null | undefined,
): PaymentMethodOption[] {
  if (methods && methods.length > 0) {
    return methods.map((m) => ({
      code: m.code,
      label: m.label,
      currency: m.currency,
    }));
  }
  return FALLBACK_PAYMENT_METHODS;
}

export function reconcileSelectedPaymentMethod(
  currentCode: PlatformPaymentMethodCode,
  methods: PlatformPaymentMethodView[] | null | undefined,
): PaymentMethodOption {
  const options = resolvePaymentMethodOptions(methods);
  return options.find((opt) => opt.code === currentCode) ?? options[0];
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

interface MultiCurrencyEquivalentsProps {
  amountUsd: string | null | undefined;
  amountVes: string | null | undefined;
  amountEur: string | null | undefined;
  activeCurrency: SubscriptionCurrency;
  bcvRateUsd?: string | null;
  bcvRateEur?: string | null;
  effectiveRateVes?: string | null;
  bcvRateDate?: string | null;
  loading?: boolean;
  quoteError?: string | null;
  onRetryQuote?: () => void;
  label?: string;
}

export function MultiCurrencyEquivalents({
  amountUsd,
  amountVes,
  amountEur,
  activeCurrency,
  bcvRateUsd,
  bcvRateEur,
  effectiveRateVes,
  bcvRateDate,
  loading = false,
  quoteError = null,
  onRetryQuote,
  label = "Equivalencia automática del monto a pagar",
}: MultiCurrencyEquivalentsProps) {
  const [copiedAmount, setCopiedAmount] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const primaryAmount = loading
    ? null
    : activeCurrency === "USD"
      ? amountUsd
      : amountVes;

  async function handleCopyPrimary() {
    if (!primaryAmount) return;
    const ok = await copyText(primaryAmount);
    if (ok) {
      setCopiedAmount(true);
      showToast("Monto copiado al portapapeles.", { tone: "success" });
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedAmount(false);
        copyTimerRef.current = null;
      }, 1800);
    } else {
      showToast("No se pudo copiar el monto al portapapeles.", { tone: "error" });
    }
  }

  const formattedDate = bcvRateDate ? formatIsoDate(bcvRateDate) : null;
  const showEffectiveRate =
    Boolean(effectiveRateVes) && effectiveRateVes !== bcvRateUsd;

  return (
    <div className="payment-equivalents">
      <div className="payment-equivalents__head">
        <span className="small muted">{label}</span>
        {primaryAmount && (
          <button
            type="button"
            className="btn btn--subtle small-button"
            onClick={() => void handleCopyPrimary()}
          >
            {copiedAmount ? (
              <Check size={14} aria-hidden="true" />
            ) : (
              <Copy size={14} aria-hidden="true" />
            )}
            Copiar monto ({activeCurrency})
          </button>
        )}
      </div>

      <div className="payment-currency-strip">
        <div
          className={`payment-currency-tile${activeCurrency === "USD" ? " payment-currency-tile--primary" : ""}`}
        >
          <span className="small muted">Dólares (USD / USDT)</span>
          <strong className="payment-currency-tile__value tabular-nums">
            {loading ? "…" : amountUsd ? formatMoney(amountUsd, "USD") : "—"}
          </strong>
        </div>

        <div
          className={`payment-currency-tile${activeCurrency === "VES" ? " payment-currency-tile--primary" : ""}`}
        >
          <span className="small muted">Bolívares (VES)</span>
          <strong className="payment-currency-tile__value tabular-nums">
            {loading ? "…" : amountVes ? formatMoney(amountVes, "VES") : "—"}
          </strong>
        </div>

        <div className="payment-currency-tile">
          <span className="small muted">Euros (EUR)</span>
          <strong className="payment-currency-tile__value tabular-nums">
            {loading ? "…" : amountEur ? formatEur(amountEur) : "—"}
          </strong>
        </div>
      </div>

      {quoteError ? (
        <div className="payment-currency-error" role="alert">
          <span className="small">{quoteError}</span>
          {onRetryQuote && (
            <button
              type="button"
              className="btn btn--subtle small-button"
              onClick={onRetryQuote}
            >
              Reintentar
            </button>
          )}
        </div>
      ) : (
        (bcvRateUsd || bcvRateEur || effectiveRateVes) && (
          <p className="payment-currency-meta small muted tabular-nums" aria-live="polite">
            {showEffectiveRate ? `Tasa aplicada en Bs.: 1 USD = Bs. ${effectiveRateVes} · ` : ""}
            Referencia BCV{formattedDate ? ` (${formattedDate})` : ""}:
            {bcvRateUsd ? ` 1 USD = Bs. ${bcvRateUsd}` : ""}
            {bcvRateUsd && bcvRateEur ? " · " : ""}
            {bcvRateEur ? `1 EUR = Bs. ${bcvRateEur}` : ""}
          </p>
        )
      )}
    </div>
  );
}

interface PlatformPaymentDetailsCardProps {
  methods: PlatformPaymentMethodView[] | null | undefined;
  selectedCode: PlatformPaymentMethodCode;
  onSelectCode: (code: PlatformPaymentMethodCode, option: PaymentMethodOption) => void;
  loading?: boolean;
  selectId?: string;
}

export function PlatformPaymentDetailsCard({
  methods,
  selectedCode,
  onSelectCode,
  loading = false,
  selectId,
}: PlatformPaymentDetailsCardProps) {
  const autoId = useId();
  const fieldId = selectId ?? `${autoId}-payment-method`;
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const options = resolvePaymentMethodOptions(methods);
  const selectedMethod =
    methods?.find((m) => m.code === selectedCode) ?? null;
  const activeLabel =
    selectedMethod?.label ??
    options.find((o) => o.code === selectedCode)?.label ??
    options[0]?.label ??
    "";

  async function handleCopyField(key: string, value: string) {
    const ok = await copyText(value);
    if (ok) {
      setCopiedKey(key);
      showToast("Dato copiado al portapapeles.", { tone: "success" });
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
        copyTimerRef.current = null;
      }, 1800);
    } else {
      showToast("No se pudo copiar al portapapeles.", { tone: "error" });
    }
  }

  return (
    <div className="payment-method-block">
      <div className="field">
        <label htmlFor={fieldId}>Método de pago</label>
        <Select
          id={fieldId}
          value={options.some((o) => o.code === selectedCode) ? selectedCode : options[0].code}
          onChange={(e) => {
            const nextCode = e.target.value as PlatformPaymentMethodCode;
            const found = options.find((opt) => opt.code === nextCode) ?? options[0];
            onSelectCode(nextCode, found);
          }}
          options={options.map((opt) => ({
            value: opt.code,
            label: opt.label,
          }))}
        />
      </div>

      <div className="payment-details-card" aria-label="Datos para realizar el pago">
        <div className="payment-details-head">
          <strong>Datos para transferir · {activeLabel}</strong>
          {selectedMethod?.isTestData && (
            <span className="badge" data-tone="amber">
              Datos de prueba
            </span>
          )}
        </div>

        {loading && !selectedMethod ? (
          <p className="small muted">Cargando datos de transferencia…</p>
        ) : !selectedMethod ? (
          <p className="small muted">
            <Info size={14} aria-hidden="true" /> Conéctate al servidor para consultar los datos de transferencia actualizados.
          </p>
        ) : (
          <>
            <dl className="payment-details-list">
              {selectedMethod.fields.map((item) => (
                <div key={item.key} className="payment-details-row">
                  <dt className="small muted">{item.label}</dt>
                  <dd className="payment-details-row__value">
                    <span className="tabular-nums">{item.value}</span>
                    {item.copyable && (
                      <button
                        type="button"
                        className="btn btn--subtle small-button payment-copy-btn"
                        aria-label={`Copiar ${item.label}`}
                        onClick={() => void handleCopyField(item.key, item.value)}
                      >
                        {copiedKey === item.key ? (
                          <Check size={14} aria-hidden="true" />
                        ) : (
                          <Copy size={14} aria-hidden="true" />
                        )}
                        {copiedKey === item.key ? "Copiado" : "Copiar"}
                      </button>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
            {selectedMethod.instructions && (
              <p className="payment-details-note small muted">{selectedMethod.instructions}</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

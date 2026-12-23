import { useCallback, useEffect, useRef, useState } from "react";
import { CircleNotch, WarningCircle } from "@phosphor-icons/react";
import { getAccountView } from "../../shared/api/account";
import { getBillingMetrics, type BillingMetricsView } from "../../shared/api/billing";
import { civilMidnightUtc, civilToday, shiftCivil } from "../appointments/presentation";
import { amountByCurrency, billingErrorMessage, formatMoney } from "./presentation";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function civilStartIso(zone: string, dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(civilMidnightUtc(zone, y, m, d)).toISOString();
}

export default function MetricsTab() {
  const [fromDate, setFromDate] = useState("");
  const [untilDate, setUntilDate] = useState("");
  const [timeZone, setTimeZone] = useState<string | null>(null);
  const [tzReady, setTzReady] = useState(false);
  const [metrics, setMetrics] = useState<BillingMetricsView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reqRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const fallbackZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    getAccountView()
      .then((screen) => {
        if (cancelled) return;
        const zone = screen.account?.timeZone ?? fallbackZone;
        const today = civilToday(zone);
        setTimeZone(zone);
        setFromDate(shiftCivil(zone, today, -30));
        setUntilDate(today);
        setTzReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        const today = civilToday(fallbackZone);
        setTimeZone(fallbackZone);
        setFromDate(shiftCivil(fallbackZone, today, -30));
        setUntilDate(today);
        setTzReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const load = useCallback(async () => {
    if (!tzReady) return;
    if (!ISO_DATE_RE.test(fromDate) || !ISO_DATE_RE.test(untilDate)) {
      setError("Indica fechas válidas en formato AAAA-MM-DD para calcular métricas.");
      setMetrics(null);
      setLoading(false);
      return;
    }
    if (fromDate > untilDate) {
      setError("La fecha inicial no puede ser posterior a la fecha final.");
      setMetrics(null);
      setLoading(false);
      return;
    }
    const activeZone = timeZone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    const reqId = ++reqRef.current;
    setLoading(true);
    setError(null);
    try {
      // Match API half-open [from, until) window: start of fromDate to start of (untilDate + 1 day).
      const data = await getBillingMetrics({
        from: civilStartIso(activeZone, fromDate),
        until: civilStartIso(activeZone, shiftCivil(activeZone, untilDate, 1)),
      });
      if (reqRef.current === reqId) setMetrics(data);
    } catch (err: unknown) {
      if (reqRef.current === reqId) {
        setMetrics(null);
        setError(billingErrorMessage(err));
      }
    } finally {
      if (reqRef.current === reqId) setLoading(false);
    }
  }, [tzReady, fromDate, untilDate, timeZone]);

  useEffect(() => {
    if (!tzReady) return;
    void load();
    return () => {
      reqRef.current += 1;
    };
  }, [tzReady, load]);

  return (
    <div className="billing-stack">
      <p className="billing-basis-note">
        Los totales en USD y VES se muestran siempre por separado y nunca se suman entre sí.{" "}
        <strong>Facturado y saldo pendiente</strong> usan la fecha de emisión;{" "}
        <strong>recaudado</strong> usa la fecha de aprobación o registro;{" "}
        <strong>anulaciones</strong> usan la fecha de anulación.
        {timeZone ? ` Zona horaria de la cuenta: ${timeZone}.` : ""}
      </p>

      <div className="billing-filters">
        <div className="field">
          <label htmlFor="metrics-from">Desde</label>
          <input
            id="metrics-from"
            type="date"
            className="tabular-nums"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="metrics-until">Hasta</label>
          <input
            id="metrics-until"
            type="date"
            className="tabular-nums"
            value={untilDate}
            onChange={(e) => setUntilDate(e.target.value)}
          />
        </div>
        <div>
          <button type="button" className="btn" onClick={() => void load()}>
            Actualizar
          </button>
        </div>
      </div>

      {error && (
        <div className="billing-notice billing-notice--error" role="alert">
          <WarningCircle size={18} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <p className="muted" role="status">
          <CircleNotch size={16} className="spin" aria-hidden="true" /> Calculando métricas…
        </p>
      ) : metrics ? (
        <>
          <div className="billing-metrics-split">
            {(["USD", "VES"] as const).map((currency) => (
              <section key={currency} className="billing-currency-panel" aria-label={`Totales en ${currency}`}>
                <h2>Totales en {currency}</h2>
                <div className="billing-kpi-row">
                  <span className="billing-kpi-label">Facturado (por emisión)</span>
                  <span className="billing-kpi-value">
                    {formatMoney(amountByCurrency(metrics.charged, currency), currency)}
                  </span>
                </div>
                <div className="billing-kpi-row">
                  <span className="billing-kpi-label">Recaudado (por aprobación)</span>
                  <span className="billing-kpi-value">
                    {formatMoney(amountByCurrency(metrics.collected, currency), currency)}
                  </span>
                </div>
                <div className="billing-kpi-row">
                  <span className="billing-kpi-label">Saldo pendiente (por emisión)</span>
                  <span className="billing-kpi-value">
                    {formatMoney(amountByCurrency(metrics.outstanding, currency), currency)}
                  </span>
                </div>
                <div className="billing-kpi-row">
                  <span className="billing-kpi-label">Anulaciones</span>
                  <span className="billing-kpi-value">
                    {formatMoney(amountByCurrency(metrics.annulments, currency), currency)}
                  </span>
                </div>
              </section>
            ))}
          </div>

          <div className="billing-kpi-grid">
            <div className="billing-kpi-card">
              <span className="billing-kpi-label">Reportes pendientes de revisión</span>
              <span className="billing-kpi-value">{metrics.pendingReview}</span>
            </div>
            <div className="billing-kpi-card">
              <span className="billing-kpi-label">Cargos con pago parcial</span>
              <span className="billing-kpi-value">{metrics.partiallyPaid}</span>
            </div>
            <div className="billing-kpi-card">
              <span className="billing-kpi-label">Cargos pagados</span>
              <span className="billing-kpi-value">{metrics.paidCharges}</span>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

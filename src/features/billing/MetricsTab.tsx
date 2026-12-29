import { CircleNotch, WarningCircle } from "@phosphor-icons/react";
import type { BillingMetricsView } from "../../shared/api/billing";
import { amountByCurrency, formatMoney } from "./presentation";

interface MetricsTabProps {
  externalState: {
    metrics: BillingMetricsView | null;
    loading: boolean;
    error: string | null;
    timeZone: string;
  };
}

export default function MetricsTab({ externalState }: MetricsTabProps) {
  const {
    metrics: displayedMetrics,
    loading: displayedLoading,
    error: displayedError,
    timeZone: displayedTimeZone,
  } = externalState;

  return (
    <div className="billing-stack">
      <p className="billing-basis-note">
        Los totales en USD y VES se muestran siempre por separado y nunca se suman entre sí.{" "}
        <strong>Facturado y saldo pendiente</strong> usan la fecha de emisión;{" "}
        <strong>recaudado</strong> usa la fecha de aprobación o registro;{" "}
        <strong>anulaciones</strong> usan la fecha de anulación.
        {displayedTimeZone ? ` Zona horaria de la cuenta: ${displayedTimeZone}.` : ""}
      </p>

      {displayedError && (
        <div className="billing-notice billing-notice--error" role="alert">
          <WarningCircle size={18} aria-hidden="true" />
          <span>{displayedError}</span>
        </div>
      )}

      {displayedLoading ? (
        <p className="muted" role="status">
          <CircleNotch size={16} className="spin" aria-hidden="true" /> Calculando métricas…
        </p>
      ) : displayedMetrics ? (
        <>
          <div className="billing-metrics-split">
            {(["USD", "VES"] as const).map((currency) => (
              <section key={currency} className="billing-currency-panel" aria-label={`Totales en ${currency}`}>
                <h2>Totales en {currency}</h2>
                <div className="billing-kpi-row">
                  <span className="billing-kpi-label">Facturado (por emisión)</span>
                  <span className="billing-kpi-value">
                    {formatMoney(amountByCurrency(displayedMetrics.charged, currency), currency)}
                  </span>
                </div>
                <div className="billing-kpi-row">
                  <span className="billing-kpi-label">Recaudado (por aprobación)</span>
                  <span className="billing-kpi-value">
                    {formatMoney(amountByCurrency(displayedMetrics.collected, currency), currency)}
                  </span>
                </div>
                <div className="billing-kpi-row">
                  <span className="billing-kpi-label">Saldo pendiente (por emisión)</span>
                  <span className="billing-kpi-value">
                    {formatMoney(amountByCurrency(displayedMetrics.outstanding, currency), currency)}
                  </span>
                </div>
                <div className="billing-kpi-row">
                  <span className="billing-kpi-label">Anulaciones</span>
                  <span className="billing-kpi-value">
                    {formatMoney(amountByCurrency(displayedMetrics.annulments, currency), currency)}
                  </span>
                </div>
              </section>
            ))}
          </div>

          <div className="billing-kpi-grid">
            <div className="billing-kpi-card">
              <span className="billing-kpi-label">Reportes pendientes de revisión</span>
              <span className="billing-kpi-value">{displayedMetrics.pendingReview}</span>
            </div>
            <div className="billing-kpi-card">
              <span className="billing-kpi-label">Cargos con pago parcial</span>
              <span className="billing-kpi-value">{displayedMetrics.partiallyPaid}</span>
            </div>
            <div className="billing-kpi-card">
              <span className="billing-kpi-label">Cargos pagados</span>
              <span className="billing-kpi-value">{displayedMetrics.paidCharges}</span>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

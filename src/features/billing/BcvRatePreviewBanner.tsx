import { CircleNotch, Warning } from "@phosphor-icons/react";
import type { BillingRateView } from "../../shared/api/billing";

interface Props {
  validDate: boolean;
  dateLabel: string;
  dateValue: string;
  ratesLoading: boolean;
  ratesError: string | null;
  applicableRate: BillingRateView | null;
  convertedPreview: string | null;
  roundsToZeroUsd: boolean;
  disclaimer?: string;
  onRetry: () => void;
}

export default function BcvRatePreviewBanner({
  validDate,
  dateLabel,
  dateValue,
  ratesLoading,
  ratesError,
  applicableRate,
  convertedPreview,
  roundsToZeroUsd,
  disclaimer,
  onRetry,
}: Props) {
  return (
    <div className="billing-notice billing-notice--warn">
      <Warning size={18} aria-hidden="true" />
      {!validDate ? (
        <span>
          Indica una {dateLabel} válida (AAAA-MM-DD) para consultar la tasa de cambio.
        </span>
      ) : ratesLoading ? (
        <span role="status">
          <CircleNotch size={14} className="spin" aria-hidden="true" /> Consultando tasa de cambio
          aplicable…
        </span>
      ) : ratesError ? (
        <span>
          No se pudo consultar la tasa de cambio aplicable: {ratesError}{" "}
          <button type="button" className="btn btn--subtle" onClick={onRetry}>
            Reintentar
          </button>
        </span>
      ) : !applicableRate ? (
        <span>
          No se encontró tasa de cambio para <span className="tabular-nums">{dateValue}</span>. La
          tasa BCV se sincroniza automáticamente; reintenta en unos segundos.
        </span>
      ) : !convertedPreview ? (
        <span>
          Tasa {applicableRate.source}{" "}
          <span className="tabular-nums">{applicableRate.rateDate}</span> (
          <span className="tabular-nums">{applicableRate.rateVesPerUsd}</span> VES/USD) disponible.
          Ingresa un monto válido en VES para ver la conversión.
        </span>
      ) : (
        <span>
          Conversión exacta con tasa {applicableRate.source}{" "}
          <span className="tabular-nums">{applicableRate.rateDate}</span> (
          <span className="tabular-nums">{applicableRate.rateVesPerUsd}</span> VES/USD):{" "}
          <strong className="tabular-nums">${convertedPreview} USD</strong>.
          {roundsToZeroUsd
            ? " El monto es demasiado bajo y redondea a $0.00 USD."
            : disclaimer
              ? ` ${disclaimer}`
              : ""}
        </span>
      )}
    </div>
  );
}

import {
  ArrowsClockwise,
  CalendarBlank,
  CaretDown,
  GlobeHemisphereWest,
  Info,
  LinkSimple,
  SealCheck,
  Warning,
  WarningCircle,
} from "@phosphor-icons/react";
import type { CatalogContext, IngredientLinkStatus } from "../../shared/api/vademecum";
import { formatVademecumDate, formatVademecumError } from "./vademecum-helpers";

interface CatalogBannerProps {
  catalog: CatalogContext;
  compact?: boolean;
}

export function VademecumCatalogBanner({ catalog, compact = false }: CatalogBannerProps) {
  return (
    <aside className="vad-notice-banner" aria-label="Aviso médico y contexto del catálogo">
      <div className="vad-notice-banner__main">
        <span className="badge" data-tone="blue">
          <GlobeHemisphereWest size={14} aria-hidden="true" />
          <span>En línea · Solo lectura</span>
        </span>
        <p className="vad-notice-banner__text">
          <Info size={16} aria-hidden="true" className="vad-notice-banner__icon" />
          <span>{catalog.medicalNotice}</span>
        </p>
      </div>

      <details className="vad-catalog-meta">
        <summary className="vad-catalog-meta__summary tabular-nums">
          <CalendarBlank size={14} aria-hidden="true" />
          <span>Corte: {formatVademecumDate(catalog.registryCutoffDate)}</span>
          <CaretDown size={14} aria-hidden="true" className="vad-catalog-meta__chevron" />
        </summary>
        <div className="vad-catalog-meta__body tabular-nums">
          <span>
            Esquema: <code className="vad-code">{catalog.schemaVersion}</code>
          </span>
          {!compact && (
            <span title={catalog.sourceSha256}>
              SHA-256: <code className="vad-code vad-code--sha">{catalog.sourceSha256}</code>
            </span>
          )}
        </div>
      </details>
    </aside>
  );
}

interface ErrorCardProps {
  error: unknown;
  onRetry?: () => void;
}

export function VademecumErrorCard({ error, onRetry }: ErrorCardProps) {
  const info = formatVademecumError(error);
  return (
    <section className="vad-error-card" role="alert">
      <div className="vad-error-card__head">
        <WarningCircle size={18} aria-hidden="true" />
        <h2>{info.title}</h2>
      </div>
      <p className="vad-prose">{info.detail}</p>
      {info.retryable && onRetry && (
        <div className="vad-error-card__actions">
          <button type="button" className="btn" onClick={onRetry}>
            <ArrowsClockwise size={16} aria-hidden="true" />
            <span>Reintentar consulta</span>
          </button>
        </div>
      )}
    </section>
  );
}

export function VademecumLinkStatusIcon({ status }: { status: IngredientLinkStatus }) {
  if (status === "complete") return <SealCheck size={14} aria-hidden="true" />;
  if (
    status === "historical_complete" ||
    status === "product_reference" ||
    status === "combination_only"
  ) {
    return <LinkSimple size={14} aria-hidden="true" />;
  }
  if (status === "unlinked") return <Info size={14} aria-hidden="true" />;
  return <Warning size={14} aria-hidden="true" />;
}

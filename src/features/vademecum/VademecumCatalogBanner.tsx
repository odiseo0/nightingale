import { ArrowsClockwise, GlobeHemisphereWest, Info, WarningCircle } from "@phosphor-icons/react";
import type { CatalogContext } from "../../shared/api/vademecum";
import { formatVademecumDate, formatVademecumError } from "./vademecum-helpers";

interface CatalogBannerProps {
  catalog: CatalogContext;
  compact?: boolean;
}

export function VademecumCatalogBanner({ catalog, compact = false }: CatalogBannerProps) {
  return (
    <aside className="vad-notice-banner" aria-label="Aviso médico y contexto del catálogo">
      <div className="vad-notice-banner__head">
        <span className="vad-badge vad-badge--info">
          <GlobeHemisphereWest size={14} aria-hidden="true" />
          <span>Consulta en línea · Solo lectura</span>
        </span>
        <div className="vad-notice-banner__meta tabular-nums">
          <span>
            Corte de registro: <strong>{formatVademecumDate(catalog.registryCutoffDate)}</strong>
          </span>
          <span>
            Esquema: <code className="vad-code">{catalog.schemaVersion}</code>
          </span>
          {!compact && (
            <span title={catalog.sourceSha256}>
              SHA-256: <code className="vad-code vad-code--sha">{catalog.sourceSha256}</code>
            </span>
          )}
        </div>
      </div>
      <p className="vad-notice-banner__text">
        <Info size={16} aria-hidden="true" className="vad-notice-banner__icon" />
        <span>{catalog.medicalNotice}</span>
      </p>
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
        <WarningCircle size={20} aria-hidden="true" />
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

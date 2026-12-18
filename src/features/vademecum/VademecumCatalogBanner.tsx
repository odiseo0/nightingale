import { useRef, useState } from "react";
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
  X,
} from "@phosphor-icons/react";
import type { CatalogContext, IngredientLinkStatus } from "../../shared/api/vademecum";
import { formatVademecumDate, formatVademecumError } from "./vademecum-helpers";

const CATALOG_BANNER_DISMISSED_KEY = "nightingale.vademecum.bannerDismissed";

function isCatalogBannerDismissed(): boolean {
  try {
    return typeof window !== "undefined" &&
      window.localStorage.getItem(CATALOG_BANNER_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function persistCatalogBannerDismissed(): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(CATALOG_BANNER_DISMISSED_KEY, "1");
    }
  } catch {
    // Ignore storage quota or restricted context errors
  }
}

interface CatalogBannerProps {
  catalog: CatalogContext;
  compact?: boolean;
}

export function VademecumCatalogBanner({ catalog, compact = false }: CatalogBannerProps) {
  const [dismissed, setDismissed] = useState<boolean>(() => isCatalogBannerDismissed());
  const bannerRef = useRef<HTMLElement | null>(null);

  if (dismissed) {
    return null;
  }

  const handleDismiss = () => {
    const hadFocus = Boolean(
      typeof document !== "undefined" &&
        bannerRef.current &&
        bannerRef.current.contains(document.activeElement),
    );
    persistCatalogBannerDismissed();
    setDismissed(true);
    if (hadFocus) {
      window.requestAnimationFrame(() => {
        const nextFocusTarget = document.querySelector<HTMLElement>(
          "#vad-search-input, .vad-back-row a, .vad-page a, .vad-page button",
        );
        if (nextFocusTarget) {
          nextFocusTarget.focus();
        } else {
          const fallbackContainer = document.querySelector<HTMLElement>(".vad-page, main");
          if (fallbackContainer) {
            if (!fallbackContainer.hasAttribute("tabindex")) {
              fallbackContainer.setAttribute("tabindex", "-1");
            }
            fallbackContainer.focus();
          }
        }
      });
    }
  };

  return (
    <aside
      ref={bannerRef}
      className="vad-notice-banner"
      aria-label="Aviso médico y contexto del catálogo"
    >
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

      <div className="vad-notice-banner__actions">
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

        <button
          type="button"
          className="vad-notice-banner__close"
          onClick={handleDismiss}
          aria-label="Ocultar aviso del catálogo"
          title="Ocultar aviso"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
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

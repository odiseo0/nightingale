import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { CircleNotch, WarningCircle } from "@phosphor-icons/react";
import { getBillingAccess, type BillingAccessView } from "../../shared/api/billing";
import { billingErrorMessage } from "./presentation";
import ChargesTab from "./ChargesTab";
import ReviewsTab from "./ReviewsTab";
import RatesTab from "./RatesTab";
import MetricsTab from "./MetricsTab";

type BillingTab = "charges" | "reviews" | "rates" | "metrics";

export default function BillingPage() {
  const [access, setAccess] = useState<BillingAccessView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<BillingTab>("charges");
  const [reloadTick, setReloadTick] = useState(0);
  const tabRefs = useRef<Partial<Record<BillingTab, HTMLButtonElement | null>>>({});

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    getBillingAccess()
      .then((loaded) => {
        if (!cancelled) setAccess(loaded);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setAccess(null);
          setLoadError(billingErrorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  if (loading) {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Cargando módulo de facturación…</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <section className="panel billing-stack">
        <h1 className="page-heading">Facturación</h1>
        <div className="billing-notice billing-notice--error" role="alert">
          <WarningCircle size={18} aria-hidden="true" />
          <span>{loadError}</span>
        </div>
        <div>
          <button
            type="button"
            className="btn"
            onClick={() => setReloadTick((tick) => tick + 1)}
          >
            Reintentar
          </button>
        </div>
      </section>
    );
  }

  const canEnter = Boolean(
    access && (access.billingRead || access.billingCharges || access.billingReview),
  );
  if (!access || !canEnter) {
    return (
      <section className="panel">
        <h1 className="page-heading">Facturación</h1>
        <p className="muted">
          No tienes permisos de facturación en esta cuenta. Solicita acceso al titular en
          Configuración → Equipo y permisos.
        </p>
      </section>
    );
  }

  const tabs: { id: BillingTab; label: string }[] = [
    ...(access.billingRead || access.billingCharges
      ? [{ id: "charges" as const, label: "Cargos" }]
      : []),
    ...(access.billingRead || access.billingReview
      ? [{ id: "reviews" as const, label: "Revisión de reportes" }]
      : []),
    ...(access.billingRead || access.billingReview
      ? [{ id: "rates" as const, label: "Tasas BCV" }]
      : []),
    ...(access.billingRead ? [{ id: "metrics" as const, label: "Métricas" }] : []),
  ];

  const activeTab = tabs.some((item) => item.id === tab) ? tab : tabs[0].id;

  function focusTab(nextId: BillingTab) {
    setTab(nextId);
    queueMicrotask(() => {
      tabRefs.current[nextId]?.focus();
    });
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const idx = tabs.findIndex((t) => t.id === activeTab);
    if (event.key === "ArrowRight") {
      event.preventDefault();
      focusTab(tabs[(idx + 1) % tabs.length].id);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      focusTab(tabs[(idx - 1 + tabs.length) % tabs.length].id);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusTab(tabs[0].id);
    } else if (event.key === "End") {
      event.preventDefault();
      focusTab(tabs[tabs.length - 1].id);
    }
  }

  return (
    <div className="billing-stack">
      <div className="page-header">
        <h1 className="page-heading">Facturación</h1>
      </div>

      <section className="panel billing-stack">
        <div
          className="billing-tabs"
          role="tablist"
          aria-label="Secciones de facturación"
          onKeyDown={handleTabKeyDown}
        >
          {tabs.map((item) => (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[item.id] = el;
              }}
              id={`billing-tab-${item.id}`}
              type="button"
              role="tab"
              className="billing-tab"
              aria-selected={activeTab === item.id}
              aria-controls={`billing-panel-${item.id}`}
              tabIndex={activeTab === item.id ? 0 : -1}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div
          id={`billing-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`billing-tab-${activeTab}`}
        >
          {activeTab === "charges" && (access.billingRead || access.billingCharges) && (
            <ChargesTab access={access} headingLevel="h2" />
          )}
          {activeTab === "reviews" && (access.billingRead || access.billingReview) && (
            <ReviewsTab access={access} />
          )}
          {activeTab === "rates" && (access.billingRead || access.billingReview) && (
            <RatesTab canRegister={access.billingReview} />
          )}
          {activeTab === "metrics" && access.billingRead && <MetricsTab />}
        </div>
      </section>
    </div>
  );
}

import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  BookOpenText,
  Buildings,
  CalendarBlank,
  CircleNotch,
  Factory,
  FileText,
  Fingerprint,
  LinkSimple,
  Package,
  SealCheck,
  Tag,
} from "@phosphor-icons/react";
import { getVademecumProduct, type ProductResponse } from "../../shared/api/vademecum";
import {
  VademecumCatalogBanner,
  VademecumErrorCard,
  VademecumLinkStatusIcon,
} from "./VademecumCatalogBanner";
import {
  INGREDIENT_LINK_STATUS_META,
  INGREDIENT_RESOLUTION_META,
  badgeDataTone,
  formatVademecumDate,
  labelMetaOrFallback,
  monographDetailUrl,
} from "./vademecum-helpers";

export default function VademecumProductPage() {
  const [searchParams] = useSearchParams();
  const registrationNumber = searchParams.get("registro")?.trim() ?? "";

  const [reloadTick, setReloadTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [data, setData] = useState<ProductResponse | null>(null);

  useEffect(() => {
    if (!registrationNumber) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);

    getVademecumProduct({ registrationNumber })
      .then((res) => {
        if (!cancelled) {
          setData(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [registrationNumber, reloadTick]);

  if (!registrationNumber) {
    return (
      <div className="vad-page">
        <div className="vad-back-row">
          <Link to="/vademecum?tab=productos" className="btn">
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Volver a productos registrados</span>
          </Link>
        </div>
        <VademecumErrorCard
          error={new Error("No se especificó el número de registro sanitario.")}
        />
      </div>
    );
  }

  if (error) {
    return (
      <div className="vad-page">
        <div className="vad-back-row">
          <Link to="/vademecum?tab=productos" className="btn">
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Volver a productos registrados</span>
          </Link>
        </div>
        <VademecumErrorCard error={error} onRetry={() => setReloadTick((n) => n + 1)} />
      </div>
    );
  }

  if (loading || !data) {
    return (
      <div className="vad-page">
        <div className="vad-loading" role="status" aria-live="polite">
          <CircleNotch size={18} aria-hidden="true" className="spin" />
          <span>Cargando ficha de registro sanitario…</span>
        </div>
      </div>
    );
  }

  const { catalog, product } = data;
  const linkMeta = labelMetaOrFallback(
    INGREDIENT_LINK_STATUS_META,
    product.ingredientLinkStatus,
  );
  const resolutionMeta = labelMetaOrFallback(
    INGREDIENT_RESOLUTION_META,
    product.ingredientResolution,
  );

  return (
    <div className="vad-page">
      <div className="vad-back-row">
        <Link to="/vademecum?tab=productos" className="btn">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Volver a productos registrados</span>
        </Link>
      </div>

      <VademecumCatalogBanner catalog={catalog} />

      <header className="vad-monograph-hero">
        <div className="vad-monograph-hero__main">
          <span className="vad-hero-emblem" aria-hidden="true">
            <Package size={24} />
          </span>
          <div className="vad-monograph-hero__copy">
            <div className="vad-monograph-hero__badges">
              <span className="badge" data-tone="blue">
                <Package size={14} aria-hidden="true" />
                <span>Registro sanitario venezolano</span>
              </span>
              <span className="badge" data-tone={badgeDataTone(linkMeta.tone)}>
                <VademecumLinkStatusIcon status={product.ingredientLinkStatus} />
                <span>{linkMeta.label}</span>
              </span>
              <span className="badge" data-tone={badgeDataTone(resolutionMeta.tone)}>
                <Tag size={14} aria-hidden="true" />
                <span>{resolutionMeta.label}</span>
              </span>
            </div>
            <h1 className="vad-hero-title">{product.name}</h1>
            <p className="vad-hero-subtitle">
              Principio activo declarado: <strong>{product.activeIngredientText || "—"}</strong>
            </p>
          </div>
        </div>
      </header>

      <div className="vad-product-grid">
        <section className="vad-section" aria-label="Datos del registro sanitario">
          <div className="vad-section-head">
            <div className="vad-section-head__title-group">
              <span className="vad-section-icon vad-section-icon--blue" aria-hidden="true">
                <SealCheck size={18} />
              </span>
              <div className="vad-section-head__text">
                <h2>Registro sanitario</h2>
              </div>
            </div>
          </div>
          <dl className="vad-dl">
            <div>
              <dt className="vad-dl-term">
                <Fingerprint size={14} aria-hidden="true" />
                <span>Número de registro</span>
              </dt>
              <dd className="tabular-nums">
                <code className="vad-code">{product.registrationNumber}</code>
              </dd>
            </div>
            <div>
              <dt className="vad-dl-term">
                <CalendarBlank size={14} aria-hidden="true" />
                <span>Fecha de aprobación</span>
              </dt>
              <dd className="tabular-nums">{formatVademecumDate(product.approvedAt)}</dd>
            </div>
            <div>
              <dt className="vad-dl-term">
                <CalendarBlank size={14} aria-hidden="true" />
                <span>Válido hasta</span>
              </dt>
              <dd className="tabular-nums">{formatVademecumDate(product.validUntil)}</dd>
            </div>
            <div>
              <dt className="vad-dl-term">
                <Buildings size={14} aria-hidden="true" />
                <span>Representante</span>
              </dt>
              <dd>{product.representative || "—"}</dd>
            </div>
            <div>
              <dt className="vad-dl-term">
                <Factory size={14} aria-hidden="true" />
                <span>Fabricante</span>
              </dt>
              <dd>{product.manufacturer ?? "No especificado"}</dd>
            </div>
          </dl>
        </section>

        <section className="vad-section" aria-label="Vinculación con monografías">
          <div className="vad-section-head">
            <div className="vad-section-head__title-group">
              <span className="vad-section-icon vad-section-icon--blue" aria-hidden="true">
                <LinkSimple size={18} />
              </span>
              <div className="vad-section-head__text">
                <h2>Vinculación farmacológica</h2>
              </div>
            </div>
          </div>

          <div className="vad-stack">
            <div>
              <h3>Monografías vinculadas</h3>
              {product.monographIds.length === 0 ? (
                <p className="vad-muted">Sin monografías principales vinculadas.</p>
              ) : (
                <div className="vad-chip-row">
                  {product.monographIds.map((mid) => (
                    <Link
                      key={mid}
                      to={monographDetailUrl(mid)}
                      className="vad-monograph-pill"
                    >
                      <BookOpenText size={14} aria-hidden="true" />
                      <span>{mid}</span>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            {product.combinationMonographIds.length > 0 && (
              <div>
                <h3>Monografías de combinación</h3>
                <div className="vad-chip-row">
                  {product.combinationMonographIds.map((mid) => (
                    <Link
                      key={mid}
                      to={monographDetailUrl(mid)}
                      className="vad-monograph-pill"
                    >
                      <BookOpenText size={14} aria-hidden="true" />
                      <span>{mid}</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {product.canonicalIngredientIds.length > 0 && (
              <div>
                <h3>Identificadores canónicos de principio activo</h3>
                <div className="vad-chip-row">
                  {product.canonicalIngredientIds.map((cid) => (
                    <code key={cid} className="vad-code">
                      {cid}
                    </code>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {product.productReference && (
        <section className="vad-section" aria-label="Referencia documental del producto">
          <div className="vad-section-head">
            <div className="vad-section-head__title-group">
              <span className="vad-section-icon vad-section-icon--neutral" aria-hidden="true">
                <FileText size={18} />
              </span>
              <div className="vad-section-head__text">
                <h2>Referencia documental del producto</h2>
              </div>
            </div>
          </div>
          <dl className="vad-dl">
            <div>
              <dt>Alcance</dt>
              <dd>{product.productReference.scope}</dd>
            </div>
            <div>
              <dt>Nota de coincidencia</dt>
              <dd className="vad-prose">{product.productReference.matchNote}</dd>
            </div>
          </dl>

          {product.productReference.monographIds.length > 0 && (
            <div className="vad-stack vad-stack--mt-12">
              <h3>Monografías referenciadas</h3>
              <div className="vad-chip-row">
                {product.productReference.monographIds.map((mid) => (
                  <Link key={mid} to={monographDetailUrl(mid)} className="vad-monograph-pill">
                    <BookOpenText size={14} aria-hidden="true" />
                    <span>{mid}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {product.productReference.sources.length > 0 && (
            <div className="vad-stack vad-stack--mt-12">
              <h3>Fuentes de referencia</h3>
              {product.productReference.sources.map((src, idx) => (
                <article key={`${src.title}-${idx}`} className="vad-subcard">
                  <h3>{src.title}</h3>
                  <p className="vad-url-text">{src.url}</p>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

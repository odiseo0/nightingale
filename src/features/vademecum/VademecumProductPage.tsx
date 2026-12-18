import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  BookOpenText,
  Buildings,
  CalendarBlank,
  CaretDown,
  CaretRight,
  CircleNotch,
  Factory,
  FileText,
  Fingerprint,
  Package,
  Pill,
  SealCheck,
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
  formatMonographIdLabel,
  formatRegistryText,
  formatVademecumDate,
  labelMetaOrFallback,
  monographDetailUrl,
  normalizeComparisonKey,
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
          <span>Cargando ficha de producto…</span>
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

  const formattedIngredient = product.activeIngredientText
    ? formatRegistryText(product.activeIngredientText)
    : "—";
  const formattedRepresentative = formatRegistryText(product.representative) || "—";
  const manufacturerDisplay = (() => {
    if (!product.manufacturer?.trim()) return "No especificado";
    if (
      normalizeComparisonKey(product.manufacturer) ===
      normalizeComparisonKey(product.representative)
    ) {
      return "Mismo que el representante";
    }
    return formatRegistryText(product.manufacturer);
  })();

  const primaryIds = new Set(product.monographIds);
  const combinationOnlyIds = product.combinationMonographIds.filter((id) => !primaryIds.has(id));
  const hasAnyMonograph = product.monographIds.length > 0 || combinationOnlyIds.length > 0;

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
            <h1 className="vad-hero-title">{product.name}</h1>
            <p className="vad-hero-subtitle">
              Principio activo: <strong>{formattedIngredient}</strong>
            </p>
          </div>
        </div>
      </header>

      <div className="vad-product-grid">
        <section className="vad-section" aria-label="Monografías para consultar">
          <div className="vad-section-head">
            <div className="vad-section-head__title-group">
              <span className="vad-section-icon vad-section-icon--blue" aria-hidden="true">
                <BookOpenText size={18} />
              </span>
              <div className="vad-section-head__text">
                <h2>Monografías para consultar</h2>
                <p className="vad-section-sub">
                  Fichas clínicas vinculadas a este producto
                </p>
              </div>
            </div>
          </div>

          {!hasAnyMonograph ? (
            <div className="vad-stack">
              <p className="vad-muted">
                Este producto no tiene monografías clínicas vinculadas todavía. Puedes buscar su
                principio activo directamente en el catálogo.
              </p>
              <div>
                <Link to="/vademecum" className="btn">
                  <BookOpenText size={16} aria-hidden="true" />
                  <span>Buscar en el Vademecum</span>
                </Link>
              </div>
            </div>
          ) : (
            <div className="vad-stack">
              {product.monographIds.length > 0 && (
                <ul className="vad-monograph-link-list">
                  {product.monographIds.map((mid) => (
                    <li key={mid}>
                      <Link to={monographDetailUrl(mid)} className="vad-monograph-link-row">
                        <span className="vad-monograph-link-row__lead">
                          <span className="vad-row-emblem" aria-hidden="true">
                            <Pill size={16} />
                          </span>
                          <span className="vad-monograph-link-row__title">
                            {formatMonographIdLabel(mid)}
                          </span>
                        </span>
                        <span className="vad-monograph-link-row__action">
                          <span>Abrir monografía</span>
                          <CaretRight size={16} aria-hidden="true" />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}

              {combinationOnlyIds.length > 0 && (
                <div className="vad-stack">
                  <h3>Monografías de combinación</h3>
                  <ul className="vad-monograph-link-list">
                    {combinationOnlyIds.map((mid) => (
                      <li key={mid}>
                        <Link to={monographDetailUrl(mid)} className="vad-monograph-link-row">
                          <span className="vad-monograph-link-row__lead">
                            <span className="vad-row-emblem" aria-hidden="true">
                              <Pill size={16} />
                            </span>
                            <span className="vad-monograph-link-row__title">
                              {formatMonographIdLabel(mid)}
                            </span>
                          </span>
                          <span className="vad-monograph-link-row__action">
                            <span>Abrir monografía</span>
                            <CaretRight size={16} aria-hidden="true" />
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>

        <section className="vad-section" aria-label="Datos del registro sanitario">
          <div className="vad-section-head">
            <div className="vad-section-head__title-group">
              <span className="vad-section-icon vad-section-icon--blue" aria-hidden="true">
                <SealCheck size={18} />
              </span>
              <div className="vad-section-head__text">
                <h2>Registro sanitario</h2>
                <p className="vad-section-sub">Titularidad y vigencia del registro</p>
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
                <span>Vigencia</span>
              </dt>
              <dd className="tabular-nums">
                {formatVademecumDate(product.approvedAt)} —{" "}
                {formatVademecumDate(product.validUntil)}
              </dd>
            </div>
            <div>
              <dt className="vad-dl-term">
                <Buildings size={14} aria-hidden="true" />
                <span>Representante</span>
              </dt>
              <dd>{formattedRepresentative}</dd>
            </div>
            <div>
              <dt className="vad-dl-term">
                <Factory size={14} aria-hidden="true" />
                <span>Fabricante</span>
              </dt>
              <dd>{manufacturerDisplay}</dd>
            </div>
          </dl>
        </section>
      </div>

      <details key={registrationNumber} className="vad-disclosure vad-disclosure--surface">
        <summary className="vad-disclosure__summary">
          <span className="vad-disclosure__head">
            <FileText size={16} aria-hidden="true" className="vad-cell-icon" />
            <span className="vad-disclosure__title">Detalles técnicos y trazabilidad</span>
          </span>
          <CaretDown size={16} aria-hidden="true" className="vad-accordion-chevron" />
        </summary>
        <div className="vad-disclosure__body vad-stack">
          <dl className="vad-dl">
            <div>
              <dt>Estado de vinculación</dt>
              <dd>
                <span className="badge" data-tone={badgeDataTone(linkMeta.tone)}>
                  <VademecumLinkStatusIcon status={product.ingredientLinkStatus} />
                  <span>{linkMeta.label}</span>
                </span>
              </dd>
            </div>
            <div>
              <dt>Origen de resolución</dt>
              <dd>{resolutionMeta.label}</dd>
            </div>
            {product.canonicalIngredientIds.length > 0 && (
              <div>
                <dt>Identificadores canónicos de principio activo</dt>
                <dd>
                  <div className="vad-chip-row">
                    {product.canonicalIngredientIds.map((cid) => (
                      <code key={cid} className="vad-code">
                        {cid}
                      </code>
                    ))}
                  </div>
                </dd>
              </div>
            )}
          </dl>

          {product.productReference && (
            <div className="vad-stack">
              <h3>Referencia documental del producto</h3>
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
                <div className="vad-stack">
                  <h4>Monografías referenciadas</h4>
                  <div className="vad-chip-row">
                    {product.productReference.monographIds.map((mid) => (
                      <Link key={mid} to={monographDetailUrl(mid)} className="vad-monograph-pill">
                        <BookOpenText size={14} aria-hidden="true" />
                        <span>{formatMonographIdLabel(mid)}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {product.productReference.sources.length > 0 && (
                <div className="vad-stack">
                  <h4>Fuentes de referencia</h4>
                  <ul className="vad-clean-list">
                    {product.productReference.sources.map((src, idx) => (
                      <li key={`${src.title}-${idx}`} className="vad-clean-row">
                        <strong>{src.title}</strong>
                        <p className="vad-url-text">{src.url}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </details>
    </div>
  );
}

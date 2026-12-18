import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  MagnifyingGlass,
  Package,
  X,
} from "@phosphor-icons/react";
import {
  listVademecumMonographs,
  listVademecumProducts,
  type MonographPage,
  type ProductPage,
} from "../../shared/api/vademecum";
import { VademecumCatalogBanner, VademecumErrorCard } from "./VademecumCatalogBanner";
import {
  INGREDIENT_LINK_STATUS_META,
  REVIEW_STATUS_META,
  badgeDataTone,
  formatVademecumDate,
  labelMetaOrFallback,
  monographDetailUrl,
  productDetailUrl,
} from "./vademecum-helpers";

type CatalogTab = "monografias" | "productos";
const PAGE_SIZE = 24;

function parseTab(raw: string | null): CatalogTab {
  return raw === "productos" ? "productos" : "monografias";
}

function parsePage(raw: string | null): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

export default function VademecumPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = parseTab(searchParams.get("tab"));
  const query = searchParams.get("q") ?? "";
  const page = parsePage(searchParams.get("page"));

  const [draftQuery, setDraftQuery] = useState(query);
  const [reloadTick, setReloadTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [monographData, setMonographData] = useState<MonographPage | null>(null);
  const [productData, setProductData] = useState<ProductPage | null>(null);

  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    setDraftQuery(query);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const trimmedQ = query.trim() || undefined;
    if (activeTab === "monografias") {
      listVademecumMonographs({ q: trimmedQ, page, shows: PAGE_SIZE })
        .then((res) => {
          if (!cancelled) {
            setMonographData(res);
            setLoading(false);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setError(err);
            setLoading(false);
          }
        });
    } else {
      listVademecumProducts({ q: trimmedQ, page, shows: PAGE_SIZE })
        .then((res) => {
          if (!cancelled) {
            setProductData(res);
            setLoading(false);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setError(err);
            setLoading(false);
          }
        });
    }

    return () => {
      cancelled = true;
    };
  }, [activeTab, query, page, reloadTick]);

  const updateParams = useCallback(
    (next: { tab?: CatalogTab; q?: string; page?: number }) => {
      const params = new URLSearchParams();
      const targetTab = next.tab ?? activeTab;
      const targetQ = next.q !== undefined ? next.q : query;
      const targetPage = next.page ?? 1;

      if (targetTab !== "monografias") params.set("tab", targetTab);
      if (targetQ.trim()) params.set("q", targetQ.trim());
      if (targetPage > 1) params.set("page", String(targetPage));
      setSearchParams(params);
    },
    [activeTab, query, setSearchParams],
  );

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const tabs: CatalogTab[] = ["monografias", "productos"];
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;

    if (nextIndex !== null) {
      event.preventDefault();
      updateParams({ tab: tabs[nextIndex], page: 1 });
      tabRefs.current[nextIndex]?.focus();
    }
  };

  const handleSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    updateParams({ q: draftQuery, page: 1 });
  };

  const handleClearSearch = () => {
    setDraftQuery("");
    updateParams({ q: "", page: 1 });
  };

  const activeCatalog =
    activeTab === "monografias" ? monographData?.catalog : productData?.catalog;
  const total =
    activeTab === "monografias" ? (monographData?.total ?? 0) : (productData?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="vad-page">
      <header className="page-header">
        <div>
          <h1 className="page-heading">Vademecum venezolano</h1>
          <p className="muted">
            Catálogo de referencia farmacológica y registro sanitario. Consulta en línea de solo lectura.
          </p>
        </div>
      </header>

      {activeCatalog && <VademecumCatalogBanner catalog={activeCatalog} />}

      <div className="vad-controls-bar">
        <div className="record-tabs" role="tablist" aria-label="Secciones del Vademecum">
          <button
            ref={(el) => {
              tabRefs.current[0] = el;
            }}
            type="button"
            role="tab"
            className="record-tab"
            aria-selected={activeTab === "monografias"}
            tabIndex={activeTab === "monografias" ? 0 : -1}
            onClick={() => updateParams({ tab: "monografias", page: 1 })}
            onKeyDown={(e) => handleTabKeyDown(e, 0)}
          >
            <BookOpenText size={16} aria-hidden="true" />
            <span>Monografías</span>
          </button>
          <button
            ref={(el) => {
              tabRefs.current[1] = el;
            }}
            type="button"
            role="tab"
            className="record-tab"
            aria-selected={activeTab === "productos"}
            tabIndex={activeTab === "productos" ? 0 : -1}
            onClick={() => updateParams({ tab: "productos", page: 1 })}
            onKeyDown={(e) => handleTabKeyDown(e, 1)}
          >
            <Package size={16} aria-hidden="true" />
            <span>Productos registrados</span>
          </button>
        </div>

        <search className="vad-search-landmark">
          <form className="vad-search-form" onSubmit={handleSearchSubmit}>
            <div className="vad-search-input-wrap">
              <MagnifyingGlass size={16} aria-hidden="true" className="vad-search-icon" />
              <label htmlFor="vad-search-input" className="sr-only">
                Buscar en el Vademecum
              </label>
              <input
                id="vad-search-input"
                type="search"
                className="vad-search-input"
                value={draftQuery}
                onChange={(e) => setDraftQuery(e.target.value)}
                placeholder={
                  activeTab === "monografias"
                    ? "Buscar principio activo, alias SISMED o código ATC…"
                    : "Buscar producto, principio activo o registro sanitario…"
                }
              />
              {draftQuery && (
                <button
                  type="button"
                  className="vad-search-clear"
                  onClick={handleClearSearch}
                  aria-label="Limpiar búsqueda"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </div>
            <button type="submit" className="btn btn--primary">
              Buscar
            </button>
          </form>
        </search>
      </div>

      {error ? (
        <VademecumErrorCard error={error} onRetry={() => setReloadTick((n) => n + 1)} />
      ) : loading ? (
        <div className="vad-loading" role="status" aria-live="polite">
          Consultando catálogo en línea…
        </div>
      ) : activeTab === "monografias" ? (
        <section aria-label="Resultados de monografías">
          {!monographData || monographData.items.length === 0 ? (
            <div className="vad-empty">
              <p>No se encontraron monografías{query.trim() ? ` para «${query.trim()}»` : ""}.</p>
              {query.trim() && (
                <button type="button" className="btn" onClick={handleClearSearch}>
                  Ver todas las monografías
                </button>
              )}
            </div>
          ) : (
            <div className="vad-monograph-grid">
              {monographData.items.map((item) => {
                const reviewMeta = labelMetaOrFallback(REVIEW_STATUS_META, item.review.status);
                return (
                  <article key={item.id} className="vad-monograph-card">
                    <div className="vad-monograph-card__head">
                      <span className="badge tabular-nums" data-tone="blue">{item.atc.code}</span>
                      <span className="badge" data-tone={badgeDataTone(reviewMeta.tone)}>
                        {reviewMeta.label}
                      </span>
                    </div>
                    <h2 className="vad-monograph-card__title">
                      <Link to={monographDetailUrl(item.id)} className="vad-card-link">
                        {item.name}
                      </Link>
                    </h2>
                    <p className="vad-monograph-card__atc">{item.atc.description}</p>
                    {item.sismedAliases.length > 0 && (
                      <div className="vad-chip-row" aria-label="Alias SISMED">
                        {item.sismedAliases.slice(0, 4).map((alias) => (
                          <span key={alias} className="vad-chip">
                            {alias}
                          </span>
                        ))}
                        {item.sismedAliases.length > 4 && (
                          <span className="vad-chip">+{item.sismedAliases.length - 4} más</span>
                        )}
                      </div>
                    )}
                    <div className="vad-monograph-card__foot">
                      <span className="vad-muted tabular-nums">
                        {item.review.date
                          ? `Revisión: ${formatVademecumDate(item.review.date)}`
                          : "Sin fecha de revisión local"}
                      </span>
                      <Link to={monographDetailUrl(item.id)} className="vad-inline-link">
                        Abrir monografía
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <section aria-label="Resultados de productos registrados">
          {!productData || productData.items.length === 0 ? (
            <div className="vad-empty">
              <p>
                No se encontraron productos registrados
                {query.trim() ? ` para «${query.trim()}»` : ""}.
              </p>
              {query.trim() && (
                <button type="button" className="btn" onClick={handleClearSearch}>
                  Ver todos los productos
                </button>
              )}
            </div>
          ) : (
            <div
              className="vad-table-wrapper"
              tabIndex={0}
              role="region"
              aria-label="Productos farmacéuticos registrados en Venezuela"
              style={
                {
                  "--label-1": '"Producto"',
                  "--label-2": '"Principio activo"',
                  "--label-3": '"Registro sanitario"',
                  "--label-4": '"Vigencia"',
                  "--label-5": '"Vinculación"',
                } as React.CSSProperties
              }
            >
              <table className="vad-table">
                <thead>
                  <tr>
                    <th scope="col">Producto</th>
                    <th scope="col">Principio activo</th>
                    <th scope="col">Registro sanitario</th>
                    <th scope="col">Vigencia</th>
                    <th scope="col">Vinculación</th>
                  </tr>
                </thead>
                <tbody>
                  {productData.items.map((product) => {
                    const linkMeta = labelMetaOrFallback(
                      INGREDIENT_LINK_STATUS_META,
                      product.ingredientLinkStatus,
                    );
                    return (
                      <tr key={product.registrationNumber}>
                        <td>
                          <Link
                            to={productDetailUrl(product.registrationNumber)}
                            className="vad-table-primary-link"
                          >
                            {product.name}
                          </Link>
                          <div className="vad-table-sub">{product.representative}</div>
                        </td>
                        <td>{product.activeIngredientText || "—"}</td>
                        <td className="tabular-nums">
                          <code className="vad-code">{product.registrationNumber}</code>
                        </td>
                        <td className="tabular-nums">
                          {formatVademecumDate(product.validUntil)}
                        </td>
                        <td>
                          <span className="badge" data-tone={badgeDataTone(linkMeta.tone)}>
                            {linkMeta.label}
                          </span>
                          {product.monographIds.length > 0 && (
                            <div className="vad-table-monographs">
                              {product.monographIds.slice(0, 2).map((mid) => (
                                <Link
                                  key={mid}
                                  to={monographDetailUrl(mid)}
                                  className="vad-inline-link"
                                >
                                  Monografía
                                </Link>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {!loading && !error && total > 0 && (
        <nav className="vad-pagination" aria-label="Paginación de resultados">
          <span className="vad-muted tabular-nums">
            Página {page} de {totalPages} · {total} resultados
          </span>
          <div className="vad-pagination__actions">
            <button
              type="button"
              className="btn"
              disabled={page <= 1}
              onClick={() => updateParams({ page: page - 1 })}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              <span>Anterior</span>
            </button>
            <button
              type="button"
              className="btn"
              disabled={page >= totalPages}
              onClick={() => updateParams({ page: page + 1 })}
            >
              <span>Siguiente</span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}

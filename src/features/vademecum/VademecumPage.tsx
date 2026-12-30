import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  CaretRight,
  CircleNotch,
  MagnifyingGlass,
  Package,
  Pill,
  Tag,
  X,
} from "@phosphor-icons/react";
import { useOptionalSessionAccess } from "../../app/SessionAccessContext";
import {
  listVademecumMonographs,
  listVademecumProducts,
  type MonographPage,
  type ProductPage,
} from "../../shared/api/vademecum";
import {
  VademecumCatalogBanner,
  VademecumErrorCard,
} from "./VademecumCatalogBanner";
import {
  filterDistinctAliases,
  formatMonographIdLabel,
  formatRegistryText,
  formatVademecumDate,
  formatVademecumNumber,
  isDistinctDescription,
  monographDetailUrl,
  productDetailUrl,
} from "./vademecum-helpers";
import { useKeyboardShortcuts } from "../../shared/ui/useKeyboardShortcuts";

const RECENTS_LIMIT = 5;

function loadVademecumRecents(scopeKey: string): string[] {
  try {
    const raw = sessionStorage.getItem(scopeKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, RECENTS_LIMIT)
      : [];
  } catch {
    return [];
  }
}

function saveVademecumRecent(scopeKey: string, query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return loadVademecumRecents(scopeKey);
  const existing = loadVademecumRecents(scopeKey).filter(
    (item) => item.toLocaleLowerCase("es") !== trimmed.toLocaleLowerCase("es"),
  );
  const next = [trimmed, ...existing].slice(0, RECENTS_LIMIT);
  try {
    sessionStorage.setItem(scopeKey, JSON.stringify(next));
  } catch {
    /* sessionStorage unavailable */
  }
  return next;
}

type CatalogTab = "monografias" | "productos";
const PAGE_SIZE = 24;
const SEARCH_DEBOUNCE_MS = 280;

function parseTab(raw: string | null): CatalogTab {
  return raw === "productos" ? "productos" : "monografias";
}

function parsePage(raw: string | null): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

export default function VademecumPage() {
  const session = useOptionalSessionAccess();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = parseTab(searchParams.get("tab"));
  const query = searchParams.get("q") ?? "";
  const page = parsePage(searchParams.get("page"));

  const recentsKey = `nightingale:vademecum:recents:${session?.accountScreen?.account?.accountId ?? "none"}`;
  const [recents, setRecents] = useState<string[]>(() => loadVademecumRecents(recentsKey));
  const [draftQuery, setDraftQuery] = useState(query);
  const [reloadTick, setReloadTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [monographData, setMonographData] = useState<MonographPage | null>(null);
  const [productData, setProductData] = useState<ProductPage | null>(null);

  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setRecents(loadVademecumRecents(recentsKey));
  }, [recentsKey]);

  useEffect(() => {
    setDraftQuery(query);
    if (query.trim()) {
      setRecents(saveVademecumRecent(recentsKey, query));
    }
  }, [query, recentsKey]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const trimmedQ = query.trim() || undefined;
    const monoPage = activeTab === "monografias" ? page : 1;
    const prodPage = activeTab === "productos" ? page : 1;

  Promise.allSettled([
      listVademecumMonographs({ q: trimmedQ, page: monoPage, shows: PAGE_SIZE }),
      listVademecumProducts({ q: trimmedQ, page: prodPage, shows: PAGE_SIZE }),
    ])
      .then(([monoRes, prodRes]) => {
        if (cancelled) return;
        if (monoRes.status === "fulfilled") {
          setMonographData(monoRes.value);
        }
        if (prodRes.status === "fulfilled") {
          setProductData(prodRes.value);
        }
        const activeResult = activeTab === "monografias" ? monoRes : prodRes;
        if (activeResult.status === "rejected") {
          setError(activeResult.reason);
        } else {
          setError(null);
        }
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTab, query, page, reloadTick]);

  const updateParams = useCallback(
    (
      next: { tab?: CatalogTab; q?: string; page?: number },
      options?: { replace?: boolean },
    ) => {
      const params = new URLSearchParams();
      const targetTab = next.tab ?? activeTab;
      const targetQ = next.q !== undefined ? next.q : query;
      const targetPage = next.page ?? 1;

      if (targetTab !== "monografias") params.set("tab", targetTab);
      if (targetQ.trim()) params.set("q", targetQ.trim());
      if (targetPage > 1) params.set("page", String(targetPage));
      setSearchParams(params, options);
    },
    [activeTab, query, setSearchParams],
  );

  useEffect(() => {
    if (draftQuery.trim() === query.trim()) return;
    const timer = window.setTimeout(() => {
      updateParams({ q: draftQuery, page: 1 }, { replace: true });
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draftQuery, query, updateParams]);

  useKeyboardShortcuts([
    {
      key: "/",
      handler: () => searchInputRef.current?.focus(),
    },
  ]);

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const tabs: CatalogTab[] = ["monografias", "productos"];
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;

    if (nextIndex !== null) {
      event.preventDefault();
      updateParams({ tab: tabs[nextIndex], q: draftQuery, page: 1 });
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
    searchInputRef.current?.focus();
  };

  const handlePageChange = (nextPage: number) => {
    updateParams({ page: nextPage });
    const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: prefersReduced ? "auto" : "smooth" });
  };

  const activeCatalog =
    activeTab === "monografias" ? monographData?.catalog : productData?.catalog;
  const hasLoadedActiveData =
    activeTab === "monografias" ? monographData !== null : productData !== null;
  const activeItemsCount =
    activeTab === "monografias"
      ? (monographData?.items.length ?? 0)
      : (productData?.items.length ?? 0);
  const total =
    activeTab === "monografias" ? (monographData?.total ?? 0) : (productData?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rangeStart =
    total === 0 || activeItemsCount === 0 ? 0 : Math.min((page - 1) * PAGE_SIZE + 1, total);
  const rangeEnd =
    activeItemsCount === 0 ? 0 : Math.min((page - 1) * PAGE_SIZE + activeItemsCount, total);
  const trimmedQuery = query.trim();

  return (
    <div className="vad-page">
      <header className="page-header" data-onboarding-target="vademecum-banner">
        <div className="vad-page-header-inner">
          <span className="vad-page-emblem" aria-hidden="true">
            <BookOpenText size={24} />
          </span>
          <div>
            <h1 className="page-heading">Vademecum</h1>
            <p className="muted">
              Catálogo de referencia farmacológica y registro sanitario. Consulta en línea de solo lectura.
            </p>
          </div>
        </div>
      </header>

      {activeCatalog && <VademecumCatalogBanner catalog={activeCatalog} />}

      <div className="vad-search-toolbar" data-onboarding-target="vademecum-search">
        <search className="vad-search-landmark">
          <form className="vad-search-form" onSubmit={handleSearchSubmit}>
            <div className="vad-search-input-wrap">
              <MagnifyingGlass size={18} aria-hidden="true" className="vad-search-icon" />
              <label htmlFor="vad-search-input" className="sr-only">
                Buscar en el Vademecum
              </label>
              <input
                ref={searchInputRef}
                id="vad-search-input"
                type="search"
                className="vad-search-input"
                value={draftQuery}
                onChange={(e) => setDraftQuery(e.target.value)}
                placeholder={
                  activeTab === "monografias"
                    ? "Buscar principio activo, alias SISMED o código ATC (ej. aciclovir, J05AB01)…"
                    : "Buscar producto, principio activo o registro sanitario (ej. amoxicilina, E.F.)…"
                }
              />
              <div className="vad-search-controls">
                {loading && hasLoadedActiveData && (
                  <CircleNotch size={16} aria-hidden="true" className="vad-search-spinner spin" />
                )}
                {draftQuery ? (
                  <button
                    type="button"
                    className="vad-search-clear"
                    onClick={handleClearSearch}
                    aria-label="Limpiar búsqueda"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                ) : (
                  !loading && (
                    <kbd className="vad-kbd" aria-hidden="true">
                      /
                    </kbd>
                  )
                )}
              </div>
            </div>
            <button type="submit" className="btn btn--primary">
              Buscar
            </button>
          </form>
        </search>
        {recents.length > 0 && (
          <div className="vad-chip-row" aria-label="Búsquedas recientes">
            {recents.map((item) => (
              <button
                key={item}
                type="button"
                className="vad-chip"
                onClick={() => {
                  setDraftQuery(item);
                  updateParams({ q: item, page: 1 });
                }}
              >
                {item}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="vad-controls-bar">
        <div
          className="record-tabs"
          role="tablist"
          aria-label="Secciones del Vademecum"
          data-onboarding-target="vademecum-tabs"
        >
          <button
            ref={(el) => {
              tabRefs.current[0] = el;
            }}
            type="button"
            role="tab"
            className="record-tab"
            aria-selected={activeTab === "monografias"}
            tabIndex={activeTab === "monografias" ? 0 : -1}
            onClick={() => updateParams({ tab: "monografias", q: draftQuery, page: 1 })}
            onKeyDown={(e) => handleTabKeyDown(e, 0)}
          >
            <BookOpenText size={16} aria-hidden="true" />
            <span>Monografías</span>
            {monographData && (
              <span className="vad-tab-count tabular-nums">
                {formatVademecumNumber(monographData.total)}
              </span>
            )}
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
            onClick={() => updateParams({ tab: "productos", q: draftQuery, page: 1 })}
            onKeyDown={(e) => handleTabKeyDown(e, 1)}
          >
            <Package size={16} aria-hidden="true" />
            <span>Productos registrados</span>
            {productData && (
              <span className="vad-tab-count tabular-nums">
                {formatVademecumNumber(productData.total)}
              </span>
            )}
          </button>
        </div>

        {hasLoadedActiveData && !error && (
          <div className="vad-results-meta tabular-nums" role="status" aria-live="polite">
            <span>
              {loading
                ? "Actualizando resultados…"
                : total > 0 && activeItemsCount > 0
                  ? `Mostrando ${formatVademecumNumber(rangeStart)}–${formatVademecumNumber(rangeEnd)} de ${formatVademecumNumber(total)}${
                      trimmedQuery ? ` para «${trimmedQuery}»` : ""
                    }`
                  : total > 0
                    ? `Página fuera de rango · ${formatVademecumNumber(total)} resultados`
                    : `0 ${activeTab === "monografias" ? "monografías" : "productos"}${
                        trimmedQuery ? ` para «${trimmedQuery}»` : ""
                      }`}
            </span>
            {!loading && total > 0 && activeItemsCount === 0 && (
              <button
                type="button"
                className="vad-clear-filter-btn"
                onClick={() => handlePageChange(1)}
              >
                <span>Ir a la página 1</span>
              </button>
            )}
            {trimmedQuery && (
              <button type="button" className="vad-clear-filter-btn" onClick={handleClearSearch}>
                <X size={14} aria-hidden="true" />
                <span>Limpiar filtro</span>
              </button>
            )}
          </div>
        )}
      </div>

      {error ? (
        <VademecumErrorCard error={error} onRetry={() => setReloadTick((n) => n + 1)} />
      ) : loading && !hasLoadedActiveData ? (
        <div className="vad-loading" role="status" aria-live="polite">
          <CircleNotch size={18} aria-hidden="true" className="spin" />
          <span>Consultando catálogo en línea…</span>
        </div>
      ) : activeTab === "monografias" ? (
        <section aria-label="Resultados de monografías">
          {!monographData || monographData.items.length === 0 ? (
            <div className="vad-empty">
              <p>No se encontraron monografías{trimmedQuery ? ` para «${trimmedQuery}»` : ""}.</p>
              {trimmedQuery && (
                <div className="vad-empty__actions">
                  <button type="button" className="btn" onClick={handleClearSearch}>
                    Limpiar búsqueda
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => updateParams({ tab: "productos", q: draftQuery, page: 1 })}
                  >
                    Buscar «{trimmedQuery}» en Productos registrados
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div
              className={`vad-table-wrapper${loading ? " vad-table-wrapper--loading" : ""}`}
              tabIndex={0}
              role="region"
              aria-label="Monografías del Vademecum"
              aria-busy={loading || undefined}
              style={
                {
                  "--label-1": '"Principio activo"',
                  "--label-2": '"Grupo terapéutico"',
                  "--label-3": '"ATC"',
                  "--label-4": '""',
                } as React.CSSProperties
              }
            >
              <table className="vad-table vad-table--monographs">
                <thead>
                  <tr>
                    <th scope="col">Principio activo</th>
                    <th scope="col">Grupo terapéutico</th>
                    <th scope="col">ATC</th>
                    <th scope="col" className="vad-table-action-col">
                      <span className="sr-only">Abrir</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {monographData.items.map((item) => {
                    const atcCode = item.atc.code.trim();
                    const atcDescription = item.atc.description.trim();
                    const distinctAliases = filterDistinctAliases(item.name, item.sismedAliases);
                    const showDescription = isDistinctDescription(item.name, atcDescription);

                    return (
                      <tr key={item.id}>
                        <td>
                          <div className="vad-row-lead">
                            <span className="vad-row-emblem" aria-hidden="true">
                              <Pill size={16} />
                            </span>
                            <div className="vad-row-content">
                              <Link
                                to={monographDetailUrl(item.id)}
                                className="vad-table-primary-link"
                              >
                                {item.name}
                              </Link>
                              {distinctAliases.length > 0 && (
                                <div className="vad-table-sub">
                                  También: {distinctAliases.slice(0, 3).join(", ")}
                                  {distinctAliases.length > 3
                                    ? ` (+${distinctAliases.length - 3})`
                                    : ""}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td>
                          {showDescription ? (
                            <span className="vad-table-desc">{atcDescription}</span>
                          ) : (
                            <span className="vad-muted">—</span>
                          )}
                        </td>
                        <td className="vad-nowrap">
                          {atcCode && (
                            <span className="vad-atc-pill tabular-nums">
                              <Tag size={14} aria-hidden="true" />
                              <span>{atcCode}</span>
                            </span>
                          )}
                          {!atcCode && <span className="vad-muted">—</span>}
                        </td>
                        <td className="vad-table-action-cell">
                          <Link
                            to={monographDetailUrl(item.id)}
                            className="vad-row-open-link"
                            aria-label={`Abrir monografía de ${item.name}`}
                          >
                            <span className="vad-row-open-label">Ver monografía</span>
                            <CaretRight size={16} aria-hidden="true" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <section aria-label="Resultados de productos registrados">
          {!productData || productData.items.length === 0 ? (
            <div className="vad-empty">
              <p>
                No se encontraron productos registrados
                {trimmedQuery ? ` para «${trimmedQuery}»` : ""}.
              </p>
              {trimmedQuery && (
                <div className="vad-empty__actions">
                  <button type="button" className="btn" onClick={handleClearSearch}>
                    Limpiar búsqueda
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => updateParams({ tab: "monografias", q: draftQuery, page: 1 })}
                  >
                    Buscar «{trimmedQuery}» en Monografías
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div
              className={`vad-table-wrapper${loading ? " vad-table-wrapper--loading" : ""}`}
              tabIndex={0}
              role="region"
              aria-label="Productos farmacéuticos registrados"
              aria-busy={loading || undefined}
              style={
                {
                  "--label-1": '"Producto"',
                  "--label-2": '"Principio activo"',
                  "--label-3": '"Registro sanitario"',
                  "--label-4": '"Vigencia"',
                  "--label-5": '""',
                } as React.CSSProperties
              }
            >
              <table className="vad-table vad-table--products">
                <thead>
                  <tr>
                    <th scope="col">Producto</th>
                    <th scope="col">Principio activo</th>
                    <th scope="col">Registro sanitario</th>
                    <th scope="col">Vigencia</th>
                    <th scope="col" className="vad-table-action-col">
                      <span className="sr-only">Abrir</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {productData.items.map((product) => (
                    <tr key={product.registrationNumber}>
                      <td>
                        <div className="vad-row-lead">
                          <span className="vad-row-emblem vad-row-emblem--neutral" aria-hidden="true">
                            <Package size={16} />
                          </span>
                          <div className="vad-row-content">
                            <Link
                              to={productDetailUrl(product.registrationNumber)}
                              className="vad-table-primary-link vad-table-product-link"
                            >
                              {product.name}
                            </Link>
                            <div className="vad-table-sub">
                              {formatRegistryText(product.representative)}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="vad-table-ingredient">
                        {product.monographIds.length > 0 ? (
                          <Link
                            to={monographDetailUrl(product.monographIds[0])}
                            className="vad-table-primary-link"
                          >
                            {product.activeIngredientText
                              ? formatRegistryText(product.activeIngredientText)
                              : formatMonographIdLabel(product.monographIds[0])}
                          </Link>
                        ) : product.activeIngredientText ? (
                          formatRegistryText(product.activeIngredientText)
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="tabular-nums vad-nowrap">
                        <code className="vad-code">{product.registrationNumber}</code>
                      </td>
                      <td className="tabular-nums vad-nowrap">
                        {formatVademecumDate(product.validUntil)}
                      </td>
                      <td className="vad-table-action-cell">
                        <Link
                          to={productDetailUrl(product.registrationNumber)}
                          className="vad-row-open-link"
                          aria-label={`Abrir ficha de ${product.name}`}
                        >
                          <span className="vad-row-open-label">Ver producto</span>
                          <CaretRight size={16} aria-hidden="true" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {hasLoadedActiveData && !error && total > 0 && (
        <nav className="vad-pagination" aria-label="Paginación de resultados">
          <span className="vad-muted tabular-nums">
            {rangeStart > 0
              ? `Mostrando ${formatVademecumNumber(rangeStart)}–${formatVademecumNumber(rangeEnd)} de ${formatVademecumNumber(total)} · `
              : ""}
            Página {formatVademecumNumber(page)} de {formatVademecumNumber(totalPages)}
          </span>
          <div className="vad-pagination__actions">
            <button
              type="button"
              className="btn"
              disabled={page <= 1}
              onClick={() => handlePageChange(page - 1)}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              <span>Anterior</span>
            </button>
            <button
              type="button"
              className="btn"
              disabled={page >= totalPages}
              onClick={() => handlePageChange(page + 1)}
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

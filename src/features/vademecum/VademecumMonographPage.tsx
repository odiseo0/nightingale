import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, CaretDown, Warning } from "@phosphor-icons/react";
import {
  getVademecumMonograph,
  listVademecumProducts,
  type MonographResponse,
  type Product,
} from "../../shared/api/vademecum";
import { VademecumCatalogBanner, VademecumErrorCard } from "./VademecumCatalogBanner";
import { VademecumSafetyPanel } from "./VademecumSafetyPanel";
import {
  ALERT_SEVERITY_META,
  EXTRACTION_METHOD_META,
  INDICATION_TYPE_META,
  INGREDIENT_LINK_STATUS_META,
  POPULATION_STATUS_META,
  REVIEW_STATUS_META,
  TRIMESTER_META,
  badgeDataTone,
  formatVademecumDate,
  labelMetaOrFallback,
  productDetailUrl,
  textMetaOrFallback,
} from "./vademecum-helpers";

const TOC_SECTIONS = [
  { id: "vad-pilar", label: "Pilar terapéutico y mecanismo" },
  { id: "vad-indicaciones", label: "Indicaciones" },
  { id: "vad-alertas", label: "Alertas" },
  { id: "vad-poblaciones", label: "Poblaciones especiales" },
  { id: "vad-posologia", label: "Posología" },
  { id: "vad-formas", label: "Formas y especialidades" },
  { id: "vad-seguridad", label: "Seguridad" },
  { id: "vad-perfil", label: "Perfil farmacológico" },
  { id: "vad-grupo", label: "Grupo terapéutico (ATC)" },
  { id: "vad-productos", label: "Productos en Venezuela" },
  { id: "vad-fuentes", label: "Fuentes y procedencia" },
] as const;

type SectionId = (typeof TOC_SECTIONS)[number]["id"];

export default function VademecumMonographPage() {
  const { monographId } = useParams<{ monographId: string }>();
  const decodedId = (() => {
    if (!monographId) return "";
    try {
      return decodeURIComponent(monographId);
    } catch {
      return "";
    }
  })();

  const [reloadTick, setReloadTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [data, setData] = useState<MonographResponse | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [productsTotal, setProductsTotal] = useState(0);
  const [productsError, setProductsError] = useState<unknown>(null);

  const [activeSection, setActiveSection] = useState<SectionId>("vad-pilar");
  const [openProfileKeys, setOpenProfileKeys] = useState<Record<string, boolean>>({
    administrationAndFood: true,
    metabolismAndActivation: false,
    durationAndHalfLife: false,
    eliminationAndExcretion: false,
  });

  useEffect(() => {
    if (!decodedId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setProductsError(null);

    getVademecumMonograph({ monographId: decodedId })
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

    listVademecumProducts({ monographId: decodedId, page: 1, shows: 50 })
      .then((res) => {
        if (!cancelled) {
          setProducts(res.items);
          setProductsTotal(res.total);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setProductsError(err);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [decodedId, reloadTick]);

  useEffect(() => {
    if (!data) return;
    const elements = TOC_SECTIONS.map((s) => document.getElementById(s.id)).filter(
      (el): el is HTMLElement => el !== null,
    );
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) {
          setActiveSection(visible[0].target.id as SectionId);
        }
      },
      { rootMargin: "-15% 0px -70% 0px", threshold: 0 },
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [data]);

  const handleTocClick = (event: React.MouseEvent<HTMLAnchorElement>, sectionId: SectionId) => {
    // HashRouter uses window.location.hash for routing; preventDefault avoids route navigation.
    event.preventDefault();
    setActiveSection(sectionId);
    const target = document.getElementById(sectionId);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
      target.focus({ preventScroll: true });
    }
  };

  if (!decodedId) {
    return (
      <div className="vad-page">
        <VademecumErrorCard error={new Error("Identificador de monografía no especificado.")} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="vad-page">
        <div className="vad-back-row">
          <Link to="/vademecum" className="btn">
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Volver al Vademecum</span>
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
          Cargando monografía en línea…
        </div>
      </div>
    );
  }

  const { catalog, monograph } = data;
  const reviewMeta = labelMetaOrFallback(REVIEW_STATUS_META, monograph.review.status);
  const allProfileOpen = Object.values(openProfileKeys).every(Boolean);

  const toggleAllProfile = () => {
    const next = !allProfileOpen;
    setOpenProfileKeys({
      administrationAndFood: next,
      metabolismAndActivation: next,
      durationAndHalfLife: next,
      eliminationAndExcretion: next,
    });
  };

  const profileItems = [
    {
      key: "administrationAndFood",
      label: "Administración y alimentos",
      data: monograph.pharmacologicalProfile.administrationAndFood,
    },
    {
      key: "metabolismAndActivation",
      label: "Metabolismo y activación",
      data: monograph.pharmacologicalProfile.metabolismAndActivation,
    },
    {
      key: "durationAndHalfLife",
      label: "Duración y semivida",
      data: monograph.pharmacologicalProfile.durationAndHalfLife,
    },
    {
      key: "eliminationAndExcretion",
      label: "Eliminación y excreción",
      data: monograph.pharmacologicalProfile.eliminationAndExcretion,
    },
  ];

  const populationCards = [
    { key: "breastfeeding", title: "Lactancia", data: monograph.specialPopulations.breastfeeding },
    { key: "pediatrics", title: "Pediatría", data: monograph.specialPopulations.pediatrics },
    { key: "olderAdults", title: "Adultos mayores", data: monograph.specialPopulations.olderAdults },
    { key: "renalImpairment", title: "Insuficiencia renal", data: monograph.specialPopulations.renalImpairment },
    { key: "hepaticImpairment", title: "Insuficiencia hepática", data: monograph.specialPopulations.hepaticImpairment },
  ];

  const atcCode = monograph.atc.code.trim();
  const atcDescription = monograph.atc.description.trim();
  const groupAtcCode = monograph.therapeuticGroup.atcCode.trim();

  return (
    <div className="vad-page">
      <div className="vad-back-row">
        <Link to="/vademecum" className="btn">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Volver al Vademecum</span>
        </Link>
      </div>

      <VademecumCatalogBanner catalog={catalog} />

      <header className="vad-monograph-hero">
        <div className="vad-monograph-hero__badges">
          {atcCode && <span className="badge tabular-nums" data-tone="blue">{atcCode}</span>}
          <span className="badge" data-tone={badgeDataTone(reviewMeta.tone)}>{reviewMeta.label}</span>
          <span className="badge tabular-nums" data-tone="neutral">
            Esquema {monograph.schemaVersion}
          </span>
        </div>
        <h1 className="page-heading">{monograph.name}</h1>
        {atcDescription && <p className="muted">{atcDescription}</p>}
        {monograph.sismedAliases.length > 0 && (
          <div className="vad-chip-row" aria-label="Alias SISMED">
            {monograph.sismedAliases.map((alias) => (
              <span key={alias} className="vad-chip">
                {alias}
              </span>
            ))}
          </div>
        )}
      </header>

      <div className="vad-monograph-layout">
        <nav className="vad-toc" aria-label="Índice de la monografía">
          <p className="vad-toc__title">Contenido</p>
          <ul className="vad-toc__list">
            {TOC_SECTIONS.map((sec) => {
              const isCurrent = activeSection === sec.id;
              return (
                <li key={sec.id}>
                  <a
                    href={`#${sec.id}`}
                    className={`vad-toc__link${isCurrent ? " target-current" : ""}`}
                    aria-current={isCurrent ? "true" : undefined}
                    onClick={(e) => handleTocClick(e, sec.id)}
                  >
                    {sec.label}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="vad-monograph-main">
          <section id="vad-pilar" tabIndex={-1} className="vad-section">
            <h2>Pilar terapéutico y mecanismo de acción</h2>
            <div className="vad-stack">
              <div>
                <h3>Pilar terapéutico</h3>
                <p className="vad-prose">{monograph.therapeuticOverview}</p>
              </div>
              <div>
                <h3>Mecanismo de acción</h3>
                <p className="vad-prose">{monograph.mechanismOfAction}</p>
              </div>
            </div>
          </section>

          <section id="vad-indicaciones" tabIndex={-1} className="vad-section">
            <h2>Indicaciones</h2>
            {monograph.indications.length === 0 ? (
              <p className="vad-muted">Sin indicaciones registradas.</p>
            ) : (
              <ul className="vad-indication-list">
                {monograph.indications.map((ind, idx) => {
                  const meta = labelMetaOrFallback(INDICATION_TYPE_META, ind.type);
                  return (
                    <li key={`${ind.name}-${idx}`} className="vad-indication-item">
                      <span className="badge" data-tone={badgeDataTone(meta.tone)}>{meta.label}</span>
                      <span>{ind.name}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section id="vad-alertas" tabIndex={-1} className="vad-section">
            <h2>Alertas</h2>
            {monograph.alerts.length === 0 ? (
              <p className="vad-muted">Sin alertas activas en esta monografía.</p>
            ) : (
              <div className="vad-stack">
                {monograph.alerts.map((alert, idx) => {
                  const meta = labelMetaOrFallback(ALERT_SEVERITY_META, alert.severity);
                  return (
                    <article
                      key={`${alert.name}-${idx}`}
                      className={`vad-alert-card vad-alert-card--${meta.tone}`}
                    >
                      <div className="vad-subcard__head">
                        <Warning size={16} aria-hidden="true" />
                        <span className="badge" data-tone={badgeDataTone(meta.tone)}>{meta.label}</span>
                        <h3>{alert.name}</h3>
                      </div>
                      <p className="vad-prose">{alert.description}</p>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <section id="vad-poblaciones" tabIndex={-1} className="vad-section">
            <h2>Poblaciones especiales</h2>
            <div className="vad-population-grid">
              {(() => {
                const preg = monograph.specialPopulations.pregnancy;
                const statusMeta = labelMetaOrFallback(POPULATION_STATUS_META, preg.status);
                const pregNote = preg.label.trim();
                const showNote = pregNote && pregNote.toLowerCase() !== statusMeta.label.toLowerCase();
                return (
                  <article className="vad-subcard">
                    <div className="vad-subcard__head">
                      <h3>Embarazo</h3>
                      <span className="badge" data-tone={badgeDataTone(statusMeta.tone)}>
                        {statusMeta.label}
                      </span>
                      {showNote && <span className="vad-chip">{pregNote}</span>}
                    </div>
                    {preg.trimesters.length > 0 && (
                      <div className="vad-chip-row">
                        {preg.trimesters.map((t) => (
                          <span key={t} className="vad-chip">
                            {textMetaOrFallback(TRIMESTER_META, t)}
                          </span>
                        ))}
                      </div>
                    )}
                    {preg.detail.trim() ? (
                      <p className="vad-prose">{preg.detail}</p>
                    ) : (
                      <p className="vad-muted">Sin información registrada para esta población.</p>
                    )}
                  </article>
                );
              })()}

              {populationCards.map(({ key, title, data: pop }) => {
                const statusMeta = labelMetaOrFallback(POPULATION_STATUS_META, pop.status);
                const popNote = pop.label.trim();
                const showNote = popNote && popNote.toLowerCase() !== statusMeta.label.toLowerCase();
                return (
                  <article key={key} className="vad-subcard">
                    <div className="vad-subcard__head">
                      <h3>{title}</h3>
                      <span className="badge" data-tone={badgeDataTone(statusMeta.tone)}>
                        {statusMeta.label}
                      </span>
                      {showNote && <span className="vad-chip">{popNote}</span>}
                    </div>
                    {pop.detail.trim() ? (
                      <p className="vad-prose">{pop.detail}</p>
                    ) : (
                      <p className="vad-muted">Sin información registrada para esta población.</p>
                    )}
                  </article>
                );
              })}
            </div>
          </section>

          <section id="vad-posologia" tabIndex={-1} className="vad-section">
            <h2>Posología de referencia</h2>
            {monograph.posology.length === 0 ? (
              <p className="vad-muted">Sin esquemas posológicos registrados.</p>
            ) : (
              <div
                className="vad-table-wrapper"
                tabIndex={0}
                role="region"
                aria-label="Tabla de posología de referencia"
                style={
                  {
                    "--label-1": '"Población e indicación"',
                    "--label-2": '"Forma y vía"',
                    "--label-3": '"Dosis habitual"',
                    "--label-4": '"Frecuencia máxima"',
                    "--label-5": '"Ajustes y monitoreo"',
                  } as React.CSSProperties
                }
              >
                <table className="vad-table">
                  <thead>
                    <tr>
                      <th scope="col">Población e indicación</th>
                      <th scope="col">Forma y vía</th>
                      <th scope="col">Dosis habitual</th>
                      <th scope="col">Frecuencia máxima</th>
                      <th scope="col">Ajustes y monitoreo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monograph.posology.map((row, idx) => (
                      <tr key={idx}>
                        <td>
                          <strong>{row.population}</strong>
                          <div className="vad-table-sub">{row.indication}</div>
                          {row.specificIndication && (
                            <div className="vad-table-sub">{row.specificIndication}</div>
                          )}
                        </td>
                        <td>
                          <div>{row.pharmaceuticalForm}</div>
                          <div className="vad-table-sub">Vía: {row.route}</div>
                        </td>
                        <td className="tabular-nums">{row.usualDose}</td>
                        <td className="tabular-nums">{row.maximumFrequency ?? "—"}</td>
                        <td>
                          {row.commonAdjustments && <div>Ajustes: {row.commonAdjustments}</div>}
                          {row.monitoring && (
                            <div className="vad-table-sub">Monitoreo: {row.monitoring}</div>
                          )}
                          {!row.commonAdjustments && !row.monitoring && "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section id="vad-formas" tabIndex={-1} className="vad-section">
            <h2>Formas, concentraciones y especialidades de referencia</h2>
            {monograph.forms.length > 0 && (
              <div className="vad-stack">
                <h3>Formas y concentraciones</h3>
                <div
                  className="vad-table-wrapper"
                  tabIndex={0}
                  role="region"
                  aria-label="Formas y concentraciones"
                  style={
                    {
                      "--label-1": '"Sustancia"',
                      "--label-2": '"Forma farmacéutica"',
                      "--label-3": '"Concentración"',
                    } as React.CSSProperties
                  }
                >
                  <table className="vad-table">
                    <thead>
                      <tr>
                        <th scope="col">Sustancia</th>
                        <th scope="col">Forma farmacéutica</th>
                        <th scope="col">Concentración</th>
                      </tr>
                    </thead>
                    <tbody>
                      {monograph.forms.map((f, idx) => (
                        <tr key={idx}>
                          <td>{f.substance}</td>
                          <td>{f.pharmaceuticalForm}</td>
                          <td className="tabular-nums">{f.concentration}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {monograph.referenceSpecialties.length > 0 && (
              <div className="vad-stack" style={{ marginTop: 16 }}>
                <h3>Especialidades de referencia extranjeras</h3>
                <p className="vad-muted">
                  Las especialidades de referencia muestran su país de origen y no sustituyen el
                  registro sanitario venezolano.
                </p>
                <div
                  className="vad-table-wrapper"
                  tabIndex={0}
                  role="region"
                  aria-label="Especialidades de referencia extranjeras"
                  style={
                    {
                      "--label-1": '"Especialidad"',
                      "--label-2": '"Forma farmacéutica"',
                      "--label-3": '"Concentración"',
                      "--label-4": '"País"',
                    } as React.CSSProperties
                  }
                >
                  <table className="vad-table">
                    <thead>
                      <tr>
                        <th scope="col">Especialidad</th>
                        <th scope="col">Forma farmacéutica</th>
                        <th scope="col">Concentración</th>
                        <th scope="col">País</th>
                      </tr>
                    </thead>
                    <tbody>
                      {monograph.referenceSpecialties.map((spec, idx) => (
                        <tr key={idx}>
                          <td>{spec.name}</td>
                          <td>{spec.pharmaceuticalForm}</td>
                          <td className="tabular-nums">{spec.concentration}</td>
                          <td>
                            <span className="badge" data-tone="neutral">{spec.country}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>

          <section id="vad-seguridad" tabIndex={-1} className="vad-section">
            <h2>Seguridad</h2>
            <VademecumSafetyPanel safety={monograph.safety} />
          </section>

          <section id="vad-perfil" tabIndex={-1} className="vad-section">
            <div className="vad-section-head-row">
              <h2>Perfil farmacológico</h2>
              <button
                type="button"
                className="btn"
                aria-expanded={allProfileOpen}
                onClick={toggleAllProfile}
              >
                {allProfileOpen ? "Contraer todo" : "Expandir todo"}
              </button>
            </div>
            <div className="vad-accordion">
              {profileItems.map((item) => {
                const isOpen = Boolean(openProfileKeys[item.key]);
                return (
                  <details
                    key={item.key}
                    className="vad-accordion-item"
                    open={isOpen}
                    onToggle={(e) => {
                      const openState = (e.currentTarget as HTMLDetailsElement).open;
                      setOpenProfileKeys((prev) => ({ ...prev, [item.key]: openState }));
                    }}
                  >
                    <summary className="vad-accordion-summary">
                      <span className="vad-accordion-label">{item.label}</span>
                      <CaretDown size={16} aria-hidden="true" className="vad-accordion-chevron" />
                    </summary>
                    <div className="vad-accordion-body">
                      <p className="vad-prose">
                        <strong>Resumen:</strong> {item.data.summary}
                      </p>
                      <p className="vad-prose">{item.data.detail}</p>
                    </div>
                  </details>
                );
              })}
            </div>
          </section>

          <section id="vad-grupo" tabIndex={-1} className="vad-section">
            <h2>Grupo terapéutico (ATC) y asociaciones</h2>
            <div className="vad-subcard">
              <div className="vad-subcard__head">
                {groupAtcCode ? (
                  <span className="badge tabular-nums" data-tone="blue">
                    {groupAtcCode}
                  </span>
                ) : null}
                {atcDescription ? (
                  <span>{atcDescription}</span>
                ) : !groupAtcCode ? (
                  <span className="vad-muted">Sin clasificación ATC registrada.</span>
                ) : null}
              </div>
              {monograph.therapeuticGroup.associations.length > 0 ? (
                <div className="vad-chip-row">
                  {monograph.therapeuticGroup.associations.map((assoc) => (
                    <span key={assoc} className="vad-chip">
                      {assoc}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="vad-muted">Sin asociaciones registradas.</p>
              )}
            </div>
          </section>

          <section id="vad-productos" tabIndex={-1} className="vad-section">
            <h2>Productos registrados en Venezuela ({productsTotal})</h2>
            {productsError ? (
              <VademecumErrorCard error={productsError} />
            ) : products.length === 0 ? (
              <p className="vad-muted">
                No hay productos venezolanos vinculados actualmente a esta monografía.
              </p>
            ) : (
              <div
                className="vad-table-wrapper"
                tabIndex={0}
                role="region"
                aria-label="Productos venezolanos vinculados"
                style={
                  {
                    "--label-1": '"Producto"',
                    "--label-2": '"Registro sanitario"',
                    "--label-3": '"Vigencia"',
                    "--label-4": '"Vinculación"',
                  } as React.CSSProperties
                }
              >
                <table className="vad-table">
                  <thead>
                    <tr>
                      <th scope="col">Producto</th>
                      <th scope="col">Registro sanitario</th>
                      <th scope="col">Vigencia</th>
                      <th scope="col">Vinculación</th>
                    </tr>
                  </thead>
                  <tbody>
                    {products.map((p) => {
                      const linkMeta = labelMetaOrFallback(INGREDIENT_LINK_STATUS_META, p.ingredientLinkStatus);
                      return (
                        <tr key={p.registrationNumber}>
                          <td>
                            <Link
                              to={productDetailUrl(p.registrationNumber)}
                              className="vad-table-primary-link"
                            >
                              {p.name}
                            </Link>
                            <div className="vad-table-sub">{p.representative}</div>
                          </td>
                          <td className="tabular-nums">
                            <code className="vad-code">{p.registrationNumber}</code>
                          </td>
                          <td className="tabular-nums">{formatVademecumDate(p.validUntil)}</td>
                          <td>
                            <span className="badge" data-tone={badgeDataTone(linkMeta.tone)}>
                              {linkMeta.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section id="vad-fuentes" tabIndex={-1} className="vad-section">
            <h2>Fuentes, procedencia y revisión</h2>
            <div className="vad-subcard">
              <div className="vad-subcard__head">
                <span className="badge" data-tone={badgeDataTone(reviewMeta.tone)}>{reviewMeta.label}</span>
                <span className="vad-muted tabular-nums">
                  Fecha de revisión: {formatVademecumDate(monograph.review.date)}
                </span>
                {monograph.review.reviewer && (
                  <span className="vad-muted">Revisor: {monograph.review.reviewer}</span>
                )}
              </div>
            </div>

            {monograph.sources.length > 0 && (
              <div className="vad-stack" style={{ marginTop: 12 }}>
                <h3>Fuentes consultadas</h3>
                {monograph.sources.map((src) => (
                  <article key={src.id} className="vad-subcard">
                    <div className="vad-subcard__head">
                      <code className="vad-code">{src.id}</code>
                      <h3>{src.title}</h3>
                    </div>
                    <p className="vad-muted tabular-nums">
                      Consultada: {formatVademecumDate(src.consultedOn)} · Revisada:{" "}
                      {formatVademecumDate(src.revisedOn)} · Actualizada:{" "}
                      {formatVademecumDate(src.updatedOn)}
                    </p>
                    <p className="vad-url-text">{src.url}</p>
                  </article>
                ))}
              </div>
            )}

            {monograph.provenance.length > 0 && (
              <div className="vad-stack" style={{ marginTop: 16 }}>
                <h3>Trazabilidad por sección</h3>
                <div
                  className="vad-table-wrapper"
                  tabIndex={0}
                  role="region"
                  aria-label="Procedencia de datos"
                  style={
                    {
                      "--label-1": '"Fuente"',
                      "--label-2": '"Sección origen"',
                      "--label-3": '"Ruta"',
                      "--label-4": '"Método"',
                    } as React.CSSProperties
                  }
                >
                  <table className="vad-table">
                    <thead>
                      <tr>
                        <th scope="col">Fuente</th>
                        <th scope="col">Sección origen</th>
                        <th scope="col">Ruta</th>
                        <th scope="col">Método</th>
                      </tr>
                    </thead>
                    <tbody>
                      {monograph.provenance.map((prov, idx) => (
                        <tr key={idx}>
                          <td>
                            <code className="vad-code">{prov.sourceId}</code>
                          </td>
                          <td>{prov.sourceSection ?? "—"}</td>
                          <td>
                            <code className="vad-code">{prov.path}</code>
                          </td>
                          <td>{textMetaOrFallback(EXTRACTION_METHOD_META, prov.extractionMethod)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

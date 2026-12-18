import { useEffect, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowsClockwise,
  Atom,
  Baby,
  BabyCarriage,
  BookBookmark,
  CalendarBlank,
  CaretDown,
  CheckCircle,
  CircleNotch,
  ClipboardText,
  Clock,
  Drop,
  DropHalfBottom,
  Eye,
  FileText,
  Flask,
  ForkKnife,
  Funnel,
  GlobeHemisphereWest,
  Heartbeat,
  Info,
  LinkSimple,
  ListBullets,
  Package,
  PersonSimpleWalk,
  Pill,
  Prescription,
  Prohibit,
  ShieldWarning,
  Sliders,
  Tag,
  Target,
  Timer,
  TreeStructure,
  User,
  UsersThree,
  Warning,
  WarningOctagon,
} from "@phosphor-icons/react";
import {
  getVademecumMonograph,
  listVademecumProducts,
  type AlertSeverity,
  type IndicationType,
  type MonographResponse,
  type PopulationStatus,
  type Product,
} from "../../shared/api/vademecum";
import {
  VademecumCatalogBanner,
  VademecumErrorCard,
  VademecumLinkStatusIcon,
} from "./VademecumCatalogBanner";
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
  isRedundantPopulationNote,
  labelMetaOrFallback,
  normalizeUniqueAliases,
  productDetailUrl,
  textMetaOrFallback,
} from "./vademecum-helpers";

type PhosphorIcon = typeof Pill;
type SectionTone = "blue" | "amber" | "red" | "green" | "neutral";

const TOC_SECTIONS: ReadonlyArray<{
  id: string;
  label: string;
  Icon: PhosphorIcon;
}> = [
  { id: "vad-pilar", label: "Pilar y mecanismo", Icon: Atom },
  { id: "vad-indicaciones", label: "Indicaciones", Icon: CheckCircle },
  { id: "vad-alertas", label: "Alertas", Icon: WarningOctagon },
  { id: "vad-poblaciones", label: "Poblaciones", Icon: UsersThree },
  { id: "vad-posologia", label: "Posología", Icon: Prescription },
  { id: "vad-formas", label: "Formas y marcas", Icon: Pill },
  { id: "vad-seguridad", label: "Seguridad", Icon: ShieldWarning },
  { id: "vad-perfil", label: "Farmacocinética", Icon: Flask },
  { id: "vad-grupo", label: "Grupo ATC", Icon: TreeStructure },
  { id: "vad-productos", label: "Productos en VE", Icon: Package },
  { id: "vad-fuentes", label: "Fuentes y revisión", Icon: BookBookmark },
] as const;

type SectionId = (typeof TOC_SECTIONS)[number]["id"];

function SectionHeader({
  Icon,
  tone = "blue",
  title,
  subtitle,
  action,
}: {
  Icon: PhosphorIcon;
  tone?: SectionTone;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="vad-section-head">
      <div className="vad-section-head__title-group">
        <span className={`vad-section-icon vad-section-icon--${tone}`} aria-hidden="true">
          <Icon size={18} />
        </span>
        <div className="vad-section-head__text">
          <h2>{title}</h2>
          {subtitle && <p className="vad-section-sub">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

function IndicationIcon({ type }: { type: IndicationType }) {
  if (type === "primary") return <CheckCircle size={14} aria-hidden="true" />;
  if (type === "off_label") return <Warning size={14} aria-hidden="true" />;
  return <ListBullets size={14} aria-hidden="true" />;
}

function AlertSeverityIcon({ severity }: { severity: AlertSeverity }) {
  if (severity === "critical") return <WarningOctagon size={14} aria-hidden="true" />;
  if (severity === "important") return <Warning size={14} aria-hidden="true" />;
  return <Info size={14} aria-hidden="true" />;
}

function PopulationStatusIcon({ status }: { status: PopulationStatus }) {
  if (status === "contraindicated" || status === "not_recommended") {
    return <Prohibit size={14} aria-hidden="true" />;
  }
  if (status === "no_adjustment") {
    return <CheckCircle size={14} aria-hidden="true" />;
  }
  if (status === "no_data") {
    return <Info size={14} aria-hidden="true" />;
  }
  return <Warning size={14} aria-hidden="true" />;
}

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
    setProducts([]);
    setProductsTotal(0);
    setProductsError(null);
    setActiveSection("vad-pilar");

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

  const scrollToSection = (sectionId: SectionId) => {
    setActiveSection(sectionId);
    const target = document.getElementById(sectionId);
    if (target) {
      const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      target.scrollIntoView({ behavior: prefersReduced ? "auto" : "smooth", block: "start" });
      target.focus({ preventScroll: true });
    }
  };

  const handleTocClick = (event: React.MouseEvent<HTMLAnchorElement>, sectionId: SectionId) => {
    // HashRouter uses window.location.hash for routing; preventDefault avoids route navigation.
    event.preventDefault();
    scrollToSection(sectionId);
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
          <CircleNotch size={18} aria-hidden="true" className="spin" />
          <span>Cargando monografía en línea…</span>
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

  const profileItems: Array<{
    key: string;
    label: string;
    Icon: PhosphorIcon;
    data: MonographResponse["monograph"]["pharmacologicalProfile"]["administrationAndFood"];
  }> = [
    {
      key: "administrationAndFood",
      label: "Administración y alimentos",
      Icon: ForkKnife,
      data: monograph.pharmacologicalProfile.administrationAndFood,
    },
    {
      key: "metabolismAndActivation",
      label: "Metabolismo y activación",
      Icon: ArrowsClockwise,
      data: monograph.pharmacologicalProfile.metabolismAndActivation,
    },
    {
      key: "durationAndHalfLife",
      label: "Duración y semivida",
      Icon: Timer,
      data: monograph.pharmacologicalProfile.durationAndHalfLife,
    },
    {
      key: "eliminationAndExcretion",
      label: "Eliminación y excreción",
      Icon: Funnel,
      data: monograph.pharmacologicalProfile.eliminationAndExcretion,
    },
  ];

  const populationCards: Array<{
    key: string;
    title: string;
    Icon: PhosphorIcon;
    data: MonographResponse["monograph"]["specialPopulations"]["breastfeeding"];
  }> = [
    {
      key: "breastfeeding",
      title: "Lactancia",
      Icon: Drop,
      data: monograph.specialPopulations.breastfeeding,
    },
    {
      key: "pediatrics",
      title: "Pediatría",
      Icon: Baby,
      data: monograph.specialPopulations.pediatrics,
    },
    {
      key: "olderAdults",
      title: "Adultos mayores",
      Icon: PersonSimpleWalk,
      data: monograph.specialPopulations.olderAdults,
    },
    {
      key: "renalImpairment",
      title: "Insuficiencia renal",
      Icon: DropHalfBottom,
      data: monograph.specialPopulations.renalImpairment,
    },
    {
      key: "hepaticImpairment",
      title: "Insuficiencia hepática",
      Icon: Heartbeat,
      data: monograph.specialPopulations.hepaticImpairment,
    },
  ];

  const atcCode = monograph.atc.code.trim();
  const atcDescription = monograph.atc.description.trim();
  const groupAtcCode = monograph.therapeuticGroup.atcCode.trim();
  const formattedAliases = normalizeUniqueAliases(monograph.sismedAliases);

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
        <div className="vad-monograph-hero__main">
          <span className="vad-hero-emblem" aria-hidden="true">
            <Pill size={24} />
          </span>
          <div className="vad-monograph-hero__copy">
            <div className="vad-monograph-hero__badges">
              {atcCode && (
                <span className="badge tabular-nums" data-tone="blue">
                  <Tag size={14} aria-hidden="true" />
                  <span>ATC {atcCode}</span>
                </span>
              )}
              <span className="badge" data-tone={badgeDataTone(reviewMeta.tone)}>
                {monograph.review.status === "reviewed" ? (
                  <CheckCircle size={14} aria-hidden="true" />
                ) : (
                  <Clock size={14} aria-hidden="true" />
                )}
                <span>{reviewMeta.label}</span>
              </span>
              <span className="vad-meta-tag tabular-nums">
                <FileText size={14} aria-hidden="true" />
                <span>Esquema {monograph.schemaVersion}</span>
              </span>
            </div>
            <h1 className="vad-hero-title">{monograph.name}</h1>
            {atcDescription && <p className="vad-hero-subtitle">{atcDescription}</p>}
          </div>
        </div>

        {formattedAliases.length > 0 && (
          <div className="vad-hero-aliases" aria-label="Alias SISMED">
            <span className="vad-hero-aliases__label">
              <Tag size={14} aria-hidden="true" />
              <span>Alias SISMED</span>
            </span>
            <div className="vad-chip-row">
              {formattedAliases.map((alias) => (
                <span key={alias} className="vad-chip">
                  {alias}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="vad-hero-metrics" aria-label="Resumen rápido de la monografía">
          <button
            type="button"
            className="vad-metric-pill tabular-nums"
            onClick={() => scrollToSection("vad-indicaciones")}
          >
            <CheckCircle size={16} aria-hidden="true" />
            <span>
              {monograph.indications.length}{" "}
              {monograph.indications.length === 1 ? "indicación" : "indicaciones"}
            </span>
          </button>
          <button
            type="button"
            className={`vad-metric-pill tabular-nums${
              monograph.alerts.length > 0 ? " vad-metric-pill--alert" : ""
            }`}
            onClick={() => scrollToSection("vad-alertas")}
          >
            <WarningOctagon size={16} aria-hidden="true" />
            <span>
              {monograph.alerts.length} {monograph.alerts.length === 1 ? "alerta" : "alertas"}
            </span>
          </button>
          <button
            type="button"
            className="vad-metric-pill tabular-nums"
            onClick={() => scrollToSection("vad-seguridad")}
          >
            <ShieldWarning size={16} aria-hidden="true" />
            <span>
              {monograph.safety.contraindications.length}{" "}
              {monograph.safety.contraindications.length === 1
                ? "contraindicación"
                : "contraindicaciones"}{" "}
              · {monograph.safety.interactions.length}{" "}
              {monograph.safety.interactions.length === 1 ? "interacción" : "interacciones"}
            </span>
          </button>
          <button
            type="button"
            className="vad-metric-pill tabular-nums"
            onClick={() => scrollToSection("vad-productos")}
          >
            <Package size={16} aria-hidden="true" />
            <span>
              {productsTotal} {productsTotal === 1 ? "producto en VE" : "productos en VE"}
            </span>
          </button>
        </div>
      </header>

      <div className="vad-monograph-layout">
        <nav className="vad-toc" aria-label="Índice de la monografía">
          <p className="vad-toc__title">Contenido</p>
          <ul className="vad-toc__list">
            {TOC_SECTIONS.map(({ id, label, Icon }) => {
              const isCurrent = activeSection === id;
              const badgeCount =
                id === "vad-alertas" && monograph.alerts.length > 0
                  ? monograph.alerts.length
                  : id === "vad-productos" && productsTotal > 0
                    ? productsTotal
                    : null;
              return (
                <li key={id}>
                  <a
                    href={`#${id}`}
                    className={`vad-toc__link${isCurrent ? " target-current" : ""}`}
                    aria-current={isCurrent ? "true" : undefined}
                    onClick={(e) => handleTocClick(e, id)}
                  >
                    <Icon size={16} aria-hidden="true" className="vad-toc__icon" />
                    <span className="vad-toc__label">{label}</span>
                    {badgeCount !== null && (
                      <span className="vad-toc__count tabular-nums">{badgeCount}</span>
                    )}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="vad-monograph-main">
          <section id="vad-pilar" tabIndex={-1} className="vad-section">
            <SectionHeader
              Icon={Atom}
              tone="blue"
              title="Pilar terapéutico y mecanismo de acción"
            />
            <div className="vad-pilar-grid">
              <article className="vad-pilar-card">
                <div className="vad-pilar-card__head">
                  <Target size={16} aria-hidden="true" />
                  <h3>Pilar terapéutico</h3>
                </div>
                <p className="vad-prose">{monograph.therapeuticOverview}</p>
              </article>
              <article className="vad-pilar-card">
                <div className="vad-pilar-card__head">
                  <Atom size={16} aria-hidden="true" />
                  <h3>Mecanismo de acción</h3>
                </div>
                <p className="vad-prose">{monograph.mechanismOfAction}</p>
              </article>
            </div>
          </section>

          <section id="vad-indicaciones" tabIndex={-1} className="vad-section">
            <SectionHeader
              Icon={CheckCircle}
              tone="blue"
              title="Indicaciones"
              subtitle={`${monograph.indications.length} ${
                monograph.indications.length === 1 ? "registrada" : "registradas"
              }`}
            />
            {monograph.indications.length === 0 ? (
              <p className="vad-muted">Sin indicaciones registradas.</p>
            ) : (
              <ul className="vad-indication-list">
                {monograph.indications.map((ind, idx) => {
                  const meta = labelMetaOrFallback(INDICATION_TYPE_META, ind.type);
                  return (
                    <li key={`${ind.name}-${idx}`} className="vad-indication-item">
                      <span className="badge" data-tone={badgeDataTone(meta.tone)}>
                        <IndicationIcon type={ind.type} />
                        <span>{meta.label}</span>
                      </span>
                      <span className="vad-indication-text">{ind.name}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section id="vad-alertas" tabIndex={-1} className="vad-section">
            <SectionHeader
              Icon={WarningOctagon}
              tone={monograph.alerts.length > 0 ? "amber" : "neutral"}
              title="Alertas clínicas"
            />
            {monograph.alerts.length === 0 ? (
              <div className="vad-empty-inline">
                <Info size={18} aria-hidden="true" />
                <span>Sin alertas activas en esta monografía.</span>
              </div>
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
                        <span className="badge" data-tone={badgeDataTone(meta.tone)}>
                          <AlertSeverityIcon severity={alert.severity} />
                          <span>{meta.label}</span>
                        </span>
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
            <SectionHeader
              Icon={UsersThree}
              tone="blue"
              title="Poblaciones especiales"
              subtitle="Criterios de uso y ajuste por grupo clínico"
            />
            <div className="vad-population-grid">
              {(() => {
                const preg = monograph.specialPopulations.pregnancy;
                const statusMeta = labelMetaOrFallback(POPULATION_STATUS_META, preg.status);
                const showNote = !isRedundantPopulationNote(preg.status, preg.label);
                return (
                  <article className={`vad-pop-card vad-pop-card--${statusMeta.tone}`}>
                    <div className="vad-pop-card__head">
                      <span className="vad-pop-card__title-wrap">
                        <span className="vad-pop-icon" aria-hidden="true">
                          <BabyCarriage size={18} />
                        </span>
                        <h3>Embarazo</h3>
                      </span>
                      <span className="badge" data-tone={badgeDataTone(statusMeta.tone)}>
                        <PopulationStatusIcon status={preg.status} />
                        <span>{statusMeta.label}</span>
                      </span>
                    </div>
                    {(showNote || preg.trimesters.length > 0) && (
                      <div className="vad-chip-row">
                        {showNote && <span className="vad-chip">{preg.label.trim()}</span>}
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

              {populationCards.map(({ key, title, Icon, data: pop }) => {
                const statusMeta = labelMetaOrFallback(POPULATION_STATUS_META, pop.status);
                const showNote = !isRedundantPopulationNote(pop.status, pop.label);
                return (
                  <article key={key} className={`vad-pop-card vad-pop-card--${statusMeta.tone}`}>
                    <div className="vad-pop-card__head">
                      <span className="vad-pop-card__title-wrap">
                        <span className="vad-pop-icon" aria-hidden="true">
                          <Icon size={18} />
                        </span>
                        <h3>{title}</h3>
                      </span>
                      <span className="badge" data-tone={badgeDataTone(statusMeta.tone)}>
                        <PopulationStatusIcon status={pop.status} />
                        <span>{statusMeta.label}</span>
                      </span>
                    </div>
                    {showNote && (
                      <div className="vad-chip-row">
                        <span className="vad-chip">{pop.label.trim()}</span>
                      </div>
                    )}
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
            <SectionHeader
              Icon={Prescription}
              tone="blue"
              title="Posología de referencia"
              subtitle={
                monograph.posology.length > 0
                  ? `${monograph.posology.length} ${
                      monograph.posology.length === 1
                        ? "esquema de referencia"
                        : "esquemas de referencia"
                    }`
                  : undefined
              }
            />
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
                          <div className="vad-cell-with-icon">
                            <User size={14} aria-hidden="true" className="vad-cell-icon" />
                            <strong>{row.population}</strong>
                          </div>
                          <div className="vad-table-sub">{row.indication}</div>
                          {row.specificIndication && (
                            <div className="vad-table-sub">{row.specificIndication}</div>
                          )}
                        </td>
                        <td>
                          <div className="vad-cell-with-icon">
                            <Pill size={14} aria-hidden="true" className="vad-cell-icon" />
                            <span>{row.pharmaceuticalForm}</span>
                          </div>
                          <div className="vad-table-sub">Vía: {row.route}</div>
                        </td>
                        <td className="tabular-nums vad-dose-value">{row.usualDose}</td>
                        <td className="tabular-nums">
                          {row.maximumFrequency ? (
                            <span className="vad-cell-with-icon">
                              <Clock size={14} aria-hidden="true" className="vad-cell-icon" />
                              <span>{row.maximumFrequency}</span>
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>
                          {row.commonAdjustments && (
                            <div className="vad-posology-note">
                              <Sliders size={14} aria-hidden="true" className="vad-cell-icon" />
                              <span>
                                <strong>Ajustes:</strong> {row.commonAdjustments}
                              </span>
                            </div>
                          )}
                          {row.monitoring && (
                            <div className="vad-posology-note">
                              <Eye size={14} aria-hidden="true" className="vad-cell-icon" />
                              <span>
                                <strong>Monitoreo:</strong> {row.monitoring}
                              </span>
                            </div>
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
            <SectionHeader
              Icon={Pill}
              tone="blue"
              title="Formas, concentraciones y especialidades de referencia"
            />
            {monograph.forms.length === 0 && monograph.referenceSpecialties.length === 0 && (
              <p className="vad-muted">Sin formas ni especialidades de referencia registradas.</p>
            )}
            {monograph.forms.length > 0 && (
              <div className="vad-stack">
                <h3 className="vad-subheading-with-icon">
                  <Pill size={16} aria-hidden="true" />
                  <span>Formas y concentraciones</span>
                </h3>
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
                          <td className="tabular-nums vad-dose-value">{f.concentration}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {monograph.referenceSpecialties.length > 0 && (
              <div className="vad-stack vad-stack--mt-16">
                <h3 className="vad-subheading-with-icon">
                  <GlobeHemisphereWest size={16} aria-hidden="true" />
                  <span>Especialidades de referencia extranjeras</span>
                </h3>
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
                          <td className="tabular-nums vad-dose-value">{spec.concentration}</td>
                          <td>
                            <span className="badge" data-tone="neutral">
                              <GlobeHemisphereWest size={14} aria-hidden="true" />
                              <span>{spec.country}</span>
                            </span>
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
            <SectionHeader
              Icon={ShieldWarning}
              tone="red"
              title="Seguridad"
              subtitle="Contraindicaciones, precauciones, interacciones y efectos adversos"
            />
            <VademecumSafetyPanel safety={monograph.safety} />
          </section>

          <section id="vad-perfil" tabIndex={-1} className="vad-section">
            <SectionHeader
              Icon={Flask}
              tone="blue"
              title="Perfil farmacológico"
              action={
                <button
                  type="button"
                  className="btn"
                  aria-expanded={allProfileOpen}
                  onClick={toggleAllProfile}
                >
                  {allProfileOpen ? "Contraer todo" : "Expandir todo"}
                </button>
              }
            />
            <div className="vad-accordion">
              {profileItems.map(({ key, label, Icon, data: sectionData }) => {
                const isOpen = Boolean(openProfileKeys[key]);
                return (
                  <details
                    key={key}
                    className="vad-accordion-item"
                    open={isOpen}
                    onToggle={(e) => {
                      const openState = (e.currentTarget as HTMLDetailsElement).open;
                      setOpenProfileKeys((prev) => ({ ...prev, [key]: openState }));
                    }}
                  >
                    <summary className="vad-accordion-summary">
                      <span className="vad-accordion-title-group">
                        <span className="vad-accordion-icon" aria-hidden="true">
                          <Icon size={18} />
                        </span>
                        <span className="vad-accordion-label">{label}</span>
                      </span>
                      <CaretDown size={16} aria-hidden="true" className="vad-accordion-chevron" />
                    </summary>
                    <div className="vad-accordion-body">
                      <div className="vad-pk-summary">
                        <span className="vad-pk-summary__label">Resumen clínico</span>
                        <p className="vad-prose">{sectionData.summary}</p>
                      </div>
                      <p className="vad-prose">{sectionData.detail}</p>
                    </div>
                  </details>
                );
              })}
            </div>
          </section>

          <section id="vad-grupo" tabIndex={-1} className="vad-section">
            <SectionHeader
              Icon={TreeStructure}
              tone="blue"
              title="Grupo terapéutico (ATC) y asociaciones"
            />
            <div className="vad-subcard">
              <div className="vad-subcard__head">
                {groupAtcCode ? (
                  <span className="badge tabular-nums" data-tone="blue">
                    <Tag size={14} aria-hidden="true" />
                    <span>{groupAtcCode}</span>
                  </span>
                ) : null}
                {atcDescription ? (
                  <strong className="vad-group-desc">{atcDescription}</strong>
                ) : !groupAtcCode ? (
                  <span className="vad-muted">Sin clasificación ATC registrada.</span>
                ) : null}
              </div>
              {monograph.therapeuticGroup.associations.length > 0 ? (
                <div className="vad-stack vad-stack--mt-12">
                  <span className="vad-hero-aliases__label">
                    <LinkSimple size={14} aria-hidden="true" />
                    <span>Asociaciones terapéuticas</span>
                  </span>
                  <div className="vad-chip-row">
                    {monograph.therapeuticGroup.associations.map((assoc) => (
                      <span key={assoc} className="vad-chip">
                        {assoc}
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="vad-muted">Sin asociaciones registradas.</p>
              )}
            </div>
          </section>

          <section id="vad-productos" tabIndex={-1} className="vad-section">
            <SectionHeader
              Icon={Package}
              tone="blue"
              title={`Productos registrados en Venezuela (${productsTotal})`}
            />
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
                      const linkMeta = labelMetaOrFallback(
                        INGREDIENT_LINK_STATUS_META,
                        p.ingredientLinkStatus,
                      );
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
                              <VademecumLinkStatusIcon status={p.ingredientLinkStatus} />
                              <span>{linkMeta.label}</span>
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
            <SectionHeader
              Icon={BookBookmark}
              tone="neutral"
              title="Fuentes, procedencia y revisión"
            />
            <div className="vad-subcard">
              <div className="vad-subcard__head">
                <span className="badge" data-tone={badgeDataTone(reviewMeta.tone)}>
                  {monograph.review.status === "reviewed" ? (
                    <CheckCircle size={14} aria-hidden="true" />
                  ) : (
                    <Clock size={14} aria-hidden="true" />
                  )}
                  <span>{reviewMeta.label}</span>
                </span>
                <span className="vad-cell-with-icon vad-muted tabular-nums">
                  <CalendarBlank size={14} aria-hidden="true" />
                  <span>Revisión: {formatVademecumDate(monograph.review.date)}</span>
                </span>
                {monograph.review.reviewer && (
                  <span className="vad-cell-with-icon vad-muted">
                    <User size={14} aria-hidden="true" />
                    <span>Revisor: {monograph.review.reviewer}</span>
                  </span>
                )}
              </div>
            </div>

            {monograph.sources.length > 0 && (
              <div className="vad-stack vad-stack--mt-12">
                <h3 className="vad-subheading-with-icon">
                  <BookBookmark size={16} aria-hidden="true" />
                  <span>Fuentes consultadas</span>
                </h3>
                {monograph.sources.map((src) => (
                  <article key={src.id} className="vad-subcard">
                    <div className="vad-subcard__head">
                      <code className="vad-code">{src.id}</code>
                      <h3>{src.title}</h3>
                    </div>
                    <p className="vad-cell-with-icon vad-muted tabular-nums">
                      <CalendarBlank size={14} aria-hidden="true" />
                      <span>
                        Consultada: {formatVademecumDate(src.consultedOn)} · Revisada:{" "}
                        {formatVademecumDate(src.revisedOn)} · Actualizada:{" "}
                        {formatVademecumDate(src.updatedOn)}
                      </span>
                    </p>
                    <p className="vad-url-text">{src.url}</p>
                  </article>
                ))}
              </div>
            )}

            {monograph.provenance.length > 0 && (
              <details className="vad-provenance-details vad-stack--mt-16">
                <summary className="vad-provenance-summary">
                  <span className="vad-accordion-title-group">
                    <ClipboardText size={16} aria-hidden="true" />
                    <span className="tabular-nums">
                      Trazabilidad por sección ({monograph.provenance.length})
                    </span>
                  </span>
                  <CaretDown size={16} aria-hidden="true" className="vad-accordion-chevron" />
                </summary>
                <div className="vad-provenance-body">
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
                            <td>
                              {textMetaOrFallback(EXTRACTION_METHOD_META, prov.extractionMethod)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </details>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

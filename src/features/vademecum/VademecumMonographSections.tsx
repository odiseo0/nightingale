import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  BookBookmark,
  CalendarBlank,
  CaretDown,
  CheckCircle,
  ClipboardText,
  Clock,
  Eye,
  Flask,
  GlobeHemisphereWest,
  LinkSimple,
  Package,
  Pill,
  Prescription,
  ShieldWarning,
  Sliders,
  Tag,
  TreeStructure,
  User,
} from "@phosphor-icons/react";
import type { Monograph, Product } from "../../shared/api/vademecum";
import { VademecumErrorCard } from "./VademecumCatalogBanner";
import { VademecumSafetyPanel } from "./VademecumSafetyPanel";
import {
  EXTRACTION_METHOD_META,
  badgeDataTone,
  formatRegistryText,
  formatVademecumDate,
  formatVademecumNumber,
  productDetailUrl,
  summarizeText,
  textMetaOrFallback,
  type LabelMeta,
} from "./vademecum-helpers";

type PhosphorIcon = typeof Pill;
type SectionTone = "blue" | "amber" | "red" | "green" | "neutral";

export function SectionHeader({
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

export interface MonographProfileItem {
  key: string;
  label: string;
  Icon: PhosphorIcon;
  data: { summary: string; detail: string };
}

interface MonographLowerSectionsProps {
  decodedId: string;
  monograph: Monograph;
  products: Product[];
  productsTotal: number;
  productsError: unknown;
  visibleProducts: Product[];
  showAllProducts: boolean;
  onToggleShowAllProducts: () => void;
  openPosologyKeys: Record<number, boolean>;
  onTogglePosologyKey: (idx: number, open: boolean) => void;
  allPosologyOpen: boolean;
  onToggleAllPosology: () => void;
  profileItems: MonographProfileItem[];
  openProfileKeys: Record<string, boolean>;
  onToggleProfileKey: (key: string, open: boolean) => void;
  allProfileOpen: boolean;
  onToggleAllProfile: () => void;
  groupAtcCode: string;
  atcDescription: string;
  reviewMeta: LabelMeta;
}

export function VademecumMonographLowerSections({
  decodedId,
  monograph,
  products,
  productsTotal,
  productsError,
  visibleProducts,
  showAllProducts,
  onToggleShowAllProducts,
  openPosologyKeys,
  onTogglePosologyKey,
  allPosologyOpen,
  onToggleAllPosology,
  profileItems,
  openProfileKeys,
  onToggleProfileKey,
  allProfileOpen,
  onToggleAllProfile,
  groupAtcCode,
  atcDescription,
  reviewMeta,
}: MonographLowerSectionsProps) {
  return (
    <>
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
                    : "esquemas de referencia · pulsa para ver detalle"
                }`
              : undefined
          }
          action={
            monograph.posology.length > 1 ? (
              <button
                type="button"
                className="btn"
                aria-expanded={allPosologyOpen}
                onClick={onToggleAllPosology}
              >
                {allPosologyOpen ? "Contraer todo" : "Expandir todo"}
              </button>
            ) : undefined
          }
        />
        {monograph.posology.length === 0 ? (
          <p className="vad-muted">Sin esquemas posológicos registrados.</p>
        ) : (
          <div className="vad-posology-list">
            {monograph.posology.map((row, idx) => {
              const isOpen = Boolean(openPosologyKeys[idx]);
              const freqPreview =
                row.maximumFrequency && row.maximumFrequency.trim().length <= 28
                  ? row.maximumFrequency.trim()
                  : null;
              const formRouteMeta = [
                formatRegistryText(row.pharmaceuticalForm),
                row.route.trim() ? `Vía ${row.route.trim().toLowerCase()}` : "",
              ]
                .filter(Boolean)
                .join(" · ");

              return (
                <details
                  key={idx}
                  className="vad-disclosure vad-posology-item"
                  open={isOpen}
                  onToggle={(e) => {
                    onTogglePosologyKey(idx, (e.currentTarget as HTMLDetailsElement).open);
                  }}
                >
                  <summary className="vad-posology-summary">
                    <div className="vad-posology-summary__main">
                      <div className="vad-posology-summary__top">
                        <span className="vad-cell-with-icon">
                          <User size={16} aria-hidden="true" className="vad-cell-icon" />
                          <strong>{row.population}</strong>
                        </span>
                        {formRouteMeta && (
                          <span className="vad-posology-meta">
                            <Pill size={14} aria-hidden="true" className="vad-cell-icon" />
                            <span>{formRouteMeta}</span>
                          </span>
                        )}
                      </div>
                      <p className="vad-disclosure__preview">
                        {summarizeText(row.indication || row.usualDose, 100)}
                      </p>
                    </div>
                    <span className="vad-posology-summary__tail">
                      {freqPreview && (
                        <span className="vad-chip tabular-nums">{freqPreview}</span>
                      )}
                      <CaretDown size={16} aria-hidden="true" className="vad-accordion-chevron" />
                    </span>
                  </summary>
                  <div className="vad-posology-body">
                    <dl className="vad-dl">
                      <div>
                        <dt>Indicación</dt>
                        <dd className="vad-prose">
                          {row.indication}
                          {row.specificIndication ? ` — ${row.specificIndication}` : ""}
                        </dd>
                      </div>
                      <div>
                        <dt>Dosis habitual</dt>
                        <dd className="vad-prose tabular-nums">{row.usualDose}</dd>
                      </div>
                      {row.maximumFrequency && (
                        <div>
                          <dt className="vad-dl-term">
                            <Clock size={14} aria-hidden="true" />
                            <span>Frecuencia máxima</span>
                          </dt>
                          <dd className="vad-prose tabular-nums">{row.maximumFrequency}</dd>
                        </div>
                      )}
                      {row.commonAdjustments && (
                        <div>
                          <dt className="vad-dl-term">
                            <Sliders size={14} aria-hidden="true" />
                            <span>Ajustes habituales</span>
                          </dt>
                          <dd className="vad-prose">{row.commonAdjustments}</dd>
                        </div>
                      )}
                      {row.monitoring && (
                        <div>
                          <dt className="vad-dl-term">
                            <Eye size={14} aria-hidden="true" />
                            <span>Monitoreo</span>
                          </dt>
                          <dd className="vad-prose">{row.monitoring}</dd>
                        </div>
                      )}
                    </dl>
                  </div>
                </details>
              );
            })}
          </div>
        )}
      </section>

      <section id="vad-formas" tabIndex={-1} className="vad-section">
        <SectionHeader Icon={Pill} tone="blue" title="Formas y concentraciones" />
        {monograph.forms.length === 0 && monograph.referenceSpecialties.length === 0 && (
          <p className="vad-muted">Sin formas ni especialidades de referencia registradas.</p>
        )}
        {monograph.forms.length > 0 && (
          <div
            className="vad-table-wrapper vad-table-wrapper--forms"
            tabIndex={0}
            role="region"
            aria-label="Formas y concentraciones"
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
                    <td>{formatRegistryText(f.pharmaceuticalForm)}</td>
                    <td className="tabular-nums vad-dose-value vad-nowrap">{f.concentration}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {monograph.referenceSpecialties.length > 0 && (
          <details key={`${decodedId}-especialidades`} className="vad-disclosure vad-stack--mt-12">
            <summary className="vad-disclosure__summary">
              <span className="vad-disclosure__head">
                <GlobeHemisphereWest size={16} aria-hidden="true" className="vad-cell-icon" />
                <span className="vad-disclosure__title tabular-nums">
                  Especialidades de referencia extranjeras ({monograph.referenceSpecialties.length})
                </span>
              </span>
              <CaretDown size={16} aria-hidden="true" className="vad-accordion-chevron" />
            </summary>
            <div className="vad-disclosure__body">
              <p className="vad-muted">
                Muestran su país de origen y no sustituyen el registro sanitario local.
              </p>
              <div
                className="vad-table-wrapper vad-table-wrapper--specialties"
                tabIndex={0}
                role="region"
                aria-label="Especialidades de referencia extranjeras"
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
                        <td>{formatRegistryText(spec.name)}</td>
                        <td>{formatRegistryText(spec.pharmaceuticalForm)}</td>
                        <td className="tabular-nums vad-dose-value vad-nowrap">
                          {spec.concentration}
                        </td>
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
          </details>
        )}
      </section>

      <section id="vad-seguridad" tabIndex={-1} className="vad-section">
        <SectionHeader
          Icon={ShieldWarning}
          tone="red"
          title="Seguridad"
          subtitle="Contraindicaciones, precauciones, interacciones y efectos adversos"
        />
        <VademecumSafetyPanel key={monograph.id} safety={monograph.safety} />
      </section>

      <section id="vad-perfil" tabIndex={-1} className="vad-section">
        <SectionHeader
          Icon={Flask}
          tone="blue"
          title="Perfil farmacológico"
          subtitle="Pulsa cada apartado para ver el detalle"
          action={
            <button
              type="button"
              className="btn"
              aria-expanded={allProfileOpen}
              onClick={onToggleAllProfile}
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
                  onToggleProfileKey(key, (e.currentTarget as HTMLDetailsElement).open);
                }}
              >
                <summary className="vad-accordion-summary">
                  <span className="vad-accordion-title-group">
                    <span className="vad-accordion-icon" aria-hidden="true">
                      <Icon size={18} />
                    </span>
                    <span className="vad-accordion-heading">
                      <span className="vad-accordion-label">{label}</span>
                      {sectionData.summary.trim() && (
                        <span className="vad-disclosure__preview">
                          {summarizeText(sectionData.summary, 90)}
                        </span>
                      )}
                    </span>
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
          title={`Productos registrados vinculados (${formatVademecumNumber(productsTotal)})`}
        />
        {productsError ? (
          <VademecumErrorCard error={productsError} />
        ) : products.length === 0 ? (
          <p className="vad-muted">No hay productos vinculados actualmente a esta monografía.</p>
        ) : (
          <>
            <div
              className="vad-table-wrapper vad-table-wrapper--linked-products"
              tabIndex={0}
              role="region"
              aria-label="Productos vinculados"
            >
              <table className="vad-table vad-table--products">
                <thead>
                  <tr>
                    <th scope="col">Producto</th>
                    <th scope="col">Registro sanitario</th>
                    <th scope="col">Vigencia</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleProducts.map((p) => (
                    <tr key={p.registrationNumber}>
                      <td>
                        <Link
                          to={productDetailUrl(p.registrationNumber)}
                          className="vad-table-primary-link vad-table-product-link"
                        >
                          {p.name}
                        </Link>
                        <div className="vad-table-sub">
                          {formatRegistryText(p.representative)}
                        </div>
                      </td>
                      <td className="tabular-nums vad-nowrap">
                        <code className="vad-code">{p.registrationNumber}</code>
                      </td>
                      <td className="tabular-nums vad-nowrap">
                        {formatVademecumDate(p.validUntil)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {(products.length > 5 || productsTotal > products.length) && (
              <div className="vad-load-more-row">
                {products.length > 5 && (
                  <button
                    type="button"
                    className="btn"
                    onClick={onToggleShowAllProducts}
                  >
                    {showAllProducts
                      ? "Mostrar solo los primeros 5"
                      : `Mostrar más productos (${products.length - 5} más)`}
                  </button>
                )}
                {(showAllProducts || products.length <= 5) && productsTotal > products.length && (
                  <Link
                    to={`/vademecum?tab=productos&q=${encodeURIComponent(monograph.name)}`}
                    className="btn"
                  >
                    Ver los {formatVademecumNumber(productsTotal)} en Productos registrados
                  </Link>
                )}
              </div>
            )}
          </>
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
            <span className="vad-meta-tag tabular-nums">
              Esquema {monograph.schemaVersion}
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
          <details key={`${decodedId}-fuentes`} className="vad-disclosure">
            <summary className="vad-disclosure__summary">
              <span className="vad-disclosure__head">
                <BookBookmark size={16} aria-hidden="true" className="vad-cell-icon" />
                <span className="vad-disclosure__title tabular-nums">
                  Fuentes consultadas ({monograph.sources.length})
                </span>
              </span>
              <CaretDown size={16} aria-hidden="true" className="vad-accordion-chevron" />
            </summary>
            <div className="vad-disclosure__body vad-stack">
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
          </details>
        )}

        {monograph.provenance.length > 0 && (
          <details key={`${decodedId}-provenance`} className="vad-disclosure">
            <summary className="vad-disclosure__summary">
              <span className="vad-disclosure__head">
                <ClipboardText size={16} aria-hidden="true" className="vad-cell-icon" />
                <span className="vad-disclosure__title tabular-nums">
                  Trazabilidad por sección ({monograph.provenance.length})
                </span>
              </span>
              <CaretDown size={16} aria-hidden="true" className="vad-accordion-chevron" />
            </summary>
            <div className="vad-disclosure__body">
              <div
                className="vad-table-wrapper vad-table-wrapper--provenance"
                tabIndex={0}
                role="region"
                aria-label="Procedencia de datos"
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
    </>
  );
}

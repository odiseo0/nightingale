import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowsLeftRight,
  CaretDown,
  FirstAid,
  ForkKnife,
  Heartbeat,
  Info,
  Pill,
  Prohibit,
  Stethoscope,
  TestTube,
  Warning,
  WarningOctagon,
} from "@phosphor-icons/react";
import type {
  AdverseEffectType,
  AdverseFrequency,
  InteractionType,
  Safety,
} from "../../shared/api/vademecum";
import {
  ADVERSE_EFFECT_TYPE_META,
  ADVERSE_FREQUENCY_META,
  INTERACTION_TYPE_META,
  badgeDataTone,
  labelMetaOrFallback,
  summarizeText,
  textMetaOrFallback,
} from "./vademecum-helpers";
import Select from "../../components/primitives/Select";

type SafetyTab = "contraindications" | "precautions" | "interactions" | "adverseEffects";

const PRECAUTIONS_INITIAL = 5;
const INTERACTIONS_INITIAL = 8;
const ADVERSE_INITIAL = 10;

const SAFETY_TABS: Array<{
  id: SafetyTab;
  label: string;
  Icon: typeof Prohibit;
}> = [
  { id: "contraindications", label: "Contraindicaciones", Icon: Prohibit },
  { id: "precautions", label: "Precauciones", Icon: Warning },
  { id: "interactions", label: "Interacciones", Icon: ArrowsLeftRight },
  { id: "adverseEffects", label: "Efectos adversos", Icon: Heartbeat },
];

function InteractionIcon({ type }: { type: InteractionType }) {
  if (type === "drug") return <Pill size={14} aria-hidden="true" />;
  if (type === "food") return <ForkKnife size={14} aria-hidden="true" />;
  if (type === "laboratory") return <TestTube size={14} aria-hidden="true" />;
  return <ArrowsLeftRight size={14} aria-hidden="true" />;
}

export function VademecumSafetyPanel({ safety }: { safety: Safety }) {
  const [activeTab, setActiveTab] = useState<SafetyTab>("contraindications");
  const [interactionFilter, setInteractionFilter] = useState<InteractionType | "all">("all");
  const [frequencyFilter, setFrequencyFilter] = useState<AdverseFrequency | "all">("all");
  const [typeFilter, setTypeFilter] = useState<AdverseEffectType | "all">("all");
  const [criticalOnly, setCriticalOnly] = useState(false);

  const [showAllPrecautions, setShowAllPrecautions] = useState(false);
  const [showAllInteractions, setShowAllInteractions] = useState(false);
  const [showAllAdverse, setShowAllAdverse] = useState(false);

  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    setActiveTab("contraindications");
    setInteractionFilter("all");
    setFrequencyFilter("all");
    setTypeFilter("all");
    setCriticalOnly(false);
    setShowAllPrecautions(false);
    setShowAllInteractions(false);
    setShowAllAdverse(false);
  }, [safety]);

  useEffect(() => {
    setShowAllInteractions(false);
  }, [interactionFilter]);

  useEffect(() => {
    setShowAllAdverse(false);
  }, [frequencyFilter, typeFilter, criticalOnly]);

  const counts: Record<SafetyTab, number> = {
    contraindications: safety.contraindications.length,
    precautions: safety.precautions.length,
    interactions: safety.interactions.length,
    adverseEffects: safety.adverseEffects.length,
  };

  const filteredInteractions = useMemo(() => {
    if (interactionFilter === "all") return safety.interactions;
    return safety.interactions.filter((item) => item.type === interactionFilter);
  }, [safety.interactions, interactionFilter]);

  const filteredAdverseEffects = useMemo(() => {
    return safety.adverseEffects.filter((item) => {
      if (frequencyFilter !== "all" && item.frequency !== frequencyFilter) return false;
      if (typeFilter !== "all" && item.type !== typeFilter) return false;
      if (criticalOnly && item.critical !== true) return false;
      return true;
    });
  }, [safety.adverseEffects, frequencyFilter, typeFilter, criticalOnly]);

  const visiblePrecautions = showAllPrecautions
    ? safety.precautions
    : safety.precautions.slice(0, PRECAUTIONS_INITIAL);
  const visibleInteractions = showAllInteractions
    ? filteredInteractions
    : filteredInteractions.slice(0, INTERACTIONS_INITIAL);
  const visibleAdverseEffects = showAllAdverse
    ? filteredAdverseEffects
    : filteredAdverseEffects.slice(0, ADVERSE_INITIAL);
  const remainingAdverseCount = Math.max(
    0,
    filteredAdverseEffects.length - visibleAdverseEffects.length,
  );

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % SAFETY_TABS.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (index - 1 + SAFETY_TABS.length) % SAFETY_TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = SAFETY_TABS.length - 1;

    if (nextIndex !== null) {
      event.preventDefault();
      setActiveTab(SAFETY_TABS[nextIndex].id);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div className="vad-safety-panel">
      <div className="record-tabs" role="tablist" aria-label="Categorías de seguridad">
        {SAFETY_TABS.map(({ id, label, Icon }, index) => (
          <button
            key={id}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            type="button"
            role="tab"
            className="record-tab"
            aria-selected={activeTab === id}
            tabIndex={activeTab === id ? 0 : -1}
            onClick={() => setActiveTab(id)}
            onKeyDown={(e) => handleTabKeyDown(e, index)}
          >
            <Icon size={16} aria-hidden="true" />
            <span>{label}</span>
            <span className="vad-tab-count tabular-nums">{counts[id]}</span>
          </button>
        ))}
      </div>

      {activeTab === "contraindications" && (
        <div className="vad-safety-body">
          {safety.contraindications.length === 0 ? (
            <div className="vad-empty-inline">
              <Info size={18} aria-hidden="true" />
              <span>No hay contraindicaciones registradas en esta monografía.</span>
            </div>
          ) : (
            <ul className="vad-clean-list">
              {safety.contraindications.map((item, idx) => (
                <li key={`${item.title}-${idx}`} className="vad-clean-row">
                  <div className="vad-clean-row__head">
                    <span className="vad-clean-row__title-wrap">
                      <Prohibit size={16} aria-hidden="true" className="vad-safety-icon--danger" />
                      <h3>{item.title}</h3>
                    </span>
                    <span className="badge" data-tone="red">
                      <Prohibit size={14} aria-hidden="true" />
                      <span>{item.category}</span>
                    </span>
                  </div>
                  <p className="vad-prose">{item.description}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {activeTab === "precautions" && (
        <div className="vad-safety-body">
          {safety.precautions.length === 0 ? (
            <div className="vad-empty-inline">
              <Info size={18} aria-hidden="true" />
              <span>No hay precauciones registradas en esta monografía.</span>
            </div>
          ) : (
            <>
              <ul className="vad-clean-list">
                {visiblePrecautions.map((item, idx) => (
                  <li key={idx} className="vad-clean-row vad-clean-row--inline">
                    <Warning size={16} aria-hidden="true" className="vad-safety-icon--warning" />
                    <p className="vad-prose">{item}</p>
                  </li>
                ))}
              </ul>
              {safety.precautions.length > PRECAUTIONS_INITIAL && (
                <div className="vad-load-more-row">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setShowAllPrecautions((prev) => !prev)}
                  >
                    {showAllPrecautions
                      ? "Mostrar menos"
                      : `Mostrar todas las precauciones (${safety.precautions.length})`}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {activeTab === "interactions" && (
        <div className="vad-safety-body">
          <div className="vad-filter-row" role="group" aria-label="Filtrar interacciones por tipo">
            <label className="vad-filter-field">
              <span>Tipo:</span>
              <Select
                value={interactionFilter}
                onChange={(e) => setInteractionFilter(e.target.value as InteractionType | "all")}
              >
                <option value="all">Todas ({safety.interactions.length})</option>
                {(Object.keys(INTERACTION_TYPE_META) as InteractionType[]).map((key) => (
                  <option key={key} value={key}>
                    {INTERACTION_TYPE_META[key].label}
                  </option>
                ))}
              </Select>
            </label>
          </div>

          {filteredInteractions.length === 0 ? (
            <p className="vad-muted">No hay interacciones que coincidan con el filtro.</p>
          ) : (
            <>
              <div className="vad-stack">
                {visibleInteractions.map((item, idx) => {
                  const meta = labelMetaOrFallback(INTERACTION_TYPE_META, item.type);
                  return (
                    <details key={`${item.agent}-${idx}`} className="vad-disclosure">
                      <summary className="vad-disclosure__summary">
                        <span className="vad-disclosure__head">
                          <span className="badge" data-tone={badgeDataTone(meta.tone)}>
                            <InteractionIcon type={item.type} />
                            <span>{meta.label}</span>
                          </span>
                          <span className="vad-disclosure__title">{item.agent}</span>
                          <span className="vad-disclosure__preview">
                            {summarizeText(item.description, 85)}
                          </span>
                        </span>
                        <CaretDown size={16} aria-hidden="true" className="vad-accordion-chevron" />
                      </summary>
                      <div className="vad-disclosure__body">
                        <p className="vad-prose">{item.description}</p>
                      </div>
                    </details>
                  );
                })}
              </div>

              {filteredInteractions.length > INTERACTIONS_INITIAL && (
                <div className="vad-load-more-row">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setShowAllInteractions((prev) => !prev)}
                  >
                    {showAllInteractions
                      ? "Mostrar menos"
                      : `Mostrar todas las interacciones (${filteredInteractions.length})`}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {activeTab === "adverseEffects" && (
        <div className="vad-safety-body">
          <div className="vad-filter-row" role="group" aria-label="Filtrar efectos adversos">
            <label className="vad-filter-field">
              <span>Frecuencia:</span>
              <Select
                value={frequencyFilter}
                onChange={(e) => setFrequencyFilter(e.target.value as AdverseFrequency | "all")}
              >
                <option value="all">Todas</option>
                {(Object.keys(ADVERSE_FREQUENCY_META) as AdverseFrequency[]).map((key) => (
                  <option key={key} value={key}>
                    {ADVERSE_FREQUENCY_META[key].label}
                  </option>
                ))}
              </Select>
            </label>

            <label className="vad-filter-field">
              <span>Alcance:</span>
              <Select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as AdverseEffectType | "all")}
              >
                <option value="all">Todos</option>
                {(Object.keys(ADVERSE_EFFECT_TYPE_META) as AdverseEffectType[]).map((key) => (
                  <option key={key} value={key}>
                    {ADVERSE_EFFECT_TYPE_META[key]}
                  </option>
                ))}
              </Select>
            </label>

            <label className="vad-checkbox-field">
              <input
                type="checkbox"
                checked={criticalOnly}
                onChange={(e) => setCriticalOnly(e.target.checked)}
              />
              <span>Solo críticos</span>
            </label>
          </div>

          {filteredAdverseEffects.length === 0 ? (
            <p className="vad-muted">No hay efectos adversos que coincidan con el filtro.</p>
          ) : (
            <>
              <ul className="vad-clean-list">
                {visibleAdverseEffects.map((item, idx) => {
                  const freqMeta = labelMetaOrFallback(ADVERSE_FREQUENCY_META, item.frequency);
                  const isCritical = item.critical === true;
                  return (
                    <li key={`${item.name}-${idx}`} className="vad-clean-row">
                      <div className="vad-clean-row__head">
                        <span className="vad-clean-row__title-wrap">
                          {isCritical ? (
                            <WarningOctagon
                              size={16}
                              aria-hidden="true"
                              className="vad-safety-icon--danger"
                            />
                          ) : (
                            <Heartbeat
                              size={16}
                              aria-hidden="true"
                              className="vad-cell-icon"
                            />
                          )}
                          <h3>{item.name}</h3>
                        </span>
                        <div className="vad-chip-row">
                          {isCritical && (
                            <span className="badge" data-tone="red">
                              <WarningOctagon size={14} aria-hidden="true" />
                              <span>Crítico</span>
                            </span>
                          )}
                          <span className="badge" data-tone={badgeDataTone(freqMeta.tone)}>
                            <span>{freqMeta.label}</span>
                          </span>
                          <span className="badge" data-tone="neutral">
                            <span>{textMetaOrFallback(ADVERSE_EFFECT_TYPE_META, item.type)}</span>
                          </span>
                        </div>
                      </div>
                      <div className="vad-adverse-meta">
                        <span className="vad-adverse-meta__item">
                          <Stethoscope size={14} aria-hidden="true" />
                          <span>Sistema: {item.system}</span>
                        </span>
                        {item.action && (
                          <span className="vad-adverse-meta__item">
                            <FirstAid size={14} aria-hidden="true" />
                            <span>Conducta: {item.action}</span>
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>

              {filteredAdverseEffects.length > ADVERSE_INITIAL && (
                <div className="vad-load-more-row">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setShowAllAdverse((prev) => !prev)}
                  >
                    {showAllAdverse
                      ? "Mostrar menos"
                      : `Mostrar más (${remainingAdverseCount} restantes)`}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

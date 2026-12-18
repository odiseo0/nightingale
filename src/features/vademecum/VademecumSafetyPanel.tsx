import { useMemo, useRef, useState } from "react";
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
  textMetaOrFallback,
} from "./vademecum-helpers";
import Select from "../../components/primitives/Select";

type SafetyTab = "contraindications" | "precautions" | "interactions" | "adverseEffects";

const SAFETY_TABS: Array<{ id: SafetyTab; label: string }> = [
  { id: "contraindications", label: "Contraindicaciones" },
  { id: "precautions", label: "Precauciones" },
  { id: "interactions", label: "Interacciones" },
  { id: "adverseEffects", label: "Efectos adversos" },
];

export function VademecumSafetyPanel({ safety }: { safety: Safety }) {
  const [activeTab, setActiveTab] = useState<SafetyTab>("contraindications");
  const [interactionFilter, setInteractionFilter] = useState<InteractionType | "all">("all");
  const [frequencyFilter, setFrequencyFilter] = useState<AdverseFrequency | "all">("all");
  const [typeFilter, setTypeFilter] = useState<AdverseEffectType | "all">("all");
  const [criticalOnly, setCriticalOnly] = useState(false);

  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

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
        {SAFETY_TABS.map((tab, index) => (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            type="button"
            role="tab"
            className="record-tab"
            aria-selected={activeTab === tab.id}
            tabIndex={activeTab === tab.id ? 0 : -1}
            onClick={() => setActiveTab(tab.id)}
            onKeyDown={(e) => handleTabKeyDown(e, index)}
          >
            <span>{tab.label}</span>
            <span className="vad-tab-count tabular-nums">{counts[tab.id]}</span>
          </button>
        ))}
      </div>

      {activeTab === "contraindications" && (
        <div className="vad-safety-body">
          {safety.contraindications.length === 0 ? (
            <p className="vad-muted">No hay contraindicaciones registradas en esta monografía.</p>
          ) : (
            <div className="vad-stack">
              {safety.contraindications.map((item, idx) => (
                <article key={`${item.title}-${idx}`} className="vad-subcard">
                  <div className="vad-subcard__head">
                    <span className="badge" data-tone="red">{item.category}</span>
                    <h3>{item.title}</h3>
                  </div>
                  <p className="vad-prose">{item.description}</p>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "precautions" && (
        <div className="vad-safety-body">
          {safety.precautions.length === 0 ? (
            <p className="vad-muted">No hay precauciones registradas en esta monografía.</p>
          ) : (
            <ul className="vad-list vad-prose">
              {safety.precautions.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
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
            <div className="vad-stack">
              {filteredInteractions.map((item, idx) => {
                const meta = labelMetaOrFallback(INTERACTION_TYPE_META, item.type);
                return (
                  <article key={`${item.agent}-${idx}`} className="vad-subcard">
                    <div className="vad-subcard__head">
                      <span className="badge" data-tone={badgeDataTone(meta.tone)}>{meta.label}</span>
                      <h3>{item.agent}</h3>
                    </div>
                    <p className="vad-prose">{item.description}</p>
                  </article>
                );
              })}
            </div>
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
            <div className="vad-stack">
              {filteredAdverseEffects.map((item, idx) => {
                const freqMeta = labelMetaOrFallback(ADVERSE_FREQUENCY_META, item.frequency);
                return (
                  <article key={`${item.name}-${idx}`} className="vad-subcard">
                    <div className="vad-subcard__head">
                      <h3>{item.name}</h3>
                      <span className="badge" data-tone={badgeDataTone(freqMeta.tone)}>
                        {freqMeta.label}
                      </span>
                      <span className="badge" data-tone="neutral">
                        {textMetaOrFallback(ADVERSE_EFFECT_TYPE_META, item.type)}
                      </span>
                      {item.critical === true && (
                        <span className="badge" data-tone="red">Crítico</span>
                      )}
                    </div>
                    <p className="vad-muted">Sistema: {item.system}</p>
                    {item.action && <p className="vad-prose">Conducta: {item.action}</p>}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

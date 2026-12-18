import type { ReactNode } from "react";
import type { ChartSectionId } from "./record-helpers";

export interface ClinicalPairTabItem {
  id: ChartSectionId;
  label: string;
  count: number;
  icon: ReactNode;
}

interface Props {
  ariaLabel: string;
  activeId: ChartSectionId;
  tabs: readonly ClinicalPairTabItem[];
  onSelect: (section: ChartSectionId) => void;
}

/** Barra de sub-pestañas para pares clínicos naturales cuando ambos tienen permiso de lectura. */
export default function ClinicalPairTabs({
  ariaLabel,
  activeId,
  tabs,
  onSelect,
}: Props) {
  if (tabs.length < 2) return null;

  return (
    <nav className="clinical-pair-tabs" aria-label={ariaLabel}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          className="btn clinical-pair-tab"
          aria-current={activeId === tab.id ? "page" : undefined}
          onClick={() => onSelect(tab.id)}
        >
          {tab.icon}
          <span>{tab.label}</span>
          <span className="clinical-pair-tab__count">({tab.count})</span>
        </button>
      ))}
    </nav>
  );
}

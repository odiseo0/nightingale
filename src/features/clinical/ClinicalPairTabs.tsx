import type { ReactNode } from "react";
import { Files, Flask, ListChecks, NotePencil, Pill, Stethoscope } from "@phosphor-icons/react";
import type { ChartSectionId } from "./record-helpers";

export interface ClinicalPairTabItem {
  id: ChartSectionId;
  label: string;
  count: number;
  icon: ReactNode;
}

export function buildActivePairTabs(
  primary: ChartSectionId,
  counts: {
    encounters: number;
    notes: number;
    declaredMedications: number;
    carePlans: number;
    diagnosticReports: number;
    clinicalDocuments: number;
  },
): ClinicalPairTabItem[] {
  if (primary === "encounters") {
    return [
      { id: "encounters", label: "Atenciones", count: counts.encounters, icon: <Stethoscope size={16} aria-hidden="true" /> },
      { id: "notes", label: "Notas", count: counts.notes, icon: <NotePencil size={16} aria-hidden="true" /> },
    ];
  }
  if (primary === "declaredMedications") {
    return [
      { id: "declaredMedications", label: "Medicación", count: counts.declaredMedications, icon: <Pill size={16} aria-hidden="true" /> },
      { id: "carePlans", label: "Planes de cuidados", count: counts.carePlans, icon: <ListChecks size={16} aria-hidden="true" /> },
    ];
  }
  return [
    { id: "diagnosticReports", label: "Informes diagnósticos", count: counts.diagnosticReports, icon: <Flask size={16} aria-hidden="true" /> },
    { id: "clinicalDocuments", label: "Documentos clínicos", count: counts.clinicalDocuments, icon: <Files size={16} aria-hidden="true" /> },
  ];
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

import { Warning } from "@phosphor-icons/react";
import Select from "../../components/primitives/Select";
import type {
  PediatricDevelopmentState,
  PediatricScreeningState,
  ScreeningInstrumentCode,
} from "../../shared/api/clinical";

interface Props {
  instrumentCode: ScreeningInstrumentCode;
  selfHarmIdeationPositive: boolean | null;
  asq3Scores: {
    communication: string;
    grossMotor: string;
    fineMotor: string;
    problemSolving: string;
    personalSocial: string;
  };
  onChangeSelfHarm: (next: boolean | null) => void;
  onChangeAsq3: (
    field: "communication" | "grossMotor" | "fineMotor" | "problemSolving" | "personalSocial",
    next: string,
  ) => void;
}

/** Campos estructurados O4 / D57 para PHQ-9A/EPDS (ideación autolesiva) y ASQ-3 (5 dominios 0–60). */
export default function ClinicalPediatricScreeningFields({
  instrumentCode,
  selfHarmIdeationPositive,
  asq3Scores,
  onChangeSelfHarm,
  onChangeAsq3,
}: Props) {
  if (instrumentCode === "phq9a" || instrumentCode === "epds") {
    return (
      <div className="field">
        <label htmlFor="ped-scr-self-harm">
          Ideación autolesiva / ítem crítico (opcional)
        </label>
        <Select
          id="ped-scr-self-harm"
          value={
            selfHarmIdeationPositive === true
              ? "yes"
              : selfHarmIdeationPositive === false
                ? "no"
                : ""
          }
          onChange={(e) =>
            onChangeSelfHarm(
              e.target.value === "yes" ? true : e.target.value === "no" ? false : null,
            )
          }
        >
          <option value="">No registrado</option>
          <option value="no">Negativo (0)</option>
          <option value="yes">Positivo (priorizar evaluación clínica)</option>
        </Select>
      </div>
    );
  }
  if (instrumentCode === "asq3") {
    const items: Array<[keyof Props["asq3Scores"], string]> = [
      ["communication", "Comunicación (0–60)"],
      ["grossMotor", "Motricidad gruesa (0–60)"],
      ["fineMotor", "Motricidad fina (0–60)"],
      ["problemSolving", "Resolución de problemas (0–60)"],
      ["personalSocial", "Personal-social (0–60)"],
    ];
    return (
      <div className="pediatric-form-grid">
        {items.map(([key, label]) => (
          <div key={key} className="field">
            <label htmlFor={`ped-asq3-${key}`}>{label}</label>
            <input
              id={`ped-asq3-${key}`}
              type="number"
              min={0}
              max={60}
              step={1}
              className="tabular-nums"
              value={asq3Scores[key]}
              onChange={(e) => onChangeAsq3(key, e.target.value)}
            />
          </div>
        ))}
      </div>
    );
  }
  return null;
}

export function DevelopmentStructuredDetails({ item }: { item: PediatricDevelopmentState }) {
  const achieved = item.milestonesAchievedCodes ?? [];
  const pending = item.milestonesPendingCodes ?? [];
  if (achieved.length === 0 && pending.length === 0 && !item.executiveFunctionNotes) return null;
  return (
    <div className="small muted">
      {achieved.length > 0 && <p>Logrados: {achieved.join(", ")}</p>}
      {pending.length > 0 && <p>Pendientes: {pending.join(", ")}</p>}
      {item.executiveFunctionNotes && <p>Funciones ejecutivas: {item.executiveFunctionNotes}</p>}
    </div>
  );
}

export function ScreeningStructuredDetails({ item }: { item: PediatricScreeningState }) {
  const asqParts = [
    item.asq3CommunicationScore != null ? `Com: ${item.asq3CommunicationScore}` : null,
    item.asq3GrossMotorScore != null ? `MG: ${item.asq3GrossMotorScore}` : null,
    item.asq3FineMotorScore != null ? `MF: ${item.asq3FineMotorScore}` : null,
    item.asq3ProblemSolvingScore != null ? `Res: ${item.asq3ProblemSolvingScore}` : null,
    item.asq3PersonalSocialScore != null ? `PS: ${item.asq3PersonalSocialScore}` : null,
  ].filter(Boolean);
  if (item.selfHarmIdeationPositive !== true && asqParts.length === 0) return null;
  return (
    <div className="pediatric-cell-stack">
      {item.selfHarmIdeationPositive === true && (
        <span className="badge" data-tone="amber">
          <Warning size={14} aria-hidden="true" />
          Alerta autolesión (+)
        </span>
      )}
      {asqParts.length > 0 && <span className="small muted tabular-nums">ASQ-3: {asqParts.join(" · ")}</span>}
    </div>
  );
}

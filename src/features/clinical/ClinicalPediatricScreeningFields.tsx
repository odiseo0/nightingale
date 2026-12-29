import { CheckCircle, Warning } from "@phosphor-icons/react";
import Select from "../../components/primitives/Select";
import {
  visibleClinical,
  type EntityView,
  type PediatricDevelopmentState,
  type PediatricScreeningState,
  type ScreeningInstrumentCode,
  type SphereStatus,
} from "../../shared/api/clinical";
import { SPHERE_STATUS_LABELS } from "./pediatric-helpers";
import { formatClinicalKnownDate } from "./record-helpers";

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
  invalidAsq3Field?: keyof Props["asq3Scores"] | null;
  errorId?: string;
}

/** Campos estructurados O4 / D57 para PHQ-9A/EPDS (ideación autolesiva) y ASQ-3 (5 dominios 0–60). */
export default function ClinicalPediatricScreeningFields({
  instrumentCode,
  selfHarmIdeationPositive,
  asq3Scores,
  onChangeSelfHarm,
  onChangeAsq3,
  invalidAsq3Field = null,
  errorId,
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
              aria-invalid={invalidAsq3Field === key || undefined}
              aria-describedby={invalidAsq3Field === key ? errorId : undefined}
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

export function SphereStatusBadge({ status }: { status: SphereStatus }) {
  const tone = status === "concern" || status === "monitor" ? "amber" : "neutral";
  return (
    <span className="badge" data-tone={tone}>
      {status === "expected" ? (
        <CheckCircle size={14} aria-hidden="true" />
      ) : (
        <Warning size={14} aria-hidden="true" />
      )}
      {SPHERE_STATUS_LABELS[status]}
    </span>
  );
}

export function parseOptionalAsq3Score(
  raw: string,
  label: string,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const t = raw.trim();
  if (!t) return { ok: true, value: null };
  if (!/^\d+$/.test(t)) return { ok: false, error: `Puntaje ASQ-3 inválido en ${label} (entero 0–60).` };
  const n = Number(t);
  if (!Number.isInteger(n) || n < 0 || n > 60) {
    return { ok: false, error: `Puntaje ASQ-3 fuera de rango en ${label} (0–60).` };
  }
  return { ok: true, value: n };
}

export function PediatricDevelopmentHistoryRows({
  assessments,
  zone,
  writable,
  invalidatingId,
  onInvalidate,
}: {
  assessments: EntityView<PediatricDevelopmentState>[];
  zone: string;
  writable: boolean;
  invalidatingId: string | null;
  onInvalidate: (row: EntityView<PediatricDevelopmentState>, id: string, title: string) => void;
}) {
  if (assessments.length === 0) {
    return (
      <tr>
        <td colSpan={writable ? 5 : 4} className="muted">
          Sin evaluaciones de neurodesarrollo registradas.
        </td>
      </tr>
    );
  }
  return (
    <>
      {assessments.map((row) => {
        const item = visibleClinical(row);
        if (!item) return null;
        return (
          <tr key={item.assessmentId}>
            <th scope="row" className="tabular-nums">
              {formatClinicalKnownDate(item.assessedAt, zone)}
            </th>
            <td className="tabular-nums" data-label="Edad">
              {item.ageMonthsAtAssessment} m
            </td>
            <td data-label="Esferas">
              <div className="pediatric-sphere-grid">
                <span>MG: <SphereStatusBadge status={item.grossMotorStatus} /></span>
                <span>MF: <SphereStatusBadge status={item.fineMotorStatus} /></span>
                <span>LA: <SphereStatusBadge status={item.languageHearingStatus} /></span>
                <span>SA: <SphereStatusBadge status={item.socialAdaptiveStatus} /></span>
              </div>
            </td>
            <td data-label="Señales y notas">
              {item.redFlagSignal || item.regressionNotes || item.summaryNotes ? (
                <div className="pediatric-cell-stack">
                  {item.redFlagSignal && (
                    <p className="notice" role="status">
                      <Warning size={14} aria-hidden="true" />
                      <span>{item.redFlagSignal}</span>
                    </p>
                  )}
                  {item.regressionNotes && <p className="small">{item.regressionNotes}</p>}
                  {item.summaryNotes && <p className="small muted">{item.summaryNotes}</p>}
                  <DevelopmentStructuredDetails item={item} />
                </div>
              ) : (
                <span className="muted">—</span>
              )}
            </td>
            {writable && (
              <td data-label="Acciones">
                <button
                  type="button"
                  className="btn small-button"
                  disabled={invalidatingId !== null}
                  onClick={() =>
                    onInvalidate(
                      row,
                      item.assessmentId,
                      `evaluación de neurodesarrollo (${item.ageMonthsAtAssessment} m)`,
                    )
                  }
                >
                  {invalidatingId === item.assessmentId ? "Anulando..." : "Anular"}
                </button>
              </td>
            )}
          </tr>
        );
      })}
    </>
  );
}

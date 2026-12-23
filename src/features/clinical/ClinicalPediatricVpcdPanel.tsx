import { useEffect, useId, useMemo, useState } from "react";
import { CalendarCheck, CheckCircle, Plus } from "@phosphor-icons/react";
import Select from "../../components/primitives/Select";
import {
  buildVpcdSummaryNote,
  VPCD_CONTROL_CALENDAR,
  VPCD_MILESTONES_BY_STAGE,
} from "./pediatric-helpers";

interface Props {
  patientId: string;
  ageDays: number | null;
  onInsertSummary: (text: string) => void;
  onInsertStructured?: (payload: {
    summary: string;
    milestonesAchievedCodes: string[];
    milestonesPendingCodes: string[];
    executiveFunctionNotes: string | null;
  }) => void;
}

function defaultStageId(ageDays: number | null): string {
  if (ageDays === null || !Number.isFinite(ageDays) || ageDays < 0) return "0_27d";
  const found = VPCD_MILESTONES_BY_STAGE.find(
    (st) => ageDays >= st.minDays && ageDays <= st.maxDays,
  );
  if (found) return found.id;
  // AUD-43: show 6_9y as the latest structured VPCD stage (interactive milestones hidden above 10y).
  return "6_9y";
}

/** Calendario longitudinal VPCD (0–9 años) e hitos interactivos (solo inserción explícita). */
export default function ClinicalPediatricVpcdPanel({
  patientId,
  ageDays,
  onInsertSummary,
  onInsertStructured,
}: Props) {
  const idBase = useId();
  const [selectedStageId, setSelectedStageId] = useState<string>(() =>
    defaultStageId(ageDays),
  );
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [executiveNote, setExecutiveNote] = useState("");
  const [insertedNotice, setInsertedNotice] = useState<string | null>(null);

  useEffect(() => {
    setSelectedStageId(defaultStageId(ageDays));
    setCheckedIds([]);
    setPendingIds([]);
    setExecutiveNote("");
    setInsertedNotice(null);
  }, [patientId, ageDays]);

  const currentCalendarStep = useMemo(() => {
    if (ageDays === null || !Number.isFinite(ageDays) || ageDays < 0) return null;
    return (
      VPCD_CONTROL_CALENDAR.find(
        (step) => ageDays >= step.minDays && ageDays <= step.maxDays,
      ) ?? null
    );
  }, [ageDays]);

  const activeStage = useMemo(
    () =>
      VPCD_MILESTONES_BY_STAGE.find((st) => st.id === selectedStageId) ??
      VPCD_MILESTONES_BY_STAGE[0],
    [selectedStageId],
  );

  function toggleMilestone(milestoneId: string) {
    setInsertedNotice(null);
    setPendingIds((prev) => prev.filter((id) => id !== milestoneId));
    setCheckedIds((prev) =>
      prev.includes(milestoneId)
        ? prev.filter((id) => id !== milestoneId)
        : [...prev, milestoneId],
    );
  }

  function togglePendingMilestone(milestoneId: string) {
    setInsertedNotice(null);
    setCheckedIds((prev) => prev.filter((id) => id !== milestoneId));
    setPendingIds((prev) =>
      prev.includes(milestoneId)
        ? prev.filter((id) => id !== milestoneId)
        : [...prev, milestoneId],
    );
  }

  function handleInsert() {
    const labels = activeStage.milestones
      .filter((m) => checkedIds.includes(m.id))
      .map((m) => m.label);
    const pendingLabels = activeStage.milestones
      .filter((m) => pendingIds.includes(m.id))
      .map((m) => m.label);
    const baseNote = buildVpcdSummaryNote(
      activeStage.label,
      labels,
      activeStage.id === "6_9y" ? executiveNote : "",
    );
    const note = [
      baseNote,
      pendingLabels.length > 0 ? `Hitos pendientes: ${pendingLabels.join("; ")}.` : "",
    ]
      .filter(Boolean)
      .join(" ");
    if (!note) return;
    if (onInsertStructured) {
      onInsertStructured({
        summary: note,
        milestonesAchievedCodes: checkedIds,
        milestonesPendingCodes: pendingIds,
        executiveFunctionNotes: activeStage.id === "6_9y" ? executiveNote.trim() || null : null,
      });
    } else {
      onInsertSummary(note);
    }
    setCheckedIds([]);
    setPendingIds([]);
    setExecutiveNote("");
    setInsertedNotice("Resumen VPCD insertado en el formulario de evaluación.");
  }

  const canInsert =
    checkedIds.length > 0 ||
    pendingIds.length > 0 ||
    (activeStage.id === "6_9y" && executiveNote.trim().length > 0);
  const showInteractiveMilestones =
    ageDays === null || !Number.isFinite(ageDays) || ageDays <= 3651;

  return (
    <div className="od-stack">
      {currentCalendarStep && (
        <div className="vpcd-current-stage">
          <span className="badge" data-tone="amber">
            <CheckCircle size={14} aria-hidden="true" />
            Etapa actual · {currentCalendarStep.label}
          </span>
          <span className="small">{currentCalendarStep.focus}</span>
        </div>
      )}
      <details className="cd-disclosure">
        <summary>
          <span className="cd-disclosure-label">
            <CalendarCheck size={14} aria-hidden="true" />
            Calendario VPCD e hitos interactivos (0–9 años)
          </span>
        </summary>
        <div className="od-stack">
        <div
          className="pediatric-table-wrap"
          tabIndex={0}
          role="region"
          aria-label="Calendario longitudinal de controles Niño Sano (0–9 años)"
        >
          <table className="measurement-table data-table--cards">
            <caption className="sr-only">
              Calendario VPCD Venezuela de controles de Niño Sano entre 0 y 9 años
            </caption>
            <thead>
              <tr>
                <th scope="col">Control</th>
                <th scope="col">Estado</th>
                <th scope="col">Enfoque principal</th>
              </tr>
            </thead>
            <tbody>
              {VPCD_CONTROL_CALENDAR.map((step) => {
                const isCurrent = currentCalendarStep?.id === step.id;
                const isPast =
                  ageDays !== null && Number.isFinite(ageDays) && ageDays > step.maxDays;
                return (
                  <tr key={step.id}>
                    <th scope="row" className="tabular-nums">
                      {step.label}
                    </th>
                    <td data-label="Estado">
                      {isCurrent ? (
                        <span className="badge" data-tone="amber">
                          <CheckCircle size={14} aria-hidden="true" />
                          Etapa actual
                        </span>
                      ) : isPast ? (
                        <span className="badge" data-tone="neutral">
                          Etapa previa
                        </span>
                      ) : (
                        <span className="muted">Próxima</span>
                      )}
                    </td>
                    <td data-label="Enfoque principal">{step.focus}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {insertedNotice && (
          <p className="notice small" role="status" aria-live="polite">
            <CheckCircle size={14} aria-hidden="true" />
            <span>{insertedNotice}</span>
          </p>
        )}

        {showInteractiveMilestones ? (
        <fieldset className="specialty-modules-group">
          <legend>Hitos interactivos por etapa (sin pre-llenado automático)</legend>
          <div className="field">
            <label htmlFor={`${idBase}-stage`}>Etapa de hitos</label>
            <Select
              id={`${idBase}-stage`}
              value={selectedStageId}
              onChange={(e) => {
                setSelectedStageId(e.target.value);
                setCheckedIds([]);
                setPendingIds([]);
                setInsertedNotice(null);
              }}
            >
              {VPCD_MILESTONES_BY_STAGE.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="od-stack">
            {activeStage.milestones.map((m) => (
              <div key={m.id} className="group">
                <label className="checkbox-field">
                  <input
                    type="checkbox"
                    checked={checkedIds.includes(m.id)}
                    onChange={() => toggleMilestone(m.id)}
                  />
                  <span>{m.label}</span>
                </label>
                <label className="checkbox-field small muted">
                  <input
                    type="checkbox"
                    checked={pendingIds.includes(m.id)}
                    onChange={() => togglePendingMilestone(m.id)}
                  />
                  <span>Pendiente</span>
                </label>
              </div>
            ))}
          </div>

          {activeStage.id === "6_9y" && (
            <div className="field">
              <label htmlFor={`${idBase}-exec`}>
                Notas de funciones ejecutivas y rendimiento escolar (6–9 años)
              </label>
              <textarea
                id={`${idBase}-exec`}
                rows={2}
                maxLength={600}
                value={executiveNote}
                onChange={(e) => setExecutiveNote(e.target.value)}
                placeholder="Ej. Atención sostenida en aula, comprensión lectora, planificación de tareas y autorregulación."
              />
            </div>
          )}

          <div>
            <button
              type="button"
              className="btn small-button"
              disabled={!canInsert}
              onClick={handleInsert}
            >
              <Plus size={14} aria-hidden="true" />
              Insertar resumen VPCD en notas
            </button>
          </div>
        </fieldset>
        ) : (
          <p className="muted small">
            Los hitos VPCD interactivos cubren de 0 a 9 años. Para pacientes mayores utilice la
            evaluación clínica general o el módulo de Medicina del Adolescente.
          </p>
        )}
      </div>
    </details>
    </div>
  );
}

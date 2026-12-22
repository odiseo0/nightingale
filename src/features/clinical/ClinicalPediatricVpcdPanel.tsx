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
}

function defaultStageId(ageDays: number | null): string {
  if (ageDays === null || !Number.isFinite(ageDays) || ageDays < 0) return "0_28d";
  const found = VPCD_MILESTONES_BY_STAGE.find(
    (st) => ageDays >= st.minDays && ageDays <= st.maxDays,
  );
  return found?.id ?? (ageDays > 3650 ? "6_9y" : "0_28d");
}

/** Calendario longitudinal VPCD (0–9 años) e hitos interactivos (solo inserción explícita). */
export default function ClinicalPediatricVpcdPanel({
  patientId,
  ageDays,
  onInsertSummary,
}: Props) {
  const idBase = useId();
  const [selectedStageId, setSelectedStageId] = useState<string>(() =>
    defaultStageId(ageDays),
  );
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [executiveNote, setExecutiveNote] = useState("");

  useEffect(() => {
    setSelectedStageId(defaultStageId(ageDays));
    setCheckedIds([]);
    setExecutiveNote("");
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
    setCheckedIds((prev) =>
      prev.includes(milestoneId)
        ? prev.filter((id) => id !== milestoneId)
        : [...prev, milestoneId],
    );
  }

  function handleInsert() {
    const labels = activeStage.milestones
      .filter((m) => checkedIds.includes(m.id))
      .map((m) => m.label);
    const note = buildVpcdSummaryNote(
      activeStage.label,
      labels,
      activeStage.id === "6_9y" ? executiveNote : "",
    );
    if (!note) return;
    onInsertSummary(note);
  }

  const canInsert =
    checkedIds.length > 0 ||
    (activeStage.id === "6_9y" && executiveNote.trim().length > 0);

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
              <label key={m.id} className="checkbox-field">
                <input
                  type="checkbox"
                  checked={checkedIds.includes(m.id)}
                  onChange={() => toggleMilestone(m.id)}
                />
                <span>{m.label}</span>
              </label>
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
      </div>
    </details>
    </div>
  );
}

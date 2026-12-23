import { FormEvent, useEffect, useId, useRef, useState } from "react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import {
  addCarePlanGoal,
  evaluateCarePlanGoal,
  updateCarePlanGoal,
  visibleClinical,
  type CarePlanGoalKind,
  type CarePlanGoalState,
  type EntityView,
  type GoalEvaluationStatus,
  type MeasurementState,
} from "../../shared/api/clinical";
import {
  CARE_GOAL_EVALUATION_LABELS,
  CARE_GOAL_KIND_LABELS,
} from "./care-helpers";
import { clinicalErrorMessage } from "./presentation";
import { baseOfClinical, isValidClinicalDate } from "./record-helpers";
import { MEASUREMENT_DEFINITIONS } from "./visit-helpers";

export function CareGoalEditorModal({
  open,
  planId,
  patientId,
  zone = "UTC",
  planTitle,
  editingRow,
  onClose,
  onSaved,
}: {
  open: boolean;
  planId: string;
  patientId: string;
  zone?: string;
  planTitle: string;
  editingRow: EntityView<CarePlanGoalState> | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const current = editingRow ? visibleClinical(editingRow) : null;
  const isEditing = Boolean(current);
  const formId = useId();
  const [description, setDescription] = useState("");
  const [goalKind, setGoalKind] = useState<CarePlanGoalKind>("narrative");
  const [measurementKind, setMeasurementKind] = useState<MeasurementState["kind"] | "">("");
  const [targetValue, setTargetValue] = useState("");
  const [unit, setUnit] = useState("");
  const [expectedResult, setExpectedResult] = useState("");
  const [referenceDescription, setReferenceDescription] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (current) {
      setDescription(current.description);
      setGoalKind(current.goalKind);
      setMeasurementKind(current.measurementKind ?? "");
      setTargetValue(current.targetValue !== null && current.targetValue !== undefined ? String(current.targetValue) : "");
      setUnit(current.unit ?? "");
      setExpectedResult(current.expectedResult ?? "");
      setReferenceDescription(current.referenceDescription ?? "");
      setDueDate(current.dueDate ?? "");
    } else {
      setDescription("");
      setGoalKind("narrative");
      setMeasurementKind("");
      setTargetValue("");
      setUnit("");
      setExpectedResult("");
      setReferenceDescription("");
      setDueDate("");
    }
  }, [open, current]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;
    const cleanDesc = description.trim();
    if (!cleanDesc) {
      setError("Escribe el objetivo.");
      return;
    }
    const cleanDue = dueDate.trim();
    if (cleanDue && !isValidClinicalDate(cleanDue)) {
      setError("Escribe un plazo válido (AAAA, AAAA-MM o AAAA-MM-DD).");
      return;
    }
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const cleanTarget = targetValue.trim();
      const parsedTarget =
        cleanTarget === "" ? null : Number.isFinite(Number(cleanTarget)) ? Number(cleanTarget) : cleanTarget;
      if (current && editingRow) {
        const base = baseOfClinical(editingRow);
        if (!base) throw new Error("No se encontró la versión base del objetivo.");
        const patch: Record<string, unknown> = {};
        if (cleanDesc !== current.description) patch.description = cleanDesc;
        if (goalKind !== current.goalKind) patch.goalKind = goalKind;
        if ((measurementKind || null) !== (current.measurementKind ?? null)) {
          patch.measurementKind = measurementKind || null;
        }
        if (parsedTarget !== (current.targetValue ?? null)) patch.targetValue = parsedTarget;
        if ((unit.trim() || null) !== (current.unit ?? null)) patch.unit = unit.trim() || null;
        if ((expectedResult.trim() || null) !== (current.expectedResult ?? null)) {
          patch.expectedResult = expectedResult.trim() || null;
        }
        if ((referenceDescription.trim() || null) !== (current.referenceDescription ?? null)) {
          patch.referenceDescription = referenceDescription.trim() || null;
        }
        if ((cleanDue || null) !== (current.dueDate ?? null)) patch.dueDate = cleanDue || null;
        if (Object.keys(patch).length > 0) {
          await updateCarePlanGoal(current.goalId, base, patch);
        }
      } else {
        await addCarePlanGoal({
          planId,
          patientId,
          description: cleanDesc,
          goalKind,
          measurementKind: measurementKind || null,
          targetValue: parsedTarget,
          unit: unit.trim() || null,
          expectedResult: expectedResult.trim() || null,
          referenceDescription: referenceDescription.trim() || null,
          dueDate: cleanDue || null,
        });
      }
      onClose();
      await onSaved();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      title={isEditing ? "Editar objetivo" : "Añadir objetivo"}
    >
      <form className="fields" onSubmit={(e) => void handleSubmit(e)}>
        <p className="small muted">{planTitle}</p>
        <label className="field">
          <span>Nombre del objetivo</span>
          <input
            type="text"
            maxLength={180}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            required
          />
        </label>
        <label className="field">
          <span>Tipo de objetivo</span>
          <Select
            value={goalKind}
            onChange={(e) => setGoalKind(e.target.value as CarePlanGoalKind)}
          >
            {(Object.entries(CARE_GOAL_KIND_LABELS) as [CarePlanGoalKind, string][]).map(
              ([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ),
            )}
          </Select>
        </label>
        {goalKind === "measurable" && (
          <div className="field-pair">
            <label className="field">
              <span>
                Medición asociada <small>(opcional)</small>
              </span>
              <Select
                value={measurementKind}
                onChange={(e) => {
                  const next = e.target.value as MeasurementState["kind"] | "";
                  setMeasurementKind(next);
                  if (next && !unit) {
                    setUnit(MEASUREMENT_DEFINITIONS[next].displayUnit);
                  }
                }}
              >
                <option value="">Sin medición</option>
                {(Object.entries(MEASUREMENT_DEFINITIONS) as [MeasurementState["kind"], { label: string }][]).map(
                  ([k, def]) => (
                    <option key={k} value={k}>
                      {def.label}
                    </option>
                  ),
                )}
              </Select>
            </label>
            <label className="field">
              <span>
                Valor objetivo <small>(opcional)</small>
              </span>
              <input
                type="text"
                maxLength={40}
                value={targetValue}
                onChange={(e) => setTargetValue(e.target.value)}
              />
            </label>
          </div>
        )}
        <label className="field">
          <span>
            Resultado esperado <small>(opcional)</small>
          </span>
          <textarea
            rows={2}
            maxLength={1000}
            value={expectedResult}
            onChange={(e) => setExpectedResult(e.target.value)}
          />
        </label>
        <div className="field-pair">
          <label className="field">
            <span>
              Unidad <small>(opcional)</small>
            </span>
            <input
              type="text"
              maxLength={40}
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
            />
          </label>
          <div className="field">
            <label htmlFor={`${formId}-goal-due`}>
              Plazo <small>(opcional)</small>
            </label>
            <DatePicker
              id={`${formId}-goal-due`}
              timeZone={zone}
              value={dueDate}
              onChange={setDueDate}
            />
          </div>
        </div>
        <label className="field">
          <span>
            Referencia <small>(opcional)</small>
          </span>
          <input
            type="text"
            maxLength={180}
            value={referenceDescription}
            onChange={(e) => setReferenceDescription(e.target.value)}
          />
        </label>
        {error && (
          <p className="field-error small" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="btn" disabled={saving} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? "Guardando…" : "Guardar objetivo"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function CareGoalEvaluateModal({
  open,
  planTitle,
  goalRow,
  onClose,
  onSaved,
}: {
  open: boolean;
  planTitle: string;
  goalRow: EntityView<CarePlanGoalState> | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const goal = goalRow ? visibleClinical(goalRow) : null;
  const [status, setStatus] = useState<GoalEvaluationStatus | "">("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    if (open && goal) {
      setStatus(goal.evaluationStatus);
      setNote(goal.evaluationNote ?? "");
      setError(null);
    }
  }, [open, goal]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!goalRow || !goal || !status || busyRef.current) return;
    const base = baseOfClinical(goalRow);
    if (!base) return;
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await evaluateCarePlanGoal(goal.goalId, base, status, note.trim() || null);
      onClose();
      await onSaved();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      title="Evaluar objetivo"
    >
      <form className="fields" onSubmit={(e) => void handleSubmit(e)}>
        <p className="small muted">{planTitle}</p>
        {goal && (
          <p>
            <strong>{goal.description}</strong>
          </p>
        )}
        <label className="field">
          <span>Evaluación</span>
          <Select
            value={status}
            onChange={(e) => setStatus(e.target.value as GoalEvaluationStatus | "")}
            required
          >
            <option value="">Selecciona el resultado</option>
            {(Object.entries(CARE_GOAL_EVALUATION_LABELS) as [GoalEvaluationStatus, string][]).map(
              ([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ),
            )}
          </Select>
        </label>
        <label className="field">
          <span>
            Nota de evaluación <small>(opcional)</small>
          </span>
          <textarea
            rows={3}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {error && (
          <p className="field-error small" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="btn" disabled={saving} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? "Guardando…" : "Guardar evaluación"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

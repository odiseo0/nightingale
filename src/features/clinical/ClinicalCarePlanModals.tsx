import { FormEvent, useEffect, useRef, useState } from "react";
import Modal from "../../components/primitives/Modal";
import {
  addCarePlanAction,
  addCarePlanGoal,
  addCarePlanReview,
  completeCarePlanAction,
  createCarePlan,
  evaluateCarePlanGoal,
  invalidateCarePlan,
  invalidateCarePlanAction,
  invalidateCarePlanGoal,
  invalidateCarePlanReview,
  updateCarePlan,
  updateCarePlanAction,
  updateCarePlanGoal,
  visibleClinical,
  type CarePlanActionState,
  type CarePlanGoalKind,
  type CarePlanGoalState,
  type CarePlanReviewState,
  type CarePlanState,
  type CarePlanStatus,
  type ConditionState,
  type EncounterState,
  type EntityView,
  type GoalEvaluationStatus,
  type MeasurementState,
} from "../../shared/api/clinical";
import {
  CARE_GOAL_EVALUATION_LABELS,
  CARE_GOAL_KIND_LABELS,
  CARE_PLAN_STATUS_LABELS,
} from "./care-helpers";
import { clinicalErrorMessage } from "./presentation";
import {
  baseOfClinical,
  formatClinicalKnownDate,
  isValidClinicalDate,
} from "./record-helpers";
import { MEASUREMENT_DEFINITIONS } from "./visit-helpers";

export type CareInvalidateTarget =
  | { kind: "plan"; row: EntityView<CarePlanState>; title: string }
  | { kind: "goal"; row: EntityView<CarePlanGoalState>; title: string }
  | { kind: "action"; row: EntityView<CarePlanActionState>; title: string }
  | { kind: "review"; row: EntityView<CarePlanReviewState>; title: string };

interface PlanModalProps {
  open: boolean;
  patientId: string;
  patientName: string;
  zone: string;
  encounters: EntityView<EncounterState>[];
  conditions: EntityView<ConditionState>[];
  canReadEncounters: boolean;
  canReadConditions: boolean;
  editingRow: EntityView<CarePlanState> | null;
  onClose: () => void;
  onSaved: (planId?: string) => Promise<void>;
}

export function CarePlanEditorModal({
  open,
  patientId,
  patientName,
  zone,
  encounters,
  conditions,
  canReadEncounters,
  canReadConditions,
  editingRow,
  onClose,
  onSaved,
}: PlanModalProps) {
  const current = editingRow ? visibleClinical(editingRow) : null;
  const isEditing = Boolean(current);
  const [title, setTitle] = useState("");
  const [purpose, setPurpose] = useState("");
  const [startDate, setStartDate] = useState("");
  const [expectedEndDate, setExpectedEndDate] = useState("");
  const [encounterId, setEncounterId] = useState("");
  const [conditionId, setConditionId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  const validEncounters = encounters
    .map((r) => visibleClinical(r))
    .filter((e): e is EncounterState => e !== null && e.recordStatus !== "entered-in-error");
  const validConditions = conditions
    .map((r) => visibleClinical(r))
    .filter(
      (c): c is ConditionState =>
        c !== null && c.verificationStatus !== "entered-in-error",
    );

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (current) {
      setTitle(current.title);
      setPurpose(current.purpose ?? "");
      setStartDate(current.startDate ?? "");
      setExpectedEndDate(current.expectedEndDate ?? "");
      setEncounterId(current.encounterId ?? "");
      setConditionId(current.conditionId ?? "");
    } else {
      setTitle("");
      setPurpose("");
      setStartDate(new Date().toISOString().slice(0, 10));
      setExpectedEndDate("");
      setEncounterId("");
      setConditionId("");
    }
  }, [open, current]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError("Escribe el nombre del plan.");
      return;
    }
    const cleanStart = startDate.trim();
    if (cleanStart && !isValidClinicalDate(cleanStart)) {
      setError("Indica una fecha de inicio válida (AAAA, AAAA-MM o AAAA-MM-DD).");
      return;
    }
    const cleanEnd = expectedEndDate.trim();
    if (cleanEnd && !isValidClinicalDate(cleanEnd)) {
      setError("Indica una fecha prevista de fin válida.");
      return;
    }
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      if (current && editingRow) {
        const base = baseOfClinical(editingRow);
        if (!base) throw new Error("No se encontró la versión base del plan.");
        const patch: Record<string, unknown> = {};
        if (cleanTitle !== current.title) patch.title = cleanTitle;
        const cleanPurpose = purpose.trim() || null;
        if (cleanPurpose !== (current.purpose ?? null)) patch.purpose = cleanPurpose;
        if ((cleanStart || null) !== (current.startDate ?? null)) {
          patch.startDate = cleanStart || null;
        }
        if ((cleanEnd || null) !== (current.expectedEndDate ?? null)) {
          patch.expectedEndDate = cleanEnd || null;
        }
        if (Object.keys(patch).length > 0) {
          await updateCarePlan(current.planId, base, patch);
        }
        onClose();
        await onSaved(current.planId);
      } else {
        await createCarePlan({
          patientId,
          title: cleanTitle,
          encounterId: encounterId || null,
          conditionId: conditionId || null,
          purpose: purpose.trim() || null,
          startDate: cleanStart || null,
          expectedEndDate: cleanEnd || null,
          capturedAtLocal: new Date().toISOString(),
        });
        onClose();
        await onSaved();
      }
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
      title={isEditing ? "Editar plan de cuidados" : "Nuevo plan de cuidados"}
    >
      <form className="fields" onSubmit={(e) => void handleSubmit(e)}>
        <p className="small muted">{patientName}</p>
        <label className="field">
          <span>Nombre</span>
          <input
            type="text"
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </label>
        <label className="field">
          <span>
            Propósito <small>(opcional)</small>
          </span>
          <textarea
            rows={3}
            maxLength={1500}
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
          />
        </label>
        <div className="field-pair">
          <label className="field">
            <span>
              Inicio <small>(opcional)</small>
            </span>
            <input
              type="text"
              maxLength={10}
              placeholder="AAAA-MM-DD"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </label>
          <label className="field">
            <span>
              Fin previsto <small>(opcional)</small>
            </span>
            <input
              type="text"
              maxLength={10}
              placeholder="AAAA-MM-DD"
              value={expectedEndDate}
              onChange={(e) => setExpectedEndDate(e.target.value)}
            />
          </label>
        </div>
        {!isEditing && canReadEncounters && validEncounters.length > 0 && (
          <label className="field">
            <span>
              Atención vinculada <small>(opcional)</small>
            </span>
            <select value={encounterId} onChange={(e) => setEncounterId(e.target.value)}>
              <option value="">Sin atención vinculada</option>
              {validEncounters.map((enc) => (
                <option key={enc.encounterId} value={enc.encounterId}>
                  {formatClinicalKnownDate(enc.occurredAt, zone)} · {enc.reason || "Atención"}
                </option>
              ))}
            </select>
          </label>
        )}
        {!isEditing && canReadConditions && validConditions.length > 0 && (
          <label className="field">
            <span>
              Condición vinculada <small>(opcional)</small>
            </span>
            <select value={conditionId} onChange={(e) => setConditionId(e.target.value)}>
              <option value="">Sin condición vinculada</option>
              {validConditions.map((c) => (
                <option key={c.conditionId} value={c.conditionId}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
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
            {saving ? "Guardando…" : isEditing ? "Guardar cambios" : "Crear plan"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function CarePlanStatusModal({
  open,
  planRow,
  onClose,
  onSaved,
}: {
  open: boolean;
  planRow: EntityView<CarePlanState> | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const plan = planRow ? visibleClinical(planRow) : null;
  const [planStatus, setPlanStatus] = useState<CarePlanStatus | "">("");
  const [statusReason, setStatusReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    if (open) {
      setPlanStatus("");
      setStatusReason("");
      setError(null);
    }
  }, [open]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!planRow || !plan || busyRef.current) return;
    if (!planStatus || planStatus === plan.planStatus) {
      setError("Elige un estado distinto al actual.");
      return;
    }
    const cleanReason = statusReason.trim();
    if (!cleanReason) {
      setError("Escribe el motivo del cambio.");
      return;
    }
    const base = baseOfClinical(planRow);
    if (!base) return;
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await updateCarePlan(plan.planId, base, {
        planStatus,
        statusReason: cleanReason,
      });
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
      title="Cambiar estado del plan"
    >
      <form className="fields" onSubmit={(e) => void handleSubmit(e)}>
        {plan && <p className="small muted">{plan.title}</p>}
        <label className="field">
          <span>Nuevo estado</span>
          <select
            value={planStatus}
            onChange={(e) => setPlanStatus(e.target.value as CarePlanStatus | "")}
            required
          >
            <option value="">Selecciona el estado</option>
            {(Object.entries(CARE_PLAN_STATUS_LABELS) as [CarePlanStatus, string][])
              .filter(([k]) => k !== plan?.planStatus)
              .map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
          </select>
        </label>
        <p className="small muted">
          Cerrar o cancelar el plan fija su estado y conserva las acciones y revisiones para consulta.
        </p>
        <label className="field">
          <span>Motivo del cambio</span>
          <textarea
            rows={3}
            maxLength={500}
            value={statusReason}
            onChange={(e) => setStatusReason(e.target.value)}
            required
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
            {saving ? "Guardando…" : "Confirmar estado"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function CareGoalEditorModal({
  open,
  planId,
  patientId,
  planTitle,
  editingRow,
  onClose,
  onSaved,
}: {
  open: boolean;
  planId: string;
  patientId: string;
  planTitle: string;
  editingRow: EntityView<CarePlanGoalState> | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const current = editingRow ? visibleClinical(editingRow) : null;
  const isEditing = Boolean(current);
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
          <select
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
          </select>
        </label>
        {goalKind === "measurable" && (
          <div className="field-pair">
            <label className="field">
              <span>
                Medición asociada <small>(opcional)</small>
              </span>
              <select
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
              </select>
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
          <label className="field">
            <span>
              Plazo <small>(opcional)</small>
            </span>
            <input
              type="text"
              maxLength={10}
              placeholder="AAAA-MM-DD"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </label>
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
          <select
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
          </select>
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

export function CareActionEditorModal({
  open,
  planId,
  patientId,
  planTitle,
  goals,
  editingRow,
  onClose,
  onSaved,
}: {
  open: boolean;
  planId: string;
  patientId: string;
  planTitle: string;
  goals: EntityView<CarePlanGoalState>[];
  editingRow: EntityView<CarePlanActionState> | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const current = editingRow ? visibleClinical(editingRow) : null;
  const isEditing = Boolean(current);
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [goalId, setGoalId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  const validGoals = goals
    .map((r) => visibleClinical(r))
    .filter((g): g is CarePlanGoalState => g !== null && g.recordStatus !== "entered-in-error");

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (current) {
      setDescription(current.description);
      setDueDate(current.dueDate ?? "");
      setGoalId(current.goalId ?? "");
    } else {
      setDescription("");
      setDueDate("");
      setGoalId("");
    }
  }, [open, current]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;
    const cleanDesc = description.trim();
    if (!cleanDesc) {
      setError("Describe la acción pendiente.");
      return;
    }
    const cleanDue = dueDate.trim();
    if (cleanDue && !isValidClinicalDate(cleanDue)) {
      setError("Indica una fecha válida (AAAA, AAAA-MM o AAAA-MM-DD).");
      return;
    }
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      if (current && editingRow) {
        const base = baseOfClinical(editingRow);
        if (!base) throw new Error("No se encontró la versión base de la acción.");
        const patch: Record<string, unknown> = {};
        if (cleanDesc !== current.description) patch.description = cleanDesc;
        if ((cleanDue || null) !== (current.dueDate ?? null)) patch.dueDate = cleanDue || null;
        if (Object.keys(patch).length > 0) {
          await updateCarePlanAction(current.actionId, base, patch);
        }
      } else {
        await addCarePlanAction({
          planId,
          patientId,
          description: cleanDesc,
          goalId: goalId || null,
          dueDate: cleanDue || null,
          responsibleUserId: null,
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
      title={isEditing ? "Editar acción" : "Añadir acción"}
    >
      <form className="fields" onSubmit={(e) => void handleSubmit(e)}>
        <p className="small muted">{planTitle}</p>
        <label className="field">
          <span>Acción</span>
          <input
            type="text"
            maxLength={180}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            required
          />
        </label>
        <label className="field">
          <span>
            Fecha prevista <small>(opcional)</small>
          </span>
          <input
            type="text"
            maxLength={10}
            placeholder="AAAA-MM-DD"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </label>
        {!isEditing && validGoals.length > 0 && (
          <label className="field">
            <span>
              Objetivo <small>(opcional)</small>
            </span>
            <select value={goalId} onChange={(e) => setGoalId(e.target.value)}>
              <option value="">Sin vincular</option>
              {validGoals.map((g) => (
                <option key={g.goalId} value={g.goalId}>
                  {g.description}
                </option>
              ))}
            </select>
          </label>
        )}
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
            {saving ? "Guardando…" : isEditing ? "Guardar cambios" : "Añadir acción"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function CareActionCompleteModal({
  open,
  actionRow,
  onClose,
  onCompleted,
}: {
  open: boolean;
  actionRow: EntityView<CarePlanActionState> | null;
  onClose: () => void;
  onCompleted: () => Promise<void>;
}) {
  const action = actionRow ? visibleClinical(actionRow) : null;
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (open) {
      setNote("");
      setError(null);
    }
  }, [open]);

  async function handleConfirm() {
    if (!actionRow || !action || busyRef.current) return;
    const base = baseOfClinical(actionRow);
    if (!base) return;
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await completeCarePlanAction(
        action.actionId,
        base,
        new Date().toISOString(),
        note.trim() || null,
      );
      onClose();
      await onCompleted();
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
      title="Completar acción"
      alert
      initialFocusRef={cancelBtnRef}
    >
      <div className="fields">
        {action && (
          <p className="care-text">
            <strong>{action.description}</strong>
          </p>
        )}
        <label className="field">
          <span>
            Nota de cierre <small>(opcional)</small>
          </span>
          <input
            type="text"
            maxLength={300}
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
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn"
            disabled={saving}
            onClick={onClose}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={saving}
            onClick={() => void handleConfirm()}
          >
            {saving ? "Guardando…" : "Confirmar acción completada"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function CareReviewModal({
  open,
  planId,
  patientId,
  planTitle,
  onClose,
  onSaved,
}: {
  open: boolean;
  planId: string;
  patientId: string;
  planTitle: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [summary, setSummary] = useState("");
  const [findings, setFindings] = useState("");
  const [nextReviewDate, setNextReviewDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    if (open) {
      setSummary("");
      setFindings("");
      setNextReviewDate("");
      setError(null);
    }
  }, [open]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;
    const cleanSummary = summary.trim();
    if (!cleanSummary) {
      setError("Escribe el resumen de la revisión.");
      return;
    }
    const cleanNext = nextReviewDate.trim();
    if (cleanNext && !isValidClinicalDate(cleanNext)) {
      setError("Indica una próxima fecha válida.");
      return;
    }
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await addCarePlanReview({
        planId,
        patientId,
        summary: cleanSummary,
        findings: findings.trim() || null,
        reviewedAt: new Date().toISOString(),
        nextReviewDate: cleanNext || null,
      });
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
      title="Registrar revisión"
    >
      <form className="fields" onSubmit={(e) => void handleSubmit(e)}>
        <p className="small muted">{planTitle}</p>
        <label className="field">
          <span>Resumen y acuerdos</span>
          <textarea
            rows={3}
            maxLength={1500}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            required
          />
        </label>
        <label className="field">
          <span>
            Hallazgos <small>(opcional)</small>
          </span>
          <textarea
            rows={2}
            maxLength={1000}
            value={findings}
            onChange={(e) => setFindings(e.target.value)}
          />
        </label>
        <label className="field">
          <span>
            Próxima revisión <small>(opcional)</small>
          </span>
          <input
            type="date"
            value={nextReviewDate}
            onChange={(e) => setNextReviewDate(e.target.value)}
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
            {saving ? "Guardando…" : "Guardar revisión"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function CareInvalidateModal({
  target,
  onClose,
  onInvalidated,
}: {
  target: CareInvalidateTarget | null;
  onClose: () => void;
  onInvalidated: (wasPlan: boolean) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (target) {
      setReason("");
      setError(null);
    }
  }, [target]);

  async function handleConfirm() {
    if (!target || busyRef.current) return;
    const base = baseOfClinical(target.row as EntityView<unknown>);
    const state = visibleClinical(target.row as EntityView<unknown>) as Record<string, unknown> | null;
    if (!base || !state) return;
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const cleanReason = reason.trim() || undefined;
      if (target.kind === "plan") {
        await invalidateCarePlan(String(state.planId), base, cleanReason);
      } else if (target.kind === "goal") {
        await invalidateCarePlanGoal(String(state.goalId), base, cleanReason);
      } else if (target.kind === "action") {
        await invalidateCarePlanAction(String(state.actionId), base, cleanReason);
      } else {
        await invalidateCarePlanReview(String(state.reviewId), base, cleanReason);
      }
      const wasPlan = target.kind === "plan";
      onClose();
      await onInvalidated(wasPlan);
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal
      open={target !== null}
      onClose={() => {
        if (!saving) onClose();
      }}
      title="¿Anular este registro por error?"
      alert
      initialFocusRef={cancelBtnRef}
    >
      <div className="fields">
        {target && (
          <p>
            <strong>{target.title}</strong>
          </p>
        )}
        <p className="muted">
          El registro quedará marcado como «Anulada por error» y no podrá volver a editarse.
        </p>
        <label className="field">
          <span>
            Motivo de anulación <small>(opcional)</small>
          </span>
          <input
            type="text"
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        {error && (
          <p className="field-error small" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn"
            disabled={saving}
            onClick={onClose}
          >
            Conservar registro
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={saving}
            onClick={() => void handleConfirm()}
          >
            {saving ? "Anulando…" : "Anular por error"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

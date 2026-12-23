import { FormEvent, useEffect, useId, useRef, useState } from "react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import {
  addCarePlanAction,
  addCarePlanReview,
  completeCarePlanAction,
  updateCarePlanAction,
  visibleClinical,
  type CarePlanActionState,
  type CarePlanGoalState,
  type EntityView,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";
import { baseOfClinical, isValidClinicalDate } from "./record-helpers";

export function CareActionEditorModal({
  open,
  planId,
  patientId,
  zone = "UTC",
  planTitle,
  goals,
  editingRow,
  onClose,
  onSaved,
}: {
  open: boolean;
  planId: string;
  patientId: string;
  zone?: string;
  planTitle: string;
  goals: EntityView<CarePlanGoalState>[];
  editingRow: EntityView<CarePlanActionState> | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const current = editingRow ? visibleClinical(editingRow) : null;
  const isEditing = Boolean(current);
  const formId = useId();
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
        <div className="field">
          <label htmlFor={`${formId}-action-due`}>
            Fecha prevista <small>(opcional)</small>
          </label>
          <DatePicker
            id={`${formId}-action-due`}
            timeZone={zone}
            value={dueDate}
            onChange={setDueDate}
          />
        </div>
        {!isEditing && validGoals.length > 0 && (
          <label className="field">
            <span>
              Objetivo <small>(opcional)</small>
            </span>
            <Select value={goalId} onChange={(e) => setGoalId(e.target.value)}>
              <option value="">Sin vincular</option>
              {validGoals.map((g) => (
                <option key={g.goalId} value={g.goalId}>
                  {g.description}
                </option>
              ))}
            </Select>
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
  const nextReviewId = useId();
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
        <div className="field">
          <label htmlFor={nextReviewId}>
            Próxima revisión <small>(opcional)</small>
          </label>
          <DatePicker
            id={nextReviewId}
            value={nextReviewDate}
            onChange={setNextReviewDate}
          />
        </div>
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

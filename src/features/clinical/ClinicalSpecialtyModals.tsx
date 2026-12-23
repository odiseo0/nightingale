import { FormEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import {
  captureSpecialtyRecord,
  invalidateSpecialtyRecord,
  updateSpecialtyRecord,
  visibleClinical,
  type EncounterState,
  type EntityView,
  type SpecialtyRecordState,
  type SpecialtyTemplateState,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";
import { baseOfClinical, formatClinicalKnownDate } from "./record-helpers";
import {
  sortTemplateFields,
  validateSpecialtyRecordValues,
} from "./specialty-helpers";
import Select from "../../components/primitives/Select";

interface EditorProps {
  open: boolean;
  patientId: string;
  patientName?: string;
  zone: string;
  encounters: EntityView<EncounterState>[];
  canReadEncounters: boolean;
  acceptedActiveTemplates: SpecialtyTemplateState[];
  resolveTemplate: (
    templateId: string,
    templateVersion: number,
  ) => SpecialtyTemplateState | null;
  editingRow: EntityView<SpecialtyRecordState> | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function SpecialtyRecordEditorModal({
  open,
  patientId,
  zone,
  encounters,
  canReadEncounters,
  acceptedActiveTemplates,
  resolveTemplate,
  editingRow,
  onClose,
  onSaved,
}: EditorProps) {
  const formId = useId();
  const current = editingRow ? visibleClinical(editingRow) : null;
  const isEditing = Boolean(current);

  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [encounterId, setEncounterId] = useState("");
  const [rawValues, setRawValues] = useState<Record<string, string>>({});
  const [correctionReason, setCorrectionReason] = useState("");
  const [invalidKey, setInvalidKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busyRef = useRef(false);

  const activeTemplate: SpecialtyTemplateState | null = useMemo(() => {
    if (current) {
      return resolveTemplate(current.templateId, current.templateVersion);
    }
    return (
      acceptedActiveTemplates.find((t) => t.templateId === selectedTemplateId) ??
      acceptedActiveTemplates[0] ??
      null
    );
  }, [current, resolveTemplate, acceptedActiveTemplates, selectedTemplateId]);

  const validEncounters = encounters
    .map((r) => visibleClinical(r))
    .filter((e): e is EncounterState => e !== null && e.recordStatus !== "entered-in-error" && !e.isAdolescentConfidential);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setInvalidKey(null);
    setCorrectionReason("");
    if (current) {
      setSelectedTemplateId(current.templateId);
      setEncounterId(current.encounterId ?? "");
      const initial: Record<string, string> = {};
      for (const v of current.values) {
        if (v.valueText !== null && v.valueText !== undefined) {
          initial[v.fieldKey] = v.valueText;
        } else if (v.valueNumber !== null && v.valueNumber !== undefined) {
          initial[v.fieldKey] = String(v.valueNumber);
        } else if (v.valueBoolean === true) {
          initial[v.fieldKey] = "true";
        } else if (v.valueBoolean === false) {
          initial[v.fieldKey] = "false";
        } else if (v.valueDate) {
          initial[v.fieldKey] = v.valueDate;
        }
      }
      setRawValues(initial);
    } else {
      setSelectedTemplateId(acceptedActiveTemplates[0]?.templateId ?? "");
      setEncounterId("");
      setRawValues({});
    }
  }, [open, current, acceptedActiveTemplates]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current || !activeTemplate) return;

    const validated = validateSpecialtyRecordValues(
      activeTemplate.fields,
      rawValues,
    );
    if (!validated.ok) {
      setInvalidKey(validated.fieldKey);
      setError(validated.message);
      document
        .getElementById(`${formId}-field-${validated.fieldKey}`)
        ?.focus();
      return;
    }

    busyRef.current = true;
    setSaving(true);
    setError(null);
    setInvalidKey(null);

    try {
      const nowIso = new Date().toISOString();
      if (isEditing && editingRow && current) {
        const base = baseOfClinical(editingRow);
        if (!base) {
          setError("Base de edición no disponible.");
          return;
        }
        const patch: Record<string, unknown> = {
          recordedAt: current.recordedAt || nowIso,
          values: validated.values,
        };
        if (correctionReason.trim()) {
          patch.correctionReason = correctionReason.trim();
        }
        await updateSpecialtyRecord(current.recordId, base, patch);
      } else {
        await captureSpecialtyRecord({
          templateId: activeTemplate.templateId,
          patientId,
          encounterId: encounterId || null,
          recordedAt: nowIso,
          values: validated.values,
        });
      }
      await onSaved();
      onClose();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  const orderedFields = activeTemplate
    ? sortTemplateFields(activeTemplate.fields)
    : [];

  return (
    <Modal
      open={open}
      title={
        isEditing
          ? "Editar registro de especialidad"
          : "Nuevo registro de especialidad"
      }
      onClose={onClose}
      maxWidth={620}
    >
      <form
        id={`${formId}-specialty`}
        className="clinical-editor-form"
        onSubmit={handleSubmit}
        noValidate
      >
        {error && (
          <p id={`${formId}-error`} className="notice" role="alert">
            {error}
          </p>
        )}

        {!isEditing && acceptedActiveTemplates.length > 1 && (
          <div className="field">
            <label htmlFor={`${formId}-template`}>Plantilla</label>
            <Select
              id={`${formId}-template`}
              value={activeTemplate?.templateId ?? ""}
              onChange={(e) => {
                setSelectedTemplateId(e.target.value);
                setRawValues({});
                setInvalidKey(null);
              }}
            >
              {acceptedActiveTemplates.map((tpl) => (
                <option key={tpl.templateId} value={tpl.templateId}>
                  {tpl.name} · Versión {tpl.version}
                </option>
              ))}
            </Select>
          </div>
        )}

        {activeTemplate ? (
          <p className="muted">
            {activeTemplate.name} · Versión {activeTemplate.version}
          </p>
        ) : (
          <p className="notice">
            La definición de esta versión de plantilla no está disponible localmente.
          </p>
        )}

        {!isEditing && canReadEncounters && validEncounters.length > 0 && (
          <div className="field">
            <label htmlFor={`${formId}-encounter`}>Consulta asociada (opcional)</label>
            <Select
              id={`${formId}-encounter`}
              value={encounterId}
              onChange={(e) => setEncounterId(e.target.value)}
            >
              <option value="">Sin consulta asociada</option>
              {validEncounters.map((enc) => (
                <option key={enc.encounterId} value={enc.encounterId}>
                  {formatClinicalKnownDate(enc.occurredAt, zone)} ·{" "}
                  {enc.reason || "Consulta"}
                </option>
              ))}
            </Select>
          </div>
        )}

        {orderedFields.map((field) => {
          const val = rawValues[field.fieldKey] ?? "";
          const isBad = invalidKey === field.fieldKey;
          const inputId = `${formId}-field-${field.fieldKey}`;

          if (field.fieldKind === "boolean") {
            return (
              <fieldset key={field.fieldKey} className="diagnostic-radio-group">
                <legend>
                  {field.label}
                  {field.required ? " *" : ""}
                </legend>
                <label className="diagnostic-radio-option" htmlFor={`${inputId}-yes`}>
                  <input
                    id={`${inputId}-yes`}
                    name={inputId}
                    type="radio"
                    checked={val === "true"}
                    onChange={() =>
                      setRawValues((prev) => ({ ...prev, [field.fieldKey]: "true" }))
                    }
                  />
                  <span>Sí</span>
                </label>
                <label className="diagnostic-radio-option" htmlFor={`${inputId}-no`}>
                  <input
                    id={`${inputId}-no`}
                    name={inputId}
                    type="radio"
                    checked={val === "false"}
                    onChange={() =>
                      setRawValues((prev) => ({ ...prev, [field.fieldKey]: "false" }))
                    }
                  />
                  <span>No</span>
                </label>
                {!field.required && val !== "" && (
                  <button
                    type="button"
                    className="btn small-button"
                    onClick={() =>
                      setRawValues((prev) => ({ ...prev, [field.fieldKey]: "" }))
                    }
                  >
                    Limpiar
                  </button>
                )}
              </fieldset>
            );
          }

          if (field.fieldKind === "date_partial") {
            return (
              <div key={field.fieldKey} className="field">
                <label htmlFor={inputId}>
                  {field.label}{" "}
                  {field.required ? (
                    <span aria-hidden="true">*</span>
                  ) : (
                    <span className="muted">(opcional)</span>
                  )}
                </label>
                <DatePicker
                  id={inputId}
                  timeZone={zone}
                  required={field.required}
                  aria-invalid={isBad}
                  aria-describedby={isBad ? `${formId}-error` : undefined}
                  value={val}
                  onChange={(next) => {
                    setRawValues((prev) => ({ ...prev, [field.fieldKey]: next }));
                    if (isBad) setInvalidKey(null);
                  }}
                />
              </div>
            );
          }

          return (
            <div key={field.fieldKey} className="field">
              <label htmlFor={inputId}>
                {field.label}{" "}
                {field.required ? (
                  <span aria-hidden="true">*</span>
                ) : (
                  <span className="muted">(opcional)</span>
                )}
              </label>
              <input
                id={inputId}
                type="text"
                inputMode={field.fieldKind === "number" ? "decimal" : undefined}
                required={field.required}
                aria-invalid={isBad}
                aria-describedby={isBad ? `${formId}-error` : undefined}
                value={val}
                placeholder={
                  field.fieldKind === "number" ? "Ej. 0 o 12.5" : undefined
                }
                onChange={(e) => {
                  const next = e.target.value;
                  setRawValues((prev) => ({ ...prev, [field.fieldKey]: next }));
                  if (isBad) setInvalidKey(null);
                }}
              />
            </div>
          );
        })}

        {isEditing && (
          <div className="field">
            <label htmlFor={`${formId}-reason`}>Motivo del ajuste (opcional)</label>
            <input
              id={`${formId}-reason`}
              type="text"
              value={correctionReason}
              onChange={(e) => setCorrectionReason(e.target.value)}
            />
          </div>
        )}

        <p className="muted">
          Guardar confirma persistencia local, no aceptación remota.
        </p>

        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button
            type="submit"
            className="btn btn--primary"
            disabled={saving || !activeTemplate}
          >
            {saving ? "Guardando..." : "Guardar registro"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface InvalidateProps {
  row: EntityView<SpecialtyRecordState> | null;
  patientName?: string;
  onClose: () => void;
  onInvalidated: () => Promise<void>;
}

export function SpecialtyRecordInvalidateModal({
  row,
  onClose,
  onInvalidated,
}: InvalidateProps) {
  const formId = useId();
  const [reason, setReason] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    if (!row) return;
    setReason("");
    setInvalid(false);
    setError(null);
  }, [row]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!row || busyRef.current) return;
    const state = visibleClinical(row);
    const base = baseOfClinical(row);
    if (!state || !base) return;

    const trimmed = reason.trim();
    if (!trimmed) {
      setInvalid(true);
      setError("Indique el motivo de anulación.");
      reasonRef.current?.focus();
      return;
    }

    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await invalidateSpecialtyRecord(state.recordId, base, trimmed);
      await onInvalidated();
      onClose();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal
      open={Boolean(row)}
      title="Anular registro de especialidad"
      onClose={onClose}
      alert
      maxWidth={520}
    >
      <form
        id={`${formId}-invalidate`}
        className="clinical-editor-form"
        onSubmit={handleSubmit}
        noValidate
      >
        {error && (
          <p id={`${formId}-error`} className="notice" role="alert">
            {error}
          </p>
        )}
        <div className="field">
          <label htmlFor={`${formId}-reason`}>
            Motivo de anulación <span aria-hidden="true">*</span>
          </label>
          <textarea
            ref={reasonRef}
            id={`${formId}-reason`}
            rows={3}
            required
            aria-invalid={invalid}
            aria-describedby={invalid ? `${formId}-error` : undefined}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (invalid) setInvalid(false);
            }}
          />
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--danger" disabled={saving}>
            {saving ? "Anulando..." : "Confirmar anulación"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

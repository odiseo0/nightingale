import { FormEvent, useEffect, useId, useRef, useState } from "react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import {
  declareMedication,
  invalidateDeclaredMedication,
  reviewDeclaredMedication,
  updateDeclaredMedication,
  visibleClinical,
  type DeclaredMedicationState,
  type EncounterState,
  type EntityView,
  type MedicationCategory,
  type MedicationSourceType,
} from "../../shared/api/clinical";
import {
  MEDICATION_CATEGORY_LABELS,
  MEDICATION_SOURCE_LABELS,
  validateMedicationDates,
} from "./care-helpers";
import { clinicalErrorMessage } from "./presentation";
import { baseOfClinical, formatClinicalKnownDate } from "./record-helpers";
import Select from "../../components/primitives/Select";
import ClinicalVademecumMedicationField from "./ClinicalVademecumMedicationField";
import type { VademecumAutofillFields } from "./vademecum-medication-helpers";

interface EditorProps {
  open: boolean;
  patientId: string;
  patientName?: string;
  identityLine?: string;
  birthDate?: string | null;
  zone: string;
  encounters: EntityView<EncounterState>[];
  canReadEncounters: boolean;
  editingRow: EntityView<DeclaredMedicationState> | null;
  onClose: () => void;
  onSaved: (medicationId?: string) => Promise<void>;
}

/** T25 · Modal de registro y edición de medicación declarada. */
export function DeclaredMedicationEditorModal({
  open,
  patientId,
  birthDate,
  zone,
  encounters,
  canReadEncounters,
  editingRow,
  onClose,
  onSaved,
}: EditorProps) {
  const current = editingRow ? visibleClinical(editingRow) : null;
  const isEditing = Boolean(current);
  const formId = useId();

  const [medicationName, setMedicationName] = useState("");
  const [sourceType, setSourceType] = useState<MedicationSourceType | "">("");
  const [medicationCategory, setMedicationCategory] = useState<MedicationCategory>("unknown");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [doseDescription, setDoseDescription] = useState("");
  const [frequencyDescription, setFrequencyDescription] = useState("");
  const [routeDescription, setRouteDescription] = useState("");
  const [prescriberName, setPrescriberName] = useState("");
  const [encounterId, setEncounterId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  const validEncounters = encounters
    .map((row) => visibleClinical(row))
    .filter(
      (enc): enc is EncounterState =>
        enc !== null &&
        enc.recordStatus !== "entered-in-error" &&
        !enc.isAdolescentConfidential,
    )
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (current) {
      setMedicationName(current.medicationName);
      setSourceType(current.sourceType);
      setMedicationCategory(current.medicationCategory ?? "unknown");
      setStartDate(current.startDate ?? "");
      setEndDate(current.endDate ?? "");
      setDoseDescription(current.doseDescription ?? "");
      setFrequencyDescription(current.frequencyDescription ?? "");
      setRouteDescription(current.routeDescription ?? "");
      setPrescriberName(current.prescriberName ?? "");
      setEncounterId(current.encounterId ?? "");
    } else {
      setMedicationName("");
      setSourceType("");
      setMedicationCategory("unknown");
      setStartDate("");
      setEndDate("");
      setDoseDescription("");
      setFrequencyDescription("");
      setRouteDescription("");
      setPrescriberName("");
      setEncounterId("");
    }
  }, [open, current]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;

    const cleanName = medicationName.trim();
    if (!cleanName) {
      setError("Escribe el nombre del medicamento.");
      return;
    }
    if (!sourceType) {
      setError("Selecciona la fuente.");
      return;
    }
    const dateCheck = validateMedicationDates(startDate, endDate);
    if (!dateCheck.ok) {
      setError(dateCheck.error);
      return;
    }

    busyRef.current = true;
    setSaving(true);
    setError(null);

    try {
      if (current && editingRow) {
        const base = baseOfClinical(editingRow);
        if (!base) throw new Error("No se encontró la versión base del registro.");
        const patch: Record<string, unknown> = {};
        if (cleanName !== current.medicationName) patch.medicationName = cleanName;
        if (sourceType !== current.sourceType) patch.sourceType = sourceType;
        if (medicationCategory !== (current.medicationCategory ?? "unknown")) {
          patch.medicationCategory = medicationCategory;
        }
        if (dateCheck.start !== (current.startDate ?? null)) patch.startDate = dateCheck.start;
        if (dateCheck.end !== (current.endDate ?? null)) patch.endDate = dateCheck.end;

        const cleanDose = doseDescription.trim() || null;
        if (cleanDose !== (current.doseDescription ?? null)) patch.doseDescription = cleanDose;
        const cleanFreq = frequencyDescription.trim() || null;
        if (cleanFreq !== (current.frequencyDescription ?? null)) {
          patch.frequencyDescription = cleanFreq;
        }
        const cleanRoute = routeDescription.trim() || null;
        if (cleanRoute !== (current.routeDescription ?? null)) {
          patch.routeDescription = cleanRoute;
        }
        const cleanPresc = prescriberName.trim() || null;
        if (cleanPresc !== (current.prescriberName ?? null)) patch.prescriberName = cleanPresc;

        if (Object.keys(patch).length > 0) {
          await updateDeclaredMedication(current.medicationId, base, patch);
        }
        onClose();
        await onSaved(current.medicationId);
      } else {
        await declareMedication({
          patientId,
          medicationName: cleanName,
          sourceType,
          medicationCategory,
          encounterId: encounterId || null,
          doseDescription: doseDescription.trim() || null,
          frequencyDescription: frequencyDescription.trim() || null,
          routeDescription: routeDescription.trim() || null,
          prescriberName: prescriberName.trim() || null,
          startDate: dateCheck.start,
          endDate: dateCheck.end,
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

  function handleApplyAutofill(
    fields: Partial<VademecumAutofillFields>,
    mode: "fill_empty" | "replace",
  ) {
    if (mode === "fill_empty") {
      if (fields.doseDescription && !doseDescription.trim()) {
        setDoseDescription(fields.doseDescription);
      }
      if (fields.frequencyDescription && !frequencyDescription.trim()) {
        setFrequencyDescription(fields.frequencyDescription);
      }
      if (fields.routeDescription && !routeDescription.trim()) {
        setRouteDescription(fields.routeDescription);
      }
      return;
    }

    if (fields.doseDescription !== undefined) {
      setDoseDescription(fields.doseDescription);
    }
    if (fields.frequencyDescription !== undefined) {
      setFrequencyDescription(fields.frequencyDescription);
    }
    if (fields.routeDescription !== undefined) {
      setRouteDescription(fields.routeDescription);
    }
  }

  const hasSecondaryDetails = Boolean(
    startDate || endDate || prescriberName || encounterId,
  );

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      maxWidth={640}
      title={isEditing ? "Editar medicamento declarado" : "Registrar medicamento declarado"}
    >
      <form className="fields" onSubmit={(e) => void handleSubmit(e)}>
        <ClinicalVademecumMedicationField
          key={`${open ? "open" : "closed"}-${current?.medicationId ?? "new"}`}
          inputId={`${formId}-med-name`}
          value={medicationName}
          birthDate={birthDate}
          disabled={saving}
          onValueChange={setMedicationName}
          onApplyAutofill={handleApplyAutofill}
        />

        <div className="medication-dosage-grid">
          <label className="field">
            <span>Dosis</span>
            <input
              type="text"
              maxLength={180}
              placeholder="Ej. 500 mg"
              value={doseDescription}
              onChange={(e) => setDoseDescription(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Frecuencia</span>
            <input
              type="text"
              maxLength={180}
              placeholder="Ej. Cada 8 horas"
              value={frequencyDescription}
              onChange={(e) => setFrequencyDescription(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Vía</span>
            <input
              type="text"
              maxLength={180}
              placeholder="Ej. Oral"
              value={routeDescription}
              onChange={(e) => setRouteDescription(e.target.value)}
            />
          </label>
        </div>

        <div className="field-pair">
          <label className="field">
            <span>Fuente de la información</span>
            <Select
              value={sourceType}
              onChange={(e) => setSourceType(e.target.value as MedicationSourceType | "")}
              required
            >
              <option value="">Selecciona la fuente</option>
              {(Object.entries(MEDICATION_SOURCE_LABELS) as [MedicationSourceType, string][]).map(
                ([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ),
              )}
            </Select>
          </label>

          <label className="field">
            <span>Categoría</span>
            <Select
              value={medicationCategory}
              onChange={(e) => setMedicationCategory(e.target.value as MedicationCategory)}
            >
              {(Object.entries(MEDICATION_CATEGORY_LABELS) as [MedicationCategory, string][]).map(
                ([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ),
              )}
            </Select>
          </label>
        </div>

        <details className="medication-form-details" open={hasSecondaryDetails}>
          <summary>
            Fechas y datos adicionales <small>(opcional)</small>
          </summary>
          <div className="fields">
            <div className="field-pair">
              <div className="field">
                <label htmlFor={`${formId}-med-start`}>Inicio conocido</label>
                <DatePicker
                  id={`${formId}-med-start`}
                  timeZone={zone}
                  value={startDate}
                  onChange={setStartDate}
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-med-end`}>Fin conocido</label>
                <DatePicker
                  id={`${formId}-med-end`}
                  timeZone={zone}
                  value={endDate}
                  onChange={setEndDate}
                />
              </div>
            </div>
            <label className="field">
              <span>Prescriptor informado</span>
              <input
                type="text"
                maxLength={180}
                value={prescriberName}
                onChange={(e) => setPrescriberName(e.target.value)}
              />
            </label>
            {!isEditing && canReadEncounters && validEncounters.length > 0 && (
              <label className="field">
                <span>Atención vinculada</span>
                <Select
                  value={encounterId}
                  onChange={(e) => setEncounterId(e.target.value)}
                >
                  <option value="">Sin atención vinculada</option>
                  {validEncounters.map((enc) => (
                    <option key={enc.encounterId} value={enc.encounterId}>
                      {formatClinicalKnownDate(enc.occurredAt, zone)} ·{" "}
                      {enc.reason || "Atención clínica"}
                    </option>
                  ))}
                </Select>
              </label>
            )}
          </div>
        </details>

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
            {saving ? "Guardando…" : isEditing ? "Guardar cambios" : "Guardar medicamento"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface ReviewProps {
  open: boolean;
  row: EntityView<DeclaredMedicationState> | null;
  onClose: () => void;
  onReviewed: () => Promise<void>;
}

export function DeclaredMedicationReviewModal({
  open,
  row,
  onClose,
  onReviewed,
}: ReviewProps) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const state = row ? visibleClinical(row) : null;

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  async function handleConfirm() {
    if (!row || !state || busyRef.current) return;
    const base = baseOfClinical(row);
    if (!base) return;
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await reviewDeclaredMedication(state.medicationId, base);
      onClose();
      await onReviewed();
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
      title="Confirmar revisión"
      alert
      initialFocusRef={cancelBtnRef}
    >
      <div className="fields">
        {state && (
          <>
            <p>
              <strong>{state.medicationName}</strong>
            </p>
            <p className="small muted">
              Fuente: {MEDICATION_SOURCE_LABELS[state.sourceType] ?? "Sin indicar"}
            </p>
          </>
        )}
        <p>Confirma que revisaste la información declarada.</p>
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
            {saving ? "Guardando…" : "Confirmar revisión"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

interface InvalidateProps {
  open: boolean;
  row: EntityView<DeclaredMedicationState> | null;
  onClose: () => void;
  onInvalidated: () => Promise<void>;
}

export function DeclaredMedicationInvalidateModal({
  open,
  row,
  onClose,
  onInvalidated,
}: InvalidateProps) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (open) {
      setReason("");
      setError(null);
    }
  }, [open]);

  async function handleInvalidate() {
    if (!row || busyRef.current) return;
    const base = baseOfClinical(row);
    const state = visibleClinical(row);
    if (!base || !state) return;
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await invalidateDeclaredMedication(state.medicationId, base, reason.trim() || undefined);
      onClose();
      await onInvalidated();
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
      title="¿Anular este medicamento por error?"
      alert
      initialFocusRef={cancelBtnRef}
    >
      <div className="fields">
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
            onClick={() => void handleInvalidate()}
          >
            {saving ? "Anulando…" : "Anular por error"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

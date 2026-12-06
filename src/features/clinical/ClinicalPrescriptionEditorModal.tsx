import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Plus, Trash, WarningCircle } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import type { AppointmentState, EntityRow as AppointmentRow } from "../../shared/api/appointments";
import type { EncounterState, EntityView as ClinicalEntityView } from "../../shared/api/clinical";
import {
  createPrescriptionDraft,
  updatePrescriptionDraft,
  type ClinicalDocumentState,
  type ClinicalDocumentView,
  type DocumentDraftSaved,
  type DraftBaseInput,
  type PrescriptionItemInput,
  type UpdatePrescriptionDraftInput,
} from "../../shared/api/clinical-documents";
import { formatDocumentError } from "./document-helpers";
import { formatClinicalKnownDate } from "./record-helpers";

interface Props {
  open: boolean;
  patientId: string;
  zone: string;
  mode: "create" | "edit";
  editingView?: ClinicalDocumentView | null;
  prefillFrom?: ClinicalDocumentState | null;
  initialAppointmentId?: string | null;
  appointments: AppointmentRow<AppointmentState>[];
  encounters: ClinicalEntityView<EncounterState>[];
  onClose: () => void;
  onSaved: (saved: DocumentDraftSaved, message: string) => void;
}

interface RxRowDraft {
  key: string;
  medicationName: string;
  dosageInstructions: string;
  strength: string;
  dosageForm: string;
  route: string;
  frequency: string;
  duration: string;
  quantity: string;
  itemNotes: string;
}

function emptyRow(key: string): RxRowDraft {
  return {
    key,
    medicationName: "",
    dosageInstructions: "",
    strength: "",
    dosageForm: "",
    route: "",
    frequency: "",
    duration: "",
    quantity: "",
    itemNotes: "",
  };
}

function fromStateRows(doc: ClinicalDocumentState | null | undefined): RxRowDraft[] {
  if (!doc || doc.prescriptionItems.length === 0) {
    return [emptyRow("row-0")];
  }
  return doc.prescriptionItems.map((item, idx) => ({
    key: item.id || `row-${idx}`,
    medicationName: item.medicationName,
    dosageInstructions: item.dosageInstructions,
    strength: item.strength ?? "",
    dosageForm: item.dosageForm ?? "",
    route: item.route ?? "",
    frequency: item.frequency ?? "",
    duration: item.duration ?? "",
    quantity: item.quantity ?? "",
    itemNotes: item.itemNotes ?? "",
  }));
}

function optTrim(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toPayloadItems(rows: RxRowDraft[]): PrescriptionItemInput[] {
  return rows.map((row) => ({
    medicationName: row.medicationName.trim(),
    dosageInstructions: row.dosageInstructions.trim(),
    strength: optTrim(row.strength),
    dosageForm: optTrim(row.dosageForm),
    route: optTrim(row.route),
    frequency: optTrim(row.frequency),
    duration: optTrim(row.duration),
    quantity: optTrim(row.quantity),
    itemNotes: optTrim(row.itemNotes),
  }));
}

function imeSafeEnter(event: KeyboardEvent<HTMLElement>) {
  if (event.nativeEvent.isComposing || event.keyCode === 229) {
    event.stopPropagation();
  }
}

export default function ClinicalPrescriptionEditorModal({
  open,
  patientId,
  zone,
  mode,
  editingView,
  prefillFrom,
  initialAppointmentId,
  appointments,
  encounters,
  onClose,
  onSaved,
}: Props) {
  const formId = useId();
  const dirtyNoticeId = `${formId}-dirty-notice`;
  const discardBtnRef = useRef<HTMLButtonElement | null>(null);
  const nextKeyRef = useRef(1);

  const sourceDoc = mode === "edit" ? editingView?.visible ?? null : prefillFrom ?? null;

  const [rows, setRows] = useState<RxRowDraft[]>(() => fromStateRows(sourceDoc));
  const [generalInstructions, setGeneralInstructions] = useState(
    sourceDoc?.generalInstructions ?? "",
  );
  const [appointmentId, setAppointmentId] = useState(
    sourceDoc?.appointmentId ?? initialAppointmentId ?? "",
  );
  const [encounterId, setEncounterId] = useState(sourceDoc?.encounterId ?? "");

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [statusMessage, setStatusMessage] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const initialSnapshot = useMemo(
    () =>
      JSON.stringify({
        rows: fromStateRows(sourceDoc).map(({ key: _k, ...rest }) => rest),
        generalInstructions: sourceDoc?.generalInstructions ?? "",
        appointmentId: sourceDoc?.appointmentId ?? initialAppointmentId ?? "",
        encounterId: sourceDoc?.encounterId ?? "",
      }),
    [sourceDoc, initialAppointmentId],
  );

  useEffect(() => {
    if (!open) return;
    setRows(fromStateRows(sourceDoc));
    setGeneralInstructions(sourceDoc?.generalInstructions ?? "");
    setAppointmentId(sourceDoc?.appointmentId ?? initialAppointmentId ?? "");
    setEncounterId(sourceDoc?.encounterId ?? "");
    setErrors({});
    setStatusMessage("");
    setSubmitError(null);
    setSubmitting(false);
    setConfirmDiscard(false);
  }, [open, sourceDoc, initialAppointmentId]);

  const currentSnapshot = JSON.stringify({
    rows: rows.map(({ key: _k, ...rest }) => rest),
    generalInstructions,
    appointmentId,
    encounterId,
  });
  const isDirty = open && currentSnapshot !== initialSnapshot;

  useEffect(() => {
    if (confirmDiscard) {
      discardBtnRef.current?.focus({ preventScroll: true });
    }
  }, [confirmDiscard]);

  function handleCloseRequest() {
    if (submitting) return;
    if (isDirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    onClose();
  }

  function validateField(fieldKey: string, value: string): string | null {
    const trimmed = value.trim();
    if (fieldKey.endsWith("-med")) {
      if (!trimmed) return "Indique el nombre del medicamento.";
      if (trimmed.length > 240) return "Máximo 240 caracteres.";
    }
    if (fieldKey.endsWith("-dosage")) {
      if (!trimmed) return "Indique las instrucciones de posología.";
      if (trimmed.length > 500) return "Máximo 500 caracteres.";
    }
    if (fieldKey === "generalInstructions" && trimmed.length > 1000) {
      return "Las indicaciones generales no pueden superar 1000 caracteres.";
    }
    return null;
  }

  function handleFieldBlur(fieldKey: string, value: string) {
    const msg = validateField(fieldKey, value);
    setErrors((prev) => {
      if (!msg) {
        if (!(fieldKey in prev)) return prev;
        const next = { ...prev };
        delete next[fieldKey];
        return next;
      }
      return { ...prev, [fieldKey]: msg };
    });
  }

  function clearFieldErrorIfValid(fieldKey: string, value: string) {
    if (!(fieldKey in errors)) return;
    if (!validateField(fieldKey, value)) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[fieldKey];
        return next;
      });
    }
  }

  function updateRow(idx: number, patch: Partial<RxRowDraft>) {
    setConfirmDiscard(false);
    setRows((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  }

  function addRow() {
    setConfirmDiscard(false);
    const key = `added-${nextKeyRef.current++}`;
    setRows((prev) => [...prev, emptyRow(key)]);
  }

  function removeRow(idx: number) {
    if (rows.length <= 1) return;
    setConfirmDiscard(false);
    setRows((prev) => prev.filter((_, i) => i !== idx));
    setErrors({});
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setSubmitError(null);

    const nextErrors: Record<string, string> = {};
    let firstInvalidId: string | null = null;

    rows.forEach((row, idx) => {
      const medKey = `row-${idx}-med`;
      const medErr = validateField(medKey, row.medicationName);
      if (medErr) {
        nextErrors[medKey] = medErr;
        firstInvalidId ??= `${formId}-${medKey}`;
      }
      const dosKey = `row-${idx}-dosage`;
      const dosErr = validateField(dosKey, row.dosageInstructions);
      if (dosErr) {
        nextErrors[dosKey] = dosErr;
        firstInvalidId ??= `${formId}-${dosKey}`;
      }
    });

    const genErr = validateField("generalInstructions", generalInstructions);
    if (genErr) {
      nextErrors.generalInstructions = genErr;
      firstInvalidId ??= `${formId}-general`;
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setStatusMessage("Revise los campos marcados antes de guardar el borrador.");
      if (firstInvalidId) {
        document.getElementById(firstInvalidId)?.focus();
      }
      return;
    }

    setSubmitting(true);
    setStatusMessage("Guardando borrador localmente…");
    try {
      const payloadItems = toPayloadItems(rows);
      const nextAppt = appointmentId.trim() || null;
      const nextEnc = encounterId.trim() || null;
      const nextGeneral = optTrim(generalInstructions);

      let saved: DocumentDraftSaved;
      if (mode === "edit" && editingView) {
        const base: DraftBaseInput = editingView.provisional
          ? { kind: "local_operation", operationId: editingView.provisional.operationId }
          : { kind: "accepted", version: editingView.accepted?.version ?? 1 };
        const prev = editingView.visible;
        const patch: UpdatePrescriptionDraftInput = { items: payloadItems };
        if (nextAppt !== (prev.appointmentId ?? null)) {
          patch.appointmentId = nextAppt;
        }
        if (nextEnc !== (prev.encounterId ?? null)) {
          patch.encounterId = nextEnc;
        }
        if (nextGeneral !== (prev.generalInstructions ?? null)) {
          patch.generalInstructions = nextGeneral;
        }
        saved = await updatePrescriptionDraft({
          documentId: editingView.documentId,
          base,
          patch,
        });
      } else {
        saved = await createPrescriptionDraft({
          patientId,
          appointmentId: nextAppt,
          encounterId: nextEnc,
          items: payloadItems,
          generalInstructions: nextGeneral,
        });
      }

      onSaved(saved, "Borrador guardado localmente.");
    } catch (err: unknown) {
      const msg = formatDocumentError(err);
      setSubmitError(msg);
      setStatusMessage(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={handleCloseRequest}
      title={mode === "edit" ? "Editar borrador de récipe" : "Nuevo borrador de récipe"}
      closedBy={isDirty ? "none" : "any"}
      maxWidth={720}
    >
      <form className="cd-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        <p className="sr-only" role="status" aria-live="polite">
          {statusMessage}
        </p>

        {submitError && (
          <p className="notice small" role="alert">
            {submitError}
          </p>
        )}

        <fieldset className="cd-fieldset">
          <legend>Medicamentos del récipe</legend>

          {rows.map((row, idx) => {
            const medKey = `row-${idx}-med`;
            const dosKey = `row-${idx}-dosage`;
            const medErr = errors[medKey];
            const dosErr = errors[dosKey];
            return (
              <div key={row.key} className="cd-item-card">
                <div className="cd-item-card-head">
                  <strong className="small tabular">Medicamento {idx + 1}</strong>
                  {rows.length > 1 && (
                    <button
                      type="button"
                      className="btn btn--subtle small-button"
                      onClick={() => removeRow(idx)}
                    >
                      <Trash size={14} aria-hidden="true" />
                      Quitar
                    </button>
                  )}
                </div>

                <div className="field">
                  <label htmlFor={`${formId}-${medKey}`}>
                    Medicamento <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id={`${formId}-${medKey}`}
                    name={`medicationName-${idx}`}
                    type="text"
                    required
                    maxLength={240}
                    value={row.medicationName}
                    aria-invalid={medErr ? true : undefined}
                    aria-describedby={medErr ? `${formId}-${medKey}-err` : undefined}
                    onKeyDown={imeSafeEnter}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateRow(idx, { medicationName: val });
                      clearFieldErrorIfValid(medKey, val);
                    }}
                    onBlur={(e) => handleFieldBlur(medKey, e.target.value)}
                  />
                  {medErr && (
                    <p id={`${formId}-${medKey}-err`} className="field-error small">
                      {medErr}
                    </p>
                  )}
                </div>

                <div className="field">
                  <label htmlFor={`${formId}-${dosKey}`}>
                    Posología e indicaciones <span aria-hidden="true">*</span>
                  </label>
                  <textarea
                    id={`${formId}-${dosKey}`}
                    name={`dosageInstructions-${idx}`}
                    rows={2}
                    required
                    maxLength={500}
                    value={row.dosageInstructions}
                    aria-invalid={dosErr ? true : undefined}
                    aria-describedby={dosErr ? `${formId}-${dosKey}-err` : undefined}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateRow(idx, { dosageInstructions: val });
                      clearFieldErrorIfValid(dosKey, val);
                    }}
                    onBlur={(e) => handleFieldBlur(dosKey, e.target.value)}
                  />
                  {dosErr && (
                    <p id={`${formId}-${dosKey}-err`} className="field-error small">
                      {dosErr}
                    </p>
                  )}
                </div>

                <details className="cd-disclosure">
                  <summary>
                    Detalles opcionales (concentración, forma, vía, frecuencia, duración, cantidad, notas)
                  </summary>
                  <div className="cd-disclosure-body">
                    <div className="field">
                      <label htmlFor={`${formId}-str-${idx}`}>Concentración</label>
                      <input
                        id={`${formId}-str-${idx}`}
                        type="text"
                        maxLength={120}
                        value={row.strength}
                        onChange={(e) => updateRow(idx, { strength: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`${formId}-form-${idx}`}>Forma farmacéutica</label>
                      <input
                        id={`${formId}-form-${idx}`}
                        type="text"
                        maxLength={120}
                        value={row.dosageForm}
                        onChange={(e) => updateRow(idx, { dosageForm: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`${formId}-route-${idx}`}>Vía</label>
                      <input
                        id={`${formId}-route-${idx}`}
                        type="text"
                        maxLength={120}
                        value={row.route}
                        onChange={(e) => updateRow(idx, { route: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`${formId}-freq-${idx}`}>Frecuencia</label>
                      <input
                        id={`${formId}-freq-${idx}`}
                        type="text"
                        maxLength={120}
                        value={row.frequency}
                        onChange={(e) => updateRow(idx, { frequency: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`${formId}-dur-${idx}`}>Duración</label>
                      <input
                        id={`${formId}-dur-${idx}`}
                        type="text"
                        maxLength={120}
                        value={row.duration}
                        onChange={(e) => updateRow(idx, { duration: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`${formId}-qty-${idx}`}>Cantidad</label>
                      <input
                        id={`${formId}-qty-${idx}`}
                        type="text"
                        maxLength={120}
                        value={row.quantity}
                        onChange={(e) => updateRow(idx, { quantity: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`${formId}-notes-${idx}`}>Notas del medicamento</label>
                      <input
                        id={`${formId}-notes-${idx}`}
                        type="text"
                        maxLength={500}
                        value={row.itemNotes}
                        onChange={(e) => updateRow(idx, { itemNotes: e.target.value })}
                      />
                    </div>
                  </div>
                </details>
              </div>
            );
          })}

          <div>
            <button type="button" className="btn small-button" onClick={addRow}>
              <Plus size={14} aria-hidden="true" />
              Agregar medicamento
            </button>
          </div>
        </fieldset>

        <fieldset className="cd-fieldset">
          <legend>Indicaciones generales y vínculo clínico</legend>

          <div className="field">
            <label htmlFor={`${formId}-general`}>Indicaciones generales</label>
            <textarea
              id={`${formId}-general`}
              name="generalInstructions"
              rows={2}
              maxLength={1000}
              value={generalInstructions}
              aria-invalid={errors.generalInstructions ? true : undefined}
              aria-describedby={
                errors.generalInstructions ? `${formId}-general-err` : undefined
              }
              onChange={(e) => {
                setConfirmDiscard(false);
                setGeneralInstructions(e.target.value);
                clearFieldErrorIfValid("generalInstructions", e.target.value);
              }}
              onBlur={(e) => handleFieldBlur("generalInstructions", e.target.value)}
            />
            {errors.generalInstructions && (
              <p id={`${formId}-general-err`} className="field-error small">
                {errors.generalInstructions}
              </p>
            )}
          </div>

          <div className="cd-item-row-grid">
            <div className="field">
              <label htmlFor={`${formId}-appointment`}>Cita vinculada (opcional)</label>
              <select
                id={`${formId}-appointment`}
                name="appointmentId"
                value={appointmentId}
                onChange={(e) => {
                  setConfirmDiscard(false);
                  setAppointmentId(e.target.value);
                }}
              >
                <option value="">Sin cita vinculada</option>
                {appointments.map((row) => {
                  const st = row.provisional?.state ?? row.accepted?.state;
                  if (!st) return null;
                  return (
                    <option key={st.appointmentId} value={st.appointmentId}>
                      {formatClinicalKnownDate(st.startsAt, zone)} · {st.serviceName}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="field">
              <label htmlFor={`${formId}-encounter`}>Atención vinculada (opcional)</label>
              <select
                id={`${formId}-encounter`}
                name="encounterId"
                value={encounterId}
                onChange={(e) => {
                  setConfirmDiscard(false);
                  setEncounterId(e.target.value);
                }}
              >
                <option value="">Sin atención vinculada</option>
                {encounters.map((enc) => {
                  const st = enc.provisional?.state ?? enc.accepted?.state;
                  if (!st) return null;
                  return (
                    <option key={st.encounterId} value={st.encounterId}>
                      {formatClinicalKnownDate(st.occurredAt, zone)}
                      {st.reason ? ` · ${st.reason}` : ""}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>
        </fieldset>

        <div
          id={dirtyNoticeId}
          className="cd-dirty-guard small"
          data-visible={confirmDiscard ? "true" : "false"}
          role="status"
          aria-live="polite"
        >
          <WarningCircle size={16} aria-hidden="true" />
          <span>Hay cambios sin guardar. Confirme si desea descartarlos o continúe editando.</span>
        </div>

        <div className="dialog-actions">
          {confirmDiscard && (
            <button
              ref={discardBtnRef}
              type="button"
              className="btn btn--danger"
              aria-describedby={dirtyNoticeId}
              onClick={() => {
                setConfirmDiscard(false);
                onClose();
              }}
            >
              Descartar cambios
            </button>
          )}
          <button
            type="button"
            className="btn"
            disabled={submitting}
            onClick={() => {
              if (confirmDiscard) {
                setConfirmDiscard(false);
              } else {
                handleCloseRequest();
              }
            }}
          >
            {confirmDiscard ? "Seguir editando" : "Cancelar"}
          </button>
          <button type="submit" className="btn btn--primary" disabled={submitting}>
            {submitting ? "Guardando…" : "Guardar borrador"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

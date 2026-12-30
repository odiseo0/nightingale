import {
  useEffect,
  useId,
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
  createDiagnosticOrderDraft,
  updateDiagnosticOrderDraft,
  type ClinicalDocumentState,
  type ClinicalDocumentView,
  type DiagnosticOrderItemInput,
  type DocumentDraftSaved,
  type DraftBaseInput,
  type UpdateDiagnosticOrderDraftInput,
} from "../../shared/api/clinical-documents";
import { formatDocumentError } from "./document-helpers";
import {
  consumeClinicalDocumentPrefill,
  sanitizeDocumentEncounterId,
} from "./document-prefill";
import { formatClinicalKnownDate } from "./record-helpers";
import Select from "../../components/primitives/Select";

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
  canReadEncounters?: boolean;
  onClose: () => void;
  onSaved: (saved: DocumentDraftSaved, message: string) => void;
}

interface OrderRowDraft {
  key: string;
  examName: string;
  itemNotes: string;
}

function emptyRow(key: string): OrderRowDraft {
  return { key, examName: "", itemNotes: "" };
}

function fromStateRows(doc: ClinicalDocumentState | null | undefined): OrderRowDraft[] {
  if (!doc || doc.diagnosticOrderItems.length === 0) {
    return [emptyRow("row-0")];
  }
  return doc.diagnosticOrderItems.map((item, idx) => ({
    key: item.id || `row-${idx}`,
    examName: item.examName,
    itemNotes: item.itemNotes ?? "",
  }));
}

function optTrim(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toPayloadItems(rows: OrderRowDraft[]): DiagnosticOrderItemInput[] {
  return rows.map((row) => ({
    examName: row.examName.trim(),
    itemNotes: optTrim(row.itemNotes),
  }));
}

function imeSafeEnter(event: KeyboardEvent<HTMLElement>) {
  if (event.nativeEvent.isComposing || event.keyCode === 229) {
    event.stopPropagation();
  }
}

export default function ClinicalDiagnosticOrderEditorModal({
  open,
  patientId,
  zone,
  mode,
  editingView,
  prefillFrom,
  initialAppointmentId,
  appointments,
  encounters,
  canReadEncounters = false,
  onClose,
  onSaved,
}: Props) {
  const formId = useId();
  const dirtyNoticeId = `${formId}-dirty-notice`;
  const discardBtnRef = useRef<HTMLButtonElement | null>(null);
  const nextKeyRef = useRef(1);

  const sourceDoc = mode === "edit" ? editingView?.visible ?? null : prefillFrom ?? null;

  const [clinicalReason, setClinicalReason] = useState(sourceDoc?.clinicalReason ?? "");
  const [rows, setRows] = useState<OrderRowDraft[]>(() => fromStateRows(sourceDoc));
  const [generalInstructions, setGeneralInstructions] = useState(
    sourceDoc?.generalInstructions ?? "",
  );
  const [appointmentId, setAppointmentId] = useState(
    sourceDoc?.appointmentId ?? initialAppointmentId ?? "",
  );
  const [encounterId, setEncounterId] = useState(() =>
    sanitizeDocumentEncounterId(sourceDoc?.encounterId, encounters, canReadEncounters),
  );

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [statusMessage, setStatusMessage] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const busyRef = useRef(false);
  const wasOpenRef = useRef(false);
  const [initialSnapshot, setInitialSnapshot] = useState(() =>
    JSON.stringify({
      clinicalReason: sourceDoc?.clinicalReason ?? "",
      rows: fromStateRows(sourceDoc).map(({ key: _k, ...rest }) => rest),
      generalInstructions: sourceDoc?.generalInstructions ?? "",
      appointmentId: sourceDoc?.appointmentId ?? initialAppointmentId ?? "",
      encounterId: sanitizeDocumentEncounterId(
        sourceDoc?.encounterId,
        encounters,
        canReadEncounters,
      ),
    }),
  );

  useEffect(() => {
    const opening = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!opening) return;
    const prefill =
      mode === "create" && !sourceDoc
        ? consumeClinicalDocumentPrefill(patientId, "diagnostic_order")
        : null;
    const initReason = sourceDoc?.clinicalReason ?? "";
    const initRows = fromStateRows(sourceDoc);
    const initGeneral = sourceDoc?.generalInstructions ?? prefill?.indications ?? "";
    const initAppointmentId = sourceDoc?.appointmentId ?? initialAppointmentId ?? "";
    const initEncounterId = sanitizeDocumentEncounterId(
      sourceDoc?.encounterId ?? prefill?.encounterId,
      encounters,
      canReadEncounters,
    );
    setClinicalReason(initReason);
    setRows(initRows);
    setGeneralInstructions(initGeneral);
    setAppointmentId(initAppointmentId);
    setEncounterId(initEncounterId);
    setInitialSnapshot(
      JSON.stringify({
        clinicalReason: initReason,
        rows: initRows.map(({ key: _k, ...rest }) => rest),
        generalInstructions: initGeneral,
        appointmentId: initAppointmentId,
        encounterId: initEncounterId,
      }),
    );
    setErrors({});
    setStatusMessage("");
    setSubmitError(null);
    setSubmitting(false);
    setConfirmDiscard(false);
  }, [open, mode, patientId, sourceDoc, initialAppointmentId, encounters, canReadEncounters]);

  const currentSnapshot = JSON.stringify({
    clinicalReason,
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
    if (fieldKey === "clinicalReason") {
      if (!trimmed) return "Indique el motivo clínico de la orden.";
      if (trimmed.length > 500) return "Máximo 500 caracteres.";
    }
    if (fieldKey.endsWith("-exam")) {
      if (!trimmed) return "Indique el nombre del examen.";
      if (trimmed.length > 240) return "Máximo 240 caracteres.";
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

  function updateRow(idx: number, patch: Partial<OrderRowDraft>) {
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
    if (busyRef.current || submitting) return;
    setSubmitError(null);

    const nextErrors: Record<string, string> = {};
    let firstInvalidId: string | null = null;

    const reasonErr = validateField("clinicalReason", clinicalReason);
    if (reasonErr) {
      nextErrors.clinicalReason = reasonErr;
      firstInvalidId = `${formId}-reason`;
    }

    rows.forEach((row, idx) => {
      const examKey = `row-${idx}-exam`;
      const examErr = validateField(examKey, row.examName);
      if (examErr) {
        nextErrors[examKey] = examErr;
        firstInvalidId ??= `${formId}-${examKey}`;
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

    busyRef.current = true;
    setSubmitting(true);
    setStatusMessage("Guardando borrador…");
    try {
      const payloadItems = toPayloadItems(rows);
      const nextAppt = appointmentId.trim() || null;
      const nextEnc = encounterId.trim() || null;
      const nextReason = clinicalReason.trim();
      const nextGeneral = optTrim(generalInstructions);

      let saved: DocumentDraftSaved;
      if (mode === "edit" && editingView) {
        const base: DraftBaseInput = editingView.provisional
          ? { kind: "local_operation", operationId: editingView.provisional.operationId }
          : { kind: "accepted", version: editingView.accepted?.version ?? 1 };
        const prev = editingView.visible;
        const patch: UpdateDiagnosticOrderDraftInput = { items: payloadItems };
        if (nextReason !== (prev.clinicalReason ?? "")) {
          patch.clinicalReason = nextReason;
        }
        if (nextAppt !== (prev.appointmentId ?? null)) {
          patch.appointmentId = nextAppt;
        }
        if (nextEnc !== (prev.encounterId ?? null)) {
          patch.encounterId = nextEnc;
        }
        if (nextGeneral !== (prev.generalInstructions ?? null)) {
          patch.generalInstructions = nextGeneral;
        }
        saved = await updateDiagnosticOrderDraft({
          documentId: editingView.documentId,
          base,
          patch,
        });
      } else {
        saved = await createDiagnosticOrderDraft({
          patientId,
          appointmentId: nextAppt,
          encounterId: nextEnc,
          clinicalReason: nextReason,
          items: payloadItems,
          generalInstructions: nextGeneral,
        });
      }

      onSaved(saved, "Borrador guardado.");
    } catch (err: unknown) {
      const msg = formatDocumentError(err);
      setSubmitError(msg);
      setStatusMessage(msg);
    } finally {
      busyRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={handleCloseRequest}
      title={
        mode === "edit"
          ? "Editar borrador de orden diagnóstica"
          : "Nuevo borrador de orden diagnóstica"
      }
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
          <legend>Motivo clínico</legend>
          <div className="field">
            <label htmlFor={`${formId}-reason`}>
              Motivo clínico <span aria-hidden="true">*</span>
            </label>
            <textarea
              id={`${formId}-reason`}
              name="clinicalReason"
              rows={2}
              required
              maxLength={500}
              value={clinicalReason}
              aria-invalid={errors.clinicalReason ? true : undefined}
              aria-describedby={errors.clinicalReason ? `${formId}-reason-err` : undefined}
              onChange={(e) => {
                setConfirmDiscard(false);
                setClinicalReason(e.target.value);
                clearFieldErrorIfValid("clinicalReason", e.target.value);
              }}
              onBlur={(e) => handleFieldBlur("clinicalReason", e.target.value)}
            />
            {errors.clinicalReason && (
              <p id={`${formId}-reason-err`} className="field-error small">
                {errors.clinicalReason}
              </p>
            )}
          </div>
        </fieldset>

        <fieldset className="cd-fieldset">
          <legend>Exámenes solicitados</legend>

          {rows.map((row, idx) => {
            const examKey = `row-${idx}-exam`;
            const examErr = errors[examKey];
            return (
              <div key={row.key} className="cd-item-card">
                <div className="cd-item-card-head">
                  <strong className="small tabular">Examen {idx + 1}</strong>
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
                  <label htmlFor={`${formId}-${examKey}`}>
                    Nombre del examen <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id={`${formId}-${examKey}`}
                    name={`examName-${idx}`}
                    type="text"
                    required
                    maxLength={240}
                    value={row.examName}
                    aria-invalid={examErr ? true : undefined}
                    aria-describedby={examErr ? `${formId}-${examKey}-err` : undefined}
                    onKeyDown={imeSafeEnter}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateRow(idx, { examName: val });
                      clearFieldErrorIfValid(examKey, val);
                    }}
                    onBlur={(e) => handleFieldBlur(examKey, e.target.value)}
                  />
                  {examErr && (
                    <p id={`${formId}-${examKey}-err`} className="field-error small">
                      {examErr}
                    </p>
                  )}
                </div>

                <div className="field">
                  <label htmlFor={`${formId}-notes-${idx}`}>Notas del examen (opcional)</label>
                  <input
                    id={`${formId}-notes-${idx}`}
                    type="text"
                    maxLength={500}
                    value={row.itemNotes}
                    onKeyDown={imeSafeEnter}
                    onChange={(e) => updateRow(idx, { itemNotes: e.target.value })}
                  />
                </div>
              </div>
            );
          })}

          <div>
            <button type="button" className="btn small-button" onClick={addRow}>
              <Plus size={14} aria-hidden="true" />
              Agregar examen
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
              <Select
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
              </Select>
            </div>

            <div className="field">
              <label htmlFor={`${formId}-encounter`}>Atención vinculada (opcional)</label>
              <Select
                id={`${formId}-encounter`}
                name="encounterId"
                value={encounterId}
                onChange={(e) => {
                  setConfirmDiscard(false);
                  setEncounterId(e.target.value);
                }}
              >
                <option value="">Sin atención vinculada</option>
                {encounters
                  .filter((enc) => {
                    const st = enc.provisional?.state ?? enc.accepted?.state;
                    return Boolean(
                      st &&
                        st.recordStatus !== "entered-in-error" &&
                        !st.isAdolescentConfidential,
                    );
                  })
                  .map((enc) => {
                    const st = enc.provisional?.state ?? enc.accepted?.state;
                    if (!st) return null;
                    return (
                      <option key={st.encounterId} value={st.encounterId}>
                        {formatClinicalKnownDate(st.occurredAt, zone)}
                        {st.reason ? ` · ${st.reason}` : ""}
                      </option>
                    );
                  })}
              </Select>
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

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Plus, Trash, Warning, WarningCircle } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import type { AppointmentState, EntityRow as AppointmentRow } from "../../shared/api/appointments";
import type {
  EncounterState,
  EntityView as ClinicalEntityView,
  MeasurementState,
} from "../../shared/api/clinical";
import {
  createPrescriptionDraft,
  updatePrescriptionDraft,
  type ClinicalDocumentState,
  type ClinicalDocumentView,
  type DocumentDraftSaved,
  type DoseBasisMode,
  type DraftBaseInput,
  type PrescriptionItemInput,
  type PrescriptionScheduleKind,
  type UpdatePrescriptionDraftInput,
} from "../../shared/api/clinical-documents";
import { civilToday } from "../appointments/presentation";
import ClinicalDentalSystemicBanner from "./ClinicalDentalSystemicBanner";
import { ClinicalPediatricDosingCalcFieldset } from "./ClinicalPediatricDosingCalcFieldset";
import ClinicalVademecumMedicationField from "./ClinicalVademecumMedicationField";
import { extractPlannedAnalgesicQuery, formatDocumentError } from "./document-helpers";
import type { VademecumAutofillFields } from "./vademecum-medication-helpers";
import {
  consumeClinicalDocumentPrefill,
  sanitizeDocumentEncounterId,
} from "./document-prefill";
import {
  ageMonthsOn,
  extractLatestValidWeight,
  pediatricAgeSafetyNotices,
  weightStalenessNotice,
} from "./pediatric-dosing-helpers";
import { formatClinicalKnownDate } from "./record-helpers";
import Select from "../../components/primitives/Select";

interface Props {
  open: boolean;
  patientId: string;
  birthDate?: string | null;
  zone: string;
  mode: "create" | "edit";
  editingView?: ClinicalDocumentView | null;
  prefillFrom?: ClinicalDocumentState | null;
  initialAppointmentId?: string | null;
  appointments: AppointmentRow<AppointmentState>[];
  encounters: ClinicalEntityView<EncounterState>[];
  canReadEncounters?: boolean;
  measurements?: ClinicalEntityView<MeasurementState>[];
  dentistryModuleActive?: boolean;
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
  weightKgBasis: string;
  mgPerKgBasis: string;
  doseBasisMode: DoseBasisMode;
  scheduleKind: PrescriptionScheduleKind;
  conditionText: string;
  bottlesCount: string;
  calcDosesPerDay: string;
  calcConcMg: string;
  calcConcMl: string;
  calcDurationDays: string;
  calcBottleMl: string;
  calcAdultMaxMg: string;
}

function emptyRow(key: string, defaultWeightKg = ""): RxRowDraft {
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
    weightKgBasis: defaultWeightKg,
    mgPerKgBasis: "",
    doseBasisMode: "per_day",
    scheduleKind: "fixed",
    conditionText: "",
    bottlesCount: "",
    calcDosesPerDay: "3",
    calcConcMg: "250",
    calcConcMl: "5",
    calcDurationDays: "7",
    calcBottleMl: "60",
    calcAdultMaxMg: "",
  };
}

function fromStateRows(
  doc: ClinicalDocumentState | null | undefined,
  defaultWeightKg = "",
): RxRowDraft[] {
  if (!doc || doc.prescriptionItems.length === 0) {
    return [emptyRow("row-0", defaultWeightKg)];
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
    weightKgBasis: item.weightKgBasis ?? "",
    mgPerKgBasis: item.mgPerKgBasis ?? "",
    doseBasisMode: item.doseBasisMode ?? "per_day",
    scheduleKind: item.scheduleKind ?? "fixed",
    conditionText: item.conditionText ?? "",
    bottlesCount: item.bottlesCount ? String(item.bottlesCount) : "",
    calcDosesPerDay: "3",
    calcConcMg: "250",
    calcConcMl: "5",
    calcDurationDays: "7",
    calcBottleMl: "60",
    calcAdultMaxMg: "",
  }));
}

function optTrim(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normDecimal(value: string): string | null {
  const trimmed = value.trim().replace(",", ".");
  return trimmed.length > 0 ? trimmed : null;
}

function toPayloadItems(rows: RxRowDraft[]): PrescriptionItemInput[] {
  return rows.map((row) => {
    const rawBottles = row.bottlesCount.trim();
    const bottlesNum = Number(rawBottles);
    return {
      medicationName: row.medicationName.trim(),
      dosageInstructions: row.dosageInstructions.trim(),
      strength: optTrim(row.strength),
      dosageForm: optTrim(row.dosageForm),
      route: optTrim(row.route),
      frequency: optTrim(row.frequency),
      duration: optTrim(row.duration),
      quantity: optTrim(row.quantity),
      itemNotes: optTrim(row.itemNotes),
      weightKgBasis: normDecimal(row.weightKgBasis),
      mgPerKgBasis: normDecimal(row.mgPerKgBasis),
      doseBasisMode: row.doseBasisMode,
      scheduleKind: row.scheduleKind,
      conditionText:
        row.scheduleKind === "conditional" ? optTrim(row.conditionText) : null,
      bottlesCount:
        rawBottles && Number.isInteger(bottlesNum) && bottlesNum >= 1 && bottlesNum <= 99
          ? bottlesNum
          : null,
    };
  });
}

export default function ClinicalPrescriptionEditorModal({
  open,
  patientId,
  birthDate = null,
  zone,
  mode,
  editingView,
  prefillFrom,
  initialAppointmentId,
  appointments,
  encounters,
  canReadEncounters = false,
  measurements = [],
  dentistryModuleActive = false,
  onClose,
  onSaved,
}: Props) {
  const formId = useId();
  const todayCivil = civilToday(zone);
  const patientAgeMonths = useMemo(
    () => ageMonthsOn(birthDate, todayCivil),
    [birthDate, todayCivil],
  );
  const latestWeight = useMemo(() => {
    const snap = extractLatestValidWeight(measurements);
    if (!snap) return null;
    return {
      ...snap,
      stalenessNotice: weightStalenessNotice(
        snap.measuredAt,
        todayCivil,
        patientAgeMonths,
        zone,
      ),
    };
  }, [measurements, todayCivil, patientAgeMonths, zone]);
  // AUD-52: do not silently pre-fill weightKgBasis on every new row without opening the calculator.
  const defaultWeightForNew = "";
  const busyRef = useRef(false);
  const dirtyNoticeId = `${formId}-dirty-notice`;
  const discardBtnRef = useRef<HTMLButtonElement | null>(null);
  const nextKeyRef = useRef(1);

  const sourceDoc = mode === "edit" ? editingView?.visible ?? null : prefillFrom ?? null;

  const [rows, setRows] = useState<RxRowDraft[]>(() => fromStateRows(sourceDoc, defaultWeightForNew));
  const [generalInstructions, setGeneralInstructions] = useState(
    sourceDoc?.generalInstructions ?? "",
  );
  const [safetyNettingNotes, setSafetyNettingNotes] = useState(
    sourceDoc?.safetyNettingNotes ?? "",
  );
  const [anticipatoryGuidanceNotes, setAnticipatoryGuidanceNotes] = useState(
    sourceDoc?.anticipatoryGuidanceNotes ?? "",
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
  const wasOpenRef = useRef(false);
  const [initialSnapshot, setInitialSnapshot] = useState(() =>
    JSON.stringify({
      rows: fromStateRows(sourceDoc, defaultWeightForNew).map(({ key: _k, ...rest }) => rest),
      generalInstructions: sourceDoc?.generalInstructions ?? "",
      safetyNettingNotes: sourceDoc?.safetyNettingNotes ?? "",
      anticipatoryGuidanceNotes: sourceDoc?.anticipatoryGuidanceNotes ?? "",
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
        ? consumeClinicalDocumentPrefill(patientId, "prescription")
        : null;
    const initRows = fromStateRows(sourceDoc, defaultWeightForNew);
    const initGeneral = sourceDoc?.generalInstructions ?? prefill?.indications ?? "";
    const initSafety = sourceDoc?.safetyNettingNotes ?? "";
    const initAnticipatory = sourceDoc?.anticipatoryGuidanceNotes ?? "";
    const initAppointmentId = sourceDoc?.appointmentId ?? initialAppointmentId ?? "";
    const initEncounterId = sanitizeDocumentEncounterId(
      sourceDoc?.encounterId ?? prefill?.encounterId,
      encounters,
      canReadEncounters,
    );
    setRows(initRows);
    setGeneralInstructions(initGeneral);
    setSafetyNettingNotes(initSafety);
    setAnticipatoryGuidanceNotes(initAnticipatory);
    setAppointmentId(initAppointmentId);
    setEncounterId(initEncounterId);
    setInitialSnapshot(
      JSON.stringify({
        rows: initRows.map(({ key: _k, ...rest }) => rest),
        generalInstructions: initGeneral,
        safetyNettingNotes: initSafety,
        anticipatoryGuidanceNotes: initAnticipatory,
        appointmentId: initAppointmentId,
        encounterId: initEncounterId,
      }),
    );
    setErrors({});
    setStatusMessage("");
    setSubmitError(null);
    setSubmitting(false);
    setConfirmDiscard(false);
  }, [open, mode, patientId, sourceDoc, initialAppointmentId, defaultWeightForNew, encounters, canReadEncounters]);

  const currentSnapshot = JSON.stringify({
    rows: rows.map(({ key: _k, ...rest }) => rest),
    generalInstructions,
    safetyNettingNotes,
    anticipatoryGuidanceNotes,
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
    setRows((prev) => [...prev, emptyRow(key, defaultWeightForNew)]);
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
      if (row.scheduleKind === "conditional" && !row.conditionText.trim()) {
        const condKey = `row-${idx}-cond`;
        nextErrors[condKey] =
          "Indique la condición de uso para un medicamento condicional.";
        firstInvalidId ??= `${formId}-cond-${idx}`;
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
      const nextGeneral = optTrim(generalInstructions);
      const nextSafety = optTrim(safetyNettingNotes);
      const nextGuidance = optTrim(anticipatoryGuidanceNotes);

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
        if (nextSafety !== (prev.safetyNettingNotes ?? null)) {
          patch.safetyNettingNotes = nextSafety;
        }
        if (nextGuidance !== (prev.anticipatoryGuidanceNotes ?? null)) {
          patch.anticipatoryGuidanceNotes = nextGuidance;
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
          safetyNettingNotes: nextSafety,
          anticipatoryGuidanceNotes: nextGuidance,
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

        {open && dentistryModuleActive && (() => {
          const analgesicQuery = extractPlannedAnalgesicQuery(rows);
          return (
            <ClinicalDentalSystemicBanner
              patientId={patientId}
              plannedAnalgesic={analgesicQuery.plannedAnalgesic}
              plannedDurationDays={analgesicQuery.plannedDurationDays}
            />
          );
        })()}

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

                <ClinicalVademecumMedicationField
                  inputId={`${formId}-${medKey}`}
                  value={row.medicationName}
                  birthDate={birthDate}
                  disabled={submitting}
                  requiredMark
                  invalid={Boolean(medErr)}
                  describedBy={medErr ? `${formId}-${medKey}-err` : undefined}
                  onValueChange={(val) => {
                    updateRow(idx, { medicationName: val });
                    clearFieldErrorIfValid(medKey, val);
                  }}
                  onBlur={(val) => handleFieldBlur(medKey, val)}
                  onApplyAutofill={(fields: Partial<VademecumAutofillFields>, applyMode) => {
                    const shouldSet = (current: string, next?: string) =>
                      Boolean(next) && (applyMode === "replace" || !current.trim());
                    const patch: Partial<RxRowDraft> = {};
                    if (shouldSet(row.strength, fields.strength)) patch.strength = fields.strength!;
                    if (shouldSet(row.dosageForm, fields.dosageForm)) patch.dosageForm = fields.dosageForm!;
                    if (shouldSet(row.route, fields.routeDescription)) patch.route = fields.routeDescription!;
                    if (shouldSet(row.frequency, fields.frequencyDescription)) patch.frequency = fields.frequencyDescription!;
                    const combinedDosage = [fields.doseDescription, fields.frequencyDescription]
                      .filter(Boolean)
                      .join(" · ");
                    if (shouldSet(row.dosageInstructions, combinedDosage)) {
                      patch.dosageInstructions = combinedDosage;
                      clearFieldErrorIfValid(dosKey, combinedDosage);
                    }
                    if (Object.keys(patch).length > 0) updateRow(idx, patch);
                  }}
                />
                {medErr && (
                  <p id={`${formId}-${medKey}-err`} className="field-error small">
                    {medErr}
                  </p>
                )}
                {pediatricAgeSafetyNotices(row.medicationName, patientAgeMonths).map((msg, ni) => (
                  <p key={ni} className="notice small" role="status">
                    <Warning size={14} aria-hidden="true" />
                    <span>{msg}</span>
                  </p>
                ))}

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

                <details
                  className="cd-disclosure"
                  open={
                    row.scheduleKind === "conditional" ||
                    Boolean(errors[`row-${idx}-cond`]) ||
                    undefined
                  }
                >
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
                    <div className="field">
                      <label htmlFor={`${formId}-sched-${idx}`}>Tipo de pauta</label>
                      <Select
                        id={`${formId}-sched-${idx}`}
                        value={row.scheduleKind}
                        onChange={(e) => {
                          const nextKind = e.target.value as PrescriptionScheduleKind;
                          updateRow(idx, { scheduleKind: nextKind });
                          if (nextKind !== "conditional" && errors[`row-${idx}-cond`]) {
                            setErrors((prev) => {
                              const next = { ...prev };
                              delete next[`row-${idx}-cond`];
                              return next;
                            });
                          }
                        }}
                      >
                        <option value="fixed">Fijo (horario regular)</option>
                        <option value="conditional">Condicional (si presenta síntoma)</option>
                      </Select>
                    </div>
                    {row.scheduleKind === "conditional" && (
                      <div className="field">
                        <label htmlFor={`${formId}-cond-${idx}`}>Condición de uso</label>
                        <input
                          id={`${formId}-cond-${idx}`}
                          type="text"
                          maxLength={240}
                          value={row.conditionText}
                          aria-invalid={errors[`row-${idx}-cond`] ? true : undefined}
                          aria-describedby={
                            errors[`row-${idx}-cond`] ? `${formId}-cond-${idx}-err` : undefined
                          }
                          placeholder="Ej. Si fiebre >= 38.5 °C"
                          onChange={(e) => {
                            const val = e.target.value;
                            updateRow(idx, { conditionText: val });
                            if (val.trim() && errors[`row-${idx}-cond`]) {
                              setErrors((prev) => {
                                const next = { ...prev };
                                delete next[`row-${idx}-cond`];
                                return next;
                              });
                            }
                          }}
                        />
                        {errors[`row-${idx}-cond`] && (
                          <p id={`${formId}-cond-${idx}-err`} className="field-error small">
                            {errors[`row-${idx}-cond`]}
                          </p>
                        )}
                      </div>
                    )}
                    <div className="field">
                      <label htmlFor={`${formId}-bottles-${idx}`}>Frascos / envases</label>
                      <input
                        id={`${formId}-bottles-${idx}`}
                        type="number"
                        min={1}
                        max={99}
                        className="tabular-nums"
                        value={row.bottlesCount}
                        onChange={(e) => updateRow(idx, { bottlesCount: e.target.value })}
                      />
                    </div>
                  </div>
                </details>

                <details className="cd-disclosure">
                  <summary>
                    Calculadora ponderal editable (4 pasos · referencia sin auto-llenado)
                  </summary>
                  <ClinicalPediatricDosingCalcFieldset
                    formId={formId}
                    idx={idx}
                    row={row}
                    patientAgeMonths={patientAgeMonths}
                    latestWeight={latestWeight}
                    zone={zone}
                    onUpdate={(patch) => updateRow(idx, patch)}
                  />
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

          <div className="field">
            <label htmlFor={`${formId}-safety`}>Signos de alarma (safety-netting · opcional)</label>
            <textarea
              id={`${formId}-safety`}
              rows={2}
              maxLength={2000}
              value={safetyNettingNotes}
              placeholder="Ej. Acudir a urgencias si dificultad respiratoria, rechazo persistente de vía oral o decaimiento marcado."
              onChange={(e) => {
                setConfirmDiscard(false);
                setSafetyNettingNotes(e.target.value);
              }}
            />
          </div>

          <div className="field">
            <label htmlFor={`${formId}-guidance`}>Guías anticipatorias para cuidadores (opcional)</label>
            <textarea
              id={`${formId}-guidance`}
              rows={2}
              maxLength={2000}
              value={anticipatoryGuidanceNotes}
              placeholder="Ej. Hidratación fraccionada, lavado nasal y control evolutivo en 48 h."
              onChange={(e) => {
                setConfirmDiscard(false);
                setAnticipatoryGuidanceNotes(e.target.value);
              }}
            />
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

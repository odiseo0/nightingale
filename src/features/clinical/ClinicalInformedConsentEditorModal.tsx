import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { ShieldCheck, WarningCircle } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import type { AppointmentState, EntityRow as AppointmentRow } from "../../shared/api/appointments";
import type { EncounterState, EntityView as ClinicalEntityView } from "../../shared/api/clinical";
import {
  createInformedConsentDraft,
  updateInformedConsentDraft,
  type ClinicalDocumentState,
  type ClinicalDocumentView,
  type DocumentDraftSaved,
  type DraftBaseInput,
  type UpdateInformedConsentDraftInput,
} from "../../shared/api/clinical-documents";
import { formatDocumentError } from "./document-helpers";
import { sanitizeDocumentEncounterId } from "./document-prefill";
import { formatClinicalKnownDate } from "./record-helpers";
import { parseTeethFdiInput } from "./report-helpers";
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

function optTrim(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export default function ClinicalInformedConsentEditorModal({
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
  const isEditing = mode === "edit" && Boolean(editingView);
  const sourceDoc = isEditing ? editingView?.visible : prefillFrom;

  const [appointmentId, setAppointmentId] = useState("");
  const [encounterId, setEncounterId] = useState("");
  const [initialEncounterId, setInitialEncounterId] = useState("");
  const [procedureName, setProcedureName] = useState("");
  const [teethFdiInput, setTeethFdiInput] = useState("");
  const [specificRisks, setSpecificRisks] = useState("");
  const [alternativesDiscussed, setAlternativesDiscussed] = useState("");
  const [generalInstructions, setGeneralInstructions] = useState("");
  const [invalidField, setInvalidField] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const procedureRef = useRef<HTMLInputElement>(null);
  const teethRef = useRef<HTMLInputElement>(null);
  const risksRef = useRef<HTMLTextAreaElement>(null);
  const busyRef = useRef(false);
  const wasOpenRef = useRef(false);

  const visibleAppointments = useMemo(
    () =>
      appointments.filter((row) => {
        const s = row.provisional?.state ?? row.accepted?.state;
        return Boolean(s && s.status !== "cancelled");
      }),
    [appointments],
  );

  const visibleEncounters = useMemo(
    () =>
      encounters.filter((row) => {
        const s = row.provisional?.state ?? row.accepted?.state;
        return Boolean(
          s && s.recordStatus !== "entered-in-error" && !s.isAdolescentConfidential,
        );
      }),
    [encounters],
  );

  useEffect(() => {
    const opening = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!opening) return;
    setError(null);
    setInvalidField(null);
    setSaving(false);
    setConfirmDiscard(false);
    const initEncounterId = sanitizeDocumentEncounterId(
      sourceDoc?.encounterId,
      encounters,
      canReadEncounters,
    );
    setInitialEncounterId(initEncounterId);
    if (sourceDoc) {
      setAppointmentId(sourceDoc.appointmentId ?? "");
      setEncounterId(initEncounterId);
      setProcedureName(sourceDoc.procedureName ?? "");
      setTeethFdiInput(sourceDoc.teethFdi?.join(", ") ?? "");
      setSpecificRisks(sourceDoc.specificRisks ?? "");
      setAlternativesDiscussed(sourceDoc.alternativesDiscussed ?? "");
      setGeneralInstructions(sourceDoc.generalInstructions ?? "");
    } else {
      setAppointmentId(initialAppointmentId ?? "");
      setEncounterId("");
      setProcedureName("");
      setTeethFdiInput("");
      setSpecificRisks("");
      setAlternativesDiscussed("");
      setGeneralInstructions("");
    }
  }, [open, sourceDoc, initialAppointmentId, encounters, canReadEncounters]);

  function resolveEditBase(): DraftBaseInput | null {
    if (!editingView) return null;
    if (editingView.provisional?.operationId) {
      return { kind: "local_operation", operationId: editingView.provisional.operationId };
    }
    if (editingView.accepted) {
      return { kind: "accepted", version: editingView.accepted.version };
    }
    return null;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current || saving) return;

    const trimmedProc = procedureName.trim();
    if (!trimmedProc) {
      setInvalidField("procedureName");
      setError("Indique el procedimiento propuesto.");
      procedureRef.current?.focus();
      return;
    }

    const parsedTeeth = parseTeethFdiInput(teethFdiInput);
    if (!parsedTeeth.ok) {
      setInvalidField("teethFdi");
      setError(parsedTeeth.error);
      teethRef.current?.focus();
      return;
    }

    const trimmedRisks = specificRisks.trim();
    if (!trimmedRisks) {
      setInvalidField("specificRisks");
      setError("Describa los riesgos específicos informados.");
      risksRef.current?.focus();
      return;
    }

    busyRef.current = true;
    setSaving(true);
    setError(null);
    setInvalidField(null);

    try {
      const nextAppt = appointmentId.trim() || null;
      const nextEncounter = encounterId.trim() || null;
      const nextAlternatives = optTrim(alternativesDiscussed);
      const nextInstructions = optTrim(generalInstructions);

      if (isEditing && editingView) {
        const base = resolveEditBase();
        if (!base) {
          setError("No se encontró una base de edición válida para el borrador.");
          setSaving(false);
          return;
        }
        const current = editingView.visible;
        const patch: UpdateInformedConsentDraftInput = {};
        if (nextAppt !== (current.appointmentId ?? null)) patch.appointmentId = nextAppt;
        if (nextEncounter !== (current.encounterId ?? null)) patch.encounterId = nextEncounter;
        if (trimmedProc !== (current.procedureName ?? "")) patch.procedureName = trimmedProc;
        const prevTeeth = (current.teethFdi ?? []).join(",");
        const nextTeeth = (parsedTeeth.teeth ?? []).join(",");
        if (nextTeeth !== prevTeeth) patch.teethFdi = parsedTeeth.teeth;
        if (trimmedRisks !== (current.specificRisks ?? "")) patch.specificRisks = trimmedRisks;
        if (nextAlternatives !== (current.alternativesDiscussed ?? null)) {
          patch.alternativesDiscussed = nextAlternatives;
        }
        if (nextInstructions !== (current.generalInstructions ?? null)) {
          patch.generalInstructions = nextInstructions;
        }

        if (Object.keys(patch).length === 0) {
          onClose();
          return;
        }

        const saved = await updateInformedConsentDraft({
          documentId: current.id,
          base,
          patch,
        });
        onSaved(saved, "Borrador de consentimiento informado actualizado.");
      } else {
        const saved = await createInformedConsentDraft({
          patientId,
          appointmentId: nextAppt,
          encounterId: nextEncounter,
          procedureName: trimmedProc,
          teethFdi: parsedTeeth.teeth,
          specificRisks: trimmedRisks,
          alternativesDiscussed: nextAlternatives,
          generalInstructions: nextInstructions,
        });
        onSaved(saved, "Borrador de consentimiento informado guardado.");
      }
    } catch (err: unknown) {
      setError(formatDocumentError(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  const consentDirty =
    open &&
    (sourceDoc
      ? appointmentId !== (sourceDoc.appointmentId ?? "") ||
        encounterId !== initialEncounterId ||
        procedureName !== (sourceDoc.procedureName ?? "") ||
        teethFdiInput !== (sourceDoc.teethFdi?.join(", ") ?? "") ||
        specificRisks !== (sourceDoc.specificRisks ?? "") ||
        alternativesDiscussed !== (sourceDoc.alternativesDiscussed ?? "") ||
        generalInstructions !== (sourceDoc.generalInstructions ?? "")
      : appointmentId !== (initialAppointmentId ?? "") ||
        encounterId !== "" ||
        procedureName !== "" ||
        teethFdiInput !== "" ||
        specificRisks !== "" ||
        alternativesDiscussed !== "" ||
        generalInstructions !== "");

  function requestClose() {
    if (saving) return;
    if (consentDirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    onClose();
  }

  return (
    <Modal
      open={open}
      title={
        isEditing
          ? "Editar consentimiento informado"
          : "Nuevo consentimiento informado (privado)"
      }
      onClose={requestClose}
      maxWidth={680}
    >
      <p className="notice small">
        <ShieldCheck size={16} aria-hidden="true" />{" "}
        Documento clínico privado: no se comparte en el Portal del Paciente.
      </p>

      <form
        id={`${formId}-consent`}
        className="clinical-editor-form"
        onSubmit={handleSubmit}
        noValidate
      >
        {error && (
          <p id={`${formId}-error`} className="notice" role="alert">
            <WarningCircle size={16} aria-hidden="true" /> {error}
          </p>
        )}

        <div className="field">
          <label htmlFor={`${formId}-procedure`}>
            Procedimiento propuesto <span aria-hidden="true">*</span>
          </label>
          <input
            ref={procedureRef}
            id={`${formId}-procedure`}
            name="procedureName"
            type="text"
            maxLength={300}
            required
            aria-invalid={invalidField === "procedureName"}
            aria-describedby={invalidField === "procedureName" ? `${formId}-error` : undefined}
            value={procedureName}
            onChange={(e) => {
              setProcedureName(e.target.value);
              if (invalidField === "procedureName") setInvalidField(null);
            }}
            placeholder="Ej. Endodoncia unirradicular / Exodoncia simple"
          />
        </div>

        <div className="field">
          <label htmlFor={`${formId}-teeth`}>Piezas FDI involucradas (opcional)</label>
          <input
            ref={teethRef}
            id={`${formId}-teeth`}
            name="teethFdi"
            type="text"
            aria-invalid={invalidField === "teethFdi"}
            aria-describedby={invalidField === "teethFdi" ? `${formId}-error` : undefined}
            value={teethFdiInput}
            onChange={(e) => {
              setTeethFdiInput(e.target.value);
              if (invalidField === "teethFdi") setInvalidField(null);
            }}
            placeholder="Ej. 16, 46"
          />
        </div>

        <div className="field">
          <label htmlFor={`${formId}-risks`}>
            Riesgos específicos informados <span aria-hidden="true">*</span>
          </label>
          <textarea
            ref={risksRef}
            id={`${formId}-risks`}
            name="specificRisks"
            rows={3}
            maxLength={2000}
            required
            aria-invalid={invalidField === "specificRisks"}
            aria-describedby={invalidField === "specificRisks" ? `${formId}-error` : undefined}
            value={specificRisks}
            onChange={(e) => {
              setSpecificRisks(e.target.value);
              if (invalidField === "specificRisks") setInvalidField(null);
            }}
            placeholder="Detalle los riesgos propios del procedimiento explicados al paciente"
          />
        </div>

        <div className="field">
          <label htmlFor={`${formId}-alternatives`}>Alternativas explicadas (opcional)</label>
          <textarea
            id={`${formId}-alternatives`}
            name="alternativesDiscussed"
            rows={2}
            maxLength={1500}
            value={alternativesDiscussed}
            onChange={(e) => setAlternativesDiscussed(e.target.value)}
            placeholder="Ej. Seguimiento expectante o alternativa restauradora"
          />
        </div>

        <div className="field">
          <label htmlFor={`${formId}-instructions`}>Indicaciones generales (opcional)</label>
          <textarea
            id={`${formId}-instructions`}
            name="generalInstructions"
            rows={2}
            maxLength={1000}
            value={generalInstructions}
            onChange={(e) => setGeneralInstructions(e.target.value)}
            placeholder="Cuidados previos o posteriores relevantes"
          />
        </div>

        <div className="clinical-editor-grid">
          {visibleAppointments.length > 0 && (
            <div className="field">
              <label htmlFor={`${formId}-appointment`}>Cita vinculada (opcional)</label>
              <Select
                id={`${formId}-appointment`}
                name="appointmentId"
                value={appointmentId}
                onChange={(e) => setAppointmentId(e.target.value)}
              >
                <option value="">Sin cita asociada</option>
                {visibleAppointments.map((row) => {
                  const s = row.provisional?.state ?? row.accepted?.state;
                  if (!s) return null;
                  return (
                    <option key={s.appointmentId} value={s.appointmentId}>
                      {formatClinicalKnownDate(s.startsAt, zone)} · {s.bookingReason || s.serviceName || "Cita"}
                    </option>
                  );
                })}
              </Select>
            </div>
          )}

          {visibleEncounters.length > 0 && (
            <div className="field">
              <label htmlFor={`${formId}-encounter`}>Consulta vinculada (opcional)</label>
              <Select
                id={`${formId}-encounter`}
                name="encounterId"
                value={encounterId}
                onChange={(e) => setEncounterId(e.target.value)}
              >
                <option value="">Sin consulta asociada</option>
                {visibleEncounters.map((row) => {
                  const s = row.provisional?.state ?? row.accepted?.state;
                  if (!s) return null;
                  return (
                    <option key={s.encounterId} value={s.encounterId}>
                      {formatClinicalKnownDate(s.occurredAt, zone)} · {s.reason || "Consulta"}
                    </option>
                  );
                })}
              </Select>
            </div>
          )}
        </div>

        {confirmDiscard && (
          <p className="notice small">
            Hay cambios sin guardar. Presione "Descartar cambios" para cerrar o siga editando.
          </p>
        )}

        <div className="dialog-actions">
          {confirmDiscard && (
            <button
              type="button"
              className="btn btn--danger"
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
            onClick={() => (confirmDiscard ? setConfirmDiscard(false) : requestClose())}
            disabled={saving}
          >
            {confirmDiscard ? "Seguir editando" : "Cancelar"}
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? "Guardando..." : isEditing ? "Guardar cambios" : "Guardar borrador"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

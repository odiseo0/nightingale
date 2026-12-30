import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { BookOpenText, WarningCircle } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import type { AppointmentState, EntityRow as AppointmentRow } from "../../shared/api/appointments";
import type { EncounterState, EntityView as ClinicalEntityView } from "../../shared/api/clinical";
import {
  createParentGuidanceDraft,
  updateParentGuidanceDraft,
  type ClinicalDocumentState,
  type ClinicalDocumentView,
  type DocumentDraftSaved,
  type DraftBaseInput,
  type UpdateParentGuidanceDraftInput,
} from "../../shared/api/clinical-documents";
import { formatDocumentError } from "./document-helpers";
import { sanitizeDocumentEncounterId } from "./document-prefill";
import {
  ageDaysOn,
  PARENT_GUIDANCE_PRESETS,
  recommendedGuidancePresetId,
  type ParentGuidancePreset,
} from "./pediatric-helpers";
import { civilToday } from "../appointments/presentation";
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
  onClose: () => void;
  onSaved: (saved: DocumentDraftSaved, message: string) => void;
}

function optTrim(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export default function ClinicalParentGuidanceEditorModal({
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
  onClose,
  onSaved,
}: Props) {
  const formId = useId();
  const isEditing = mode === "edit" && Boolean(editingView);
  const sourceDoc = isEditing ? editingView?.visible : prefillFrom;

  const [appointmentId, setAppointmentId] = useState("");
  const [encounterId, setEncounterId] = useState("");
  const [initialEncounterId, setInitialEncounterId] = useState("");
  const [safetyNettingNotes, setSafetyNettingNotes] = useState("");
  const [anticipatoryGuidanceNotes, setAnticipatoryGuidanceNotes] = useState("");
  const [generalInstructions, setGeneralInstructions] = useState("");
  const [invalidField, setInvalidField] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const ageDays = ageDaysOn(birthDate, civilToday(zone));
  const [selectedPresetId, setSelectedPresetId] = useState<ParentGuidancePreset["id"]>(() =>
    recommendedGuidancePresetId(ageDays),
  );

  const safetyRef = useRef<HTMLTextAreaElement>(null);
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
    setSelectedPresetId(recommendedGuidancePresetId(ageDays));
    const initEncounterId = sanitizeDocumentEncounterId(
      sourceDoc?.encounterId,
      encounters,
      canReadEncounters,
    );
    setInitialEncounterId(initEncounterId);
    if (sourceDoc) {
      setAppointmentId(sourceDoc.appointmentId ?? "");
      setEncounterId(initEncounterId);
      setSafetyNettingNotes(sourceDoc.safetyNettingNotes ?? "");
      setAnticipatoryGuidanceNotes(sourceDoc.anticipatoryGuidanceNotes ?? "");
      setGeneralInstructions(sourceDoc.generalInstructions ?? "");
    } else {
      setAppointmentId(initialAppointmentId ?? "");
      setEncounterId("");
      setSafetyNettingNotes("");
      setAnticipatoryGuidanceNotes("");
      setGeneralInstructions("");
    }
  }, [open, sourceDoc, initialAppointmentId, ageDays, encounters, canReadEncounters]);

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

    const nextSafety = optTrim(safetyNettingNotes);
    const nextAnticipatory = optTrim(anticipatoryGuidanceNotes);
    const nextInstructions = optTrim(generalInstructions);

    if (!nextSafety && !nextAnticipatory) {
      setInvalidField("safetyNettingNotes");
      setError("Indique al menos signos de alarma o guías anticipatorias.");
      safetyRef.current?.focus();
      return;
    }

    busyRef.current = true;
    setSaving(true);
    setError(null);
    setInvalidField(null);

    try {
      const nextAppt = appointmentId.trim() || null;
      const nextEncounter = encounterId.trim() || null;

      if (isEditing && editingView) {
        const base = resolveEditBase();
        if (!base) {
          setError("No se encontró una base de edición válida para el borrador.");
          setSaving(false);
          return;
        }
        const current = editingView.visible;
        const patch: UpdateParentGuidanceDraftInput = {};
        if (nextAppt !== (current.appointmentId ?? null)) patch.appointmentId = nextAppt;
        if (nextEncounter !== (current.encounterId ?? null)) patch.encounterId = nextEncounter;
        if (nextSafety !== (current.safetyNettingNotes ?? null)) {
          patch.safetyNettingNotes = nextSafety;
        }
        if (nextAnticipatory !== (current.anticipatoryGuidanceNotes ?? null)) {
          patch.anticipatoryGuidanceNotes = nextAnticipatory;
        }
        if (nextInstructions !== (current.generalInstructions ?? null)) {
          patch.generalInstructions = nextInstructions;
        }

        if (Object.keys(patch).length === 0) {
          onClose();
          return;
        }

        const saved = await updateParentGuidanceDraft({
          documentId: current.id,
          base,
          patch,
        });
        onSaved(saved, "Borrador de guía para padres actualizado.");
      } else {
        const saved = await createParentGuidanceDraft({
          patientId,
          appointmentId: nextAppt,
          encounterId: nextEncounter,
          safetyNettingNotes: nextSafety,
          anticipatoryGuidanceNotes: nextAnticipatory,
          generalInstructions: nextInstructions,
        });
        onSaved(saved, "Borrador de guía para padres guardado.");
      }
    } catch (err: unknown) {
      setError(formatDocumentError(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  const guidanceDirty =
    open &&
    (sourceDoc
      ? appointmentId !== (sourceDoc.appointmentId ?? "") ||
        encounterId !== initialEncounterId ||
        safetyNettingNotes !== (sourceDoc.safetyNettingNotes ?? "") ||
        anticipatoryGuidanceNotes !== (sourceDoc.anticipatoryGuidanceNotes ?? "") ||
        generalInstructions !== (sourceDoc.generalInstructions ?? "")
      : appointmentId !== (initialAppointmentId ?? "") ||
        encounterId !== "" ||
        safetyNettingNotes !== "" ||
        anticipatoryGuidanceNotes !== "" ||
        generalInstructions !== "");

  function requestClose() {
    if (saving) return;
    if (guidanceDirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    onClose();
  }

  return (
    <Modal
      open={open}
      title={isEditing ? "Editar guía para padres" : "Nueva guía para padres"}
      onClose={requestClose}
      maxWidth={680}
    >
      <p className="notice small">
        <BookOpenText size={16} aria-hidden="true" />{" "}
        Orientación escrita para cuidadores: signos de alarma y guías anticipatorias.
      </p>

      <form
        id={`${formId}-guidance`}
        className="clinical-editor-form"
        onSubmit={handleSubmit}
        noValidate
      >
        {error && (
          <p id={`${formId}-error`} className="notice" role="alert">
            <WarningCircle size={16} aria-hidden="true" /> {error}
          </p>
        )}

        <fieldset className="specialty-modules-group">
          <legend>Plantillas sugeridas por edad (inserción manual editable)</legend>
          <div className="clinical-editor-grid">
            <div className="field">
              <label htmlFor={`${formId}-preset`}>Grupo de edad</label>
              <Select
                id={`${formId}-preset`}
                value={selectedPresetId}
                onChange={(e) =>
                  setSelectedPresetId(e.target.value as ParentGuidancePreset["id"])
                }
              >
                {PARENT_GUIDANCE_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label} ({preset.ageRange})
                  </option>
                ))}
              </Select>
            </div>
            <div className="field">
              <span>Acción</span>
              <button
                type="button"
                className="btn small-button"
                onClick={() => {
                  const preset = PARENT_GUIDANCE_PRESETS.find(
                    (p) => p.id === selectedPresetId,
                  );
                  if (!preset) return;
                  const append = (prev: string, next: string, max: number) =>
                    (prev.trim() ? `${prev.trim()}\n${next}` : next).slice(0, max);
                  setSafetyNettingNotes((prev) =>
                    append(prev, preset.safetyNettingNotes, 2000),
                  );
                  setAnticipatoryGuidanceNotes((prev) =>
                    append(prev, preset.anticipatoryGuidanceNotes, 2000),
                  );
                  setGeneralInstructions((prev) =>
                    append(prev, preset.generalInstructions, 1000),
                  );
                  if (invalidField === "safetyNettingNotes") setInvalidField(null);
                }}
              >
                <BookOpenText size={14} aria-hidden="true" />
                Insertar plantilla editable
              </button>
            </div>
          </div>
        </fieldset>

        <div className="field">
          <label htmlFor={`${formId}-safety`}>Signos de alarma (cuándo acudir de inmediato)</label>
          <textarea
            ref={safetyRef}
            id={`${formId}-safety`}
            name="safetyNettingNotes"
            rows={3}
            maxLength={2000}
            aria-invalid={invalidField === "safetyNettingNotes"}
            aria-describedby={invalidField === "safetyNettingNotes" ? `${formId}-error` : undefined}
            value={safetyNettingNotes}
            onChange={(e) => {
              setSafetyNettingNotes(e.target.value);
              if (invalidField === "safetyNettingNotes") setInvalidField(null);
            }}
            placeholder="Ej. Dificultad respiratoria, decaimiento marcado, rechazo total de líquidos o fiebre persistente"
          />
        </div>

        <div className="field">
          <label htmlFor={`${formId}-anticipatory`}>Guías anticipatorias por edad</label>
          <textarea
            id={`${formId}-anticipatory`}
            name="anticipatoryGuidanceNotes"
            rows={3}
            maxLength={2000}
            aria-invalid={invalidField === "safetyNettingNotes"}
            aria-describedby={invalidField === "safetyNettingNotes" ? `${formId}-error` : undefined}
            value={anticipatoryGuidanceNotes}
            onChange={(e) => {
              setAnticipatoryGuidanceNotes(e.target.value);
              if (invalidField === "safetyNettingNotes") setInvalidField(null);
            }}
            placeholder="Ej. Hidratación fraccionada, sueño seguro, prevención de caídas o próxima vacuna"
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
            placeholder="Cuidados cotidianos o seguimiento en el hogar"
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
          <p className="notice small" role="status">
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

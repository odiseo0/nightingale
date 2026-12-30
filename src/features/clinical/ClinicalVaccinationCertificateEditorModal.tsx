import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { ShieldCheck, Syringe, WarningCircle } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import type { AppointmentState, EntityRow as AppointmentRow } from "../../shared/api/appointments";
import type { EncounterState, EntityView as ClinicalEntityView } from "../../shared/api/clinical";
import {
  createVaccinationCertificateDraft,
  updateVaccinationCertificateDraft,
  type ClinicalDocumentState,
  type ClinicalDocumentView,
  type DocumentDraftSaved,
  type DraftBaseInput,
  type ScheduleProfile,
  type UpdateVaccinationCertificateDraftInput,
} from "../../shared/api/clinical-documents";
import { formatDocumentError } from "./document-helpers";
import { sanitizeDocumentEncounterId } from "./document-prefill";
import { formatClinicalKnownDate } from "./record-helpers";

interface Props {
  open: boolean;
  patientId: string;
  zone: string;
  locationCountry?: string | null;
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

export default function ClinicalVaccinationCertificateEditorModal({
  open,
  patientId,
  zone,
  locationCountry = null,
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

  const defaultProfile: ScheduleProfile =
    locationCountry?.trim().toUpperCase() === "VE" ? "ve_pai_svpp" : "cdc_cdsi";
  const [appointmentId, setAppointmentId] = useState("");
  const [encounterId, setEncounterId] = useState("");
  const [initialEncounterId, setInitialEncounterId] = useState("");
  const [scheduleProfile, setScheduleProfile] = useState<ScheduleProfile>(defaultProfile);
  const [generalInstructions, setGeneralInstructions] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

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
      setScheduleProfile(sourceDoc.scheduleProfile ?? defaultProfile);
      setGeneralInstructions(sourceDoc.generalInstructions ?? "");
    } else {
      setAppointmentId(initialAppointmentId ?? "");
      setEncounterId("");
      setScheduleProfile(defaultProfile);
      setGeneralInstructions("");
    }
  }, [open, sourceDoc, initialAppointmentId, defaultProfile, encounters, canReadEncounters]);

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

    busyRef.current = true;
    setSaving(true);
    setError(null);

    try {
      const nextAppt = appointmentId.trim() || null;
      const nextEncounter = encounterId.trim() || null;
      const nextInstructions = optTrim(generalInstructions);

      if (isEditing && editingView) {
        const base = resolveEditBase();
        if (!base) {
          setError("No se encontró una base de edición válida para el borrador.");
          setSaving(false);
          return;
        }
        const current = editingView.visible;
        const patch: UpdateVaccinationCertificateDraftInput = {};
        if (nextAppt !== (current.appointmentId ?? null)) patch.appointmentId = nextAppt;
        if (nextEncounter !== (current.encounterId ?? null)) patch.encounterId = nextEncounter;
        if (scheduleProfile !== (current.scheduleProfile ?? defaultProfile)) {
          patch.scheduleProfile = scheduleProfile;
        }
        if (nextInstructions !== (current.generalInstructions ?? null)) {
          patch.generalInstructions = nextInstructions;
        }
        if (Object.keys(patch).length === 0) {
          onClose();
          return;
        }
        const saved = await updateVaccinationCertificateDraft({
          documentId: current.id,
          base,
          patch,
        });
        onSaved(saved, "Borrador de certificado vacunal actualizado.");
      } else {
        const saved = await createVaccinationCertificateDraft({
          patientId,
          appointmentId: nextAppt,
          encounterId: nextEncounter,
          scheduleProfile,
          generalInstructions: nextInstructions,
        });
        onSaved(saved, "Borrador de certificado vacunal guardado.");
      }
    } catch (err: unknown) {
      setError(formatDocumentError(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  const isDirty =
    open &&
    (sourceDoc
      ? appointmentId !== (sourceDoc.appointmentId ?? "") ||
        encounterId !== initialEncounterId ||
        scheduleProfile !== (sourceDoc.scheduleProfile ?? defaultProfile) ||
        generalInstructions !== (sourceDoc.generalInstructions ?? "")
      : appointmentId !== (initialAppointmentId ?? "") ||
        encounterId !== "" ||
        scheduleProfile !== defaultProfile ||
        generalInstructions !== "");

  function requestClose() {
    if (saving) return;
    if (isDirty && !confirmDiscard) {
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
          ? "Editar certificado de vacunación"
          : "Nuevo certificado de vacunación"
      }
      onClose={requestClose}
      maxWidth={620}
    >
      <p className="notice small">
        <ShieldCheck size={16} aria-hidden="true" />{" "}
        El borrador se guarda sin conexión. Emitir el certificado (congelar dosis válidas,
        asignar número oficial <strong className="tabular-nums">VAC-YYYY-000001</strong> y
        generar PDF con QR mínimo no-PHI) requiere conexión con Nightingale API. Documento
        estrictamente privado: no se comparte en el Portal del Paciente ni por WhatsApp.
      </p>

      <form
        id={`${formId}-vac-cert`}
        className="clinical-editor-form"
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
      >
        {error && (
          <p className="notice" role="alert">
            <WarningCircle size={16} aria-hidden="true" /> {error}
          </p>
        )}

        <div className="field">
          <label htmlFor={`${formId}-profile`}>Esquema de referencia a certificar</label>
          <Select
            id={`${formId}-profile`}
            name="scheduleProfile"
            value={scheduleProfile}
            onChange={(e) => setScheduleProfile(e.target.value as ScheduleProfile)}
          >
            <option value="ve_pai_svpp">PAI Venezuela (MPPS) + SVPP (2026)</option>
            <option value="cdc_cdsi">CDC CDSi (2026)</option>
          </Select>
        </div>

        <div className="field">
          <label htmlFor={`${formId}-instructions`}>
            Observaciones generales (opcional)
          </label>
          <textarea
            id={`${formId}-instructions`}
            name="generalInstructions"
            rows={3}
            maxLength={1000}
            value={generalInstructions}
            onChange={(e) => setGeneralInstructions(e.target.value)}
            placeholder="Ej. Certificado emitido para constancia escolar o viaje. Próximo refuerzo según carné."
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
              <label htmlFor={`${formId}-encounter`}>Atención vinculada (opcional)</label>
              <Select
                id={`${formId}-encounter`}
                name="encounterId"
                value={encounterId}
                onChange={(e) => setEncounterId(e.target.value)}
              >
                <option value="">Sin atención asociada</option>
                {visibleEncounters.map((row) => {
                  const s = row.provisional?.state ?? row.accepted?.state;
                  if (!s) return null;
                  return (
                    <option key={s.encounterId} value={s.encounterId}>
                      {formatClinicalKnownDate(s.occurredAt, zone)} · {s.reason || "Atención"}
                    </option>
                  );
                })}
              </Select>
            </div>
          )}
        </div>

        {confirmDiscard && (
          <div className="notice small" role="alert">
            <span>Hay cambios sin guardar. ¿Desea descartar el borrador?</span>
            <div className="group">
              <button
                type="button"
                className="btn small-button"
                onClick={() => setConfirmDiscard(false)}
              >
                Seguir editando
              </button>
              <button
                type="button"
                className="btn small-button"
                onClick={() => {
                  setConfirmDiscard(false);
                  onClose();
                }}
              >
                Descartar
              </button>
            </div>
          </div>
        )}

        <div className="dialog-actions">
          <button
            type="button"
            className="btn"
            disabled={saving}
            onClick={requestClose}
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="btn btn--primary"
            disabled={saving}
          >
            <Syringe size={14} aria-hidden="true" />
            {saving
              ? "Guardando…"
              : isEditing
                ? "Guardar cambios"
                : "Guardar borrador"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

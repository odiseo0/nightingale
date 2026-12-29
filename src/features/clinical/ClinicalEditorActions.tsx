import type { MutableRefObject } from "react";
import { Link } from "react-router-dom";
import { avatarToneFor, initialsFor } from "../../app/navigation";
import type { ClinicalSectionKey } from "./presentation";
import { useLinkedAppointmentCheckout } from "./useLinkedAppointmentCheckout";

interface ClinicalEditorPatientBarProps {
  patientId: string;
  patientName: string;
  identityLine: string;
  sectionKey: ClinicalSectionKey;
}

/** Cabecera de identidad del paciente en `ClinicalEditorPage`. */
export function ClinicalEditorPatientBar({
  patientId,
  patientName,
  identityLine,
  sectionKey,
}: ClinicalEditorPatientBarProps) {
  return (
    <div className="clinical-patient-bar">
      <header className="profile-header">
        <div className="profile-identity">
          <span
            className={`avatar avatar--tone-${avatarToneFor(patientId)}`}
            aria-hidden="true"
          >
            {initialsFor(patientName)}
          </span>
          <div>
            <h1 id="page-title" tabIndex={-1}>
              {patientName}
            </h1>
            {identityLine && <p className="clinical-identity-meta">{identityLine}</p>}
          </div>
        </div>

        <Link className="btn" to={`/paciente/${patientId}/clinica?seccion=${sectionKey}`}>
          Cancelar
        </Link>
      </header>
    </div>
  );
}

interface ClinicalEditorActionsProps {
  patientId: string;
  sectionKey: ClinicalSectionKey;
  isEditing: boolean;
  dirty: boolean;
  readOnly?: boolean;
  status: "idle" | "saving" | "saved" | "error";
  busyRef: MutableRefObject<boolean>;
  linkedAppointmentId: string;
  canCheckoutAppointment: boolean;
  onStatusChange: (status: "idle" | "saving" | "saved" | "error") => void;
  onErrorChange: (message: string) => void;
}

/** Barra de acciones de `ClinicalEditorPage` con checkout opcional de la cita vinculada. */
export function ClinicalEditorActions({
  patientId,
  sectionKey,
  isEditing,
  dirty,
  readOnly = false,
  status,
  busyRef,
  linkedAppointmentId,
  canCheckoutAppointment,
  onStatusChange,
  onErrorChange,
}: ClinicalEditorActionsProps) {
  const { canNotifyReceptionCheckout, executeCheckout } = useLinkedAppointmentCheckout({
    active: sectionKey === "encounters",
    patientId,
    appointmentId: linkedAppointmentId,
    canCheckout: canCheckoutAppointment,
  });

  async function handleCheckout() {
    if (busyRef.current || !linkedAppointmentId) return;
    if (dirty) {
      onStatusChange("error");
      onErrorChange("Guarda los cambios de la atención antes de registrar la salida.");
      return;
    }
    busyRef.current = true;
    onStatusChange("saving");
    onErrorChange("");
    try {
      const result = await executeCheckout(linkedAppointmentId);
      if (!result.ok) {
        onStatusChange("error");
        onErrorChange(result.error ?? "No se pudo registrar la salida.");
        return;
      }
      onStatusChange("saved");
    } finally {
      busyRef.current = false;
    }
  }

  const submitLabel =
    isEditing && (sectionKey === "encounters" || sectionKey === "notes")
      ? "Revisar cambios"
      : sectionKey === "notes"
        ? "Guardar nota"
        : sectionKey === "encounters"
          ? "Guardar atención"
          : "Guardar";

  return (
    <div className="form-actions clinical-editor-actions">
      <Link
        className="btn"
        to={`/paciente/${patientId}/clinica?seccion=${sectionKey}`}
      >
        Volver
      </Link>
      {canNotifyReceptionCheckout && (
        <button
          type="button"
          className="btn"
          disabled={status === "saving"}
          onClick={() => void handleCheckout()}
        >
          Finalizar y avisar a recepción
        </button>
      )}
      <button
        type="submit"
        className="btn btn--primary"
        disabled={status === "saving" || readOnly}
      >
        {submitLabel}
      </button>
    </div>
  );
}

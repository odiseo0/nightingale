import type { ReactNode, RefObject } from "react";
import { CircleNotch, Warning } from "@phosphor-icons/react";

export function PatientFormFooter({
  editMode,
  inlineInBooking,
  canBook,
  saving,
  createdPatientId,
  progress,
  statusMessage,
  formError,
  statusConfirmSlot,
  confirmDiscard,
  confirmLeaveOrphan,
  leftActions,
  errorRef,
  discardSafeBtnRef,
  orphanSafeBtnRef,
  onCancelDiscard,
  onConfirmDiscard,
  onKeepOrphanOpen,
  onLeaveOrphan,
  onRequestCancel,
  onSaveAndBook,
  onSavePrimary,
}: {
  editMode: boolean;
  inlineInBooking: boolean;
  canBook: boolean;
  saving: boolean;
  createdPatientId: string | null;
  progress: string | null;
  statusMessage: string | null;
  formError: string | null;
  statusConfirmSlot: ReactNode;
  confirmDiscard: boolean;
  confirmLeaveOrphan: boolean;
  leftActions: ReactNode;
  errorRef: RefObject<HTMLParagraphElement | null>;
  discardSafeBtnRef: RefObject<HTMLButtonElement | null>;
  orphanSafeBtnRef: RefObject<HTMLButtonElement | null>;
  onCancelDiscard?: () => void;
  onConfirmDiscard?: () => void;
  onKeepOrphanOpen: () => void;
  onLeaveOrphan: () => void;
  onRequestCancel: () => void;
  onSaveAndBook: () => void;
  onSavePrimary: () => void;
}) {
  return (
    <>
      {progress && (
        <p className="small muted" role="status">
          <CircleNotch size={16} className="spin" aria-hidden="true" /> {progress}
        </p>
      )}

      {statusMessage && (
        <div className="notice" role="status">
          <p>{statusMessage}</p>
        </div>
      )}

      {formError && (
        <p
          ref={errorRef}
          className="form-error patient-wizard-alert"
          role="alert"
          tabIndex={-1}
        >
          <Warning size={14} aria-hidden="true" />
          <span>{formError}</span>
        </p>
      )}

      {statusConfirmSlot}

      {confirmDiscard ? (
        <div className="booking-discard-bar" role="alertdialog" aria-label="¿Descartar los cambios?">
          <span>
            {createdPatientId
              ? "La ficha del paciente ya fue guardada; solo falta completar el representante."
              : "¿Descartar los datos ingresados?"}
          </span>
          <div className="toolbar">
            <button
              ref={discardSafeBtnRef}
              type="button"
              className="btn btn--primary"
              onClick={onCancelDiscard}
            >
              {createdPatientId ? "Seguir completando" : "Seguir editando"}
            </button>
            <button type="button" className="btn" onClick={onConfirmDiscard}>
              {createdPatientId ? "Cerrar sin representante" : "Descartar"}
            </button>
          </div>
        </div>
      ) : confirmLeaveOrphan ? (
        <div
          className="booking-discard-bar"
          role="alertdialog"
          aria-label="La ficha del menor ya se guardó"
        >
          <span>La ficha del menor ya quedó guardada en este equipo sin contacto responsable.</span>
          <div className="toolbar">
            <button
              ref={orphanSafeBtnRef}
              type="button"
              className="btn btn--primary"
              onClick={onKeepOrphanOpen}
            >
              Seguir completando responsable
            </button>
            <button type="button" className="btn" onClick={onLeaveOrphan}>
              {inlineInBooking ? "Volver a la cita sin responsable" : "Salir sin responsable"}
            </button>
          </div>
        </div>
      ) : editMode ? (
        <div className="panel profile-editor-actions">
          <div>{leftActions}</div>
          <div className="profile-editor-actions__right">
            <button type="button" className="btn" disabled={saving} onClick={onRequestCancel}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? (
                <>
                  <CircleNotch size={16} className="spin" aria-hidden="true" />
                  Guardando…
                </>
              ) : (
                "Guardar cambios"
              )}
            </button>
          </div>
        </div>
      ) : (
        <div className="form-actions">
          <button type="button" className="btn" disabled={saving} onClick={onRequestCancel}>
            Cancelar
          </button>
          {!inlineInBooking && canBook && (
            <button
              type="button"
              className="btn"
              disabled={saving}
              onClick={onSaveAndBook}
            >
              Guardar y agendar cita
            </button>
          )}
          <button
            type="submit"
            className="btn btn--primary"
            disabled={saving}
            onClick={onSavePrimary}
          >
            {saving ? (
              <>
                <CircleNotch size={16} className="spin" aria-hidden="true" />
                Guardando…
              </>
            ) : inlineInBooking ? (
              "Registrar y seleccionar"
            ) : (
              "Guardar paciente"
            )}
          </button>
        </div>
      )}
    </>
  );
}

import { useEffect, useState } from "react";
import Modal from "../../components/primitives/Modal";
import { useOptionalSessionAccess } from "../../app/SessionAccessContext";
import {
  visibleOf,
  type AppointmentState,
  type BookingContext,
  type EntityRow,
} from "../../shared/api/appointments";
import { patientNameOf } from "./presentation";
import AppointmentDetail from "./AppointmentDetail";
import BookingForm from "./BookingForm";
import RescheduleForm from "./RescheduleForm";

export interface BookingModalRequest {
  patientId?: string | null;
  date?: string | null;
  startClock?: string | null;
  endClock?: string | null;
}

interface Props {
  zone: string;
  context: BookingContext | null;
  showProfessional?: boolean;
  bookingRequest: BookingModalRequest | null;
  detailAppointmentId: string | null;
  onCloseBooking: () => void;
  onCloseDetail: () => void;
  onOpenBooking: (request: BookingModalRequest) => void;
  onMutated: (message?: string) => void;
  onBookingSaved?: (newId: string | null, savedCivil: string) => void;
  onRescheduleSaved?: (newCivil: string, targetAppointmentId: string | null) => void;
}

/** Host reutilizable de modales de cita (Nueva, Detalle, Reprogramar) para Agenda, Pacientes y Ficha. */
export default function AppointmentModalsHost({
  zone,
  context,
  showProfessional = true,
  bookingRequest,
  detailAppointmentId,
  onCloseBooking,
  onCloseDetail,
  onOpenBooking,
  onMutated,
  onBookingSaved,
  onRescheduleSaved,
}: Props) {
  const session = useOptionalSessionAccess();
  const activeAccountId = session?.coreAccountId ?? null;
  const sessionEpoch = session?.sessionEpoch ?? 0;
  const [bookingDirty, setBookingDirty] = useState(false);
  const [bookingDiscardConfirm, setBookingDiscardConfirm] = useState(false);
  const [bookingModalTitle, setBookingModalTitle] = useState("Nueva cita");
  const [rescheduleRow, setRescheduleRow] = useState<EntityRow<AppointmentState> | null>(null);

  useEffect(() => {
    if (bookingRequest === null) {
      setBookingDirty(false);
      setBookingDiscardConfirm(false);
      setBookingModalTitle("Nueva cita");
    }
  }, [bookingRequest]);

  useEffect(() => {
    setBookingDirty(false);
    setBookingDiscardConfirm(false);
    setBookingModalTitle("Nueva cita");
    setRescheduleRow(null);
  }, [activeAccountId, sessionEpoch]);

  function requestCloseBooking() {
    if (bookingDirty) {
      setBookingDiscardConfirm(true);
    } else {
      setBookingDiscardConfirm(false);
      setBookingModalTitle("Nueva cita");
      onCloseBooking();
    }
  }

  return (
    <>
      <Modal
        open={bookingRequest !== null}
        onClose={requestCloseBooking}
        title={bookingModalTitle}
        maxWidth={600}
      >
        {bookingRequest && (
          <BookingForm
            mode="dialog"
            presetPatientId={bookingRequest.patientId ?? null}
            initialDate={bookingRequest.date ?? null}
            initialStartClock={bookingRequest.startClock ?? null}
            initialEndClock={bookingRequest.endClock ?? null}
            confirmDiscard={bookingDiscardConfirm}
            onCancelDiscard={() => setBookingDiscardConfirm(false)}
            onConfirmDiscard={() => {
              setBookingDiscardConfirm(false);
              setBookingDirty(false);
              setBookingModalTitle("Nueva cita");
              onCloseBooking();
            }}
            onDirtyChange={setBookingDirty}
            onTitleChange={setBookingModalTitle}
            onRequestClose={requestCloseBooking}
            onSaved={(newId, savedCivil) => {
              setBookingDirty(false);
              setBookingDiscardConfirm(false);
              setBookingModalTitle("Nueva cita");
              onCloseBooking();
              if (onBookingSaved) {
                onBookingSaved(newId ?? null, savedCivil);
              } else {
                onMutated("Cita guardada.");
              }
            }}
          />
        )}
      </Modal>

      <Modal
        open={detailAppointmentId !== null}
        onClose={onCloseDetail}
        title="Detalle de la cita"
        maxWidth={576}
      >
        {detailAppointmentId && (
          <AppointmentDetail
            appointmentId={detailAppointmentId}
            context={context}
            showProfessional={showProfessional}
            onReschedule={(row) => {
              onCloseDetail();
              setRescheduleRow(row);
            }}
            onBookFollowUp={(patientId) => {
              onCloseDetail();
              setBookingDirty(false);
              setBookingDiscardConfirm(false);
              setBookingModalTitle("Nueva cita");
              onOpenBooking({ patientId });
            }}
            onMutated={() => onMutated()}
            onNavigateAway={onCloseDetail}
          />
        )}
      </Modal>

      <Modal
        open={rescheduleRow !== null}
        onClose={() => setRescheduleRow(null)}
        title="Reprogramar cita"
        maxWidth={576}
      >
        {rescheduleRow && visibleOf(rescheduleRow) && (
          <RescheduleForm
            row={rescheduleRow}
            zone={zone}
            patientName={patientNameOf(context, visibleOf(rescheduleRow)!.patientId)}
            onCancel={() => setRescheduleRow(null)}
            onSaved={(newCivil, newAppointmentId) => {
              const targetId =
                newAppointmentId ?? visibleOf(rescheduleRow)?.appointmentId ?? null;
              setRescheduleRow(null);
              if (onRescheduleSaved) {
                onRescheduleSaved(newCivil, targetId);
              } else {
                onMutated("Nuevo horario guardado.");
              }
            }}
          />
        )}
      </Modal>
    </>
  );
}

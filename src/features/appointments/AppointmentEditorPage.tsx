import { useEffect, useRef, useState } from "react";
import { useBlocker, useNavigate, useSearchParams } from "react-router-dom";
import { CalendarPlus } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import BookingForm from "./BookingForm";

/** S04 · Ruta propia de Nueva cita (/cita/nueva) para enlaces directos y retorno desde registro. */
export default function AppointmentEditorPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const presetPatientId = searchParams.get("paciente");
  const initialDate = searchParams.get("fecha");
  const initialStartClock = searchParams.get("desde");
  const initialEndClock = searchParams.get("hasta");
  const initialBookingReason = searchParams.get("motivo");
  const fromClinicalSuggestion = searchParams.get("origen") === "clinica";

  const dirtyRef = useRef(false);
  const savedRef = useRef(false);
  const blockerSafeBtnRef = useRef<HTMLButtonElement>(null);
  const [dirty, setDirty] = useState(false);
  const [pageTitle, setPageTitle] = useState("Nueva cita");

  const blocker = useBlocker(
    () => dirtyRef.current && !savedRef.current,
  );

  useEffect(() => {
    if (!dirty || savedRef.current) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-heading">{pageTitle}</h1>
          <p className="muted">El horario se valida con la disponibilidad local del equipo.</p>
        </div>
        <button type="button" className="btn profile-back-desktop" onClick={() => navigate("/agenda")}>
          Volver a la agenda
        </button>
      </div>

      <section className="panel">
        {fromClinicalSuggestion ? (
          <p className="notice ped-dental-status-feedback ped-dental-prose" role="status">
            <CalendarPlus size={16} aria-hidden="true" />
            <span>
              Borrador sugerido desde la ficha clínica. Revise la fecha, el horario y el motivo antes
              de confirmar la cita.
            </span>
          </p>
        ) : null}
        <BookingForm
          key={`${presetPatientId ?? ""}|${initialDate ?? ""}|${initialStartClock ?? ""}|${initialEndClock ?? ""}|${initialBookingReason ?? ""}`}
          mode="page"
          presetPatientId={presetPatientId}
          initialDate={initialDate}
          initialStartClock={initialStartClock}
          initialEndClock={initialEndClock}
          initialBookingReason={initialBookingReason}
          onDirtyChange={(next) => {
            dirtyRef.current = next;
            setDirty(next);
          }}
          onTitleChange={setPageTitle}
          onRequestClose={() => navigate("/agenda")}
          onSaved={() => {
            savedRef.current = true;
            navigate("/agenda");
          }}
        />
      </section>

      <Modal
        open={blocker.state === "blocked"}
        onClose={() => blocker.reset?.()}
        alert
        initialFocusRef={blockerSafeBtnRef}
        labelledBy="descartar-titulo"
      >
        <h2 id="descartar-titulo">Cambios sin guardar</h2>
        <p className="muted">
          Si sales ahora, la cita no se guardará y los cambios de este formulario se perderán.
        </p>
        <div className="form-actions">
          <button ref={blockerSafeBtnRef} type="button" className="btn btn--primary" onClick={() => blocker.reset?.()}>
            Seguir editando
          </button>
          <button type="button" className="btn" onClick={() => blocker.proceed?.()}>
            Descartar y salir
          </button>
        </div>
      </Modal>
    </>
  );
}

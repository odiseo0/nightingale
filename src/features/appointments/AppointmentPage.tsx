import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "@phosphor-icons/react";
import { getAccountView } from "../../shared/api/account";
import { getBookingContext, type BookingContext } from "../../shared/api/appointments";
import AppointmentDetail from "./AppointmentDetail";
import { showsProfessionalColumn } from "./presentation";

/** Superficie propia del detalle (/cita/:appointmentId) para enlaces directos. */
export default function AppointmentPage() {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const navigate = useNavigate();
  const [context, setContext] = useState<BookingContext | null>(null);
  const [viewerRole, setViewerRole] = useState<"owner" | "assistant" | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getBookingContext().catch(() => null),
      getAccountView().catch(() => null),
    ]).then(([data, account]) => {
      if (cancelled) return;
      if (data) setContext(data);
      setViewerRole(account?.viewerRole ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!appointmentId) {
    return (
      <div className="state-block" role="alert">
        <p>El identificador de cita no es válido.</p>
        <button type="button" className="btn" onClick={() => navigate("/agenda")}>
          Volver a la agenda
        </button>
      </div>
    );
  }

  const activeProfessionals = (context?.professionals ?? [])
    .map((p) => p.accepted ?? p.provisional)
    .filter((p) => p !== null && (!("status" in p) || p.status === "active")).length;
  const showProfessional = showsProfessionalColumn(viewerRole, activeProfessionals);

  return (
    <>
      <div className="page-header">
        <h1 className="page-heading">Detalle de la cita</h1>
        <button
          type="button"
          className="btn btn--subtle profile-back-desktop"
          onClick={() => navigate("/agenda")}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Volver a la agenda
        </button>
      </div>
      <section className="panel">
        <AppointmentDetail
          appointmentId={appointmentId}
          context={context}
          showProfessional={showProfessional}
        />
      </section>
    </>
  );
}

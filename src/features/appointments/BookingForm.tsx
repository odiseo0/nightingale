import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CircleNotch } from "@phosphor-icons/react";
import {
  createAppointment,
  getBookingContext,
  type BookingContext,
  type ProfileState,
  type ServiceOfferView,
  visibleOf,
} from "../../shared/api/appointments";
import { getAccountView } from "../../shared/api/account";
import { getLocalAvailability, type AvailabilityEvaluation } from "../../shared/api/scheduling";
import {
  getPatient,
  listPatientContacts,
  visibleOf as visiblePatientRecord,
  type EntityRow as ContactRow,
  type RelationshipView,
} from "../../shared/api/patients";
import {
  civilToday,
  dayRange,
  errorMessage,
  mutationErrorMessage,
  showsProfessionalColumn,
} from "./presentation";
import {
  AGENDA_MESSAGE_KEY,
  AGENDA_STATE_KEY,
  BOOKING_DRAFT_KEY,
  EDITOR_MESSAGE_KEY,
  parseClockMinute,
  pickInitialOffer,
  resolveSlotForClock,
  suggestedStartClocks,
  type BookingDraft,
} from "./booking-helpers";
import BookingFields, { type ResponsibleState } from "./BookingFields";
import InlinePatientRegisterForm from "./InlinePatientRegisterForm";
import type { AvailabilityState } from "./AvailabilityPicker";

type Phase = "loading" | "no-session" | "empty" | "ready";

interface Props {
  mode: "dialog" | "page";
  presetPatientId?: string | null;
  initialDate?: string | null;
  initialStartClock?: string | null;
  initialEndClock?: string | null;
  initialBookingReason?: string | null;
  confirmDiscard?: boolean;
  onCancelDiscard?: () => void;
  onConfirmDiscard?: () => void;
  onRequestClose: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onNavigatingToRegister?: () => void;
  onTitleChange?: (title: string) => void;
  onSaved: (appointmentId: string | null, civil: string) => void;
}

/** Formulario reutilizable de Nueva cita (Open Design) para diálogo y ruta propia. */
export default function BookingForm({
  mode,
  presetPatientId = null,
  initialDate = null,
  initialStartClock = null,
  initialEndClock = null,
  initialBookingReason = null,
  confirmDiscard = false,
  onCancelDiscard,
  onConfirmDiscard,
  onRequestClose,
  onDirtyChange,
  onTitleChange,
  onSaved,
}: Props) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [context, setContext] = useState<BookingContext | null>(null);
  const [viewerRole, setViewerRole] = useState<"owner" | "assistant" | null>(null);
  const [extraPatient, setExtraPatient] = useState<ProfileState | null>(null);
  const [patientRegisteredNotice, setPatientRegisteredNotice] = useState<string | null>(() => {
    const message = sessionStorage.getItem(EDITOR_MESSAGE_KEY);
    if (message) sessionStorage.removeItem(EDITOR_MESSAGE_KEY);
    return message;
  });

  const [patientId, setPatientId] = useState<string | null>(presetPatientId);
  const [offer, setOffer] = useState<ServiceOfferView | null>(null);
  const [civil, setCivil] = useState<string>(initialDate ?? "");
  const [startClock, setStartClock] = useState<string>(initialStartClock ?? "");
  const [bookingReason, setBookingReason] = useState<string>(initialBookingReason ?? "");
  const [responsibleId, setResponsibleId] = useState<string | null>(null);
  const [contacts, setContacts] = useState<ContactRow<RelationshipView>[]>([]);
  const [contactsStatus, setContactsStatus] = useState<ResponsibleState["status"]>("idle");
  const [availability, setAvailability] = useState<AvailabilityState>({ status: "idle" });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<"patient" | "service" | "date" | "start" | null>(null);
  const [registeringPatient, setRegisteringPatient] = useState(false);
  const [pendingPatientQuery, setPendingPatientQuery] = useState("");

  const generation = useRef(0);
  const contactsGeneration = useRef(0);
  const savingRef = useRef(false);
  const draftRestored = useRef(false);
  const dirtyRef = useRef(false);
  const startClockRef = useRef(startClock);
  startClockRef.current = startClock;
  const errorRef = useRef<HTMLParagraphElement>(null);
  const patientQueryRef = useRef<HTMLInputElement>(null);
  const serviceSelectRef = useRef<HTMLSelectElement>(null);
  const dateInputRef = useRef<HTMLButtonElement>(null);

  const markDirty = useCallback(() => {
    if (!dirtyRef.current) {
      dirtyRef.current = true;
      onDirtyChange?.(true);
    }
  }, [onDirtyChange]);

  const loadContext = useCallback(async () => {
    setPhase("loading");
    try {
      const [data, account] = await Promise.all([
        getBookingContext(),
        getAccountView().catch(() => null),
      ]);
      setContext(data);
      setViewerRole(account?.viewerRole ?? null);
      setCivil((current) => current || initialDate || civilToday(data.timeZone));
      setPhase("ready");
    } catch {
      setPhase("no-session");
    }
  }, [initialDate]);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  const contextPatients = useMemo(
    () =>
      (context?.patients ?? [])
        .map((row) => visibleOf(row))
        .filter((p): p is ProfileState => p !== null),
    [context],
  );

  const patients = useMemo(() => {
    if (!extraPatient || contextPatients.some((p) => p.patientId === extraPatient.patientId)) {
      return contextPatients;
    }
    return [extraPatient, ...contextPatients];
  }, [contextPatients, extraPatient]);

  const professionals = useMemo(
    () =>
      (context?.professionals ?? [])
        .map((row) => row.accepted ?? row.provisional)
        .filter(
          (p): p is NonNullable<typeof p> =>
            p !== null && (!("status" in p) || p.status === "active"),
        ),
    [context],
  );

  const offers = useMemo(
    () =>
      (context?.offers ?? [])
        .map((row) => row.accepted)
        .filter(
          (o): o is ServiceOfferView =>
            o !== null && o.status === "active" && o.serviceStatus === "active",
        ),
    [context],
  );

  const showProfessional = showsProfessionalColumn(viewerRole, professionals.length);

  /* Si el paciente preseleccionado acaba de registrarse y aún no está en context.patients, cargarlo. */
  useEffect(() => {
    if (phase !== "ready" || !presetPatientId) return;
    setPatientId(presetPatientId);
    if (contextPatients.some((p) => p.patientId === presetPatientId)) return;
    let cancelled = false;
    void getPatient(presetPatientId)
      .then((row) => {
        if (cancelled) return;
        const p = visiblePatientRecord(row);
        if (!p) return;
        setExtraPatient({
          patientId: p.patientId,
          fullName: p.fullName,
          birthDate: p.birthDate,
          phoneCode: p.phoneCode,
          phone: p.phone,
          identificationBasis: p.identificationBasis,
          completionStatus: p.completionStatus,
          status: p.status,
        });
      })
      .catch(() => {
        /* si no se puede leer, el usuario puede elegir otro paciente */
      });
    return () => {
      cancelled = true;
    };
  }, [phase, presetPatientId, contextPatients]);

  /* Verificar ofertas disponibles y restaurar borrador si vuelve de registrar paciente. */
  useEffect(() => {
    if (phase !== "ready") return;
    if (professionals.length === 0 || offers.length === 0) {
      setPhase("empty");
      return;
    }
    if (!draftRestored.current) {
      draftRestored.current = true;
      try {
        const raw = sessionStorage.getItem(BOOKING_DRAFT_KEY);
        if (raw) {
          sessionStorage.removeItem(BOOKING_DRAFT_KEY);
          const saved = JSON.parse(raw) as BookingDraft;
          if (saved.offerKey) {
            const restored = offers.find(
              (o) => `${o.professionalId}:${o.serviceId}` === saved.offerKey,
            );
            if (restored) setOffer(restored);
          }
          if (saved.civil) setCivil(saved.civil);
          if (saved.startClock) setStartClock(saved.startClock);
          if (saved.responsibleId) setResponsibleId(saved.responsibleId);
          if (typeof saved.bookingReason === "string") setBookingReason(saved.bookingReason);
          return;
        }
      } catch {
        /* borrador ilegible: se ignora */
      }
    }
    setOffer((current) => current ?? pickInitialOffer(offers, initialStartClock, initialEndClock));
  }, [phase, professionals.length, offers, initialStartClock, initialEndClock]);

  const professionalName = useCallback(
    (professionalId: string) => {
      const prof = professionals.find((p) => p.professionalId === professionalId);
      return prof?.publicName ?? "Profesional no registrado";
    },
    [professionals],
  );

  const zone = context?.timeZone ?? "UTC";
  const selectedPatient = patients.find((p) => p.patientId === patientId) ?? null;
  const responsibleRequired = selectedPatient?.identificationBasis === "minor_without_document";

  const loadContacts = useCallback(async () => {
    if (!patientId || !responsibleRequired) return;
    const request = ++contactsGeneration.current;
    setContactsStatus("loading");
    try {
      const rows = await listPatientContacts({ patientId, status: "active" });
      if (request !== contactsGeneration.current) return;
      setContacts(rows);
      setContactsStatus("ready");
      const firstActive = rows
        .map((r) => r.provisional?.state ?? r.accepted?.state ?? null)
        .find((v) => v?.relationship.isResponsibleContact && v.relationship.status === "active");
      setResponsibleId((current) => current ?? firstActive?.relationship.contactPersonId ?? null);
    } catch {
      if (request !== contactsGeneration.current) return;
      setContacts([]);
      setContactsStatus("error");
    }
  }, [patientId, responsibleRequired]);

  useEffect(() => {
    contactsGeneration.current += 1;
    setContacts([]);
    setContactsStatus("idle");
    if (!responsibleRequired) setResponsibleId(null);
    void loadContacts();
  }, [loadContacts, responsibleRequired]);

  const loadAvailability = useCallback(async () => {
    if (!offer || !civil || !/^\d{4}-\d{2}-\d{2}$/.test(civil)) return;
    const request = ++generation.current;
    setAvailability((prev) => (prev.status === "ready" ? prev : { status: "loading" }));
    try {
      const evaluation: AvailabilityEvaluation = await getLocalAvailability({
        professionalId: offer.professionalId,
        serviceId: offer.serviceId,
        ...dayRange(zone, civil),
        durationMinutes: offer.effectiveDurationMinutes,
      });
      if (request !== generation.current) return;
      setAvailability({ status: "ready", evaluation });
      if (!startClockRef.current) {
        const firstSuggested = suggestedStartClocks(
          zone,
          civil,
          evaluation.intervals,
          offer.effectiveDurationMinutes,
        )[0];
        if (firstSuggested) setStartClock(firstSuggested);
      }
    } catch (loadError: unknown) {
      if (request !== generation.current) return;
      setAvailability({ status: "error", message: errorMessage(loadError) });
    }
  }, [offer, civil, zone]);

  useEffect(() => {
    void loadAvailability();
  }, [loadAvailability]);

  const resolvedSlot = useMemo(() => {
    if (availability.status !== "ready" || !offer || !startClock) return null;
    return resolveSlotForClock(
      zone,
      civil,
      availability.evaluation.intervals,
      startClock,
      offer.effectiveDurationMinutes,
    );
  }, [availability, offer, startClock, zone, civil]);

  function openInlineRegisterPatient(currentQuery?: string) {
    setPendingPatientQuery(currentQuery?.trim() ?? "");
    setFormError(null);
    setErrorField(null);
    setRegisteringPatient(true);
    onTitleChange?.("Registrar paciente");
  }

  function showValidationError(
    message: string,
    field: "patient" | "service" | "date" | "start" | null,
  ) {
    setFormError(message);
    setErrorField(field);
    window.requestAnimationFrame(() => {
      if (field === "patient") patientQueryRef.current?.focus();
      else if (field === "service") serviceSelectRef.current?.focus();
      else if (field === "date") dateInputRef.current?.focus();
      else errorRef.current?.focus();
    });
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (savingRef.current) return;

    if (!selectedPatient || selectedPatient.completionStatus !== "complete") {
      showValidationError("Elige una ficha de paciente completa.", "patient");
      return;
    }
    if (!offer) {
      showValidationError("Selecciona un servicio activo.", "service");
      return;
    }
    if (!civil || !/^\d{4}-\d{2}-\d{2}$/.test(civil)) {
      showValidationError("Elige una fecha válida.", "date");
      return;
    }
    if (parseClockMinute(startClock) === null) {
      showValidationError("Elige una hora de inicio válida.", "start");
      return;
    }
    if (responsibleRequired && (contactsStatus !== "ready" || !responsibleId)) {
      showValidationError(
        "El menor sin documento requiere un contacto responsable vigente.",
        null,
      );
      return;
    }
    if (!resolvedSlot) {
      showValidationError(
        "Ese intervalo está ocupado o queda fuera del horario disponible. Elige otra hora.",
        "start",
      );
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    setErrorField(null);

    try {
      const trimmedReason = bookingReason.trim();
      const result = await createAppointment({
        patientId: selectedPatient.patientId,
        professionalId: offer.professionalId,
        serviceId: offer.serviceId,
        ...(responsibleRequired && responsibleId
          ? { responsibleContactId: responsibleId }
          : {}),
        ...(viewerRole === "owner" && trimmedReason
          ? { bookingReason: trimmedReason }
          : {}),
        startsAt: resolvedSlot.startsAt,
        endsAt: resolvedSlot.endsAt,
      });
      const newId = typeof result.entityKey === "string" ? result.entityKey : null;
      dirtyRef.current = false;
      onDirtyChange?.(false);
      try {
        const raw = sessionStorage.getItem(AGENDA_STATE_KEY);
        const state = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
        sessionStorage.setItem(
          AGENDA_STATE_KEY,
          JSON.stringify({
            ...state,
            civil,
            ...(newId ? { selectedId: newId } : {}),
          }),
        );
        if (mode === "page") {
          sessionStorage.setItem(AGENDA_MESSAGE_KEY, "Cita guardada.");
        }
      } catch {
        /* opcional */
      }
      onSaved(newId, civil);
    } catch (saveError: unknown) {
      setFormError(mutationErrorMessage(saveError));
      window.requestAnimationFrame(() => errorRef.current?.focus());
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if (phase === "loading" || !civil) {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={22} aria-hidden="true" />
        <p>Preparando la reserva…</p>
      </div>
    );
  }

  if (phase === "no-session") {
    return (
      <div className="state-block" role="alert">
        <p>No hay una sesión lista en este equipo.</p>
        <p className="muted">Activa una cuenta para agendar citas y vuelve a intentarlo.</p>
        <button type="button" className="btn" onClick={() => void loadContext()}>
          Reintentar
        </button>
      </div>
    );
  }

  if (phase === "empty") {
    return (
      <div className="state-block">
        <p>Necesitas al menos un servicio activo para agendar una cita.</p>
        <p className="muted">Revisa Servicios y profesionales en Configuración antes de reservar.</p>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onRequestClose}>
            Cerrar
          </button>
        </div>
      </div>
    );
  }

  if (registeringPatient) {
    return (
      <InlinePatientRegisterForm
        zone={zone}
        initialQuery={pendingPatientQuery}
        confirmDiscard={confirmDiscard}
        onCancelDiscard={onCancelDiscard}
        onConfirmDiscard={onConfirmDiscard}
        onCancel={() => {
          setRegisteringPatient(false);
          onTitleChange?.("Nueva cita");
        }}
        onRegistered={(registered, createdResponsibleId) => {
          setExtraPatient(registered);
          setPatientId(registered.patientId);
          if (createdResponsibleId) {
            setResponsibleId(createdResponsibleId);
          }
          setPatientRegisteredNotice("Paciente registrado y seleccionado.");
          setFormError(null);
          setErrorField(null);
          setRegisteringPatient(false);
          onTitleChange?.("Nueva cita");
          markDirty();
        }}
      />
    );
  }

  const responsibleState: ResponsibleState = {
    required: responsibleRequired,
    status: contactsStatus,
    links: contacts,
  };

  return (
    <form className="booking-form" noValidate onSubmit={(event) => void handleSubmit(event)}>
      <BookingFields
        zone={zone}
        patients={patients}
        offers={offers}
        professionalName={professionalName}
        showProfessional={showProfessional}
        isOwner={viewerRole === "owner"}
        bookingReason={bookingReason}
        onBookingReasonChange={(next) => {
          markDirty();
          setFormError(null);
          setBookingReason(next);
        }}
        patientId={patientId}
        patientRegisteredNotice={patientRegisteredNotice}
        onPatientChange={(next, selectedRecord) => {
          markDirty();
          setPatientRegisteredNotice(null);
          setFormError(null);
          setErrorField(null);
          setPatientId(next);
          setExtraPatient(next ? (selectedRecord ?? null) : null);
        }}
        offer={offer}
        onOfferChange={(next) => {
          markDirty();
          setFormError(null);
          setErrorField(null);
          setOffer(next);
        }}
        civil={civil}
        onCivilChange={(next) => {
          markDirty();
          setFormError(null);
          setErrorField(null);
          setCivil(next);
        }}
        startClock={startClock}
        onStartClockChange={(next) => {
          markDirty();
          setFormError(null);
          setErrorField(null);
          setStartClock(next);
        }}
        slotFitsAvailability={resolvedSlot !== null}
        responsibleId={responsibleId}
        onResponsibleChange={(next) => {
          markDirty();
          setFormError(null);
          setResponsibleId(next);
        }}
        responsible={responsibleState}
        onRetryContacts={() => void loadContacts()}
        availability={availability}
        onRetryAvailability={() => void loadAvailability()}
        onRegisterPatient={openInlineRegisterPatient}
        patientQueryRef={patientQueryRef}
        serviceSelectRef={serviceSelectRef}
        dateInputRef={dateInputRef}
        patientError={errorField === "patient"}
        serviceError={errorField === "service"}
        dateError={errorField === "date"}
        startError={errorField === "start"}
      />

      {formError && (
        <p ref={errorRef} className="form-error" role="alert" tabIndex={-1}>
          {formError}
        </p>
      )}

      {confirmDiscard ? (
        <div className="booking-discard-bar" role="alertdialog" aria-label="¿Descartar esta cita?">
          <span>¿Descartar los datos de esta cita?</span>
          <div className="toolbar">
            <button type="button" className="btn btn--primary" onClick={onCancelDiscard}>
              Seguir editando
            </button>
            <button type="button" className="btn" onClick={onConfirmDiscard}>
              Descartar
            </button>
          </div>
        </div>
      ) : (
        <div className="form-actions">
          <button type="button" className="btn" disabled={saving} onClick={onRequestClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? (
              <>
                <CircleNotch size={16} aria-hidden="true" />
                Guardando…
              </>
            ) : (
              "Guardar cita"
            )}
          </button>
        </div>
      )}
    </form>
  );
}

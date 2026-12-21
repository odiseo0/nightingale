import { useEffect, useRef, useState, type RefObject } from "react";
import { CircleNotch, Info, Plus, Warning } from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import TimePicker from "../../components/primitives/TimePicker";
import type { ProfileState, ServiceOfferView } from "../../shared/api/appointments";
import {
  listPatients,
  visibleOf as visiblePatient,
  type EntityRow,
  type ProfileState as PatientProfileState,
  type RelationshipView,
} from "../../shared/api/patients";
import { formatDisplayTime24or12 } from "../../shared/ui/format";
import { avatarToneFor, initialsFor } from "../../app/navigation";
import {
  parseClockMinute,
  patientIdentityLine,
  suggestedStartClocks,
} from "./booking-helpers";
import { getDisplayHourFormat } from "./presentation";
import type { AvailabilityState } from "./AvailabilityPicker";
import Select from "../../components/primitives/Select";

export interface ResponsibleState {
  required: boolean;
  status: "idle" | "loading" | "ready" | "error";
  links: EntityRow<RelationshipView>[];
}

interface Props {
  zone: string;
  patients: ProfileState[];
  offers: ServiceOfferView[];
  professionalName: (professionalId: string) => string;
  showProfessional: boolean;
  isOwner: boolean;
  bookingReason: string;
  onBookingReasonChange: (value: string) => void;
  patientId: string | null;
  patientRegisteredNotice?: string | null;
  onPatientChange: (patientId: string | null, patient?: ProfileState | null) => void;
  offer: ServiceOfferView | null;
  onOfferChange: (offer: ServiceOfferView | null) => void;
  civil: string;
  onCivilChange: (civil: string) => void;
  startClock: string;
  onStartClockChange: (hhmm: string) => void;
  endClock: string;
  onEndClockChange: (hhmm: string) => void;
  slotFitsAvailability: boolean;
  responsibleId: string | null;
  onResponsibleChange: (contactPersonId: string | null) => void;
  responsible: ResponsibleState;
  onRetryContacts: () => void;
  availability: AvailabilityState;
  onRetryAvailability: () => void;
  onRegisterPatient: (currentQuery?: string) => void;
  patientQueryRef?: RefObject<HTMLInputElement | null>;
  serviceSelectRef?: RefObject<HTMLSelectElement | null>;
  dateInputRef?: RefObject<HTMLButtonElement | null>;
  endInputRef?: RefObject<HTMLButtonElement | null>;
  patientError?: boolean;
  serviceError?: boolean;
  dateError?: boolean;
  startError?: boolean;
  endError?: boolean;
}

function patientContactSummary(profile: Pick<ProfileState, "phoneCode" | "phone">): string {
  if (profile.phoneCode && profile.phone) return `${profile.phoneCode} ${profile.phone}`;
  return profile.phone?.trim() || "";
}

function toPickerProfile(p: PatientProfileState): ProfileState {
  return {
    patientId: p.patientId,
    fullName: p.fullName,
    birthDate: p.birthDate,
    phoneCode: p.phoneCode,
    phone: p.phone,
    identificationBasis: p.identificationBasis,
    completionStatus: p.completionStatus,
    status: p.status,
  };
}

/** Campos canónicos de Nueva cita (Open Design): Datos de la cita + Horario. */
export default function BookingFields({
  zone,
  patients,
  offers,
  professionalName,
  showProfessional,
  isOwner,
  bookingReason,
  onBookingReasonChange,
  patientId,
  patientRegisteredNotice,
  onPatientChange,
  offer,
  onOfferChange,
  civil,
  onCivilChange,
  startClock,
  onStartClockChange,
  endClock,
  onEndClockChange,
  slotFitsAvailability,
  responsibleId,
  onResponsibleChange,
  responsible,
  onRetryContacts,
  availability,
  onRetryAvailability,
  onRegisterPatient,
  patientQueryRef,
  serviceSelectRef,
  dateInputRef,
  endInputRef,
  patientError = false,
  serviceError = false,
  dateError = false,
  startError = false,
  endError = false,
}: Props) {
  const [query, setQuery] = useState("");
  const [remoteMatches, setRemoteMatches] = useState<ProfileState[] | null>(null);
  const [selectedPatientRecord, setSelectedPatientRecord] = useState<ProfileState | null>(null);
  const [searching, setSearching] = useState(false);
  const searchGeneration = useRef(0);
  const localQueryRef = useRef<HTMLInputElement>(null);
  const activeQueryRef = patientQueryRef ?? localQueryRef;

  const selectedPatient =
    patients.find((p) => p.patientId === patientId) ??
    (selectedPatientRecord?.patientId === patientId ? selectedPatientRecord : null) ??
    remoteMatches?.find((p) => p.patientId === patientId) ??
    null;

  /* Búsqueda remota/local en el directorio de pacientes (sin datos clínicos). */
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setRemoteMatches(null);
      setSearching(false);
      return;
    }
    const requestId = ++searchGeneration.current;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void listPatients({ q: trimmed, status: "active", page: 1, shows: 8 })
        .then((page) => {
          if (requestId !== searchGeneration.current) return;
          const mapped = page.items
            .map((row) => visiblePatient(row))
            .filter((p): p is PatientProfileState => p !== null)
            .map(toPickerProfile);
          setRemoteMatches(mapped);
          setSearching(false);
        })
        .catch(() => {
          if (requestId !== searchGeneration.current) return;
          const lower = trimmed.toLocaleLowerCase("es");
          const fallback = patients.filter((p) => {
            const name = (p.fullName ?? "").toLocaleLowerCase("es");
            const phoneText = patientContactSummary(p).toLocaleLowerCase("es");
            return name.includes(lower) || phoneText.includes(lower);
          });
          setRemoteMatches(fallback);
          setSearching(false);
        });
    }, 120);
    return () => {
      window.clearTimeout(timer);
    };
  }, [query, patients]);

  const matches = query.trim() ? (remoteMatches ?? []) : [];
  const shownMatches = matches.slice(0, 5);
  const serviceDurationMinutes = offer?.effectiveDurationMinutes ?? 0;
  const startMin = parseClockMinute(startClock);
  const endMin = parseClockMinute(endClock);
  const invalidEndRange = startMin !== null && endMin !== null && endMin <= startMin;
  const durationMinutes =
    startMin !== null && endMin !== null && endMin > startMin
      ? endMin - startMin
      : serviceDurationMinutes;
  const hourFormat = getDisplayHourFormat();
  const formatClockLabel = (clock: string) => {
    if (!clock) return "—";
    if (clock === "24:00") return "24:00";
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clock);
    if (!match) return clock;
    return formatDisplayTime24or12(Number(match[1]), Number(match[2]), hourFormat);
  };

  const suggestedTimes =
    availability.status === "ready" && serviceDurationMinutes > 0
      ? suggestedStartClocks(zone, civil, availability.evaluation.intervals, serviceDurationMinutes)
      : [];

  const responsibleLinks = responsible.links
    .map((row) => {
      const view = row.provisional?.state ?? row.accepted?.state ?? null;
      return view && view.relationship.isResponsibleContact && view.relationship.status === "active"
        ? view
        : null;
    })
    .filter((v): v is RelationshipView => v !== null);

  function clearSelection() {
    setSelectedPatientRecord(null);
    onPatientChange(null, null);
    setQuery("");
    setRemoteMatches(null);
    window.requestAnimationFrame(() => {
      activeQueryRef.current?.focus();
    });
  }

  return (
    <>
      <fieldset className="booking-fields">
        <legend>Datos de la cita</legend>

        <div className="booking-patient-picker">
          {selectedPatient ? (
            <div className="booking-selected-patient">
              <div className="booking-patient-identity">
                <span
                  className={`avatar avatar--tone-${avatarToneFor(selectedPatient.patientId)}`}
                  aria-hidden="true"
                >
                  {initialsFor(selectedPatient.fullName ?? "Paciente")}
                </span>
                <span className="booking-patient-summary od-field">
                  <strong>{selectedPatient.fullName?.trim() || "Paciente sin nombre registrado"}</strong>
                  <span className="small muted">
                    {[patientIdentityLine(selectedPatient), patientContactSummary(selectedPatient)]
                      .filter(Boolean)
                      .join(" · ") || "Ficha seleccionada"}
                  </span>
                </span>
              </div>
              <button
                type="button"
                className="btn btn--subtle small-button"
                aria-label="Cambiar paciente"
                onClick={clearSelection}
              >
                Cambiar
              </button>
            </div>
          ) : (
            <div className="od-stack">
              <div className="booking-patient-header">
                <label htmlFor="booking-patient-query">Buscar paciente</label>
                <button
                  type="button"
                  className="btn btn--subtle small-button booking-register"
                  onClick={() => onRegisterPatient(query)}
                >
                  <Plus size={16} aria-hidden="true" />
                  Registrar paciente
                </button>
              </div>
              <input
                id="booking-patient-query"
                ref={activeQueryRef}
                type="search"
                className="input-text"
                autoComplete="off"
                placeholder="Nombre, teléfono o documento"
                value={query}
                aria-invalid={patientError || undefined}
                onChange={(event) => setQuery(event.target.value)}
              />

              {query.trim() && (
                <p
                  className={`small muted${matches.length > 0 && matches.length <= shownMatches.length && !searching ? " sr-only" : ""}`}
                  role="status"
                >
                  {searching
                    ? "Buscando pacientes…"
                    : matches.length === 0
                      ? "No encontramos pacientes con esos datos."
                      : matches.length > shownMatches.length
                        ? `${matches.length} coincidencias. Acota la búsqueda para ver otras fichas.`
                        : matches.length === 1
                          ? "1 coincidencia."
                          : `${matches.length} coincidencias.`}
                </p>
              )}

              {shownMatches.length > 0 && (
                <ul className="booking-match-list" role="list">
                  {shownMatches.map((person) => {
                    const name = person.fullName?.trim() || "Paciente sin nombre registrado";
                    const meta = [patientIdentityLine(person), patientContactSummary(person)]
                      .filter(Boolean)
                      .join(" · ");
                    const summary = (
                      <span className="booking-patient-identity">
                        <span
                          className={`avatar avatar--tone-${avatarToneFor(person.patientId)}`}
                          aria-hidden="true"
                        >
                          {initialsFor(name)}
                        </span>
                        <span className="booking-patient-summary od-field">
                          <strong>{name}</strong>
                          {meta && <span className="small muted">{meta}</span>}
                        </span>
                      </span>
                    );
                    const isActive = person.status === "active";
                    return (
                      <li key={person.patientId}>
                        {isActive ? (
                          <button
                            type="button"
                            className="btn btn--subtle booking-patient-match"
                            onClick={() => {
                              setSelectedPatientRecord(person);
                              onPatientChange(person.patientId, person);
                              setQuery("");
                            }}
                          >
                            {summary}
                            {person.completionStatus !== "complete" && (
                              <span className="badge" data-tone="amber">Por completar</span>
                            )}
                          </button>
                        ) : (
                          <div className="booking-patient-match">
                            {summary}
                            <span className="badge" data-tone="neutral">Inactivo</span>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {patientRegisteredNotice && (
            <p className="small booking-patient-feedback" role="status">
              {patientRegisteredNotice}
            </p>
          )}

          {selectedPatient && selectedPatient.completionStatus !== "complete" && (
            <div className="notice" role="status">
              <Info size={18} aria-hidden="true" />
              <p>Ficha por completar. Puedes agendar ahora y completar documento o fecha de nacimiento en consulta.</p>
            </div>
          )}
        </div>

        <label className="field-label" htmlFor="booking-service">
          <span>Servicio</span>
          <Select
            id="booking-service"
            ref={serviceSelectRef}
            className="select"
            value={offer ? `${offer.professionalId}:${offer.serviceId}` : ""}
            aria-invalid={serviceError || undefined}
            onChange={(event) => {
              const chosen = offers.find(
                (o) => `${o.professionalId}:${o.serviceId}` === event.target.value,
              );
              onOfferChange(chosen ?? null);
            }}
          >
            {offers.length === 0 && <option value="">Sin servicios activos</option>}
            {offers.map((o) => (
              <option
                key={`${o.professionalId}:${o.serviceId}`}
                value={`${o.professionalId}:${o.serviceId}`}
              >
                {o.name} · {o.effectiveDurationMinutes} min
                {showProfessional ? ` · ${professionalName(o.professionalId)}` : ""}
              </option>
            ))}
          </Select>
        </label>

        {isOwner && (
          <label className="field-label" htmlFor="booking-reason">
            <span>
              Motivo de la cita <small className="muted">(opcional)</small>
            </span>
            <textarea
              id="booking-reason"
              className="input-text booking-reason"
              rows={2}
              maxLength={240}
              placeholder="Ej. Control general, evaluación inicial…"
              value={bookingReason}
              onChange={(event) => onBookingReasonChange(event.target.value)}
            />
          </label>
        )}
      </fieldset>

      {responsible.required && (
        <fieldset className="booking-fields">
          <legend>Responsable</legend>
          <p className="small muted">
            {selectedPatient?.identificationBasis === "minor_without_document"
              ? "La ficha es de menor sin documento; se requiere un responsable vigente en la fecha de la cita."
              : "Esta ficha no tiene teléfono propio; se requiere un responsable vigente con teléfono para la cita."}
          </p>
          {responsible.status === "loading" && (
            <p className="small muted" role="status">
              <CircleNotch size={16} className="spin" aria-hidden="true" /> Consultando responsables…
            </p>
          )}
          {responsible.status === "error" && (
            <div className="notice" role="alert">
              <p>No se pudieron consultar los vínculos del paciente.</p>
              <button type="button" className="btn" onClick={onRetryContacts}>Reintentar</button>
            </div>
          )}
          {responsible.status === "ready" && responsibleLinks.length === 0 && (
            <div className="notice" role="alert">
              <Warning size={18} aria-hidden="true" />
              <p>No hay vínculos activos marcados como responsables para este paciente.</p>
            </div>
          )}
          {responsible.status === "ready" && responsibleLinks.length > 0 && (
            <label className="field-label" htmlFor="booking-responsible">
              <span>Responsable de la cita</span>
              <Select
                id="booking-responsible"
                className="select"
                value={responsibleId ?? ""}
                onChange={(event) => onResponsibleChange(event.target.value || null)}
              >
                <option value="">Selecciona un responsable</option>
                {responsibleLinks.map((view) => {
                  const phoneText = view.contactPhone
                    ? `${view.contactPhoneCode ? `${view.contactPhoneCode} ` : ""}${view.contactPhone}`
                    : "sin teléfono";
                  return (
                    <option key={view.relationship.contactPersonId} value={view.relationship.contactPersonId}>
                      {view.contactFullName} · {phoneText}
                    </option>
                  );
                })}
              </Select>
            </label>
          )}
        </fieldset>
      )}

      <fieldset className="booking-fields">
        <legend>Horario</legend>

        <div className="field-label">
          <label htmlFor="booking-date">Fecha</label>
          <DatePicker
            id="booking-date"
            ref={dateInputRef}
            timeZone={zone}
            required
            value={civil}
            aria-invalid={dateError || undefined}
            onChange={onCivilChange}
          />
        </div>

        <div className="booking-availability">
          {availability.status === "loading" && (
            <p className="small muted" role="status">
              <CircleNotch size={16} className="spin" aria-hidden="true" /> Consultando horarios disponibles…
            </p>
          )}

          {availability.status === "error" && (
            <div className="notice" role="alert">
              <p>No se pudo evaluar la disponibilidad local. {availability.message}</p>
              <button type="button" className="btn" onClick={onRetryAvailability}>Reintentar</button>
            </div>
          )}

          {availability.status === "ready" && suggestedTimes.length > 0 && (
            <>
              <p className="booking-suggestion-label small" id="suggested-times-label">
                Horas sugeridas
              </p>
              <div
                className="booking-time-options"
                role="group"
                aria-labelledby="suggested-times-label"
              >
                {suggestedTimes.map((clock) => (
                  <button
                    key={clock}
                    type="button"
                    className="btn booking-time-option tabular"
                    aria-pressed={clock === startClock}
                    onClick={() => onStartClockChange(clock)}
                  >
                    {formatClockLabel(clock)}
                  </button>
                ))}
              </div>
            </>
          )}

          {availability.status === "ready" && (
            <p
              className={`small muted${suggestedTimes.length > 0 ? " sr-only" : ""}`}
              role="status"
            >
              {suggestedTimes.length > 0
                ? `${suggestedTimes.length} ${suggestedTimes.length === 1 ? "hora sugerida." : "horas sugeridas."}`
                : !civil
                  ? "Elige una fecha para ver horarios."
                  : availability.evaluation.coverage === "within_synced_window"
                    ? `No hay espacio para una cita de ${durationMinutes} min en esta fecha. Elige otra fecha o servicio.`
                    : "No hay intervalos calculables con los datos locales conocidos en esta fecha."}
            </p>
          )}
        </div>

        <div className="field-pair field-pair--clocks">
          <div className="field-label">
            <label htmlFor="booking-start">Desde</label>
            <TimePicker
              id="booking-start"
              required
              value={startClock}
              aria-invalid={startError || undefined}
              onChange={onStartClockChange}
            />
          </div>
          <div className="field-label">
            <label htmlFor="booking-end">Hasta</label>
            <TimePicker
              id="booking-end"
              ref={endInputRef}
              required
              allowEndOfDay
              value={endClock}
              aria-invalid={endError || undefined}
              onChange={onEndClockChange}
            />
          </div>
        </div>

        {invalidEndRange ? (
          <p className="small booking-time-message" role="status">
            La hora de fin debe ser posterior a la hora de inicio.
          </p>
        ) : (
          availability.status === "ready" &&
          suggestedTimes.length > 0 &&
          startClock &&
          !slotFitsAvailability && (
            <p className="small booking-time-message" role="status">
              No hay {durationMinutes} min libres desde las {formatClockLabel(startClock)}. Elige otra hora.
            </p>
          )
        )}
      </fieldset>
    </>
  );
}

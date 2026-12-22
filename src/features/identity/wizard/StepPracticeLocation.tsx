import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { ArrowRight, SignOut, Warning } from "@phosphor-icons/react";
import Select from "../../../components/primitives/Select";
import {
  COUNTRY_OPTIONS,
  TIME_ZONE_SUGGESTIONS,
  type PracticeLocationDraft,
} from "./types";

interface StepPracticeLocationProps {
  draft: PracticeLocationDraft;
  onChange: (next: PracticeLocationDraft) => void;
  onNext: () => void;
  onSwitchToAssistant?: () => void;
  onLogout?: () => Promise<void>;
}

type RequiredField = keyof PracticeLocationDraft;

const FIELD_ORDER: { key: RequiredField; label: string }[] = [
  { key: "displayName", label: "nombre de la consulta" },
  { key: "professionalName", label: "nombre profesional" },
  { key: "locationName", label: "nombre del lugar" },
  { key: "timeZone", label: "zona horaria" },
  { key: "locationAddress", label: "dirección" },
  { key: "locationCity", label: "ciudad" },
  { key: "locationState", label: "estado o provincia" },
  { key: "locationCountry", label: "país" },
];

export default function StepPracticeLocation({
  draft,
  onChange,
  onNext,
  onSwitchToAssistant,
  onLogout,
}: StepPracticeLocationProps) {
  const baseId = useId();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const displayNameRef = useRef<HTMLInputElement>(null);
  const professionalNameRef = useRef<HTMLInputElement>(null);
  const locationNameRef = useRef<HTMLInputElement>(null);
  const timeZoneRef = useRef<HTMLInputElement>(null);
  const locationAddressRef = useRef<HTMLInputElement>(null);
  const locationCityRef = useRef<HTMLInputElement>(null);
  const locationStateRef = useRef<HTMLInputElement>(null);
  const locationCountryRef = useRef<HTMLSelectElement>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  function focusField(key: RequiredField) {
    switch (key) {
      case "displayName":
        displayNameRef.current?.focus();
        break;
      case "professionalName":
        professionalNameRef.current?.focus();
        break;
      case "locationName":
        locationNameRef.current?.focus();
        break;
      case "timeZone":
        timeZoneRef.current?.focus();
        break;
      case "locationAddress":
        locationAddressRef.current?.focus();
        break;
      case "locationCity":
        locationCityRef.current?.focus();
        break;
      case "locationState":
        locationStateRef.current?.focus();
        break;
      case "locationCountry":
        locationCountryRef.current?.focus();
        break;
    }
  }

  function updateField<K extends RequiredField>(key: K, value: PracticeLocationDraft[K]) {
    onChange({ ...draft, [key]: value });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    for (const item of FIELD_ORDER) {
      if (!draft[item.key].trim()) {
        setErrorMessage(`Completa el campo ${item.label}.`);
        window.requestAnimationFrame(() => focusField(item.key));
        return;
      }
    }
    setErrorMessage(null);
    onNext();
  }

  async function handleLogout() {
    if (!onLogout || loggingOut) return;
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      if (mountedRef.current) setLoggingOut(false);
    }
  }

  return (
    <form
      className="auth-wizard-step"
      onSubmit={handleSubmit}
      noValidate
    >
      <div className="auth-card__head">
        <h1 id="registro-titulo" className="auth-card__title" tabIndex={-1}>
          Tu consulta y ubicación
        </h1>
        <p className="auth-card__subtitle">
          Estos datos identifican tu consultorio en la agenda y en la información de atención.
        </p>
      </div>

      {errorMessage && (
        <div className="notice notice--danger" role="alert">
          <Warning size={18} aria-hidden="true" />
          <p>{errorMessage}</p>
        </div>
      )}

      <fieldset className="settings-fieldset-root" disabled={loggingOut}>
        <fieldset className="settings-fieldset">
          <legend className="settings-fieldset-legend">Identidad de la consulta</legend>
          <div className="settings-grid-2">
            <div className="field">
              <label htmlFor={`${baseId}-display-name`}>Nombre de la consulta</label>
              <input
                ref={displayNameRef}
                id={`${baseId}-display-name`}
                name="displayName"
                type="text"
                autoComplete="organization"
                enterKeyHint="next"
                placeholder="Ej. Consultorio Dra. Pérez"
                required
                value={draft.displayName}
                onChange={(event) => updateField("displayName", event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${baseId}-professional-name`}>Nombre profesional</label>
              <input
                ref={professionalNameRef}
                id={`${baseId}-professional-name`}
                name="professionalName"
                type="text"
                autoComplete="name"
                enterKeyHint="next"
                placeholder="Ej. Dra. Ana Pérez"
                required
                value={draft.professionalName}
                onChange={(event) => updateField("professionalName", event.target.value)}
              />
            </div>
          </div>
        </fieldset>

        <fieldset className="settings-fieldset">
          <legend className="settings-fieldset-legend">Ubicación y horario</legend>
          <div className="settings-grid-2">
            <div className="field">
              <label htmlFor={`${baseId}-location-name`}>Nombre del lugar</label>
              <input
                ref={locationNameRef}
                id={`${baseId}-location-name`}
                name="locationName"
                type="text"
                enterKeyHint="next"
                placeholder="Ej. Centro Médico Norte"
                required
                value={draft.locationName}
                onChange={(event) => updateField("locationName", event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${baseId}-time-zone`}>Zona horaria</label>
              <input
                ref={timeZoneRef}
                id={`${baseId}-time-zone`}
                name="timeZone"
                type="text"
                list={`${baseId}-time-zones`}
                enterKeyHint="next"
                placeholder="America/Caracas"
                required
                value={draft.timeZone}
                onChange={(event) => updateField("timeZone", event.target.value)}
              />
              <datalist id={`${baseId}-time-zones`}>
                {TIME_ZONE_SUGGESTIONS.map((tz) => (
                  <option key={tz} value={tz} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="field">
            <label htmlFor={`${baseId}-location-address`}>Dirección</label>
            <input
              ref={locationAddressRef}
              id={`${baseId}-location-address`}
              name="locationAddress"
              type="text"
              autoComplete="street-address"
              enterKeyHint="next"
              placeholder="Ej. Av. Principal, Piso 2, Consultorio 4"
              required
              value={draft.locationAddress}
              onChange={(event) => updateField("locationAddress", event.target.value)}
            />
          </div>

          <div className="settings-grid-2">
            <div className="field">
              <label htmlFor={`${baseId}-location-city`}>Ciudad</label>
              <input
                ref={locationCityRef}
                id={`${baseId}-location-city`}
                name="locationCity"
                type="text"
                autoComplete="address-level2"
                enterKeyHint="next"
                required
                value={draft.locationCity}
                onChange={(event) => updateField("locationCity", event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${baseId}-location-state`}>Estado / provincia</label>
              <input
                ref={locationStateRef}
                id={`${baseId}-location-state`}
                name="locationState"
                type="text"
                autoComplete="address-level1"
                enterKeyHint="next"
                required
                value={draft.locationState}
                onChange={(event) => updateField("locationState", event.target.value)}
              />
            </div>
          </div>

          <div className="field settings-field-compact">
            <label htmlFor={`${baseId}-location-country`}>País</label>
            <Select
              ref={locationCountryRef}
              id={`${baseId}-location-country`}
              value={draft.locationCountry}
              onChange={(event) => updateField("locationCountry", event.target.value)}
              options={COUNTRY_OPTIONS}
              disabled={loggingOut}
            />
          </div>
        </fieldset>
      </fieldset>

      <div className="auth-wizard__actions">
        <span className="small muted auth-wizard__actions-hint">
          Podrás editar estos datos luego en Configuración.
        </span>
        <button type="submit" className="btn btn--primary" disabled={loggingOut}>
          Continuar a especialidades
          <ArrowRight size={16} aria-hidden="true" />
        </button>
      </div>

      {(onSwitchToAssistant || onLogout) && (
        <div className="auth-wizard__secondary-links">
          {onSwitchToAssistant ? (
            <button
              type="button"
              className="btn btn--subtle"
              disabled={loggingOut}
              onClick={onSwitchToAssistant}
            >
              ¿Eres asistente y esperas una invitación?
            </button>
          ) : (
            <span />
          )}
          {onLogout && (
            <button
              type="button"
              className="btn btn--subtle"
              disabled={loggingOut}
              onClick={() => void handleLogout()}
            >
              <SignOut size={16} aria-hidden="true" />
              {loggingOut ? "Cerrando sesión…" : "Cerrar sesión local"}
            </button>
          )}
        </div>
      )}
    </form>
  );
}

import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { CheckCircle, CircleNotch, PlusCircle, SignOut, Warning } from "@phosphor-icons/react";
import Select from "../../../components/primitives/Select";
import type { SpecialtyModule } from "../../../shared/api/account";
import {
  activateAccount,
  createPractice,
  extractIdentityErrorMessage,
  isSyncCycleComplete,
  syncNow,
  type AccountChoice,
} from "../../../shared/api/identity";
import { SPECIALTY_CLUSTERS, toggleSpecialtyModule } from "../../clinical/record-helpers";
import {
  COUNTRY_OPTIONS,
  TIME_ZONE_SUGGESTIONS,
  type PracticeLocationDraft,
} from "./types";

interface StepPracticeLocationProps {
  draft: PracticeLocationDraft;
  onChange: (next: PracticeLocationDraft) => void;
  modules: SpecialtyModule[];
  onModulesChange: (next: SpecialtyModule[]) => void;
  createdAccount: AccountChoice | null;
  onAccountCreated: (account: AccountChoice) => void;
  onCompleted: (result: { account: AccountChoice; syncOk: boolean }) => Promise<void>;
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
  modules,
  onModulesChange,
  createdAccount,
  onAccountCreated,
  onCompleted,
  onSwitchToAssistant,
  onLogout,
}: StepPracticeLocationProps) {
  const baseId = useId();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const displayNameRef = useRef<HTMLInputElement>(null);
  const professionalNameRef = useRef<HTMLInputElement>(null);
  const locationNameRef = useRef<HTMLInputElement>(null);
  const timeZoneRef = useRef<HTMLInputElement>(null);
  const locationAddressRef = useRef<HTMLInputElement>(null);
  const locationCityRef = useRef<HTMLInputElement>(null);
  const locationStateRef = useRef<HTMLInputElement>(null);
  const locationCountryRef = useRef<HTMLSelectElement>(null);
  const submittingRef = useRef(false);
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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    if (!createdAccount) {
      for (const item of FIELD_ORDER) {
        if (!draft[item.key].trim()) {
          setErrorMessage(`Completa el campo ${item.label}.`);
          window.requestAnimationFrame(() => focusField(item.key));
          return;
        }
      }
    }

    submittingRef.current = true;
    setSubmitting(true);
    setErrorMessage(null);
    let account = createdAccount;
    try {
      if (!account) {
        account = await createPractice({
          displayName: draft.displayName.trim(),
          professionalName: draft.professionalName.trim(),
          timeZone: draft.timeZone.trim(),
          locationName: draft.locationName.trim(),
          locationAddress: draft.locationAddress.trim(),
          locationCountry: draft.locationCountry.trim().toUpperCase(),
          locationState: draft.locationState.trim(),
          locationCity: draft.locationCity.trim(),
          enabledSpecialtyModules: modules,
        });
        onAccountCreated(account);
      }

      try {
        await activateAccount(account.id);
      } catch (error: unknown) {
        if (mountedRef.current) {
          setErrorMessage(
            extractIdentityErrorMessage(
              error,
              "La consulta se creó, pero no se pudo activar en este equipo. Pulsa Reintentar activación para continuar.",
            ),
          );
        }
        return;
      }

      let syncOk = false;
      try {
        const report = await syncNow();
        syncOk = isSyncCycleComplete(report);
      } catch {
        syncOk = false;
      }

      await onCompleted({ account, syncOk });
    } catch (error: unknown) {
      if (mountedRef.current) {
        setErrorMessage(
          extractIdentityErrorMessage(
            error,
            "No se pudo crear la consulta. Revisa los datos e inténtalo de nuevo.",
          ),
        );
      }
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) setSubmitting(false);
    }
  }

  async function handleLogout() {
    if (!onLogout || loggingOut || submitting) return;
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      if (mountedRef.current) setLoggingOut(false);
    }
  }

  const locked = submitting || loggingOut || Boolean(createdAccount);

  return (
    <form className="auth-wizard-step" onSubmit={(event) => void handleSubmit(event)} noValidate>
      <div className="auth-card__head">
        <h1 id="registro-titulo" className="auth-card__title" tabIndex={-1}>
          Tu consulta y especialidades
        </h1>
        <p className="auth-card__subtitle">
          Define los datos básicos de tu consultorio y activa los módulos clínicos que utilizas. Podrás editarlos después en Configuración.
        </p>
      </div>

      {errorMessage && (
        <div className="notice notice--danger" role="alert">
          <Warning size={18} aria-hidden="true" />
          <p>{errorMessage}</p>
        </div>
      )}

      {createdAccount && !submitting && (
        <div className="notice" role="status">
          <CheckCircle size={18} aria-hidden="true" />
          <p>
            Tu consulta <strong>{createdAccount.displayName}</strong> ya fue creada. Solo falta activarla en este equipo.
          </p>
        </div>
      )}

      <fieldset className="settings-fieldset-root" disabled={locked}>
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
          <legend className="settings-fieldset-legend">Ubicación y zona horaria</legend>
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
              disabled={locked}
            />
          </div>
        </fieldset>

        <div className="auth-included-module">
          <CheckCircle size={18} aria-hidden="true" />
          <div className="auth-included-module__copy">
            <strong>Medicina general · Incluida por defecto</strong>
            <span className="small">Historia clínica base, alergias, condiciones, signos vitales y notas.</span>
          </div>
        </div>

        <fieldset
          className="specialty-modules-group"
          disabled={locked}
          aria-describedby={`${baseId}-modules-hint`}
        >
          <legend>Especialidades adicionales (opcional)</legend>
          <p id={`${baseId}-modules-hint`} className="muted specialty-modules-hint">
            Marca solo los módulos que necesitas habilitar en la historia clínica.
          </p>
          <div className="specialty-modules-clusters">
            {SPECIALTY_CLUSTERS.map((cluster, clusterIdx) => (
              <div
                key={clusterIdx}
                className={`specialty-module-cluster${cluster.length === 1 ? " specialty-module-cluster--wide" : ""}`}
              >
                {cluster.map((item) => {
                  const parentMissing = item.parent !== null && !modules.includes(item.parent);
                  const inputId = `${baseId}-module-${item.id}`;
                  const depId = `${baseId}-module-dep-${item.id}`;
                  return (
                    <div
                      key={item.id}
                      className={`specialty-module-row${item.parent ? " specialty-module-row--child" : ""}`}
                      data-disabled={parentMissing ? "true" : undefined}
                    >
                      <input
                        id={inputId}
                        name={`specialtyModule_${item.id}`}
                        type="checkbox"
                        checked={modules.includes(item.id)}
                        disabled={parentMissing || locked}
                        aria-describedby={parentMissing ? depId : undefined}
                        onChange={(event) =>
                          onModulesChange(
                            toggleSpecialtyModule(modules, item.id, event.target.checked),
                          )
                        }
                      />
                      <label htmlFor={inputId}>{item.label}</label>
                      {parentMissing && item.parentLabel && (
                        <span id={depId} className="specialty-module-dep">
                          Requiere {item.parentLabel}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </fieldset>
      </fieldset>

      <div className="auth-wizard__actions">
        <span className="small muted auth-wizard__actions-hint">
          En el último paso podrás crear tu primer servicio y horario.
        </span>
        <button type="submit" className="btn btn--primary" disabled={submitting || loggingOut}>
          {submitting ? (
            <CircleNotch size={16} className="spin" aria-hidden="true" />
          ) : (
            <PlusCircle size={16} aria-hidden="true" />
          )}
          {submitting
            ? createdAccount
              ? "Activando consulta…"
              : "Creando consulta…"
            : createdAccount
              ? "Reintentar activación"
              : "Crear consulta y continuar"}
        </button>
      </div>

      {(onSwitchToAssistant || onLogout) && (
        <div className="auth-wizard__secondary-links">
          {onSwitchToAssistant ? (
            <button
              type="button"
              className="btn btn--subtle"
              disabled={submitting || loggingOut}
              onClick={onSwitchToAssistant}
            >
              ¿Eres asistente y tienes un código?
            </button>
          ) : (
            <span />
          )}
          {onLogout && (
            <button
              type="button"
              className="btn btn--subtle"
              disabled={submitting || loggingOut}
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

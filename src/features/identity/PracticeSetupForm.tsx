import { type FormEvent, useId, useState } from "react";
import { CircleNotch, PlusCircle, Warning } from "@phosphor-icons/react";
import Select from "../../components/primitives/Select";
import type { SpecialtyModule } from "../../shared/api/account";
import {
  createPractice,
  extractIdentityErrorMessage,
  type AccountChoice,
} from "../../shared/api/identity";
import { toggleSpecialtyModule } from "../clinical/record-helpers";

interface PracticeSetupFormProps {
  initialProfessionalName?: string;
  disabled?: boolean;
  onCreated: (account: AccountChoice) => Promise<void>;
}

const COUNTRY_OPTIONS = [
  { value: "VE", label: "Venezuela (VE)" },
  { value: "CO", label: "Colombia (CO)" },
  { value: "MX", label: "México (MX)" },
  { value: "ES", label: "España (ES)" },
  { value: "AR", label: "Argentina (AR)" },
  { value: "CL", label: "Chile (CL)" },
  { value: "PE", label: "Perú (PE)" },
  { value: "EC", label: "Ecuador (EC)" },
  { value: "US", label: "Estados Unidos (US)" },
];

const SPECIALTY_CLUSTERS: {
  id: SpecialtyModule;
  label: string;
  parent: SpecialtyModule | null;
  parentLabel: string | null;
}[][] = [
  [
    { id: "pediatrics", label: "Pediatría", parent: null, parentLabel: null },
    { id: "neonatology", label: "Neonatología", parent: "pediatrics", parentLabel: "Pediatría" },
    { id: "adolescent_medicine", label: "Medicina del Adolescente", parent: "pediatrics", parentLabel: "Pediatría" },
  ],
  [
    { id: "dentistry", label: "Odontología", parent: null, parentLabel: null },
    { id: "orthodontics", label: "Ortodoncia", parent: "dentistry", parentLabel: "Odontología" },
    { id: "endodontics", label: "Endodoncia", parent: "dentistry", parentLabel: "Odontología" },
  ],
  [
    { id: "pediatric_dentistry", label: "Odontopediatría · Activa Pediatría y Odontología", parent: null, parentLabel: null },
  ],
];

function defaultTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Caracas";
  } catch {
    return "America/Caracas";
  }
}

export default function PracticeSetupForm({
  initialProfessionalName = "",
  disabled = false,
  onCreated,
}: PracticeSetupFormProps) {
  const baseId = useId();
  const [displayName, setDisplayName] = useState("");
  const [professionalName, setProfessionalName] = useState(initialProfessionalName);
  const [locationName, setLocationName] = useState("");
  const [locationAddress, setLocationAddress] = useState("");
  const [locationCity, setLocationCity] = useState("");
  const [locationState, setLocationState] = useState("");
  const [locationCountry, setLocationCountry] = useState("VE");
  const [timeZone, setTimeZone] = useState(defaultTimeZone);
  const [modules, setModules] = useState<SpecialtyModule[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || submitting) return;

    const payload = {
      displayName: displayName.trim(),
      professionalName: professionalName.trim(),
      timeZone: timeZone.trim(),
      locationName: locationName.trim(),
      locationAddress: locationAddress.trim(),
      locationCountry: locationCountry.trim().toUpperCase(),
      locationState: locationState.trim(),
      locationCity: locationCity.trim(),
      enabledSpecialtyModules: modules,
    };

    if (
      !payload.displayName ||
      !payload.professionalName ||
      !payload.timeZone ||
      !payload.locationName ||
      !payload.locationAddress ||
      !payload.locationCountry ||
      !payload.locationState ||
      !payload.locationCity
    ) {
      setErrorMessage("Completa todos los campos obligatorios de la consulta.");
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    try {
      const created = await createPractice(payload);
      await onCreated(created);
    } catch (error: unknown) {
      setErrorMessage(
        extractIdentityErrorMessage(
          error,
          "No se pudo crear la consulta. Revisa los datos e inténtalo de nuevo.",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  const locked = disabled || submitting;

  return (
    <form className="settings-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
      {errorMessage && (
        <div className="notice notice--danger" role="alert">
          <Warning size={18} aria-hidden="true" />
          <p>{errorMessage}</p>
        </div>
      )}

      <fieldset className="settings-fieldset-root" disabled={locked}>
        <fieldset className="settings-fieldset">
          <legend className="settings-fieldset-legend">Identidad de la consulta</legend>
          <div className="settings-grid-2">
            <div className="field">
              <label htmlFor={`${baseId}-display-name`}>Nombre de la consulta</label>
              <input
                id={`${baseId}-display-name`}
                name="displayName"
                type="text"
                autoComplete="organization"
                placeholder="Ej. Consultorio Dra. Pérez"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${baseId}-professional-name`}>Nombre profesional</label>
              <input
                id={`${baseId}-professional-name`}
                name="professionalName"
                type="text"
                autoComplete="name"
                placeholder="Ej. Dra. Ana Pérez"
                required
                value={professionalName}
                onChange={(e) => setProfessionalName(e.target.value)}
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
                id={`${baseId}-location-name`}
                name="locationName"
                type="text"
                placeholder="Ej. Centro Médico Norte"
                required
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${baseId}-time-zone`}>Zona horaria</label>
              <input
                id={`${baseId}-time-zone`}
                name="timeZone"
                type="text"
                list={`${baseId}-time-zones`}
                placeholder="America/Caracas"
                required
                value={timeZone}
                onChange={(e) => setTimeZone(e.target.value)}
              />
              <datalist id={`${baseId}-time-zones`}>
                <option value="America/Caracas" />
                <option value="America/Bogota" />
                <option value="America/Mexico_City" />
                <option value="America/Lima" />
                <option value="America/Santiago" />
                <option value="America/Argentina/Buenos_Aires" />
                <option value="Europe/Madrid" />
              </datalist>
            </div>
          </div>

          <div className="field">
            <label htmlFor={`${baseId}-location-address`}>Dirección</label>
            <input
              id={`${baseId}-location-address`}
              name="locationAddress"
              type="text"
              autoComplete="street-address"
              placeholder="Ej. Av. Principal, Piso 2, Consultorio 4"
              required
              value={locationAddress}
              onChange={(e) => setLocationAddress(e.target.value)}
            />
          </div>

          <div className="settings-grid-2">
            <div className="field">
              <label htmlFor={`${baseId}-location-city`}>Ciudad</label>
              <input
                id={`${baseId}-location-city`}
                name="locationCity"
                type="text"
                autoComplete="address-level2"
                required
                value={locationCity}
                onChange={(e) => setLocationCity(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${baseId}-location-state`}>Estado / provincia</label>
              <input
                id={`${baseId}-location-state`}
                name="locationState"
                type="text"
                autoComplete="address-level1"
                required
                value={locationState}
                onChange={(e) => setLocationState(e.target.value)}
              />
            </div>
          </div>

          <div className="field settings-field-compact">
            <label htmlFor={`${baseId}-location-country`}>País</label>
            <Select
              id={`${baseId}-location-country`}
              value={locationCountry}
              onChange={(e) => setLocationCountry(e.target.value)}
              options={COUNTRY_OPTIONS}
              disabled={locked}
            />
          </div>
        </fieldset>

        <fieldset className="specialty-modules-group" aria-describedby={`${baseId}-modules-hint`}>
          <legend>Especialidades clínicas (opcional)</legend>
          <p id={`${baseId}-modules-hint`} className="muted specialty-modules-hint">
            Medicina general ya viene lista por defecto. Marca solo los módulos adicionales que usa tu consulta.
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
                        disabled={parentMissing}
                        aria-describedby={parentMissing ? depId : undefined}
                        onChange={(e) => setModules((prev) => toggleSpecialtyModule(prev, item.id, e.target.checked))}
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

      <div className="toolbar">
        <button type="submit" className="btn btn--primary" disabled={locked}>
          {submitting
            ? <CircleNotch size={16} className="spin" aria-hidden="true" />
            : <PlusCircle size={16} aria-hidden="true" />}
          {submitting ? "Creando y preparando tu consulta…" : "Crear y abrir mi consulta"}
        </button>
      </div>
    </form>
  );
}

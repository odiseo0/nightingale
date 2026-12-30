import type { RefObject } from "react";
import { ArrowLeft, Plus, Trash } from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Select from "../../components/primitives/Select";
import type { ProfileState as BookingProfileState } from "../../shared/api/appointments";
import {
  visibleOf,
  type ContactState,
  type EntityRow,
  type IdentifierState,
  type ProfileState,
  type RelationshipView,
} from "../../shared/api/patients";
import { civilOfInstant } from "../appointments/presentation";
import {
  PEDIATRIC_AGE_STAGE_LABELS,
  type PediatricAgeStage,
} from "./directory-helpers";
import {
  documentTypeLabel,
  relationshipKindLabel,
  uuidV7,
} from "./presentation";

export interface IdentifierDraft {
  id: string;
  issuingCountry: string;
  documentType: string;
  documentNumber: string;
  persisted?: boolean;
}

export type ContactMode = "current" | "new" | "existing";
export type PatientFormSubmitIntent = "save" | "save_and_book";

export interface PatientFormSavedPayload {
  patientId: string;
  profile: BookingProfileState;
  responsibleContactId: string | null;
  intent: PatientFormSubmitIntent;
}

export interface PatientFormEditSeed {
  patientId: string;
  profileRow: EntityRow<ProfileState>;
  identifierRows: EntityRow<IdentifierState>[];
  relationshipRows: EntityRow<RelationshipView>[];
  responsibleRow: EntityRow<RelationshipView> | null;
  contactRow: EntityRow<ContactState> | null;
  contactLoadFailed: boolean;
}

export function parseInitialQuery(raw?: string, initialFullName?: string): {
  fullName: string;
  documentNumber: string;
} {
  const explicitName = initialFullName?.trim() ?? "";
  if (explicitName) return { fullName: explicitName, documentNumber: "" };
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return { fullName: "", documentNumber: "" };
  const looksLikeDocument = /^[VEJPvejp]-?\d{4,}$/.test(trimmed) || /^\d{5,}$/.test(trimmed);
  if (looksLikeDocument) {
    return { fullName: "", documentNumber: trimmed };
  }
  return { fullName: trimmed, documentNumber: "" };
}

export function buildInitialIdentifiers(
  mode: "quick" | "edit",
  defaultDocType: string,
  prefillDocNumber: string,
  editSeed?: PatientFormEditSeed,
): IdentifierDraft[] {
  if (mode === "edit" && editSeed) {
    const existingDocs = editSeed.identifierRows
      .map((item) => visibleOf(item))
      .filter((d): d is NonNullable<typeof d> => d !== null);
    return [
      ...existingDocs.map((d) => ({
        id: uuidV7(),
        issuingCountry: d.issuingCountry,
        documentType: d.documentType,
        documentNumber: d.documentNumber,
        persisted: true,
      })),
      {
        id: uuidV7(),
        issuingCountry: "VE",
        documentType: defaultDocType,
        documentNumber: "",
        persisted: false,
      },
    ];
  }
  return [
    {
      id: uuidV7(),
      issuingCountry: "VE",
      documentType: defaultDocType,
      documentNumber: prefillDocNumber,
    },
  ];
}

export function PatientDocumentRows({
  fieldId,
  rows,
  totalIdentifiers,
  editMode,
  showCountry,
  onUpdate,
  onRemove,
  onClearError,
}: {
  fieldId: string;
  rows: IdentifierDraft[];
  totalIdentifiers: number;
  editMode: boolean;
  showCountry: boolean;
  onUpdate: (id: string, patch: Partial<IdentifierDraft>) => void;
  onRemove: (id: string) => void;
  onClearError: () => void;
}) {
  return (
    <>
      {rows.map((identifier) => {
        const isSaved = editMode && Boolean(identifier.persisted);
        return (
          <div className="doc-row" key={identifier.id}>
            {showCountry && (
              <label className="field-label" htmlFor={`${fieldId}-doc-country-${identifier.id}`}>
                <span>País</span>
                <input
                  id={`${fieldId}-doc-country-${identifier.id}`}
                  type="text"
                  className="input-text tabular"
                  maxLength={2}
                  disabled={isSaved}
                  value={identifier.issuingCountry}
                  onChange={(event) =>
                    onUpdate(identifier.id, {
                      issuingCountry: event.target.value.toUpperCase(),
                    })
                  }
                />
              </label>
            )}
            <label className="field-label" htmlFor={`${fieldId}-doc-type-${identifier.id}`}>
              <span>Documento</span>
              <Select
                id={`${fieldId}-doc-type-${identifier.id}`}
                className="select"
                disabled={isSaved}
                value={identifier.documentType}
                onChange={(event) =>
                  onUpdate(identifier.id, { documentType: event.target.value })
                }
              >
                {Object.entries(documentTypeLabel).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </label>
            <label className="field-label" htmlFor={`${fieldId}-doc-num-${identifier.id}`}>
              <span>Número</span>
              <input
                id={`${fieldId}-doc-num-${identifier.id}`}
                type="text"
                className="input-text tabular"
                disabled={isSaved}
                value={identifier.documentNumber}
                placeholder="V-12345678"
                onChange={(event) => {
                  onUpdate(identifier.id, { documentNumber: event.target.value });
                  onClearError();
                }}
              />
            </label>
            {isSaved ? (
              <span className="badge" data-tone="neutral">
                Guardado
              </span>
            ) : totalIdentifiers > 1 ? (
              <button
                type="button"
                className="icon-btn"
                aria-label="Quitar documento"
                onClick={() => onRemove(identifier.id)}
              >
                <Trash size={16} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        );
      })}
    </>
  );
}

export interface PatientGuardianFieldsetProps {
  fieldId: string;
  zone: string;
  editMode: boolean;
  basis: "own_document" | "minor_without_document";
  isMinorPatient: boolean;
  loadedResponsibleRow: EntityRow<RelationshipView> | null;
  loadedContactRow: EntityRow<ContactState> | null;
  currentContactDisabled: boolean;
  contactMode: ContactMode;
  contactName: string;
  contactPhoneCode: string;
  contactPhone: string;
  contactQuery: string;
  contactResults: EntityRow<ContactState>[];
  contactResultsState: "idle" | "loading" | "ready" | "error";
  selectedContactId: string | null;
  selectedContact: ContactState | null;
  relationshipKind: string;
  validFrom: string;
  validUntil: string;
  validityOpen: boolean;
  validFromRef: RefObject<HTMLInputElement | null>;
  validUntilRef: RefObject<HTMLInputElement | null>;
  onSelectCurrentMode: () => void;
  onSelectNewMode: () => void;
  onSelectExistingMode: () => void;
  onContactNameChange: (val: string) => void;
  onContactPhoneCodeChange: (val: string) => void;
  onContactPhoneChange: (val: string) => void;
  onContactQueryChange: (val: string) => void;
  onPickExistingContact: (contact: ContactState) => void;
  onRelationshipKindChange: (val: string) => void;
  onValidityOpenChange: (open: boolean) => void;
  onValidFromChange: (val: string) => void;
  onValidUntilChange: (val: string) => void;
}

export function PatientGuardianFieldset({
  fieldId,
  zone,
  editMode,
  basis,
  isMinorPatient,
  loadedResponsibleRow,
  currentContactDisabled,
  contactMode,
  contactName,
  contactPhoneCode,
  contactPhone,
  contactQuery,
  contactResults,
  contactResultsState,
  selectedContactId,
  selectedContact,
  relationshipKind,
  validFrom,
  validUntil,
  validityOpen,
  validFromRef,
  validUntilRef,
  onSelectCurrentMode,
  onSelectNewMode,
  onSelectExistingMode,
  onContactNameChange,
  onContactPhoneCodeChange,
  onContactPhoneChange,
  onContactQueryChange,
  onPickExistingContact,
  onRelationshipKindChange,
  onValidityOpenChange,
  onValidFromChange,
  onValidUntilChange,
}: PatientGuardianFieldsetProps) {
  return (
    <fieldset className={editMode ? "panel profile-editor-section" : "booking-fields"}>
      <legend>Representante legal (LOPNNA &lt;18)</legend>
      {basis === "own_document" && isMinorPatient && (
        <p className="notice small" role="status">
          Paciente menor de 18 años (LOPNNA): requiere un representante legal activo aunque posea
          documento propio.
        </p>
      )}

      <div className="toolbar" role="radiogroup" aria-label="Origen del representante">
        {editMode && loadedResponsibleRow && (
          <label className="badge badge--interactive">
            <input
              type="radio"
              name={`${fieldId}-contact-mode`}
              checked={contactMode === "current"}
              onChange={onSelectCurrentMode}
            />
            Responsable actual
          </label>
        )}
        <label className="badge badge--interactive">
          <input
            type="radio"
            name={`${fieldId}-contact-mode`}
            checked={contactMode === "new"}
            onChange={onSelectNewMode}
          />
          Contacto nuevo
        </label>
        <label className="badge badge--interactive">
          <input
            type="radio"
            name={`${fieldId}-contact-mode`}
            checked={contactMode === "existing"}
            onChange={onSelectExistingMode}
          />
          Buscar existente
        </label>
      </div>

      {currentContactDisabled && (
        <p className="notice small" role="status">
          No se pudieron cargar los datos completos del contacto responsable. Puedes editar las
          fechas del vínculo o elegir otro contacto.
        </p>
      )}

      {contactMode !== "existing" ? (
        <>
          <label className="field-label" htmlFor={`${fieldId}-contact-name`}>
            <span>Nombre del representante</span>
            <input
              id={`${fieldId}-contact-name`}
              type="text"
              className="input-text"
              disabled={currentContactDisabled}
              value={contactName}
              onChange={(event) => onContactNameChange(event.target.value)}
            />
          </label>
          <div className="phone-row">
            <label className="field-label" htmlFor={`${fieldId}-contact-code`}>
              <span>Código</span>
              <input
                id={`${fieldId}-contact-code`}
                type="text"
                className="input-text tabular"
                disabled={currentContactDisabled}
                value={contactPhoneCode}
                onChange={(event) => onContactPhoneCodeChange(event.target.value)}
              />
            </label>
            <label className="field-label" htmlFor={`${fieldId}-contact-phone`}>
              <span>Teléfono del representante</span>
              <input
                id={`${fieldId}-contact-phone`}
                type="tel"
                className="input-text tabular"
                disabled={currentContactDisabled}
                value={contactPhone}
                placeholder="4125550199"
                onChange={(event) => onContactPhoneChange(event.target.value)}
              />
            </label>
          </div>
        </>
      ) : (
        <div className="od-stack">
          <label className="field-label" htmlFor={`${fieldId}-contact-query`}>
            <span>Buscar contacto</span>
            <input
              id={`${fieldId}-contact-query`}
              type="search"
              className="input-text"
              placeholder="Nombre o teléfono del representante"
              value={contactQuery}
              onChange={(event) => onContactQueryChange(event.target.value)}
            />
          </label>
          {selectedContact && (
            <p className="small muted" role="status">
              Seleccionado: <strong>{selectedContact.fullName}</strong>
              {selectedContact.phone
                ? ` · ${selectedContact.phoneCode ?? ""} ${selectedContact.phone}`
                : ""}
            </p>
          )}
          {contactResultsState === "loading" && (
            <p className="small muted" role="status">
              Buscando contactos…
            </p>
          )}
          {contactResultsState === "error" && (
            <p className="notice small" role="alert">
              No se pudieron buscar contactos en este equipo.
            </p>
          )}
          {contactResultsState === "ready" && contactResults.length === 0 && (
            <p className="small muted">Sin coincidencias en datos locales.</p>
          )}
          {contactResultsState === "ready" && contactResults.length > 0 && (
            <ul className="booking-match-list" role="list">
              {contactResults.map((row) => {
                const contact = visibleOf(row);
                if (!contact) return null;
                const label = `${contact.fullName}${contact.phone ? ` · ${contact.phoneCode ?? ""} ${contact.phone}` : ""}`;
                return (
                  <li key={contact.contactPersonId} className="booking-match-option-item">
                    <label className="booking-match-option-label">
                      <input
                        type="radio"
                        name={`${fieldId}-existing-contact`}
                        checked={selectedContactId === contact.contactPersonId}
                        onChange={() => onPickExistingContact(contact)}
                      />
                      <span>{label}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <label className="field-label" htmlFor={`${fieldId}-rel-kind`}>
        <span>Relación</span>
        <Select
          id={`${fieldId}-rel-kind`}
          className="select"
          value={relationshipKind}
          onChange={(event) => onRelationshipKindChange(event.target.value)}
        >
          {Object.entries(relationshipKindLabel).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </label>

      <details
        className="patient-form-optional"
        open={validityOpen}
        onToggle={(event) => onValidityOpenChange(event.currentTarget.open)}
      >
        <summary>Vigencia del vínculo (desde hoy por defecto)</summary>
        <div className="patient-form-optional__body">
          <div className="field-pair">
            <div className="field-label">
              <label htmlFor={`${fieldId}-valid-from`}>Válido desde</label>
              <DatePicker
                ref={validFromRef}
                id={`${fieldId}-valid-from`}
                timeZone={zone}
                required
                value={validFrom}
                onChange={onValidFromChange}
              />
            </div>
            <div className="field-label">
              <label htmlFor={`${fieldId}-valid-until`}>Válido hasta (opcional)</label>
              <DatePicker
                ref={validUntilRef}
                id={`${fieldId}-valid-until`}
                timeZone={zone}
                value={validUntil}
                onChange={onValidUntilChange}
              />
            </div>
          </div>
        </div>
      </details>
    </fieldset>
  );
}

export function PatientQuickFields({
  fieldId,
  zone,
  todayCivil,
  pediatricsActive,
  inlineInBooking,
  saving,
  createdPatientId,
  fullName,
  birthDate,
  ageExact,
  ageStage,
  basis,
  isMinorPatient,
  phoneCode,
  phone,
  homeAddress,
  identifiers,
  optionalOpen,
  willBeComplete,
  nameInputRef,
  birthDateRef,
  guardianNode,
  onRequestCancel,
  onFullNameChange,
  onBirthDateChange,
  onPhoneCodeChange,
  onPhoneChange,
  onHomeAddressChange,
  onBasisChange,
  onOptionalOpenChange,
  onUpdateIdentifier,
  onRemoveIdentifier,
  onAddIdentifier,
  onClearError,
}: {
  fieldId: string;
  zone: string;
  todayCivil: string;
  pediatricsActive: boolean;
  inlineInBooking: boolean;
  saving: boolean;
  createdPatientId: string | null;
  fullName: string;
  birthDate: string;
  ageExact: string;
  ageStage: PediatricAgeStage;
  basis: "own_document" | "minor_without_document";
  isMinorPatient: boolean;
  phoneCode: string;
  phone: string;
  homeAddress: string;
  identifiers: IdentifierDraft[];
  optionalOpen: boolean;
  willBeComplete: boolean;
  nameInputRef: RefObject<HTMLInputElement | null>;
  birthDateRef: RefObject<HTMLInputElement | null>;
  guardianNode: React.ReactNode;
  onRequestCancel: () => void;
  onFullNameChange: (val: string) => void;
  onBirthDateChange: (val: string) => void;
  onPhoneCodeChange: (val: string) => void;
  onPhoneChange: (val: string) => void;
  onHomeAddressChange: (val: string) => void;
  onBasisChange: (nextBasis: "own_document" | "minor_without_document") => void;
  onOptionalOpenChange: (open: boolean) => void;
  onUpdateIdentifier: (id: string, patch: Partial<IdentifierDraft>) => void;
  onRemoveIdentifier: (id: string) => void;
  onAddIdentifier: () => void;
  onClearError: () => void;
}) {
  const firstDoc = identifiers[0];
  const extraIdentifiers = identifiers.slice(1);
  return (
    <>
      {inlineInBooking && (
        <div className="booking-inline-register-head">
          <button
            type="button"
            className="btn btn--subtle small-button"
            disabled={saving}
            onClick={onRequestCancel}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Volver a la cita
          </button>
        </div>
      )}

      {/* Alta rápida progresiva: 4 campos principales visibles para adulto + LOPNNA <18 automático */}
      <fieldset className="booking-fields">
        <legend>Datos del paciente</legend>

        <label className="field-label" htmlFor={`${fieldId}-fullname`}>
          <span>Nombre completo</span>
          <input
            id={`${fieldId}-fullname`}
            ref={nameInputRef}
            type="text"
            className="input-text"
            autoComplete="name"
            placeholder="Ej. María Fernanda Pérez"
            value={fullName}
            onChange={(event) => onFullNameChange(event.target.value)}
          />
        </label>

        <div className="field-label">
          <label htmlFor={`${fieldId}-birth`}>
            Fecha de nacimiento{" "}
            <small className="muted">
              {basis === "minor_without_document" || pediatricsActive
                ? "(recomendada)"
                : "(opcional)"}
            </small>
          </label>
          <DatePicker
            ref={birthDateRef}
            id={`${fieldId}-birth`}
            timeZone={zone}
            value={birthDate}
            max={todayCivil}
            onChange={onBirthDateChange}
          />
          {pediatricsActive && birthDate && (
            <p className="small muted tabular">
              {ageExact} · {PEDIATRIC_AGE_STAGE_LABELS[ageStage]}
            </p>
          )}
        </div>

        {basis === "own_document" && (
          <>
            <div className="phone-row">
              <label className="field-label" htmlFor={`${fieldId}-phone-code`}>
                <span>Código</span>
                <input
                  id={`${fieldId}-phone-code`}
                  type="text"
                  className="input-text tabular"
                  value={phoneCode}
                  onChange={(event) => onPhoneCodeChange(event.target.value)}
                />
              </label>
              <label className="field-label" htmlFor={`${fieldId}-phone`}>
                <span>Teléfono{isMinorPatient ? " propio (opcional)" : ""}</span>
                <input
                  id={`${fieldId}-phone`}
                  type="tel"
                  className="input-text tabular"
                  autoComplete="tel-national"
                  placeholder="4125550199"
                  value={phone}
                  onChange={(event) => onPhoneChange(event.target.value)}
                />
              </label>
            </div>

            {firstDoc && (
              <PatientDocumentRows
                fieldId={fieldId}
                rows={[firstDoc]}
                totalIdentifiers={identifiers.length}
                editMode={false}
                showCountry={false}
                onUpdate={onUpdateIdentifier}
                onRemove={onRemoveIdentifier}
                onClearError={onClearError}
              />
            )}
          </>
        )}
      </fieldset>

      {guardianNode}

      <details
        className="patient-form-optional"
        open={optionalOpen}
        onToggle={(event) => onOptionalOpenChange(event.currentTarget.open)}
      >
        <summary>
          Más datos opcionales (identificación, país emisor, dirección)
        </summary>
        <div className="patient-form-optional__body">
          <label className="field-label" htmlFor={`${fieldId}-basis`}>
            <span>Base de identificación</span>
            <Select
              id={`${fieldId}-basis`}
              className="select"
              disabled={Boolean(createdPatientId)}
              value={basis}
              onChange={(event) =>
                onBasisChange(event.target.value as "own_document" | "minor_without_document")
              }
            >
              <option value="own_document">Persona con documento propio</option>
              <option value="minor_without_document">Menor sin documento</option>
            </Select>
          </label>

          {basis === "minor_without_document" ? (
            <>
              <PatientDocumentRows
                fieldId={fieldId}
                rows={identifiers}
                totalIdentifiers={identifiers.length}
                editMode={false}
                showCountry
                onUpdate={onUpdateIdentifier}
                onRemove={onRemoveIdentifier}
                onClearError={onClearError}
              />
              <div>
                <button
                  type="button"
                  className="btn btn--subtle small-button"
                  onClick={onAddIdentifier}
                >
                  <Plus size={16} aria-hidden="true" />
                  Añadir documento opcional
                </button>
              </div>
            </>
          ) : (
            <>
              {firstDoc && (
                <label className="field-label" htmlFor={`${fieldId}-doc-country-primary`}>
                  <span>País emisor del documento principal</span>
                  <input
                    id={`${fieldId}-doc-country-primary`}
                    type="text"
                    className="input-text tabular"
                    maxLength={2}
                    value={firstDoc.issuingCountry}
                    onChange={(event) =>
                      onUpdateIdentifier(firstDoc.id, {
                        issuingCountry: event.target.value.toUpperCase(),
                      })
                    }
                  />
                </label>
              )}
              {extraIdentifiers.length > 0 && (
                <PatientDocumentRows
                  fieldId={fieldId}
                  rows={extraIdentifiers}
                  totalIdentifiers={identifiers.length}
                  editMode={false}
                  showCountry
                  onUpdate={onUpdateIdentifier}
                  onRemove={onRemoveIdentifier}
                  onClearError={onClearError}
                />
              )}
              <div>
                <button
                  type="button"
                  className="btn btn--subtle small-button"
                  onClick={onAddIdentifier}
                >
                  <Plus size={16} aria-hidden="true" />
                  Añadir otro documento
                </button>
              </div>
            </>
          )}

          <div className="field-label">
            <label htmlFor={`${fieldId}-home-address`}>Dirección de domicilio (opcional)</label>
            <textarea
              id={`${fieldId}-home-address`}
              className="input-text"
              rows={2}
              maxLength={500}
              autoComplete="street-address"
              value={homeAddress}
              onChange={(event) => onHomeAddressChange(event.target.value)}
            />
          </div>
        </div>
      </details>

      {!inlineInBooking && fullName.trim() !== "" && (
        <p className="small muted" role="status">
          Estado estimado al guardar:{" "}
          <strong>{willBeComplete ? "Ficha completa" : "Borrador operable"}</strong>
        </p>
      )}
    </>
  );
}

export function PatientEditFields({
  fieldId,
  zone,
  todayCivil,
  pediatricsActive,
  fullName,
  birthDate,
  ageExact,
  ageStage,
  basis,
  isMinorPatient,
  phoneCode,
  phone,
  homeAddress,
  identifiers,
  nameInputRef,
  birthDateRef,
  guardianNode,
  onFullNameChange,
  onBirthDateChange,
  onPhoneCodeChange,
  onPhoneChange,
  onHomeAddressChange,
  onUpdateIdentifier,
  onRemoveIdentifier,
  onAddIdentifier,
  onClearError,
}: {
  fieldId: string;
  zone: string;
  todayCivil: string;
  pediatricsActive: boolean;
  fullName: string;
  birthDate: string;
  ageExact: string;
  ageStage: PediatricAgeStage;
  basis: "own_document" | "minor_without_document";
  isMinorPatient: boolean;
  phoneCode: string;
  phone: string;
  homeAddress: string;
  identifiers: IdentifierDraft[];
  nameInputRef: RefObject<HTMLInputElement | null>;
  birthDateRef: RefObject<HTMLInputElement | null>;
  guardianNode: React.ReactNode;
  onFullNameChange: (val: string) => void;
  onBirthDateChange: (val: string) => void;
  onPhoneCodeChange: (val: string) => void;
  onPhoneChange: (val: string) => void;
  onHomeAddressChange: (val: string) => void;
  onUpdateIdentifier: (id: string, patch: Partial<IdentifierDraft>) => void;
  onRemoveIdentifier: (id: string) => void;
  onAddIdentifier: () => void;
  onClearError: () => void;
}) {
  return (
    <div className="profile-grid">
      <section className="panel profile-editor-section" aria-labelledby={`${fieldId}-profile-h`}>
        <h2 id={`${fieldId}-profile-h`}>Datos del paciente</h2>
        <label className="field-label" htmlFor={`${fieldId}-fullname`}>
          <span>Nombre completo</span>
          <input
            id={`${fieldId}-fullname`}
            ref={nameInputRef}
            type="text"
            className="input-text"
            autoComplete="name"
            value={fullName}
            onChange={(event) => onFullNameChange(event.target.value)}
          />
        </label>

        <div className="field-label">
          <label htmlFor={`${fieldId}-birth`}>Fecha de nacimiento</label>
          <DatePicker
            ref={birthDateRef}
            id={`${fieldId}-birth`}
            timeZone={zone}
            value={birthDate}
            max={todayCivil}
            onChange={onBirthDateChange}
          />
          {pediatricsActive && birthDate && (
            <p className="small muted tabular">
              {ageExact} · {PEDIATRIC_AGE_STAGE_LABELS[ageStage]}
            </p>
          )}
        </div>

        {basis === "own_document" && (
          <div className="phone-row">
            <label className="field-label" htmlFor={`${fieldId}-phone-code`}>
              <span>Código</span>
              <input
                id={`${fieldId}-phone-code`}
                type="text"
                className="input-text tabular"
                value={phoneCode}
                onChange={(event) => onPhoneCodeChange(event.target.value)}
              />
            </label>
            <label className="field-label" htmlFor={`${fieldId}-phone`}>
              <span>Teléfono propio{isMinorPatient ? " (opcional)" : ""}</span>
              <input
                id={`${fieldId}-phone`}
                type="tel"
                className="input-text tabular"
                autoComplete="tel-national"
                value={phone}
                onChange={(event) => onPhoneChange(event.target.value)}
              />
            </label>
          </div>
        )}

        <div className="field-label">
          <label htmlFor={`${fieldId}-home-address`}>Dirección de domicilio (opcional)</label>
          <textarea
            id={`${fieldId}-home-address`}
            className="input-text"
            rows={2}
            maxLength={500}
            autoComplete="street-address"
            value={homeAddress}
            onChange={(event) => onHomeAddressChange(event.target.value)}
          />
        </div>
      </section>

      <section className="panel profile-editor-section" aria-labelledby={`${fieldId}-docs-h`}>
        <h2 id={`${fieldId}-docs-h`}>
          {basis === "minor_without_document"
            ? "Documentos del menor (opcional)"
            : "Documentos declarados"}
        </h2>
        <PatientDocumentRows
          fieldId={fieldId}
          rows={identifiers}
          totalIdentifiers={identifiers.length}
          editMode
          showCountry
          onUpdate={onUpdateIdentifier}
          onRemove={onRemoveIdentifier}
          onClearError={onClearError}
        />
        <div>
          <button type="button" className="btn btn--subtle" onClick={onAddIdentifier}>
            <Plus size={16} aria-hidden="true" />
            Añadir documento
          </button>
        </div>
      </section>

      {guardianNode}
    </div>
  );
}

export function buildRelationshipDefaultsFromRow(
  row: EntityRow<RelationshipView>,
  contactRow: EntityRow<ContactState> | null,
  zone: string,
) {
  const relView = visibleOf(row);
  if (!relView) return null;
  const contactState = contactRow ? visibleOf(contactRow) : null;
  return {
    contactName: contactState?.fullName ?? relView.contactFullName,
    contactPhoneCode: contactState?.phoneCode ?? relView.contactPhoneCode ?? "+58",
    contactPhone: contactState?.phone ?? relView.contactPhone ?? "",
    relationshipKind: relView.relationship.relationshipKind,
    validFrom: civilOfInstant(zone, relView.relationship.validFrom),
    validUntil: relView.relationship.validUntil
      ? civilOfInstant(zone, relView.relationship.validUntil)
      : "",
  };
}

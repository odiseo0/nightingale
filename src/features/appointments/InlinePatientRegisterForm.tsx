import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, CircleNotch, Plus, Trash } from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import type { ProfileState as BookingProfileState } from "../../shared/api/appointments";
import {
  baseOfPatient,
  createContactPerson,
  createPatientContactRelationship,
  getPatient,
  listContacts,
  listPatientContacts,
  listPatientIdentifiers,
  registerPatient,
  setPatientCompletion,
  visibleOf,
  type ContactState,
  type EntityRow,
} from "../../shared/api/patients";
import {
  documentTypeLabel,
  evaluatePatientCompletionFromRows,
  extractContactPersonId,
  relationshipKindLabel,
  uuidV7,
  validateResponsibleValidity,
} from "../patients/presentation";
import { civilMidnightUtc, civilOfInstant, civilToday, mutationErrorMessage } from "./presentation";
import Select from "../../components/primitives/Select";

interface IdentifierDraft {
  id: string;
  issuingCountry: string;
  documentType: string;
  documentNumber: string;
}

interface Props {
  zone: string;
  initialQuery?: string;
  confirmDiscard?: boolean;
  onCancelDiscard?: () => void;
  onConfirmDiscard?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onCancel: () => void;
  onRegistered: (patient: BookingProfileState, responsibleContactId?: string | null) => void;
}

function initialPrefillFromQuery(raw?: string): { fullName: string; documentNumber: string } {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return { fullName: "", documentNumber: "" };
  const looksLikeDocument = /^[VEJPvejp]-?\d{4,}$/.test(trimmed) || /^\d{5,}$/.test(trimmed);
  if (looksLikeDocument) {
    return { fullName: "", documentNumber: trimmed };
  }
  return { fullName: trimmed, documentNumber: "" };
}

/** Registro rápido de paciente dentro del modal de cita (sin cambiar de página). */
export default function InlinePatientRegisterForm({
  zone,
  initialQuery,
  confirmDiscard = false,
  onCancelDiscard,
  onConfirmDiscard,
  onDirtyChange,
  onCancel,
  onRegistered,
}: Props) {
  const initialPrefill = useRef(initialPrefillFromQuery(initialQuery)).current;
  const fieldId = useId();
  const [basis, setBasis] = useState<"own_document" | "minor_without_document">("own_document");
  const [fullName, setFullName] = useState(initialPrefill.fullName);
  const [birthDate, setBirthDate] = useState("");
  const [phoneCode, setPhoneCode] = useState("+58");
  const [phone, setPhone] = useState("");
  const [identifiers, setIdentifiers] = useState<IdentifierDraft[]>([
    {
      id: uuidV7(),
      issuingCountry: "VE",
      documentType: "national_id",
      documentNumber: initialPrefill.documentNumber,
    },
  ]);

  /* Responsable para menor sin documento */
  const [contactMode, setContactMode] = useState<"new" | "existing">("new");
  const [contactQuery, setContactQuery] = useState("");
  const [contactResults, setContactResults] = useState<EntityRow<ContactState>[]>([]);
  const [contactResultsState, setContactResultsState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [contactName, setContactName] = useState("");
  const [contactPhoneCode, setContactPhoneCode] = useState("+58");
  const [contactPhone, setContactPhone] = useState("");
  const [relationshipKind, setRelationshipKind] = useState("mother");
  const [validFrom, setValidFrom] = useState(() => civilToday(zone));
  const [validUntil, setValidUntil] = useState("");

  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdPatientId, setCreatedPatientId] = useState<string | null>(null);
  const [createdContactId, setCreatedContactId] = useState<string | null>(null);
  const [relationshipCreated, setRelationshipCreated] = useState(false);
  const [confirmLeaveOrphan, setConfirmLeaveOrphan] = useState(false);

  const savingRef = useRef(false);
  const contactGeneration = useRef(0);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const discardSafeBtnRef = useRef<HTMLButtonElement>(null);
  const orphanSafeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (confirmDiscard) {
      discardSafeBtnRef.current?.focus({ preventScroll: true });
    } else if (confirmLeaveOrphan) {
      orphanSafeBtnRef.current?.focus({ preventScroll: true });
    }
  }, [confirmDiscard, confirmLeaveOrphan]);

  const hasDraftChanges =
    fullName.trim() !== initialPrefill.fullName ||
    birthDate !== "" ||
    phone.trim() !== "" ||
    identifiers.some((item, idx) =>
      idx === 0
        ? item.documentNumber.trim() !== initialPrefill.documentNumber
        : item.documentNumber.trim() !== "",
    ) ||
    contactName.trim() !== "" ||
    contactPhone.trim() !== "" ||
    selectedContactId !== null ||
    createdPatientId !== null;

  useEffect(() => {
    onDirtyChange?.(hasDraftChanges);
  }, [hasDraftChanges, onDirtyChange]);

  useEffect(() => {
    window.requestAnimationFrame(() => {
      nameInputRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    if (contactMode !== "existing") return;
    const request = ++contactGeneration.current;
    if (!contactQuery.trim()) {
      setContactResults([]);
      setContactResultsState("idle");
      return;
    }
    setContactResultsState("loading");
    const timer = window.setTimeout(() => {
      listContacts({ q: contactQuery.trim(), status: "active", shows: 8 })
        .then((page) => {
          if (request !== contactGeneration.current) return;
          setContactResults(page.items);
          setContactResultsState("ready");
        })
        .catch(() => {
          if (request !== contactGeneration.current) return;
          setContactResults([]);
          setContactResultsState("error");
        });
    }, 250);
    return () => {
      contactGeneration.current += 1;
      window.clearTimeout(timer);
    };
  }, [contactMode, contactQuery]);

  function updateIdentifier(index: number, patch: Partial<IdentifierDraft>) {
    setIdentifiers((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function requestCancel() {
    if (createdPatientId && !relationshipCreated) {
      setConfirmLeaveOrphan(true);
      return;
    }
    onCancel();
  }

  function validate(): string | null {
    if (!fullName.trim()) return "Indica el nombre del paciente.";
    if (basis === "own_document") {
      if (!phone.trim()) return "Indica el teléfono del paciente (código y número).";
    }
    if (basis === "minor_without_document") {
      if (contactMode === "new" && !contactName.trim()) return "Indica el nombre del responsable.";
      if (contactMode === "existing" && !selectedContactId) return "Selecciona un contacto existente.";
      if (contactMode === "new" && !contactPhone.trim()) return "Indica el teléfono del responsable.";
      const validityError = validateResponsibleValidity(validFrom, validUntil);
      if (validityError) return validityError;
    }
    return null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current) return;
    const problem = validate();
    if (problem) {
      setFormError(problem);
      window.requestAnimationFrame(() => errorRef.current?.focus());
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    let savedPatientId = createdPatientId;
    let resolvedResponsibleId: string | null = null;

    try {
      let patientId = createdPatientId;
      if (!patientId) {
        setProgress("Guardando la ficha del paciente…");
        const result = await registerPatient({
          fullName: fullName.trim(),
          ...(birthDate ? { birthDate } : {}),
          ...(basis === "own_document"
            ? {
                phoneCode: phoneCode.trim(),
                phone: phone.trim(),
                identificationBasis: "own_document",
                identifiers: identifiers
                  .filter((i) => i.documentNumber.trim())
                  .map((i) => ({
                    id: i.id,
                    issuingCountry: i.issuingCountry.trim() || "VE",
                    documentType: i.documentType,
                    documentNumber: i.documentNumber.trim(),
                  })),
              }
            : { identificationBasis: "minor_without_document" }),
        });
        patientId = typeof result.entityKey === "string" ? result.entityKey : null;
        if (!patientId) throw new Error("sin clave de paciente");
        savedPatientId = patientId;
        setCreatedPatientId(patientId);
      }

      if (basis === "minor_without_document" && !relationshipCreated) {
        let contactPersonId: string;
        if (contactMode === "existing") {
          if (!selectedContactId) throw new Error("sin contacto seleccionado");
          contactPersonId = selectedContactId;
        } else if (createdContactId) {
          contactPersonId = createdContactId;
        } else {
          setProgress("Guardando el contacto responsable…");
          const contact = await createContactPerson({
            fullName: contactName.trim(),
            phoneCode: contactPhoneCode.trim() || "+58",
            phone: contactPhone.trim(),
          });
          const extracted = extractContactPersonId(contact.entityKey);
          if (!extracted) throw new Error("sin clave de contacto");
          setCreatedContactId(extracted);
          contactPersonId = extracted;
        }

        setProgress("Guardando el vínculo responsable…");
        const [fromY, fromM, fromD] = validFrom.split("-").map(Number);
        const cleanUntil = validUntil.trim();
        const untilPayload = cleanUntil
          ? (() => {
              const [untilY, untilM, untilD] = cleanUntil.split("-").map(Number);
              return {
                validUntil: new Date(
                  civilMidnightUtc(zone, untilY, untilM, untilD),
                ).toISOString(),
              };
            })()
          : {};
        await createPatientContactRelationship({
          patientId,
          contactPersonId,
          relationshipKind,
          isResponsibleContact: true,
          validFrom: new Date(civilMidnightUtc(zone, fromY, fromM, fromD)).toISOString(),
          ...untilPayload,
        });
        setRelationshipCreated(true);
        resolvedResponsibleId = contactPersonId;
      }

      let promotedComplete = false;
      try {
        const [currentRow, currentIds, currentRels] = await Promise.all([
          getPatient(patientId),
          listPatientIdentifiers(patientId),
          listPatientContacts({ patientId }),
        ]);
        const currentState = visibleOf(currentRow);
        if (currentState?.completionStatus === "complete") {
          promotedComplete = true;
        } else if (currentState) {
          const identifiersForCheck = currentIds
            .map((row) => visibleOf(row))
            .filter((d): d is NonNullable<typeof d> => d !== null)
            .map((d) => ({ verificationStatus: d.verificationStatus }));
          const relationshipsForCheck = currentRels
            .map((row) => visibleOf(row))
            .filter((v): v is NonNullable<typeof v> => v !== null)
            .map((v) => ({
              status: v.relationship.status,
              isResponsibleContact: v.relationship.isResponsibleContact,
              validFromCivil: civilOfInstant(zone, v.relationship.validFrom),
              validUntilCivil: v.relationship.validUntil
                ? civilOfInstant(zone, v.relationship.validUntil)
                : "",
              contactPhone: v.contactPhone,
              contactPhoneCode: v.contactPhoneCode,
            }));
          const meetsFullCompletion = evaluatePatientCompletionFromRows({
            profile: {
              fullName: currentState.fullName,
              birthDate: currentState.birthDate,
              phoneCode: currentState.phoneCode,
              phone: currentState.phone,
              identificationBasis: currentState.identificationBasis,
              status: currentState.status,
            },
            identifiers: identifiersForCheck,
            relationships: relationshipsForCheck,
            todayCivil: civilToday(zone),
          });
          if (meetsFullCompletion) {
            setProgress("Completando ficha del paciente…");
            await setPatientCompletion({
              patientId,
              base: baseOfPatient(currentRow),
              completionStatus: "complete",
            });
            promotedComplete = true;
          }
        }
      } catch {
        /* si aún falta un requisito remoto o vigencia futura, la ficha queda operable como draft */
      }

      let profile: BookingProfileState | null = null;
      try {
        const row = await getPatient(patientId);
        const state = visibleOf(row);
        if (state) {
          profile = {
            patientId: state.patientId,
            fullName: state.fullName,
            birthDate: state.birthDate,
            phoneCode: state.phoneCode,
            phone: state.phone,
            identificationBasis: state.identificationBasis,
            completionStatus: state.completionStatus,
            status: state.status,
          };
        }
      } catch {
        /* respaldo abajo si aún no responde getPatient */
      }

      onRegistered(
        profile ?? {
          patientId,
          fullName: fullName.trim(),
          birthDate: birthDate || null,
          phoneCode: basis === "own_document" ? phoneCode.trim() : null,
          phone: basis === "own_document" ? phone.trim() : null,
          identificationBasis: basis,
          completionStatus: promotedComplete ? "complete" : "draft",
          status: "active",
        },
        resolvedResponsibleId,
      );
    } catch (saveError: unknown) {
      const message = mutationErrorMessage(saveError);
      setFormError(
        savedPatientId
          ? `${message} La ficha ya quedó guardada; vuelve a intentar solo los pasos pendientes.`
          : message,
      );
      window.requestAnimationFrame(() => errorRef.current?.focus());
    } finally {
      savingRef.current = false;
      setSaving(false);
      setProgress(null);
    }
  }

  return (
    <form className="booking-form" noValidate onSubmit={(event) => void handleSubmit(event)}>
      <div className="booking-inline-register-head">
        <button type="button" className="btn btn--subtle small-button" disabled={saving} onClick={requestCancel}>
          <ArrowLeft size={16} aria-hidden="true" />
          Volver a la cita
        </button>
      </div>

      <fieldset className="booking-fields">
        <legend>Perfil del paciente</legend>

        <label className="field-label" htmlFor={`${fieldId}-fullname`}>
          <span>Nombre completo</span>
          <input
            id={`${fieldId}-fullname`}
            ref={nameInputRef}
            type="text"
            className="input-text"
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            autoComplete="name"
            placeholder="Ej. María Fernanda Pérez"
          />
        </label>

        <div className="field-pair">
          <label className="field-label" htmlFor={`${fieldId}-basis`}>
            <span>Base de identificación</span>
            <Select
              id={`${fieldId}-basis`}
              className="select"
              value={basis}
              disabled={Boolean(createdPatientId)}
              onChange={(event) => setBasis(event.target.value as typeof basis)}
            >
              <option value="own_document">Persona con documento propio</option>
              <option value="minor_without_document">Menor sin documento</option>
            </Select>
          </label>

          <div className="field-label">
            <label htmlFor={`${fieldId}-birth`}>
              Fecha de nacimiento (opcional)
            </label>
            <DatePicker
              id={`${fieldId}-birth`}
              timeZone={zone}
              value={birthDate}
              max={civilToday(zone)}
              onChange={setBirthDate}
            />
          </div>
        </div>
      </fieldset>

      {basis === "own_document" && (
        <fieldset className="booking-fields">
          <legend>Teléfono y documento (documento opcional)</legend>
          <div className="phone-row">
            <label className="field-label" htmlFor={`${fieldId}-phone-code`}>
              <span>Código</span>
              <input
                id={`${fieldId}-phone-code`}
                type="text"
                className="input-text tabular"
                value={phoneCode}
                onChange={(event) => setPhoneCode(event.target.value)}
              />
            </label>
            <label className="field-label" htmlFor={`${fieldId}-phone`}>
              <span>Teléfono</span>
              <input
                id={`${fieldId}-phone`}
                type="tel"
                className="input-text tabular"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                autoComplete="tel-national"
                placeholder="4125550199"
              />
            </label>
          </div>

          {identifiers.map((identifier, index) => (
            <div className="doc-row" key={identifier.id}>
              <label className="field-label">
                <span>Tipo</span>
                <Select
                  className="select"
                  value={identifier.documentType}
                  onChange={(event) => updateIdentifier(index, { documentType: event.target.value })}
                >
                  {Object.entries(documentTypeLabel).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </Select>
              </label>
              <label className="field-label">
                <span>Número de documento</span>
                <input
                  type="text"
                  className="input-text tabular"
                  value={identifier.documentNumber}
                  onChange={(event) => updateIdentifier(index, { documentNumber: event.target.value })}
                  placeholder="V-12345678"
                />
              </label>
              {identifiers.length > 1 && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Quitar documento"
                  onClick={() => setIdentifiers((current) => current.filter((_, i) => i !== index))}
                >
                  <Trash size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          ))}

          <div>
            <button
              type="button"
              className="btn btn--subtle small-button"
              onClick={() =>
                setIdentifiers((current) => [
                  ...current,
                  { id: uuidV7(), issuingCountry: "VE", documentType: "national_id", documentNumber: "" },
                ])
              }
            >
              <Plus size={16} aria-hidden="true" />
              Añadir otro documento
            </button>
          </div>
        </fieldset>
      )}

      {basis === "minor_without_document" && (
        <fieldset className="booking-fields">
          <legend>Responsable</legend>
          <div className="toolbar" role="radiogroup" aria-label="Origen del responsable">
            <label className="badge badge--interactive">
              <input
                type="radio"
                name="inline-contact-mode"
                checked={contactMode === "new"}
                onChange={() => {
                  setContactMode("new");
                  setCreatedContactId(null);
                  setSelectedContactId(null);
                }}
              />
              Nuevo contacto
            </label>
            <label className="badge badge--interactive">
              <input
                type="radio"
                name="inline-contact-mode"
                checked={contactMode === "existing"}
                onChange={() => {
                  setContactMode("existing");
                  setCreatedContactId(null);
                }}
              />
              Contacto existente
            </label>
          </div>

          {contactMode === "new" ? (
            <>
              <label className="field-label">
                <span>Nombre del responsable</span>
                <input
                  type="text"
                  className="input-text"
                  value={contactName}
                  onChange={(event) => {
                    setCreatedContactId(null);
                    setContactName(event.target.value);
                  }}
                />
              </label>
              <div className="phone-row">
                <label className="field-label">
                  <span>Código</span>
                  <input
                    type="text"
                    className="input-text tabular"
                    value={contactPhoneCode}
                    onChange={(event) => {
                      setCreatedContactId(null);
                      setContactPhoneCode(event.target.value);
                    }}
                  />
                </label>
                <label className="field-label">
                  <span>Teléfono del responsable</span>
                  <input
                    type="tel"
                    className="input-text tabular"
                    value={contactPhone}
                    onChange={(event) => {
                      setCreatedContactId(null);
                      setContactPhone(event.target.value);
                    }}
                  />
                </label>
              </div>
            </>
          ) : (
            <div className="od-stack">
              <label className="field-label">
                <span>Buscar contacto</span>
                <input
                  type="search"
                  className="input-text"
                  placeholder="Nombre del contacto"
                  value={contactQuery}
                  onChange={(event) => setContactQuery(event.target.value)}
                />
              </label>
              {contactResultsState === "loading" && <p className="small muted" role="status">Buscando contactos…</p>}
              {contactResultsState === "error" && (
                <p className="notice" role="alert">No se pudieron buscar contactos en este equipo.</p>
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
                            name="inline-existing-contact"
                            checked={selectedContactId === contact.contactPersonId}
                            onChange={() => setSelectedContactId(contact.contactPersonId)}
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

          <div className="field-pair">
            <label className="field-label">
              <span>Relación</span>
              <Select
                className="select"
                value={relationshipKind}
                onChange={(event) => setRelationshipKind(event.target.value)}
              >
                {Object.entries(relationshipKindLabel).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </Select>
            </label>
            <div className="field-label">
              <label htmlFor={`${fieldId}-valid-from`}>Válido desde</label>
              <DatePicker
                id={`${fieldId}-valid-from`}
                timeZone={zone}
                required
                value={validFrom}
                onChange={setValidFrom}
              />
            </div>
          </div>

          <div className="field-label">
            <label htmlFor={`${fieldId}-valid-until`}>Válido hasta (opcional)</label>
            <DatePicker
              id={`${fieldId}-valid-until`}
              timeZone={zone}
              value={validUntil}
              onChange={setValidUntil}
            />
          </div>
        </fieldset>
      )}

      {progress && (
        <p className="small muted" role="status">
          <CircleNotch size={16} className="spin" aria-hidden="true" /> {progress}
        </p>
      )}

      {formError && (
        <p ref={errorRef} className="form-error" role="alert" tabIndex={-1}>
          {formError}
        </p>
      )}

      {confirmDiscard ? (
        <div className="booking-discard-bar" role="alertdialog" aria-label="¿Descartar esta cita?">
          <span>¿Descartar los datos ingresados?</span>
          <div className="toolbar">
            <button ref={discardSafeBtnRef} type="button" className="btn btn--primary" onClick={onCancelDiscard}>
              Seguir editando
            </button>
            <button type="button" className="btn" onClick={onConfirmDiscard}>
              Descartar
            </button>
          </div>
        </div>
      ) : confirmLeaveOrphan ? (
        <div className="booking-discard-bar" role="alertdialog" aria-label="La ficha del menor ya se guardó">
          <span>La ficha del menor ya quedó guardada en este equipo sin contacto responsable.</span>
          <div className="toolbar">
            <button
              ref={orphanSafeBtnRef}
              type="button"
              className="btn btn--primary"
              onClick={() => setConfirmLeaveOrphan(false)}
            >
              Seguir completando responsable
            </button>
            <button type="button" className="btn" onClick={onCancel}>
              Volver a la cita sin responsable
            </button>
          </div>
        </div>
      ) : (
        <div className="form-actions">
          <button type="button" className="btn" disabled={saving} onClick={requestCancel}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? (
              <>
                <CircleNotch size={16} className="spin" aria-hidden="true" />
                Guardando…
              </>
            ) : (
              "Registrar y seleccionar"
            )}
          </button>
        </div>
      )}
    </form>
  );
}

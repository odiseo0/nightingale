import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  MagnifyingGlass,
  Plus,
  Trash,
  Warning,
} from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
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
  civilMidnightUtc,
  civilOfInstant,
  civilToday,
  mutationErrorMessage,
} from "../appointments/presentation";
import {
  formatAdministrativeExactAge,
  PEDIATRIC_AGE_STAGE_LABELS,
  pediatricAgeStageOf,
} from "./directory-helpers";
import {
  computeRegistrationWizardSteps,
  documentTypeLabel,
  evaluatePatientCompletionFromRows,
  extractContactPersonId,
  isMinorOnCivilDate,
  patientMeetsFullCompletion,
  relationshipKindLabel,
  uuidV7,
  validateWizardDetailsStep,
  validateWizardGuardianStep,
  validateWizardIdentityStep,
} from "./presentation";

const MESSAGE_KEY = "pacientes:mensaje";

interface IdentifierDraft {
  id: string;
  issuingCountry: string;
  documentType: string;
  documentNumber: string;
}

interface Props {
  open: boolean;
  zone: string;
  pediatricsActive: boolean;
  initialFullName?: string;
  onClose: () => void;
  onRegistered: (patientId: string) => void;
}

/** Modal guiado tipo wizard para registrar un paciente nuevo (estrictamente administrativo). */
export default function PatientRegistrationWizardModal({
  open,
  zone,
  pediatricsActive,
  initialFullName = "",
  onClose,
  onRegistered,
}: Props) {
  const formId = useId();
  const fullNameInputRef = useRef<HTMLInputElement>(null);
  const birthDateRef = useRef<HTMLInputElement>(null);
  const validFromRef = useRef<HTMLInputElement>(null);
  const validUntilRef = useRef<HTMLInputElement>(null);
  const contactGenRef = useRef(0);
  const savingRef = useRef(false);
  const wasOpenRef = useRef(false);
  const basisTouchedRef = useRef(false);
  const validFromTouchedRef = useRef(false);
  const todayCivil = civilToday(zone);

  const defaultBasis = pediatricsActive ? "minor_without_document" : "own_document";
  const defaultDocType = defaultBasis === "minor_without_document" ? "school_id" : "national_id";

  const [stepIndex, setStepIndex] = useState(0);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const [fullName, setFullName] = useState("");
  const [basis, setBasis] = useState<"own_document" | "minor_without_document">(defaultBasis);
  const [birthDate, setBirthDate] = useState("");
  const [phoneCode, setPhoneCode] = useState("+58");
  const [phone, setPhone] = useState("");
  const [homeAddress, setHomeAddress] = useState("");
  const [identifiers, setIdentifiers] = useState<IdentifierDraft[]>([
    { id: uuidV7(), issuingCountry: "VE", documentType: defaultDocType, documentNumber: "" },
  ]);

  const [contactMode, setContactMode] = useState<"new" | "existing">("new");
  const [contactQuery, setContactQuery] = useState("");
  const [contactResults, setContactResults] = useState<EntityRow<ContactState>[]>([]);
  const [contactResultsState, setContactResultsState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [selectedContactSnapshot, setSelectedContactSnapshot] = useState<ContactState | null>(null);
  const [contactName, setContactName] = useState("");
  const [contactPhoneCode, setContactPhoneCode] = useState("+58");
  const [contactPhone, setContactPhone] = useState("");
  const [relationshipKind, setRelationshipKind] = useState("mother");
  const [validFrom, setValidFrom] = useState(todayCivil);
  const [validUntil, setValidUntil] = useState("");

  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);
  const [createdPatientId, setCreatedPatientId] = useState<string | null>(null);
  const [createdContactId, setCreatedContactId] = useState<string | null>(null);
  const [relationshipCreated, setRelationshipCreated] = useState(false);

  function resetWizard() {
    basisTouchedRef.current = false;
    validFromTouchedRef.current = false;
    const nextBasis = pediatricsActive ? "minor_without_document" : "own_document";
    const nextDocType = nextBasis === "minor_without_document" ? "school_id" : "national_id";
    setStepIndex(0);
    setConfirmDiscard(false);
    setFullName(initialFullName.trim());
    setBasis(nextBasis);
    setBirthDate("");
    setPhoneCode("+58");
    setPhone("");
    setHomeAddress("");
    setIdentifiers([
      { id: uuidV7(), issuingCountry: "VE", documentType: nextDocType, documentNumber: "" },
    ]);
    setContactMode("new");
    setContactQuery("");
    setContactResults([]);
    setContactResultsState("idle");
    setSelectedContactId(null);
    setSelectedContactSnapshot(null);
    setContactName("");
    setContactPhoneCode("+58");
    setContactPhone("");
    setRelationshipKind("mother");
    setValidFrom(civilToday(zone));
    setValidUntil("");
    setSaving(false);
    setProgress(null);
    setStepError(null);
    setCreatedPatientId(null);
    setCreatedContactId(null);
    setRelationshipCreated(false);
  }

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      resetWizard();
    }
    wasOpenRef.current = open;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const isMinorPatient =
    basis === "minor_without_document" || isMinorOnCivilDate(birthDate, todayCivil);
  const requiresGuardian = isMinorPatient;
  const steps = useMemo(
    () => computeRegistrationWizardSteps(requiresGuardian),
    [requiresGuardian],
  );
  const safeStepIndex = Math.min(stepIndex, steps.length - 1);
  const currentStep = steps[safeStepIndex];
  const isLastStep = safeStepIndex === steps.length - 1;
  const minStep = createdPatientId ? 1 : 0;

  const dirty = Boolean(
    fullName.trim() ||
      birthDate ||
      phone.trim() ||
      homeAddress.trim() ||
      contactName.trim() ||
      contactPhone.trim() ||
      selectedContactId ||
      identifiers.some((i) => i.documentNumber.trim()),
  );

  useEffect(() => {
    if (!open || dirty || createdPatientId) return;
    if (!basisTouchedRef.current) {
      const nextBasis = pediatricsActive ? "minor_without_document" : "own_document";
      setBasis(nextBasis);
      setIdentifiers((prev) =>
        prev.length === 1 && !prev[0].documentNumber.trim()
          ? [
              {
                ...prev[0],
                documentType: nextBasis === "minor_without_document" ? "school_id" : "national_id",
              },
            ]
          : prev,
      );
    }
    if (!validFromTouchedRef.current) {
      setValidFrom(civilToday(zone));
    }
  }, [open, pediatricsActive, zone, dirty, createdPatientId]);

  const selectedContact =
    (selectedContactSnapshot && selectedContactSnapshot.contactPersonId === selectedContactId
      ? selectedContactSnapshot
      : null) ??
    (selectedContactId
      ? contactResults.map((row) => visibleOf(row)).find((c) => c?.contactPersonId === selectedContactId) ?? null
      : null);
  const guardianHasPhone =
    contactMode === "existing"
      ? Boolean(selectedContact?.phone?.trim())
      : Boolean(contactPhone.trim());
  const hasOwnDocument = identifiers.some((i) => i.documentNumber.trim().length > 0);
  const willBeComplete = patientMeetsFullCompletion({
    basis,
    fullName,
    birthDate,
    phone,
    hasOwnDocument,
    hasActiveResponsibleWithPhone: requiresGuardian && guardianHasPhone,
    validFrom,
    validUntil,
    todayCivil,
  });

  function handleRequestClose() {
    if (saving) return;
    if ((dirty || createdPatientId) && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    if (createdPatientId) {
      const savedId = createdPatientId;
      resetWizard();
      onRegistered(savedId);
      return;
    }
    resetWizard();
    onClose();
  }

  async function handleSearchContacts() {
    const gen = ++contactGenRef.current;
    setContactResultsState("loading");
    try {
      const page = await listContacts({
        ...(contactQuery.trim() ? { q: contactQuery.trim() } : {}),
        shows: 10,
      });
      if (gen !== contactGenRef.current) return;
      setContactResults(page.items);
      setContactResultsState("ready");
    } catch {
      if (gen !== contactGenRef.current) return;
      setContactResults([]);
      setContactResultsState("error");
    }
  }

  function checkDateInput(ref: React.RefObject<HTMLInputElement | null>): boolean {
    const input = ref.current;
    if (!input || input.disabled) return true;
    if (input.dataset.pendingCommit === "true") {
      input.setCustomValidity("Confirma la fecha antes de continuar");
    }
    if (!input.validity.valid) {
      setStepError("Revisa la fecha ingresada antes de continuar.");
      input.focus({ preventScroll: true });
      input.reportValidity();
      return false;
    }
    return true;
  }

  function handleNext() {
    setStepError(null);
    setConfirmDiscard(false);
    if (currentStep.id === "identity") {
      if (!checkDateInput(birthDateRef)) return;
      const err = validateWizardIdentityStep({
        fullName,
        basis,
        birthDate,
        todayCivil,
      });
      if (err) {
        setStepError(err);
        return;
      }
    } else if (currentStep.id === "guardian") {
      if (!checkDateInput(validFromRef) || !checkDateInput(validUntilRef)) return;
      const err = validateWizardGuardianStep({
        contactMode,
        selectedContactId,
        contactName,
        validFrom,
        validUntil,
      });
      if (err) {
        setStepError(err);
        return;
      }
    }
    const nextIdx = Math.min(safeStepIndex + 1, steps.length - 1);
    setStepIndex(nextIdx);
  }

  function handleBack() {
    setStepError(null);
    setConfirmDiscard(false);
    setStepIndex((prev) => Math.max(minStep, prev - 1));
  }

  async function maybePromoteCompletion(targetPatientId: string) {
    try {
      const [freshRow, freshIds, freshRels] = await Promise.all([
        getPatient(targetPatientId),
        listPatientIdentifiers(targetPatientId),
        listPatientContacts({ patientId: targetPatientId }),
      ]);
      const freshState = visibleOf(freshRow);
      if (!freshState || freshState.completionStatus === "complete") return;
      const meets = evaluatePatientCompletionFromRows({
        profile: {
          fullName: freshState.fullName,
          birthDate: freshState.birthDate,
          phoneCode: freshState.phoneCode,
          phone: freshState.phone,
          identificationBasis: freshState.identificationBasis,
          status: freshState.status,
        },
        identifiers: freshIds
          .map((row) => visibleOf(row))
          .filter((d): d is NonNullable<typeof d> => d !== null)
          .map((d) => ({ verificationStatus: d.verificationStatus })),
        relationships: freshRels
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
          })),
        todayCivil,
      });
      if (!meets) return;
      setProgress("Completando ficha del paciente…");
      await setPatientCompletion({
        patientId: targetPatientId,
        base: baseOfPatient(freshRow),
        completionStatus: "complete",
      });
    } catch {
      /* Si falta algún dato remoto o vigencia futura, la ficha permanece operable como borrador. */
    }
  }

  async function handleSubmit() {
    if (savingRef.current || saving) return;
    setStepError(null);
    if (!checkDateInput(birthDateRef)) {
      setStepIndex(0);
      return;
    }
    if (requiresGuardian && (!checkDateInput(validFromRef) || !checkDateInput(validUntilRef))) {
      setStepIndex(1);
      return;
    }
    const idErr = validateWizardIdentityStep({ fullName, basis, birthDate, todayCivil });
    if (idErr) {
      setStepIndex(0);
      setStepError(idErr);
      return;
    }
    if (requiresGuardian) {
      const guardianErr = validateWizardGuardianStep({
        contactMode,
        selectedContactId,
        contactName,
        validFrom,
        validUntil,
      });
      if (guardianErr) {
        setStepIndex(1);
        setStepError(guardianErr);
        return;
      }
    }
    const detailsErr = validateWizardDetailsStep({ homeAddress, identifiers });
    if (detailsErr) {
      setStepError(detailsErr);
      return;
    }

    savingRef.current = true;
    setSaving(true);
    let savedPatientId = createdPatientId;
    try {
      let patientId = createdPatientId;
      if (!patientId) {
        setProgress("Guardando la ficha del paciente…");
        const cleanHomeAddress = homeAddress.trim();
        const nonEmptyIdentifiers = identifiers
          .filter((i) => i.documentNumber.trim())
          .map((i) => ({
            id: i.id,
            issuingCountry: (i.issuingCountry.trim() || "VE").toUpperCase(),
            documentType: i.documentType,
            documentNumber: i.documentNumber.trim(),
          }));
        const result = await registerPatient({
          fullName: fullName.trim(),
          ...(birthDate ? { birthDate } : {}),
          ...(cleanHomeAddress ? { homeAddress: cleanHomeAddress } : {}),
          ...(nonEmptyIdentifiers.length > 0 ? { identifiers: nonEmptyIdentifiers } : {}),
          ...(basis === "own_document"
            ? {
                ...(phone.trim()
                  ? { phoneCode: phoneCode.trim() || "+58", phone: phone.trim() }
                  : {}),
                identificationBasis: "own_document",
              }
            : { identificationBasis: "minor_without_document" }),
        });
        patientId = typeof result.entityKey === "string" ? result.entityKey : null;
        if (!patientId) throw new Error("sin clave de paciente");
        savedPatientId = patientId;
        setCreatedPatientId(patientId);
      }

      if (requiresGuardian && !relationshipCreated) {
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
            ...(contactPhone.trim()
              ? { phoneCode: contactPhoneCode.trim() || "+58", phone: contactPhone.trim() }
              : {}),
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
      }

      await maybePromoteCompletion(patientId);
      sessionStorage.setItem(MESSAGE_KEY, "Paciente guardado en este equipo.");
      resetWizard();
      onRegistered(patientId);
    } catch (saveError: unknown) {
      const message = mutationErrorMessage(saveError);
      setStepError(
        savedPatientId
          ? `${message} La ficha ya quedó guardada; vuelve a intentar solo los pasos pendientes.`
          : message,
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
      setProgress(null);
    }
  }

  function updateIdentifier(id: string, patch: Partial<IdentifierDraft>) {
    setIdentifiers((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function addIdentifierRow() {
    setIdentifiers((prev) => [
      ...prev,
      {
        id: uuidV7(),
        issuingCountry: "VE",
        documentType: basis === "minor_without_document" ? "school_id" : "national_id",
        documentNumber: "",
      },
    ]);
  }

  const ageStage = pediatricAgeStageOf(birthDate, todayCivil);
  const ageExact = formatAdministrativeExactAge(birthDate, todayCivil);
  const guardianSummaryLabel =
    contactMode === "existing"
      ? selectedContact?.fullName ?? "Por seleccionar"
      : contactName.trim() || "Sin nombre";

  return (
    <Modal
      open={open}
      title="Registrar paciente"
      maxWidth={660}
      closedBy={saving ? "none" : dirty ? "closerequest" : "any"}
      initialFocusRef={fullNameInputRef}
      onClose={handleRequestClose}
      footer={
        <>
          {safeStepIndex <= minStep ? (
            <button type="button" className="btn" disabled={saving} onClick={handleRequestClose}>
              {createdPatientId ? "Cerrar" : "Cancelar"}
            </button>
          ) : (
            <button type="button" className="btn" disabled={saving} onClick={handleBack}>
              <ArrowLeft size={16} aria-hidden="true" />
              Atrás
            </button>
          )}
          {isLastStep ? (
            <button
              type="button"
              className="btn btn--primary"
              disabled={saving}
              onClick={() => void handleSubmit()}
            >
              {saving ? (progress ?? "Guardando…") : "Registrar paciente"}
            </button>
          ) : (
            <button type="button" className="btn btn--primary" disabled={saving} onClick={handleNext}>
              Siguiente
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          )}
        </>
      }
    >
      <div className="patient-wizard-body">
        <ol className="patient-wizard-steps" aria-label="Pasos de registro">
          {steps.map((step, idx) => {
            const isCurrent = idx === safeStepIndex;
            const isDone = idx < safeStepIndex;
            const canJump = !saving && idx < safeStepIndex && idx >= minStep;
            return (
              <li
                key={step.id}
                className={`patient-wizard-step${isCurrent ? " is-current" : ""}${isDone ? " is-done" : ""}`}
                aria-current={isCurrent ? "step" : undefined}
              >
                <button
                  type="button"
                  className="patient-wizard-step-btn"
                  disabled={!canJump}
                  onClick={() => {
                    if (!canJump) return;
                    setStepError(null);
                    setStepIndex(idx);
                  }}
                >
                  <span className="patient-wizard-step-num tabular" aria-hidden="true">
                    {isDone ? <Check size={14} /> : idx + 1}
                  </span>
                  <span>{step.label}</span>
                </button>
              </li>
            );
          })}
        </ol>

        {confirmDiscard && (
          <div className="patient-wizard-discard" role="alert">
            <span className="small">
              {createdPatientId
                ? "La ficha del paciente ya fue guardada; solo falta completar el representante."
                : "Hay datos sin guardar en este registro."}
            </span>
            <div className="group">
              <button
                type="button"
                className="btn small-button"
                onClick={() => setConfirmDiscard(false)}
              >
                {createdPatientId ? "Seguir completando" : "Seguir editando"}
              </button>
              <button
                type="button"
                className={createdPatientId ? "btn btn--primary small-button" : "btn btn--danger small-button"}
                onClick={() => {
                  if (createdPatientId) {
                    const savedId = createdPatientId;
                    resetWizard();
                    onRegistered(savedId);
                    return;
                  }
                  resetWizard();
                  onClose();
                }}
              >
                {createdPatientId ? "Ir a la ficha guardada" : "Descartar"}
              </button>
            </div>
          </div>
        )}

        {stepError && (
          <p className="field-error small patient-wizard-alert" role="alert">
            <Warning size={14} aria-hidden="true" />
            <span>{stepError}</span>
          </p>
        )}

        {currentStep.id === "identity" && (
          <div className="fields">
            <label className="field" htmlFor={`${formId}-fullname`}>
              <span>Nombre completo</span>
              <input
                ref={fullNameInputRef}
                id={`${formId}-fullname`}
                type="text"
                autoComplete="name"
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  if (stepError) setStepError(null);
                }}
                placeholder="Ej. Sofía Hernández"
              />
            </label>

            <label className="field" htmlFor={`${formId}-basis`}>
              <span>Base de identificación</span>
              <Select
                id={`${formId}-basis`}
                value={basis}
                onChange={(e) => {
                  const nextBasis = e.target.value as "own_document" | "minor_without_document";
                  basisTouchedRef.current = true;
                  setBasis(nextBasis);
                  setStepError(null);
                  setIdentifiers((prev) =>
                    prev.length === 1 && !prev[0].documentNumber.trim()
                      ? [
                          {
                            ...prev[0],
                            documentType:
                              nextBasis === "minor_without_document" ? "school_id" : "national_id",
                          },
                        ]
                      : prev,
                  );
                }}
              >
                <option value="own_document">Persona con documento propio</option>
                <option value="minor_without_document">Menor sin documento</option>
              </Select>
            </label>

            <div className="field">
              <label htmlFor={`${formId}-birth`}>
                Fecha de nacimiento{" "}
                <small className="muted">
                  {basis === "minor_without_document" || pediatricsActive
                    ? "(recomendada)"
                    : "(opcional)"}
                </small>
              </label>
              <DatePicker
                ref={birthDateRef}
                id={`${formId}-birth`}
                timeZone={zone}
                value={birthDate}
                max={todayCivil}
                onChange={(val) => {
                  setBirthDate(val);
                  if (stepError) setStepError(null);
                }}
              />
              {pediatricsActive && birthDate && (
                <p className="small muted tabular">
                  {ageExact} · {PEDIATRIC_AGE_STAGE_LABELS[ageStage]}
                </p>
              )}
            </div>

            {requiresGuardian && (
              <p className="notice small">
                Por ser menor de edad (LOPNNA &lt;18 años), en el siguiente paso se registrará su representante legal.
              </p>
            )}
          </div>
        )}

        {currentStep.id === "guardian" && (
          <div className="fields">
            <div className="clinical-filter" role="group" aria-label="Origen del representante">
              <button
                type="button"
                className="btn small-button"
                aria-pressed={contactMode === "new"}
                onClick={() => {
                  if (contactMode !== "new") {
                    setContactMode("new");
                    setSelectedContactId(null);
                    setSelectedContactSnapshot(null);
                    setStepError(null);
                  }
                }}
              >
                Contacto nuevo
              </button>
              <button
                type="button"
                className="btn small-button"
                aria-pressed={contactMode === "existing"}
                onClick={() => {
                  if (contactMode !== "existing") {
                    setContactMode("existing");
                    setSelectedContactId(null);
                    setSelectedContactSnapshot(null);
                    setStepError(null);
                    if (contactResultsState === "idle") {
                      void handleSearchContacts();
                    }
                  }
                }}
              >
                Buscar existente
              </button>
            </div>

            {contactMode === "new" ? (
              <>
                <label className="field" htmlFor={`${formId}-contact-name`}>
                  <span>Nombre completo del representante</span>
                  <input
                    id={`${formId}-contact-name`}
                    type="text"
                    value={contactName}
                    onChange={(e) => {
                      setContactName(e.target.value);
                      if (stepError) setStepError(null);
                    }}
                  />
                </label>
                <div className="phone-row">
                  <label className="field" htmlFor={`${formId}-contact-code`}>
                    <span>Código</span>
                    <input
                      id={`${formId}-contact-code`}
                      type="text"
                      className="tabular"
                      value={contactPhoneCode}
                      onChange={(e) => setContactPhoneCode(e.target.value)}
                    />
                  </label>
                  <label className="field" htmlFor={`${formId}-contact-phone`}>
                    <span>Teléfono</span>
                    <input
                      id={`${formId}-contact-phone`}
                      type="tel"
                      className="tabular"
                      value={contactPhone}
                      onChange={(e) => setContactPhone(e.target.value)}
                    />
                  </label>
                </div>
              </>
            ) : (
              <div className="fields">
                <div className="toolbar">
                  <input
                    type="search"
                    aria-label="Buscar contacto existente"
                    placeholder="Nombre o teléfono del responsable"
                    value={contactQuery}
                    onChange={(e) => setContactQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleSearchContacts();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void handleSearchContacts()}
                  >
                    <MagnifyingGlass size={16} aria-hidden="true" />
                    Buscar
                  </button>
                </div>
                {contactResultsState === "loading" && (
                  <p className="small muted">Buscando contactos…</p>
                )}
                {contactResultsState === "error" && (
                  <p className="small field-error">No se pudieron leer los contactos.</p>
                )}
                {contactResultsState === "ready" && contactResults.length === 0 && (
                  <p className="small muted">No se encontraron contactos.</p>
                )}
                {contactResults.length > 0 && (
                  <ul className="choice-list">
                    {contactResults.map((row) => {
                      const contact = visibleOf(row);
                      if (!contact) return null;
                      return (
                        <li key={contact.contactPersonId}>
                          <label className="choice-list-item">
                            <input
                              type="radio"
                              name={`${formId}-existing-contact`}
                              checked={selectedContactId === contact.contactPersonId}
                              onChange={() => {
                                setSelectedContactId(contact.contactPersonId);
                                setSelectedContactSnapshot(contact);
                                if (stepError) setStepError(null);
                              }}
                            />
                            <span>
                              {contact.fullName}
                              {contact.phone ? ` · ${contact.phoneCode ?? ""} ${contact.phone}` : ""}
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            <div className="validity-row">
              <label className="field" htmlFor={`${formId}-rel-kind`}>
                <span>Relación</span>
                <Select
                  id={`${formId}-rel-kind`}
                  value={relationshipKind}
                  onChange={(e) => setRelationshipKind(e.target.value)}
                >
                  {Object.entries(relationshipKindLabel).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </label>
              <div className="field">
                <label htmlFor={`${formId}-valid-from`}>Válido desde</label>
                <DatePicker
                  ref={validFromRef}
                  id={`${formId}-valid-from`}
                  timeZone={zone}
                  required
                  value={validFrom}
                  onChange={(val) => {
                    validFromTouchedRef.current = true;
                    setValidFrom(val);
                  }}
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-valid-until`}>Válido hasta (opcional)</label>
                <DatePicker
                  ref={validUntilRef}
                  id={`${formId}-valid-until`}
                  timeZone={zone}
                  value={validUntil}
                  onChange={setValidUntil}
                />
              </div>
            </div>
          </div>
        )}

        {currentStep.id === "details" && (
          <div className="fields">
            {basis === "own_document" && (
              <div className="phone-row">
                <label className="field" htmlFor={`${formId}-phone-code`}>
                  <span>Código</span>
                  <input
                    id={`${formId}-phone-code`}
                    type="text"
                    className="tabular"
                    value={phoneCode}
                    onChange={(e) => setPhoneCode(e.target.value)}
                  />
                </label>
                <label className="field" htmlFor={`${formId}-phone`}>
                  <span>Teléfono directo</span>
                  <input
                    id={`${formId}-phone`}
                    type="tel"
                    className="tabular"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </label>
              </div>
            )}

            <label className="field" htmlFor={`${formId}-address`}>
              <span>
                Domicilio <small className="muted">(opcional)</small>
              </span>
              <input
                id={`${formId}-address`}
                type="text"
                maxLength={500}
                value={homeAddress}
                onChange={(e) => setHomeAddress(e.target.value)}
              />
            </label>

            <div className="fields">
              <div className="toolbar">
                <strong>Documentos de identidad</strong>
                <button
                  type="button"
                  className="btn small-button"
                  onClick={addIdentifierRow}
                >
                  <Plus size={14} aria-hidden="true" />
                  Agregar documento
                </button>
              </div>
              {identifiers.map((doc, idx) => (
                <div key={doc.id} className="doc-row">
                  <label className="field">
                    <span>País</span>
                    <input
                      type="text"
                      maxLength={3}
                      value={doc.issuingCountry}
                      onChange={(e) => updateIdentifier(doc.id, { issuingCountry: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span>Tipo</span>
                    <Select
                      value={doc.documentType}
                      onChange={(e) => updateIdentifier(doc.id, { documentType: e.target.value })}
                    >
                      {Object.entries(documentTypeLabel).map(([val, label]) => (
                        <option key={val} value={val}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </label>
                  <label className="field">
                    <span>Número</span>
                    <input
                      type="text"
                      className="tabular"
                      value={doc.documentNumber}
                      onChange={(e) => updateIdentifier(doc.id, { documentNumber: e.target.value })}
                    />
                  </label>
                  {identifiers.length > 1 && (
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Quitar documento ${idx + 1}`}
                      onClick={() =>
                        setIdentifiers((prev) => prev.filter((item) => item.id !== doc.id))
                      }
                    >
                      <Trash size={16} aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="patient-wizard-summary">
              <div className="toolbar">
                <strong>Resumen del registro</strong>
                <span className="badge" data-tone={willBeComplete ? "green" : "amber"}>
                  {willBeComplete ? "Ficha completa" : "Se guardará como borrador"}
                </span>
              </div>
              <dl className="facts">
                <div>
                  <dt>Paciente</dt>
                  <dd>{fullName.trim() || "Sin nombre"}</dd>
                </div>
                <div>
                  <dt>Identificación</dt>
                  <dd>
                    {basis === "minor_without_document"
                      ? "Menor sin documento"
                      : "Persona con documento propio"}
                    {birthDate ? ` · ${ageExact}` : ""}
                  </dd>
                </div>
                {requiresGuardian && (
                  <div>
                    <dt>Representante legal</dt>
                    <dd>
                      {guardianSummaryLabel} ({relationshipKindLabel[relationshipKind] ?? relationshipKind})
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

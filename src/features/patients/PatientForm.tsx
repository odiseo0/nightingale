import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";
import {
  listContacts,
  listPatientContacts,
  visibleOf,
  type ContactState,
  type EntityRow,
  type ProfileState,
  type RelationshipView,
} from "../../shared/api/patients";
import {
  civilOfInstant,
  civilToday,
  mutationErrorMessage,
} from "../appointments/presentation";
import {
  formatAdministrativeExactAge,
  pediatricAgeStageOf,
} from "./directory-helpers";
import {
  buildInitialIdentifiers,
  buildRelationshipDefaultsFromRow,
  parseInitialQuery,
  PatientEditFields,
  PatientGuardianFieldset,
  PatientQuickFields,
  type ContactMode,
  type IdentifierDraft,
  type PatientFormEditSeed,
  type PatientFormSavedPayload,
  type PatientFormSubmitIntent,
} from "./PatientFormFields";
import { PatientFormFooter } from "./PatientFormFooter";
import {
  persistPatientCreate,
  persistPatientEdit,
} from "./patient-form-persistence";
import {
  isMinorOnCivilDate,
  patientMeetsFullCompletion,
  uuidV7,
  validateWizardDetailsStep,
  validateWizardGuardianStep,
  validateWizardIdentityStep,
} from "./presentation";

export type {
  PatientFormEditSeed,
  PatientFormSavedPayload,
  PatientFormSubmitIntent,
};

const MESSAGE_KEY = "pacientes:mensaje";

interface Props {
  mode: "quick" | "edit";
  zone: string;
  pediatricsActive: boolean;
  initialFullName?: string;
  initialQuery?: string;
  editSeed?: PatientFormEditSeed;
  inlineInBooking?: boolean;
  canBook?: boolean;
  confirmDiscard?: boolean;
  onCancelDiscard?: () => void;
  onConfirmDiscard?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSavingChange?: (saving: boolean) => void;
  onProfileRowChange?: (row: EntityRow<ProfileState>) => void;
  onCancel: () => void;
  onSaved: (result: PatientFormSavedPayload) => void;
  formRef?: RefObject<HTMLFormElement | null>;
  initialFocusRef?: RefObject<HTMLInputElement | null>;
  leftActions?: ReactNode;
  statusMessage?: string | null;
  statusConfirmSlot?: ReactNode;
}

/** Formulario único y progresivo de alta y edición administrativa de pacientes (LOPNNA <18 unificado). */
export default function PatientForm({
  mode,
  zone,
  pediatricsActive,
  initialFullName = "",
  initialQuery = "",
  editSeed,
  inlineInBooking = false,
  canBook = false,
  confirmDiscard = false,
  onCancelDiscard,
  onConfirmDiscard,
  onDirtyChange,
  onSavingChange,
  onProfileRowChange,
  onCancel,
  onSaved,
  formRef: externalFormRef,
  initialFocusRef,
  leftActions,
  statusMessage = null,
  statusConfirmSlot = null,
}: Props) {
  const fieldId = useId();
  const todayCivil = civilToday(zone);
  const editMode = mode === "edit" && Boolean(editSeed);
  const initialPrefill = useRef(parseInitialQuery(initialQuery, initialFullName)).current;

  const initialProfileState = editSeed ? visibleOf(editSeed.profileRow) : null;
  const initialRelView = editSeed?.responsibleRow ? visibleOf(editSeed.responsibleRow) : null;
  const initialContactState = editSeed?.contactRow ? visibleOf(editSeed.contactRow) : null;

  const initialBasis: "own_document" | "minor_without_document" = editMode
    ? initialProfileState?.identificationBasis === "minor_without_document"
      ? "minor_without_document"
      : "own_document"
    : pediatricsActive
      ? "minor_without_document"
      : "own_document";
  const initialDocType =
    initialBasis === "minor_without_document" ? "school_id" : "national_id";

  const [profileRow, setProfileRow] = useState<EntityRow<ProfileState> | null>(
    editSeed?.profileRow ?? null,
  );
  // #8: keep profileRow synced when PatientEditorPage activates/deactivates the profile
  // without resetting any in-progress form fields.
  useEffect(() => {
    if (editSeed?.profileRow) {
      setProfileRow(editSeed.profileRow);
    }
  }, [editSeed?.profileRow]);

  const [loadedIdentifiers, setLoadedIdentifiers] = useState<string[]>(() =>
    editSeed
      ? editSeed.identifierRows
          .map((item) => visibleOf(item))
          .filter((d): d is NonNullable<typeof d> => d !== null)
          .map((d) => `${d.issuingCountry.toUpperCase()}:${d.documentType}:${d.documentNumber}`)
      : [],
  );
  const [loadedRelationships, setLoadedRelationships] = useState<EntityRow<RelationshipView>[]>(
    editSeed?.relationshipRows ?? [],
  );
  const [loadedResponsibleRow, setLoadedResponsibleRow] =
    useState<EntityRow<RelationshipView> | null>(editSeed?.responsibleRow ?? null);
  const [loadedContactRow, setLoadedContactRow] = useState<EntityRow<ContactState> | null>(
    editSeed?.contactRow ?? null,
  );
  const contactLoadFailed = editSeed?.contactLoadFailed ?? false;

  const [basis, setBasis] = useState<"own_document" | "minor_without_document">(initialBasis);
  const [fullName, setFullName] = useState(
    editMode ? (initialProfileState?.fullName ?? "") : initialPrefill.fullName,
  );
  const [birthDate, setBirthDate] = useState(
    editMode ? (initialProfileState?.birthDate ?? "") : "",
  );
  const [phoneCode, setPhoneCode] = useState(
    editMode ? (initialProfileState?.phoneCode ?? "+58") : "+58",
  );
  const [phone, setPhone] = useState(
    editMode ? (initialProfileState?.phone ?? "") : "",
  );
  const [homeAddress, setHomeAddress] = useState(
    editMode ? (initialProfileState?.homeAddress ?? "") : "",
  );
  const [identifiers, setIdentifiers] = useState<IdentifierDraft[]>(() =>
    buildInitialIdentifiers(mode, initialDocType, initialPrefill.documentNumber, editSeed),
  );

  const [contactMode, setContactMode] = useState<ContactMode>(
    editMode && editSeed?.responsibleRow ? "current" : "new",
  );
  const [contactQuery, setContactQuery] = useState("");
  const [contactResults, setContactResults] = useState<EntityRow<ContactState>[]>([]);
  const [contactResultsState, setContactResultsState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [selectedContactSnapshot, setSelectedContactSnapshot] = useState<ContactState | null>(null);
  const [contactName, setContactName] = useState(
    initialRelView ? (initialContactState?.fullName ?? initialRelView.contactFullName) : "",
  );
  const [contactPhoneCode, setContactPhoneCode] = useState(
    initialRelView
      ? (initialContactState?.phoneCode ?? initialRelView.contactPhoneCode ?? "+58")
      : "+58",
  );
  const [contactPhone, setContactPhone] = useState(
    initialRelView ? (initialContactState?.phone ?? initialRelView.contactPhone ?? "") : "",
  );
  const [relationshipKind, setRelationshipKind] = useState(
    initialRelView ? initialRelView.relationship.relationshipKind : "mother",
  );
  const [validFrom, setValidFrom] = useState(
    initialRelView ? civilOfInstant(zone, initialRelView.relationship.validFrom) : todayCivil,
  );
  const [validUntil, setValidUntil] = useState(
    initialRelView?.relationship.validUntil
      ? civilOfInstant(zone, initialRelView.relationship.validUntil)
      : "",
  );

  const [optionalOpen, setOptionalOpen] = useState(false);
  const [validityOpen, setValidityOpen] = useState(editMode);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdPatientId, setCreatedPatientId] = useState<string | null>(null);
  const [createdContactId, setCreatedContactId] = useState<string | null>(null);
  const [relationshipCreated, setRelationshipCreated] = useState(false);
  const [confirmLeaveOrphan, setConfirmLeaveOrphan] = useState(false);

  const internalFormRef = useRef<HTMLFormElement>(null);
  const formRef = externalFormRef ?? internalFormRef;
  const internalNameRef = useRef<HTMLInputElement>(null);
  const nameInputRef = initialFocusRef ?? internalNameRef;
  const birthDateRef = useRef<HTMLInputElement>(null);
  const validFromRef = useRef<HTMLInputElement>(null);
  const validUntilRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const discardSafeBtnRef = useRef<HTMLButtonElement>(null);
  const orphanSafeBtnRef = useRef<HTMLButtonElement>(null);
  const savingRef = useRef(false);
  const submitIntentRef = useRef<PatientFormSubmitIntent>("save");
  const contactGenRef = useRef(0);
  const basisTouchedRef = useRef(false);
  const validFromTouchedRef = useRef(false);

  const serializeSnapshot = (vals: {
    fullName: string;
    birthDate: string;
    phoneCode: string;
    phone: string;
    homeAddress: string;
    identifiers: IdentifierDraft[];
    basis: "own_document" | "minor_without_document";
    contactMode: ContactMode;
    contactName: string;
    contactPhoneCode: string;
    contactPhone: string;
    selectedContactId: string | null;
    relationshipKind: string;
    validFrom: string;
    validUntil: string;
  }) =>
    JSON.stringify([
      vals.fullName,
      vals.birthDate,
      vals.phoneCode,
      vals.phone,
      vals.homeAddress,
      vals.identifiers.map((i) => [i.issuingCountry, i.documentType, i.documentNumber]),
      vals.basis,
      vals.contactMode,
      vals.contactName,
      vals.contactPhoneCode,
      vals.contactPhone,
      vals.selectedContactId,
      vals.relationshipKind,
      vals.validFrom,
      vals.validUntil,
    ]);

  const baselineRef = useRef(
    serializeSnapshot({
      fullName: editMode ? (initialProfileState?.fullName ?? "") : initialPrefill.fullName,
      birthDate: editMode ? (initialProfileState?.birthDate ?? "") : "",
      phoneCode: editMode ? (initialProfileState?.phoneCode ?? "+58") : "+58",
      phone: editMode ? (initialProfileState?.phone ?? "") : "",
      homeAddress: editMode ? (initialProfileState?.homeAddress ?? "") : "",
      identifiers: buildInitialIdentifiers(
        mode,
        initialDocType,
        initialPrefill.documentNumber,
        editSeed,
      ),
      basis: initialBasis,
      contactMode: editMode && editSeed?.responsibleRow ? "current" : "new",
      contactName: initialRelView
        ? (initialContactState?.fullName ?? initialRelView.contactFullName)
        : "",
      contactPhoneCode: initialRelView
        ? (initialContactState?.phoneCode ?? initialRelView.contactPhoneCode ?? "+58")
        : "+58",
      contactPhone: initialRelView
        ? (initialContactState?.phone ?? initialRelView.contactPhone ?? "")
        : "",
      selectedContactId: null,
      relationshipKind: initialRelView ? initialRelView.relationship.relationshipKind : "mother",
      validFrom: initialRelView
        ? civilOfInstant(zone, initialRelView.relationship.validFrom)
        : todayCivil,
      validUntil: initialRelView?.relationship.validUntil
        ? civilOfInstant(zone, initialRelView.relationship.validUntil)
        : "",
    }),
  );

  const currentSnapshot = serializeSnapshot({
    fullName,
    birthDate,
    phoneCode,
    phone,
    homeAddress,
    identifiers,
    basis,
    contactMode,
    contactName,
    contactPhoneCode,
    contactPhone,
    selectedContactId,
    relationshipKind,
    validFrom,
    validUntil,
  });
  const dirty = currentSnapshot !== baselineRef.current || createdPatientId !== null;

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    onSavingChange?.(saving);
  }, [saving, onSavingChange]);

  useEffect(() => {
    if (confirmDiscard) {
      discardSafeBtnRef.current?.focus({ preventScroll: true });
    } else if (confirmLeaveOrphan) {
      orphanSafeBtnRef.current?.focus({ preventScroll: true });
    }
  }, [confirmDiscard, confirmLeaveOrphan]);

  useEffect(() => {
    if (inlineInBooking) {
      window.requestAnimationFrame(() => {
        nameInputRef.current?.focus();
      });
    }
  }, [inlineInBooking, nameInputRef]);

  /* #17: Sincronizar defaults iniciales si pediatricsActive/zone cargan antes de editar,
     actualizando baselineRef para no marcar dirty=true falsamente. */
  useEffect(() => {
    if (editMode || dirty || createdPatientId) return;
    let nextBasis = basis;
    let nextIdentifiers = identifiers;
    let nextValidFrom = validFrom;
    let changed = false;

    if (!basisTouchedRef.current) {
      const targetBasis = pediatricsActive ? "minor_without_document" : "own_document";
      if (targetBasis !== basis) {
        nextBasis = targetBasis;
        changed = true;
      }
      if (identifiers.length === 1 && !identifiers[0].documentNumber.trim()) {
        const targetDocType =
          targetBasis === "minor_without_document" ? "school_id" : "national_id";
        if (identifiers[0].documentType !== targetDocType) {
          nextIdentifiers = [{ ...identifiers[0], documentType: targetDocType }];
          changed = true;
        }
      }
    }
    if (!validFromTouchedRef.current) {
      const nextToday = civilToday(zone);
      if (nextToday !== validFrom) {
        nextValidFrom = nextToday;
        changed = true;
      }
    }
    if (!changed) return;
    baselineRef.current = serializeSnapshot({
      fullName,
      birthDate,
      phoneCode,
      phone,
      homeAddress,
      identifiers: nextIdentifiers,
      basis: nextBasis,
      contactMode,
      contactName,
      contactPhoneCode,
      contactPhone,
      selectedContactId,
      relationshipKind,
      validFrom: nextValidFrom,
      validUntil,
    });
    if (nextBasis !== basis) setBasis(nextBasis);
    if (nextIdentifiers !== identifiers) setIdentifiers(nextIdentifiers);
    if (nextValidFrom !== validFrom) setValidFrom(nextValidFrom);
  }, [
    editMode,
    pediatricsActive,
    zone,
    dirty,
    createdPatientId,
    basis,
    identifiers,
    validFrom,
    fullName,
    birthDate,
    phoneCode,
    phone,
    homeAddress,
    contactMode,
    contactName,
    contactPhoneCode,
    contactPhone,
    selectedContactId,
    relationshipKind,
    validUntil,
  ]);

  /* Búsqueda reactiva de contactos existentes (modo "existing"). */
  useEffect(() => {
    if (contactMode !== "existing") return;
    const request = ++contactGenRef.current;
    const trimmed = contactQuery.trim();
    setContactResultsState("loading");
    const timer = window.setTimeout(() => {
      listContacts({ ...(trimmed ? { q: trimmed } : {}), status: "active", shows: 10 })
        .then((page) => {
          if (request !== contactGenRef.current) return;
          setContactResults(page.items);
          setContactResultsState("ready");
        })
        .catch(() => {
          if (request !== contactGenRef.current) return;
          setContactResults([]);
          setContactResultsState("error");
        });
    }, trimmed ? 220 : 0);
    return () => {
      contactGenRef.current += 1;
      window.clearTimeout(timer);
    };
  }, [contactMode, contactQuery]);

  const isMinorPatient = isMinorOnCivilDate(birthDate, todayCivil);
  const requiresGuardian = basis === "minor_without_document" || isMinorPatient;
  const currentContactDisabled = editMode && contactMode === "current" && contactLoadFailed;

  const selectedContact =
    (selectedContactSnapshot && selectedContactSnapshot.contactPersonId === selectedContactId
      ? selectedContactSnapshot
      : null) ??
    (selectedContactId
      ? contactResults
          .map((row) => visibleOf(row))
          .find((c) => c?.contactPersonId === selectedContactId) ?? null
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

  function updateIdentifier(id: string, patch: Partial<IdentifierDraft>) {
    setIdentifiers((current) =>
      current.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }

  function addIdentifierRow() {
    setIdentifiers((current) => [
      ...current,
      {
        id: uuidV7(),
        issuingCountry: "VE",
        documentType: basis === "minor_without_document" ? "school_id" : "national_id",
        documentNumber: "",
        persisted: false,
      },
    ]);
  }

  function checkDateInput(
    ref: RefObject<HTMLInputElement | null>,
    onReveal?: () => void,
  ): boolean {
    const input = ref.current;
    if (!input || input.disabled) return true;
    if (input.dataset.pendingCommit === "true") {
      input.setCustomValidity("Confirma la fecha antes de continuar");
    }
    if (!input.validity.valid) {
      onReveal?.();
      setFormError("Revisa la fecha ingresada antes de continuar.");
      window.requestAnimationFrame(() => {
        input.focus({ preventScroll: true });
        input.reportValidity();
      });
      return false;
    }
    return true;
  }

  function validateForm(): string | null {
    const idErr = validateWizardIdentityStep({ fullName, basis, birthDate, todayCivil });
    if (idErr) return idErr;
    const detailsErr = validateWizardDetailsStep({ homeAddress, identifiers });
    if (detailsErr) return detailsErr;

    const shouldValidateGuardian =
      requiresGuardian &&
      (!editMode ||
        isMinorPatient ||
        loadedResponsibleRow !== null ||
        contactMode === "existing" ||
        contactName.trim() !== "" ||
        contactPhone.trim() !== "");

    if (shouldValidateGuardian) {
      if (contactMode === "current") {
        if (!contactLoadFailed && !contactName.trim()) {
          return "Indica el nombre completo del representante legal.";
        }
        return validateWizardGuardianStep({
          contactMode: "new",
          selectedContactId: null,
          contactName: contactLoadFailed ? "actual" : contactName,
          validFrom,
          validUntil,
        });
      }
      return validateWizardGuardianStep({
        contactMode,
        selectedContactId,
        contactName,
        validFrom,
        validUntil,
      });
    }
    return null;
  }

  async function refreshRelationships(
    targetPatientId: string,
    options?: { keepResponsibleRow?: boolean },
  ) {
    const freshRels = await listPatientContacts({ patientId: targetPatientId });
    setLoadedRelationships(freshRels);
    if (!options?.keepResponsibleRow) {
      const freshActive =
        freshRels.find((r) => {
          const v = visibleOf(r);
          return v?.relationship.status === "active" && v.relationship.isResponsibleContact;
        }) ?? null;
      setLoadedResponsibleRow(freshActive);
    }
    return freshRels;
  }

  function requestCancel() {
    if (saving) return;
    if (!editMode && createdPatientId && !relationshipCreated) {
      setConfirmLeaveOrphan(true);
      return;
    }
    onCancel();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current || saving) return;

    const intent = submitIntentRef.current;
    submitIntentRef.current = "save";
    setFormError(null);

    if (!checkDateInput(birthDateRef)) return;
    if (
      requiresGuardian &&
      (!checkDateInput(validFromRef, () => setValidityOpen(true)) ||
        !checkDateInput(validUntilRef, () => setValidityOpen(true)))
    ) {
      return;
    }

    const problem = validateForm();
    if (problem) {
      setFormError(problem);
      window.requestAnimationFrame(() => errorRef.current?.focus());
      return;
    }

    savingRef.current = true;
    setSaving(true);
    let savedPatientId = editMode && editSeed ? editSeed.patientId : createdPatientId;

    try {
      if (editMode && editSeed && profileRow) {
        const result = await persistPatientEdit({
          editSeed,
          profileRow,
          zone,
          todayCivil,
          fullName,
          birthDate,
          homeAddress,
          phoneCode,
          phone,
          basis,
          identifiers,
          loadedIdentifiers,
          requiresGuardian,
          contactMode,
          contactLoadFailed,
          loadedResponsibleRow,
          loadedContactRow,
          loadedRelationships,
          selectedContactId,
          createdContactId,
          contactName,
          contactPhoneCode,
          contactPhone,
          relationshipKind,
          validFrom,
          validUntil,
          onProgress: setProgress,
          onProfileRow: (row) => {
            setProfileRow(row);
            onProfileRowChange?.(row);
          },
          onIdentifierPersisted: (key) => {
            setLoadedIdentifiers((prev) => (prev.includes(key) ? prev : [...prev, key]));
            setIdentifiers((prev) =>
              prev.map((row) =>
                `${(row.issuingCountry.trim() || "VE").toUpperCase()}:${row.documentType}:${row.documentNumber.trim()}` ===
                key
                  ? { ...row, persisted: true }
                  : row,
              ),
            );
          },
          onLoadedContactRow: setLoadedContactRow,
          onCreatedContactId: setCreatedContactId,
          onRefreshRelationships: refreshRelationships,
        });
        sessionStorage.setItem(MESSAGE_KEY, "Cambios guardados en este equipo.");
        onSaved({ ...result, intent: "save" });
        return;
      }

      const result = await persistPatientCreate({
        createdPatientId,
        createdContactId,
        relationshipCreated,
        zone,
        todayCivil,
        fullName,
        birthDate,
        homeAddress,
        phoneCode,
        phone,
        basis,
        identifiers,
        requiresGuardian,
        contactMode,
        selectedContactId,
        contactName,
        contactPhoneCode,
        contactPhone,
        relationshipKind,
        validFrom,
        validUntil,
        onProgress: setProgress,
        onCreatedPatientId: (id) => {
          savedPatientId = id;
          setCreatedPatientId(id);
        },
        onCreatedContactId: setCreatedContactId,
        onRelationshipCreated: () => setRelationshipCreated(true),
      });
      if (!inlineInBooking) {
        sessionStorage.setItem(MESSAGE_KEY, "Paciente guardado en este equipo.");
      }
      onSaved({ ...result, intent });
    } catch (saveError: unknown) {
      const message = mutationErrorMessage(saveError);
      setFormError(
        !editMode && savedPatientId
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

  const ageStage = pediatricAgeStageOf(birthDate, todayCivil);
  const ageExact = formatAdministrativeExactAge(birthDate, todayCivil);

  const guardianNode = requiresGuardian ? (
    <PatientGuardianFieldset
      fieldId={fieldId}
      zone={zone}
      editMode={editMode}
      basis={basis}
      isMinorPatient={isMinorPatient}
      loadedResponsibleRow={loadedResponsibleRow}
      loadedContactRow={loadedContactRow}
      currentContactDisabled={currentContactDisabled}
      contactMode={contactMode}
      contactName={contactName}
      contactPhoneCode={contactPhoneCode}
      contactPhone={contactPhone}
      contactQuery={contactQuery}
      contactResults={contactResults}
      contactResultsState={contactResultsState}
      selectedContactId={selectedContactId}
      selectedContact={selectedContact}
      relationshipKind={relationshipKind}
      validFrom={validFrom}
      validUntil={validUntil}
      validityOpen={validityOpen}
      validFromRef={validFromRef}
      validUntilRef={validUntilRef}
      onSelectCurrentMode={() => {
        setContactMode("current");
        setCreatedContactId(null);
        setSelectedContactId(null);
        setSelectedContactSnapshot(null);
        setFormError(null);
        if (loadedResponsibleRow) {
          const defaults = buildRelationshipDefaultsFromRow(
            loadedResponsibleRow,
            loadedContactRow,
            zone,
          );
          if (defaults) {
            setContactName(defaults.contactName);
            setContactPhoneCode(defaults.contactPhoneCode);
            setContactPhone(defaults.contactPhone);
            setRelationshipKind(defaults.relationshipKind);
            setValidFrom(defaults.validFrom);
            setValidUntil(defaults.validUntil);
          }
        }
      }}
      onSelectNewMode={() => {
        setContactMode("new");
        setCreatedContactId(null);
        setSelectedContactId(null);
        setSelectedContactSnapshot(null);
        setFormError(null);
        if (editMode && loadedResponsibleRow) {
          setContactName("");
          setContactPhoneCode("+58");
          setContactPhone("");
        }
      }}
      onSelectExistingMode={() => {
        setContactMode("existing");
        setCreatedContactId(null);
        setFormError(null);
      }}
      onContactNameChange={(val) => {
        setCreatedContactId(null);
        setContactName(val);
        if (formError) setFormError(null);
      }}
      onContactPhoneCodeChange={(val) => {
        setCreatedContactId(null);
        setContactPhoneCode(val);
      }}
      onContactPhoneChange={(val) => {
        setCreatedContactId(null);
        setContactPhone(val);
        if (formError) setFormError(null);
      }}
      onContactQueryChange={setContactQuery}
      onPickExistingContact={(contact) => {
        setSelectedContactId(contact.contactPersonId);
        setSelectedContactSnapshot(contact);
        if (formError) setFormError(null);
      }}
      onRelationshipKindChange={setRelationshipKind}
      onValidityOpenChange={setValidityOpen}
      onValidFromChange={(val) => {
        validFromTouchedRef.current = true;
        setValidFrom(val);
        if (formError) setFormError(null);
      }}
      onValidUntilChange={(val) => {
        setValidUntil(val);
        if (formError) setFormError(null);
      }}
    />
  ) : null;

  return (
    <form
      ref={formRef}
      className={editMode ? "profile-editor-form" : "booking-form"}
      noValidate
      onSubmit={(event) => void handleSubmit(event)}
    >
      {editMode ? (
        <PatientEditFields
          fieldId={fieldId}
          zone={zone}
          todayCivil={todayCivil}
          pediatricsActive={pediatricsActive}
          fullName={fullName}
          birthDate={birthDate}
          ageExact={ageExact}
          ageStage={ageStage}
          basis={basis}
          isMinorPatient={isMinorPatient}
          phoneCode={phoneCode}
          phone={phone}
          homeAddress={homeAddress}
          identifiers={identifiers}
          nameInputRef={nameInputRef}
          birthDateRef={birthDateRef}
          guardianNode={guardianNode}
          onFullNameChange={(val) => {
            setFullName(val);
            if (formError) setFormError(null);
          }}
          onBirthDateChange={(val) => {
            setBirthDate(val);
            if (formError) setFormError(null);
          }}
          onPhoneCodeChange={setPhoneCode}
          onPhoneChange={setPhone}
          onHomeAddressChange={setHomeAddress}
          onUpdateIdentifier={updateIdentifier}
          onRemoveIdentifier={(id) =>
            setIdentifiers((current) => current.filter((row) => row.id !== id))
          }
          onAddIdentifier={addIdentifierRow}
          onClearError={() => {
            if (formError) setFormError(null);
          }}
        />
      ) : (
        <PatientQuickFields
          fieldId={fieldId}
          zone={zone}
          todayCivil={todayCivil}
          pediatricsActive={pediatricsActive}
          inlineInBooking={inlineInBooking}
          saving={saving}
          createdPatientId={createdPatientId}
          fullName={fullName}
          birthDate={birthDate}
          ageExact={ageExact}
          ageStage={ageStage}
          basis={basis}
          isMinorPatient={isMinorPatient}
          phoneCode={phoneCode}
          phone={phone}
          homeAddress={homeAddress}
          identifiers={identifiers}
          optionalOpen={optionalOpen}
          willBeComplete={willBeComplete}
          nameInputRef={nameInputRef}
          birthDateRef={birthDateRef}
          guardianNode={guardianNode}
          onRequestCancel={requestCancel}
          onFullNameChange={(val) => {
            setFullName(val);
            if (formError) setFormError(null);
          }}
          onBirthDateChange={(val) => {
            setBirthDate(val);
            if (formError) setFormError(null);
          }}
          onPhoneCodeChange={setPhoneCode}
          onPhoneChange={(val) => {
            setPhone(val);
            if (formError) setFormError(null);
          }}
          onHomeAddressChange={setHomeAddress}
          onBasisChange={(nextBasis) => {
            basisTouchedRef.current = true;
            setBasis(nextBasis);
            setFormError(null);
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
          onOptionalOpenChange={setOptionalOpen}
          onUpdateIdentifier={updateIdentifier}
          onRemoveIdentifier={(id) =>
            setIdentifiers((current) => current.filter((row) => row.id !== id))
          }
          onAddIdentifier={addIdentifierRow}
          onClearError={() => {
            if (formError) setFormError(null);
          }}
        />
      )}

      <PatientFormFooter
        editMode={editMode}
        inlineInBooking={inlineInBooking}
        canBook={canBook}
        saving={saving}
        createdPatientId={createdPatientId}
        progress={progress}
        statusMessage={statusMessage}
        formError={formError}
        statusConfirmSlot={statusConfirmSlot}
        confirmDiscard={confirmDiscard}
        confirmLeaveOrphan={confirmLeaveOrphan}
        leftActions={leftActions}
        errorRef={errorRef}
        discardSafeBtnRef={discardSafeBtnRef}
        orphanSafeBtnRef={orphanSafeBtnRef}
        onCancelDiscard={onCancelDiscard}
        onConfirmDiscard={onConfirmDiscard}
        onKeepOrphanOpen={() => setConfirmLeaveOrphan(false)}
        onLeaveOrphan={onCancel}
        onRequestCancel={requestCancel}
        onSaveAndBook={() => {
          submitIntentRef.current = "save_and_book";
          formRef.current?.requestSubmit();
        }}
        onSavePrimary={() => {
          submitIntentRef.current = "save";
        }}
      />
    </form>
  );
}

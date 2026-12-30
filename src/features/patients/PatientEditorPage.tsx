import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CircleNotch, PencilSimple, Plus, Trash } from "@phosphor-icons/react";
import { PatientRecordHeader } from "./PatientRecordHeader";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import { getAccountView } from "../../shared/api/account";
import { getClinicalAccess } from "../../shared/api/clinical";
import {
  addPatientIdentifier,
  baseOfEntity,
  baseOfPatient,
  createContactPerson,
  createPatientContactRelationship,
  getContact,
  getPatient,
  listContacts,
  listPatientContacts,
  listPatientIdentifiers,
  registerPatient,
  setPatientCompletion,
  setPatientContactRelationshipStatus,
  setPatientProfileStatus,
  updateContactPerson,
  updatePatientContactRelationship,
  updatePatientProfile,
  visibleOf,
  type ContactState,
  type EntityRow,
  type ProfileState,
  type RelationshipView,
} from "../../shared/api/patients";
import { formatPatientDisplayName } from "../../shared/ui/format";
import { useKeyboardShortcuts } from "../../shared/ui/useKeyboardShortcuts";
import {
  civilMidnightUtc,
  civilOfInstant,
  civilToday,
  mutationErrorMessage,
} from "../appointments/presentation";
import {
  formatMedicalRecordNumber,
  pediatricAgeStageOf,
  PEDIATRIC_AGE_STAGE_LABELS,
  formatAdministrativeExactAge,
} from "./directory-helpers";
import {
  documentTypeLabel,
  evaluatePatientCompletionFromRows,
  extractContactPersonId,
  isMinorOnCivilDate,
  normalizeOptionalPhonePair,
  relationshipKindLabel,
  uuidV7,
  validateResponsibleValidity,
  validateWizardDetailsStep,
} from "./presentation";
import { isNoActiveAccountError } from "../settings/NoActiveAccountState";

const MESSAGE_KEY = "pacientes:mensaje";

interface IdentifierDraft {
  id: string;
  issuingCountry: string;
  documentType: string;
  documentNumber: string;
  persisted?: boolean;
}

type Phase = "loading" | "ready" | "no-session" | "error";
type ContactMode = "current" | "new" | "existing";

/** Registro y edición administrativa de pacientes (perfil propio o menor sin documento). */
export default function PatientEditorPage() {
  const navigate = useNavigate();
  const { patientId: editPatientId } = useParams<{ patientId: string }>();
  const [searchParams] = useSearchParams();
  const fromAppointment = searchParams.get("desde") === "cita";
  const editMode = Boolean(editPatientId);
  const [phase, setPhase] = useState<Phase>("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [zone, setZone] = useState("UTC");
  const [pediatricsActive, setPediatricsActive] = useState(false);
  const [canReadClinical, setCanReadClinical] = useState(false);
  const dateFieldId = useId();
  const [profileRow, setProfileRow] = useState<EntityRow<ProfileState> | null>(null);
  const [loadedIdentifiers, setLoadedIdentifiers] = useState<string[]>([]);
  const [loadedRelationships, setLoadedRelationships] = useState<EntityRow<RelationshipView>[]>([]);
  const [loadedResponsibleRow, setLoadedResponsibleRow] = useState<EntityRow<RelationshipView> | null>(null);
  const [loadedContactRow, setLoadedContactRow] = useState<EntityRow<ContactState> | null>(null);
  const [contactLoadFailed, setContactLoadFailed] = useState(false);
  const [statusConfirm, setStatusConfirm] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [basis, setBasis] = useState<"own_document" | "minor_without_document">("own_document");
  const [fullName, setFullName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [phoneCode, setPhoneCode] = useState("+58");
  const [phone, setPhone] = useState("");
  const [homeAddress, setHomeAddress] = useState("");
  const [identifiers, setIdentifiers] = useState<IdentifierDraft[]>([
    { id: uuidV7(), issuingCountry: "VE", documentType: "national_id", documentNumber: "" },
  ]);
  /* Menor: responsable */
  const [contactMode, setContactMode] = useState<ContactMode>("new");
  const [contactQuery, setContactQuery] = useState("");
  const [contactResults, setContactResults] = useState<EntityRow<ContactState>[]>([]);
  const [contactResultsState, setContactResultsState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [contactName, setContactName] = useState("");
  const [contactPhoneCode, setContactPhoneCode] = useState("+58");
  const [contactPhone, setContactPhone] = useState("");
  const [relationshipKind, setRelationshipKind] = useState("mother");
  const [validFrom, setValidFrom] = useState(() => civilToday("UTC"));
  const [validUntil, setValidUntil] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [createdPatientId, setCreatedPatientId] = useState<string | null>(null);
  const [createdContactId, setCreatedContactId] = useState<string | null>(null);
  const [relationshipCreated, setRelationshipCreated] = useState(false);
  const savingRef = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const savedRef = useRef(false);

  useKeyboardShortcuts([
    {
      key: "s",
      ctrlOrMeta: true,
      allowInInputs: true,
      allowInDialog: false,
      enabled: phase === "ready",
      handler: () => {
        if (!dirtyRef.current || saving || statusConfirm) return;
        formRef.current?.requestSubmit();
      },
    },
  ]);
  const dirtyRef = useRef(false);
  const contactGeneration = useRef(0);
  const statusCancelBtnRef = useRef<HTMLButtonElement>(null);
  const blockerSafeBtnRef = useRef<HTMLButtonElement>(null);

  const todayCivil = civilToday(zone);
  const baselineRef = useRef(
    JSON.stringify([
      "",
      "",
      "+58",
      "",
      "",
      [["VE", "national_id", ""]],
      "own_document",
      "new",
      "",
      "+58",
      "",
      null,
      "mother",
      civilToday("UTC"),
      "",
    ]),
  );

  useEffect(() => {
    if (statusConfirm) {
      statusCancelBtnRef.current?.focus({ preventScroll: true });
    }
  }, [statusConfirm]);

  /* Carga unificada para creación o edición sin carreras ni parpadeos. */
  useEffect(() => {
    let cancelled = false;
    setPhase("loading");
    setLoadError(null);
    setSelectedContactId(null);
    setCreatedPatientId(null);
    setCreatedContactId(null);
    setRelationshipCreated(false);
    setStatusConfirm(false);
    setStatusMessage(null);
    setFormError(null);
    setContactQuery("");
    setContactResults([]);
    setContactResultsState("idle");
    savedRef.current = false;

    async function loadScreen() {
      try {
        const [screen, clinical] = await Promise.all([
          getAccountView(),
          getClinicalAccess().catch(() => null),
        ]);
        if (cancelled) return;

        const resolvedZone = screen.account?.timeZone ?? "UTC";
        const mods = screen.account?.enabledSpecialtyModules ?? [];
        const isPediatrics =
          mods.includes("pediatrics") || mods.includes("pediatric_dentistry");
        setZone(resolvedZone);
        setPediatricsActive(isPediatrics);

        if (clinical) {
          const hasAnyDocRead =
            clinical.clinicalDocumentPermissions?.clinicalDocumentsRead === "granted";
          const hasAnyRead =
            Object.values(clinical.clinicalPermissions).some((level) => level !== "none") ||
            hasAnyDocRead;
          setCanReadClinical(hasAnyRead);
        }

        if (!editPatientId) {
          await listContacts({ shows: 1 });
          if (cancelled) return;
          const nextToday = civilToday(resolvedZone);
          const defaultBasis: "own_document" | "minor_without_document" = isPediatrics
            ? "minor_without_document"
            : "own_document";
          const defaultDocType = defaultBasis === "minor_without_document" ? "school_id" : "national_id";
          setBasis(defaultBasis);
          setHomeAddress("");
          setIdentifiers([
            { id: uuidV7(), issuingCountry: "VE", documentType: defaultDocType, documentNumber: "" },
          ]);
          setValidFrom(nextToday);
          baselineRef.current = JSON.stringify([
            "",
            "",
            "+58",
            "",
            "",
            [["VE", defaultDocType, ""]],
            defaultBasis,
            "new",
            "",
            "+58",
            "",
            null,
            "mother",
            nextToday,
            "",
          ]);
          setPhase("ready");
          return;
        }

        const [row, idRows, relRows] = await Promise.all([
          getPatient(editPatientId),
          listPatientIdentifiers(editPatientId),
          listPatientContacts({ patientId: editPatientId }),
        ]);
        if (cancelled) return;

        setProfileRow(row);
        setLoadedRelationships(relRows);
        const state = visibleOf(row);
        const resolvedBasis: "own_document" | "minor_without_document" =
          state?.identificationBasis === "minor_without_document"
            ? "minor_without_document"
            : "own_document";

        const nextFullName = state?.fullName ?? "";
        const nextBirthDate = state?.birthDate ?? "";
        const nextPhoneCode = state?.phoneCode ?? "+58";
        const nextPhone = state?.phone ?? "";
        const nextHomeAddress = state?.homeAddress ?? "";

        setFullName(nextFullName);
        setBirthDate(nextBirthDate);
        setPhoneCode(nextPhoneCode);
        setPhone(nextPhone);
        setHomeAddress(nextHomeAddress);
        setBasis(resolvedBasis);

        const existingDocs = idRows
          .map((item) => visibleOf(item))
          .filter((d): d is NonNullable<typeof d> => d !== null);
        setLoadedIdentifiers(
          existingDocs.map((d) => `${d.issuingCountry}:${d.documentType}:${d.documentNumber}`),
        );
        const nextIdentifiers = [
          ...existingDocs.map((d) => ({
            id: uuidV7(),
            issuingCountry: d.issuingCountry,
            documentType: d.documentType,
            documentNumber: d.documentNumber,
            persisted: true,
          })),
          { id: uuidV7(), issuingCountry: "VE", documentType: "national_id", documentNumber: "", persisted: false },
        ];
        setIdentifiers(nextIdentifiers);

        const activeRelRow =
          relRows.find((r) => {
            const v = visibleOf(r);
            return v?.relationship.status === "active" && v.relationship.isResponsibleContact;
          }) ?? null;

        let nextContactMode: ContactMode = "new";
        let nextContactName = "";
        let nextContactPhoneCode = "+58";
        let nextContactPhone = "";
        let nextRelKind = "mother";
        let nextValidFrom = civilToday(resolvedZone);
        let nextValidUntil = "";

        if (activeRelRow) {
          const relView = visibleOf(activeRelRow)!;
          let fetchedContact: EntityRow<ContactState> | null = null;
          let failedContact = false;
          try {
            fetchedContact = await getContact(relView.relationship.contactPersonId);
          } catch {
            failedContact = true;
          }
          if (cancelled) return;

          const contactState = fetchedContact ? visibleOf(fetchedContact) : null;
          setLoadedResponsibleRow(activeRelRow);
          setLoadedContactRow(fetchedContact);
          setContactLoadFailed(failedContact);
          nextContactMode = "current";
          nextContactName = contactState?.fullName ?? relView.contactFullName;
          nextContactPhoneCode = contactState?.phoneCode ?? relView.contactPhoneCode ?? "+58";
          nextContactPhone = contactState?.phone ?? relView.contactPhone ?? "";
          nextRelKind = relView.relationship.relationshipKind;
          nextValidFrom = civilOfInstant(resolvedZone, relView.relationship.validFrom);
          nextValidUntil = relView.relationship.validUntil
            ? civilOfInstant(resolvedZone, relView.relationship.validUntil)
            : "";
        } else {
          setLoadedResponsibleRow(null);
          setLoadedContactRow(null);
          setContactLoadFailed(false);
        }

        setContactMode(nextContactMode);
        setContactName(nextContactName);
        setContactPhoneCode(nextContactPhoneCode);
        setContactPhone(nextContactPhone);
        setRelationshipKind(nextRelKind);
        setValidFrom(nextValidFrom);
        setValidUntil(nextValidUntil);

        baselineRef.current = JSON.stringify([
          nextFullName,
          nextBirthDate,
          nextPhoneCode,
          nextPhone,
          nextHomeAddress,
          nextIdentifiers.map((i) => [i.issuingCountry, i.documentType, i.documentNumber]),
          resolvedBasis,
          nextContactMode,
          nextContactName,
          nextContactPhoneCode,
          nextContactPhone,
          null,
          nextRelKind,
          nextValidFrom,
          nextValidUntil,
        ]);
        setPhase("ready");
      } catch (error: unknown) {
        if (cancelled) return;
        if (isNoActiveAccountError(error)) {
          setPhase("no-session");
        } else if (editPatientId) {
          setLoadError(mutationErrorMessage(error) || "No se pudo cargar la ficha para editar.");
          setPhase("error");
        } else {
          setPhase("ready");
        }
      }
    }

    void loadScreen();
    return () => {
      cancelled = true;
    };
  }, [editPatientId, reloadNonce]);

  /* Búsqueda de contactos existentes (modo "existing"). */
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
      listContacts({ q: contactQuery.trim(), status: "active", shows: 10 })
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
    }, 300);
    return () => {
      contactGeneration.current += 1;
      window.clearTimeout(timer);
    };
  }, [contactMode, contactQuery]);

  const currentSnapshot = JSON.stringify([
    fullName,
    birthDate,
    phoneCode,
    phone,
    homeAddress,
    identifiers.map((i) => [i.issuingCountry, i.documentType, i.documentNumber]),
    basis,
    contactMode,
    contactName,
    contactPhoneCode,
    contactPhone,
    selectedContactId,
    relationshipKind,
    validFrom,
    validUntil,
  ]);
  const dirty = currentSnapshot !== baselineRef.current;
  dirtyRef.current = dirty;
  const blocker = useBlocker(() => dirtyRef.current && !savedRef.current);

  useEffect(() => {
    if (!dirty || savedRef.current) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  async function toggleStatus() {
    if (!editPatientId || !profileRow || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    try {
      const state = visibleOf(profileRow);
      const next = state?.status === "active" ? "inactive" : "active";
      await setPatientProfileStatus({
        patientId: editPatientId,
        base: baseOfPatient(profileRow),
        status: next,
      });
      setProfileRow(await getPatient(editPatientId));
      setStatusMessage(
        next === "inactive"
          ? "Ficha desactivada en este equipo. Las citas existentes no se cancelan."
          : "Ficha activada en este equipo.",
      );
    } catch (statusError: unknown) {
      setFormError(mutationErrorMessage(statusError));
    } finally {
      savingRef.current = false;
      setSaving(false);
      setStatusConfirm(false);
    }
  }

  function updateIdentifier(index: number, patch: Partial<IdentifierDraft>) {
    setIdentifiers((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  const isMinorPatient = isMinorOnCivilDate(birthDate, todayCivil);
  const requiresGuardian = basis === "minor_without_document" || isMinorPatient;

  function validate(): string | null {
    if (!fullName.trim()) return "Indica el nombre del paciente.";
    if (birthDate.trim() && birthDate.trim() > todayCivil) {
      return "La fecha de nacimiento no puede ser futura.";
    }
    if (basis === "minor_without_document" && birthDate.trim() && !isMinorPatient) {
      return "Un paciente mayor de 18 años no puede registrarse como menor sin documento.";
    }
    const detailsErr = validateWizardDetailsStep({ homeAddress, identifiers });
    if (detailsErr) return detailsErr;
    if (basis === "own_document" && !editMode && !isMinorPatient) {
      if (!phone.trim()) return "Indica el teléfono del paciente (código y número).";
    }
    const validateResponsible =
      requiresGuardian &&
      (!editMode ||
        isMinorPatient ||
        loadedResponsibleRow !== null ||
        contactMode === "existing" ||
        contactName.trim() !== "" ||
        contactPhone.trim() !== "");
    if (validateResponsible) {
      const canValidateContactFields =
        contactMode === "new" || (contactMode === "current" && !contactLoadFailed);
      if (canValidateContactFields && !contactName.trim()) {
        return "Indica el nombre del representante legal.";
      }
      if (canValidateContactFields && !contactPhone.trim()) {
        return "Indica el teléfono del representante legal.";
      }
      if (contactMode === "existing" && !selectedContactId) {
        return "Selecciona un contacto existente.";
      }
      const validityError = validateResponsibleValidity(validFrom, validUntil);
      if (validityError) return validityError;
    }
    return null;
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

      const identifiersForCheck = freshIds
        .map((row) => visibleOf(row))
        .filter((d): d is NonNullable<typeof d> => d !== null)
        .map((d) => ({ verificationStatus: d.verificationStatus }));
      const relationshipsForCheck = freshRels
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
          fullName: freshState.fullName,
          birthDate: freshState.birthDate,
          phoneCode: freshState.phoneCode,
          phone: freshState.phone,
          identificationBasis: freshState.identificationBasis,
          status: freshState.status,
        },
        identifiers: identifiersForCheck,
        relationships: relationshipsForCheck,
        todayCivil,
      });

      if (!meetsFullCompletion) return;

      setProgress("Completando ficha del paciente…");
      await setPatientCompletion({
        patientId: targetPatientId,
        base: baseOfPatient(freshRow),
        completionStatus: "complete",
      });
    } catch {
      /* Si falta algún dato remoto o vigencia futura, la ficha permanece operable como Por completar. */
    }
  }

  function buildRelationshipPatch(rel: RelationshipView["relationship"]) {
    const prevFrom = civilOfInstant(zone, rel.validFrom);
    const prevUntil = rel.validUntil ? civilOfInstant(zone, rel.validUntil) : "";
    const relPatch: {
      relationshipKind?: string;
      isResponsibleContact?: boolean;
      validFrom?: string;
      validUntil?: string | null;
    } = {};
    if (relationshipKind !== rel.relationshipKind) {
      relPatch.relationshipKind = relationshipKind;
    }
    if (!rel.isResponsibleContact) {
      relPatch.isResponsibleContact = true;
    }
    if (validFrom !== prevFrom) {
      const [fromY, fromM, fromD] = validFrom.split("-").map(Number);
      relPatch.validFrom = new Date(civilMidnightUtc(zone, fromY, fromM, fromD)).toISOString();
    }
    if (validUntil !== prevUntil) {
      if (validUntil.trim()) {
        const [untilY, untilM, untilD] = validUntil.split("-").map(Number);
        relPatch.validUntil = new Date(
          civilMidnightUtc(zone, untilY, untilM, untilD),
        ).toISOString();
      } else {
        relPatch.validUntil = null;
      }
    }
    return relPatch;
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

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current) return;
    const problem = validate();
    if (problem) {
      setFormError(problem);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    let savedPatientId = createdPatientId;

    try {
      if (editMode && editPatientId && profileRow) {
        const original = visibleOf(profileRow);
        const base = baseOfPatient(profileRow);
        const patch: {
          fullName?: string | null;
          birthDate?: string | null;
          phoneCode?: string | null;
          phone?: string | null;
          homeAddress?: string | null;
        } = {};
        if (original && fullName.trim() !== (original.fullName ?? "")) {
          patch.fullName = fullName.trim() || null;
        }
        const newBirth = birthDate || null;
        if (newBirth !== (original?.birthDate ?? null)) patch.birthDate = newBirth;
        const newHomeAddress = homeAddress.trim() || null;
        if (newHomeAddress !== (original?.homeAddress ?? null)) {
          patch.homeAddress = newHomeAddress;
        }
        if (basis === "own_document") {
          const normalized = normalizeOptionalPhonePair(phoneCode, phone);
          if (
            normalized.phoneCode !== (original?.phoneCode ?? null) ||
            normalized.phone !== (original?.phone ?? null)
          ) {
            patch.phoneCode = normalized.phoneCode;
            patch.phone = normalized.phone;
          }
        }
        if (Object.keys(patch).length > 0) {
          setProgress("Guardando los cambios del perfil…");
          await updatePatientProfile({ patientId: editPatientId, base, patch });
          setProfileRow(await getPatient(editPatientId));
        }

        const pendingIdentifiers = identifiers.filter(
          (i) =>
            i.documentNumber.trim() &&
            !loadedIdentifiers.includes(
              `${i.issuingCountry.trim() || "VE"}:${i.documentType}:${i.documentNumber.trim()}`,
            ),
        );
        for (const identifier of pendingIdentifiers) {
          setProgress("Guardando documento nuevo…");
          const country = identifier.issuingCountry.trim() || "VE";
          const docNum = identifier.documentNumber.trim();
          await addPatientIdentifier({
            patientId: editPatientId,
            issuingCountry: country,
            documentType: identifier.documentType,
            documentNumber: docNum,
          });
          const key = `${country}:${identifier.documentType}:${docNum}`;
          setLoadedIdentifiers((prev) => (prev.includes(key) ? prev : [...prev, key]));
          setIdentifiers((prev) =>
            prev.map((row) =>
              `${(row.issuingCountry.trim() || "VE").toUpperCase()}:${row.documentType}:${row.documentNumber.trim()}` === key
                ? { ...row, persisted: true }
                : row,
            ),
          );
        }

        if (requiresGuardian) {
          if (contactMode === "current" && loadedResponsibleRow) {
            const loadedRel = visibleOf(loadedResponsibleRow)!;
            const loadedContact = loadedContactRow ? visibleOf(loadedContactRow) : null;
            if (!contactLoadFailed && loadedContactRow && loadedContact) {
              const contactPatch: {
                fullName?: string;
                phoneCode?: string | null;
                phone?: string | null;
              } = {};
              if (contactName.trim() !== loadedContact.fullName) {
                contactPatch.fullName = contactName.trim();
              }
              const normalizedContactPhone = normalizeOptionalPhonePair(
                contactPhoneCode,
                contactPhone,
              );
              if (
                normalizedContactPhone.phoneCode !== (loadedContact.phoneCode ?? null) ||
                normalizedContactPhone.phone !== (loadedContact.phone ?? null)
              ) {
                contactPatch.phoneCode = normalizedContactPhone.phoneCode;
                contactPatch.phone = normalizedContactPhone.phone;
              }
              if (Object.keys(contactPatch).length > 0) {
                setProgress("Actualizando datos del responsable…");
                await updateContactPerson({
                  contactPersonId: loadedRel.relationship.contactPersonId,
                  base: baseOfEntity(loadedContactRow),
                  patch: contactPatch,
                });
                const refreshedContact = await getContact(loadedRel.relationship.contactPersonId);
                setLoadedContactRow(refreshedContact);
              }
            }

            const relPatch = buildRelationshipPatch(loadedRel.relationship);
            if (Object.keys(relPatch).length > 0) {
              setProgress("Actualizando vínculo responsable…");
              await updatePatientContactRelationship({
                patientId: editPatientId,
                contactPersonId: loadedRel.relationship.contactPersonId,
                base: baseOfEntity(loadedResponsibleRow),
                patch: relPatch,
              });
              await refreshRelationships(editPatientId);
            }
          } else if (
            (contactMode === "new" && contactName.trim()) ||
            (contactMode === "existing" && selectedContactId)
          ) {
            let newContactId: string;
            if (contactMode === "existing") {
              newContactId = selectedContactId!;
            } else if (createdContactId) {
              newContactId = createdContactId;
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
              newContactId = extracted;
            }

            const prevContactId = loadedResponsibleRow
              ? visibleOf(loadedResponsibleRow)?.relationship.contactPersonId
              : undefined;

            if (newContactId === prevContactId && loadedResponsibleRow) {
              const loadedRel = visibleOf(loadedResponsibleRow)!;
              const relPatch = buildRelationshipPatch(loadedRel.relationship);
              if (Object.keys(relPatch).length > 0) {
                setProgress("Actualizando vínculo responsable…");
                await updatePatientContactRelationship({
                  patientId: editPatientId,
                  contactPersonId: newContactId,
                  base: baseOfEntity(loadedResponsibleRow),
                  patch: relPatch,
                });
                await refreshRelationships(editPatientId);
              }
            } else if (newContactId !== prevContactId) {
              let existingLinkRow =
                loadedRelationships.find(
                  (r) => visibleOf(r)?.relationship.contactPersonId === newContactId,
                ) ?? null;

              if (existingLinkRow) {
                const existingRel = visibleOf(existingLinkRow)!;
                if (existingRel.relationship.status !== "active") {
                  setProgress("Reactivando vínculo responsable…");
                  await setPatientContactRelationshipStatus({
                    patientId: editPatientId,
                    contactPersonId: newContactId,
                    base: baseOfEntity(existingLinkRow),
                    status: "active",
                  });
                  const freshRels = await refreshRelationships(editPatientId, {
                    keepResponsibleRow: Boolean(loadedResponsibleRow && prevContactId),
                  });
                  existingLinkRow =
                    freshRels.find(
                      (r) => visibleOf(r)?.relationship.contactPersonId === newContactId,
                    ) ?? existingLinkRow;
                }
                const refreshedRel = visibleOf(existingLinkRow)!;
                const relPatch = buildRelationshipPatch(refreshedRel.relationship);
                if (Object.keys(relPatch).length > 0) {
                  setProgress("Actualizando vínculo responsable…");
                  await updatePatientContactRelationship({
                    patientId: editPatientId,
                    contactPersonId: newContactId,
                    base: baseOfEntity(existingLinkRow),
                    patch: relPatch,
                  });
                }
              } else {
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
                  patientId: editPatientId,
                  contactPersonId: newContactId,
                  relationshipKind,
                  isResponsibleContact: true,
                  validFrom: new Date(civilMidnightUtc(zone, fromY, fromM, fromD)).toISOString(),
                  ...untilPayload,
                });
              }

              const afterNewLinkRels = await refreshRelationships(editPatientId, {
                keepResponsibleRow: Boolean(loadedResponsibleRow && prevContactId),
              });

              if (loadedResponsibleRow && prevContactId) {
                const prevRow =
                  afterNewLinkRels.find(
                    (r) => visibleOf(r)?.relationship.contactPersonId === prevContactId,
                  ) ?? loadedResponsibleRow;
                setProgress("Desactivando responsable anterior…");
                await setPatientContactRelationshipStatus({
                  patientId: editPatientId,
                  contactPersonId: prevContactId,
                  base: baseOfEntity(prevRow),
                  status: "inactive",
                });
                await refreshRelationships(editPatientId);
              }
            }
          }
        }

        await maybePromoteCompletion(editPatientId);
        savedRef.current = true;
        sessionStorage.setItem(MESSAGE_KEY, "Cambios guardados en este equipo.");
        navigate(`/paciente/${editPatientId}?vista=datos`);
        return;
      }

      let patientId = createdPatientId;
      if (!patientId) {
        setProgress("Guardando la ficha del paciente…");
        const cleanHomeAddress = homeAddress.trim();
        const nonEmptyIdentifiers = identifiers
          .filter((i) => i.documentNumber.trim())
          .map((i) => ({
            id: i.id,
            issuingCountry: i.issuingCountry.trim() || "VE",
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

      savedRef.current = true;
      sessionStorage.setItem(
        fromAppointment ? "cita:mensaje" : MESSAGE_KEY,
        fromAppointment
          ? "Paciente registrado y seleccionado."
          : "Paciente guardado en este equipo.",
      );
      if (fromAppointment && patientId) {
        navigate(`/cita/nueva?paciente=${patientId}`);
      } else {
        navigate(`/paciente/${patientId}`);
      }
    } catch (saveError: unknown) {
      const message = mutationErrorMessage(saveError);
      setFormError(
        savedPatientId
          ? `${message} La ficha ya quedó guardada en este equipo; vuelve a intentar solo los pasos pendientes.`
          : message,
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
      setProgress(null);
    }
  }

  if (phase === "loading") {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Preparando el registro…</p>
      </div>
    );
  }

  if (phase === "no-session") {
    return (
      <div className="state-block" role="alert">
        <p>No hay una sesión lista en este equipo.</p>
        <p className="muted">Activa una cuenta para registrar pacientes y vuelve a intentarlo.</p>
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className="state-block" role="alert">
        <p>{loadError ?? "No se pudo cargar la ficha para editar."}</p>
        <div className="toolbar">
          <button
            type="button"
            className="btn"
            onClick={() => setReloadNonce((n) => n + 1)}
          >
            Reintentar
          </button>
          <Link className="btn" to="/pacientes">
            Volver al directorio
          </Link>
        </div>
      </div>
    );
  }

  const profileState = profileRow ? visibleOf(profileRow) : null;
  const patientDisplayName = formatPatientDisplayName(fullName.trim() || profileState?.fullName);
  const currentContactDisabled = contactMode === "current" && contactLoadFailed;
  const mrnInfo = profileState ? formatMedicalRecordNumber(profileState.medicalRecordNumber) : null;
  const ageStage = pediatricAgeStageOf(birthDate, todayCivil);
  const ageExact = formatAdministrativeExactAge(birthDate, todayCivil);
  const guardianFirst = pediatricsActive && !editMode;
  const responsibleHeading = pediatricsActive || isMinorPatient ? "Representante legal" : "Responsable";

  const profileSection = (
    <section key="profile" className="panel profile-editor-section" aria-labelledby="editor-perfil-titulo">
      <h2 id="editor-perfil-titulo">Datos del paciente</h2>
      {editMode && mrnInfo && (
        <div className="field-label">
          <span>N° de expediente</span>
          <div className="toolbar" id={`${dateFieldId}-mrn`}>
            {mrnInfo.pending ? (
              <span className="badge" data-tone="amber">
                Pendiente de sincronizar
              </span>
            ) : (
              <span className="tabular">{mrnInfo.text}</span>
            )}
          </div>
          <p className="small quiet-text">Asignado automáticamente por el servidor al sincronizar.</p>
        </div>
      )}
      <label className="field-label" htmlFor={`${dateFieldId}-fullname`}>
        Nombre completo
        <input
          id={`${dateFieldId}-fullname`}
          type="text"
          className="input-text"
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
          autoComplete="name"
        />
      </label>
      <label className="field-label" htmlFor={`${dateFieldId}-basis`}>
        Base de identificación
        <Select
          id={`${dateFieldId}-basis`}
          className="select"
          value={basis}
          disabled={editMode}
          onChange={(event) => setBasis(event.target.value as typeof basis)}
        >
          <option value="own_document">Persona con documento propio</option>
          <option value="minor_without_document">Menor sin documento</option>
        </Select>
      </label>
      <div className="field-label">
        <label htmlFor={`${dateFieldId}-birth`}>
          Fecha de nacimiento
          {basis === "minor_without_document" || pediatricsActive
            ? " (para completar ficha)"
            : " (opcional)"}
        </label>
        <DatePicker
          id={`${dateFieldId}-birth`}
          timeZone={zone}
          value={birthDate}
          max={todayCivil}
          onChange={setBirthDate}
        />
        {pediatricsActive && !editMode && basis === "own_document" && !birthDate && (
          <p className="small muted">
            Indica la fecha de nacimiento para verificar si aplica representante legal (LOPNNA &lt;18 años).
          </p>
        )}
        {pediatricsActive && birthDate && (
          <p className="small muted tabular">
            {ageExact} · {PEDIATRIC_AGE_STAGE_LABELS[ageStage]}
          </p>
        )}
      </div>

      {basis === "own_document" && (
        <div className="phone-row">
          <label className="field-label" htmlFor={`${dateFieldId}-phone-code`}>
            Código
            <input
              id={`${dateFieldId}-phone-code`}
              type="text"
              className="input-text tabular"
              value={phoneCode}
              onChange={(event) => setPhoneCode(event.target.value)}
            />
          </label>
          <label className="field-label" htmlFor={`${dateFieldId}-phone`}>
            Teléfono propio{isMinorPatient ? " (opcional)" : ""}
            <input
              id={`${dateFieldId}-phone`}
              type="tel"
              className="input-text tabular"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              autoComplete="tel-national"
            />
          </label>
        </div>
      )}

      <div className="field-label">
        <label htmlFor={`${dateFieldId}-home-address`}>
          Dirección de domicilio (opcional)
        </label>
        <textarea
          id={`${dateFieldId}-home-address`}
          className="input-text"
          rows={2}
          maxLength={500}
          autoComplete="street-address"
          aria-describedby={`${dateFieldId}-home-address-hint`}
          value={homeAddress}
          onChange={(event) => setHomeAddress(event.target.value)}
        />
        <p id={`${dateFieldId}-home-address-hint`} className="small quiet-text">
          Opcional, hasta 500 caracteres.
        </p>
      </div>
    </section>
  );

  const showMinorOptionalDocs =
    basis === "minor_without_document" && (pediatricsActive || loadedIdentifiers.length > 0);
  const showDocumentsSection = basis === "own_document" || showMinorOptionalDocs;

  const documentsSection = (
    <section key="documents" className="panel profile-editor-section" aria-labelledby="editor-docs-titulo">
      <h2 id="editor-docs-titulo">
        {basis === "minor_without_document"
          ? "Documentos del menor (opcional)"
          : "Documentos declarados"}
      </h2>
      {identifiers.map((identifier, index) => {
        const isSaved = editMode && Boolean(identifier.persisted);
        return (
          <div className="doc-row" key={identifier.id}>
            <label className="field-label" htmlFor={`${dateFieldId}-doc-country-${index}`}>
              País emisor
              <input
                id={`${dateFieldId}-doc-country-${index}`}
                type="text"
                className="input-text tabular"
                maxLength={2}
                disabled={isSaved}
                value={identifier.issuingCountry}
                onChange={(event) =>
                  updateIdentifier(index, {
                    issuingCountry: event.target.value.toUpperCase(),
                  })
                }
              />
            </label>
            <label className="field-label" htmlFor={`${dateFieldId}-doc-type-${index}`}>
              Tipo
              <Select
                id={`${dateFieldId}-doc-type-${index}`}
                className="select"
                disabled={isSaved}
                value={identifier.documentType}
                onChange={(event) => updateIdentifier(index, { documentType: event.target.value })}
              >
                {Object.entries(documentTypeLabel).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </label>
            <label className="field-label" htmlFor={`${dateFieldId}-doc-num-${index}`}>
              Número de documento
              <input
                id={`${dateFieldId}-doc-num-${index}`}
                type="text"
                className="input-text tabular"
                disabled={isSaved}
                value={identifier.documentNumber}
                onChange={(event) => updateIdentifier(index, { documentNumber: event.target.value })}
              />
            </label>
            {isSaved ? (
              <span className="badge" data-tone="neutral">
                Guardado
              </span>
            ) : identifiers.length > 1 ? (
              <button
                type="button"
                className="icon-btn"
                aria-label="Quitar documento"
                onClick={() => setIdentifiers((current) => current.filter((_, i) => i !== index))}
              >
                <Trash size={16} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        );
      })}
      <div>
        <button
          type="button"
          className="btn btn--subtle"
          onClick={() =>
            setIdentifiers((current) => [
              ...current,
              { id: uuidV7(), issuingCountry: "VE", documentType: basis === "minor_without_document" ? "school_id" : "national_id", documentNumber: "" },
            ])
          }
        >
          <Plus size={16} aria-hidden="true" />
          Añadir documento
        </button>
      </div>
    </section>
  );

  const responsibleSection = (
    <section key="responsible" className="panel profile-editor-section" aria-labelledby="editor-resp-titulo">
      <h2 id="editor-resp-titulo">{responsibleHeading}</h2>
      {basis === "own_document" && isMinorPatient && (
        <div className="notice" role="status">
          <p className="small">
            Paciente menor de 18 años (LOPNNA): se requiere un representante legal activo con
            teléfono aunque posea documento propio.
          </p>
        </div>
      )}
      <div className="toolbar" role="radiogroup" aria-label="Origen del responsable">
        {loadedResponsibleRow && (
          <label className="badge badge--interactive">
            <input
              type="radio"
              name="contact-mode"
              checked={contactMode === "current"}
              onChange={() => {
                const relView = visibleOf(loadedResponsibleRow);
                const contactState = loadedContactRow ? visibleOf(loadedContactRow) : null;
                setContactMode("current");
                setCreatedContactId(null);
                setSelectedContactId(null);
                if (relView) {
                  setContactName(contactState?.fullName ?? relView.contactFullName);
                  setContactPhoneCode(contactState?.phoneCode ?? relView.contactPhoneCode ?? "+58");
                  setContactPhone(contactState?.phone ?? relView.contactPhone ?? "");
                  setRelationshipKind(relView.relationship.relationshipKind);
                  setValidFrom(civilOfInstant(zone, relView.relationship.validFrom));
                  setValidUntil(
                    relView.relationship.validUntil
                      ? civilOfInstant(zone, relView.relationship.validUntil)
                      : "",
                  );
                }
              }}
            />
            Responsable actual
          </label>
        )}
        <label className="badge badge--interactive">
          <input
            type="radio"
            name="contact-mode"
            checked={contactMode === "new"}
            onChange={() => {
              setContactMode("new");
              setCreatedContactId(null);
              setSelectedContactId(null);
              if (loadedResponsibleRow) {
                setContactName("");
                setContactPhoneCode("+58");
                setContactPhone("");
              }
            }}
          />
          Nuevo contacto
        </label>
        <label className="badge badge--interactive">
          <input
            type="radio"
            name="contact-mode"
            checked={contactMode === "existing"}
            onChange={() => {
              setContactMode("existing");
              setCreatedContactId(null);
            }}
          />
          Contacto existente
        </label>
      </div>

      {currentContactDisabled && (
        <div className="notice" role="status">
          <p>
            No se pudieron cargar los datos completos del contacto responsable. Puedes
            editar las fechas del vínculo o elegir otro contacto.
          </p>
        </div>
      )}

      {contactMode !== "existing" ? (
        <>
          <label className="field-label" htmlFor={`${dateFieldId}-contact-name`}>
            Nombre del representante
            <input
              id={`${dateFieldId}-contact-name`}
              type="text"
              className="input-text"
              disabled={currentContactDisabled}
              value={contactName}
              onChange={(event) => {
                setCreatedContactId(null);
                setContactName(event.target.value);
              }}
            />
          </label>
          <div className="phone-row">
            <label className="field-label" htmlFor={`${dateFieldId}-contact-code`}>
              Código
              <input
                id={`${dateFieldId}-contact-code`}
                type="text"
                className="input-text tabular"
                disabled={currentContactDisabled}
                value={contactPhoneCode}
                onChange={(event) => {
                  setCreatedContactId(null);
                  setContactPhoneCode(event.target.value);
                }}
              />
            </label>
            <label className="field-label" htmlFor={`${dateFieldId}-contact-phone`}>
              Teléfono del representante
              <input
                id={`${dateFieldId}-contact-phone`}
                type="tel"
                className="input-text tabular"
                disabled={currentContactDisabled}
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
          <label className="field-label" htmlFor={`${dateFieldId}-contact-query`}>
            Buscar contacto
            <input
              id={`${dateFieldId}-contact-query`}
              type="search"
              className="input-text"
              placeholder="Nombre del contacto"
              value={contactQuery}
              onChange={(event) => setContactQuery(event.target.value)}
            />
          </label>
          {contactResultsState === "loading" && (
            <p className="muted" role="status">
              Buscando contactos…
            </p>
          )}
          {contactResultsState === "error" && (
            <p className="notice" role="alert">
              No se pudieron buscar contactos en este equipo.
            </p>
          )}
          {contactResultsState === "ready" && contactResults.length === 0 && (
            <p className="muted">Sin coincidencias en datos locales.</p>
          )}
          {contactResultsState === "ready" && contactResults.length > 0 && (
            <ul className="choice-list">
              {contactResults.map((row) => {
                const contact = visibleOf(row);
                if (!contact) return null;
                const label = `${contact.fullName}${contact.phone ? ` · ${contact.phoneCode ?? ""} ${contact.phone}` : ""}`;
                return (
                  <li key={contact.contactPersonId}>
                    <label className="choice-list-item">
                      <input
                        type="radio"
                        name="existing-contact"
                        checked={selectedContactId === contact.contactPersonId}
                        onChange={() => setSelectedContactId(contact.contactPersonId)}
                      />
                      {label}
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <div className="validity-row">
        <label className="field-label" htmlFor={`${dateFieldId}-rel-kind`}>
          Relación
          <Select
            id={`${dateFieldId}-rel-kind`}
            className="select"
            value={relationshipKind}
            onChange={(event) => setRelationshipKind(event.target.value)}
          >
            {Object.entries(relationshipKindLabel).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </label>
        <div className="field-label">
          <label htmlFor={`${dateFieldId}-valid-from`}>Válido desde</label>
          <DatePicker
            id={`${dateFieldId}-valid-from`}
            timeZone={zone}
            required
            value={validFrom}
            onChange={setValidFrom}
          />
        </div>
        <div className="field-label">
          <label htmlFor={`${dateFieldId}-valid-until`}>Válido hasta (opcional)</label>
          <DatePicker
            id={`${dateFieldId}-valid-until`}
            timeZone={zone}
            value={validUntil}
            onChange={setValidUntil}
          />
        </div>
      </div>
      <p className="small muted">
        El vínculo se marca como responsable; la vigencia a la fecha de cada cita la comprueba el sistema.
      </p>
    </section>
  );

  const orderedSections = guardianFirst
    ? [
        ...(requiresGuardian ? [responsibleSection] : []),
        profileSection,
        ...(showDocumentsSection ? [documentsSection] : []),
      ]
    : [
        profileSection,
        ...(showDocumentsSection ? [documentsSection] : []),
        ...(requiresGuardian ? [responsibleSection] : []),
      ];

  return (
    <article className="patient-profile" aria-labelledby="page-title">
      {editMode && editPatientId ? (
        <PatientRecordHeader
          patientId={editPatientId}
          patientName={patientDisplayName}
          activeTab="administrative"
          canReadClinical={canReadClinical}
          actionsAriaLabel="Navegación de la ficha"
          badges={
            <div className="profile-badges">
              <span className="badge" data-tone="neutral">
                Editando datos
              </span>
              {pediatricsActive && birthDate && (
                <>
                  <span className="badge tabular" data-tone="neutral">
                    {ageExact}
                  </span>
                  <span className="badge" data-tone="neutral">
                    {PEDIATRIC_AGE_STAGE_LABELS[ageStage]}
                  </span>
                </>
              )}
              {profileState && profileState.status !== "active" && (
                <span className="badge" data-tone="neutral">
                  Inactivo
                </span>
              )}
            </div>
          }
          actions={
            <Link className="btn" to={`/paciente/${editPatientId}?vista=datos`}>
              Volver a la ficha
            </Link>
          }
        />
      ) : (
        <div className="page-header">
          <div>
            <h1 id="page-title" className="page-heading">
              Registrar paciente
            </h1>
            <p className="muted">La ficha se guarda en este equipo.</p>
          </div>
          <div className="toolbar">
            {fromAppointment && (
              <button type="button" className="btn" onClick={() => navigate("/cita/nueva")}>
                Volver a la cita
              </button>
            )}
            <button
              type="button"
              className="btn profile-back-desktop"
              onClick={() => navigate("/pacientes")}
            >
              Volver al directorio
            </button>
          </div>
        </div>
      )}

      <form ref={formRef} className="profile-editor-form" onSubmit={(event) => void save(event)}>
        <div className="profile-grid">{orderedSections}</div>

        {progress && (
          <p className="muted" role="status">
            {progress}
          </p>
        )}
        {statusMessage && (
          <div className="notice" role="status">
            <p>{statusMessage}</p>
          </div>
        )}
        {formError && (
          <div className="notice" role="alert">
            <p>{formError}</p>
          </div>
        )}

        {editMode && profileRow && statusConfirm && (
          <div className="notice" role="alertdialog" aria-label="Confirmar cambio de estado">
            <p>
              {profileState?.status === "active"
                ? "Desactivar la ficha no cancela sus citas. El cambio queda guardado en este equipo."
                : "La ficha volverá a estar activa. El cambio queda guardado en este equipo."}
            </p>
            <div className="toolbar">
              <button
                type="button"
                className="btn btn--primary"
                disabled={saving}
                onClick={() => void toggleStatus()}
              >
                Confirmar
              </button>
              <button
                ref={statusCancelBtnRef}
                type="button"
                className="btn"
                onClick={() => setStatusConfirm(false)}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        <div className="panel profile-editor-actions">
          <div>
            {editMode && profileRow && !statusConfirm && (
              <button
                type="button"
                className="btn"
                disabled={saving}
                onClick={() => setStatusConfirm(true)}
              >
                <PencilSimple size={16} aria-hidden="true" />
                {profileState?.status === "active" ? "Desactivar ficha" : "Activar ficha"}
              </button>
            )}
          </div>
          <div className="profile-editor-actions__right">
            <button
              type="button"
              className="btn"
              disabled={saving}
              onClick={() =>
                navigate(
                  editMode && editPatientId
                    ? `/paciente/${editPatientId}?vista=datos`
                    : fromAppointment
                      ? "/cita/nueva"
                      : "/pacientes",
                )
              }
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? (
                <>
                  <CircleNotch size={16} className="spin" aria-hidden="true" /> Guardando…
                </>
              ) : editMode ? (
                "Guardar cambios"
              ) : fromAppointment ? (
                "Registrar y seleccionar"
              ) : (
                "Guardar paciente"
              )}
            </button>
          </div>
        </div>
      </form>

      <Modal
        open={blocker.state === "blocked"}
        onClose={() => blocker.reset?.()}
        alert
        initialFocusRef={blockerSafeBtnRef}
        labelledBy="descartar-registro"
      >
        <h2 id="descartar-registro">Cambios sin guardar</h2>
        <p className="muted">Si sales ahora, el registro no se guardará y los cambios se perderán.</p>
        <div className="form-actions">
          <button
            ref={blockerSafeBtnRef}
            type="button"
            className="btn btn--primary"
            onClick={() => blocker.reset?.()}
          >
            Seguir editando
          </button>
          <button type="button" className="btn" onClick={() => blocker.proceed?.()}>
            Descartar y salir
          </button>
        </div>
      </Modal>
    </article>
  );
}

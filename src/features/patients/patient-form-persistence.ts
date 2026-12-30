import type { ProfileState as BookingProfileState } from "../../shared/api/appointments";
import {
  addPatientIdentifier,
  baseOfEntity,
  baseOfPatient,
  createContactPerson,
  createPatientContactRelationship,
  getContact,
  getPatient,
  listPatientContacts,
  listPatientIdentifiers,
  registerPatient,
  setPatientCompletion,
  setPatientContactRelationshipStatus,
  updateContactPerson,
  updatePatientContactRelationship,
  updatePatientProfile,
  visibleOf,
  type ContactState,
  type EntityRow,
  type ProfileState,
  type RelationshipView,
} from "../../shared/api/patients";
import { civilMidnightUtc, civilOfInstant } from "../appointments/presentation";
import type {
  ContactMode,
  IdentifierDraft,
  PatientFormEditSeed,
} from "./PatientFormFields";
import {
  evaluatePatientCompletionFromRows,
  extractContactPersonId,
  normalizeOptionalPhonePair,
} from "./presentation";

export function buildRelationshipPatch(params: {
  rel: RelationshipView["relationship"];
  relationshipKind: string;
  validFrom: string;
  validUntil: string;
  zone: string;
}) {
  const { rel, relationshipKind, validFrom, validUntil, zone } = params;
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

export function buildValidRangePayload(validFrom: string, validUntil: string, zone: string) {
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
  return {
    validFrom: new Date(civilMidnightUtc(zone, fromY, fromM, fromD)).toISOString(),
    ...untilPayload,
  };
}

export async function maybePromotePatientCompletion(params: {
  targetPatientId: string;
  zone: string;
  todayCivil: string;
  onProgress: (msg: string) => void;
}): Promise<boolean> {
  const { targetPatientId, zone, todayCivil, onProgress } = params;
  try {
    const [freshRow, freshIds, freshRels] = await Promise.all([
      getPatient(targetPatientId),
      listPatientIdentifiers(targetPatientId),
      listPatientContacts({ patientId: targetPatientId }),
    ]);
    const freshState = visibleOf(freshRow);
    if (!freshState) return false;
    if (freshState.completionStatus === "complete") return true;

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
    if (!meets) return false;
    onProgress("Completando ficha del paciente…");
    await setPatientCompletion({
      patientId: targetPatientId,
      base: baseOfPatient(freshRow),
      completionStatus: "complete",
    });
    return true;
  } catch {
    return false;
  }
}

export async function resolvePatientBookingProfile(params: {
  patientId: string;
  promotedComplete: boolean;
  fullName: string;
  birthDate: string;
  phoneCode: string;
  phone: string;
  basis: "own_document" | "minor_without_document";
}): Promise<BookingProfileState> {
  const { patientId, promotedComplete, fullName, birthDate, phoneCode, phone, basis } = params;
  try {
    const row = await getPatient(patientId);
    const state = visibleOf(row);
    if (state) {
      return {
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
    /* respaldo local si getPatient aún no devuelve la fila */
  }
  const normalizedPhone = normalizeOptionalPhonePair(phoneCode, phone);
  return {
    patientId,
    fullName: fullName.trim(),
    birthDate: birthDate || null,
    phoneCode: basis === "own_document" ? normalizedPhone.phoneCode : null,
    phone: basis === "own_document" ? normalizedPhone.phone : null,
    identificationBasis: basis,
    completionStatus: promotedComplete ? "complete" : "draft",
    status: "active",
  };
}

export interface PersistEditParams {
  editSeed: PatientFormEditSeed;
  profileRow: EntityRow<ProfileState>;
  zone: string;
  todayCivil: string;
  fullName: string;
  birthDate: string;
  homeAddress: string;
  phoneCode: string;
  phone: string;
  basis: "own_document" | "minor_without_document";
  identifiers: IdentifierDraft[];
  loadedIdentifiers: string[];
  requiresGuardian: boolean;
  contactMode: ContactMode;
  contactLoadFailed: boolean;
  loadedResponsibleRow: EntityRow<RelationshipView> | null;
  loadedContactRow: EntityRow<ContactState> | null;
  loadedRelationships: EntityRow<RelationshipView>[];
  selectedContactId: string | null;
  createdContactId: string | null;
  contactName: string;
  contactPhoneCode: string;
  contactPhone: string;
  relationshipKind: string;
  validFrom: string;
  validUntil: string;
  onProgress: (msg: string) => void;
  onProfileRow: (row: EntityRow<ProfileState>) => void;
  onIdentifierPersisted: (key: string) => void;
  onLoadedContactRow: (row: EntityRow<ContactState>) => void;
  onCreatedContactId: (id: string) => void;
  onRefreshRelationships: (
    patientId: string,
    opts?: { keepResponsibleRow?: boolean },
  ) => Promise<EntityRow<RelationshipView>[]>;
}

export async function persistPatientEdit(params: PersistEditParams): Promise<{
  patientId: string;
  profile: BookingProfileState;
  responsibleContactId: string | null;
}> {
  const {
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
    onProgress,
    onProfileRow,
    onIdentifierPersisted,
    onLoadedContactRow,
    onCreatedContactId,
    onRefreshRelationships,
  } = params;

  const editPatientId = editSeed.patientId;
  let resolvedResponsibleId: string | null = null;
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
    onProgress("Guardando los cambios del perfil…");
    await updatePatientProfile({ patientId: editPatientId, base, patch });
    onProfileRow(await getPatient(editPatientId));
  }

  const pendingIdentifiers = identifiers.filter(
    (i) =>
      i.documentNumber.trim() &&
      !loadedIdentifiers.includes(
        `${(i.issuingCountry.trim() || "VE").toUpperCase()}:${i.documentType}:${i.documentNumber.trim()}`,
      ),
  );
  for (const identifier of pendingIdentifiers) {
    onProgress("Guardando documento nuevo…");
    const country = (identifier.issuingCountry.trim() || "VE").toUpperCase();
    const docNum = identifier.documentNumber.trim();
    await addPatientIdentifier({
      patientId: editPatientId,
      issuingCountry: country,
      documentType: identifier.documentType,
      documentNumber: docNum,
    });
    onIdentifierPersisted(`${country}:${identifier.documentType}:${docNum}`);
  }

  const ensureContact = async (): Promise<string> => {
    if (contactMode === "existing") {
      if (!selectedContactId) throw new Error("sin contacto seleccionado");
      return selectedContactId;
    }
    if (createdContactId) return createdContactId;
    onProgress("Guardando el contacto responsable…");
    const contact = await createContactPerson({
      fullName: contactName.trim(),
      ...(contactPhone.trim()
        ? { phoneCode: contactPhoneCode.trim() || "+58", phone: contactPhone.trim() }
        : {}),
    });
    const extracted = extractContactPersonId(contact.entityKey);
    if (!extracted) throw new Error("sin clave de contacto");
    onCreatedContactId(extracted);
    return extracted;
  };

  if (requiresGuardian) {
    if (contactMode === "current" && loadedResponsibleRow) {
      const loadedRel = visibleOf(loadedResponsibleRow)!;
      const loadedContact = loadedContactRow ? visibleOf(loadedContactRow) : null;
      resolvedResponsibleId = loadedRel.relationship.contactPersonId;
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
          onProgress("Actualizando datos del responsable…");
          await updateContactPerson({
            contactPersonId: loadedRel.relationship.contactPersonId,
            base: baseOfEntity(loadedContactRow),
            patch: contactPatch,
          });
          onLoadedContactRow(await getContact(loadedRel.relationship.contactPersonId));
        }
      }

      const relPatch = buildRelationshipPatch({
        rel: loadedRel.relationship,
        relationshipKind,
        validFrom,
        validUntil,
        zone,
      });
      if (Object.keys(relPatch).length > 0) {
        onProgress("Actualizando vínculo responsable…");
        await updatePatientContactRelationship({
          patientId: editPatientId,
          contactPersonId: loadedRel.relationship.contactPersonId,
          base: baseOfEntity(loadedResponsibleRow),
          patch: relPatch,
        });
        await onRefreshRelationships(editPatientId);
      }
    } else if (
      (contactMode === "new" && contactName.trim()) ||
      (contactMode === "existing" && selectedContactId)
    ) {
      const newContactId = await ensureContact();
      resolvedResponsibleId = newContactId;
      const prevContactId = loadedResponsibleRow
        ? visibleOf(loadedResponsibleRow)?.relationship.contactPersonId
        : undefined;

      if (newContactId === prevContactId && loadedResponsibleRow) {
        const relPatch = buildRelationshipPatch({
          rel: visibleOf(loadedResponsibleRow)!.relationship,
          relationshipKind,
          validFrom,
          validUntil,
          zone,
        });
        if (Object.keys(relPatch).length > 0) {
          onProgress("Actualizando vínculo responsable…");
          await updatePatientContactRelationship({
            patientId: editPatientId,
            contactPersonId: newContactId,
            base: baseOfEntity(loadedResponsibleRow),
            patch: relPatch,
          });
          await onRefreshRelationships(editPatientId);
        }
      } else if (newContactId !== prevContactId) {
        let existingLinkRow =
          loadedRelationships.find(
            (r) => visibleOf(r)?.relationship.contactPersonId === newContactId,
          ) ?? null;

        if (existingLinkRow) {
          if (visibleOf(existingLinkRow)!.relationship.status !== "active") {
            onProgress("Reactivando vínculo responsable…");
            await setPatientContactRelationshipStatus({
              patientId: editPatientId,
              contactPersonId: newContactId,
              base: baseOfEntity(existingLinkRow),
              status: "active",
            });
            const freshRels = await onRefreshRelationships(editPatientId, {
              keepResponsibleRow: true,
            });
            existingLinkRow =
              freshRels.find(
                (r) => visibleOf(r)?.relationship.contactPersonId === newContactId,
              ) ?? existingLinkRow;
          }
          const relPatch = buildRelationshipPatch({
            rel: visibleOf(existingLinkRow)!.relationship,
            relationshipKind,
            validFrom,
            validUntil,
            zone,
          });
          if (Object.keys(relPatch).length > 0) {
            onProgress("Actualizando vínculo responsable…");
            await updatePatientContactRelationship({
              patientId: editPatientId,
              contactPersonId: newContactId,
              base: baseOfEntity(existingLinkRow),
              patch: relPatch,
            });
          }
        } else {
          onProgress("Guardando el vínculo responsable…");
          await createPatientContactRelationship({
            patientId: editPatientId,
            contactPersonId: newContactId,
            relationshipKind,
            isResponsibleContact: true,
            ...buildValidRangePayload(validFrom, validUntil, zone),
          });
        }

        if (loadedResponsibleRow && prevContactId) {
          const freshRels = await onRefreshRelationships(editPatientId, {
            keepResponsibleRow: true,
          });
          const prevRow =
            freshRels.find(
              (r) => visibleOf(r)?.relationship.contactPersonId === prevContactId,
            ) ?? loadedResponsibleRow;
          const prevRel = visibleOf(prevRow);
          if (prevRel && prevRel.relationship.status === "active") {
            onProgress("Desactivando vínculo anterior…");
            await setPatientContactRelationshipStatus({
              patientId: editPatientId,
              contactPersonId: prevContactId,
              base: baseOfEntity(prevRow),
              status: "inactive",
            });
          }
        }
        await onRefreshRelationships(editPatientId);
      }
    }
  }

  const promoted = await maybePromotePatientCompletion({
    targetPatientId: editPatientId,
    zone,
    todayCivil,
    onProgress,
  });
  const profile = await resolvePatientBookingProfile({
    patientId: editPatientId,
    promotedComplete: promoted,
    fullName,
    birthDate,
    phoneCode,
    phone,
    basis,
  });
  return {
    patientId: editPatientId,
    profile,
    responsibleContactId: resolvedResponsibleId,
  };
}

export async function persistPatientCreate(params: {
  createdPatientId: string | null;
  createdContactId: string | null;
  relationshipCreated: boolean;
  zone: string;
  todayCivil: string;
  fullName: string;
  birthDate: string;
  homeAddress: string;
  phoneCode: string;
  phone: string;
  basis: "own_document" | "minor_without_document";
  identifiers: IdentifierDraft[];
  requiresGuardian: boolean;
  contactMode: ContactMode;
  selectedContactId: string | null;
  contactName: string;
  contactPhoneCode: string;
  contactPhone: string;
  relationshipKind: string;
  validFrom: string;
  validUntil: string;
  onProgress: (msg: string) => void;
  onCreatedPatientId: (id: string) => void;
  onCreatedContactId: (id: string) => void;
  onRelationshipCreated: () => void;
}): Promise<{
  patientId: string;
  profile: BookingProfileState;
  responsibleContactId: string | null;
}> {
  const {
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
    onProgress,
    onCreatedPatientId,
    onCreatedContactId,
    onRelationshipCreated,
  } = params;

  let patientId = createdPatientId;
  if (!patientId) {
    onProgress("Guardando la ficha del paciente…");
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
    onCreatedPatientId(patientId);
  }

  let resolvedResponsibleId: string | null = null;
  if (requiresGuardian && !relationshipCreated) {
    let contactPersonId: string;
    if (contactMode === "existing") {
      if (!selectedContactId) throw new Error("sin contacto seleccionado");
      contactPersonId = selectedContactId;
    } else if (createdContactId) {
      contactPersonId = createdContactId;
    } else {
      onProgress("Guardando el contacto responsable…");
      const contact = await createContactPerson({
        fullName: contactName.trim(),
        ...(contactPhone.trim()
          ? { phoneCode: contactPhoneCode.trim() || "+58", phone: contactPhone.trim() }
          : {}),
      });
      const extracted = extractContactPersonId(contact.entityKey);
      if (!extracted) throw new Error("sin clave de contacto");
      onCreatedContactId(extracted);
      contactPersonId = extracted;
    }
    onProgress("Guardando el vínculo responsable…");
    await createPatientContactRelationship({
      patientId,
      contactPersonId,
      relationshipKind,
      isResponsibleContact: true,
      ...buildValidRangePayload(validFrom, validUntil, zone),
    });
    onRelationshipCreated();
    resolvedResponsibleId = contactPersonId;
  }

  const promoted = await maybePromotePatientCompletion({
    targetPatientId: patientId,
    zone,
    todayCivil,
    onProgress,
  });
  const profile = await resolvePatientBookingProfile({
    patientId,
    promotedComplete: promoted,
    fullName,
    birthDate,
    phoneCode,
    phone,
    basis,
  });
  return {
    patientId,
    profile,
    responsibleContactId: resolvedResponsibleId,
  };
}

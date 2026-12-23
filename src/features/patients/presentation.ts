function isCivilDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** UUID v7 mínimo para los ids de identificador exigidos por el contrato
 * de registro (el servidor valida el formato, no la procedencia). */
export function uuidV7(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const millis = Date.now();
  bytes[0] = (millis / 2 ** 40) & 0xff;
  bytes[1] = (millis / 2 ** 32) & 0xff;
  bytes[2] = (millis / 2 ** 24) & 0xff;
  bytes[3] = (millis / 2 ** 16) & 0xff;
  bytes[4] = (millis / 2 ** 8) & 0xff;
  bytes[5] = millis & 0xff;
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
}

export const relationshipKindLabel: Record<string, string> = {
  mother: "Madre",
  father: "Padre",
  guardian: "Tutor/a",
  other: "Otro",
};

export const documentTypeLabel: Record<string, string> = {
  national_id: "Cédula",
  passport: "Pasaporte",
  school_id: "Cédula Escolar",
  birth_certificate: "Partida / Certificado de Nacimiento",
};

/** Tipos de documento permitidos para personas de contacto (D48: sin documentos de menor). */
export const contactDocumentTypeLabel: Record<string, string> = {
  national_id: "Cédula",
  passport: "Pasaporte",
};

export function extractContactPersonId(entityKey: unknown): string | null {
  if (typeof entityKey === "string" && entityKey.trim()) {
    return entityKey;
  }
  if (entityKey && typeof entityKey === "object" && "contactPersonId" in entityKey) {
    const value = (entityKey as { contactPersonId: unknown }).contactPersonId;
    return value ? String(value) : null;
  }
  return null;
}

export function validateResponsibleValidity(validFrom: string, validUntil: string): string | null {
  if (!isCivilDate(validFrom)) {
    return "Indica una fecha válida de inicio de vigencia para el vínculo responsable.";
  }
  if (validUntil.trim()) {
    if (!isCivilDate(validUntil)) {
      return "Indica una fecha válida de fin de vigencia para el vínculo responsable.";
    }
    if (validUntil <= validFrom) {
      return "La fecha de fin de vigencia debe ser posterior a la fecha de inicio.";
    }
  }
  return null;
}

export function normalizeOptionalPhonePair(
  phoneCode: string,
  phone: string,
): { phoneCode: string | null; phone: string | null } {
  const cleanPhone = phone.trim();
  if (!cleanPhone) {
    return { phoneCode: null, phone: null };
  }
  return {
    phoneCode: phoneCode.trim() || "+58",
    phone: cleanPhone,
  };
}

export function ageOnCivilDate(birthDate: string, todayCivil: string): number | null {
  if (!isCivilDate(birthDate) || !isCivilDate(todayCivil)) return null;
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [ty, tm, td] = todayCivil.split("-").map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

/** Regla LOPNNA (D48): estrictamente menor de 18 años en la fecha civil dada. */
export function isMinorOnCivilDate(
  birthDate: string | null | undefined,
  todayCivil: string,
): boolean {
  if (!birthDate) return false;
  const age = ageOnCivilDate(birthDate, todayCivil);
  return age !== null && age >= 0 && age < 18;
}

export function patientMeetsFullCompletion(params: {
  basis: "own_document" | "minor_without_document";
  fullName: string;
  birthDate: string;
  phone: string;
  hasOwnDocument: boolean;
  hasActiveResponsibleWithPhone: boolean;
  validFrom: string;
  validUntil: string;
  todayCivil: string;
}): boolean {
  if (!params.fullName.trim()) return false;
  const validResponsibleWindow =
    params.hasActiveResponsibleWithPhone &&
    isCivilDate(params.validFrom) &&
    params.validFrom <= params.todayCivil &&
    (!params.validUntil.trim() || params.validUntil > params.todayCivil);

  if (params.basis === "own_document") {
    if (isMinorOnCivilDate(params.birthDate, params.todayCivil)) {
      return params.hasOwnDocument && validResponsibleWindow;
    }
    return (
      params.hasOwnDocument &&
      (Boolean(params.phone.trim()) || params.hasActiveResponsibleWithPhone)
    );
  }
  const age = ageOnCivilDate(params.birthDate, params.todayCivil);
  return age !== null && age >= 0 && age < 18 && validResponsibleWindow;
}

export function evaluatePatientCompletionFromRows(params: {
  profile: {
    fullName: string | null;
    birthDate: string | null;
    phoneCode: string | null;
    phone: string | null;
    identificationBasis: string | null;
    status: string;
  };
  identifiers: readonly { verificationStatus: string }[];
  relationships: readonly {
    status: string;
    isResponsibleContact: boolean;
    validFromCivil: string;
    validUntilCivil: string;
    contactPhone: string | null;
    contactPhoneCode: string | null;
  }[];
  todayCivil: string;
}): boolean {
  const { profile, identifiers, relationships, todayCivil } = params;
  if (profile.status !== "active" || !profile.fullName?.trim()) return false;

  const hasOwnDocument = identifiers.some(
    (id) => id.verificationStatus === "declared" || id.verificationStatus === "verified",
  );
  const hasValidResponsibleNow = relationships.some(
    (r) =>
      r.status === "active" &&
      r.isResponsibleContact &&
      Boolean(r.contactPhoneCode?.trim()) &&
      Boolean(r.contactPhone?.trim()) &&
      isCivilDate(r.validFromCivil) &&
      r.validFromCivil <= todayCivil &&
      (!r.validUntilCivil.trim() || r.validUntilCivil > todayCivil),
  );

  if (profile.identificationBasis === "own_document") {
    if (isMinorOnCivilDate(profile.birthDate, todayCivil)) {
      return hasOwnDocument && hasValidResponsibleNow;
    }
    const hasOwnPhone =
      Boolean(profile.phoneCode?.trim()) && Boolean(profile.phone?.trim());
    return hasOwnDocument && (hasOwnPhone || hasValidResponsibleNow);
  }
  if (profile.identificationBasis === "minor_without_document") {
    const age = ageOnCivilDate(profile.birthDate ?? "", todayCivil);
    return age !== null && age >= 0 && age < 18 && hasValidResponsibleNow;
  }
  return false;
}

export type PatientWizardStepId = "identity" | "guardian" | "details";

export function computeRegistrationWizardSteps(
  requiresGuardian: boolean,
): { id: PatientWizardStepId; label: string }[] {
  if (requiresGuardian) {
    return [
      { id: "identity", label: "Paciente" },
      { id: "guardian", label: "Representante legal" },
      { id: "details", label: "Documentos y resumen" },
    ];
  }
  return [
    { id: "identity", label: "Paciente" },
    { id: "details", label: "Contacto y documentos" },
  ];
}

export function validateWizardIdentityStep(input: {
  fullName: string;
  basis: "own_document" | "minor_without_document";
  birthDate: string;
  todayCivil: string;
}): string | null {
  if (!input.fullName.trim()) {
    return "Indica el nombre completo del paciente.";
  }
  const cleanBirth = input.birthDate.trim();
  if (cleanBirth) {
    if (!isCivilDate(cleanBirth)) {
      return "Indica una fecha de nacimiento válida.";
    }
    if (cleanBirth > input.todayCivil) {
      return "La fecha de nacimiento no puede ser futura.";
    }
    if (input.basis === "minor_without_document") {
      const age = ageOnCivilDate(cleanBirth, input.todayCivil);
      if (age !== null && age >= 18) {
        return "Un paciente mayor de edad debe registrarse con documento propio.";
      }
    }
  }
  return null;
}

export function validateWizardGuardianStep(input: {
  contactMode: "new" | "existing";
  selectedContactId: string | null;
  contactName: string;
  validFrom: string;
  validUntil: string;
}): string | null {
  if (input.contactMode === "existing") {
    if (!input.selectedContactId) {
      return "Selecciona un contacto existente o crea uno nuevo.";
    }
  } else if (!input.contactName.trim()) {
    return "Indica el nombre completo del representante legal.";
  }
  return validateResponsibleValidity(input.validFrom, input.validUntil);
}

export function validateWizardDetailsStep(input: {
  homeAddress?: string;
  identifiers: readonly {
    issuingCountry: string;
    documentType: string;
    documentNumber: string;
  }[];
}): string | null {
  if (input.homeAddress !== undefined && input.homeAddress.trim().length > 500) {
    return "La dirección no puede superar 500 caracteres.";
  }
  const seen = new Set<string>();
  for (const item of input.identifiers) {
    const docNum = item.documentNumber.trim();
    if (!docNum) continue;
    const country = (item.issuingCountry.trim() || "VE").toUpperCase();
    const key = `${country}:${item.documentType}:${docNum.toUpperCase()}`;
    if (seen.has(key)) {
      return "Hay documentos duplicados en la lista.";
    }
    seen.add(key);
  }
  return null;
}

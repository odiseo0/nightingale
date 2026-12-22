export type WizardRole = "owner" | "assistant";

export interface PracticeLocationDraft {
  displayName: string;
  professionalName: string;
  locationName: string;
  locationAddress: string;
  locationCity: string;
  locationState: string;
  locationCountry: string;
  timeZone: string;
}

export type InitialSetupSummary =
  | { skipped: true }
  | {
      skipped: false;
      serviceName: string;
      durationMinutes: number;
      daysSummary: string;
      hoursSummary: string;
      rulesCount: number;
    };

export interface RegistrationValidationError {
  field: "fullName" | "email" | "username" | "password" | "confirmPassword";
  message: string;
}

export const COUNTRY_OPTIONS = [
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

export const TIME_ZONE_SUGGESTIONS = [
  "America/Caracas",
  "America/Bogota",
  "America/Mexico_City",
  "America/Lima",
  "America/Santiago",
  "America/Argentina/Buenos_Aires",
  "Europe/Madrid",
] as const;

export const WEEKDAY_OPTIONS = [
  { iso: 1, short: "Lun", full: "Lunes" },
  { iso: 2, short: "Mar", full: "Martes" },
  { iso: 3, short: "Mié", full: "Miércoles" },
  { iso: 4, short: "Jue", full: "Jueves" },
  { iso: 5, short: "Vie", full: "Viernes" },
  { iso: 6, short: "Sáb", full: "Sábado" },
  { iso: 7, short: "Dom", full: "Domingo" },
] as const;

export function defaultTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Caracas";
  } catch {
    return "America/Caracas";
  }
}

export function createDefaultPracticeDraft(
  initialProfessionalName = "",
): PracticeLocationDraft {
  return {
    displayName: "",
    professionalName: initialProfessionalName,
    locationName: "",
    locationAddress: "",
    locationCity: "",
    locationState: "",
    locationCountry: "VE",
    timeZone: defaultTimeZone(),
  };
}

export function formatSelectedWeekdays(days: readonly number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  if (sorted.length === 0) return "";
  if (sorted.length === 5 && sorted[0] === 1 && sorted[4] === 5) return "Lun–Vie";
  if (sorted.length === 6 && sorted[0] === 1 && sorted[5] === 6) return "Lun–Sáb";
  if (sorted.length === 7) return "Lun–Dom";
  return sorted
    .map((iso) => WEEKDAY_OPTIONS.find((item) => item.iso === iso)?.short ?? "")
    .filter(Boolean)
    .join(", ");
}

export function hasControlChars(value: string): boolean {
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 32 || code === 127) return true;
  }
  return false;
}

export function normalizeRegistrationEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

const LOCAL_EMAIL_CHAR_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const DOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const USERNAME_CHAR_RE = /^[A-Za-z0-9._@+-]+$/;

/** Espejo 1:1 de `is_valid_registration_email` en Rust (`identity/api.rs`). */
export function isValidRegistrationEmail(normalized: string): boolean {
  const len = Array.from(normalized).length;
  if (len < 3 || len > 254 || hasControlChars(normalized) || /\s/.test(normalized)) {
    return false;
  }
  const at = normalized.indexOf("@");
  if (at <= 0 || at !== normalized.lastIndexOf("@")) return false;
  const local = normalized.slice(0, at);
  const domain = normalized.slice(at + 1);
  if (
    !local ||
    !domain ||
    local.length > 64 ||
    domain.length > 253 ||
    local.startsWith(".") ||
    local.endsWith(".") ||
    local.includes("..") ||
    !LOCAL_EMAIL_CHAR_RE.test(local)
  ) {
    return false;
  }
  const labels = domain.split(".");
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!DOMAIN_LABEL_RE.test(label)) return false;
  }
  const tld = labels[labels.length - 1];
  return tld.length >= 2 && !/^\d+$/.test(tld);
}

/** Espejo 1:1 de `is_valid_registration_username` en Rust (`identity/api.rs`). */
export function isValidRegistrationUsername(raw: string): boolean {
  const trimmed = raw.trim();
  const len = Array.from(trimmed).length;
  return len >= 3 && len <= 150 && USERNAME_CHAR_RE.test(trimmed);
}

export function validateRegistrationInput(input: {
  fullName: string;
  email: string;
  username: string;
  password: string;
  confirmPassword: string;
}): RegistrationValidationError | null {
  const fullName = input.fullName.trim();
  const fullNameLen = Array.from(fullName).length;
  if (fullNameLen < 1 || fullNameLen > 150 || hasControlChars(fullName)) {
    return {
      field: "fullName",
      message: "Ingresa tu nombre completo (entre 1 y 150 caracteres).",
    };
  }

  const email = normalizeRegistrationEmail(input.email);
  if (!isValidRegistrationEmail(email)) {
    return {
      field: "email",
      message: "Ingresa un correo electrónico válido.",
    };
  }

  const username = input.username.trim();
  if (!isValidRegistrationUsername(username)) {
    return {
      field: "username",
      message:
        "El usuario debe tener entre 3 y 150 caracteres (solo letras, números y . _ @ + -).",
    };
  }

  const passwordLen = Array.from(input.password).length;
  if (
    passwordLen < 8 ||
    passwordLen > 1024 ||
    input.password.trim().length === 0 ||
    input.password.includes("\0")
  ) {
    return {
      field: "password",
      message: "La contraseña debe tener al menos 8 caracteres.",
    };
  }

  if (input.password !== input.confirmPassword) {
    return {
      field: "confirmPassword",
      message: "Las contraseñas no coinciden.",
    };
  }

  return null;
}

const ROLE_STORAGE_KEY = "nightingale.registration.role";

export function loadSavedWizardRole(userId?: string | null): WizardRole | null {
  try {
    const raw = window.sessionStorage.getItem(ROLE_STORAGE_KEY);
    if (!raw) return null;
    if (raw === "owner" || raw === "assistant") {
      return raw;
    }
    const parsed = JSON.parse(raw) as { role?: unknown; userId?: unknown };
    if (parsed.role !== "owner" && parsed.role !== "assistant") {
      return null;
    }
    const storedUserId = typeof parsed.userId === "string" ? parsed.userId : null;
    if (userId && storedUserId && storedUserId !== userId) {
      return null;
    }
    return parsed.role;
  } catch {
    return null;
  }
}

export function saveWizardRole(role: WizardRole, userId?: string | null): void {
  try {
    window.sessionStorage.setItem(
      ROLE_STORAGE_KEY,
      JSON.stringify({ role, userId: userId ?? null }),
    );
  } catch {
    // Almacenamiento de sesión opcional (solo guarda el rol, nunca credenciales).
  }
}

export function clearWizardRole(): void {
  try {
    window.sessionStorage.removeItem(ROLE_STORAGE_KEY);
  } catch {
    // Sin impacto si sessionStorage no está disponible.
  }
}

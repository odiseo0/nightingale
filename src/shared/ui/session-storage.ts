const SENSITIVE_PREFIXES = [
  "nightingale:palette:recents:",
  "nightingale:vademecum:recents:",
  "pacientes:",
  "agenda:",
  "cita:",
  "semana:",
  "nightingale.registration.role",
];

const SENSITIVE_EXACT_KEYS = [
  "pacientes:estado",
  "pacientes:retornoFoco",
  "pacientes:mensaje",
  "agenda:estado",
  "agenda:retornoFoco",
  "agenda:mensaje",
  "cita:mensaje",
  "semana:scroll",
  "nightingale.registration.role",
  "nightingale:clinical:doc-prefill",
];

const TRANSIENT_UI_KEYS = [
  "pacientes:mensaje",
  "agenda:mensaje",
  "cita:mensaje",
  "semana:scroll",
  "nightingale:clinical:doc-prefill",
];

/** Removes unscoped transient confirmation banners and scroll markers on account switch. */
export function clearTransientUiSessionStorage(): void {
  try {
    for (const key of TRANSIENT_UI_KEYS) {
      sessionStorage.removeItem(key);
    }
  } catch {
    /* sessionStorage unavailable */
  }
}

/** Removes all patient/agenda/search/wizard PHI keys from `sessionStorage`. */
export function clearSensitiveSessionStorage(): void {
  try {
    for (const key of SENSITIVE_EXACT_KEYS) {
      sessionStorage.removeItem(key);
    }
    for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
      const key = sessionStorage.key(i);
      if (key && SENSITIVE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        sessionStorage.removeItem(key);
      }
    }
  } catch {
    /* sessionStorage unavailable */
  }
}

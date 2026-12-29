import { invoke } from "@tauri-apps/api/core";
import { isStrictCivilDate, safeTimeZone } from "../ui/format.ts";
import { formatApiError, readApiErrorParts } from "./errors.ts";

export { formatApiError, readApiErrorParts };

export type AuditActorKind = "staff" | "operator" | "anonymous";
export type AuditOutcome = "accepted" | "rejected" | "conflict";

export interface AuditEvent {
  id: string;
  accountId: string | null;
  actorKind: AuditActorKind;
  actorUserId: string | null;
  actorDeviceId: string | null;
  operatorRef: string | null;
  action: string;
  objectType: string;
  objectKey: string | Record<string, string> | null;
  outcome: AuditOutcome;
  operationId: string | null;
  correlationId: string;
  occurredAt: string;
}

export interface AuditEventsQuery {
  page?: number;
  shows?: number;
  from?: string;
  until?: string;
  action?: string;
  objectType?: string;
  objectId?: string;
}

export interface AuditEventsPage {
  items: AuditEvent[];
  total: number;
}

export const listAuditEvents = (request?: AuditEventsQuery) =>
  invoke<AuditEventsPage>("account_list_audit_events", {
    request: request ?? null,
  });

export const AUDIT_ACTION_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "ClosePatientEncounter", label: "Cierre de consulta" },
  { value: "AddPatientEncounterAddendum", label: "Adenda de consulta" },
  { value: "CreatePatientEncounter", label: "Nueva consulta" },
  { value: "UpdatePatientEncounter", label: "Edición de consulta" },
  { value: "InvalidatePatientEncounter", label: "Anulación de consulta" },
  { value: "ExportPatientsCsv", label: "Exportación directorio (CSV)" },
  { value: "ExportPatientClinicalRecord", label: "Exportación expediente (JSON)" },
  { value: "EmitClinicalDocument", label: "Emisión de documento clínico" },
  { value: "VoidClinicalDocument", label: "Anulación de documento clínico" },
  { value: "UpdateAccountDetails", label: "Actualización de datos de cuenta" },
  { value: "UpdateAccountPolicy", label: "Actualización de políticas" },
  { value: "UpdateAccountSpecialtyModules", label: "Módulos de especialidad" },
  { value: "SetAccountStatus", label: "Cambio de estado de cuenta" },
  { value: "SetMemberClinicalPermissions", label: "Permisos clínicos de equipo" },
  { value: "SetMemberClinicalDocumentPermissions", label: "Permisos documentales de equipo" },
  { value: "SetMemberInventoryPermissions", label: "Permisos de inventario de equipo" },
  { value: "SetMemberBillingPermissions", label: "Permisos de facturación de equipo" },
  { value: "CreateInvitation", label: "Invitación enviada" },
  { value: "RevokeInvitation", label: "Invitación revocada" },
  { value: "SetMembershipStatus", label: "Cambio de estado de membresía" },
  { value: "RevokeAccountDevice", label: "Dispositivo revocado" },
  { value: "RestoreAccountDevice", label: "Dispositivo restaurado" },
  { value: "HttpAccessDenied", label: "Acceso denegado" },
];

const ACTION_LABELS = new Map<string, string>(
  AUDIT_ACTION_OPTIONS.map((item) => [item.value, item.label]),
);

const OBJECT_TYPE_LABELS: Record<string, string> = {
  account: "Cuenta",
  api: "API",
  patient: "Paciente",
  clinical_encounter: "Consulta",
  clinical_encounter_addendum: "Adenda",
  clinical_document: "Documento clínico",
  membership: "Membresía",
  invitation: "Invitación",
  device: "Dispositivo",
};

/** Detecta si la consulta de auditoría falló por falta de red o servicio no disponible. */
export function isAuditOfflineError(error: unknown): boolean {
  const { code, message } = readApiErrorParts(error);
  if (code === "TEMPORARY_FAILURE" || code === "SERVICE_UNAVAILABLE") {
    return true;
  }
  if (code === "AUTHENTICATION_REQUIRED" || code === "PERMISSION_DENIED" || code === "VALIDATION_ERROR") {
    return false;
  }
  return /sin conexi[oó]n|network|timed? ?out|timeout|offline|no se pudo conectar|servicio no disponible|configure la conexi[oó]n/i.test(
    message,
  );
}

function zonedMidnightUtcIso(civilDate: string, timeZone: string): string {
  const [year, month, day] = civilDate.split("-").map(Number);
  const utcGuess = Date.UTC(year, month - 1, day, 0, 0, 0);
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const toLocalParts = (instantMs: number) => {
    const parts = fmt.formatToParts(new Date(instantMs));
    const read = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    const y = read("year");
    const m = read("month");
    const d = read("day");
    const h = read("hour") % 24;
    const min = read("minute");
    const sec = read("second");
    return {
      ymd: `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
      localAsUtc: Date.UTC(y, m - 1, d, h, min, sec),
    };
  };

  const toOffsetMs = (instantMs: number) => toLocalParts(instantMs).localAsUtc - instantMs;

  const pass1 = utcGuess - toOffsetMs(utcGuess);
  let resolved = utcGuess - toOffsetMs(pass1);

  // En cambios DST de primavera a medianoche (p. ej. America/Havana, America/Santiago),
  // 00:00 no existe y pass2 cae en el día anterior; buscamos el primer instante del día civil.
  if (toLocalParts(resolved).ymd < civilDate) {
    let hi = resolved;
    let found = false;
    for (let step = 0; step < 6; step += 1) {
      hi += 3_600_000;
      if (toLocalParts(hi).ymd >= civilDate) {
        found = true;
        break;
      }
    }
    if (found) {
      let lo = resolved;
      while (hi - lo > 1_000) {
        const mid = lo + Math.floor((hi - lo) / 2000) * 1000;
        if (toLocalParts(mid).ymd < civilDate) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      resolved = hi;
    }
  }
  return new Date(resolved).toISOString().replace(".000Z", "Z");
}

function nextCivilDate(civilDate: string): string {
  const [year, month, day] = civilDate.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return `${String(next.getUTCFullYear()).padStart(4, "0")}-${String(
    next.getUTCMonth() + 1,
  ).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;
}

/**
 * Convierte fechas civiles `AAAA-MM-DD` al rango semiabierto `[from, until)` RFC3339
 * esperado por `GET /v1/accounts/{account_id}/audit-events` (`occurred_at >= from` y `< until`).
 */
export function buildAuditDateRange(
  fromDate: string,
  untilDate: string,
  timeZone?: string,
): { from?: string; until?: string; error?: string } {
  const fromClean = fromDate.trim();
  const untilClean = untilDate.trim();
  if (fromClean && !isStrictCivilDate(fromClean)) {
    return { error: "La fecha inicial no es válida." };
  }
  if (untilClean && !isStrictCivilDate(untilClean)) {
    return { error: "La fecha final no es válida." };
  }
  if (fromClean && untilClean && fromClean > untilClean) {
    return { error: "La fecha inicial no puede ser posterior a la fecha final." };
  }
  const zone = safeTimeZone(timeZone);
  return {
    ...(fromClean ? { from: zonedMidnightUtcIso(fromClean, zone) } : {}),
    ...(untilClean ? { until: zonedMidnightUtcIso(nextCivilDate(untilClean), zone) } : {}),
  };
}

export function formatAuditActionLabel(action: string): string {
  return ACTION_LABELS.get(action) ?? action;
}

export function formatAuditObjectTypeLabel(objectType: string): string {
  return OBJECT_TYPE_LABELS[objectType] ?? objectType;
}

export function formatAuditOutcome(outcome: AuditOutcome | string): {
  label: string;
  tone: "green" | "amber" | "red";
} {
  switch (outcome) {
    case "accepted":
      return { label: "Aceptada", tone: "green" };
    case "conflict":
      return { label: "Conflicto", tone: "amber" };
    case "rejected":
      return { label: "Rechazada", tone: "red" };
    default:
      return { label: outcome, tone: "amber" };
  }
}

export function formatAuditObjectKey(
  objectKey: string | Record<string, unknown> | null,
): string {
  if (objectKey === null) return "—";
  if (typeof objectKey === "string") {
    return objectKey.length > 18 ? `${objectKey.slice(0, 8)}…${objectKey.slice(-4)}` : objectKey;
  }
  if (typeof objectKey !== "object") {
    return String(objectKey);
  }
  const entries = Object.entries(objectKey);
  if (entries.length === 0) return "—";
  return entries
    .map(([key, raw]) => {
      const value =
        typeof raw === "string" ? raw : raw === null || raw === undefined ? "" : JSON.stringify(raw);
      const compact = value.length > 18 ? `${value.slice(0, 8)}…${value.slice(-4)}` : value;
      return `${key}: ${compact}`;
    })
    .join(" · ");
}

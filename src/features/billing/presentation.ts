import type {
  BalanceState,
  BillingCurrency,
  BillingError,
  ChargeStatus,
  GrantAction,
  PaymentOrigin,
  PaymentStatus,
  PriceSource,
  ReportStatus,
} from "../../shared/api/billing";

export const CHARGE_STATUS_LABELS: Record<ChargeStatus, string> = {
  draft: "Borrador",
  issued: "Emitido",
  cancelled: "Cancelado",
};

export const BALANCE_STATE_LABELS: Record<BalanceState, string> = {
  unpaid: "Pendiente",
  partially_paid: "Pago parcial",
  paid: "Pagado",
};

export const PRICE_SOURCE_LABELS: Record<PriceSource, string> = {
  offer: "Precio de oferta",
  base: "Precio base",
  manual: "Ajuste manual",
};

export const PAYMENT_ORIGIN_LABELS: Record<PaymentOrigin, string> = {
  patient_report: "Reporte de paciente",
  staff_entry: "Registro directo",
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  active: "Activo",
  annulled: "Anulado",
};

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  pending: "Pendiente de revisión",
  approved: "Aprobado",
  rejected: "Rechazado",
};

export const GRANT_ACTION_LABELS: Record<GrantAction, string> = {
  read_charge: "Ver cargo y saldo",
  submit_report: "Reportar pago con comprobante",
  read_result: "Ver resultado de revisión",
  read_receipt: "Descargar comprobante PDF",
};

export const ATTENTION_STATUS_LABELS: Record<string, string> = {
  conflict: "Conflicto",
  rejected: "Rechazado",
  review_required: "Requiere revisión",
};

export const CHARGE_HISTORY_ACTION_LABELS: Record<string, string> = {
  CreatePatientCharge: "Cargo creado",
  UpdatePatientCharge: "Cargo actualizado",
  IssuePatientCharge: "Cargo emitido",
  CancelPatientCharge: "Cargo cancelado",
  created: "Cargo creado",
  updated: "Cargo actualizado",
  draft_updated: "Borrador actualizado",
  amount_adjusted: "Monto ajustado manualmente",
  issued: "Cargo emitido",
  cancelled: "Cargo cancelado",
};

export function formatMoney(amount: string, currency: BillingCurrency): string {
  const safe = amount?.trim() || "0.00";
  return currency === "VES" ? `Bs. ${safe}` : `$${safe} USD`;
}

export function formatEur(amount: string): string {
  const safe = amount?.trim() || "0.00";
  return `€${safe}`;
}

export function formatIsoDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  const parsed = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat("es", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

export function formatIsoDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat("es", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}

export function billingErrorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    const msg = String((error as BillingError).message ?? "").trim();
    if (msg) return msg;
  }
  return "No se pudo completar la acción de facturación. Revisa tu acceso y conexión.";
}

export function billingErrorCode(error: unknown): string | null {
  if (error && typeof error === "object" && "code" in error) {
    const code = String((error as BillingError).code ?? "").trim();
    return code || null;
  }
  return null;
}

export function isOfflineConnectivityError(error: unknown): boolean {
  const code = billingErrorCode(error);
  if (!code) return true;
  return (
    code === "TEMPORARY_FAILURE" ||
    code === "SERVICE_UNAVAILABLE" ||
    code === "DEPENDENCY_UNAVAILABLE" ||
    code === "CONNECTION_LIMIT" ||
    code === "UNKNOWN"
  );
}

/** RFC 9562 UUIDv7 generator for idempotent online billing mutations. */
export function generateUuidV7(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const now = BigInt(Date.now());
  bytes[0] = Number((now >> 40n) & 0xffn);
  bytes[1] = Number((now >> 32n) & 0xffn);
  bytes[2] = Number((now >> 24n) & 0xffn);
  bytes[3] = Number((now >> 16n) & 0xffn);
  bytes[4] = Number((now >> 8n) & 0xffn);
  bytes[5] = Number(now & 0xffn);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function expandDecimalString(raw: string): string | null {
  const trimmed = raw.trim().replace(",", ".");
  const match = /^([+-])?(\d+(?:\.\d+)?)(?:[eE]([+-]?\d+))?$/.exec(trimmed);
  if (!match || match[1] === "-") return null;
  const mantissa = match[2];
  const exp = match[3] ? Number.parseInt(match[3], 10) : 0;
  if (!Number.isFinite(exp) || Math.abs(exp) > 30) return null;

  const dotIdx = mantissa.indexOf(".");
  const digits = dotIdx === -1 ? mantissa : mantissa.slice(0, dotIdx) + mantissa.slice(dotIdx + 1);
  const fracLen = dotIdx === -1 ? 0 : mantissa.length - dotIdx - 1;
  const shift = exp - fracLen;

  if (shift >= 0) {
    return `${digits}${"0".repeat(shift)}`;
  }
  const split = digits.length + shift;
  if (split <= 0) {
    return `0.${"0".repeat(-split)}${digits}`;
  }
  return `${digits.slice(0, split)}.${digits.slice(split)}`;
}

function parseScaledBigInt(raw: string, decimals: number): bigint | null {
  const expanded = expandDecimalString(raw);
  if (!expanded) return null;
  const [wholeRaw, fracRaw = ""] = expanded.split(".");
  if (fracRaw.length <= decimals) {
    return BigInt(`${wholeRaw}${fracRaw.padEnd(decimals, "0")}`);
  }
  const kept = fracRaw.slice(0, decimals);
  const nextDigit = Number.parseInt(fracRaw[decimals] ?? "0", 10);
  const base = BigInt(`${wholeRaw}${kept}`);
  return nextDigit >= 5 ? base + 1n : base;
}

/** Exact fixed-point VES -> USD conversion using ROUND_HALF_UP (no IEEE-754 float math). */
export function convertVesToUsdExact(amountVes: string, rateVesPerUsd: string): string | null {
  const vesCents = parseScaledBigInt(amountVes, 2);
  const rateMicro = parseScaledBigInt(rateVesPerUsd, 6);
  if (vesCents === null || rateMicro === null || rateMicro <= 0n) return null;
  const numerator = vesCents * 1_000_000n;
  const quotient = numerator / rateMicro;
  const remainder = numerator % rateMicro;
  const roundedCents = remainder * 2n >= rateMicro ? quotient + 1n : quotient;
  const whole = roundedCents / 100n;
  const frac = String(roundedCents % 100n).padStart(2, "0");
  return `${whole}.${frac}`;
}

/** Exact fixed-point USD -> VES conversion using ROUND_HALF_UP (no IEEE-754 float math). */
export function convertUsdToVesExact(amountUsd: string, rateVesPerUsd: string): string | null {
  const usdCents = parseScaledBigInt(amountUsd, 2);
  const rateMicro = parseScaledBigInt(rateVesPerUsd, 6);
  if (usdCents === null || rateMicro === null || rateMicro <= 0n) return null;
  const product = usdCents * rateMicro;
  const divisor = 1_000_000n;
  const quotient = product / divisor;
  const remainder = product % divisor;
  const roundedCents = remainder * 2n >= divisor ? quotient + 1n : quotient;
  const whole = roundedCents / 100n;
  const frac = String(roundedCents % 100n).padStart(2, "0");
  return `${whole}.${frac}`;
}

/** Exact fixed-point USD -> EUR conversion via BCV USD/VES and EUR/VES rates (ROUND_HALF_UP). */
export function convertUsdToEurExact(
  amountUsd: string,
  rateVesPerUsd: string,
  rateVesPerEur: string,
): string | null {
  const usdCents = parseScaledBigInt(amountUsd, 2);
  const usdRateMicro = parseScaledBigInt(rateVesPerUsd, 6);
  const eurRateMicro = parseScaledBigInt(rateVesPerEur, 6);
  if (
    usdCents === null ||
    usdRateMicro === null ||
    eurRateMicro === null ||
    usdRateMicro <= 0n ||
    eurRateMicro <= 0n
  ) {
    return null;
  }
  const numerator = usdCents * usdRateMicro;
  const quotient = numerator / eurRateMicro;
  const remainder = numerator % eurRateMicro;
  const roundedCents = remainder * 2n >= eurRateMicro ? quotient + 1n : quotient;
  const whole = roundedCents / 100n;
  const frac = String(roundedCents % 100n).padStart(2, "0");
  return `${whole}.${frac}`;
}

/** Exact fixed-point micro-USD -> VES conversion (ROUND_HALF_UP, zero float pre-rounding). */
export function convertMicroUsdToVesExact(
  microUsd: number,
  rateVesPerUsd: string,
): string | null {
  if (!Number.isFinite(microUsd) || microUsd < 0) return null;
  const rateMicro = parseScaledBigInt(rateVesPerUsd, 6);
  if (rateMicro === null || rateMicro <= 0n) return null;
  const micro = BigInt(Math.trunc(microUsd));
  const product = micro * rateMicro;
  const divisor = 10_000_000_000n;
  const quotient = product / divisor;
  const remainder = product % divisor;
  const roundedCents = remainder * 2n >= divisor ? quotient + 1n : quotient;
  const whole = roundedCents / 100n;
  const frac = String(roundedCents % 100n).padStart(2, "0");
  return `${whole}.${frac}`;
}

/** Exact fixed-point micro-USD -> EUR conversion via BCV USD/VES and EUR/VES rates (ROUND_HALF_UP). */
export function convertMicroUsdToEurExact(
  microUsd: number,
  rateVesPerUsd: string,
  rateVesPerEur: string,
): string | null {
  if (!Number.isFinite(microUsd) || microUsd < 0) return null;
  const usdRateMicro = parseScaledBigInt(rateVesPerUsd, 6);
  const eurRateMicro = parseScaledBigInt(rateVesPerEur, 6);
  if (
    usdRateMicro === null ||
    eurRateMicro === null ||
    usdRateMicro <= 0n ||
    eurRateMicro <= 0n
  ) {
    return null;
  }
  const micro = BigInt(Math.trunc(microUsd));
  const numerator = micro * usdRateMicro;
  const divisor = eurRateMicro * 10_000n;
  const quotient = numerator / divisor;
  const remainder = numerator % divisor;
  const roundedCents = remainder * 2n >= divisor ? quotient + 1n : quotient;
  const whole = roundedCents / 100n;
  const frac = String(roundedCents % 100n).padStart(2, "0");
  return `${whole}.${frac}`;
}

/** Exact fixed-point VES -> EUR conversion via BCV EUR/VES rate (ROUND_HALF_UP). */
export function convertVesToEurExact(amountVes: string, rateVesPerEur: string): string | null {
  const vesCents = parseScaledBigInt(amountVes, 2);
  const eurRateMicro = parseScaledBigInt(rateVesPerEur, 6);
  if (vesCents === null || eurRateMicro === null || eurRateMicro <= 0n) return null;
  const numerator = vesCents * 1_000_000n;
  const quotient = numerator / eurRateMicro;
  const remainder = numerator % eurRateMicro;
  const roundedCents = remainder * 2n >= eurRateMicro ? quotient + 1n : quotient;
  const whole = roundedCents / 100n;
  const frac = String(roundedCents % 100n).padStart(2, "0");
  return `${whole}.${frac}`;
}

export function isDecimalInputValid(
  raw: string,
  allowZero: boolean,
  maxDecimals = 2,
  maxWhole = 10,
): boolean {
  const normalized = raw.trim().replace(",", ".");
  if (!normalized) return false;
  const pattern = new RegExp(`^\\d{1,${maxWhole}}(?:\\.\\d{1,${maxDecimals}})?$`);
  if (!pattern.test(normalized)) return false;
  if (!allowZero && /^0+(?:\.0+)?$/.test(normalized)) return false;
  return true;
}

export function normalizeDecimalInput(raw: string, decimals = 2): string {
  const normalized = raw.trim().replace(",", ".");
  const [wholeRaw, fracRaw = ""] = normalized.split(".");
  const whole = wholeRaw.replace(/^0+/, "") || "0";
  return `${whole}.${fracRaw.padEnd(decimals, "0")}`;
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Strict currency partition — never sums USD and VES together. */
export function amountByCurrency(
  rows: { currency: BillingCurrency; amount: string }[],
  currency: BillingCurrency,
): string {
  return rows.find((row) => row.currency === currency)?.amount ?? "0.00";
}

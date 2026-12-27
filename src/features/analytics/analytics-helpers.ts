import type { AppointmentState } from "../../shared/api/appointments.ts";
import type { InventoryItemView, ItemCategory } from "../../shared/api/inventory.ts";
import type { ProfileState } from "../../shared/api/patients.ts";

export interface NamedCountRow {
  name: string;
  count: number;
  completed: number;
  noShow: number;
  hours: number;
}

export interface WeekdayBucket {
  dayIndex: number;
  label: string;
  count: number;
}

export interface AppointmentAnalytics {
  total: number;
  completed: number;
  confirmed: number;
  scheduled: number;
  cancelled: number;
  noShow: number;
  attendanceRatePct: number | null;
  cancellationRatePct: number | null;
  confirmationRatePct: number | null;
  scheduledHours: number;
  completedHours: number;
  uniquePatients: number;
  attendedPatientIds: Set<string>;
  byStatus: { status: string; label: string; count: number }[];
  byService: NamedCountRow[];
  byProfessional: NamedCountRow[];
  byWeekday: WeekdayBucket[];
}

export interface AgeGroupBucket {
  id: string;
  label: string;
  count: number;
}

export interface PatientAnalytics {
  total: number;
  active: number;
  inactive: number;
  completeProfiles: number;
  incompleteProfiles: number;
  completionRatePct: number | null;
  attendedInPeriod: number;
  ageGroups: AgeGroupBucket[];
}

export interface InventoryValuationByCurrency {
  usd: string;
  ves: string;
  valuedItemsCount: number;
  unvaluedItemsCount: number;
}

export interface InventoryCategoryBreakdown {
  category: ItemCategory;
  label: string;
  count: number;
  lowOrOut: number;
}

export interface InventoryAnalytics {
  activeItemsCount: number;
  valuation: InventoryValuationByCurrency;
  byCategory: InventoryCategoryBreakdown[];
}

const WEEKDAY_LABELS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;
const WEEKDAY_SHORT_MAP: Record<string, number> = {
  mon: 0,
  tue: 1,
  wed: 2,
  thu: 3,
  fri: 4,
  sat: 5,
  sun: 6,
};

const INVENTORY_CATEGORY_LABELS: Record<ItemCategory, string> = {
  ppe_biosafety: "EPP y bioseguridad",
  wound_care_injection: "Curación e inyectables",
  reusable_instruments: "Instrumental reutilizable",
  diagnostic_equipment: "Equipos diagnósticos",
  emergency_kit: "Botiquín de emergencia",
  specialty_supplies: "Insumos de especialidad",
  waste_and_office: "Desechos y consultorio",
};

function weekdayIndexInZone(isoInstant: string, timeZone: string): number {
  const parsed = new Date(isoInstant);
  if (Number.isNaN(parsed.getTime())) return 0;
  try {
    const short = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
    })
      .format(parsed)
      .toLowerCase()
      .slice(0, 3);
    return WEEKDAY_SHORT_MAP[short] ?? 0;
  } catch {
    const utcDay = parsed.getUTCDay();
    return (utcDay + 6) % 7;
  }
}

function durationHours(item: AppointmentState): number {
  const mins = Number(item.offeredDurationMinutes);
  if (Number.isFinite(mins) && mins > 0) {
    return mins / 60;
  }
  const start = Date.parse(item.startsAt);
  const end = Date.parse(item.endsAt);
  if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
    return (end - start) / 3_600_000;
  }
  return 0;
}

export function presetStartOffset(days: 7 | 30 | 90): number {
  return -(days - 1);
}

/** Computes operational appointment metrics, attendance, hours, and breakdowns. */
export function computeAppointmentAnalytics(
  appointments: AppointmentState[],
  timeZone: string,
): AppointmentAnalytics {
  let completed = 0;
  let confirmed = 0;
  let scheduled = 0;
  let cancelled = 0;
  let noShow = 0;
  let confirmedNonCancelled = 0;
  let scheduledHours = 0;
  let completedHours = 0;

  const uniquePatients = new Set<string>();
  const attendedPatientIds = new Set<string>();
  const serviceMap = new Map<string, NamedCountRow>();
  const profMap = new Map<string, NamedCountRow>();
  const weekdayCounts = [0, 0, 0, 0, 0, 0, 0];

  for (const appt of appointments) {
    const hrs = durationHours(appt);
    if (appt.patientId) uniquePatients.add(appt.patientId);

    if (appt.status === "completed") {
      completed += 1;
      completedHours += hrs;
      if (appt.patientId) attendedPatientIds.add(appt.patientId);
    } else if (appt.status === "confirmed") {
      confirmed += 1;
    } else if (appt.status === "scheduled") {
      scheduled += 1;
    } else if (appt.status === "cancelled") {
      cancelled += 1;
    } else if (appt.status === "no_show") {
      noShow += 1;
    }

    if (appt.status !== "cancelled") {
      scheduledHours += hrs;
      if (appt.confirmedAt) {
        confirmedNonCancelled += 1;
      }
      const wIdx = weekdayIndexInZone(appt.startsAt, timeZone);
      weekdayCounts[wIdx] += 1;

      const svcName = appt.serviceName?.trim() || "Servicio sin nombre";
      const svcRow = serviceMap.get(svcName) ?? {
        name: svcName,
        count: 0,
        completed: 0,
        noShow: 0,
        hours: 0,
      };
      svcRow.count += 1;
      if (appt.status === "completed") svcRow.completed += 1;
      if (appt.status === "no_show") svcRow.noShow += 1;
      svcRow.hours += hrs;
      serviceMap.set(svcName, svcRow);

      const profName = appt.professionalName?.trim() || "Profesional sin asignar";
      const profRow = profMap.get(profName) ?? {
        name: profName,
        count: 0,
        completed: 0,
        noShow: 0,
        hours: 0,
      };
      profRow.count += 1;
      if (appt.status === "completed") profRow.completed += 1;
      if (appt.status === "no_show") profRow.noShow += 1;
      profRow.hours += hrs;
      profMap.set(profName, profRow);
    }
  }

  const total = appointments.length;
  const attendanceDenominator = completed + noShow;
  const nonCancelled = total - cancelled;

  const sortRows = (rows: Iterable<NamedCountRow>) =>
    [...rows].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "es"));

  return {
    total,
    completed,
    confirmed,
    scheduled,
    cancelled,
    noShow,
    attendanceRatePct:
      attendanceDenominator > 0 ? (completed / attendanceDenominator) * 100 : null,
    cancellationRatePct: total > 0 ? (cancelled / total) * 100 : null,
    confirmationRatePct:
      nonCancelled > 0 ? (confirmedNonCancelled / nonCancelled) * 100 : null,
    scheduledHours,
    completedHours,
    uniquePatients: uniquePatients.size,
    attendedPatientIds,
    byStatus: [
      { status: "completed", label: "Completadas", count: completed },
      { status: "confirmed", label: "Confirmadas", count: confirmed },
      { status: "scheduled", label: "Agendadas", count: scheduled },
      { status: "cancelled", label: "Canceladas", count: cancelled },
      { status: "no_show", label: "Inasistencias", count: noShow },
    ],
    byService: sortRows(serviceMap.values()),
    byProfessional: sortRows(profMap.values()),
    byWeekday: WEEKDAY_LABELS.map((label, dayIndex) => ({
      dayIndex,
      label,
      count: weekdayCounts[dayIndex] ?? 0,
    })),
  };
}

function civilAgeYears(birthDate: string, referenceDate: string): number | null {
  const bMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate.trim());
  const rMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(referenceDate.trim());
  if (!bMatch || !rMatch) return null;
  const by = Number(bMatch[1]);
  const bm = Number(bMatch[2]);
  const bd = Number(bMatch[3]);
  const ry = Number(rMatch[1]);
  const rm = Number(rMatch[2]);
  const rd = Number(rMatch[3]);
  let age = ry - by;
  if (rm < bm || (rm === bm && rd < bd)) age -= 1;
  return age >= 0 ? age : null;
}

/** Computes administrative patient directory metrics and age-group distribution. */
export function computePatientAnalytics(
  patients: ProfileState[],
  attendedPatientIds: Set<string>,
  referenceDate: string,
): PatientAnalytics {
  let active = 0;
  let inactive = 0;
  let completeProfiles = 0;
  let incompleteProfiles = 0;

  let b0To11m = 0;
  let b1To5y = 0;
  let b6To11y = 0;
  let b12To17y = 0;
  let b18Plus = 0;
  let bUnknown = 0;

  for (const p of patients) {
    if (p.status === "inactive") {
      inactive += 1;
    } else {
      active += 1;
    }
    if (p.completionStatus === "complete") {
      completeProfiles += 1;
    } else {
      incompleteProfiles += 1;
    }

    const age = p.birthDate ? civilAgeYears(p.birthDate, referenceDate) : null;
    if (age === null) bUnknown += 1;
    else if (age < 1) b0To11m += 1;
    else if (age <= 5) b1To5y += 1;
    else if (age <= 11) b6To11y += 1;
    else if (age <= 17) b12To17y += 1;
    else b18Plus += 1;
  }

  const total = patients.length;
  return {
    total,
    active,
    inactive,
    completeProfiles,
    incompleteProfiles,
    completionRatePct: total > 0 ? (completeProfiles / total) * 100 : null,
    attendedInPeriod: attendedPatientIds.size,
    ageGroups: [
      { id: "0_11m", label: "Lactantes (0–11 m)", count: b0To11m },
      { id: "1_5y", label: "Primera infancia (1–5 años)", count: b1To5y },
      { id: "6_11y", label: "Escolares (6–11 años)", count: b6To11y },
      { id: "12_17y", label: "Adolescentes (12–17 años)", count: b12To17y },
      { id: "18_plus", label: "Adultos (18+ años)", count: b18Plus },
      { id: "unknown", label: "Sin fecha de nacimiento", count: bUnknown },
    ],
  };
}

export function parseDecimalToCents(raw: string | null | undefined): bigint | null {
  if (!raw) return null;
  let trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.includes(",")) {
    if (trimmed.includes(".")) return null;
    trimmed = trimmed.replace(",", ".");
  }
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) return null;
  const whole = BigInt(match[1]);
  const rawFrac = match[2] ?? "";
  const frac = rawFrac.padEnd(2, "0").slice(0, 2);
  let cents = whole * 100n + BigInt(frac);
  if (rawFrac.length > 2 && Number(rawFrac[2]) >= 5) {
    cents += 1n;
  }
  return cents;
}

function formatCents(cents: bigint): string {
  const whole = cents / 100n;
  const frac = (cents % 100n).toString().padStart(2, "0");
  return `${whole.toString()}.${frac}`;
}

/** Computes inventory valuation separated strictly by USD and VES using exact integer cents. */
export function computeInventoryAnalytics(items: InventoryItemView[]): InventoryAnalytics {
  const activeItems = items.filter((item) => item.status === "active");
  let usdCents = 0n;
  let vesCents = 0n;
  let valuedItemsCount = 0;
  let unvaluedItemsCount = 0;

  const categoryMap = new Map<ItemCategory, InventoryCategoryBreakdown>();

  for (const item of activeItems) {
    const qty = BigInt(Math.max(0, Math.trunc(item.currentQty)));
    const unitCents = parseDecimalToCents(item.lastUnitCost);
    if (unitCents !== null && item.costCurrency === "USD") {
      usdCents += unitCents * qty;
      valuedItemsCount += 1;
    } else if (unitCents !== null && item.costCurrency === "VES") {
      vesCents += unitCents * qty;
      valuedItemsCount += 1;
    } else {
      unvaluedItemsCount += 1;
    }

    const existing = categoryMap.get(item.category) ?? {
      category: item.category,
      label: INVENTORY_CATEGORY_LABELS[item.category] ?? item.category,
      count: 0,
      lowOrOut: 0,
    };
    existing.count += 1;
    if (item.stockStatus === "low_stock" || item.stockStatus === "out_of_stock") {
      existing.lowOrOut += 1;
    }
    categoryMap.set(item.category, existing);
  }

  return {
    activeItemsCount: activeItems.length,
    valuation: {
      usd: formatCents(usdCents),
      ves: formatCents(vesCents),
      valuedItemsCount,
      unvaluedItemsCount,
    },
    byCategory: [...categoryMap.values()].sort(
      (a, b) => b.count - a.count || a.label.localeCompare(b.label, "es"),
    ),
  };
}

export function formatPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(1).replace(".", ",")} %`;
}

export function formatHours(value: number): string {
  if (!Number.isFinite(value)) return "0,0 h";
  return `${value.toFixed(1).replace(".", ",")} h`;
}

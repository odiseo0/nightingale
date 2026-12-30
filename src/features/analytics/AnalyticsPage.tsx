import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { CircleNotch, Info, WarningCircle } from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Select from "../../components/primitives/Select";
import { getAccountView } from "../../shared/api/account";
import {
  getBookingContext,
  listAppointments,
  visibleOf as visibleAppt,
  type AppointmentState,
} from "../../shared/api/appointments";
import {
  getBillingAccess,
  getBillingMetrics,
  type BillingAccessView,
  type BillingMetricsView,
} from "../../shared/api/billing";
import {
  getInventoryAccess,
  getInventorySummary,
  listInventoryItems,
  listRestockSuggestions,
  type InventoryAccessView,
  type InventoryItemView,
  type InventorySummaryView,
} from "../../shared/api/inventory";
import { listPatients, visibleOf as visiblePatient, type ProfileState } from "../../shared/api/patients";
import { subscribeAccountChanges } from "../../shared/api/sync-events";
import { civilMidnightUtc, civilToday, shiftCivil } from "../appointments/presentation";
import MetricsTab from "../billing/MetricsTab";
import { billingErrorMessage } from "../billing/presentation";
import NoActiveAccountState, { isNoActiveAccountError } from "../settings/NoActiveAccountState";
import {
  computeAppointmentAnalytics,
  computeInventoryAnalytics,
  computePatientAnalytics,
  presetStartOffset,
} from "./analytics-helpers";
import {
  AnalyticsAppointmentsSection,
  AnalyticsInventorySection,
  AnalyticsOverviewSection,
  AnalyticsPatientsSection,
} from "./AnalyticsSectionViews";

type AnalyticsTabId = "overview" | "appointments" | "patients" | "billing" | "inventory";
type PresetKey = 7 | 30 | 90 | "this_month" | "prev_month" | null;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PAGE_SIZE = 200;
const MAX_PAGES = 5;

function civilStartIso(zone: string, dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(civilMidnightUtc(zone, y, m, d)).toISOString();
}

function monthRange(zone: string, kind: "this_month" | "prev_month"): { from: string; until: string } {
  const today = civilToday(zone);
  const [y, m] = today.split("-").map(Number);
  if (kind === "this_month") {
    const start = `${y}-${String(m).padStart(2, "0")}-01`;
    return { from: start, until: today };
  }
  const prevY = m === 1 ? y - 1 : y;
  const prevM = m === 1 ? 12 : m - 1;
  const start = `${prevY}-${String(prevM).padStart(2, "0")}-01`;
  const thisMonthStart = `${y}-${String(m).padStart(2, "0")}-01`;
  return { from: start, until: shiftCivil(zone, thisMonthStart, -1) };
}

interface PaginatedFetchResult<T> {
  items: T[];
  total: number;
  truncated: boolean;
}

function sourceErrorMessage(reason: unknown, fallback: string): string {
  if (reason && typeof reason === "object" && "message" in reason) {
    const msg = String((reason as { message?: unknown }).message ?? "").trim();
    if (msg) return msg;
  }
  return fallback;
}

async function fetchAppointmentsWindow(
  fromIso: string,
  untilIso: string,
  professionalId?: string,
): Promise<PaginatedFetchResult<AppointmentState>> {
  const collected: AppointmentState[] = [];
  let total = 0;
  let lastPageCount = 0;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const res = await listAppointments({
      from: fromIso,
      until: untilIso,
      page,
      shows: PAGE_SIZE,
      ...(professionalId ? { professionalId } : {}),
    });
    total = res.total;
    lastPageCount = res.items.length;
    for (const row of res.items) {
      const item = visibleAppt(row);
      if (item) collected.push(item);
    }
    if (page * PAGE_SIZE >= res.total || res.items.length === 0) {
      return { items: collected, total, truncated: false };
    }
  }
  return {
    items: collected,
    total,
    truncated: MAX_PAGES * PAGE_SIZE < total && lastPageCount > 0,
  };
}

async function fetchPatientsDirectory(): Promise<PaginatedFetchResult<ProfileState>> {
  const collected: ProfileState[] = [];
  let combinedTotal = 0;
  let truncated = false;
  for (const status of ["active", "inactive"] as const) {
    let statusTotal = 0;
    let statusDone = false;
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const res = await listPatients({ status, page, shows: PAGE_SIZE });
      statusTotal = res.total;
      for (const row of res.items) {
        const item = visiblePatient(row);
        if (item) collected.push(item);
      }
      if (page * PAGE_SIZE >= res.total || res.items.length === 0) {
        statusDone = true;
        break;
      }
    }
    combinedTotal += statusTotal;
    if (!statusDone && MAX_PAGES * PAGE_SIZE < statusTotal) {
      truncated = true;
    }
  }
  return { items: collected, total: combinedTotal, truncated };
}

export default function AnalyticsPage() {
  const formId = useId();
  const [timeZone, setTimeZone] = useState<string>("");
  const [fromDate, setFromDate] = useState("");
  const [untilDate, setUntilDate] = useState("");
  const [preset, setPreset] = useState<PresetKey>(30);
  const [professionals, setProfessionals] = useState<Array<{ id: string; displayName: string }>>([]);
  const [professionalId, setProfessionalId] = useState<string>("");
  const [ready, setReady] = useState(false);

  const [tab, setTab] = useState<AnalyticsTabId>("overview");
  const [noSession, setNoSession] = useState(false);
  const tabRefs = useRef<Partial<Record<AnalyticsTabId, HTMLButtonElement | null>>>({});

  const [billingAccess, setBillingAccess] = useState<BillingAccessView | null>(null);
  const [inventoryAccess, setInventoryAccess] = useState<InventoryAccessView | null>(null);
  const [appointments, setAppointments] = useState<AppointmentState[]>([]);
  const [patients, setPatients] = useState<ProfileState[]>([]);
  const [appointmentsError, setAppointmentsError] = useState<string | null>(null);
  const [patientsError, setPatientsError] = useState<string | null>(null);
  const [billingMetrics, setBillingMetrics] = useState<BillingMetricsView | null>(null);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [inventorySummary, setInventorySummary] = useState<InventorySummaryView | null>(null);
  const [inventoryItems, setInventoryItems] = useState<InventoryItemView[]>([]);
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [restockCount, setRestockCount] = useState(0);
  const [refTruncations, setRefTruncations] = useState<string[]>([]);
  const [periodTruncations, setPeriodTruncations] = useState<string[]>([]);

  const [loadingRefData, setLoadingRefData] = useState(true);
  const [loadingPeriodData, setLoadingPeriodData] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const refReqRef = useRef(0);
  const periodReqRef = useRef(0);

  // Date-independent bootstrap: account, accesses, professionals, patients directory, inventory.
  const loadReferenceData = useCallback(async () => {
    const reqId = ++refReqRef.current;
    setLoadingRefData(true);
    setPatientsError(null);
    setInventoryError(null);
    setRefTruncations([]);
    const fallbackZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

    const [accRes, billAccRes, invAccRes, bookingRes, patsRes] = await Promise.allSettled([
      getAccountView(),
      getBillingAccess(),
      getInventoryAccess(),
      getBookingContext(),
      fetchPatientsDirectory(),
    ]);
    if (refReqRef.current !== reqId) return;

    if (
      (accRes.status === "rejected" && isNoActiveAccountError(accRes.reason)) ||
      (accRes.status === "fulfilled" && !accRes.value.account) ||
      (patsRes.status === "rejected" && isNoActiveAccountError(patsRes.reason))
    ) {
      setNoSession(true);
      setLoadingRefData(false);
      setLoadingPeriodData(false);
      return;
    }

    const zone =
      accRes.status === "fulfilled" && accRes.value.account?.timeZone
        ? accRes.value.account.timeZone
        : fallbackZone;
    const invAcc = invAccRes.status === "fulfilled" ? invAccRes.value : null;

    setTimeZone(zone);
    setFromDate((prev) => prev || shiftCivil(zone, civilToday(zone), presetStartOffset(30)));
    setUntilDate((prev) => prev || civilToday(zone));
    setBillingAccess(billAccRes.status === "fulfilled" ? billAccRes.value : null);
    setInventoryAccess(invAcc);
    if (bookingRes.status === "fulfilled") {
      const mapped = (bookingRes.value.professionals ?? [])
        .filter((row) => (row.accepted?.status ?? "active") === "active")
        .map((row) => {
          const id = row.provisional?.professionalId ?? row.accepted?.professionalId ?? "";
          const displayName = row.provisional?.publicName ?? row.accepted?.publicName ?? "";
          return id && displayName ? { id, displayName } : null;
        })
        .filter((x): x is { id: string; displayName: string } => x !== null);
      setProfessionals(mapped);
      setProfessionalId((prev) => (prev && mapped.some((p) => p.id === prev) ? prev : ""));
    } else {
      setProfessionals([]);
      setProfessionalId("");
    }

    if (patsRes.status === "fulfilled") {
      setPatients(patsRes.value.items);
      if (patsRes.value.truncated) {
        setRefTruncations([
          `Pacientes: se muestran los primeros ${patsRes.value.items.length} de ${patsRes.value.total} registros del directorio.`,
        ]);
      }
    } else {
      setPatients([]);
      setPatientsError(
        sourceErrorMessage(patsRes.reason, "No se pudo cargar el directorio de pacientes."),
      );
    }

    if (invAcc?.canRead) {
      const [invSumRes, invItemsRes, restockRes] = await Promise.allSettled([
        getInventorySummary(),
        listInventoryItems(),
        listRestockSuggestions(),
      ]);
      if (refReqRef.current !== reqId) return;
      if (invSumRes.status === "fulfilled" && invItemsRes.status === "fulfilled") {
        setInventorySummary(invSumRes.value);
        setInventoryItems(invItemsRes.value);
        setRestockCount(restockRes.status === "fulfilled" ? restockRes.value.length : 0);
      } else {
        setInventorySummary(null);
        setInventoryItems([]);
        setRestockCount(0);
        const invReason =
          invSumRes.status === "rejected"
            ? invSumRes.reason
            : (invItemsRes as PromiseRejectedResult).reason;
        setInventoryError(
          sourceErrorMessage(invReason, "No se pudo cargar el resumen de inventario."),
        );
      }
    } else {
      setInventorySummary(null);
      setInventoryItems([]);
      setRestockCount(0);
    }

    setReady(true);
    setLoadingRefData(false);
  }, []);

  useEffect(() => {
    void loadReferenceData();
    const offAccount = subscribeAccountChanges(() => {
      periodReqRef.current += 1;
      setReady(false);
      setNoSession(false);
      setPatients([]);
      setAppointments([]);
      setBillingMetrics(null);
      setInventorySummary(null);
      setInventoryItems([]);
      setRestockCount(0);
      setProfessionals([]);
      setProfessionalId("");
      setTimeZone("");
      setFromDate("");
      setUntilDate("");
      setError(null);
      setRefTruncations([]);
      setPeriodTruncations([]);
      void loadReferenceData();
    });
    return () => {
      refReqRef.current += 1;
      periodReqRef.current += 1;
      offAccount();
    };
  }, [loadReferenceData]);

  const canReadBilling = Boolean(billingAccess?.billingRead);
  const canReadInventory = Boolean(inventoryAccess?.canRead);

  // Date- and professional-dependent data ONLY (never re-fetches patients or inventory).
  const loadPeriodData = useCallback(async () => {
    if (!ready) return;
    if (!ISO_DATE_RE.test(fromDate) || !ISO_DATE_RE.test(untilDate)) {
      periodReqRef.current += 1;
      setAppointments([]);
      setBillingMetrics(null);
      setAppointmentsError(null);
      setBillingError(null);
      setPeriodTruncations([]);
      setError("Indica fechas válidas en formato AAAA-MM-DD.");
      setLoadingPeriodData(false);
      return;
    }
    if (fromDate > untilDate) {
      periodReqRef.current += 1;
      setAppointments([]);
      setBillingMetrics(null);
      setAppointmentsError(null);
      setBillingError(null);
      setPeriodTruncations([]);
      setError("La fecha inicial no puede ser posterior a la fecha final.");
      setLoadingPeriodData(false);
      return;
    }

    const reqId = ++periodReqRef.current;
    setLoadingPeriodData(true);
    setError(null);
    setAppointmentsError(null);
    setBillingError(null);
    setPeriodTruncations([]);

    const activeZone = timeZone || (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    const fromIso = civilStartIso(activeZone, fromDate);
    const untilIso = civilStartIso(activeZone, shiftCivil(activeZone, untilDate, 1));
    const profFilter = professionalId || undefined;

    const [apptsRes, billRes] = await Promise.allSettled([
      fetchAppointmentsWindow(fromIso, untilIso, profFilter),
      canReadBilling
        ? getBillingMetrics({
            from: fromIso,
            until: untilIso,
            professionalId: profFilter ?? null,
          })
        : Promise.resolve(null),
    ]);

    if (periodReqRef.current !== reqId) return;

    if (apptsRes.status === "rejected" && isNoActiveAccountError(apptsRes.reason)) {
      setNoSession(true);
      setLoadingPeriodData(false);
      return;
    }

    if (apptsRes.status === "fulfilled") {
      setAppointments(apptsRes.value.items);
      if (apptsRes.value.truncated) {
        setPeriodTruncations([
          `Citas: se muestran los primeros ${apptsRes.value.items.length} de ${apptsRes.value.total} registros del periodo.`,
        ]);
      }
    } else {
      setAppointments([]);
      setAppointmentsError(
        sourceErrorMessage(apptsRes.reason, "No se pudieron cargar las citas del periodo."),
      );
    }

    if (canReadBilling) {
      if (billRes.status === "fulfilled") {
        setBillingMetrics(billRes.value);
      } else {
        setBillingMetrics(null);
        setBillingError(billingErrorMessage(billRes.reason));
      }
    }

    setLoadingPeriodData(false);
  }, [ready, fromDate, untilDate, timeZone, canReadBilling, professionalId]);

  useEffect(() => {
    if (!ready) return;
    void loadPeriodData();
    return () => {
      periodReqRef.current += 1;
    };
  }, [ready, loadPeriodData]);

  function applyPreset(next: Exclude<PresetKey, null>) {
    const activeZone = timeZone || (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    setPreset(next);
    if (next === "this_month" || next === "prev_month") {
      const range = monthRange(activeZone, next);
      setFromDate(range.from);
      setUntilDate(range.until);
      return;
    }
    const today = civilToday(activeZone);
    setFromDate(shiftCivil(activeZone, today, presetStartOffset(next)));
    setUntilDate(today);
  }

  const tabs: { id: AnalyticsTabId; label: string }[] = [
    { id: "overview", label: "Resumen" },
    { id: "appointments", label: "Agenda y citas" },
    { id: "patients", label: "Pacientes" },
    ...(canReadBilling ? [{ id: "billing" as const, label: "Finanzas" }] : []),
    ...(canReadInventory ? [{ id: "inventory" as const, label: "Inventario" }] : []),
  ];

  const activeTab = tabs.some((t) => t.id === tab) ? tab : tabs[0].id;

  function focusTab(nextId: AnalyticsTabId) {
    setTab(nextId);
    queueMicrotask(() => {
      tabRefs.current[nextId]?.focus();
    });
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const idx = tabs.findIndex((t) => t.id === activeTab);
    if (event.key === "ArrowRight") {
      event.preventDefault();
      focusTab(tabs[(idx + 1) % tabs.length].id);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      focusTab(tabs[(idx - 1 + tabs.length) % tabs.length].id);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusTab(tabs[0].id);
    } else if (event.key === "End") {
      event.preventDefault();
      focusTab(tabs[tabs.length - 1].id);
    }
  }

  const activeZone = timeZone || (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  const appointmentAnalytics = useMemo(
    () => computeAppointmentAnalytics(appointments, activeZone),
    [appointments, activeZone],
  );
  const patientAnalytics = useMemo(
    () =>
      computePatientAnalytics(
        patients,
        appointmentAnalytics.attendedPatientIds,
        untilDate || civilToday(activeZone),
      ),
    [patients, appointmentAnalytics.attendedPatientIds, untilDate, activeZone],
  );
  const inventoryAnalytics = useMemo(
    () => (canReadInventory ? computeInventoryAnalytics(inventoryItems) : null),
    [canReadInventory, inventoryItems],
  );

  const loading = loadingRefData || loadingPeriodData;
  const truncationNotices = [...refTruncations, ...periodTruncations];

  if (noSession) {
    return <NoActiveAccountState />;
  }

  return (
    <div className="analytics-stack">
      <div className="page-header">
        <h1 className="page-heading">Analítica</h1>
      </div>

      <section className="panel analytics-stack">
        <div className="analytics-period-bar">
          <div className="analytics-presets" role="group" aria-label="Periodo rápido">
            {([7, 30, 90] as const).map((days) => (
              <button
                key={days}
                type="button"
                className="btn small-button"
                aria-pressed={preset === days}
                onClick={() => applyPreset(days)}
              >
                {days} días
              </button>
            ))}
            <button
              type="button"
              className="btn small-button"
              aria-pressed={preset === "this_month"}
              onClick={() => applyPreset("this_month")}
            >
              Este mes
            </button>
            <button
              type="button"
              className="btn small-button"
              aria-pressed={preset === "prev_month"}
              onClick={() => applyPreset("prev_month")}
            >
              Mes anterior
            </button>
          </div>

          <div className="analytics-date-inputs">
            {professionals.length > 1 && (
              <div className="field">
                <label htmlFor={`${formId}-prof`}>Profesional</label>
                <Select
                  id={`${formId}-prof`}
                  value={professionalId}
                  onChange={(e) => setProfessionalId(e.target.value)}
                >
                  <option value="">Todos</option>
                  {professionals.map((prof) => (
                    <option key={prof.id} value={prof.id}>
                      {prof.displayName}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div className="field">
              <label htmlFor={`${formId}-from`}>Desde</label>
              <DatePicker
                id={`${formId}-from`}
                timeZone={activeZone}
                value={fromDate}
                onChange={(next) => {
                  setPreset(null);
                  setFromDate(next);
                }}
              />
            </div>
            <div className="field">
              <label htmlFor={`${formId}-until`}>Hasta</label>
              <DatePicker
                id={`${formId}-until`}
                timeZone={activeZone}
                value={untilDate}
                onChange={(next) => {
                  setPreset(null);
                  setUntilDate(next);
                }}
              />
            </div>
            <div>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  void loadPeriodData();
                  void loadReferenceData();
                }}
              >
                Actualizar
              </button>
            </div>
          </div>
        </div>

        <div
          className="billing-tabs"
          role="tablist"
          aria-label="Secciones de analítica"
          onKeyDown={handleTabKeyDown}
        >
          {tabs.map((item) => (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[item.id] = el;
              }}
              id={`analytics-tab-${item.id}`}
              type="button"
              role="tab"
              className="billing-tab"
              aria-selected={activeTab === item.id}
              aria-controls={`analytics-panel-${item.id}`}
              tabIndex={activeTab === item.id ? 0 : -1}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="billing-notice billing-notice--error" role="alert">
            <WarningCircle size={18} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {truncationNotices.length > 0 && (
          <div className="billing-notice" role="status">
            <Info size={18} aria-hidden="true" />
            <span>{truncationNotices.join(" ")}</span>
          </div>
        )}

        <div
          id={`analytics-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`analytics-tab-${activeTab}`}
        >
          {loading && activeTab !== "billing" ? (
            <div className="state-block" role="status">
              <CircleNotch size={24} className="spin" aria-hidden="true" />
              <p>Calculando analítica de la cuenta…</p>
            </div>
          ) : (
            <>
              {activeTab === "overview" && (
                <AnalyticsOverviewSection
                  appointments={appointmentAnalytics}
                  appointmentsError={appointmentsError}
                  patients={patientAnalytics}
                  patientsError={patientsError}
                  canReadBilling={canReadBilling}
                  billingMetrics={billingMetrics}
                  billingError={billingError}
                  canReadInventory={canReadInventory}
                  inventorySummary={inventorySummary}
                  inventoryAnalytics={inventoryAnalytics}
                  inventoryError={inventoryError}
                  onSelectTab={setTab}
                />
              )}
              {activeTab === "appointments" && (
                <AnalyticsAppointmentsSection
                  appointments={appointmentAnalytics}
                  error={appointmentsError}
                />
              )}
              {activeTab === "patients" && (
                <AnalyticsPatientsSection
                  patients={patientAnalytics}
                  error={patientsError}
                />
              )}
              {activeTab === "billing" && canReadBilling && (
                <MetricsTab
                  externalState={{
                    metrics: billingMetrics,
                    loading: loadingPeriodData,
                    error: billingError,
                    timeZone: activeZone,
                  }}
                />
              )}
              {activeTab === "inventory" && canReadInventory && (
                inventoryError ? (
                  <div className="billing-notice billing-notice--error" role="alert">
                    <WarningCircle size={18} aria-hidden="true" />
                    <span>{inventoryError}</span>
                  </div>
                ) : inventorySummary && inventoryAnalytics ? (
                  <AnalyticsInventorySection
                    summary={inventorySummary}
                    analytics={inventoryAnalytics}
                    restockCount={restockCount}
                  />
                ) : (
                  <p className="muted">Sin datos de inventario disponibles en este momento.</p>
                )
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}

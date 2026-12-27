import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { CircleNotch, Info, WarningCircle } from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import { getAccountView } from "../../shared/api/account";
import { listAppointments, visibleOf as visibleAppt, type AppointmentState } from "../../shared/api/appointments";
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

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PAGE_SIZE = 200;
const MAX_PAGES = 5;

function civilStartIso(zone: string, dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(civilMidnightUtc(zone, y, m, d)).toISOString();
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
): Promise<PaginatedFetchResult<AppointmentState>> {
  const collected: AppointmentState[] = [];
  let total = 0;
  let lastPageCount = 0;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const res = await listAppointments({ from: fromIso, until: untilIso, page, shows: PAGE_SIZE });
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
  const [presetDays, setPresetDays] = useState<7 | 30 | 90 | null>(30);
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
  const [truncationNotices, setTruncationNotices] = useState<string[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reqRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const fallbackZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

    void Promise.allSettled([
      getAccountView(),
      getBillingAccess(),
      getInventoryAccess(),
    ]).then(([accRes, billRes, invRes]) => {
      if (cancelled) return;
      if (
        (accRes.status === "rejected" && isNoActiveAccountError(accRes.reason)) ||
        (accRes.status === "fulfilled" && !accRes.value.account)
      ) {
        setNoSession(true);
        setLoading(false);
        return;
      }
      const zone =
        accRes.status === "fulfilled" && accRes.value.account?.timeZone
          ? accRes.value.account.timeZone
          : fallbackZone;
      const today = civilToday(zone);
      setTimeZone(zone);
      setFromDate(shiftCivil(zone, today, presetStartOffset(30)));
      setUntilDate(today);
      setBillingAccess(billRes.status === "fulfilled" ? billRes.value : null);
      setInventoryAccess(invRes.status === "fulfilled" ? invRes.value : null);
      setReady(true);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const canReadBilling = Boolean(billingAccess?.billingRead);
  const canReadInventory = Boolean(inventoryAccess?.canRead);

  const loadAnalytics = useCallback(async () => {
    if (!ready) return;
    if (!ISO_DATE_RE.test(fromDate) || !ISO_DATE_RE.test(untilDate)) {
      reqRef.current += 1;
      setAppointments([]);
      setPatients([]);
      setBillingMetrics(null);
      setInventorySummary(null);
      setInventoryItems([]);
      setRestockCount(0);
      setAppointmentsError(null);
      setPatientsError(null);
      setBillingError(null);
      setInventoryError(null);
      setTruncationNotices([]);
      setError("Indica fechas válidas en formato AAAA-MM-DD.");
      setLoading(false);
      return;
    }
    if (fromDate > untilDate) {
      reqRef.current += 1;
      setAppointments([]);
      setPatients([]);
      setBillingMetrics(null);
      setInventorySummary(null);
      setInventoryItems([]);
      setRestockCount(0);
      setAppointmentsError(null);
      setPatientsError(null);
      setBillingError(null);
      setInventoryError(null);
      setTruncationNotices([]);
      setError("La fecha inicial no puede ser posterior a la fecha final.");
      setLoading(false);
      return;
    }

    const reqId = ++reqRef.current;
    setLoading(true);
    setError(null);
    setAppointmentsError(null);
    setPatientsError(null);
    setBillingError(null);
    setInventoryError(null);
    setTruncationNotices([]);

    const activeZone = timeZone || (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    const fromIso = civilStartIso(activeZone, fromDate);
    const untilIso = civilStartIso(activeZone, shiftCivil(activeZone, untilDate, 1));

    const [apptsRes, patsRes, billRes, invSumRes, invItemsRes, restockRes] =
      await Promise.allSettled([
        fetchAppointmentsWindow(fromIso, untilIso),
        fetchPatientsDirectory(),
        canReadBilling ? getBillingMetrics({ from: fromIso, until: untilIso }) : Promise.resolve(null),
        canReadInventory ? getInventorySummary() : Promise.resolve(null),
        canReadInventory ? listInventoryItems() : Promise.resolve([]),
        canReadInventory ? listRestockSuggestions() : Promise.resolve([]),
      ]);

    if (reqRef.current !== reqId) return;

    if (
      (apptsRes.status === "rejected" && isNoActiveAccountError(apptsRes.reason)) ||
      (patsRes.status === "rejected" && isNoActiveAccountError(patsRes.reason))
    ) {
      setNoSession(true);
      setLoading(false);
      return;
    }

    const nextTruncations: string[] = [];
    if (apptsRes.status === "fulfilled") {
      setAppointments(apptsRes.value.items);
      if (apptsRes.value.truncated) {
        nextTruncations.push(
          `Citas: se muestran los primeros ${apptsRes.value.items.length} de ${apptsRes.value.total} registros del periodo.`,
        );
      }
    } else {
      setAppointments([]);
      setAppointmentsError(
        sourceErrorMessage(apptsRes.reason, "No se pudieron cargar las citas del periodo."),
      );
    }

    if (patsRes.status === "fulfilled") {
      setPatients(patsRes.value.items);
      if (patsRes.value.truncated) {
        nextTruncations.push(
          `Pacientes: se muestran los primeros ${patsRes.value.items.length} de ${patsRes.value.total} registros del directorio.`,
        );
      }
    } else {
      setPatients([]);
      setPatientsError(
        sourceErrorMessage(patsRes.reason, "No se pudo cargar el directorio de pacientes."),
      );
    }
    setTruncationNotices(nextTruncations);

    if (apptsRes.status === "rejected" && patsRes.status === "rejected") {
      setError("No se pudieron cargar los datos de analítica.");
    }

    if (canReadBilling) {
      if (billRes.status === "fulfilled") {
        setBillingMetrics(billRes.value);
      } else {
        setBillingMetrics(null);
        setBillingError(billingErrorMessage(billRes.reason));
      }
    }

    if (canReadInventory) {
      if (invSumRes.status === "fulfilled" && invItemsRes.status === "fulfilled") {
        setInventorySummary(invSumRes.value);
        setInventoryItems(invItemsRes.value);
        setRestockCount(restockRes.status === "fulfilled" ? restockRes.value.length : 0);
      } else {
        setInventorySummary(null);
        setInventoryItems([]);
        setRestockCount(0);
        const invReason =
          invSumRes.status === "rejected" ? invSumRes.reason : (invItemsRes as PromiseRejectedResult).reason;
        setInventoryError(
          sourceErrorMessage(invReason, "No se pudo cargar el resumen de inventario."),
        );
      }
    }

    setLoading(false);
  }, [ready, fromDate, untilDate, timeZone, canReadBilling, canReadInventory]);

  useEffect(() => {
    if (!ready) return;
    void loadAnalytics();
    return () => {
      reqRef.current += 1;
    };
  }, [ready, loadAnalytics]);

  function applyPreset(days: 7 | 30 | 90) {
    const activeZone = timeZone || (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    const today = civilToday(activeZone);
    setPresetDays(days);
    setFromDate(shiftCivil(activeZone, today, presetStartOffset(days)));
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
                aria-pressed={presetDays === days}
                onClick={() => applyPreset(days)}
              >
                {days} días
              </button>
            ))}
          </div>

          <div className="analytics-date-inputs">
            <div className="field">
              <label htmlFor={`${formId}-from`}>Desde</label>
              <DatePicker
                id={`${formId}-from`}
                timeZone={activeZone}
                value={fromDate}
                onChange={(next) => {
                  setPresetDays(null);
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
                  setPresetDays(null);
                  setUntilDate(next);
                }}
              />
            </div>
            <div>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  void loadAnalytics();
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
                    loading,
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

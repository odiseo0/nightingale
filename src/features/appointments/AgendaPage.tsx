import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  CalendarBlank,
  CaretLeft,
  CaretRight,
  CircleNotch,
  Plus,
  X,
} from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import { useOptionalSessionAccess } from "../../app/SessionAccessContext";
import { useKeyboardShortcuts } from "../../shared/ui/useKeyboardShortcuts";
import {
  getBookingContext,
  listAppointments,
  visibleOf,
  type AppointmentState,
  type BookingContext,
  type EntityRow,
} from "../../shared/api/appointments";
import { getAccountView, type SpecialtyModule } from "../../shared/api/account";
import {
  getBillingAccess,
  listLocalCharges,
  listLocalDrafts,
  type BillingAccessView,
  type ChargeView,
  type LocalChargeDraftView,
} from "../../shared/api/billing";
import { getClinicalAccess } from "../../shared/api/clinical";
import {
  subscribeAccountChanges,
  subscribeOutboxChanges,
  subscribeSyncUpdates,
} from "../../shared/api/sync-events";
import {
  listBlocks,
  listExceptions,
  listRules,
  type BlockState,
  type EntityRow as ScheduleRow,
  type ExceptionState,
  type RuleState,
} from "../../shared/api/scheduling";
import {
  civilToday,
  dayRange,
  errorMessage,
  shiftCivil,
  showsProfessionalColumn,
} from "./presentation";
import {
  buildDailyTimeline,
  collectAllPages,
  formatAgendaHeading,
  greetingForZone,
  shiftMonth,
  type AgendaStatusFilter,
  type AgendaView,
} from "./schedule-view";
import { patientNameOf } from "./presentation";
import { isStrictCivilDate } from "../../shared/ui/format";
import AppointmentDetail from "./AppointmentDetail";
import BookingForm from "./BookingForm";
import DailyQueuePanel from "./DailyQueuePanel";
import { resolveAttendRoute } from "./daily-queue-helpers";
import DailyTimeline from "./DailyTimeline";
import MonthPage from "./MonthPage";
import OnboardingBanner from "../onboarding/OnboardingBanner";
import RescheduleForm from "./RescheduleForm";
import WeekPage from "./WeekPage";

interface Filters {
  professionalId: string;
  serviceId: string;
}

const NO_FILTER = "";
const STORAGE_KEY = "agenda:estado";
const MESSAGE_KEY = "agenda:mensaje";
const FOCUS_RETURN_KEY = "agenda:retornoFoco";

const STATUS_FILTER_OPTIONS: [AgendaStatusFilter, string][] = [
  ["active", "Citas activas"],
  ["all", "Todas"],
  ["scheduled", "Programadas"],
  ["confirmed", "Confirmadas"],
  ["completed", "Atendidas"],
  ["no_show", "Ausencias"],
  ["cancelled", "Canceladas"],
];

type SessionState = "loading" | "ready" | "no-session";

export default function AgendaPage() {
  const navigate = useNavigate();
  const sessionAccess = useOptionalSessionAccess();
  const activeAccountId = sessionAccess?.coreAccountId ?? null;
  const sessionEpoch = sessionAccess?.sessionEpoch ?? 0;
  const storageKey = activeAccountId ? `${STORAGE_KEY}:${activeAccountId}` : STORAGE_KEY;
  const focusReturnKey = activeAccountId ? `${FOCUS_RETURN_KEY}:${activeAccountId}` : FOCUS_RETURN_KEY;
  const prevAccountIdRef = useRef<string | null>(activeAccountId);
  const prevSessionEpochRef = useRef(sessionEpoch);
  const contextAccountIdRef = useRef<string | null>(null);
  const restoredKeyRef = useRef<string | null>(null);
  const [session, setSession] = useState<SessionState>("loading");
  const [context, setContext] = useState<BookingContext | null>(null);
  const [viewerRole, setViewerRole] = useState<"owner" | "assistant" | null>(null);
  const [enabledSpecialtyModules, setEnabledSpecialtyModules] = useState<SpecialtyModule[]>([]);
  const [canAttendClinical, setCanAttendClinical] = useState(false);
  const [billingAccess, setBillingAccess] = useState<BillingAccessView | null>(null);
  const [localCharges, setLocalCharges] = useState<ChargeView[]>([]);
  const [localDrafts, setLocalDrafts] = useState<LocalChargeDraftView[]>([]);
  const [practiceName, setPracticeName] = useState("");
  const [zone, setZone] = useState("UTC");
  const [civil, setCivil] = useState<string | null>(null);
  const [view, setView] = useState<AgendaView>("day");
  const [statusFilter, setStatusFilter] = useState<AgendaStatusFilter>("active");
  const [filters, setFilters] = useState<Filters>({
    professionalId: NO_FILTER,
    serviceId: NO_FILTER,
  });
  const [rows, setRows] = useState<EntityRow<AppointmentState>[] | null>(null);
  const [rules, setRules] = useState<ScheduleRow<RuleState>[]>([]);
  const [exceptions, setExceptions] = useState<ScheduleRow<ExceptionState>[]>([]);
  const [blocks, setBlocks] = useState<ScheduleRow<BlockState>[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [bookingDialog, setBookingDialog] = useState<{
    date: string;
    startClock?: string | null;
    endClock?: string | null;
  } | null>(null);
  const [bookingDirty, setBookingDirty] = useState(false);
  const [bookingDiscardConfirm, setBookingDiscardConfirm] = useState(false);
  const [bookingModalTitle, setBookingModalTitle] = useState("Nueva cita");
  const [rescheduleRow, setRescheduleRow] = useState<EntityRow<AppointmentState> | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpDateValue, setJumpDateValue] = useState("");

  const generation = useRef(0);
  const contextGenRef = useRef(0);
  const rowsRef = useRef<EntityRow<AppointmentState>[] | null>(null);
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const focusReturnIdRef = useRef<string | null>(null);
  const jumpInputRef = useRef<HTMLInputElement>(null);

  /* Restaurar fecha, vista, filtros y selección del ámbito de cuenta actual. */
  const restoreAgendaState = useCallback((key: string, resetFirst: boolean) => {
    let nextCivil: string | null = null;
    let nextFilters: Filters = { professionalId: NO_FILTER, serviceId: NO_FILTER };
    let nextStatusFilter: AgendaStatusFilter = "active";
    let nextSelectedId: string | null = null;
    let nextView: AgendaView = "day";
    try {
      const raw = sessionStorage.getItem(key);
      if (raw) {
        const saved = JSON.parse(raw) as {
          civil?: unknown;
          filters?: unknown;
          statusFilter?: unknown;
          selectedId?: unknown;
          view?: unknown;
        };
        if (isStrictCivilDate(saved.civil)) nextCivil = saved.civil;
        if (
          saved.filters &&
          typeof saved.filters === "object" &&
          typeof (saved.filters as { professionalId?: unknown }).professionalId === "string" &&
          typeof (saved.filters as { serviceId?: unknown }).serviceId === "string"
        ) {
          nextFilters = {
            professionalId: (saved.filters as { professionalId: string }).professionalId,
            serviceId: (saved.filters as { serviceId: string }).serviceId,
          };
        }
        if (
          typeof saved.statusFilter === "string" &&
          STATUS_FILTER_OPTIONS.some(([val]) => val === saved.statusFilter)
        ) {
          nextStatusFilter = saved.statusFilter as AgendaStatusFilter;
        }
        if (typeof saved.selectedId === "string" && saved.selectedId.trim()) {
          nextSelectedId = saved.selectedId;
        }
        if (saved.view === "day" || saved.view === "week" || saved.view === "month") {
          nextView = saved.view;
        }
      }
      const message = sessionStorage.getItem(MESSAGE_KEY);
      if (message) {
        sessionStorage.removeItem(MESSAGE_KEY);
        setNotice(message);
      }
    } catch {
      /* estado previo ilegible: se ignora */
    }
    if (resetFirst || nextCivil !== null) setCivil(nextCivil);
    setFilters(nextFilters);
    setStatusFilter(nextStatusFilter);
    setSelectedId(nextSelectedId);
    setView(nextView);
  }, []);

  useEffect(() => {
    if (
      civil === null ||
      !activeAccountId ||
      restoredKeyRef.current !== storageKey ||
      contextAccountIdRef.current !== activeAccountId
    ) {
      return;
    }
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({ civil, filters, statusFilter, selectedId, view }),
      );
    } catch {
      /* almacenamiento no disponible */
    }
  }, [activeAccountId, storageKey, civil, filters, statusFilter, selectedId, view]);

  const loadContext = useCallback(async (options?: { silent?: boolean }) => {
    const request = ++contextGenRef.current;
    if (!options?.silent) {
      setSession("loading");
    }
    try {
      const [data, screen, rulesResult, exceptionsResult, blocksResult, clinicalAccess, billing] =
        await Promise.all([
          getBookingContext(),
          getAccountView(),
          listRules().catch(() => [] as ScheduleRow<RuleState>[]),
          listExceptions().catch(() => [] as ScheduleRow<ExceptionState>[]),
          listBlocks().catch(() => [] as ScheduleRow<BlockState>[]),
          getClinicalAccess().catch(() => null),
          getBillingAccess().catch(() => null),
        ]);
      if (request !== contextGenRef.current) return;
      contextAccountIdRef.current = screen.account?.accountId ?? null;
      setContext(data);
      setViewerRole(screen.viewerRole ?? null);
      setEnabledSpecialtyModules(screen.account?.enabledSpecialtyModules ?? []);
      setCanAttendClinical(clinicalAccess?.clinicalPermissions.encounters === "read_write");
      setBillingAccess(billing);
      setPracticeName(screen.account?.displayName?.trim() ?? "");
      setZone(data.timeZone);
      setCivil((current) => current ?? civilToday(data.timeZone));
      setRules(rulesResult);
      setExceptions(exceptionsResult);
      setBlocks(blocksResult);
      setSession("ready");
    } catch {
      if (request === contextGenRef.current && !options?.silent) {
        setSession("no-session");
      }
    }
  }, []);

  const resetForAccountSwitch = useCallback(() => {
    generation.current += 1;
    contextGenRef.current += 1;
    contextAccountIdRef.current = null;
    rowsRef.current = null;
    setRows(null);
    setLocalCharges([]);
    setLocalDrafts([]);
    setRules([]);
    setExceptions([]);
    setBlocks([]);
    setContext(null);
    setViewerRole(null);
    setEnabledSpecialtyModules([]);
    setCanAttendClinical(false);
    setBillingAccess(null);
    setPracticeName("");
    setError(null);
    setNotice(null);
    setDetailId(null);
    setRescheduleRow(null);
    setBookingDialog(null);
    setBookingDirty(false);
    setBookingDiscardConfirm(false);
    setBookingModalTitle("Nueva cita");
    setJumpOpen(false);
    setJumpDateValue("");
    setInitialLoading(true);
  }, []);

  useEffect(() => {
    const accountChanged =
      prevAccountIdRef.current !== activeAccountId ||
      prevSessionEpochRef.current !== sessionEpoch;
    if (accountChanged) {
      prevAccountIdRef.current = activeAccountId;
      prevSessionEpochRef.current = sessionEpoch;
      resetForAccountSwitch();
      setSession("loading");
    }
    if (activeAccountId && restoredKeyRef.current !== storageKey) {
      restoreAgendaState(storageKey, accountChanged);
      restoredKeyRef.current = storageKey;
    } else if (!activeAccountId && restoredKeyRef.current === null) {
      restoreAgendaState(storageKey, false);
      restoredKeyRef.current = storageKey;
    }
    void loadContext();
  }, [activeAccountId, sessionEpoch, storageKey, loadContext, restoreAgendaState, resetForAccountSwitch]);

  useEffect(() => {
    return () => {
      contextGenRef.current += 1;
    };
  }, []);

  const billingRead = billingAccess?.billingRead === true;

  const loadDay = useCallback(async () => {
    if (civil === null) return;
    const request = ++generation.current;
    const hadContent = rowsRef.current !== null;
    if (!hadContent) setInitialLoading(true);
    try {
      const range = dayRange(zone, civil);
      const [page, chargesResult, draftsResult] = await Promise.all([
        collectAllPages((pageNumber, shows) =>
          listAppointments({
            ...range,
            page: pageNumber,
            shows,
            ...(filters.professionalId ? { professionalId: filters.professionalId } : {}),
            ...(filters.serviceId ? { serviceId: filters.serviceId } : {}),
          }),
        ),
        billingRead ? listLocalCharges().catch(() => [] as ChargeView[]) : Promise.resolve([] as ChargeView[]),
        billingRead ? listLocalDrafts().catch(() => [] as LocalChargeDraftView[]) : Promise.resolve([] as LocalChargeDraftView[]),
      ]);
      if (request !== generation.current) return;
      rowsRef.current = page.items;
      setRows(page.items);
      if (billingRead) {
        setLocalCharges(chargesResult);
        setLocalDrafts(draftsResult);
      } else {
        setLocalCharges([]);
        setLocalDrafts([]);
      }
      setError(null);
    } catch (loadError: unknown) {
      if (request !== generation.current) return;
      setError(errorMessage(loadError));
    } finally {
      if (request === generation.current) {
        setInitialLoading(false);
      }
    }
  }, [zone, civil, filters, billingRead]);

  useEffect(() => {
    if (session !== "ready" || civil === null || view !== "day") return;
    void loadDay();
    return () => {
      generation.current += 1;
    };
  }, [session, civil, view, loadDay]);

  useEffect(() => {
    const offAccount = subscribeAccountChanges(() => {
      resetForAccountSwitch();
      setSession("loading");
      if (sessionAccess === null) {
        focusReturnIdRef.current = null;
        restoredKeyRef.current = null;
        setSelectedId(null);
        setCivil(null);
        setFilters({ professionalId: NO_FILTER, serviceId: NO_FILTER });
        setStatusFilter("active");
        setView("day");
        setZone("UTC");
        void loadContext();
      }
    });
    return offAccount;
  }, [resetForAccountSwitch, loadContext, sessionAccess]);

  useEffect(() => {
    if (session !== "ready") return;
    const onDataChange = () => {
      if (view === "day") {
        void loadDay();
      } else {
        setRefreshNonce((n) => n + 1);
      }
    };
    const offSync = subscribeSyncUpdates(() => {
      void loadContext({ silent: true });
      onDataChange();
    });
    const offOutbox = subscribeOutboxChanges(onDataChange);
    return () => {
      offSync();
      offOutbox();
    };
  }, [session, view, loadDay, loadContext]);

  /* Retorno de foco tras volver del detalle propio (ventana estrecha). */
  useEffect(() => {
    if (rows === null) return;
    let returnId = focusReturnIdRef.current;
    try {
      returnId = returnId ?? sessionStorage.getItem(focusReturnKey);
      if (returnId) {
        sessionStorage.removeItem(focusReturnKey);
      }
    } catch {
      /* almacenamiento no disponible */
    }
    if (returnId) {
      focusReturnIdRef.current = null;
      const target = rowRefs.current.get(returnId);
      if (target) {
        target.focus();
      } else {
        setSelectedId(returnId);
      }
    }
  }, [rows, focusReturnKey]);

  const professionals = useMemo(
    () =>
      (context?.professionals ?? [])
        .map((row) => row.accepted ?? row.provisional)
        .filter(
          (p): p is NonNullable<typeof p> =>
            p !== null && (!("status" in p) || p.status === "active"),
        ),
    [context],
  );
  const showProfessional = showsProfessionalColumn(viewerRole, professionals.length);

  const offers = useMemo(
    () =>
      (context?.offers ?? [])
        .map((row) => row.accepted)
        .filter(
          (o): o is NonNullable<typeof o> =>
            o !== null && o.status === "active" && o.serviceStatus === "active",
        ),
    [context],
  );

  const serviceNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const offer of offers) {
      if (!names.has(offer.serviceId)) names.set(offer.serviceId, offer.name);
    }
    return names;
  }, [offers]);

  const minServiceDuration = useMemo(() => {
    if (!offers.length) return null;
    return Math.min(...offers.map((o) => o.effectiveDurationMinutes));
  }, [offers]);

  const canBook = professionals.length > 0 && offers.length > 0;
  const today = civilToday(zone);
  const showDailyQueue =
    view === "day" &&
    !initialLoading &&
    !error &&
    rows !== null &&
    (civil === today ||
      rows.some((item) => {
        const s = visibleOf(item);
        return s !== null && s.arrivalStatus !== "not_arrived";
      }));

  const timeline = useMemo(() => {
    if (civil === null || view !== "day") return null;
    return buildDailyTimeline({
      zone,
      civil,
      appointments: rows ?? [],
      rules,
      exceptions,
      blocks,
      statusFilter,
      minServiceDuration,
      canBook,
      professionalId: filters.professionalId || undefined,
      viewerRole,
    });
  }, [
    civil,
    view,
    zone,
    rows,
    rules,
    exceptions,
    blocks,
    statusFilter,
    minServiceDuration,
    canBook,
    filters.professionalId,
    viewerRole,
  ]);

  function openAppointment(appointmentId: string) {
    setSelectedId(appointmentId);
    setDetailId(appointmentId);
  }

  function closeDetail() {
    const previous = detailId;
    setDetailId(null);
    if (previous) rowRefs.current.get(previous)?.focus();
  }

  function openNewBooking(date: string, startClock?: string | null, endClock?: string | null) {
    setBookingDirty(false);
    setBookingDiscardConfirm(false);
    setBookingModalTitle("Nueva cita");
    setBookingDialog({ date, startClock: startClock ?? null, endClock: endClock ?? null });
  }

  function requestCloseBooking() {
    if (bookingDirty) {
      setBookingDiscardConfirm(true);
    } else {
      setBookingDialog(null);
      setBookingDiscardConfirm(false);
      setBookingModalTitle("Nueva cita");
    }
  }

  function bookSlot(date: string, start: string, end: string) {
    openNewBooking(date, start, end);
  }

  function refreshAll() {
    if (view === "day") {
      void loadDay();
    } else {
      setRefreshNonce((n) => n + 1);
    }
  }

  function shiftDate(direction: -1 | 1) {
    if (civil === null) return;
    setSelectedId(null);
    if (view === "day") {
      setCivil(shiftCivil(zone, civil, direction));
    } else if (view === "week") {
      setCivil(shiftCivil(zone, civil, 7 * direction));
    } else {
      setCivil(shiftMonth(civil, direction));
    }
  }

  function openDay(nextCivil: string) {
    setSelectedId(null);
    setCivil(nextCivil);
    setView("day");
  }

  function selectDate(nextCivil: string) {
    setSelectedId(null);
    setCivil(nextCivil);
  }

  useKeyboardShortcuts([
    {
      key: "t",
      enabled: session === "ready" && civil !== null,
      handler: () => selectDate(civilToday(zone)),
    },
    {
      key: "ArrowLeft",
      alt: true,
      handler: () => {
        if (session !== "ready" || civil === null) return;
        shiftDate(-1);
      },
    },
    {
      key: "ArrowRight",
      alt: true,
      handler: () => {
        if (session !== "ready" || civil === null) return;
        shiftDate(1);
      },
    },
    {
      key: "n",
      enabled: session === "ready" && canBook && civil !== null,
      handler: () => {
        if (civil !== null) openNewBooking(civil);
      },
    },
  ]);

  if (session === "loading") {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Preparando la agenda…</p>
      </div>
    );
  }

  if (session === "no-session" || civil === null) {
    return (
      <div className="state-block" role="alert">
        <p>No hay una sesión lista en este equipo.</p>
        <p className="muted">
          La agenda solo muestra datos locales de una cuenta activa; no se presenta
          como vacía globalmente. Activa una cuenta y vuelve a intentarlo.
        </p>
        <div className="toolbar">
          <Link to="/acceso" className="btn btn--primary">
            Ir a Acceso
          </Link>
          <button type="button" className="btn" onClick={() => void loadContext()}>
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  const greeting = greetingForZone(zone);
  const shortOwner = practiceName
    .replace(/^Consulta\s+de\s+/i, "")
    .replace(/^Dr(?:a)?\.\s+/i, "")
    .split(/\s+/, 1)[0];
  const heading = formatAgendaHeading(view, zone, civil, today);
  const scaleLabel = view === "day" ? "Día" : view === "week" ? "Semana" : "Mes";
  const activeStatusLabel = STATUS_FILTER_OPTIONS.find(([value]) => value === statusFilter)?.[1];

  return (
    <>
      <p className="agenda-greeting">
        {greeting}
        {shortOwner ? `, ${shortOwner}` : ""}
      </p>

      <header className="agenda-header">
        <div className="agenda-views" role="group" aria-label="Vista de agenda" data-onboarding-target="agenda-views">
          {(["day", "week", "month"] as const).map((candidate) => (
            <button
              key={candidate}
              type="button"
              aria-pressed={view === candidate}
              className="record-tab"
              onClick={() => setView(candidate)}
            >
              {candidate === "day" ? "Día" : candidate === "week" ? "Semana" : "Mes"}
            </button>
          ))}
        </div>
        {canBook && (
          <button
            type="button"
            className="btn btn--primary agenda-header-cta"
            data-onboarding-target="agenda-new-appointment"
            onClick={() => openNewBooking(civil)}
          >
            <Plus size={16} aria-hidden="true" />
            Nueva cita
          </button>
        )}
      </header>

      <OnboardingBanner />

      <div className="schedule-heading">
        <div>
          <h1 id="page-title" className={view === "day" ? "agenda-day-date" : undefined} tabIndex={-1}>
            {heading}
          </h1>
          {view === "day" && statusFilter !== "active" && activeStatusLabel && (
            <div className="schedule-meta">
              <button
                type="button"
                className="btn btn--subtle small-button"
                aria-label={`Quitar filtro: ${activeStatusLabel}`}
                onClick={() => setStatusFilter("active")}
              >
                {activeStatusLabel}
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        <div className="agenda-date-actions" data-onboarding-target="agenda-controls">
          {view !== "day" && (
            <label className="agenda-filter">
              <span className="sr-only">Filtrar citas por estado</span>
              <Select
                id="agenda-filter"
                className="select"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as AgendaStatusFilter)}
                options={STATUS_FILTER_OPTIONS.map(([value, label]) => ({ value, label }))}
              />
            </label>
          )}

          {showProfessional && professionals.length > 0 && (
            <label className="agenda-filter">
              <span className="sr-only">Filtrar por profesional</span>
              <Select
                className="select"
                value={filters.professionalId}
                onChange={(event) =>
                  setFilters((prev) => ({ ...prev, professionalId: event.target.value }))
                }
                placeholder="Todos los profesionales"
                options={professionals.map((p) => ({
                  value: p.professionalId,
                  label: p.publicName,
                }))}
              />
            </label>
          )}

          {serviceNames.size > 1 && (
            <label className="agenda-filter">
              <span className="sr-only">Filtrar por servicio</span>
              <Select
                className="select"
                value={filters.serviceId}
                onChange={(event) =>
                  setFilters((prev) => ({ ...prev, serviceId: event.target.value }))
                }
                placeholder="Todos los servicios"
                options={[...serviceNames].map(([id, name]) => ({ value: id, label: name }))}
              />
            </label>
          )}

          <div className="agenda-period" role="group" aria-label="Cambiar fecha">
            <button
              type="button"
              className="icon-btn"
              aria-label={`${scaleLabel} anterior`}
              title={`${scaleLabel} anterior`}
              onClick={() => shiftDate(-1)}
            >
              <CaretLeft size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={`${scaleLabel} siguiente`}
              title={`${scaleLabel} siguiente`}
              onClick={() => shiftDate(1)}
            >
              <CaretRight size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Ir a una fecha"
              title="Ir a una fecha"
              onClick={() => {
                setJumpDateValue(civil);
                setJumpOpen(true);
              }}
            >
              <CalendarBlank size={16} aria-hidden="true" />
            </button>
            {civil !== today && (
              <button
                type="button"
                className="btn btn--subtle"
                onClick={() => selectDate(today)}
              >
                Hoy
              </button>
            )}
          </div>
        </div>
      </div>

      {notice && (
        <div className="notice" role="status">
          <p>{notice}</p>
        </div>
      )}

      {view === "day" && (
        <section className="schedule" aria-labelledby="page-title">
          {initialLoading && rows === null && !error && (
            <div className="state-block" role="status">
              <CircleNotch size={24} className="spin" aria-hidden="true" />
              <p>Cargando citas…</p>
            </div>
          )}

          {error && (
            <div className="state-block" role="alert">
              <p>No se pudieron leer las citas locales.</p>
              <p className="muted">{error}</p>
              <button type="button" className="btn" onClick={() => void loadDay()}>
                Reintentar
              </button>
            </div>
          )}

          {showDailyQueue && rows && (
            <DailyQueuePanel
              rows={rows}
              context={context}
              zone={zone}
              showProfessional={showProfessional}
              canAttendClinical={canAttendClinical}
              billingRead={billingRead}
              charges={localCharges}
              drafts={localDrafts}
              onOpenAppointment={openAppointment}
              onNavigateToConsultation={(appt) =>
                navigate(
                  resolveAttendRoute({
                    patientId: appt.patientId,
                    appointmentId: appt.appointmentId,
                    enabledSpecialtyModules,
                  }),
                )
              }
              onMutated={(message) => {
                setNotice(message);
                refreshAll();
              }}
            />
          )}

          {!initialLoading && !error && timeline && (
            <DailyTimeline
              timeline={timeline}
              context={context}
              selectedId={selectedId}
              showProfessional={showProfessional}
              rowRefs={rowRefs}
              onOpenAppointment={openAppointment}
              onBookSlot={(start, end) => bookSlot(civil, start, end)}
              onResetFilter={() => setStatusFilter("active")}
            />
          )}
        </section>
      )}

      {view === "week" && (
        <WeekPage
          zone={zone}
          civil={civil}
          today={today}
          statusFilter={statusFilter}
          professionalId={filters.professionalId}
          serviceId={filters.serviceId}
          context={context}
          rules={rules}
          exceptions={exceptions}
          blocks={blocks}
          minServiceDuration={minServiceDuration}
          canBook={canBook}
          showProfessional={showProfessional}
          viewerRole={viewerRole}
          selectedId={selectedId}
          refreshNonce={refreshNonce}
          onOpenDay={openDay}
          onSelectDate={selectDate}
          onOpenAppointment={openAppointment}
          onBookSlot={bookSlot}
          onResetFilter={() => setStatusFilter("active")}
        />
      )}

      {view === "month" && (
        <MonthPage
          zone={zone}
          civil={civil}
          today={today}
          statusFilter={statusFilter}
          professionalId={filters.professionalId}
          serviceId={filters.serviceId}
          context={context}
          rules={rules}
          exceptions={exceptions}
          refreshNonce={refreshNonce}
          onOpenDay={openDay}
          onOpenAppointment={openAppointment}
        />
      )}

      <Modal
        open={jumpOpen}
        onClose={() => setJumpOpen(false)}
        title="Ir a una fecha"
        maxWidth={400}
        initialFocusRef={jumpInputRef}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (/^\d{4}-\d{2}-\d{2}$/.test(jumpDateValue)) {
              selectDate(jumpDateValue);
              setJumpOpen(false);
            }
          }}
          className="stack-grid-12"
        >
          <div className="field-label">
            <label htmlFor="agenda-jump-date">Fecha</label>
            <DatePicker
              id="agenda-jump-date"
              ref={jumpInputRef}
              timeZone={zone}
              required
              value={jumpDateValue}
              onChange={setJumpDateValue}
            />
          </div>
          <div className="form-actions">
            <button type="button" className="btn" onClick={() => setJumpOpen(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary">
              Ver agenda
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={bookingDialog !== null}
        onClose={requestCloseBooking}
        title={bookingModalTitle}
        maxWidth={600}
      >
        {bookingDialog && (
          <BookingForm
            mode="dialog"
            initialDate={bookingDialog.date}
            initialStartClock={bookingDialog.startClock}
            initialEndClock={bookingDialog.endClock}
            confirmDiscard={bookingDiscardConfirm}
            onCancelDiscard={() => setBookingDiscardConfirm(false)}
            onConfirmDiscard={() => {
              setBookingDiscardConfirm(false);
              setBookingDirty(false);
              setBookingModalTitle("Nueva cita");
              setBookingDialog(null);
            }}
            onDirtyChange={setBookingDirty}
            onTitleChange={setBookingModalTitle}
            onRequestClose={requestCloseBooking}
            onSaved={(newId, savedCivil) => {
              setBookingDirty(false);
              setBookingDiscardConfirm(false);
              setBookingModalTitle("Nueva cita");
              setBookingDialog(null);
              if (newId) setSelectedId(newId);
              setStatusFilter("active");
              setCivil(savedCivil);
              setNotice("Cita guardada.");
              refreshAll();
            }}
          />
        )}
      </Modal>

      <Modal
        open={detailId !== null}
        onClose={closeDetail}
        title="Detalle de la cita"
        maxWidth={576}
      >
        {detailId && (
          <AppointmentDetail
            appointmentId={detailId}
            context={context}
            showProfessional={showProfessional}
            onReschedule={(row) => {
              setDetailId(null);
              setRescheduleRow(row);
            }}
            onMutated={refreshAll}
            onNavigateAway={() => setDetailId(null)}
          />
        )}
      </Modal>

      <Modal
        open={rescheduleRow !== null}
        onClose={() => setRescheduleRow(null)}
        title="Reprogramar cita"
        maxWidth={576}
      >
        {rescheduleRow && visibleOf(rescheduleRow) && (
          <RescheduleForm
            row={rescheduleRow}
            zone={zone}
            patientName={patientNameOf(context, visibleOf(rescheduleRow)!.patientId)}
            onCancel={() => setRescheduleRow(null)}
            onSaved={(newCivil, newAppointmentId) => {
              const targetId =
                newAppointmentId ?? visibleOf(rescheduleRow)?.appointmentId ?? null;
              setRescheduleRow(null);
              if (targetId) setSelectedId(targetId);
              setStatusFilter("active");
              setCivil(newCivil);
              setNotice("Nuevo horario guardado.");
              refreshAll();
            }}
          />
        )}
      </Modal>
    </>
  );
}

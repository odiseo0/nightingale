import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  CaretDown,
  CaretLeft,
  CaretRight,
  CircleNotch,
  DotsThree,
  Funnel,
  MagnifyingGlass,
  Plus,
} from "@phosphor-icons/react";
import { getAccountView } from "../../shared/api/account";
import {
  getBookingContext,
  type BookingContext,
} from "../../shared/api/appointments";
import {
  listPatientsDirectory,
  visibleOf,
  type PatientDirectoryItem,
} from "../../shared/api/patients";
import {
  subscribeAccountChanges,
  subscribeOutboxChanges,
  subscribeSyncUpdates,
} from "../../shared/api/sync-events";
import { useOptionalSessionAccess } from "../../app/SessionAccessContext";
import { avatarToneFor, initialsFor } from "../../app/navigation";
import { formatPatientDisplayName, safeFormatDateTime } from "../../shared/ui/format";
import { useKeyboardShortcuts } from "../../shared/ui/useKeyboardShortcuts";
import {
  civilOfInstant,
  civilToday,
  errorMessage,
  formatTime,
  showsProfessionalColumn,
} from "../appointments/presentation";
import AppointmentModalsHost, {
  type BookingModalRequest,
} from "../appointments/AppointmentModalsHost";
import Select from "../../components/primitives/Select";
import {
  formatAdministrativeExactAge,
  formatMedicalRecordNumber,
  formatPatientPhone,
  pagerChoices,
  patientResultLabel,
  PEDIATRIC_AGE_STAGE_LABELS,
  pediatricAgeStageOf,
  type PediatricAgeStage,
} from "./directory-helpers";
import PatientRegistrationWizardModal from "./PatientRegistrationWizardModal";
import { isMinorOnCivilDate, relationshipKindLabel } from "./presentation";

const PAGE_SIZE = 8;
const STORAGE_KEY = "pacientes:estado";
const FOCUS_RETURN_KEY = "pacientes:retornoFoco";
const MESSAGE_KEY = "pacientes:mensaje";

type Phase = "loading" | "ready" | "no-session" | "error";
type DirectoryFilter = "all" | "upcoming" | "incomplete" | "inactive";

type AgeStageFilter = "all" | PediatricAgeStage;

const VALID_AGE_STAGES = new Set<AgeStageFilter>([
  "all",
  "neonate",
  "infant",
  "toddler",
  "preschool",
  "school",
  "adolescent",
  "adult",
  "unknown",
]);

interface DirectoryState {
  q: string;
  filter: DirectoryFilter;
  ageStage: AgeStageFilter;
  page: number;
}

const FILTER_LABELS: Record<DirectoryFilter, string> = {
  all: "Todas",
  upcoming: "Con cita próxima",
  incomplete: "Por completar",
  inactive: "Inactivos",
};

const INITIAL: DirectoryState = { q: "", filter: "all", ageStage: "all", page: 1 };

function storageKeyFor(accountId: string | null): string {
  return accountId ? `${STORAGE_KEY}:${accountId}` : STORAGE_KEY;
}

function focusReturnKeyFor(accountId: string | null): string {
  return accountId ? `${FOCUS_RETURN_KEY}:${accountId}` : FOCUS_RETURN_KEY;
}

function readStoredState(accountId: string | null): DirectoryState {
  try {
    const raw = sessionStorage.getItem(storageKeyFor(accountId));
    if (raw) {
      const saved = JSON.parse(raw) as Partial<DirectoryState>;
      const filter: DirectoryFilter =
        saved.filter === "upcoming" ||
        saved.filter === "incomplete" ||
        saved.filter === "inactive"
          ? saved.filter
          : "all";
      const ageStage: AgeStageFilter =
        typeof saved.ageStage === "string" &&
        VALID_AGE_STAGES.has(saved.ageStage as AgeStageFilter)
          ? (saved.ageStage as AgeStageFilter)
          : "all";
      return {
        q: typeof saved.q === "string" ? saved.q : "",
        filter,
        ageStage,
        page: typeof saved.page === "number" && saved.page >= 1 ? saved.page : 1,
      };
    }
  } catch {
    /* estado previo ilegible: valores iniciales */
  }
  return INITIAL;
}

function formatShortDate(zone: string, iso: string): string {
  return safeFormatDateTime(iso, "es", {
    timeZone: zone,
    day: "numeric",
    month: "short",
  });
}

/** S05 · Directorio de pacientes (Open Design + consultas locales reales). */
export default function PatientsPage() {
  const navigate = useNavigate();
  const session = useOptionalSessionAccess();
  const activeAccountId = session?.coreAccountId ?? null;
  const sessionEpoch = session?.sessionEpoch ?? 0;
  const [searchParams, setSearchParams] = useSearchParams();
  const [registerModalOpen, setRegisterModalOpen] = useState(false);
  const [registerPrefillName, setRegisterPrefillName] = useState("");
  const [phase, setPhase] = useState<Phase>("loading");
  const [zone, setZone] = useState("UTC");
  const [zoneReady, setZoneReady] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [pediatricsActive, setPediatricsActive] = useState(false);
  const [viewerRole, setViewerRole] = useState<"owner" | "assistant" | null>(null);
  const [bookingContext, setBookingContext] = useState<BookingContext | null>(null);
  const [canBook, setCanBook] = useState(false);
  const [bookingModal, setBookingModal] = useState<BookingModalRequest | null>(null);
  const [detailAppointmentId, setDetailAppointmentId] = useState<string | null>(null);
  const [applied, setApplied] = useState<DirectoryState>(() => readStoredState(activeAccountId));
  const [queryInput, setQueryInput] = useState<string>(() => readStoredState(activeAccountId).q);
  const [items, setItems] = useState<PatientDirectoryItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [openRowMenuId, setOpenRowMenuId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(() => {
    try {
      const message = sessionStorage.getItem(MESSAGE_KEY);
      if (message) sessionStorage.removeItem(MESSAGE_KEY);
      return message;
    } catch {
      return null;
    }
  });

  const generation = useRef(0);
  const contextGenRef = useRef(0);
  const itemsRef = useRef<PatientDirectoryItem[] | null>(null);
  const linkRefs = useRef(new Map<string, HTMLAnchorElement>());
  const filterWrapRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useKeyboardShortcuts([
    {
      key: "/",
      handler: () => searchInputRef.current?.focus(),
    },
  ]);

  const prevAccountIdRef = useRef<string | null>(activeAccountId);
  const prevSessionEpochRef = useRef(sessionEpoch);
  const contextAccountIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (
      !activeAccountId ||
      prevAccountIdRef.current !== activeAccountId ||
      contextAccountIdRef.current !== activeAccountId
    ) {
      return;
    }
    try {
      sessionStorage.setItem(storageKeyFor(activeAccountId), JSON.stringify(applied));
    } catch {
      /* almacenamiento no disponible */
    }
  }, [applied, activeAccountId]);

  const loadAccountContext = useCallback(async () => {
    const request = ++contextGenRef.current;
    const [screen, booking] = await Promise.all([
      getAccountView().catch(() => null),
      getBookingContext().catch(() => null),
    ]);
    if (request !== contextGenRef.current) return;
    contextAccountIdRef.current = screen?.account?.accountId ?? null;
    if (screen?.account) {
      setZone(screen.account.timeZone);
      setViewerRole(screen.viewerRole ?? null);
      const mods = screen.account.enabledSpecialtyModules ?? [];
      setPediatricsActive(
        mods.includes("pediatrics") || mods.includes("pediatric_dentistry"),
      );
    } else {
      setViewerRole(null);
      setPediatricsActive(false);
    }
    if (booking) {
      setBookingContext(booking);
      setZone(booking.timeZone);
      const hasProf = booking.professionals.some((p) => (p.accepted ?? p.provisional) !== null);
      const hasOffer = booking.offers.some(
        (o) => o.accepted?.status === "active" && o.accepted?.serviceStatus === "active",
      );
      setCanBook(hasProf && hasOffer);
    } else {
      setBookingContext(null);
      setCanBook(false);
    }
    setZoneReady(true);
    setReloadTick((n) => n + 1);
  }, []);

  useEffect(() => {
    const accountChanged =
      prevAccountIdRef.current !== activeAccountId ||
      prevSessionEpochRef.current !== sessionEpoch;
    if (accountChanged) {
      prevAccountIdRef.current = activeAccountId;
      prevSessionEpochRef.current = sessionEpoch;
      generation.current += 1;
      contextGenRef.current += 1;
      contextAccountIdRef.current = null;
      const nextStored = readStoredState(activeAccountId);
      setApplied(nextStored);
      setQueryInput(nextStored.q);
      setItems(null);
      itemsRef.current = null;
      setTotal(0);
      setError(null);
      setNotice(null);
      setPediatricsActive(false);
      setCanBook(false);
      setBookingContext(null);
      setBookingModal(null);
      setDetailAppointmentId(null);
      setRegisterModalOpen(false);
      setRegisterPrefillName("");
      setFilterOpen(false);
      setOpenRowMenuId(null);
      setZoneReady(false);
      setPhase("loading");
    }
    void loadAccountContext();
  }, [activeAccountId, sessionEpoch, loadAccountContext]);

  useEffect(() => {
    return () => {
      contextGenRef.current += 1;
    };
  }, []);

  /* Cerrar menús de filtro/fila con Escape o clic externo. */
  useEffect(() => {
    if (!filterOpen && openRowMenuId === null) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as HTMLElement | null;
      if (filterOpen && filterWrapRef.current && !filterWrapRef.current.contains(target)) {
        setFilterOpen(false);
      }
      if (openRowMenuId !== null && !target?.closest("[data-row-menu]")) {
        setOpenRowMenuId(null);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setFilterOpen(false);
        setOpenRowMenuId(null);
      }
    }
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [filterOpen, openRowMenuId]);

  /* Búsqueda reactiva al escribir (con debounce corto). */
  useEffect(() => {
    const trimmed = queryInput.trim();
    if (trimmed === applied.q) return;
    const timer = window.setTimeout(() => {
      setApplied((prev) => ({ ...prev, q: trimmed, page: 1 }));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [queryInput, applied.q]);

  const load = useCallback(async (state: DirectoryState, activeZone: string, withPediatrics: boolean) => {
    const request = ++generation.current;
    try {
      const todayCivil = civilToday(activeZone);
      const page = await listPatientsDirectory({
        ...(state.q ? { q: state.q } : {}),
        ...(state.filter === "inactive"
          ? { status: "inactive" }
          : state.filter === "all" || state.filter === "upcoming"
            ? { status: "active" }
            : {}),
        ...(state.filter === "incomplete" ? { completionStatus: "draft" } : {}),
        ...(state.filter === "upcoming" ? { upcomingOnly: true } : {}),
        ...(withPediatrics && state.ageStage !== "all" ? { ageStage: state.ageStage } : {}),
        todayCivil,
        timeZone: activeZone,
        page: state.page,
        shows: PAGE_SIZE,
      });
      if (request !== generation.current) return;
      itemsRef.current = page.items;
      setItems(page.items);
      setTotal(page.total);
      setPhase("ready");
      setError(null);
    } catch (loadError: unknown) {
      if (request !== generation.current) return;
      const code =
        typeof loadError === "object" && loadError !== null && "code" in loadError
          ? String((loadError as { code: string }).code)
          : "";
      if (code === "AUTHENTICATION_REQUIRED" || code === "PERMISSION_DENIED") {
        setPhase("no-session");
      } else {
        setPhase(itemsRef.current === null ? "error" : "ready");
        setError(errorMessage(loadError));
      }
    }
  }, []);

  useEffect(() => {
    if (!zoneReady) return;
    void load(applied, zone, pediatricsActive);
    return () => {
      generation.current += 1;
    };
  }, [load, applied, zone, pediatricsActive, zoneReady, reloadTick]);

  useEffect(() => {
    const offAccount = subscribeAccountChanges(() => {
      generation.current += 1;
      contextGenRef.current += 1;
      contextAccountIdRef.current = null;
      setItems(null);
      itemsRef.current = null;
      setTotal(0);
      setError(null);
      setNotice(null);
      setPediatricsActive(false);
      setCanBook(false);
      setBookingContext(null);
      setBookingModal(null);
      setDetailAppointmentId(null);
      setRegisterModalOpen(false);
      setRegisterPrefillName("");
      setFilterOpen(false);
      setOpenRowMenuId(null);
      setZoneReady(false);
      setPhase("loading");
      if (session === null) {
        const nextStored = readStoredState(activeAccountId);
        setApplied(nextStored);
        setQueryInput(nextStored.q);
        setZone("UTC");
        void loadAccountContext();
      }
    });
    return offAccount;
  }, [loadAccountContext, session, activeAccountId]);

  useEffect(() => {
    if (!zoneReady) return;
    const onChange = () => {
      void load(applied, zone, pediatricsActive);
    };
    const offSync = subscribeSyncUpdates(onChange);
    const offOutbox = subscribeOutboxChanges(onChange);
    return () => {
      offSync();
      offOutbox();
    };
  }, [load, applied, zone, pediatricsActive, zoneReady]);

  const today = civilToday(zone);
  const displayedRows = useMemo(
    () =>
      (items ?? [])
        .map((item) => ({ item, state: visibleOf(item.row) }))
        .filter(
          (entry): entry is { item: PatientDirectoryItem; state: NonNullable<typeof entry.state> } =>
            entry.state !== null,
        ),
    [items],
  );

  const clientAgeFilterActive = pediatricsActive && applied.ageStage !== "all";
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(applied.page, totalPages);
  const startIndex = (currentPage - 1) * PAGE_SIZE;

  useEffect(() => {
    if (phase === "ready" && applied.page > totalPages) {
      setApplied((prev) => ({ ...prev, page: totalPages }));
    }
  }, [phase, applied.page, totalPages]);

  /* Retorno de foco tras volver de la ficha. */
  useEffect(() => {
    if (items === null) return;
    try {
      const key = focusReturnKeyFor(activeAccountId);
      const returnId = sessionStorage.getItem(key);
      if (returnId) {
        sessionStorage.removeItem(key);
        linkRefs.current.get(returnId)?.focus();
      }
    } catch {
      /* almacenamiento no disponible */
    }
  }, [items, activeAccountId]);

  /* Abrir wizard (?registrar=1&nombre=) o aplicar filtro (?q=) desde enlaces directos. */
  useEffect(() => {
    if (phase !== "ready") return;
    const reg = searchParams.get("registrar") === "1";
    const qParam = searchParams.get("q");
    if (!reg && qParam === null) return;
    const next = new URLSearchParams(searchParams);
    if (reg) { setRegisterPrefillName(searchParams.get("nombre") ?? ""); setRegisterModalOpen(true); next.delete("registrar"); next.delete("nombre"); }
    if (qParam !== null) { setQueryInput(qParam); setApplied((prev) => ({ ...prev, q: qParam, page: 1 })); next.delete("q"); }
    setSearchParams(next, { replace: true });
  }, [phase, searchParams, setSearchParams]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setApplied((prev) => ({ ...prev, q: queryInput.trim(), page: 1 }));
  }

  function clearSearch() {
    setQueryInput("");
    setApplied((prev) => ({ ...prev, q: "", page: 1 }));
    window.requestAnimationFrame(() => searchInputRef.current?.focus());
  }

  function resetFilter() {
    setFilterOpen(false);
    setApplied((prev) => ({ ...prev, filter: "all", ageStage: "all", page: 1 }));
  }

  const pages = pagerChoices(currentPage, totalPages);

  if (phase === "loading") {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Cargando el directorio…</p>
      </div>
    );
  }

  if (phase === "no-session") {
    return (
      <div className="state-block" role="alert">
        <p>No hay una sesión lista en este equipo.</p>
        <p className="muted">Activa una cuenta para consultar pacientes y vuelve a intentarlo.</p>
        <button type="button" className="btn" onClick={() => void load(applied, zone, pediatricsActive)}>
          Reintentar
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="page-header">
        <h1 id="page-title" className="page-heading" tabIndex={-1}>
          Directorio
        </h1>
        <button
          type="button"
          className="btn btn--primary"
          data-onboarding-target="patients-new"
          onClick={() => setRegisterModalOpen(true)}
        >
          <Plus size={16} aria-hidden="true" />
          Registrar paciente
        </button>
      </div>

      {notice && (
        <div className="notice" role="status">
          <p>{notice}</p>
        </div>
      )}

      <section
        className="patient-directory"
        aria-label="Directorio de pacientes"
      >
        <form
          className="directory-tools"
          role="search"
          aria-label="Búsqueda de pacientes"
          data-onboarding-target="patients-search"
          onSubmit={submit}
        >
          <label className="directory-search" htmlFor="patient-search">
            <span>
              <MagnifyingGlass size={16} aria-hidden="true" />
              Buscar
            </span>
            <input
              id="patient-search"
              ref={searchInputRef}
              type="search"
              placeholder="Nombre, teléfono o documento"
              autoComplete="off"
              value={queryInput}
              onChange={(event) => setQueryInput(event.target.value)}
            />
          </label>

          <div className="toolbar">
            {pediatricsActive && (
              <label className="field-label" htmlFor="patient-age-stage-filter">
                <span className="sr-only">Etapa etaria</span>
                <Select
                  id="patient-age-stage-filter"
                  className="select"
                  value={applied.ageStage}
                  aria-label="Filtrar por etapa etaria"
                  onChange={(event) =>
                    setApplied((prev) => ({
                      ...prev,
                      ageStage: event.target.value as AgeStageFilter,
                      page: 1,
                    }))
                  }
                >
                  <option value="all">Todas las etapas</option>
                  {(
                    [
                      "neonate",
                      "infant",
                      "toddler",
                      "preschool",
                      "school",
                      "adolescent",
                      "adult",
                    ] as PediatricAgeStage[]
                  ).map((stage) => (
                    <option key={stage} value={stage}>
                      {PEDIATRIC_AGE_STAGE_LABELS[stage]}
                    </option>
                  ))}
                </Select>
              </label>
            )}
            <div className="directory-filter-wrap" ref={filterWrapRef}>
            <button
              type="button"
              className="btn"
              aria-haspopup="menu"
              aria-expanded={filterOpen}
              aria-label={`Filtros: ${FILTER_LABELS[applied.filter]}`}
              onClick={() => setFilterOpen((prev) => !prev)}
            >
              <Funnel size={16} aria-hidden="true" />
              {applied.filter === "all" ? "Filtros" : FILTER_LABELS[applied.filter]}
              <CaretDown size={14} aria-hidden="true" />
            </button>
            {filterOpen && (
              <div className="directory-menu" role="menu" aria-label="Filtrar pacientes">
                {(Object.entries(FILTER_LABELS) as [DirectoryFilter, string][]).map(
                  ([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      role="menuitemradio"
                      aria-checked={applied.filter === key}
                      className="btn btn--subtle directory-menu-option"
                      onClick={() => {
                        setFilterOpen(false);
                        setApplied((prev) => ({ ...prev, filter: key, page: 1 }));
                      }}
                    >
                      {label}
                    </button>
                  ),
                )}
              </div>
            )}
          </div>
          </div>
        </form>

        <div data-onboarding-target="patients-list">
        {error && (
          <p role="alert" className="form-error">
            No se pudo actualizar el directorio. {error}
          </p>
        )}

        {phase === "error" && items === null && (
          <div className="state-block" role="alert">
            <p>No se pudo leer el directorio local.</p>
            <p className="muted">{error}</p>
            <button type="button" className="btn" onClick={() => void load(applied, zone, pediatricsActive)}>
              Reintentar
            </button>
          </div>
        )}

        {phase === "ready" && items !== null && displayedRows.length === 0 && (
          <div className="empty">
            {applied.q ? (
              <>
                <strong>No encontramos pacientes</strong>
                <p className="muted">Prueba con otro nombre, teléfono o documento.</p>
                <button type="button" className="btn" onClick={clearSearch}>
                  Limpiar búsqueda
                </button>
              </>
            ) : applied.filter !== "all" || clientAgeFilterActive ? (
              <>
                <strong>No hay pacientes en esta vista</strong>
                <p className="muted">Consulta todas las fichas para ver el directorio.</p>
                <button type="button" className="btn" onClick={resetFilter}>
                  Ver todas
                </button>
              </>
            ) : (
              <>
                <strong>Aún no hay pacientes</strong>
                <p className="muted">Registra la primera ficha para empezar a agendar citas.</p>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => setRegisterModalOpen(true)}
                >
                  Registrar paciente
                </button>
              </>
            )}
          </div>
        )}

        {displayedRows.length > 0 && (
          <div
            className="table-wrap directory-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Resultados de pacientes"
          >
            <table className="directory-table">
              <caption className="sr-only">Pacientes de la consulta</caption>
              <thead>
                <tr>
                  <th scope="col" className="directory-identity">Paciente</th>
                  <th scope="col" className="directory-contact">
                    {pediatricsActive ? "Representante y contacto" : "Contacto"}
                  </th>
                  <th scope="col" className="directory-upcoming">Próxima cita</th>
                  <th scope="col" className="directory-history">Última atendida</th>
                  <th scope="col" className="directory-action">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {displayedRows.map(({ item, state }) => {
                  const name = formatPatientDisplayName(state.fullName);
                  const resp = item.responsible;
                  const responsiblePhone = resp?.phone
                    ? resp.phoneCode
                      ? `${resp.phoneCode} ${resp.phone}`
                      : resp.phone
                    : "";
                  const responsibleName = resp?.fullName ?? "";
                  const responsibleKind = resp
                    ? relationshipKindLabel[resp.relationshipKind] ?? resp.relationshipKind
                    : "";
                  const hasActiveResponsible = Boolean(resp);
                  const directPhone = formatPatientPhone(state);
                  const contact = directPhone || responsiblePhone || "";
                  const byResponsible = !directPhone && Boolean(responsiblePhone);
                  const next = item.nextUpcoming;
                  const last = item.latestCompleted;
                  const nextIsToday = next ? civilOfInstant(zone, next.startsAt) === today : false;
                  const stage = pediatricAgeStageOf(state.birthDate, today);
                  const exactAge = formatAdministrativeExactAge(state.birthDate, today);
                  const mrn = formatMedicalRecordNumber(state.medicalRecordNumber);
                  const isMinor = isMinorOnCivilDate(state.birthDate, today);
                  const missingGuardian = pediatricsActive && isMinor && !hasActiveResponsible;

                  const nextCell = next ? (
                    <button
                      type="button"
                      className="directory-next-btn"
                      onClick={() => setDetailAppointmentId(next.appointmentId)}
                    >
                      <span className="od-field">
                        <time
                          className={`tabular directory-next${nextIsToday ? " is-today" : ""}`}
                          dateTime={next.startsAt}
                        >
                          {nextIsToday ? "Hoy" : formatShortDate(zone, next.startsAt)},{" "}
                          {formatTime(zone, next.startsAt)}
                        </time>
                        <span className="small quiet-text">{next.serviceName}</span>
                      </span>
                    </button>
                  ) : (
                    <span className="small quiet-text">Sin cita próxima</span>
                  );

                  return (
                    <tr key={state.patientId}>
                      <th scope="row" className="directory-identity">
                        <Link
                          className="patient-link"
                          to={`/paciente/${state.patientId}`}
                          ref={(element) => {
                            if (element) linkRefs.current.set(state.patientId, element);
                            else linkRefs.current.delete(state.patientId);
                          }}
                          onClick={() => {
                            try {
                              sessionStorage.setItem(focusReturnKeyFor(activeAccountId), state.patientId);
                            } catch {
                              /* almacenamiento no disponible */
                            }
                          }}
                        >
                          <span
                            className={`avatar avatar--tone-${avatarToneFor(state.patientId)}`}
                            aria-hidden="true"
                          >
                            {initialsFor(name)}
                          </span>
                          <span className="table-name">{name}</span>
                        </Link>
                        {pediatricsActive && (
                          <div className="profile-badges">
                            <span className="small muted tabular">{exactAge}</span>
                            <span className="badge" data-tone="neutral">
                              {PEDIATRIC_AGE_STAGE_LABELS[stage]}
                            </span>
                            <span
                              className="badge tabular"
                              data-tone={mrn.pending ? "amber" : "neutral"}
                            >
                              {mrn.text}
                            </span>
                          </div>
                        )}
                        <div className="directory-compact-contact small muted tabular">
                          {pediatricsActive && hasActiveResponsible ? (
                            <>
                              {responsibleName} ({responsibleKind})
                              {responsiblePhone ? ` · ${responsiblePhone}` : ""}
                            </>
                          ) : missingGuardian ? (
                            <span className="badge" data-tone="amber">
                              Sin representante
                            </span>
                          ) : (
                            <>
                              {contact || "Sin contacto"}
                              {byResponsible ? " · Por responsable" : ""}
                            </>
                          )}
                        </div>
                        <div className="directory-compact-appointment">{nextCell}</div>
                      </th>
                      <td className="directory-contact">
                        <span className="od-field">
                          {pediatricsActive && hasActiveResponsible ? (
                            <>
                              <span>
                                {responsibleName} ({responsibleKind})
                              </span>
                              <span className="small quiet-text tabular">
                                {responsiblePhone || directPhone || "Sin teléfono"}
                              </span>
                            </>
                          ) : missingGuardian ? (
                            <>
                              <span className="badge" data-tone="amber">
                                Sin representante
                              </span>
                              {directPhone && (
                                <span className="small quiet-text tabular">{directPhone}</span>
                              )}
                            </>
                          ) : (
                            <>
                              {contact ? (
                                <span className="tabular">{contact}</span>
                              ) : (
                                <span className="small quiet-text">Sin contacto</span>
                              )}
                              {byResponsible && (
                                <span className="small quiet-text">Por responsable</span>
                              )}
                            </>
                          )}
                        </span>
                      </td>
                      <td className="directory-upcoming">{nextCell}</td>
                      <td className="directory-history">
                        {last ? (
                          <time className="small tabular muted" dateTime={last.startsAt}>
                            {formatShortDate(zone, last.startsAt)}
                          </time>
                        ) : (
                          <span className="small quiet-text">Sin visitas</span>
                        )}
                      </td>
                      <td className="directory-action">
                        <div className="directory-filter-wrap" data-row-menu>
                          <button
                            type="button"
                            className="btn btn--subtle directory-more"
                            aria-label={`Acciones para ${name}`}
                            aria-haspopup="menu"
                            aria-expanded={openRowMenuId === state.patientId}
                            onClick={() =>
                              setOpenRowMenuId((prev) =>
                                prev === state.patientId ? null : state.patientId,
                              )
                            }
                          >
                            <DotsThree size={18} aria-hidden="true" />
                          </button>
                          {openRowMenuId === state.patientId && (
                            <div className="directory-menu" role="menu" aria-label={`Acciones para ${name}`}>
                              <button
                                type="button"
                                role="menuitem"
                                className="btn btn--subtle directory-menu-option"
                                onClick={() => {
                                  setOpenRowMenuId(null);
                                  try {
                                    sessionStorage.setItem(focusReturnKeyFor(activeAccountId), state.patientId);
                                  } catch {
                                    /* almacenamiento no disponible */
                                  }
                                  navigate(`/paciente/${state.patientId}`);
                                }}
                              >
                                Abrir ficha
                              </button>
                              {canBook && state.status === "active" && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="btn btn--subtle directory-menu-option"
                                  onClick={() => {
                                    setOpenRowMenuId(null);
                                    setBookingModal({ patientId: state.patientId });
                                  }}
                                >
                                  Agendar cita
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <footer className="directory-footer">
          <p className="small quiet-text" role="status">
            {patientResultLabel(displayedRows.length, total, startIndex)}
          </p>
          {totalPages > 1 && (
            <nav className="directory-pager" aria-label="Páginas de pacientes">
              <button
                type="button"
                className="btn btn--subtle small-button"
                aria-label="Página anterior"
                disabled={currentPage <= 1}
                onClick={() => setApplied((prev) => ({ ...prev, page: currentPage - 1 }))}
              >
                <CaretLeft size={14} aria-hidden="true" />
              </button>
              {pages.map((item, idx) =>
                item === "gap" ? (
                  <span key={`gap-${idx}`} className="pager-gap" aria-hidden="true">
                    …
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    className="btn btn--subtle small-button pager-page"
                    aria-label={`Página ${item}`}
                    aria-current={item === currentPage ? "page" : undefined}
                    onClick={() => setApplied((prev) => ({ ...prev, page: item }))}
                  >
                    {item}
                  </button>
                ),
              )}
              <button
                type="button"
                className="btn btn--subtle small-button"
                aria-label="Página siguiente"
                disabled={currentPage >= totalPages}
                onClick={() => setApplied((prev) => ({ ...prev, page: currentPage + 1 }))}
              >
                <CaretRight size={14} aria-hidden="true" />
              </button>
            </nav>
          )}
        </footer>
        </div>
      </section>

      <PatientRegistrationWizardModal
        key={`${activeAccountId ?? "none"}:${sessionEpoch}`}
        open={registerModalOpen}
        zone={zone}
        pediatricsActive={pediatricsActive}
        canBook={canBook}
        initialFullName={registerPrefillName}
        onClose={() => {
          setRegisterModalOpen(false);
          setRegisterPrefillName("");
        }}
        onRegistered={(patientId) => {
          setRegisterModalOpen(false);
          setRegisterPrefillName("");
          navigate(`/paciente/${patientId}`);
        }}
        onRegisteredAndBook={(patientId) => {
          setRegisterModalOpen(false);
          setRegisterPrefillName("");
          setBookingModal({ patientId });
        }}
      />

      <AppointmentModalsHost
        zone={zone}
        context={bookingContext}
        showProfessional={showsProfessionalColumn(
          viewerRole,
          (bookingContext?.professionals ?? []).filter(
            (p) => (p.accepted ?? p.provisional) !== null,
          ).length,
        )}
        bookingRequest={bookingModal}
        detailAppointmentId={detailAppointmentId}
        onCloseBooking={() => setBookingModal(null)}
        onCloseDetail={() => setDetailAppointmentId(null)}
        onOpenBooking={(req) => setBookingModal(req)}
        onMutated={(msg) => {
          if (msg) setNotice(msg);
          setReloadTick((n) => n + 1);
        }}
      />
    </>
  );
}

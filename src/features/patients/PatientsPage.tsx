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
  listAppointments,
  type AppointmentState,
} from "../../shared/api/appointments";
import {
  listPatientContacts,
  listPatients,
  visibleOf,
  type EntityRow,
  type ProfileState,
} from "../../shared/api/patients";
import { avatarToneFor, initialsFor } from "../../app/navigation";
import { formatPatientDisplayName, safeFormatDateTime } from "../../shared/ui/format";
import {
  civilOfInstant,
  civilToday,
  dayRange,
  errorMessage,
  formatTime,
} from "../appointments/presentation";
import Select from "../../components/primitives/Select";
import {
  formatAdministrativeExactAge,
  formatMedicalRecordNumber,
  formatPatientPhone,
  pagerChoices,
  partitionPatientAppointments,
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

interface RowEnrichment {
  responsiblePhone: string;
  responsibleName: string;
  responsibleKind: string;
  hasActiveResponsible: boolean;
  nextUpcoming: AppointmentState | null;
  latestCompleted: AppointmentState | null;
}

const FILTER_LABELS: Record<DirectoryFilter, string> = {
  all: "Todas",
  upcoming: "Con cita próxima",
  incomplete: "Por completar",
  inactive: "Inactivos",
};

const INITIAL: DirectoryState = { q: "", filter: "all", ageStage: "all", page: 1 };

function readStoredState(): DirectoryState {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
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
  const [searchParams, setSearchParams] = useSearchParams();
  const [registerModalOpen, setRegisterModalOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>("loading");
  const [zone, setZone] = useState("UTC");
  const [pediatricsActive, setPediatricsActive] = useState(false);
  const [canBook, setCanBook] = useState(false);
  const [applied, setApplied] = useState<DirectoryState>(readStoredState);
  const [queryInput, setQueryInput] = useState<string>(() => readStoredState().q);
  const [rows, setRows] = useState<EntityRow<ProfileState>[] | null>(null);
  const [total, setTotal] = useState(0);
  const [enrichment, setEnrichment] = useState<Map<string, RowEnrichment>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [openRowMenuId, setOpenRowMenuId] = useState<string | null>(null);
  const [notice] = useState<string | null>(() => {
    const message = sessionStorage.getItem(MESSAGE_KEY);
    if (message) sessionStorage.removeItem(MESSAGE_KEY);
    return message;
  });

  const generation = useRef(0);
  const enrichGeneration = useRef(0);
  const rowsRef = useRef<EntityRow<ProfileState>[] | null>(null);
  const linkRefs = useRef(new Map<string, HTMLAnchorElement>());
  const filterWrapRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(applied));
  }, [applied]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getAccountView().catch(() => null),
      getBookingContext().catch(() => null),
    ]).then(([screen, booking]) => {
      if (cancelled) return;
      if (screen?.account) {
        setZone(screen.account.timeZone);
        const mods = screen.account.enabledSpecialtyModules ?? [];
        setPediatricsActive(
          mods.includes("pediatrics") || mods.includes("pediatric_dentistry"),
        );
      }
      if (booking) {
        setZone(booking.timeZone);
        const hasProf = booking.professionals.some((p) => (p.accepted ?? p.provisional) !== null);
        const hasOffer = booking.offers.some(
          (o) => o.accepted?.status === "active" && o.accepted?.serviceStatus === "active",
        );
        setCanBook(hasProf && hasOffer);
      }
    });
    return () => {
      cancelled = true;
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

  const clientAgeFilterActive = pediatricsActive && applied.ageStage !== "all";

  const load = useCallback(async (state: DirectoryState, fetchAllForAge: boolean) => {
    const request = ++generation.current;
    try {
      const baseParams = {
        ...(state.q ? { q: state.q } : {}),
        ...(state.filter === "inactive"
          ? { status: "inactive" }
          : state.filter === "all" || state.filter === "upcoming"
            ? { status: "active" }
            : {}),
        ...(state.filter === "incomplete" ? { completionStatus: "draft" } : {}),
      };
      const firstPage = await listPatients({
        page: fetchAllForAge ? 1 : state.page,
        shows: fetchAllForAge ? 500 : PAGE_SIZE,
        ...baseParams,
      });
      if (request !== generation.current) return;
      let combinedItems = firstPage.items;
      if (fetchAllForAge && firstPage.total > combinedItems.length) {
        let nextPage = 2;
        while (combinedItems.length < firstPage.total && nextPage <= 20) {
          const extra = await listPatients({
            page: nextPage,
            shows: 500,
            ...baseParams,
          });
          if (request !== generation.current) return;
          if (extra.items.length === 0) break;
          combinedItems = combinedItems.concat(extra.items);
          nextPage += 1;
        }
      }
      rowsRef.current = combinedItems;
      setRows(combinedItems);
      setTotal(firstPage.total);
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
        setPhase(rowsRef.current === null ? "error" : "ready");
        setError(errorMessage(loadError));
      }
    }
  }, []);

  useEffect(() => {
    void load(applied, clientAgeFilterActive);
  }, [load, applied, clientAgeFilterActive]);

  const today = civilToday(zone);
  const allVisibleRows = useMemo(
    () =>
      (rows ?? [])
        .map((row) => ({ row, state: visibleOf(row) }))
        .filter(
          (item): item is { row: EntityRow<ProfileState>; state: ProfileState } =>
            item.state !== null,
        ),
    [rows],
  );

  const stageFilteredRows = useMemo(() => {
    if (!clientAgeFilterActive) return allVisibleRows;
    return allVisibleRows.filter(
      ({ state }) => pediatricAgeStageOf(state.birthDate, today) === applied.ageStage,
    );
  }, [allVisibleRows, clientAgeFilterActive, applied.ageStage, today]);

  const effectiveTotal = clientAgeFilterActive ? stageFilteredRows.length : total;
  const totalPages = Math.max(1, Math.ceil(effectiveTotal / PAGE_SIZE));
  const currentPage = Math.min(applied.page, totalPages);
  const startIndex = (currentPage - 1) * PAGE_SIZE;

  const visibleRows = useMemo(() => {
    if (!clientAgeFilterActive) return allVisibleRows;
    return stageFilteredRows.slice(startIndex, startIndex + PAGE_SIZE);
  }, [clientAgeFilterActive, allVisibleRows, stageFilteredRows, startIndex]);

  /* Enriquecer solo las filas visibles de la página con responsable y próxima/última cita. */
  useEffect(() => {
    if (visibleRows.length === 0) {
      setEnrichment(new Map());
      return;
    }
    const request = ++enrichGeneration.current;
    const today = civilToday(zone);
    const todayRange = dayRange(zone, today);
    const futureUntil = new Date(Date.parse(todayRange.until) + 180 * 86_400_000).toISOString();
    const pastFrom = new Date(Date.parse(todayRange.from) - 180 * 86_400_000).toISOString();

    void Promise.all(
      visibleRows.map(async ({ state }) => {
        const direct = formatPatientPhone(state);
        const shouldFetchContacts = !direct || pediatricsActive;
        const [guardianInfo, apptRows] = await Promise.all([
          !shouldFetchContacts
            ? Promise.resolve({
                responsiblePhone: "",
                responsibleName: "",
                responsibleKind: "",
                hasActiveResponsible: false,
              })
            : listPatientContacts({ patientId: state.patientId, status: "active" })
                .then((rels) => {
                  const first = rels
                    .map((r) => visibleOf(r))
                    .find((v) => v?.relationship.isResponsibleContact);
                  if (!first) {
                    return {
                      responsiblePhone: "",
                      responsibleName: "",
                      responsibleKind: "",
                      hasActiveResponsible: false,
                    };
                  }
                  const phone = first.contactPhone
                    ? first.contactPhoneCode
                      ? `${first.contactPhoneCode} ${first.contactPhone}`
                      : first.contactPhone
                    : "";
                  const kind =
                    relationshipKindLabel[first.relationship.relationshipKind] ??
                    first.relationship.relationshipKind;
                  return {
                    responsiblePhone: phone,
                    responsibleName: first.contactFullName,
                    responsibleKind: kind,
                    hasActiveResponsible: true,
                  };
                })
                .catch(() => ({
                  responsiblePhone: "",
                  responsibleName: "",
                  responsibleKind: "",
                  hasActiveResponsible: false,
                })),
          listAppointments({
            patientId: state.patientId,
            from: pastFrom,
            until: futureUntil,
            page: 1,
            shows: 40,
          })
            .then((res) => res.items)
            .catch(() => []),
        ]);
        const partitioned = partitionPatientAppointments(apptRows, zone, today);
        return [
          state.patientId,
          {
            ...guardianInfo,
            nextUpcoming: partitioned.nextUpcoming,
            latestCompleted: partitioned.latestCompleted,
          },
        ] as const;
      }),
    ).then((entries) => {
      if (request !== enrichGeneration.current) return;
      setEnrichment(new Map(entries));
    });
  }, [visibleRows, zone, pediatricsActive]);

  /* Retorno de foco tras volver de la ficha. */
  useEffect(() => {
    if (rows === null) return;
    const returnId = sessionStorage.getItem(FOCUS_RETURN_KEY);
    if (returnId) {
      sessionStorage.removeItem(FOCUS_RETURN_KEY);
      linkRefs.current.get(returnId)?.focus();
    }
  }, [rows]);

  /* Abrir wizard al llegar desde un enlace directo con ?registrar=1. */
  useEffect(() => {
    if (phase === "ready" && searchParams.get("registrar") === "1") {
      setRegisterModalOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete("registrar");
      setSearchParams(next, { replace: true });
    }
  }, [phase, searchParams, setSearchParams]);

  const displayedRows = useMemo(() => {
    if (applied.filter === "upcoming") {
      return visibleRows.filter(({ state }) => Boolean(enrichment.get(state.patientId)?.nextUpcoming));
    }
    return visibleRows;
  }, [visibleRows, applied.filter, enrichment]);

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
        <button type="button" className="btn" onClick={() => void load(applied, clientAgeFilterActive)}>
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

        {phase === "error" && rows === null && (
          <div className="state-block" role="alert">
            <p>No se pudo leer el directorio local.</p>
            <p className="muted">{error}</p>
            <button type="button" className="btn" onClick={() => void load(applied, clientAgeFilterActive)}>
              Reintentar
            </button>
          </div>
        )}

        {phase === "ready" && rows !== null && displayedRows.length === 0 && (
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
                {displayedRows.map(({ state }) => {
                  const name = formatPatientDisplayName(state.fullName);
                  const info = enrichment.get(state.patientId);
                  const directPhone = formatPatientPhone(state);
                  const contact = directPhone || info?.responsiblePhone || "";
                  const byResponsible = !directPhone && Boolean(info?.responsiblePhone);
                  const next = info?.nextUpcoming ?? null;
                  const last = info?.latestCompleted ?? null;
                  const nextIsToday = next ? civilOfInstant(zone, next.startsAt) === today : false;
                  const stage = pediatricAgeStageOf(state.birthDate, today);
                  const exactAge = formatAdministrativeExactAge(state.birthDate, today);
                  const mrn = formatMedicalRecordNumber(state.medicalRecordNumber);
                  const isMinor = isMinorOnCivilDate(state.birthDate, today);
                  const missingGuardian =
                    pediatricsActive && isMinor && info !== undefined && !info.hasActiveResponsible;

                  const nextCell = next ? (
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
                          onClick={() => sessionStorage.setItem(FOCUS_RETURN_KEY, state.patientId)}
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
                          {pediatricsActive && info?.hasActiveResponsible ? (
                            <>
                              {info.responsibleName} ({info.responsibleKind})
                              {info.responsiblePhone ? ` · ${info.responsiblePhone}` : ""}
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
                          {pediatricsActive && info?.hasActiveResponsible ? (
                            <>
                              <span>
                                {info.responsibleName} ({info.responsibleKind})
                              </span>
                              <span className="small quiet-text tabular">
                                {info.responsiblePhone || directPhone || "Sin teléfono"}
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
                                  sessionStorage.setItem(FOCUS_RETURN_KEY, state.patientId);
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
                                    navigate(`/cita/nueva?paciente=${state.patientId}`);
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
            {patientResultLabel(displayedRows.length, effectiveTotal, startIndex)}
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
        open={registerModalOpen}
        zone={zone}
        pediatricsActive={pediatricsActive}
        onClose={() => setRegisterModalOpen(false)}
        onRegistered={(patientId) => {
          setRegisterModalOpen(false);
          navigate(`/paciente/${patientId}`);
        }}
      />
    </>
  );
}

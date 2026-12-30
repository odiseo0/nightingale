import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  CaretLeft,
  CaretRight,
  CircleNotch,
  PencilSimple,
  Phone,
  Plus,
} from "@phosphor-icons/react";
import { getAccountView } from "../../shared/api/account";
import { useOptionalSessionAccess } from "../../app/SessionAccessContext";
import {
  getBookingContext,
  listAppointments,
  type AppointmentState,
  type BookingContext,
  type EntityRow as AppointmentRow,
} from "../../shared/api/appointments";
import { getBillingAccess, type BillingAccessView } from "../../shared/api/billing";
import { getClinicalAccess } from "../../shared/api/clinical";
import {
  subscribeOutboxChanges,
  subscribeSyncUpdates,
} from "../../shared/api/sync-events";
import ChargesTab from "../billing/ChargesTab";
import AppointmentModalsHost, {
  type BookingModalRequest,
} from "../appointments/AppointmentModalsHost";
import {
  ClinicalSafetyStrip,
  type PatientRecordTransitionState,
} from "../clinical/ClinicalSafetyStrip";
import {
  usePatientClinicalStrip,
  type ClinicalAccessSnapshot,
} from "../clinical/usePatientClinicalStrip";
import {
  getPatient,
  listPatientContacts,
  listPatientIdentifiers,
  visibleOf,
  type EntityRow,
  type IdentifierState,
  type ProfileState,
  type RelationshipView,
} from "../../shared/api/patients";
import { formatPatientDisplayName } from "../../shared/ui/format";
import { isMinorOnCivilDate } from "./presentation";
import { PatientRecordHeader } from "./PatientRecordHeader";
import {
  civilOfInstant,
  civilToday,
  dayRange,
  errorMessage,
  formatDateFull,
  formatTime,
  formatTimeEnd,
  showsProfessionalColumn,
  statusLabel,
} from "../appointments/presentation";
import { badgeToneForAppointment } from "../appointments/schedule-view";
import {
  formatAdministrativeExactAge,
  formatMedicalRecordNumber,
  formatPatientPhone,
  pagerChoices,
  partitionPatientAppointments,
  PEDIATRIC_AGE_STAGE_LABELS,
  pediatricAgeStageOf,
} from "./directory-helpers";
import { documentTypeLabel, relationshipKindLabel } from "./presentation";
import { safeFormatDateTime, safeTimeZone } from "../../shared/ui/format";

function formatValidity(zone: string, from: string, until: string | null): string {
  const safeZone = safeTimeZone(zone);
  const dateOf = (iso: string) =>
    safeFormatDateTime(iso, "es", {
      timeZone: safeZone,
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  return until ? `${dateOf(from)} – ${dateOf(until)}` : `desde ${dateOf(from)}`;
}

function formatShortDate(zone: string, iso: string): string {
  return safeFormatDateTime(iso, "es", {
    timeZone: safeTimeZone(zone),
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatBirthDate(birthDate: string | null): string {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return "No registrada";
  const [y, m, d] = birthDate.split("-");
  return `${d}/${m}/${y}`;
}

type LoadState = "loading" | "ready" | "error";

function hasClinicalReadAccess(
  clinical: ClinicalAccessSnapshot | null | undefined,
): boolean {
  if (!clinical) return false;
  const hasAnyDocRead =
    clinical.clinicalDocumentPermissions?.clinicalDocumentsRead === "granted";
  return (
    Object.values(clinical.clinicalPermissions).some((level) => level !== "none") ||
    hasAnyDocRead
  );
}

/** S06 · Resumen administrativo del paciente (Open Design + consultas locales reales). */
export default function PatientRecordPage() {
  const { patientId } = useParams<{ patientId: string }>();
  const sessionAccess = useOptionalSessionAccess();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const wantsAdminView = searchParams.get("vista") === "datos";
  const navigate = useNavigate();
  const rawTransition = location.state as PatientRecordTransitionState | null;
  const transition = rawTransition?.patientId === patientId ? rawTransition : null;
  const sessionReady = Boolean(sessionAccess && !sessionAccess.loading);
  const initialSessionAccount = sessionReady ? sessionAccess?.accountScreen?.account : null;
  const initialSessionMods = initialSessionAccount?.enabledSpecialtyModules ?? [];
  const [zone, setZone] = useState(initialSessionAccount?.timeZone ?? "UTC");
  const [viewerRole, setViewerRole] = useState<"owner" | "assistant" | null>(
    sessionReady ? (sessionAccess?.accountScreen?.viewerRole ?? null) : null,
  );
  const [pediatricsActive, setPediatricsActive] = useState(
    initialSessionMods.includes("pediatrics") ||
      initialSessionMods.includes("pediatric_dentistry"),
  );
  const [bookingContext, setBookingContext] = useState<BookingContext | null>(null);
  const [canBook, setCanBook] = useState(false);
  const [canReadClinical, setCanReadClinical] = useState(() =>
    sessionReady ? hasClinicalReadAccess(sessionAccess?.clinicalAccess) : false,
  );
  const [billingAccess, setBillingAccess] = useState<BillingAccessView | null>(
    sessionReady ? (sessionAccess?.billingAccess ?? null) : null,
  );
  const [clinicalAccess, setClinicalAccess] = useState<ClinicalAccessSnapshot | null>(
    sessionReady ? (sessionAccess?.clinicalAccess ?? null) : null,
  );
  const [clinicalAccessChecked, setClinicalAccessChecked] = useState(sessionReady);
  const [profile, setProfile] = useState<EntityRow<ProfileState> | null>(null);
  const [profileState, setProfileState] = useState<LoadState>("loading");
  const [profileError, setProfileError] = useState<string | null>(null);
  const [identifiers, setIdentifiers] = useState<EntityRow<IdentifierState>[] | null>(null);
  const [identifiersState, setIdentifiersState] = useState<LoadState>("loading");
  const [contacts, setContacts] = useState<EntityRow<RelationshipView>[] | null>(null);
  const [contactsState, setContactsState] = useState<LoadState>("loading");
  const [upcomingRows, setUpcomingRows] = useState<AppointmentRow<AppointmentState>[]>([]);
  const [historyRows, setHistoryRows] = useState<AppointmentRow<AppointmentState>[]>([]);
  const [appointmentsState, setAppointmentsState] = useState<LoadState>("loading");
  const [appointmentsReloadTick, setAppointmentsReloadTick] = useState(0);
  const [historyPage, setHistoryPage] = useState(1);
  const [bookingModal, setBookingModal] = useState<BookingModalRequest | null>(null);
  const [detailAppointmentId, setDetailAppointmentId] = useState<string | null>(null);
  const [visitNotice, setVisitNotice] = useState<string | null>(null);

  const HISTORY_SIZE = 5;

  const shouldLoadAdminData =
    Boolean(patientId) && (wantsAdminView || (clinicalAccessChecked && !canReadClinical));

  useEffect(() => {
    if (!sessionReady || !sessionAccess) return;
    const screen = sessionAccess.accountScreen;
    if (screen?.account) {
      setZone(screen.account.timeZone);
      const mods = screen.account.enabledSpecialtyModules ?? [];
      setPediatricsActive(
        mods.includes("pediatrics") || mods.includes("pediatric_dentistry"),
      );
    }
    setViewerRole(screen?.viewerRole ?? null);
    setBillingAccess(sessionAccess.billingAccess);
    setClinicalAccess(sessionAccess.clinicalAccess);
    setCanReadClinical(hasClinicalReadAccess(sessionAccess.clinicalAccess));
    setClinicalAccessChecked(true);
  }, [
    sessionReady,
    sessionAccess?.accountScreen,
    sessionAccess?.billingAccess,
    sessionAccess?.clinicalAccess,
  ]);

  useEffect(() => {
    let cancelled = false;
    const needFallbackAccess = !sessionReady;
    Promise.all([
      needFallbackAccess ? getAccountView().catch(() => null) : Promise.resolve(null),
      getBookingContext().catch(() => null),
      needFallbackAccess ? getClinicalAccess().catch(() => null) : Promise.resolve(null),
      needFallbackAccess ? getBillingAccess().catch(() => null) : Promise.resolve(null),
    ]).then(([screen, booking, clinical, billing]) => {
      if (cancelled) return;
      if (needFallbackAccess) {
        setBillingAccess(billing);
        if (screen?.account) {
          setZone(screen.account.timeZone);
          setViewerRole(screen.viewerRole ?? null);
          const mods = screen.account.enabledSpecialtyModules ?? [];
          setPediatricsActive(
            mods.includes("pediatrics") || mods.includes("pediatric_dentistry"),
          );
        }
        if (clinical) {
          setClinicalAccess(clinical);
          setCanReadClinical(hasClinicalReadAccess(clinical));
        }
        setClinicalAccessChecked(true);
      }
      if (booking) {
        setBookingContext(booking);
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
  }, [sessionReady]);

  useEffect(() => {
    if (patientId && clinicalAccessChecked && canReadClinical && !wantsAdminView) {
      navigate(`/paciente/${patientId}/clinica`, { replace: true });
    }
  }, [patientId, clinicalAccessChecked, canReadClinical, wantsAdminView, navigate]);

  useEffect(() => {
    if (!patientId || !shouldLoadAdminData) return;
    let cancelled = false;
    setProfileState("loading");
    getPatient(patientId)
      .then((row) => {
        if (!cancelled) {
          setProfile(row);
          setProfileState("ready");
        }
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setProfileState("error");
          setProfileError(errorMessage(loadError));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [patientId, shouldLoadAdminData]);

  useEffect(() => {
    if (!patientId || !shouldLoadAdminData) return;
    let cancelled = false;
    setIdentifiersState("loading");
    setContactsState("loading");
    listPatientIdentifiers(patientId)
      .then((rows) => {
        if (!cancelled) {
          setIdentifiers(rows);
          setIdentifiersState("ready");
        }
      })
      .catch(() => {
        if (!cancelled) setIdentifiersState("error");
      });
    listPatientContacts({ patientId })
      .then((rows) => {
        if (!cancelled) {
          setContacts(rows);
          setContactsState("ready");
        }
      })
      .catch(() => {
        if (!cancelled) setContactsState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [patientId, shouldLoadAdminData]);

  useEffect(() => {
    if (!patientId || !shouldLoadAdminData) return;
    let cancelled = false;
    setAppointmentsState("loading");
    const today = civilToday(zone);
    const todayRange = dayRange(zone, today);
    const futureUntil = new Date(Date.parse(todayRange.until) + 180 * 86_400_000).toISOString();
    const pastFrom = new Date(Date.parse(todayRange.from) - 365 * 86_400_000).toISOString();

    Promise.all([
      listAppointments({ patientId, from: todayRange.from, until: futureUntil, page: 1, shows: 50 }),
      listAppointments({ patientId, from: pastFrom, until: todayRange.from, page: 1, shows: 100 }),
    ])
      .then(([futurePage, pastPage]) => {
        if (cancelled) return;
        setUpcomingRows(futurePage.items);
        setHistoryRows(pastPage.items);
        setAppointmentsState("ready");
      })
      .catch(() => {
        if (!cancelled) setAppointmentsState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [patientId, zone, shouldLoadAdminData, appointmentsReloadTick]);

  const bumpAppointmentsReload = useCallback(() => {
    setAppointmentsReloadTick((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!shouldLoadAdminData) return;
    const offSync = subscribeSyncUpdates(bumpAppointmentsReload);
    const offOutbox = subscribeOutboxChanges(bumpAppointmentsReload);
    return () => {
      offSync();
      offOutbox();
    };
  }, [shouldLoadAdminData, bumpAppointmentsReload]);

  useEffect(() => {
    setProfile(null);
    setProfileError(null);
    setIdentifiers(null);
    setContacts(null);
    setUpcomingRows([]);
    setHistoryRows([]);
    setHistoryPage(1);
    setBookingModal(null);
    setDetailAppointmentId(null);
    setVisitNotice(null);
  }, [patientId]);

  const state = profile ? visibleOf(profile) : null;
  const activeContacts = (contacts ?? [])
    .map((row) => visibleOf(row))
    .filter((rel): rel is RelationshipView => rel !== null && rel.relationship.status === "active");
  const responsibleRel = activeContacts.find((rel) => rel.relationship.isResponsibleContact) ?? null;
  const legalGuardianSummary = responsibleRel
    ? `${responsibleRel.contactFullName} (${relationshipKindLabel[responsibleRel.relationship.relationshipKind] ?? responsibleRel.relationship.relationshipKind})`
    : null;
  const clinicalStrip = usePatientClinicalStrip({
    patientId,
    enabled: shouldLoadAdminData && canReadClinical,
    clinicalAccess,
    pediatricsActive,
    birthDate: state?.birthDate ?? null,
    legalGuardianSummary,
    contactsReady: contactsState === "ready",
    zone,
    initialData: transition?.clinicalStrip ?? null,
  });

  if (!patientId) {
    return (
      <div className="state-block" role="alert">
        <p>El identificador del paciente no es válido.</p>
        <Link className="btn" to="/pacientes">
          Volver al directorio
        </Link>
      </div>
    );
  }

  if (!wantsAdminView && (!clinicalAccessChecked || canReadClinical)) {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Cargando la ficha…</p>
      </div>
    );
  }

  function openVisitDetail(visit: AppointmentState) {
    setDetailAppointmentId(visit.appointmentId);
  }

  const activeProfessionalsCount = (bookingContext?.professionals ?? []).filter(
    (p) => (p.accepted ?? p.provisional) !== null,
  ).length;
  const showProfessional = showsProfessionalColumn(viewerRole, activeProfessionalsCount);

  const patientName = formatPatientDisplayName(state?.fullName);
  const today = civilToday(zone);

  const upcomingPart = partitionPatientAppointments(upcomingRows, zone, today);
  const historyPart = partitionPatientAppointments([...upcomingRows, ...historyRows], zone, today);
  const nextVisit = upcomingPart.nextUpcoming;
  const followingVisits = upcomingPart.followingUpcoming;
  const historyVisits = historyPart.history;

  const totalHistoryPages = Math.max(1, Math.ceil(historyVisits.length / HISTORY_SIZE));
  const currentHistoryPage = Math.min(historyPage, totalHistoryPages);
  const historyStart = (currentHistoryPage - 1) * HISTORY_SIZE;
  const visibleHistory = historyVisits.slice(historyStart, historyStart + HISTORY_SIZE);
  const historyPages = pagerChoices(currentHistoryPage, totalHistoryPages);

  const validDocs = (identifiers ?? [])
    .map((row) => visibleOf(row))
    .filter((doc): doc is IdentifierState => doc !== null && doc.verificationStatus !== "invalidated");
  const directPhone = state ? formatPatientPhone(state) : "";
  const mrnInfo = state ? formatMedicalRecordNumber(state.medicalRecordNumber) : null;
  const ageStage = pediatricAgeStageOf(state?.birthDate, today);
  const exactAge = formatAdministrativeExactAge(state?.birthDate, today);

  function renderVisitRow(visit: AppointmentState) {
    const tone = badgeToneForAppointment(visit.status, false);
    const label = `Abrir detalle de la cita del ${formatShortDate(zone, visit.startsAt)} a las ${formatTime(zone, visit.startsAt)}`;
    return (
      <li key={visit.appointmentId}>
        <div className="entry">
          <strong>{visit.serviceName}</strong>
          <time className="small quiet-text tabular" dateTime={visit.startsAt}>
            {formatShortDate(zone, visit.startsAt)} · {formatTime(zone, visit.startsAt)} –{" "}
            {formatTimeEnd(zone, visit.endsAt)}
          </time>
        </div>
        <div className="profile-visit-actions">
          <span className="badge" data-tone={tone}>
            {statusLabel[visit.status] ?? visit.status}
          </span>
          <button
            type="button"
            className="btn btn--subtle small-button"
            aria-label={label}
            onClick={() => openVisitDetail(visit)}
          >
            Ver detalle
          </button>
        </div>
      </li>
    );
  }

  return (
    <>
      {(profileState === "loading" || !clinicalAccessChecked) && (
        <div className="state-block" role="status">
          <CircleNotch size={24} className="spin" aria-hidden="true" />
          <p>Cargando la ficha…</p>
        </div>
      )}

      {clinicalAccessChecked && profileState === "error" && (
        <div className="state-block" role="alert">
          <p>No se pudo leer la ficha del paciente.</p>
          <p className="muted">{profileError}</p>
          <Link className="btn" to="/pacientes">
            Volver al directorio
          </Link>
        </div>
      )}

      {clinicalAccessChecked && state && (
        <article className="patient-profile" aria-labelledby="page-title">
          <PatientRecordHeader
            patientId={state.patientId}
            patientName={patientName}
            activeTab="administrative"
            canReadClinical={canReadClinical}
            actionsAriaLabel="Acciones de la ficha"
            tabLinkState={{
              patientId: state.patientId,
              patientName,
              birthDate: state.birthDate,
              patientStatus: state.status,
              clinicalStrip,
            }}
            subtitle={(() => {
              const parts = [
                pediatricsActive && state.birthDate ? exactAge : null,
                pediatricsActive && state.birthDate
                  ? PEDIATRIC_AGE_STAGE_LABELS[ageStage].replace(/\s*\([^)]*\)\s*$/, "")
                  : null,
                clinicalStrip?.safetySexLabel ?? null,
                pediatricsActive && clinicalStrip?.legalGuardianSummary
                  ? `Rep.: ${clinicalStrip.legalGuardianSummary}`
                  : null,
              ].filter((part): part is string => Boolean(part));
              return parts.length > 0 ? parts.join(" · ") : null;
            })()}
            badges={
              state.status !== "active" ? (
                <div className="profile-badges">
                  <span className="badge" data-tone="neutral">
                    Inactivo
                  </span>
                </div>
              ) : undefined
            }
            belowHeader={
              clinicalStrip ? (
                <ClinicalSafetyStrip
                  data={clinicalStrip}
                  onSelectSection={(sec) =>
                    navigate(`/paciente/${state.patientId}/clinica?seccion=${sec}`, {
                      state: {
                        patientId: state.patientId,
                        patientName,
                        birthDate: state.birthDate,
                        patientStatus: state.status,
                        clinicalStrip,
                      },
                    })
                  }
                />
              ) : undefined
            }
            actions={
              <>
                <Link className="btn" to={`/paciente/${patientId}/editar`}>
                  <PencilSimple size={16} aria-hidden="true" />
                  Editar datos
                </Link>
                {state.status === "active" && canBook && (
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => setBookingModal({ patientId })}
                  >
                    <Plus size={16} aria-hidden="true" />
                    Nueva cita
                  </button>
                )}
              </>
            }
          />

          {visitNotice && (
            <div className="notice" role="status">
              <p>{visitNotice}</p>
            </div>
          )}

          <div className="profile-grid">
            <section
              className="profile-section profile-contact panel"
              aria-labelledby="profile-contact-title"
            >
              <h2 id="profile-contact-title">Datos y contacto</h2>
              <dl className="facts">
                {mrnInfo && (
                  <div>
                    <dt>N° de expediente</dt>
                    <dd className="tabular">
                      {mrnInfo.pending ? (
                        <span className="badge" data-tone="amber">
                          Pendiente de sincronizar
                        </span>
                      ) : (
                        mrnInfo.text
                      )}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>
                    <Phone size={14} aria-hidden="true" />
                    Teléfono
                  </dt>
                  <dd className="tabular">
                    {directPhone ||
                      (activeContacts.length > 0 ? "Sin teléfono directo" : "Sin teléfono")}
                  </dd>
                </div>
                <div>
                  <dt>Fecha de nacimiento</dt>
                  <dd className="tabular">
                    {formatBirthDate(state.birthDate)}
                    {pediatricsActive && state.birthDate ? ` · ${exactAge}` : ""}
                  </dd>
                </div>
                <div>
                  <dt>Documento</dt>
                  <dd className="tabular">
                    {identifiersState === "loading"
                      ? "Cargando…"
                      : validDocs.length > 0
                        ? validDocs
                            .map((d) => {
                              const typeText = documentTypeLabel[d.documentType] ?? d.documentType;
                              return `${typeText}: ${d.documentNumber} (${d.issuingCountry})`;
                            })
                            .join(", ")
                        : "Sin documento"}
                  </dd>
                </div>
                <div>
                  <dt>Domicilio</dt>
                  <dd>{state.homeAddress?.trim() || "No registrado"}</dd>
                </div>
              </dl>

              {contactsState === "ready" &&
                activeContacts.length === 0 &&
                isMinorOnCivilDate(state.birthDate, civilToday(zone)) && (
                  <p className="notice small" role="status">
                    Menor de 18 años sin representante legal activo registrado (LOPNNA). Registra un
                    responsable legal en la edición de la ficha.
                  </p>
                )}

              {contactsState === "ready" && activeContacts.length > 0 && (
                <div className="profile-responsibles">
                  <h3>Responsables</h3>
                  {activeContacts.map((rel) => {
                      const relPhone = rel.contactPhone
                        ? `${rel.contactPhoneCode ? `${rel.contactPhoneCode} ` : ""}${rel.contactPhone}`
                        : "Sin teléfono";
                      const kind =
                        relationshipKindLabel[rel.relationship.relationshipKind] ??
                        rel.relationship.relationshipKind;
                      const verified = rel.relationship.representationStatus === "verified";
                      return (
                        <div key={rel.relationship.contactPersonId} className="profile-responsible od-field">
                          <div className="toolbar">
                            <strong>{rel.contactFullName}</strong>
                            {rel.relationship.isResponsibleContact && (
                              <span className="badge" data-tone="neutral">
                                Representante legal
                              </span>
                            )}
                            <span className="badge" data-tone={verified ? "green" : "amber"}>
                              {verified ? "Verificado" : "Por verificar"}
                            </span>
                          </div>
                          <p className="small muted tabular">
                            {kind} · {relPhone} ·{" "}
                            {formatValidity(
                              zone,
                              rel.relationship.validFrom,
                              rel.relationship.validUntil,
                            )}
                          </p>
                        </div>
                      );
                    })}
                </div>
              )}
            </section>

            <section
              className={`profile-section profile-next panel${nextVisit ? " has-visit" : ""}`}
              aria-labelledby="profile-next-title"
            >
              <h2 id="profile-next-title">Próxima cita</h2>
              {appointmentsState === "loading" && (
                <p className="muted" role="status">
                  Cargando citas…
                </p>
              )}
              {appointmentsState === "error" && (
                <p className="muted" role="alert">
                  No se pudieron leer las citas locales.
                </p>
              )}
              {appointmentsState === "ready" && !nextVisit && (
                <p className="muted">Sin citas próximas.</p>
              )}
              {appointmentsState === "ready" && nextVisit && (
                <>
                  <div className="profile-next-body">
                    <div className="profile-next-info">
                      <time className="small muted" dateTime={nextVisit.startsAt}>
                        {civilOfInstant(zone, nextVisit.startsAt) === today
                          ? `Hoy, ${formatDateFull(zone, nextVisit.startsAt).replace(",", "")}`
                          : formatDateFull(zone, nextVisit.startsAt)}
                      </time>
                      <strong className="profile-next-hours tabular">
                        {formatTime(zone, nextVisit.startsAt)} –{" "}
                        {formatTimeEnd(zone, nextVisit.endsAt)}
                      </strong>
                      <span>{nextVisit.serviceName}</span>
                    </div>
                    <div className="profile-visit-actions">
                      <span
                        className="badge"
                        data-tone={badgeToneForAppointment(nextVisit.status, false)}
                      >
                        {statusLabel[nextVisit.status] ?? nextVisit.status}
                      </span>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => openVisitDetail(nextVisit)}
                      >
                        Ver detalle
                      </button>
                    </div>
                  </div>
                  {followingVisits.length > 0 && (
                    <details className="profile-extra">
                      <summary>Otras citas próximas ({followingVisits.length})</summary>
                      <ul className="record-list" role="list">
                        {followingVisits.map(renderVisitRow)}
                      </ul>
                    </details>
                  )}
                </>
              )}
            </section>

            <section
              className="profile-section profile-history panel"
              aria-labelledby="profile-history-title"
            >
              <h2 id="profile-history-title">Historial de citas</h2>
              {appointmentsState === "loading" && (
                <p className="muted" role="status">
                  Cargando historial…
                </p>
              )}
              {appointmentsState === "ready" && visibleHistory.length === 0 && (
                <p className="muted">Sin citas anteriores.</p>
              )}
              {appointmentsState === "ready" && visibleHistory.length > 0 && (
                <>
                  <ul className="record-list" role="list">
                    {visibleHistory.map(renderVisitRow)}
                  </ul>
                  {totalHistoryPages > 1 && (
                    <footer className="directory-footer">
                      <p className="small quiet-text" role="status">
                        {historyStart + 1}–{historyStart + visibleHistory.length} de{" "}
                        {historyVisits.length} citas
                      </p>
                      <nav className="directory-pager" aria-label="Páginas del historial">
                        <button
                          type="button"
                          className="btn btn--subtle small-button"
                          aria-label="Página anterior"
                          disabled={currentHistoryPage <= 1}
                          onClick={() => setHistoryPage(currentHistoryPage - 1)}
                        >
                          <CaretLeft size={14} aria-hidden="true" />
                        </button>
                        {historyPages.map((item, idx) =>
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
                              aria-current={item === currentHistoryPage ? "page" : undefined}
                              onClick={() => setHistoryPage(item)}
                            >
                              {item}
                            </button>
                          ),
                        )}
                        <button
                          type="button"
                          className="btn btn--subtle small-button"
                          aria-label="Página siguiente"
                          disabled={currentHistoryPage >= totalHistoryPages}
                          onClick={() => setHistoryPage(currentHistoryPage + 1)}
                        >
                          <CaretRight size={14} aria-hidden="true" />
                        </button>
                      </nav>
                    </footer>
                  )}
                </>
              )}
            </section>
          </div>
          {(billingAccess?.billingRead || billingAccess?.billingCharges) && patientId && (
            <section className="panel billing-stack" aria-labelledby="paciente-facturacion-titulo">
              <h2 id="paciente-facturacion-titulo" className="billing-section-title">
                Facturación del paciente
              </h2>
              <ChargesTab key={patientId} access={billingAccess} patientId={patientId} headingLevel="h3" />
            </section>
          )}
        </article>
      )}

      <AppointmentModalsHost
        zone={zone}
        context={bookingContext}
        showProfessional={showProfessional}
        bookingRequest={bookingModal}
        detailAppointmentId={detailAppointmentId}
        onCloseBooking={() => setBookingModal(null)}
        onCloseDetail={() => setDetailAppointmentId(null)}
        onOpenBooking={(req) => setBookingModal(req)}
        onMutated={(msg) => {
          if (msg) setVisitNotice(msg);
          bumpAppointmentsReload();
        }}
      />
    </>
  );
}

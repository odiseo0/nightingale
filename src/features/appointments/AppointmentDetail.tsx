import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CalendarBlank, FileText, Info, MapPin, Phone, Plus, Receipt } from "@phosphor-icons/react";
import { useOptionalSessionAccess } from "../../app/SessionAccessContext";
import { getAccountView, type SpecialtyModule } from "../../shared/api/account";
import { getBillingAccess, type BillingAccessView } from "../../shared/api/billing";
import { subscribeSyncUpdates } from "../../shared/api/sync-events";
import ChargeFormModal from "../billing/ChargeFormModal";
import {
  getAppointment,
  getHistory,
  visibleOf,
  type AppointmentState,
  type BookingContext,
  type EntityRow,
  type HistoryView,
} from "../../shared/api/appointments";
import {
  getClinicalAccess,
  listAllergies,
  listEncounters,
  type ClinicalDocumentPermissions,
  type ClinicalPermissions,
} from "../../shared/api/clinical";
import {
  listClinicalDocuments,
  type ClinicalDocumentView,
} from "../../shared/api/clinical-documents";
import {
  DOCUMENT_STATUS_META,
  DOCUMENT_TYPE_SHORT_LABELS,
  documentTitleOf,
} from "../clinical/document-helpers";
import {
  listPatientContacts,
  listPatientIdentifiers,
  visibleOf as visiblePatientItem,
} from "../../shared/api/patients";
import { avatarToneFor, initialsFor } from "../../app/navigation";
import {
  extractActiveAllergies,
  extractEncounterPreparation,
  resolveAppointmentClinicalSection,
  type ActiveAllergySummary,
  type EncounterPreparation,
} from "./appointment-helpers";
import { patientIdentityLine } from "./booking-helpers";
import { resolveAttendRoute } from "./daily-queue-helpers";
import {
  arrivalBadgeTone,
  arrivalStatusLabel,
  errorMessage,
  formatAddressLine,
  formatDateFull,
  formatDateTime,
  formatTime,
  formatTimeEnd,
  historyActionLabel,
  patientNameOf,
  patientPhoneOf,
  statusLabel,
} from "./presentation";
import { badgeToneForAppointment, needsReviewOf } from "./schedule-view";
import ConflictReviewModal from "./ConflictReviewModal";
import LifecycleActions from "./LifecycleActions";

interface Props {
  appointmentId: string;
  context: BookingContext | null;
  showProfessional?: boolean;
  onReschedule?: (row: EntityRow<AppointmentState>) => void;
  onBookFollowUp?: (patientId: string) => void;
  onMutated?: () => void;
  onNavigateAway?: () => void;
}

function titleCase(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

/** Detalle canónico de la cita (Open Design + permisos clínicos independientes). */
export default function AppointmentDetail({
  appointmentId,
  context,
  showProfessional = true,
  onReschedule,
  onBookFollowUp,
  onMutated,
  onNavigateAway,
}: Props) {
  const navigate = useNavigate();
  const sessionAccess = useOptionalSessionAccess();
  const [row, setRow] = useState<EntityRow<AppointmentState> | null>(null);
  const [history, setHistory] = useState<HistoryView | null>(null);
  const [documentNumber, setDocumentNumber] = useState<string | null>(null);
  const [responsiblePhone, setResponsiblePhone] = useState<{
    name: string;
    phone: string;
  } | null>(null);
  const [permissions, setPermissions] = useState<ClinicalPermissions | null>(null);
  const [docPermissions, setDocPermissions] = useState<ClinicalDocumentPermissions | null>(null);
  const [enabledSpecialtyModules, setEnabledSpecialtyModules] = useState<SpecialtyModule[]>([]);
  const [appointmentDocs, setAppointmentDocs] = useState<ClinicalDocumentView[]>([]);
  const [allergies, setAllergies] = useState<ActiveAllergySummary[]>([]);
  const [encounterPrep, setEncounterPrep] = useState<EncounterPreparation>({
    hasLinkedEncounter: false,
    linkedEncounterId: null,
    previousEncounter: null,
  });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [billingAccess, setBillingAccess] = useState<BillingAccessView | null>(null);
  const [chargeModalOpen, setChargeModalOpen] = useState(false);
  const loadGenRef = useRef(0);

  const sessionReady = Boolean(sessionAccess && !sessionAccess.loading);

  useEffect(() => {
    if (sessionReady && sessionAccess) {
      setBillingAccess(sessionAccess.billingAccess);
      return;
    }
    let cancelled = false;
    getBillingAccess()
      .then((access) => {
        if (!cancelled) setBillingAccess(access);
      })
      .catch(() => {
        if (!cancelled) setBillingAccess(null);
      });
    return () => {
      cancelled = true;
    };
  }, [sessionReady, sessionAccess?.billingAccess]);

  const loadAppointment = useCallback(async () => {
    const gen = ++loadGenRef.current;
    try {
      const [detail, hist] = await Promise.all([
        getAppointment(appointmentId),
        getHistory(appointmentId),
      ]);
      if (gen !== loadGenRef.current) return;
      setRow(detail);
      setHistory(hist);
      setError(null);
    } catch (loadError: unknown) {
      if (gen !== loadGenRef.current) return;
      setError(errorMessage(loadError));
    }
  }, [appointmentId]);

  useEffect(() => {
    const gen = ++loadGenRef.current;
    setRow(null);
    setHistory(null);
    setDocumentNumber(null);
    setResponsiblePhone(null);
    setPermissions(null);
    setDocPermissions(null);
    setAppointmentDocs([]);
    setAllergies([]);
    setEncounterPrep({ hasLinkedEncounter: false, linkedEncounterId: null, previousEncounter: null });
    setError(null);
    setNotice(null);

    void Promise.all([getAppointment(appointmentId), getHistory(appointmentId)])
      .then(([detail, hist]) => {
        if (gen !== loadGenRef.current) return;
        setRow(detail);
        setHistory(hist);
      })
      .catch((loadError: unknown) => {
        if (gen === loadGenRef.current) setError(errorMessage(loadError));
      });

    return () => {
      loadGenRef.current += 1;
    };
  }, [appointmentId]);

  useEffect(() => subscribeSyncUpdates(() => void loadAppointment()), [loadAppointment]);

  const state = row ? visibleOf(row) : null;
  const zone = context?.timeZone ?? state?.timeZone ?? "UTC";
  const patientName = state ? patientNameOf(context, state.patientId) : "Cita";
  const patientProfile = state
    ? context?.patients
        .map((p) => p.provisional?.state ?? p.accepted?.state ?? null)
        .find((p) => p?.patientId === state.patientId) ?? null
    : null;
  const directPhone = state ? patientPhoneOf(context, state.patientId) : null;

  /* Identidad administrativa y teléfono del responsable si falta teléfono directo. */
  useEffect(() => {
    if (!state) return;
    const patientId = state.patientId;
    let cancelled = false;

    void listPatientIdentifiers(patientId)
      .then((items) => {
        if (cancelled) return;
        const firstValid = items
          .map((item) => visiblePatientItem(item))
          .find((doc) => doc !== null && doc.verificationStatus !== "invalidated");
        setDocumentNumber(firstValid?.documentNumber ?? null);
      })
      .catch(() => {
        /* sin lectura de identificadores */
      });

    if (!directPhone) {
      void listPatientContacts({ patientId, status: "active" })
        .then((relations) => {
          if (cancelled) return;
          const active = relations
            .map((rel) => visiblePatientItem(rel))
            .filter((v): v is NonNullable<typeof v> => v !== null && v.relationship.isResponsibleContact)
            .find((v) => v.contactPhone);
          if (active?.contactPhone) {
            const formatted = active.contactPhoneCode
              ? `${active.contactPhoneCode} ${active.contactPhone}`
              : active.contactPhone;
            setResponsiblePhone({ name: active.contactFullName, phone: formatted });
          }
        })
        .catch(() => {
          /* sin lectura de contactos */
        });
    }

    return () => {
      cancelled = true;
    };
  }, [state?.patientId, directPhone]);

  /* Preparación clínica acotada por permisos por sección (alergias y atenciones independientes). */
  useEffect(() => {
    if (!state) return;
    const targetPatientId = state.patientId;
    const targetAppointmentId = state.appointmentId;
    const targetStartsAt = state.startsAt;
    let cancelled = false;

    const resolveAccess = sessionReady && sessionAccess?.clinicalAccess
      ? Promise.resolve([sessionAccess.clinicalAccess, sessionAccess.accountScreen] as const)
      : Promise.all([getClinicalAccess(), getAccountView().catch(() => null)] as const);

    void resolveAccess
      .then(async ([{ clinicalPermissions, clinicalDocumentPermissions }, accountRes]) => {
        if (cancelled) return;
        setPermissions(clinicalPermissions);
        setDocPermissions(clinicalDocumentPermissions ?? null);
        setEnabledSpecialtyModules(accountRes?.account?.enabledSpecialtyModules ?? []);

        const tasks: Promise<void>[] = [];
        if (clinicalDocumentPermissions?.clinicalDocumentsRead === "granted") {
          tasks.push(
            listClinicalDocuments({
              patientId: targetPatientId,
              appointmentId: targetAppointmentId,
            })
              .then((docs) => {
                if (!cancelled) setAppointmentDocs(docs);
              })
              .catch(() => {
                if (!cancelled) setAppointmentDocs([]);
              }),
          );
        }
        if (clinicalPermissions.allergies !== "none") {
          tasks.push(
            listAllergies(targetPatientId)
              .then((rows) => {
                if (!cancelled) setAllergies(extractActiveAllergies(rows));
              })
              .catch(() => {
                if (!cancelled) setAllergies([]);
              }),
          );
        }
        if (clinicalPermissions.encounters !== "none") {
          tasks.push(
            listEncounters(targetPatientId)
              .then((rows) => {
                if (!cancelled) {
                  setEncounterPrep(
                    extractEncounterPreparation(rows, targetAppointmentId, targetStartsAt),
                  );
                }
              })
              .catch(() => {
                if (!cancelled) {
                  setEncounterPrep({
                    hasLinkedEncounter: false,
                    linkedEncounterId: null,
                    previousEncounter: null,
                  });
                }
              }),
          );
        }
        await Promise.all(tasks);
      })
      .catch(() => {
        /* sin permisos clínicos: se omiten ambas secciones */
      });

    return () => {
      cancelled = true;
    };
  }, [
    state?.patientId,
    state?.appointmentId,
    state?.startsAt,
    sessionReady,
    sessionAccess?.clinicalAccess,
    sessionAccess?.accountScreen,
  ]);

  if (error) {
    return (
      <div className="notice" role="alert">
        <p>No se pudo leer la cita. {error}</p>
      </div>
    );
  }

  if (!row || !state) {
    return (
      <p className="muted" role="status">
        Cargando detalle…
      </p>
    );
  }

  const identityDetail = patientProfile
    ? patientIdentityLine(patientProfile, documentNumber)
    : documentNumber
      ? `Documento · …${documentNumber.slice(-4)}`
      : "";
  const durationMinutes = Math.round(
    (Date.parse(state.endsAt) - Date.parse(state.startsAt)) / 60_000,
  );
  const reviewRequired = needsReviewOf(row);
  const tone = badgeToneForAppointment(state.status, reviewRequired);
  const addressLine = formatAddressLine({
    address: state.locationAddress,
    city: state.locationCity,
    state: state.locationState,
  });
  const placeText = [state.locationName, addressLine].filter(Boolean).join(" · ");
  const phoneText = directPhone ?? responsiblePhone?.phone ?? "Sin teléfono registrado";

  const canReadAllergies = Boolean(permissions && permissions.allergies !== "none");
  const canReadEncounters = Boolean(permissions && permissions.encounters !== "none");
  const canWriteEncounters = Boolean(permissions && permissions.encounters === "read_write");
  const canReadDocuments = docPermissions?.clinicalDocumentsRead === "granted";
  const canDraftDocuments = docPermissions?.clinicalDocumentsDraft === "granted";

  function openClinicalRecord(mode: "view" | "record") {
    if (!state) return;
    onNavigateAway?.();
    if (mode === "record") {
      navigate(
        resolveAttendRoute({
          patientId: state.patientId,
          appointmentId: state.appointmentId,
          enabledSpecialtyModules,
        }),
      );
    } else {
      const targetQuery = resolveAppointmentClinicalSection({
        enabledSpecialtyModules,
        permissions,
        hasLinkedEncounter: encounterPrep.hasLinkedEncounter,
        linkedEncounterId: encounterPrep.linkedEncounterId,
        patientBirthDate: patientProfile?.birthDate ?? null,
        todayIso: new Date().toISOString().slice(0, 10),
      });
      navigate(`/paciente/${state.patientId}/clinica${targetQuery}`);
    }
  }

  return (
    <div className="appointment-detail">
      <div className="appointment-detail-person">
        <span
          className={`avatar avatar--tone-${avatarToneFor(state.patientId)}`}
          aria-hidden="true"
        >
          {initialsFor(patientName)}
        </span>
        <div className="od-field">
          <p>
            <Link
              className="appointment-detail-name"
              to={`/paciente/${state.patientId}`}
              aria-describedby={identityDetail ? "appointment-patient-identity" : undefined}
              onClick={onNavigateAway}
            >
              {patientName}
            </Link>
          </p>
          {identityDetail && (
            <p id="appointment-patient-identity" className="small muted">
              {identityDetail}
            </p>
          )}
        </div>
        <div className="appointment-detail-badges">
          <span className="badge" data-tone={tone}>
            {statusLabel[state.status] ?? state.status}
          </span>
          {state.arrivalStatus !== "not_arrived" && (
            <span
              className="badge"
              data-tone={arrivalBadgeTone(state.arrivalStatus)}
            >
              {arrivalStatusLabel[state.arrivalStatus] ?? state.arrivalStatus}
            </span>
          )}
        </div>
      </div>

      <dl className="appointment-detail-time">
        <dt className="sr-only">Horario y servicio</dt>
        <dd>
          <CalendarBlank size={18} className="appointment-time-icon" aria-hidden="true" />
          <div className="appointment-time-text">
            <time dateTime={state.startsAt}>
              {titleCase(formatDateFull(zone, state.startsAt))}
            </time>
            <strong className="od-nowrap tabular">
              {formatTime(zone, state.startsAt)} – {formatTimeEnd(zone, state.endsAt)}
            </strong>
            <span className="appointment-service">
              {state.serviceName}
              {showProfessional ? ` · ${state.professionalName}` : ""}
            </span>
          </div>
          <span className="appointment-duration od-nowrap tabular">{durationMinutes} min</span>
        </dd>
      </dl>

      {notice && (
        <p className="small appointment-detail-feedback" role="status">
          {notice}
        </p>
      )}

      {reviewRequired && (
        <div className="notice appointment-detail-review" role="status">
          <Info size={18} aria-hidden="true" />
          <div className="od-stack">
            <strong>Cambio de horario pendiente</strong>
            <button
              type="button"
              className="btn btn--subtle small-button"
              onClick={() => setConflictOpen(true)}
            >
              Revisar horario
            </button>
          </div>
        </div>
      )}

      {canReadAllergies && allergies.length > 0 && (
        <section
          className="notice appointment-allergies"
          aria-labelledby="appointment-allergies-title"
        >
          <Info size={18} aria-hidden="true" />
          <div className="od-stack">
            <h3 id="appointment-allergies-title">Alergias activas en ficha</h3>
            <ul role="list">
              {allergies.slice(0, 2).map((item) => (
                <li key={item.id}>
                  <span>{item.substance}</span>
                  {!item.confirmed && (
                    <span className="badge" data-tone="amber">Sin confirmar</span>
                  )}
                </li>
              ))}
            </ul>
            {allergies.length > 2 && (
              <p className="small">{allergies.length - 2} más en el registro clínico</p>
            )}
          </div>
        </section>
      )}

      {canReadEncounters && (
        <dl className="appointment-detail-facts appointment-preparation">
          <div>
            <dt>Motivo de la cita</dt>
            <dd>{state.bookingReason?.trim() || "Sin motivo registrado"}</dd>
          </div>
          <div>
            <dt>Atención previa documentada</dt>
            <dd>
              {encounterPrep.previousEncounter ? (
                <>
                  <time dateTime={encounterPrep.previousEncounter.date}>
                    {formatDateFull(zone, `${encounterPrep.previousEncounter.date}T12:00:00Z`)}
                  </time>
                  <span className="small muted">{encounterPrep.previousEncounter.summary}</span>
                </>
              ) : (
                "Sin registro previo"
              )}
            </dd>
          </div>
        </dl>
      )}

      <dl className="appointment-detail-facts appointment-logistics">
        <div>
          <dt>
            <MapPin size={16} aria-hidden="true" />
            Lugar
          </dt>
          <dd>{placeText || "Sin lugar registrado"}</dd>
        </div>
        <div>
          <dt>
            <Phone size={16} aria-hidden="true" />
            Teléfono
          </dt>
          <dd>
            {phoneText}
            {!directPhone && responsiblePhone && (
              <span className="small muted">{responsiblePhone.name} · Responsable</span>
            )}
          </dd>
        </div>
      </dl>

      {canReadDocuments && (
        <section
          className="appointment-documents"
          aria-labelledby="appointment-documents-title"
        >
          <div className="appointment-documents-head">
            <h3 id="appointment-documents-title">Documentos de esta cita</h3>
            {canDraftDocuments && (
              <div className="group">
                <Link
                  className="btn btn--subtle small-button"
                  to={`/paciente/${state.patientId}/clinica?seccion=clinicalDocuments&cita=${state.appointmentId}&crear=prescription`}
                  onClick={onNavigateAway}
                >
                  <Plus size={14} aria-hidden="true" />
                  Nuevo récipe
                </Link>
                <Link
                  className="btn btn--subtle small-button"
                  to={`/paciente/${state.patientId}/clinica?seccion=clinicalDocuments&cita=${state.appointmentId}&crear=diagnostic_order`}
                  onClick={onNavigateAway}
                >
                  <FileText size={14} aria-hidden="true" />
                  Nueva orden
                </Link>
              </div>
            )}
          </div>

          {appointmentDocs.length === 0 ? (
            <p className="small muted">Sin documentos clínicos vinculados a esta cita.</p>
          ) : (
            <ul className="appointment-documents-list" role="list">
              {appointmentDocs.map((item) => {
                const doc = item.visible;
                const statusMeta = DOCUMENT_STATUS_META[doc.status];
                return (
                  <li key={item.documentId}>
                    <Link
                      to={`/paciente/${state.patientId}/clinica?seccion=clinicalDocuments&registro=${item.documentId}`}
                      onClick={onNavigateAway}
                    >
                      <span>
                        <strong className="tabular">{documentTitleOf(doc)}</strong>
                        {" · "}
                        <span className="small muted">
                          {DOCUMENT_TYPE_SHORT_LABELS[doc.documentType]}
                        </span>
                      </span>
                      <span className="badge" data-tone={statusMeta.tone}>
                        {statusMeta.label}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <LifecycleActions
        row={row}
        zone={zone}
        noShowGraceMinutes={context?.noShowGraceMinutes ?? 15}
        patientLabel={patientName}
        canReadEncounters={canReadEncounters}
        canWriteEncounters={canWriteEncounters}
        hasLinkedEncounter={encounterPrep.hasLinkedEncounter}
        onReschedule={() => {
          if (onReschedule) {
            onReschedule(row);
          } else {
            navigate(`/cita/${state.appointmentId}/reprogramar`);
          }
        }}
        onBookFollowUp={() => {
          if (onBookFollowUp) {
            onBookFollowUp(state.patientId);
          } else {
            onNavigateAway?.();
            navigate(`/cita/nueva?paciente=${state.patientId}`);
          }
        }}
        onOpenClinical={openClinicalRecord}
        onMutated={(message) => {
          setNotice(message);
          void loadAppointment();
          onMutated?.();
        }}
        onError={(message) => setNotice(message)}
      />

      {history && history.accepted.length > 0 && (
        <details className="appointment-history-disclosure">
          <summary>Historial de cambios ({history.accepted.length})</summary>
          <ol className="appointment-history-list" role="list">
            {history.accepted.map((entry) => (
              <li key={entry.version} className="small muted">
                <span className="tabular">
                  {historyActionLabel[entry.action] ?? entry.action} ·{" "}
                  {statusLabel[entry.status] ?? entry.status} ·{" "}
                  {formatDateTime(zone, entry.changedAt)}
                </span>
                {entry.changeReason ? ` — Motivo: ${entry.changeReason}` : ""}
              </li>
            ))}
          </ol>
        </details>
      )}

      {billingAccess?.billingCharges && state.status !== "cancelled" && (
        <div className="billing-actions-row">
          <button
            type="button"
            className="btn"
            disabled={!row.accepted}
            onClick={() => setChargeModalOpen(true)}
          >
            <Receipt size={16} aria-hidden="true" /> Crear cargo
          </button>
          {!row.accepted && (
            <span className="small muted">
              Sincroniza la cita antes de vincular un cargo.
            </span>
          )}
        </div>
      )}

      <ChargeFormModal
        open={chargeModalOpen}
        initialPatientId={state.patientId}
        initialAppointmentId={state.appointmentId}
        initialServiceId={state.serviceId}
        initialProfessionalId={state.professionalId}
        onClose={() => setChargeModalOpen(false)}
        onSaved={(msg) => setNotice(`${msg} Puedes gestionarlo en Facturación.`)}
      />

      <ConflictReviewModal
        open={conflictOpen}
        onClose={() => setConflictOpen(false)}
        row={row}
        patientName={patientName}
        zone={zone}
        onKeptAccepted={(message, discardedDraft) => {
          setConflictOpen(false);
          if (discardedDraft) {
            onMutated?.();
            if (onNavigateAway) {
              onNavigateAway();
            } else {
              navigate("/agenda", { replace: true });
            }
            return;
          }
          setNotice(message);
          void loadAppointment();
          onMutated?.();
        }}
        onChooseAnotherTime={() => {
          setConflictOpen(false);
          if (onReschedule) {
            onReschedule(row);
          } else {
            navigate(`/cita/${state.appointmentId}/reprogramar`);
          }
        }}
      />
    </div>
  );
}

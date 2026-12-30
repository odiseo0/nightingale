import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import {
  CheckCircle,
  CircleNotch,
  Clock,
  Plus,
  Syringe,
  Warning,
} from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import {
  evaluateImmunizationSchedule,
  evaluateLocalImmunizationSchedule,
  recordImmunization,
  type AntigenSeriesEvaluation,
  type EncounterState,
  type EntityView,
  type ImmunizationProgramTier,
  type ImmunizationScheduleEvaluationResponse,
  type ImmunizationScheduleProfile,
  type ImmunizationSeriesStatus,
  type ImmunizationState,
} from "../../shared/api/clinical";
import { civilToday } from "../appointments/presentation";
import { isStrictCivilDate } from "../../shared/ui/format";
import ClinicalImmunizationBatchModal from "./ClinicalImmunizationBatchModal";
import { shouldAcceptRemoteImmunizationSchedule } from "./pediatric-helpers";
import { clinicalErrorMessage } from "./presentation";
import { formatClinicalKnownDate } from "./record-helpers";
import { encounterLinkFromRow } from "./visit-helpers";

interface Props {
  patientId: string;
  birthDate?: string | null;
  zone?: string;
  locationCountry?: string | null;
  canWriteImmunizations?: boolean;
  moduleInactive?: boolean;
  encounters?: EntityView<EncounterState>[];
  immunizations?: EntityView<ImmunizationState>[];
  onChanged?: () => Promise<void> | void;
}

const SERIES_STATUS_META: Record<
  ImmunizationSeriesStatus,
  { label: string; tone: "neutral" | "amber"; kind: "done" | "warn" | "wait" }
> = {
  complete: { label: "Completo", tone: "neutral", kind: "done" },
  due_now: { label: "Corresponde ahora", tone: "amber", kind: "warn" },
  catch_up_due: { label: "Catch-up (sin reiniciar)", tone: "amber", kind: "warn" },
  upcoming: { label: "Próxima dosis", tone: "neutral", kind: "wait" },
  aged_out: { label: "Fuera de ventana", tone: "neutral", kind: "wait" },
  contraindicated: { label: "Contraindicada", tone: "amber", kind: "warn" },
};

const PROGRAM_TIER_META: Partial<Record<ImmunizationProgramTier, { label: string }>> = {
  pai_mpps: { label: "PAI MPPS" },
  svpp_complementary: { label: "SVPP" },
};

const ANTIGEN_DEFAULTS: Record<string, { vaccineName: string; cvxCode: string; route: string }> = {
  bcg: { vaccineName: "BCG", cvxCode: "19", route: "ID" },
  hepb: { vaccineName: "Hepatitis B", cvxCode: "08", route: "IM" },
  polio: { vaccineName: "Antipoliomielítica (IPV)", cvxCode: "10", route: "IM" },
  dtap_hib: { vaccineName: "Pentavalente (DTwP-HepB-Hib)", cvxCode: "198", route: "IM" },
  dtap_hib_polio: { vaccineName: "Hexavalente (DTaP-IPV-HepB-Hib)", cvxCode: "146", route: "IM" },
  rotavirus: { vaccineName: "Rotavirus oral", cvxCode: "119", route: "VO" },
  pcv: { vaccineName: "Neumococo conjugada (PCV13)", cvxCode: "133", route: "IM" },
  mmr: { vaccineName: "Triple Viral (SRP / MMR)", cvxCode: "03", route: "SC" },
  yellow_fever: { vaccineName: "Fiebre Amarilla", cvxCode: "37", route: "SC" },
  influenza: { vaccineName: "Influenza estacional", cvxCode: "140", route: "IM" },
  tdap: { vaccineName: "Tdap adolescente", cvxCode: "115", route: "IM" },
  hepa: { vaccineName: "Hepatitis A", cvxCode: "83", route: "IM" },
  varicella: { vaccineName: "Varicela", cvxCode: "21", route: "SC" },
  meningococcal: { vaccineName: "Meningococo conjugada (MenACWY)", cvxCode: "114", route: "IM" },
  hpv: { vaccineName: "VPH", cvxCode: "165", route: "IM" },
};

function isAuthOrPermissionError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: unknown; status?: unknown };
  if (record.status === 401 || record.status === 403) return true;
  if (typeof record.code === "string") {
    const c = record.code.toUpperCase();
    return (
      c === "PERMISSION_DENIED" ||
      c === "ACCESS_DENIED" ||
      c === "UNAUTHORIZED" ||
      c === "FORBIDDEN"
    );
  }
  return false;
}

function SeriesIcon({ kind }: { kind: "done" | "warn" | "wait" }) {
  if (kind === "done") return <CheckCircle size={14} aria-hidden="true" />;
  if (kind === "warn") return <Warning size={14} aria-hidden="true" />;
  return <Clock size={14} aria-hidden="true" />;
}

/** Evaluación orientativa del esquema pediátrico de vacunación (PAI Venezuela + SVPP / CDC CDSi). */
export default function ClinicalImmunizationSchedulePanel({
  patientId,
  birthDate = null,
  zone = "UTC",
  locationCountry = null,
  canWriteImmunizations = false,
  moduleInactive = false,
  encounters = [],
  immunizations = [],
  onChanged,
}: Props) {
  const formId = useId();
  const todayIso = civilToday(zone);
  const defaultScheduleProfile: ImmunizationScheduleProfile =
    locationCountry?.trim().toUpperCase() === "VE" ? "ve_pai_svpp" : "cdc_cdsi";
  const [scheduleProfile, setScheduleProfile] =
    useState<ImmunizationScheduleProfile>(defaultScheduleProfile);
  const profileTouchedRef = useRef(false);
  useEffect(() => {
    if (!profileTouchedRef.current) {
      setScheduleProfile(defaultScheduleProfile);
    }
  }, [defaultScheduleProfile]);
  const [loading, setLoading] = useState(true);
  const [filterMode, setFilterMode] = useState<"pending" | "all">("pending");
  const filterTouchedRef = useRef(false);
  const prevPatientIdRef = useRef(patientId);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] =
    useState<ImmunizationScheduleEvaluationResponse | null>(null);
  const generationRef = useRef(0);

  const [activeSeries, setActiveSeries] = useState<AntigenSeriesEvaluation | null>(null);
  const [vaccineName, setVaccineName] = useState("");
  const [cvxCode, setCvxCode] = useState("");
  const [occurrenceDate, setOccurrenceDate] = useState(() => civilToday(zone));
  const [fundingSource, setFundingSource] = useState<"public" | "private" | "unknown">("public");
  const [recordKind, setRecordKind] = useState<"reported" | "administered_here">("reported");
  const [sourceType, setSourceType] = useState<"related_person" | "patient" | "external_document">("related_person");
  const [encounterId, setEncounterId] = useState("");
  const [lotNumber, setLotNumber] = useState("");
  const [manufacturer, setManufacturer] = useState("");
  const [route, setRoute] = useState("");
  const [bodySite, setBodySite] = useState("");
  const [doseError, setDoseError] = useState<string | null>(null);
  const [doseSaving, setDoseSaving] = useState(false);
  const [doseNotice, setDoseNotice] = useState<string | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);

  const activeEncounters = useMemo(
    () =>
      encounters.filter((row) => {
        const s = row.provisional?.state ?? row.accepted?.state;
        return Boolean(
          s && s.recordStatus !== "entered-in-error" && !s.isAdolescentConfidential,
        );
      }),
    [encounters],
  );

  const hasProvisionalImmunizations = immunizations.some((row) => Boolean(row.provisional));
  const immunizationsRevisionKey = immunizations
    .map((row) => {
      const id =
        row.provisional?.state.immunizationId ?? row.accepted?.state.immunizationId ?? "";
      return `${id}:${row.accepted?.version ?? ""}:${row.provisional?.operationId ?? ""}`;
    })
    .sort()
    .join("|");

  const loadSchedule = useCallback(async () => {
    const gen = ++generationRef.current;
    const switchedPatient = prevPatientIdRef.current !== patientId;
    prevPatientIdRef.current = patientId;
    setError(null);
    if (switchedPatient) {
      setData(null);
      setLoading(true);
    }
    const applyFilterDefault = (res: ImmunizationScheduleEvaluationResponse) => {
      if (!filterTouchedRef.current) {
        const hasPending = res.series.some(
          (item) => item.status !== "complete" && item.status !== "aged_out",
        );
        setFilterMode(hasPending ? "pending" : "all");
      }
    };
    let localRes: ImmunizationScheduleEvaluationResponse | null = null;
    try {
      localRes = await evaluateLocalImmunizationSchedule(
        patientId,
        scheduleProfile,
      );
      if (gen !== generationRef.current) return;
      setData(localRes);
      applyFilterDefault(localRes);
      setLoading(false);
    } catch {
      // Fallback to remote lookup when local data is unavailable.
    }

    if (!localRes) {
      setLoading(true);
    }

    try {
      const res = await evaluateImmunizationSchedule(patientId, scheduleProfile);
      if (gen !== generationRef.current) return;
      if (shouldAcceptRemoteImmunizationSchedule(localRes, res, hasProvisionalImmunizations)) {
        setData(res);
        applyFilterDefault(res);
      }
      setError(null);
    } catch (onlineErr: unknown) {
      if (gen !== generationRef.current) return;
      if (isAuthOrPermissionError(onlineErr)) {
        setData(null);
        setError(clinicalErrorMessage(onlineErr));
        return;
      }
      if (!localRes) {
        setData(null);
        setError(clinicalErrorMessage(onlineErr));
      }
    } finally {
      if (gen === generationRef.current) {
        setLoading(false);
      }
    }
  }, [patientId, scheduleProfile, hasProvisionalImmunizations, immunizationsRevisionKey]);

  useEffect(() => {
    void loadSchedule();
    return () => {
      generationRef.current += 1;
    };
  }, [loadSchedule]);

  useEffect(() => {
    filterTouchedRef.current = false;
    setActiveSeries(null);
    setBatchOpen(false);
    setDoseError(null);
    setDoseNotice(null);
  }, [patientId]);

  const canQuickRecord = canWriteImmunizations && !moduleInactive;

  function openQuickDoseModal(item: AntigenSeriesEvaluation) {
    const preset = ANTIGEN_DEFAULTS[item.antigen];
    setActiveSeries(item);
    setVaccineName(preset?.vaccineName ?? item.label);
    setCvxCode(preset?.cvxCode ?? "");
    setOccurrenceDate(todayIso);
    setFundingSource(
      item.programTier === "pai_mpps"
        ? "public"
        : item.programTier === "svpp_complementary"
          ? "private"
          : "unknown",
    );
    setRecordKind("reported");
    setSourceType("related_person");
    setEncounterId("");
    setLotNumber("");
    setManufacturer("");
    setRoute(preset?.route ?? "");
    setBodySite("");
    setDoseError(null);
    setDoseNotice(null);
  }

  function closeQuickDoseModal() {
    if (doseSaving) return;
    setActiveSeries(null);
    setDoseError(null);
  }

  async function handleSaveDose(event: FormEvent) {
    event.preventDefault();
    if (!activeSeries || doseSaving) return;
    const cleanName = vaccineName.trim();
    const cleanDate = occurrenceDate.trim();

    if (!cleanName) {
      setDoseError("Indique el nombre de la vacuna.");
      return;
    }
    if (!isStrictCivilDate(cleanDate)) {
      setDoseError("Indique una fecha válida (AAAA-MM-DD).");
      return;
    }
    if (birthDate && cleanDate < birthDate) {
      setDoseError("La fecha de aplicación no puede ser anterior al nacimiento.");
      return;
    }
    if (cleanDate > todayIso) {
      setDoseError("La fecha de aplicación no puede ser futura.");
      return;
    }
    if (cvxCode.trim() && !/^\d{1,6}$/.test(cvxCode.trim())) {
      setDoseError("El código CVX debe contener de 1 a 6 dígitos numéricos.");
      return;
    }
    if (recordKind === "administered_here" && !encounterId) {
      setDoseError("Para marcar una dosis como administrada aquí, seleccione una atención vinculada.");
      return;
    }

    const linkedRow = encounterId
      ? activeEncounters.find((row) => {
          const s = row.provisional?.state ?? row.accepted?.state;
          return s?.encounterId === encounterId;
        }) ?? null
      : null;

    setDoseSaving(true);
    setDoseError(null);
    try {
      await recordImmunization({
        patientId,
        vaccineName: cleanName,
        occurrenceDate: cleanDate,
        encounter: encounterLinkFromRow(linkedRow),
        recordKind,
        sourceType: recordKind === "administered_here" ? "professional" : sourceType,
        lotNumber: lotNumber.trim() || null,
        manufacturer: manufacturer.trim() || null,
        cvxCode: cvxCode.trim() || null,
        route: route.trim() || null,
        bodySite: bodySite.trim() || null,
        fundingSource,
        capturedAtLocal: new Date().toISOString(),
      });
      setActiveSeries(null);
      setDoseNotice(`Dosis de ${cleanName} registrada.`);
      if (onChanged) {
        await onChanged();
      } else {
        await loadSchedule();
      }
    } catch (err: unknown) {
      setDoseError(clinicalErrorMessage(err));
    } finally {
      setDoseSaving(false);
    }
  }

  const profileLabel =
    scheduleProfile === "ve_pai_svpp"
      ? "PAI Venezuela + SVPP (2026)"
      : "CDC CDSi (2026)";
  const pendingSeries = useMemo(
    () =>
      (data?.series ?? []).filter(
        (item) => item.status !== "complete" && item.status !== "aged_out",
      ),
    [data],
  );
  const visibleSeries =
    filterMode === "pending" ? pendingSeries : (data?.series ?? []);

  return (
    <section
      className="pediatric-immunization-schedule"
      aria-labelledby="pediatric-immunization-schedule-title"
      aria-busy={loading}
    >
      <div className="pediatric-growth-header">
        <div>
          <h3 id="pediatric-immunization-schedule-title" tabIndex={-1}>
            <Syringe size={16} aria-hidden="true" /> Esquema de vacunación ({profileLabel})
          </h3>
          <p className="muted">
            Evaluación orientativa de dosis pendientes y alertas de farmacovigilancia.
          </p>
        </div>
        <div className="group">
          {canWriteImmunizations && !moduleInactive && pendingSeries.length > 0 && (
            <button
              type="button"
              className="btn btn--primary small-button"
              onClick={() => setBatchOpen(true)}
            >
              <Plus size={14} aria-hidden="true" />
              Vacunas de hoy en lote
            </button>
          )}
          {data && (
            <div className="clinical-filter" role="group" aria-label="Filtrar vacunas">
              <button
                type="button"
                className="btn small-button"
                aria-pressed={filterMode === "pending"}
                onClick={() => {
                  filterTouchedRef.current = true;
                  setFilterMode("pending");
                }}
              >
                Pendientes ({pendingSeries.length})
              </button>
              <button
                type="button"
                className="btn small-button"
                aria-pressed={filterMode === "all"}
                onClick={() => {
                  filterTouchedRef.current = true;
                  setFilterMode("all");
                }}
              >
                Todas ({data.series.length})
              </button>
            </div>
          )}
          <label className="field">
            <span className="sr-only">Perfil del esquema de vacunación</span>
            <Select
              value={scheduleProfile}
              onChange={(e) => {
                profileTouchedRef.current = true;
                setScheduleProfile(e.target.value as ImmunizationScheduleProfile);
              }}
              aria-label="Perfil del esquema de vacunación"
            >
              <option value="ve_pai_svpp">PAI Venezuela + SVPP (2026)</option>
              <option value="cdc_cdsi">CDC CDSi (2026)</option>
            </Select>
          </label>
        </div>
      </div>

      {doseNotice && (
        <p className="notice small" role="status" aria-live="polite">
          {doseNotice}
        </p>
      )}

      {loading ? (
        <p className="muted">
          <CircleNotch size={14} className="spin" aria-hidden="true" /> Evaluando esquema de vacunación...
        </p>
      ) : error ? (
        <p className="notice" role="alert">
          {error}
        </p>
      ) : !data ? (
        <p className="muted">Sin datos de esquema de vacunación.</p>
      ) : (
        <>
          {data.signals.length > 0 && (
            <ul
              className="pediatric-signals"
              aria-label="Avisos de vacunación y farmacovigilancia"
            >
              {data.signals.map((sig, idx) => (
                <li
                  key={`${sig.code}-${sig.antigen ?? idx}`}
                  className="notice"
                  role="status"
                >
                  <Warning size={14} aria-hidden="true" />
                  <span>{sig.message}</span>
                </li>
              ))}
            </ul>
          )}

          <div
            className="pediatric-table-wrap"
            tabIndex={0}
            role="region"
            aria-labelledby="pediatric-immunization-table-caption"
          >
            <table className="measurement-table data-table--cards">
              <caption
                id="pediatric-immunization-table-caption"
                className="sr-only"
              >
                Evaluación orientativa por antígeno del esquema pediátrico
              </caption>
              <thead>
                <tr>
                  <th scope="col">Antígeno</th>
                  <th scope="col">Programa</th>
                  <th scope="col">Dosis</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Orientación</th>
                  {canQuickRecord && <th scope="col">Acción</th>}
                </tr>
              </thead>
              <tbody>
                {visibleSeries.length === 0 ? (
                  <tr>
                    <td colSpan={canQuickRecord ? 6 : 5} className="muted">
                      Sin dosis pendientes en este esquema.
                    </td>
                  </tr>
                ) : (
                  visibleSeries.map((item) => {
                  const meta = SERIES_STATUS_META[item.status] ?? {
                    label: item.status || "Pendiente",
                    tone: "neutral" as const,
                    kind: "wait" as const,
                  };
                  const tierMeta = item.programTier
                    ? PROGRAM_TIER_META[item.programTier]
                    : undefined;
                  return (
                    <tr key={item.antigen}>
                      <th scope="row">{item.label}</th>
                      <td data-label="Programa">
                        {tierMeta ? (
                          <span className="badge" data-tone="neutral">
                            {tierMeta.label}
                          </span>
                        ) : (
                          <span className="muted">Estándar</span>
                        )}
                      </td>
                      <td className="tabular-nums" data-label="Dosis">
                        {item.validDosesRecorded}/{item.targetDoses}
                      </td>
                      <td data-label="Estado">
                        <span className="badge" data-tone={meta.tone}>
                          <SeriesIcon kind={meta.kind} />
                          {meta.label}
                        </span>
                      </td>
                      <td data-label="Orientación">{item.note}</td>
                      {canQuickRecord && (
                        <td data-label="Acción">
                          {item.status !== "aged_out" ? (
                            <button
                              type="button"
                              className="btn small-button"
                              onClick={() => openQuickDoseModal(item)}
                            >
                              <Plus size={14} aria-hidden="true" />
                              Registrar dosis
                            </button>
                          ) : (
                            <span className="small muted">Sin acción</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                }))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <Modal
        open={activeSeries !== null}
        title={activeSeries ? `Registrar dosis · ${activeSeries.label}` : "Registrar dosis"}
        onClose={closeQuickDoseModal}
        maxWidth={580}
      >
        {activeSeries && (
          <form className="clinical-editor-form" onSubmit={(e) => void handleSaveDose(e)} noValidate>
            {doseError && (
              <p className="notice small" role="alert">
                <Warning size={14} aria-hidden="true" /> {doseError}
              </p>
            )}

            <div className="clinical-editor-grid">
              <div className="field">
                <label htmlFor={`${formId}-vaccine`}>Vacuna</label>
                <input
                  id={`${formId}-vaccine`}
                  type="text"
                  maxLength={200}
                  value={vaccineName}
                  onChange={(e) => setVaccineName(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-cvx`}>Código CVX (opcional)</label>
                <input
                  id={`${formId}-cvx`}
                  className="tabular-nums"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  pattern="\d{1,6}"
                  value={cvxCode}
                  onChange={(e) => setCvxCode(e.target.value)}
                />
              </div>
            </div>

            <div className="clinical-editor-grid">
              <div className="field">
                <label htmlFor={`${formId}-date`}>Fecha de aplicación</label>
                <DatePicker
                  id={`${formId}-date`}
                  className="tabular-nums"
                  value={occurrenceDate}
                  max={todayIso}
                  onChange={setOccurrenceDate}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-funding`}>Financiamiento</label>
                <Select
                  id={`${formId}-funding`}
                  value={fundingSource}
                  onChange={(e) =>
                    setFundingSource(e.target.value as "public" | "private" | "unknown")
                  }
                >
                  <option value="public">Público (PAI MPPS)</option>
                  <option value="private">Privado (SVPP / consulta)</option>
                  <option value="unknown">Sin especificar</option>
                </Select>
              </div>
            </div>

            <div className="clinical-editor-grid">
              <div className="field">
                <label htmlFor={`${formId}-kind`}>Tipo de registro</label>
                <Select
                  id={`${formId}-kind`}
                  value={recordKind}
                  onChange={(e) =>
                    setRecordKind(e.target.value as "reported" | "administered_here")
                  }
                >
                  <option value="reported">Declarada / tarjeta previa</option>
                  <option value="administered_here" disabled={activeEncounters.length === 0}>
                    Administrada en esta consulta
                  </option>
                </Select>
              </div>
              {recordKind === "reported" && (
                <div className="field">
                  <label htmlFor={`${formId}-source`}>Fuente del reporte</label>
                  <Select
                    id={`${formId}-source`}
                    value={sourceType}
                    onChange={(e) =>
                      setSourceType(
                        e.target.value as "related_person" | "patient" | "external_document",
                      )
                    }
                  >
                    <option value="related_person">Representante / familiar</option>
                    <option value="external_document">Tarjeta o documento externo</option>
                    <option value="patient">Paciente</option>
                  </Select>
                </div>
              )}
              <div className="field">
                <label htmlFor={`${formId}-encounter`}>Atención vinculada</label>
                <Select
                  id={`${formId}-encounter`}
                  value={encounterId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setEncounterId(nextId);
                    if (!nextId && recordKind === "administered_here") {
                      setRecordKind("reported");
                    }
                  }}
                >
                  <option value="">Sin atención asociada</option>
                  {activeEncounters.map((row) => {
                    const s = row.provisional?.state ?? row.accepted?.state;
                    if (!s) return null;
                    return (
                      <option key={s.encounterId} value={s.encounterId}>
                        {formatClinicalKnownDate(s.occurredAt, zone)} · {s.reason || "Atención"}
                      </option>
                    );
                  })}
                </Select>
              </div>
            </div>

            <div className="clinical-editor-grid">
              <div className="field">
                <label htmlFor={`${formId}-lot`}>Lote (opcional)</label>
                <input
                  id={`${formId}-lot`}
                  type="text"
                  maxLength={100}
                  value={lotNumber}
                  onChange={(e) => setLotNumber(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-mfg`}>Fabricante (opcional)</label>
                <input
                  id={`${formId}-mfg`}
                  type="text"
                  maxLength={150}
                  value={manufacturer}
                  onChange={(e) => setManufacturer(e.target.value)}
                />
              </div>
            </div>

            <div className="clinical-editor-grid">
              <div className="field">
                <label htmlFor={`${formId}-route`}>Vía (opcional)</label>
                <input
                  id={`${formId}-route`}
                  type="text"
                  maxLength={60}
                  value={route}
                  onChange={(e) => setRoute(e.target.value)}
                  placeholder="IM, SC, ID, VO"
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-site`}>Sitio anatómico (opcional)</label>
                <input
                  id={`${formId}-site`}
                  type="text"
                  maxLength={100}
                  value={bodySite}
                  onChange={(e) => setBodySite(e.target.value)}
                  placeholder="Ej. Muslo izquierdo"
                />
              </div>
            </div>

            <div className="form-actions">
              <button
                type="button"
                className="btn"
                disabled={doseSaving}
                onClick={closeQuickDoseModal}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn btn--primary"
                disabled={doseSaving}
              >
                {doseSaving ? "Guardando…" : "Guardar dosis"}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ClinicalImmunizationBatchModal
        open={batchOpen}
        patientId={patientId}
        birthDate={birthDate}
        zone={zone}
        pendingSeries={pendingSeries}
        antigenDefaults={ANTIGEN_DEFAULTS}
        activeEncounters={activeEncounters}
        onClose={() => setBatchOpen(false)}
        onSaved={async (count) => {
          setDoseNotice(
            `${count} vacuna${count === 1 ? "" : "s"} registrada${count === 1 ? "" : "s"} en lote.`,
          );
          if (onChanged) {
            await onChanged();
          } else {
            await loadSchedule();
          }
        }}
      />
    </section>
  );
}

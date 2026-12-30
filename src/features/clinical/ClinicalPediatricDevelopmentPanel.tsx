import { FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import Modal from "../../components/primitives/Modal";
import {
  CheckCircle,
  CircleNotch,
  ClipboardText,
  Info,
  Plus,
  Warning,
} from "@phosphor-icons/react";
import {
  invalidatePediatricDevelopment,
  invalidatePediatricScreening,
  listPediatricDevelopment,
  listPediatricScreenings,
  recordPediatricDevelopment,
  recordPediatricScreening,
  visibleClinical,
  type EncounterState,
  type EntityView,
  type PediatricDevelopmentState,
  type PediatricScreeningState,
  type ScreeningInstrumentCode,
  type ScreeningRiskBand,
  type SphereStatus,
} from "../../shared/api/clinical";
import { civilToday } from "../appointments/presentation";
import ClinicalPediatricScreeningFields, {
  parseOptionalAsq3Score,
  PediatricDevelopmentHistoryRows,
  ScreeningStructuredDetails,
} from "./ClinicalPediatricScreeningFields";
import ClinicalPediatricVpcdPanel from "./ClinicalPediatricVpcdPanel";
import { clinicalErrorMessage } from "./presentation";
import {
  baseOfClinical,
  formatClinicalKnownDate,
} from "./record-helpers";
import {
  ageDaysOn,
  SCREENING_INSTRUMENTS,
  screeningInstrumentLabel,
  SCREENING_RISK_BAND_LABELS,
  SPHERE_STATUS_LABELS,
  suggestScreeningRiskBand,
  validatePediatricDevelopmentDraft,
  validatePediatricScreeningDraft,
  wellChildAgeStage,
} from "./pediatric-helpers";
import Select from "../../components/primitives/Select";

interface Props {
  patientId: string;
  birthDate: string | null;
  zone: string;
  canReadEncounters: boolean;
  canWriteEncounters: boolean;
  moduleInactive: boolean;
  role?: "owner" | "assistant" | string;
  adolescentModuleActive?: boolean;
  onOpenAdolescentTab?: () => void;
  encounters?: EntityView<EncounterState>[];
}

const SPHERE_KEYS = Object.keys(SPHERE_STATUS_LABELS) as SphereStatus[];
const RISK_BAND_KEYS = Object.keys(SCREENING_RISK_BAND_LABELS) as ScreeningRiskBand[];

/** Flujo contextual Niño Sano por edad, neurodesarrollo (4 esferas) y tamizajes puntuados en modales. */
export default function ClinicalPediatricDevelopmentPanel({
  patientId,
  birthDate,
  zone,
  canReadEncounters,
  canWriteEncounters,
  moduleInactive,
  role = "assistant",
  adolescentModuleActive = false,
  onOpenAdolescentTab,
  encounters = [],
}: Props) {
  const activeEncounters = encounters.filter((row) => {
    const s = row.provisional?.state ?? row.accepted?.state;
    return Boolean(
      s && s.recordStatus !== "entered-in-error" && !s.isAdolescentConfidential,
    );
  });
  const latestEncounterId =
    activeEncounters[0]?.provisional?.state?.encounterId ??
    activeEncounters[0]?.accepted?.state?.encounterId ??
    "";
  const [selectedEncounterId, setSelectedEncounterId] = useState(latestEncounterId);
  const todayIso = civilToday(zone);
  const ageDays = ageDaysOn(birthDate, todayIso);
  const stage = wellChildAgeStage(ageDays);
  const defaultMonths =
    ageDays !== null ? String(Math.min(240, Math.floor(ageDays / 30.4375))) : "0";

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [assessments, setAssessments] = useState<EntityView<PediatricDevelopmentState>[]>([]);
  const [screenings, setScreenings] = useState<EntityView<PediatricScreeningState>[]>([]);
  const [devModalOpen, setDevModalOpen] = useState(false);
  const [scrModalOpen, setScrModalOpen] = useState(false);

  const [ageMonthsText, setAgeMonthsText] = useState(defaultMonths);
  const [grossMotor, setGrossMotor] = useState<SphereStatus>("not_evaluated");
  const [fineMotor, setFineMotor] = useState<SphereStatus>("not_evaluated");
  const [languageHearing, setLanguageHearing] = useState<SphereStatus>("not_evaluated");
  const [socialAdaptive, setSocialAdaptive] = useState<SphereStatus>("not_evaluated");
  const [regressionDetected, setRegressionDetected] = useState(false);
  const [regressionNotes, setRegressionNotes] = useState("");
  const [summaryNotes, setSummaryNotes] = useState("");
  const [milestonesAchievedCodes, setMilestonesAchievedCodes] = useState<string[]>([]);
  const [milestonesPendingCodes, setMilestonesPendingCodes] = useState<string[]>([]);
  const [executiveFunctionNotes, setExecutiveFunctionNotes] = useState<string | null>(null);
  const [devError, setDevError] = useState<string | null>(null);
  const [savingDev, setSavingDev] = useState(false);
  const devBusyRef = useRef(false);

  const [instrumentCode, setInstrumentCode] = useState<ScreeningInstrumentCode>("mchat_rf");
  const [rawScoreText, setRawScoreText] = useState("");
  const [riskBand, setRiskBand] = useState<ScreeningRiskBand | "">("");
  const [selfHarmIdeationPositive, setSelfHarmIdeationPositive] = useState<boolean | null>(null);
  const [asq3Scores, setAsq3Scores] = useState({
    communication: "",
    grossMotor: "",
    fineMotor: "",
    problemSolving: "",
    personalSocial: "",
  });
  const [domainSummary, setDomainSummary] = useState("");
  const [followUpNote, setFollowUpNote] = useState("");
  const [scrError, setScrError] = useState<string | null>(null);
  const [scrErrorField, setScrErrorField] = useState<string | null>(null);
  const [savingScr, setSavingScr] = useState(false);
  const scrBusyRef = useRef(false);
  const [invalidatingId, setInvalidatingId] = useState<string | null>(null);
  const [invalidateTarget, setInvalidateTarget] = useState<
    | { kind: "assessment"; row: EntityView<PediatricDevelopmentState>; id: string; title: string }
    | { kind: "screening"; row: EntityView<PediatricScreeningState>; id: string; title: string }
    | null
  >(null);
  const [invalidateReason, setInvalidateReason] = useState("");
  const [invalidateModalError, setInvalidateModalError] = useState<string | null>(null);
  const invalidatingRef = useRef(false);
  const invalidateReasonRef = useRef<HTMLTextAreaElement>(null);
  const cancelInvalidateBtnRef = useRef<HTMLButtonElement>(null);
  const invalidateModalId = useId();
  const loadGenRef = useRef(0);
  const activePatientIdRef = useRef(patientId);
  activePatientIdRef.current = patientId;
  const ageMonthsTouchedRef = useRef(false);

  const writable = canWriteEncounters && !moduleInactive;

  useEffect(() => {
    ageMonthsTouchedRef.current = false;
    setDevModalOpen(false);
    setScrModalOpen(false);
    setInvalidateTarget(null);
    setInvalidateReason("");
    setInvalidateModalError(null);
    setAgeMonthsText(defaultMonths);
    setAssessments([]);
    setScreenings([]);
    setError(null);
    setDevError(null);
    setScrError(null);
    setScrErrorField(null);
    setInvalidatingId(null);
    setGrossMotor("not_evaluated");
    setFineMotor("not_evaluated");
    setLanguageHearing("not_evaluated");
    setSocialAdaptive("not_evaluated");
    setRegressionDetected(false);
    setRegressionNotes("");
    setSummaryNotes("");
    setMilestonesAchievedCodes([]);
    setMilestonesPendingCodes([]);
    setExecutiveFunctionNotes(null);
    setInstrumentCode("mchat_rf");
    setRawScoreText("");
    setRiskBand("");
    setSelfHarmIdeationPositive(null);
    setAsq3Scores({ communication: "", grossMotor: "", fineMotor: "", problemSolving: "", personalSocial: "" });
    setDomainSummary("");
    setFollowUpNote("");
    setSelectedEncounterId(latestEncounterId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId]);

  useEffect(() => {
    if (!ageMonthsTouchedRef.current) setAgeMonthsText(defaultMonths);
  }, [defaultMonths]);

  useEffect(() => {
    // AUD-34: preserve explicit "" ("Sin atención asociada") selection; only clear if a selected ID disappeared.
    if (!selectedEncounterId) return;
    const stillValid = activeEncounters.some((row) => {
      const s = row.provisional?.state ?? row.accepted?.state;
      return s?.encounterId === selectedEncounterId;
    });
    if (!stillValid) {
      setSelectedEncounterId(latestEncounterId);
    }
  }, [activeEncounters, latestEncounterId, selectedEncounterId]);

  const loadAll = useCallback(async () => {
    const targetPatient = patientId;
    const gen = ++loadGenRef.current;
    if (!canReadEncounters) {
      setLoading(false);
      setAssessments([]);
      setScreenings([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [devRows, scrRows] = await Promise.all([
        listPediatricDevelopment(targetPatient, false),
        listPediatricScreenings(targetPatient, false),
      ]);
      if (gen !== loadGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setAssessments(devRows);
      setScreenings(scrRows);
    } catch (err: unknown) {
      if (gen !== loadGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setError(clinicalErrorMessage(err));
    } finally {
      if (gen === loadGenRef.current && activePatientIdRef.current === targetPatient) {
        setLoading(false);
      }
    }
  }, [patientId, canReadEncounters]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleSaveDevelopment(e: FormEvent) {
    e.preventDefault();
    if (!writable || savingDev || devBusyRef.current) return;
    const check = validatePediatricDevelopmentDraft({
      ageMonthsText,
      regressionDetected,
      regressionNotes,
    });
    if (!check.ok) {
      setDevError(check.error);
      return;
    }
    devBusyRef.current = true;
    setSavingDev(true);
    setDevError(null);
    try {
      await recordPediatricDevelopment({
        patientId,
        encounterId: selectedEncounterId || null,
        assessedAt: new Date().toISOString(),
        ageMonthsAtAssessment: check.ageMonths,
        grossMotorStatus: grossMotor,
        fineMotorStatus: fineMotor,
        languageHearingStatus: languageHearing,
        socialAdaptiveStatus: socialAdaptive,
        regressionDetected,
        regressionNotes: regressionDetected ? regressionNotes.trim() || null : null,
        summaryNotes: summaryNotes.trim() || null,
        milestonesAchievedCodes,
        milestonesPendingCodes,
        executiveFunctionNotes,
      });
      setGrossMotor("not_evaluated");
      setFineMotor("not_evaluated");
      setLanguageHearing("not_evaluated");
      setSocialAdaptive("not_evaluated");
      setRegressionDetected(false);
      setRegressionNotes("");
      setSummaryNotes("");
      setMilestonesAchievedCodes([]);
      setMilestonesPendingCodes([]);
      setExecutiveFunctionNotes(null);
      setDevModalOpen(false);
      await loadAll();
    } catch (err: unknown) {
      if (activePatientIdRef.current === patientId) {
        setDevError(clinicalErrorMessage(err));
      }
    } finally {
      devBusyRef.current = false;
      setSavingDev(false);
    }
  }

  async function handleSaveScreening(e: FormEvent) {
    e.preventDefault();
    if (!writable || savingScr || scrBusyRef.current) return;
    const check = validatePediatricScreeningDraft({ instrumentCode, rawScoreText });
    if (!check.ok) {
      setScrError(check.error);
      setScrErrorField("score");
      return;
    }
    if (!riskBand) {
      setScrError("Selecciona el resultado o banda de riesgo del tamizaje.");
      setScrErrorField("riskBand");
      return;
    }
    const asqResults =
      instrumentCode === "asq3"
        ? {
            communication: parseOptionalAsq3Score(asq3Scores.communication, "Comunicación"),
            grossMotor: parseOptionalAsq3Score(asq3Scores.grossMotor, "Motor grueso"),
            fineMotor: parseOptionalAsq3Score(asq3Scores.fineMotor, "Motor fino"),
            problemSolving: parseOptionalAsq3Score(asq3Scores.problemSolving, "Resolución de problemas"),
            personalSocial: parseOptionalAsq3Score(asq3Scores.personalSocial, "Personal-social"),
          }
        : null;
    if (asqResults) {
      const invalid = (Object.entries(asqResults) as [string, { ok: boolean; error?: string }][]).find(([, r]) => !r.ok);
      if (invalid && !invalid[1].ok) {
        setScrError(invalid[1].error ?? "Puntaje ASQ-3 inválido.");
        setScrErrorField(`asq3-${invalid[0]}`);
        return;
      }
    }
    const asqVal = (key: keyof NonNullable<typeof asqResults>) =>
      asqResults && asqResults[key].ok ? asqResults[key].value : null;
    scrBusyRef.current = true;
    setSavingScr(true);
    setScrError(null);
    setScrErrorField(null);
    try {
      await recordPediatricScreening({
        patientId,
        encounterId: selectedEncounterId || null,
        instrumentCode,
        screenedAt: new Date().toISOString(),
        rawScore: check.rawScore,
        riskBand,
        selfHarmIdeationPositive:
          instrumentCode === "phq9a" || instrumentCode === "epds" ? selfHarmIdeationPositive : null,
        asq3CommunicationScore: asqVal("communication"),
        asq3GrossMotorScore: asqVal("grossMotor"),
        asq3FineMotorScore: asqVal("fineMotor"),
        asq3ProblemSolvingScore: asqVal("problemSolving"),
        asq3PersonalSocialScore: asqVal("personalSocial"),
        domainSummary: domainSummary.trim() || null,
        followUpNote: followUpNote.trim() || null,
      });
      setRawScoreText("");
      setRiskBand("");
      setSelfHarmIdeationPositive(null);
      setAsq3Scores({ communication: "", grossMotor: "", fineMotor: "", problemSolving: "", personalSocial: "" });
      setDomainSummary("");
      setFollowUpNote("");
      setScrModalOpen(false);
      await loadAll();
    } catch (err: unknown) {
      if (activePatientIdRef.current === patientId) {
        setScrError(clinicalErrorMessage(err));
        setScrErrorField("general");
      }
    } finally {
      scrBusyRef.current = false;
      setSavingScr(false);
    }
  }

  function openInvalidateModal(
    target:
      | { kind: "assessment"; row: EntityView<PediatricDevelopmentState>; id: string; title: string }
      | { kind: "screening"; row: EntityView<PediatricScreeningState>; id: string; title: string },
  ) {
    setInvalidateTarget(target);
    setInvalidateReason("");
    setInvalidateModalError(null);
  }

  async function handleConfirmInvalidate(event: FormEvent) {
    event.preventDefault();
    if (!invalidateTarget || invalidatingRef.current) return;
    const trimmedReason = invalidateReason.trim();
    if (!trimmedReason) {
      setInvalidateModalError("Indique el motivo de anulación para registrar la corrección.");
      invalidateReasonRef.current?.focus();
      return;
    }
    const base =
      invalidateTarget.kind === "assessment"
        ? baseOfClinical(invalidateTarget.row)
        : baseOfClinical(invalidateTarget.row);
    if (!base) {
      setInvalidateModalError("Base de edición no disponible.");
      return;
    }
    invalidatingRef.current = true;
    setInvalidatingId(invalidateTarget.id);
    setInvalidateModalError(null);
    setError(null);
    try {
      if (invalidateTarget.kind === "assessment") {
        await invalidatePediatricDevelopment(invalidateTarget.id, base, trimmedReason);
      } else {
        await invalidatePediatricScreening(invalidateTarget.id, base, trimmedReason);
      }
      setInvalidateTarget(null);
      setInvalidateReason("");
      await loadAll();
    } catch (err: unknown) {
      setInvalidateModalError(clinicalErrorMessage(err));
    } finally {
      invalidatingRef.current = false;
      setInvalidatingId(null);
    }
  }

  function renderEncounterSelect(id: string) {
    if (activeEncounters.length === 0) return null;
    return (
      <div className="field">
        <label htmlFor={id}>Atención vinculada (opcional)</label>
        <Select
          id={id}
          value={selectedEncounterId}
          onChange={(e) => setSelectedEncounterId(e.target.value)}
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
    );
  }

  const clearScrError = () => { if (scrError) { setScrError(null); setScrErrorField(null); } };
  const selectedInstrument =
    SCREENING_INSTRUMENTS.find((item) => item.code === instrumentCode) ?? SCREENING_INSTRUMENTS[0];
  const suggestedBand = suggestScreeningRiskBand(instrumentCode, rawScoreText);

  if (!canReadEncounters) return null;

  return (
    <section
      className="pediatric-development"
      aria-labelledby="pediatric-development-title"
      aria-busy={loading}
    >
      <div className="pediatric-growth-header">
        <div>
          <h3 id="pediatric-development-title" tabIndex={-1}>
            <ClipboardText size={16} aria-hidden="true" /> Niño Sano: neurodesarrollo y tamizajes
          </h3>
          <p className="muted">
            Etapa contextual: <strong>{stage.stageLabel}</strong> · {stage.focus}
          </p>
        </div>
        {writable && (
          <div className="group">
            <button
              type="button"
              className="btn small-button"
              onClick={() => {
                setDevError(null);
                setDevModalOpen(true);
              }}
            >
              <Plus size={14} aria-hidden="true" />
              Neurodesarrollo
            </button>
            <button
              type="button"
              className="btn small-button"
              onClick={() => {
                setScrError(null);
                setScrErrorField(null);
                setScrModalOpen(true);
              }}
            >
              <Plus size={14} aria-hidden="true" />
              Tamizaje
            </button>
          </div>
        )}
      </div>

      <p className="notice" role="status">
        <Info size={14} aria-hidden="true" />
        <span>Tamizajes sugeridos para esta etapa: {stage.recommendedScreenings}</span>
      </p>

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {writable && (
        <ClinicalPediatricVpcdPanel
          patientId={patientId}
          ageDays={ageDays}
          onInsertSummary={(text) => {
            setSummaryNotes((prev) =>
              (prev.trim() ? `${prev.trim()} ${text}` : text).slice(0, 2000),
            );
            setDevError(null);
            setDevModalOpen(true);
          }}
          onInsertStructured={({ summary, milestonesAchievedCodes: ach, milestonesPendingCodes: pend, executiveFunctionNotes: exec }) => {
            setSummaryNotes((prev) =>
              (prev.trim() ? `${prev.trim()} ${summary}` : summary).slice(0, 2000),
            );
            setMilestonesAchievedCodes((prev) => Array.from(new Set([...prev, ...ach])));
            setMilestonesPendingCodes((prev) => Array.from(new Set([...prev, ...pend])));
            setExecutiveFunctionNotes((prev) =>
              exec ? (prev?.trim() ? `${prev.trim()} ${exec}` : exec).slice(0, 1000) : prev,
            );
            setDevError(null);
            setDevModalOpen(true);
          }}
        />
      )}

      {loading ? (
        <p className="muted" role="status">
          <CircleNotch size={14} className="spin" aria-hidden="true" /> Cargando evaluaciones de
          neurodesarrollo y tamizajes...
        </p>
      ) : (
        <>
          <div
            className="pediatric-table-wrap"
            tabIndex={0}
            role="region"
            aria-labelledby="ped-dev-table-caption"
          >
            <table className="measurement-table data-table--cards">
              <caption id="ped-dev-table-caption" className="sr-only">
                Historial de evaluaciones de neurodesarrollo en 4 esferas
              </caption>
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Edad</th>
                  <th scope="col">Esferas</th>
                  <th scope="col">Señales y notas</th>
                  {writable && <th scope="col">Acciones</th>}
                </tr>
              </thead>
              <tbody>
                <PediatricDevelopmentHistoryRows
                  assessments={assessments}
                  zone={zone}
                  writable={writable}
                  invalidatingId={invalidatingId}
                  onInvalidate={(row, id, title) =>
                    openInvalidateModal({ kind: "assessment", row, id, title })
                  }
                />
              </tbody>
            </table>
          </div>

          <div
            className="pediatric-table-wrap"
            tabIndex={0}
            role="region"
            aria-labelledby="ped-scr-table-caption"
          >
            <table className="measurement-table data-table--cards">
              <caption id="ped-scr-table-caption" className="sr-only">
                Historial de tamizajes pediátricos puntuados
              </caption>
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Instrumento</th>
                  <th scope="col">Puntaje</th>
                  <th scope="col">Banda / resultado</th>
                  <th scope="col">Seguimiento</th>
                  {writable && <th scope="col">Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {screenings.length === 0 ? (
                  <tr>
                    <td colSpan={writable ? 6 : 5} className="muted">
                      Sin tamizajes pediátricos registrados.
                    </td>
                  </tr>
                ) : (
                  screenings.map((row) => {
                    const item = visibleClinical(row);
                    if (!item) return null;
                    const instLabel = screeningInstrumentLabel(item.instrumentCode);
                    const tone =
                      item.riskBand === "high" ||
                      item.riskBand === "medium" ||
                      item.riskBand === "refer"
                        ? "amber"
                        : "neutral";
                    return (
                      <tr key={item.screeningId}>
                        <th scope="row" className="tabular-nums">
                          {formatClinicalKnownDate(item.screenedAt, zone)}
                        </th>
                        <td data-label="Instrumento">{instLabel}</td>
                        <td className="tabular-nums" data-label="Puntaje">{item.rawScore ?? "—"}</td>
                        <td data-label="Banda / resultado">
                          <span className="badge" data-tone={tone}>
                            {tone === "amber" ? (
                              <Warning size={14} aria-hidden="true" />
                            ) : (
                              <CheckCircle size={14} aria-hidden="true" />
                            )}
                            {SCREENING_RISK_BAND_LABELS[item.riskBand]}
                          </span>
                        </td>
                        <td data-label="Seguimiento">
                          <div className="pediatric-cell-stack">
                            <ScreeningStructuredDetails item={item} />
                            {item.domainSummary && <p className="small">{item.domainSummary}</p>}
                            {item.followUpNote && <p className="small muted">{item.followUpNote}</p>}
                          </div>
                        </td>
                        {writable && (
                          <td data-label="Acciones">
                            <button
                              type="button"
                              className="btn small-button"
                              disabled={invalidatingId !== null}
                              onClick={() =>
                                openInvalidateModal({
                                  kind: "screening",
                                  row,
                                  id: item.screeningId,
                                  title: `tamizaje ${instLabel}`,
                                })
                              }
                            >
                              {invalidatingId === item.screeningId ? "Anulando..." : "Anular"}
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      <Modal
        open={devModalOpen}
        title="Registrar evaluación de neurodesarrollo"
        onClose={() => { if (!savingDev) setDevModalOpen(false); }}
        maxWidth={680}
      >
        <form className="clinical-editor-form" onSubmit={(e) => void handleSaveDevelopment(e)} noValidate>
          {renderEncounterSelect("ped-dev-encounter")}
          <fieldset className="specialty-modules-group">
            <legend>Evaluación de neurodesarrollo (4 esferas)</legend>
            <div className="pediatric-form-grid">
              <div className="field">
                <label htmlFor="ped-dev-age-months">Edad (meses)</label>
                <input
                  id="ped-dev-age-months"
                  type="number"
                  min={0}
                  max={240}
                  className="tabular-nums"
                  value={ageMonthsText}
                  aria-invalid={devError ? true : undefined}
                  aria-describedby={devError ? "ped-dev-error" : undefined}
                  onChange={(e) => {
                    ageMonthsTouchedRef.current = true;
                    setAgeMonthsText(e.target.value);
                    if (devError) setDevError(null);
                  }}
                />
              </div>
              {([
                ["ped-dev-gross", "Motor grueso", grossMotor, setGrossMotor],
                ["ped-dev-fine", "Motor fino", fineMotor, setFineMotor],
                ["ped-dev-lang", "Lenguaje y audición", languageHearing, setLanguageHearing],
                ["ped-dev-social", "Social / adaptativo", socialAdaptive, setSocialAdaptive],
              ] as const).map(([id, label, value, setter]) => (
                <div key={id} className="field">
                  <span>{label}</span>
                  <div className="clinical-filter" role="group" aria-label={label}>
                    {SPHERE_KEYS.map((k) => (
                      <button
                        key={k}
                        type="button"
                        className="btn small-button"
                        aria-pressed={value === k}
                        onClick={() => setter(k)}
                      >
                        {SPHERE_STATUS_LABELS[k]}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <label className="checkbox-field">
              <input
                id="ped-dev-regression"
                type="checkbox"
                checked={regressionDetected}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setRegressionDetected(checked);
                  if (!checked) setRegressionNotes("");
                }}
              />
              <span>Regresión de hitos detectada</span>
            </label>
            {regressionDetected && (
              <>
                <p className="notice" role="status">
                  <Warning size={14} aria-hidden="true" />
                  <span>
                    Bandera roja informativa: la regresión de hitos requiere evaluación clínica prioritaria (aviso no bloqueante).
                  </span>
                </p>
                <div className="field">
                  <label htmlFor="ped-dev-reg-notes">Notas de regresión</label>
                  <input
                    id="ped-dev-reg-notes"
                    type="text"
                    maxLength={1000}
                    value={regressionNotes}
                    onChange={(e) => setRegressionNotes(e.target.value)}
                  />
                </div>
              </>
            )}
            <div className="field">
              <label htmlFor="ped-dev-summary">Observaciones</label>
              <input
                id="ped-dev-summary"
                type="text"
                maxLength={2000}
                value={summaryNotes}
                onChange={(e) => setSummaryNotes(e.target.value)}
              />
            </div>
            {devError && (
              <p id="ped-dev-error" className="field-error small" role="alert">
                {devError}
              </p>
            )}
          </fieldset>
          <div className="dialog-actions">
            <button type="button" className="btn" disabled={savingDev} onClick={() => setDevModalOpen(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={savingDev}>
              {savingDev ? "Guardando..." : "Guardar evaluación"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={scrModalOpen}
        title="Registrar tamizaje pediátrico"
        onClose={() => { if (!savingScr) setScrModalOpen(false); }}
        maxWidth={680}
      >
        <form className="clinical-editor-form" onSubmit={(e) => void handleSaveScreening(e)} noValidate>
          {renderEncounterSelect("ped-scr-encounter")}
          <fieldset className="specialty-modules-group">
            <legend>Tamizajes pediátricos puntuados</legend>
            <div className="pediatric-form-grid">
              <div className="field">
                <label htmlFor="ped-scr-instrument">Instrumento</label>
                <Select
                  id="ped-scr-instrument"
                  value={instrumentCode}
                  onChange={(e) => {
                    setInstrumentCode(e.target.value as ScreeningInstrumentCode);
                    clearScrError();
                  }}
                >
                  {SCREENING_INSTRUMENTS.map((inst) => (
                    <option key={inst.code} value={inst.code}>{inst.label}</option>
                  ))}
                </Select>
                <small className="muted">
                  {selectedInstrument.recommendedAge} · {selectedInstrument.note}
                </small>
              </div>
              <div className="field">
                <label htmlFor="ped-scr-score">
                  Puntaje bruto
                  {selectedInstrument.maxScore !== null ? ` (0–${selectedInstrument.maxScore})` : " (opcional)"}
                </label>
                <input
                  id="ped-scr-score"
                  type="text"
                  inputMode="decimal"
                  className="tabular-nums"
                  value={rawScoreText}
                  aria-invalid={Boolean(scrError && scrErrorField === "score") || undefined}
                  aria-describedby={scrError && scrErrorField === "score" ? "ped-scr-error" : undefined}
                  onChange={(e) => {
                    setRawScoreText(e.target.value);
                    clearScrError();
                  }}
                />
              </div>
              <div className="field">
                <label htmlFor="ped-scr-risk">Resultado / banda</label>
                <Select
                  id="ped-scr-risk"
                  value={riskBand}
                  aria-invalid={Boolean(scrError && scrErrorField === "riskBand") || undefined}
                  aria-describedby={
                    [
                      suggestedBand ? "ped-scr-risk-hint" : null,
                      scrError && scrErrorField === "riskBand" ? "ped-scr-error" : null,
                    ]
                      .filter(Boolean)
                      .join(" ") || undefined
                  }
                  onChange={(e) => {
                    setRiskBand(e.target.value as ScreeningRiskBand | "");
                    clearScrError();
                  }}
                >
                  <option value="">Selecciona resultado / banda</option>
                  {RISK_BAND_KEYS.map((k) => (
                    <option key={k} value={k}>{SCREENING_RISK_BAND_LABELS[k]}</option>
                  ))}
                </Select>
                {suggestedBand && (
                  <small id="ped-scr-risk-hint" className="muted">
                    Orientación según puntaje: {SCREENING_RISK_BAND_LABELS[suggestedBand.band]} ({suggestedBand.rationale}). Elige la banda explícitamente según criterio clínico.
                  </small>
                )}
              </div>
            </div>
            <div className="notice" role="status">
              <Info size={14} aria-hidden="true" />
              <span>
                {adolescentModuleActive && role === "owner" && onOpenAdolescentTab ? (
                  <>
                    La entrevista psicosocial HEADSSS se registra con resguardo de confidencialidad LOPNNA en la pestaña Adolescencia.{" "}
                    <button
                      type="button"
                      className="btn small-button"
                      onClick={() => {
                        setScrModalOpen(false);
                        onOpenAdolescentTab();
                      }}
                    >
                      Ir a Adolescencia (HEADSSS)
                    </button>
                  </>
                ) : adolescentModuleActive ? (
                  "La entrevista psicosocial HEADSSS con resguardo confidencial LOPNNA solo puede registrarla el profesional titular en la pestaña Adolescencia."
                ) : (
                  "La entrevista psicosocial HEADSSS requiere el módulo de Medicina del Adolescente con resguardo LOPNNA."
                )}
              </span>
            </div>
            <ClinicalPediatricScreeningFields
              instrumentCode={instrumentCode}
              selfHarmIdeationPositive={selfHarmIdeationPositive}
              asq3Scores={asq3Scores}
              invalidAsq3Field={
                scrError && scrErrorField?.startsWith("asq3-")
                  ? (scrErrorField.slice(5) as keyof typeof asq3Scores)
                  : null
              }
              errorId="ped-scr-error"
              onChangeSelfHarm={(next) => { setSelfHarmIdeationPositive(next); clearScrError(); }}
              onChangeAsq3={(field, next) => {
                setAsq3Scores((prev) => ({ ...prev, [field]: next }));
                clearScrError();
              }}
            />
            <div className="pediatric-form-grid">
              <div className="field">
                <label htmlFor="ped-scr-summary">Resumen por dominio</label>
                <input
                  id="ped-scr-summary"
                  type="text"
                  maxLength={1000}
                  value={domainSummary}
                  onChange={(e) => setDomainSummary(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="ped-scr-followup">Plan / seguimiento</label>
                <input
                  id="ped-scr-followup"
                  type="text"
                  maxLength={1000}
                  value={followUpNote}
                  onChange={(e) => setFollowUpNote(e.target.value)}
                />
              </div>
            </div>
            {scrError && (
              <p id="ped-scr-error" className="field-error small" role="alert">
                {scrError}
              </p>
            )}
          </fieldset>
          <div className="dialog-actions">
            <button type="button" className="btn" disabled={savingScr} onClick={() => setScrModalOpen(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={savingScr}>
              {savingScr ? "Guardando..." : "Guardar tamizaje"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(invalidateTarget)}
        title={invalidateTarget ? `Anular ${invalidateTarget.title}` : "Anular registro"}
        onClose={() => {
          if (!invalidatingId) {
            setInvalidateTarget(null);
            setInvalidateReason("");
            setInvalidateModalError(null);
          }
        }}
        alert
        initialFocusRef={cancelInvalidateBtnRef}
        maxWidth={500}
      >
        <p className="small muted">
          Esta acción es irreversible: el registro quedará anulado por error en el historial clínico
          sin eliminarse de la auditoría.
        </p>
        <form className="clinical-editor-form" onSubmit={handleConfirmInvalidate} noValidate>
          {invalidateModalError && (
            <p className="field-error small" role="alert">
              {invalidateModalError}
            </p>
          )}
          <div className="field">
            <label htmlFor={`${invalidateModalId}-reason`}>
              Motivo de anulación <span aria-hidden="true">*</span>
            </label>
            <textarea
              ref={invalidateReasonRef}
              id={`${invalidateModalId}-reason`}
              name="correctionReason"
              rows={3}
              required
              aria-invalid={Boolean(invalidateModalError)}
              value={invalidateReason}
              onChange={(e) => {
                setInvalidateReason(e.target.value);
                setInvalidateModalError(null);
              }}
              placeholder="Ej. Error de captura en paciente o puntaje"
            />
          </div>
          <div className="dialog-actions">
            <button
              ref={cancelInvalidateBtnRef}
              type="button"
              className="btn"
              disabled={invalidatingId !== null}
              onClick={() => {
                setInvalidateTarget(null);
                setInvalidateReason("");
                setInvalidateModalError(null);
              }}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--danger" disabled={invalidatingId !== null}>
              {invalidatingId ? "Anulando..." : "Anular por error"}
            </button>
          </div>
        </form>
      </Modal>
    </section>
  );
}

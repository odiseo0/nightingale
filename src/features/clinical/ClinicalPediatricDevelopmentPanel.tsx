import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  CheckCircle,
  CircleNotch,
  ClipboardText,
  Info,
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
  type EntityView,
  type PediatricDevelopmentState,
  type PediatricScreeningState,
  type ScreeningInstrumentCode,
  type ScreeningRiskBand,
  type SphereStatus,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";
import {
  baseOfClinical,
  formatClinicalKnownDate,
} from "./record-helpers";
import {
  ageDaysOn,
  SCREENING_INSTRUMENTS,
  SCREENING_RISK_BAND_LABELS,
  SPHERE_STATUS_LABELS,
  validatePediatricDevelopmentDraft,
  validatePediatricScreeningDraft,
  wellChildAgeStage,
} from "./pediatric-helpers";

interface Props {
  patientId: string;
  birthDate: string | null;
  zone: string;
  canReadEncounters: boolean;
  canWriteEncounters: boolean;
  moduleInactive: boolean;
}

function SphereStatusBadge({ status }: { status: SphereStatus }) {
  const tone =
    status === "concern" || status === "monitor" ? "amber" : "neutral";
  return (
    <span className="badge" data-tone={tone}>
      {status === "expected" ? (
        <CheckCircle size={14} aria-hidden="true" />
      ) : (
        <Warning size={14} aria-hidden="true" />
      )}
      {SPHERE_STATUS_LABELS[status]}
    </span>
  );
}

/** 2C · Flujo contextual Niño Sano por edad, neurodesarrollo (4 esferas) y tamizajes puntuados. */
export default function ClinicalPediatricDevelopmentPanel({
  patientId,
  birthDate,
  zone,
  canReadEncounters,
  canWriteEncounters,
  moduleInactive,
}: Props) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const ageDays = ageDaysOn(birthDate, todayIso);
  const stage = wellChildAgeStage(ageDays);
  const defaultMonths =
    ageDays !== null ? String(Math.min(240, Math.floor(ageDays / 30.4375))) : "0";

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [assessments, setAssessments] = useState<
    EntityView<PediatricDevelopmentState>[]
  >([]);
  const [screenings, setScreenings] = useState<
    EntityView<PediatricScreeningState>[]
  >([]);

  // 4-sphere development form
  const [ageMonthsText, setAgeMonthsText] = useState(defaultMonths);
  const [grossMotor, setGrossMotor] = useState<SphereStatus>("expected");
  const [fineMotor, setFineMotor] = useState<SphereStatus>("expected");
  const [languageHearing, setLanguageHearing] =
    useState<SphereStatus>("expected");
  const [socialAdaptive, setSocialAdaptive] =
    useState<SphereStatus>("expected");
  const [regressionDetected, setRegressionDetected] = useState(false);
  const [regressionNotes, setRegressionNotes] = useState("");
  const [summaryNotes, setSummaryNotes] = useState("");
  const [devError, setDevError] = useState<string | null>(null);
  const [savingDev, setSavingDev] = useState(false);

  // Scored screening form
  const [instrumentCode, setInstrumentCode] =
    useState<ScreeningInstrumentCode>("mchat_rf");
  const [rawScoreText, setRawScoreText] = useState("");
  const [riskBand, setRiskBand] = useState<ScreeningRiskBand>("low");
  const [domainSummary, setDomainSummary] = useState("");
  const [followUpNote, setFollowUpNote] = useState("");
  const [scrError, setScrError] = useState<string | null>(null);
  const [savingScr, setSavingScr] = useState(false);

  const writable = canWriteEncounters && !moduleInactive;

  useEffect(() => {
    setAgeMonthsText(defaultMonths);
  }, [defaultMonths, patientId]);

  const loadAll = useCallback(async () => {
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
        listPediatricDevelopment(patientId, false),
        listPediatricScreenings(patientId, false),
      ]);
      setAssessments(devRows);
      setScreenings(scrRows);
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [patientId, canReadEncounters]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleSaveDevelopment(e: FormEvent) {
    e.preventDefault();
    if (!writable || savingDev) return;
    const check = validatePediatricDevelopmentDraft({
      ageMonthsText,
      regressionDetected,
      regressionNotes,
    });
    if (!check.ok) {
      setDevError(check.error);
      return;
    }
    setSavingDev(true);
    setDevError(null);
    try {
      await recordPediatricDevelopment({
        patientId,
        encounterId: null,
        assessedAt: new Date().toISOString(),
        ageMonthsAtAssessment: check.ageMonths,
        grossMotorStatus: grossMotor,
        fineMotorStatus: fineMotor,
        languageHearingStatus: languageHearing,
        socialAdaptiveStatus: socialAdaptive,
        regressionDetected,
        regressionNotes: regressionNotes.trim() || null,
        summaryNotes: summaryNotes.trim() || null,
      });
      setRegressionDetected(false);
      setRegressionNotes("");
      setSummaryNotes("");
      await loadAll();
    } catch (err: unknown) {
      setDevError(clinicalErrorMessage(err));
    } finally {
      setSavingDev(false);
    }
  }

  async function handleSaveScreening(e: FormEvent) {
    e.preventDefault();
    if (!writable || savingScr) return;
    const check = validatePediatricScreeningDraft({
      instrumentCode,
      rawScoreText,
    });
    if (!check.ok) {
      setScrError(check.error);
      return;
    }
    setSavingScr(true);
    setScrError(null);
    try {
      await recordPediatricScreening({
        patientId,
        encounterId: null,
        instrumentCode,
        screenedAt: new Date().toISOString(),
        rawScore: check.rawScore,
        riskBand,
        domainSummary: domainSummary.trim() || null,
        followUpNote: followUpNote.trim() || null,
      });
      setRawScoreText("");
      setDomainSummary("");
      setFollowUpNote("");
      await loadAll();
    } catch (err: unknown) {
      setScrError(clinicalErrorMessage(err));
    } finally {
      setSavingScr(false);
    }
  }

  async function handleInvalidateAssessment(
    row: EntityView<PediatricDevelopmentState>,
    state: PediatricDevelopmentState,
  ) {
    const base = baseOfClinical(row);
    if (!base) return;
    await invalidatePediatricDevelopment(
      state.assessmentId,
      base,
      "Anulado por error de captura",
    );
    await loadAll();
  }

  async function handleInvalidateScreening(
    row: EntityView<PediatricScreeningState>,
    state: PediatricScreeningState,
  ) {
    const base = baseOfClinical(row);
    if (!base) return;
    await invalidatePediatricScreening(
      state.screeningId,
      base,
      "Anulado por error de captura",
    );
    await loadAll();
  }

  const selectedInstrument =
    SCREENING_INSTRUMENTS.find((item) => item.code === instrumentCode) ??
    SCREENING_INSTRUMENTS[0];

  if (!canReadEncounters) {
    return null;
  }

  return (
    <section
      className="pediatric-development"
      aria-labelledby="pediatric-development-title"
      aria-busy={loading}
    >
      <div className="pediatric-growth-header">
        <div>
          <h3 id="pediatric-development-title" tabIndex={-1}>
            <ClipboardText size={16} aria-hidden="true" /> Niño Sano:
            neurodesarrollo y tamizajes
          </h3>
          <p className="muted">
            Etapa contextual: <strong>{stage.stageLabel}</strong> ·{" "}
            {stage.focus}
          </p>
        </div>
      </div>

      <p className="notice" role="status">
        <Info size={14} aria-hidden="true" />
        <span>
          Tamizajes sugeridos para esta etapa: {stage.recommendedScreenings}
        </span>
      </p>

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {writable && (
        <div className="pediatric-forms-stack">
          <form onSubmit={(e) => void handleSaveDevelopment(e)} noValidate>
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
                      setAgeMonthsText(e.target.value);
                      if (devError) setDevError(null);
                    }}
                  />
                </div>

                <div className="field">
                  <label htmlFor="ped-dev-gross">Motor grueso</label>
                  <select
                    id="ped-dev-gross"
                    value={grossMotor}
                    onChange={(e) =>
                      setGrossMotor(e.target.value as SphereStatus)
                    }
                  >
                    {(Object.keys(SPHERE_STATUS_LABELS) as SphereStatus[]).map(
                      (k) => (
                        <option key={k} value={k}>
                          {SPHERE_STATUS_LABELS[k]}
                        </option>
                      ),
                    )}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="ped-dev-fine">Motor fino</label>
                  <select
                    id="ped-dev-fine"
                    value={fineMotor}
                    onChange={(e) =>
                      setFineMotor(e.target.value as SphereStatus)
                    }
                  >
                    {(Object.keys(SPHERE_STATUS_LABELS) as SphereStatus[]).map(
                      (k) => (
                        <option key={k} value={k}>
                          {SPHERE_STATUS_LABELS[k]}
                        </option>
                      ),
                    )}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="ped-dev-lang">Lenguaje y audición</label>
                  <select
                    id="ped-dev-lang"
                    value={languageHearing}
                    onChange={(e) =>
                      setLanguageHearing(e.target.value as SphereStatus)
                    }
                  >
                    {(Object.keys(SPHERE_STATUS_LABELS) as SphereStatus[]).map(
                      (k) => (
                        <option key={k} value={k}>
                          {SPHERE_STATUS_LABELS[k]}
                        </option>
                      ),
                    )}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="ped-dev-social">Social / adaptativo</label>
                  <select
                    id="ped-dev-social"
                    value={socialAdaptive}
                    onChange={(e) =>
                      setSocialAdaptive(e.target.value as SphereStatus)
                    }
                  >
                    {(Object.keys(SPHERE_STATUS_LABELS) as SphereStatus[]).map(
                      (k) => (
                        <option key={k} value={k}>
                          {SPHERE_STATUS_LABELS[k]}
                        </option>
                      ),
                    )}
                  </select>
                </div>
              </div>

              <label className="checkbox-field">
                <input
                  id="ped-dev-regression"
                  type="checkbox"
                  checked={regressionDetected}
                  onChange={(e) => setRegressionDetected(e.target.checked)}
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
                    <label htmlFor="ped-dev-reg-notes">
                      Notas de regresión
                    </label>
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

              <div>
                <button
                  type="submit"
                  className="btn btn--primary small-button"
                  disabled={savingDev}
                >
                  {savingDev
                    ? "Guardando..."
                    : "Registrar evaluación de neurodesarrollo"}
                </button>
              </div>
            </fieldset>
          </form>

          <form onSubmit={(e) => void handleSaveScreening(e)} noValidate>
            <fieldset className="specialty-modules-group">
              <legend>Tamizajes pediátricos puntuados</legend>

              <div className="pediatric-form-grid">
                <div className="field">
                  <label htmlFor="ped-scr-instrument">Instrumento</label>
                  <select
                    id="ped-scr-instrument"
                    value={instrumentCode}
                    onChange={(e) => {
                      setInstrumentCode(
                        e.target.value as ScreeningInstrumentCode,
                      );
                      if (scrError) setScrError(null);
                    }}
                  >
                    {SCREENING_INSTRUMENTS.map((inst) => (
                      <option key={inst.code} value={inst.code}>
                        {inst.label}
                      </option>
                    ))}
                  </select>
                  <small className="muted">
                    {selectedInstrument.recommendedAge} ·{" "}
                    {selectedInstrument.note}
                  </small>
                </div>

                <div className="field">
                  <label htmlFor="ped-scr-score">
                    Puntaje bruto
                    {selectedInstrument.maxScore !== null
                      ? ` (0–${selectedInstrument.maxScore})`
                      : " (opcional)"}
                  </label>
                  <input
                    id="ped-scr-score"
                    type="text"
                    inputMode="decimal"
                    className="tabular-nums"
                    value={rawScoreText}
                    aria-invalid={scrError ? true : undefined}
                    aria-describedby={scrError ? "ped-scr-error" : undefined}
                    onChange={(e) => {
                      setRawScoreText(e.target.value);
                      if (scrError) setScrError(null);
                    }}
                  />
                </div>

                <div className="field">
                  <label htmlFor="ped-scr-risk">Resultado / banda</label>
                  <select
                    id="ped-scr-risk"
                    value={riskBand}
                    onChange={(e) =>
                      setRiskBand(e.target.value as ScreeningRiskBand)
                    }
                  >
                    {(
                      Object.keys(
                        SCREENING_RISK_BAND_LABELS,
                      ) as ScreeningRiskBand[]
                    ).map((k) => (
                      <option key={k} value={k}>
                        {SCREENING_RISK_BAND_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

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

              <div>
                <button
                  type="submit"
                  className="btn btn--primary small-button"
                  disabled={savingScr}
                >
                  {savingScr ? "Guardando..." : "Registrar tamizaje"}
                </button>
              </div>
            </fieldset>
          </form>
        </div>
      )}

      {loading ? (
        <p className="muted">
          <CircleNotch size={14} aria-hidden="true" /> Cargando evaluaciones de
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
            <table className="measurement-table">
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
                {assessments.length === 0 ? (
                  <tr>
                    <td colSpan={writable ? 5 : 4} className="muted">
                      Sin evaluaciones de neurodesarrollo registradas.
                    </td>
                  </tr>
                ) : (
                  assessments.map((row) => {
                    const item = visibleClinical(row);
                    if (!item) return null;
                    return (
                      <tr key={item.assessmentId}>
                        <td className="tabular-nums">
                          {formatClinicalKnownDate(item.assessedAt, zone)}
                          {row.provisional && (
                            <div>
                              <span className="badge" data-tone="amber">
                                Local
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="tabular-nums">
                          {item.ageMonthsAtAssessment} m
                        </td>
                        <td>
                          <div className="pediatric-sphere-grid">
                            <span>
                              MG: <SphereStatusBadge status={item.grossMotorStatus} />
                            </span>
                            <span>
                              MF: <SphereStatusBadge status={item.fineMotorStatus} />
                            </span>
                            <span>
                              LA:{" "}
                              <SphereStatusBadge
                                status={item.languageHearingStatus}
                              />
                            </span>
                            <span>
                              SA:{" "}
                              <SphereStatusBadge
                                status={item.socialAdaptiveStatus}
                              />
                            </span>
                          </div>
                        </td>
                        <td>
                          {item.redFlagSignal && (
                            <p className="notice" role="status">
                              <Warning size={14} aria-hidden="true" />
                              <span>{item.redFlagSignal}</span>
                            </p>
                          )}
                          {item.regressionNotes && (
                            <p className="small">{item.regressionNotes}</p>
                          )}
                          {item.summaryNotes && (
                            <p className="small muted">{item.summaryNotes}</p>
                          )}
                        </td>
                        {writable && (
                          <td>
                            <button
                              type="button"
                              className="btn small-button"
                              onClick={() =>
                                void handleInvalidateAssessment(row, item)
                              }
                            >
                              Anular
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

          <div
            className="pediatric-table-wrap"
            tabIndex={0}
            role="region"
            aria-labelledby="ped-scr-table-caption"
          >
            <table className="measurement-table">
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
                    const inst = SCREENING_INSTRUMENTS.find(
                      (i) => i.code === item.instrumentCode,
                    );
                    const tone =
                      item.riskBand === "high" ||
                      item.riskBand === "medium" ||
                      item.riskBand === "refer"
                        ? "amber"
                        : "neutral";
                    return (
                      <tr key={item.screeningId}>
                        <td className="tabular-nums">
                          {formatClinicalKnownDate(item.screenedAt, zone)}
                          {row.provisional && (
                            <div>
                              <span className="badge" data-tone="amber">
                                Local
                              </span>
                            </div>
                          )}
                        </td>
                        <td>{inst?.label ?? item.instrumentCode}</td>
                        <td className="tabular-nums">{item.rawScore ?? "—"}</td>
                        <td>
                          <span className="badge" data-tone={tone}>
                            {tone === "amber" ? (
                              <Warning size={14} aria-hidden="true" />
                            ) : (
                              <CheckCircle size={14} aria-hidden="true" />
                            )}
                            {SCREENING_RISK_BAND_LABELS[item.riskBand]}
                          </span>
                        </td>
                        <td>
                          {item.domainSummary && (
                            <p className="small">{item.domainSummary}</p>
                          )}
                          {item.followUpNote && (
                            <p className="small muted">{item.followUpNote}</p>
                          )}
                        </td>
                        {writable && (
                          <td>
                            <button
                              type="button"
                              className="btn small-button"
                              onClick={() =>
                                void handleInvalidateScreening(row, item)
                              }
                            >
                              Anular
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
    </section>
  );
}

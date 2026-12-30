import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, CircleNotch, Clock, Plus } from "@phosphor-icons/react";
import {
  completeCarePlanAction,
  getRemoteCarePlanHistory,
  listCarePlanActions,
  listCarePlanGoals,
  listCarePlanReviews,
  visibleClinical,
  type CarePlanActionState,
  type CarePlanGoalState,
  type CarePlanReviewState,
  type CarePlanState,
  type ConditionState,
  type EncounterState,
  type EntityView,
  type TreatmentPhase,
} from "../../shared/api/clinical";
import {
  ALTERNATIVE_LABEL_LABELS,
  CARE_GOAL_EVALUATION_LABELS,
  CARE_GOAL_KIND_LABELS,
  CARE_PLAN_STATUS_LABELS,
  CLINICAL_LIFECYCLE_LABELS,
  TREATMENT_PHASE_LABELS,
  groupPlanAlternatives,
  isCarePlanClosed,
  isProvisionalOverdueLocal,
  partitionCareActions,
  partitionCarePlans,
  sortCareReviews,
} from "./care-helpers";
import {
  CareActionCompleteModal,
  CareActionEditorModal,
  CareGoalEditorModal,
  CareGoalEvaluateModal,
  CareInvalidateModal,
  CarePlanEditorModal,
  CarePlanStatusModal,
  CareReviewModal,
  type CareInvalidateTarget,
} from "./ClinicalCarePlanModals";
import { civilToday } from "../appointments/presentation";
import { clinicalErrorMessage } from "./presentation";
import { baseOfClinical, formatClinicalKnownDate, type ChartSectionId } from "./record-helpers";

interface Props {
  patientId: string;
  patientName: string;
  zone: string;
  writable: boolean;
  dentistryModuleActive?: boolean;
  canReadEncounters: boolean;
  canReadConditions: boolean;
  encounters: EntityView<EncounterState>[];
  conditions: EntityView<ConditionState>[];
  rows: EntityView<CarePlanState>[];
  error: string | null;
  selectedId: string | null;
  onSelectId: (id: string | null) => void;
  onJumpToRecord: (section: ChartSectionId, recordId: string) => void;
  onChanged: () => Promise<void>;
}

function careBadgeTone(status: CarePlanState["planStatus"]): "blue" | "amber" | "neutral" {
  if (status === "active") return "blue";
  if (status === "suspended") return "amber";
  return "neutral";
}

/** T27 · Planes de cuidados con objetivos, evaluaciones, acciones, revisiones y transiciones de estado. */
export default function ClinicalCarePlansSection({
  patientId,
  patientName,
  zone,
  writable,
  dentistryModuleActive = true,
  canReadEncounters,
  canReadConditions,
  encounters,
  conditions,
  rows,
  error,
  selectedId,
  onSelectId,
  onJumpToRecord,
  onChanged,
}: Props) {
  const [goals, setGoals] = useState<EntityView<CarePlanGoalState>[]>([]);
  const [actions, setActions] = useState<EntityView<CarePlanActionState>[]>([]);
  const [reviews, setReviews] = useState<EntityView<CarePlanReviewState>[]>([]);
  const [childrenLoading, setChildrenLoading] = useState(false);
  const [childrenError, setChildrenError] = useState<string | null>(null);

  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlanRow, setEditingPlanRow] = useState<EntityView<CarePlanState> | null>(null);
  const [statusModalOpen, setStatusModalOpen] = useState(false);

  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [editingGoalRow, setEditingGoalRow] = useState<EntityView<CarePlanGoalState> | null>(null);
  const [evaluatingGoalRow, setEvaluatingGoalRow] =
    useState<EntityView<CarePlanGoalState> | null>(null);

  const [actionModalOpen, setActionModalOpen] = useState(false);
  const [editingActionRow, setEditingActionRow] =
    useState<EntityView<CarePlanActionState> | null>(null);
  const [completingActionRow, setCompletingActionRow] =
    useState<EntityView<CarePlanActionState> | null>(null);
  const [inlineCompletingId, setInlineCompletingId] = useState<string | null>(null);
  const inlineBusyRef = useRef(false);

  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [invalidateTarget, setInvalidateTarget] = useState<CareInvalidateTarget | null>(null);

  const [remoteHistory, setRemoteHistory] = useState<Record<string, unknown>[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [phaseFilter, setPhaseFilter] = useState<"all" | TreatmentPhase>("all");

  const selectedRow =
    rows.find((r) => visibleClinical(r)?.planId === selectedId) ?? null;
  const selectedPlan = selectedRow ? visibleClinical(selectedRow) : null;
  const activePatientIdRef = useRef(patientId);
  activePatientIdRef.current = patientId;
  const childrenGenRef = useRef(0);
  const historyGenRef = useRef(0);

  const loadChildren = useCallback(async () => {
    const targetPatient = patientId;
    const gen = ++childrenGenRef.current;
    if (!targetPatient || !selectedId) {
      setGoals([]);
      setActions([]);
      setReviews([]);
      return;
    }
    setChildrenLoading(true);
    setChildrenError(null);
    try {
      const [g, a, r] = await Promise.all([
        listCarePlanGoals(targetPatient, selectedId) as Promise<EntityView<CarePlanGoalState>[]>,
        listCarePlanActions(targetPatient, selectedId) as Promise<EntityView<CarePlanActionState>[]>,
        listCarePlanReviews(targetPatient, selectedId) as Promise<EntityView<CarePlanReviewState>[]>,
      ]);
      if (gen !== childrenGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setGoals(g);
      setActions(a);
      setReviews(r);
    } catch (err: unknown) {
      if (gen !== childrenGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setChildrenError(clinicalErrorMessage(err));
    } finally {
      if (gen === childrenGenRef.current && activePatientIdRef.current === targetPatient) {
        setChildrenLoading(false);
      }
    }
  }, [patientId, selectedId]);

  useEffect(() => {
    setRemoteHistory(null);
    setHistoryLoading(false);
    setHistoryError(null);
    void loadChildren();
  }, [loadChildren]);

  async function loadPlanHistory(open: boolean) {
    if (!open || !selectedId || remoteHistory !== null || historyLoading) return;
    const targetPatient = patientId;
    const gen = ++historyGenRef.current;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const response = (await getRemoteCarePlanHistory(targetPatient, selectedId)) as
        | { items?: Record<string, unknown>[] }
        | Record<string, unknown>[];
      if (gen !== historyGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setRemoteHistory(Array.isArray(response) ? response : response.items ?? []);
    } catch (err: unknown) {
      if (gen !== historyGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setHistoryError(clinicalErrorMessage(err));
    } finally {
      if (gen === historyGenRef.current && activePatientIdRef.current === targetPatient) {
        setHistoryLoading(false);
      }
    }
  }

  async function handleInlineCompleteAction(actRow: EntityView<CarePlanActionState>, actionId: string) {
    if (inlineBusyRef.current || inlineCompletingId !== null) return;
    const base = baseOfClinical(actRow);
    if (!base) return;
    inlineBusyRef.current = true;
    setInlineCompletingId(actionId);
    setChildrenError(null);
    try {
      await completeCarePlanAction(actionId, base, new Date().toISOString(), null);
      await loadChildren();
    } catch (err: unknown) {
      setChildrenError(clinicalErrorMessage(err));
    } finally {
      inlineBusyRef.current = false;
      setInlineCompletingId(null);
    }
  }

  const showPhaseFilter =
    dentistryModuleActive ||
    rows.some((r) => Boolean(visibleClinical(r)?.treatmentPhase));
  const filteredRows =
    !showPhaseFilter || phaseFilter === "all"
      ? rows
      : rows.filter((r) => visibleClinical(r)?.treatmentPhase === phaseFilter);
  const { open: openPlans, past: pastPlans } = partitionCarePlans(filteredRows);
  const validGoals = goals.filter((r) => {
    const g = visibleClinical(r);
    return g !== null && g.recordStatus !== "entered-in-error";
  });
  const { pending: pendingActions, completed: completedActions } = partitionCareActions(actions);
  const orderedReviews = sortCareReviews(reviews);
  const editable = Boolean(writable && selectedPlan && !isCarePlanClosed(selectedPlan));

  const linkedEncounter =
    selectedPlan?.encounterId && canReadEncounters
      ? encounters
          .map((r) => visibleClinical(r))
          .find((e) => e?.encounterId === selectedPlan.encounterId) ?? null
      : null;

  const linkedCondition =
    selectedPlan?.conditionId && canReadConditions
      ? conditions
          .map((r) => visibleClinical(r))
          .find((c) => c?.conditionId === selectedPlan.conditionId) ?? null
      : null;

  function renderPlanListGroup(heading: string, entries: EntityView<CarePlanState>[]) {
    if (entries.length === 0) return null;
    return (
      <section className="care-list-group">
        <h3>{heading}</h3>
        <ul className="chart-record-list">
          {entries.map((row) => {
            const plan = visibleClinical(row);
            if (!plan) return null;
            return (
              <li key={plan.planId}>
                <button
                  type="button"
                  className="btn chart-record-button"
                  onClick={() => onSelectId(plan.planId)}
                >
                  <span className="chart-record-meta">
                    <span className="group">
                      <strong>{plan.title}</strong>
                      {plan.treatmentPhase && (
                        <span className="badge" data-tone="neutral">
                          {TREATMENT_PHASE_LABELS[plan.treatmentPhase]}
                        </span>
                      )}
                      {plan.alternativeLabel && (
                        <span
                          className="badge"
                          data-tone={plan.isSelectedAlternative ? "blue" : "neutral"}
                        >
                          {ALTERNATIVE_LABEL_LABELS[plan.alternativeLabel]}
                          {plan.isSelectedAlternative ? " · Elegida" : ""}
                        </span>
                      )}
                      {isProvisionalOverdueLocal(plan, civilToday(zone)) && (
                        <span className="badge" data-tone="amber">
                          <Clock size={14} aria-hidden="true" /> Provisional vencido
                        </span>
                      )}
                    </span>
                    {plan.purpose && (
                      <span className="small muted">{plan.purpose}</span>
                    )}
                  </span>
                  <span className="care-row-end">
                    <span className="badge" data-tone={careBadgeTone(plan.planStatus)}>
                      {CARE_PLAN_STATUS_LABELS[plan.planStatus]}
                    </span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    );
  }

  return (
    <section className="chart-section-panel card" aria-labelledby="clinical-section-title">
      <div className="clinical-history-head">
        <h2 id="clinical-section-title" tabIndex={-1}>
          Planes de cuidados
        </h2>
        {selectedRow ? (
          <button
            type="button"
            className="btn btn--subtle small-button"
            onClick={() => onSelectId(null)}
          >
            Volver a la lista
          </button>
        ) : (
          writable && (
            <button
              type="button"
              className="btn btn--primary small-button"
              onClick={() => {
                setEditingPlanRow(null);
                setPlanModalOpen(true);
              }}
            >
              <Plus size={14} aria-hidden="true" />
              Nuevo plan
            </button>
          )
        )}
      </div>

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {!selectedRow && showPhaseFilter && (
        <div className="clinical-filter" role="group" aria-label="Filtrar por fase biológica">
          <button
            type="button"
            className="btn small-button"
            aria-pressed={phaseFilter === "all"}
            onClick={() => setPhaseFilter("all")}
          >
            Todas las fases
          </button>
          {(Object.keys(TREATMENT_PHASE_LABELS) as TreatmentPhase[]).map((phase) => (
            <button
              key={phase}
              type="button"
              className="btn small-button"
              aria-pressed={phaseFilter === phase}
              onClick={() => setPhaseFilter(phase)}
            >
              {TREATMENT_PHASE_LABELS[phase]}
            </button>
          ))}
        </div>
      )}

      {selectedRow && selectedPlan ? (
        <article
          id="clinical-detail"
          className="care-detail"
          aria-labelledby="clinical-detail-title"
        >
          <div className="clinical-history-head">
            <div className="od-field">
              <div className="group">
                <h3 className="care-text" id="clinical-detail-title" tabIndex={-1}>
                  {selectedPlan.title}
                </h3>
              </div>
              {selectedPlan.purpose && (
                <p className="care-text muted">{selectedPlan.purpose}</p>
              )}
            </div>
            <span className="badge" data-tone={careBadgeTone(selectedPlan.planStatus)}>
              {CARE_PLAN_STATUS_LABELS[selectedPlan.planStatus]}
            </span>
          </div>

          <dl className="clinical-entry-fields">
            {!isCarePlanClosed(selectedPlan) && (
              <div>
                <dt>Próxima revisión</dt>
                <dd>
                  {(() => {
                    const nextDate = orderedReviews[0]
                      ? visibleClinical(orderedReviews[0])?.nextReviewDate
                      : null;
                    return nextDate
                      ? formatClinicalKnownDate(nextDate, zone)
                      : "Sin fecha programada";
                  })()}
                </dd>
              </div>
            )}
            {selectedPlan.startDate && (
              <div>
                <dt>Inicio</dt>
                <dd>{formatClinicalKnownDate(selectedPlan.startDate, zone)}</dd>
              </div>
            )}
            {selectedPlan.expectedEndDate && (
              <div>
                <dt>Fin previsto</dt>
                <dd>{formatClinicalKnownDate(selectedPlan.expectedEndDate, zone)}</dd>
              </div>
            )}
            {selectedPlan.statusReason && (
              <div>
                <dt>Motivo del estado</dt>
                <dd>{selectedPlan.statusReason}</dd>
              </div>
            )}
            {selectedPlan.treatmentPhase && (
              <div>
                <dt>Fase biológica</dt>
                <dd>{TREATMENT_PHASE_LABELS[selectedPlan.treatmentPhase]}</dd>
              </div>
            )}
            {selectedPlan.clinicalLifecycleStatus && (
              <div>
                <dt>Ciclo clínico</dt>
                <dd>
                  {CLINICAL_LIFECYCLE_LABELS[selectedPlan.clinicalLifecycleStatus]}
                  {isProvisionalOverdueLocal(selectedPlan, civilToday(zone)) ? " · Provisional vencido" : ""}
                </dd>
              </div>
            )}
            {selectedPlan.provisionalDueDate && (
              <div>
                <dt>Vencimiento provisional</dt>
                <dd className="tabular-nums">
                  {formatClinicalKnownDate(selectedPlan.provisionalDueDate, zone)}
                </dd>
              </div>
            )}
          </dl>

          {selectedPlan.alternativeGroupId && (
            <section className="care-block" aria-label="Comparativa clínica Plan A/B/C">
              <h4>Comparativa clínica de alternativas (sin finanzas)</h4>
              <ul className="care-entries">
                {groupPlanAlternatives(rows, selectedPlan.alternativeGroupId).map((alt) => (
                  <li key={alt.planId}>
                    <span>
                      <strong>
                        {alt.alternativeLabel
                          ? ALTERNATIVE_LABEL_LABELS[alt.alternativeLabel]
                          : "Alternativa"}
                      </strong>
                      : {alt.title}
                    </span>
                    <span
                      className="badge"
                      data-tone={alt.isSelectedAlternative ? "blue" : "neutral"}
                    >
                      {alt.isSelectedAlternative ? "Elegida" : "Descartada / en evaluación"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {linkedEncounter && (
            <button
              type="button"
              className="btn btn--subtle small-button clinical-context-link"
              onClick={() => onJumpToRecord("encounters", linkedEncounter.encounterId)}
            >
              Ver atención vinculada
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}
          {linkedCondition && (
            <button
              type="button"
              className="btn btn--subtle small-button clinical-context-link"
              onClick={() => onJumpToRecord("conditions", linkedCondition.conditionId)}
            >
              Ver condición vinculada ({linkedCondition.name})
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}

          {childrenLoading && (
            <p className="small muted" role="status">
              <CircleNotch size={14} className="spin" aria-hidden="true" /> Cargando detalles del plan…
            </p>
          )}
          {childrenError && (
            <p className="notice" role="alert">
              {childrenError}
            </p>
          )}

          <section className="care-block" aria-labelledby="care-goals-title">
            <div className="clinical-history-head">
              <h4 id="care-goals-title">Objetivos</h4>
              {editable && (
                <button
                  type="button"
                  className="btn small-button"
                  onClick={() => {
                    setEditingGoalRow(null);
                    setGoalModalOpen(true);
                  }}
                >
                  <Plus size={14} aria-hidden="true" />
                  Añadir objetivo
                </button>
              )}
            </div>
            {validGoals.length === 0 ? (
              <p className="small muted">Aún no se han registrado objetivos.</p>
            ) : (
              <ul className="care-entries">
                {validGoals.map((goalRow) => {
                  const g = visibleClinical(goalRow);
                  if (!g) return null;
                  const meta = [
                    CARE_GOAL_KIND_LABELS[g.goalKind],
                    g.dueDate ? `Plazo · ${formatClinicalKnownDate(g.dueDate, zone)}` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <li key={g.goalId}>
                      <div className="od-field">
                        <div className="group">
                          <strong className="care-text">{g.description}</strong>
                          {goalRow.provisional && (
                            <span className="badge" data-tone="amber">
                              Local
                            </span>
                          )}
                        </div>
                        <p className="small muted">{meta}</p>
                        {(g.expectedResult || g.targetValue !== null) && (
                          <p className="clinical-prose">
                            {[
                              g.targetValue !== null && g.targetValue !== undefined
                                ? `Meta: ${g.targetValue}${g.unit ? ` ${g.unit}` : ""}`
                                : "",
                              g.expectedResult ?? "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        )}
                        <div className="group">
                          <span className="badge" data-tone="neutral">
                            {CARE_GOAL_EVALUATION_LABELS[g.evaluationStatus]}
                          </span>
                          {g.evaluationNote && (
                            <span className="small muted">{g.evaluationNote}</span>
                          )}
                        </div>
                      </div>
                      {editable && (
                        <div className="group">
                          <button
                            type="button"
                            className="btn btn--subtle small-button"
                            onClick={() => {
                              setEditingGoalRow(goalRow);
                              setGoalModalOpen(true);
                            }}
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            className="btn small-button"
                            onClick={() => setEvaluatingGoalRow(goalRow)}
                          >
                            Evaluar
                          </button>
                          <button
                            type="button"
                            className="btn btn--subtle small-button"
                            onClick={() =>
                              setInvalidateTarget({
                                kind: "goal",
                                row: goalRow,
                                title: g.description,
                              })
                            }
                          >
                            Anular
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="care-block" aria-labelledby="care-actions-title">
            <div className="clinical-history-head">
              <h4 id="care-actions-title">Acciones pendientes</h4>
              {editable && (
                <button
                  type="button"
                  className="btn small-button"
                  onClick={() => {
                    setEditingActionRow(null);
                    setActionModalOpen(true);
                  }}
                >
                  <Plus size={14} aria-hidden="true" />
                  Añadir acción
                </button>
              )}
            </div>
            {pendingActions.length === 0 ? (
              <p className="small muted">Sin acciones pendientes.</p>
            ) : (
              <ul className="care-entries">
                {pendingActions.map((actRow) => {
                  const a = visibleClinical(actRow);
                  if (!a) return null;
                  const linkedGoal = a.goalId
                    ? validGoals
                        .map((gr) => visibleClinical(gr))
                        .find((g) => g?.goalId === a.goalId)
                    : null;
                  return (
                    <li key={a.actionId}>
                      <div className="od-field">
                        <div className="group">
                          <strong className="care-text">{a.description}</strong>
                          {actRow.provisional && (
                            <span className="badge" data-tone="amber">
                              Local
                            </span>
                          )}
                        </div>
                        {linkedGoal && (
                          <span className="small muted">
                            Objetivo · {linkedGoal.description}
                          </span>
                        )}
                        {a.dueDate && (
                          <span className="small muted">
                            Fecha prevista · {formatClinicalKnownDate(a.dueDate, zone)}
                          </span>
                        )}
                      </div>
                      {editable && (
                        <div className="group">
                          <button
                            type="button"
                            className="btn btn--subtle small-button"
                            onClick={() => {
                              setEditingActionRow(actRow);
                              setActionModalOpen(true);
                            }}
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            className="btn btn--primary small-button"
                            disabled={inlineCompletingId !== null}
                            onClick={() => void handleInlineCompleteAction(actRow, a.actionId)}
                          >
                            <Check size={14} aria-hidden="true" />
                            {inlineCompletingId === a.actionId ? "Completando…" : "Completar"}
                          </button>
                          <button
                            type="button"
                            className="btn btn--subtle small-button"
                            disabled={inlineCompletingId !== null}
                            onClick={() => setCompletingActionRow(actRow)}
                          >
                            Con nota…
                          </button>
                          <button
                            type="button"
                            className="btn btn--subtle small-button"
                            onClick={() =>
                              setInvalidateTarget({
                                kind: "action",
                                row: actRow,
                                title: a.description,
                              })
                            }
                          >
                            Anular
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {completedActions.length > 0 && (
              <details className="care-disclosure">
                <summary>Acciones completadas ({completedActions.length})</summary>
                <ul className="care-entries">
                  {completedActions.map((actRow) => {
                    const a = visibleClinical(actRow);
                    if (!a) return null;
                    return (
                      <li key={a.actionId}>
                        <div className="od-field">
                          <strong className="care-text">{a.description}</strong>
                          {a.completedAt && (
                            <span className="small muted">
                              Completada · {formatClinicalKnownDate(a.completedAt, zone)}
                            </span>
                          )}
                          {a.completionNote && (
                            <span className="small muted">{a.completionNote}</span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </details>
            )}
          </section>

          <section className="care-block" aria-labelledby="care-reviews-title">
            <div className="clinical-history-head">
              <h4 id="care-reviews-title">Revisiones</h4>
              {editable && (
                <button
                  type="button"
                  className="btn btn--primary small-button"
                  onClick={() => setReviewModalOpen(true)}
                >
                  Registrar revisión
                </button>
              )}
            </div>
            {orderedReviews.length === 0 ? (
              <p className="small muted">Aún no se han registrado revisiones.</p>
            ) : (
              <ol className="care-entries">
                {orderedReviews.map((revRow) => {
                  const r = visibleClinical(revRow);
                  if (!r) return null;
                  return (
                    <li key={r.reviewId}>
                      <div className="od-field">
                        <p className="small muted">
                          <time dateTime={r.reviewedAt}>
                            {formatClinicalKnownDate(r.reviewedAt, zone)}
                          </time>
                        </p>
                        <p className="care-text">{r.summary}</p>
                        {r.findings && <p className="small muted">{r.findings}</p>}
                        {r.nextReviewDate && (
                          <p className="small muted">
                            Próxima revisión acordada ·{" "}
                            {formatClinicalKnownDate(r.nextReviewDate, zone)}
                          </p>
                        )}
                      </div>
                      {editable && (
                        <button
                          type="button"
                          className="btn btn--subtle small-button"
                          onClick={() =>
                            setInvalidateTarget({
                              kind: "review",
                              row: revRow,
                              title: r.summary,
                            })
                          }
                        >
                          Anular
                        </button>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          {editable && (
            <div className="group care-block care-management">
              <button
                type="button"
                className="btn btn--subtle small-button"
                onClick={() => {
                  setEditingPlanRow(selectedRow);
                  setPlanModalOpen(true);
                }}
              >
                Editar plan
              </button>
              <button
                type="button"
                className="btn btn--subtle small-button"
                onClick={() => setStatusModalOpen(true)}
              >
                Cambiar estado
              </button>
              <button
                type="button"
                className="btn btn--danger small-button"
                onClick={() =>
                  setInvalidateTarget({
                    kind: "plan",
                    row: selectedRow,
                    title: selectedPlan.title,
                  })
                }
              >
                Anular por error
              </button>
            </div>
          )}

          <details
            className="clinical-version-history"
            onToggle={(e) => void loadPlanHistory(e.currentTarget.open)}
          >
            <summary>Historial de versiones en línea</summary>
            <div className="clinical-version-content">
              {historyLoading && (
                <p className="small muted" role="status">
                  <CircleNotch size={14} className="spin" aria-hidden="true" /> Consultando historial…
                </p>
              )}
              {historyError && (
                <p className="small muted" role="alert">
                  {historyError}
                </p>
              )}
              {remoteHistory && remoteHistory.length === 0 && (
                <p className="small muted">Sin cambios remotos registrados.</p>
              )}
              {remoteHistory && remoteHistory.length > 0 && (
                <ol>
                  {remoteHistory.map((entry, idx) => (
                    <li key={idx} className="small">
                      Versión {String(entry.version ?? idx + 1)} ·{" "}
                      {String(entry.planStatus ?? "")}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </details>
        </article>
      ) : openPlans.length === 0 && pastPlans.length === 0 ? (
        <p className="clinical-empty muted">
          Aún no hay planes de cuidados para este paciente.
        </p>
      ) : (
        <>
          {renderPlanListGroup("Planes abiertos", openPlans)}
          {renderPlanListGroup("Planes cerrados o cancelados", pastPlans)}
        </>
      )}

      <CarePlanEditorModal
        open={planModalOpen}
        patientId={patientId}
        patientName={patientName}
        zone={zone}
        encounters={encounters}
        conditions={conditions}
        canReadEncounters={canReadEncounters}
        canReadConditions={canReadConditions}
        dentistryModuleActive={dentistryModuleActive}
        existingPlans={rows}
        editingRow={editingPlanRow}
        onClose={() => setPlanModalOpen(false)}
        onSaved={async (savedId) => {
          await onChanged();
          if (savedId) onSelectId(savedId);
        }}
      />

      <CarePlanStatusModal
        open={statusModalOpen}
        planRow={selectedRow}
        onClose={() => setStatusModalOpen(false)}
        onSaved={onChanged}
      />

      {selectedPlan && (
        <>
          <CareGoalEditorModal
            open={goalModalOpen}
            planId={selectedPlan.planId}
            patientId={patientId}
            zone={zone}
            planTitle={selectedPlan.title}
            editingRow={editingGoalRow}
            onClose={() => setGoalModalOpen(false)}
            onSaved={loadChildren}
          />
          <CareGoalEvaluateModal
            open={evaluatingGoalRow !== null}
            planTitle={selectedPlan.title}
            goalRow={evaluatingGoalRow}
            onClose={() => setEvaluatingGoalRow(null)}
            onSaved={loadChildren}
          />
          <CareActionEditorModal
            open={actionModalOpen}
            planId={selectedPlan.planId}
            patientId={patientId}
            zone={zone}
            planTitle={selectedPlan.title}
            goals={goals}
            editingRow={editingActionRow}
            onClose={() => setActionModalOpen(false)}
            onSaved={loadChildren}
          />
          <CareActionCompleteModal
            open={completingActionRow !== null}
            actionRow={completingActionRow}
            onClose={() => setCompletingActionRow(null)}
            onCompleted={loadChildren}
          />
          <CareReviewModal
            open={reviewModalOpen}
            planId={selectedPlan.planId}
            patientId={patientId}
            planTitle={selectedPlan.title}
            onClose={() => setReviewModalOpen(false)}
            onSaved={loadChildren}
          />
        </>
      )}

      <CareInvalidateModal
        target={invalidateTarget}
        onClose={() => setInvalidateTarget(null)}
        onInvalidated={async (wasPlan) => {
          if (wasPlan) {
            onSelectId(null);
            await onChanged();
          } else {
            await loadChildren();
          }
        }}
      />
    </section>
  );
}

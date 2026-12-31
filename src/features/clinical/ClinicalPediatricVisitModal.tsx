import { FormEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Lock } from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import {
  PediatricReasonField,
  PediatricVisitFollowUpStep,
  PediatricVisitVitalsStep,
} from "./ClinicalPediatricVisitSteps";
import { getBookingContext } from "../../shared/api/appointments";
import {
  createEncounter,
  listEncounters,
  recordImmunization,
  recordMeasurement,
  visibleClinical,
  type EncounterLinkInput,
  type EncounterState,
  type EntityView,
  type ImmunizationState,
} from "../../shared/api/clinical";
import {
  listPatientContacts,
  visibleOf,
  type RelationshipView,
} from "../../shared/api/patients";
import { formatAdministrativeExactAge } from "../patients/directory-helpers";
import { clinicalErrorMessage } from "./presentation";
import { formatClinicalKnownDate, isValidClinicalDate } from "./record-helpers";
import {
  buildPediatricEncounterPayload,
  civilAgeYearsOn,
  getPediatricReasonPresets,
  hasPediatricVisitClinicalContent,
  resolvePediatricVisitProfile,
  validatePediatricBatchMeasurements,
} from "./pediatric-helpers";
import {
  encounterLinkFromRow,
  fromLocalDateTimeInput,
  toLocalDateTimeInput,
} from "./visit-helpers";

interface Props {
  open: boolean;
  patientId: string;
  patientName?: string;
  zone: string;
  birthDate: string | null;
  isFirstVisit: boolean;
  initialEncounterKind?: "well_child" | "morbidity";
  canWriteMeasurements: boolean;
  canReadImmunizations: boolean;
  canWriteImmunizations: boolean;
  canMarkConfidential?: boolean;
  immunizations: EntityView<ImmunizationState>[];
  previousNextAction?: string;
  previousNextDate?: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

/** T06 · Consulta pediátrica dual (Niño Sano / Morbilidad) con somatometría en lote y reintento idempotente. */
export default function ClinicalPediatricVisitModal({
  open,
  patientId,
  zone,
  birthDate,
  isFirstVisit,
  initialEncounterKind = "well_child",
  canWriteMeasurements,
  canReadImmunizations,
  canWriteImmunizations,
  canMarkConfidential = false,
  immunizations,
  previousNextAction,
  previousNextDate,
  onClose,
  onSaved,
}: Props) {
  const formId = useId();
  const [encounterKind, setEncounterKind] = useState<"well_child" | "morbidity">(
    initialEncounterKind,
  );
  const [professionalId, setProfessionalId] = useState("");
  const [contacts, setContacts] = useState<RelationshipView[]>([]);
  const [informantContactId, setInformantContactId] = useState("");
  const [occurredAt, setOccurredAt] = useState("");
  const [reason, setReason] = useState("");
  const [historyPresentIllness, setHistoryPresentIllness] = useState("");
  const [feeding, setFeeding] = useState("");
  const [findings, setFindings] = useState("");
  const [development, setDevelopment] = useState("");
  const [assessment, setAssessment] = useState("");
  const [indications, setIndications] = useState("");
  const [nextDate, setNextDate] = useState("");
  const [nextAction, setNextAction] = useState("");
  const [isAdolescentConfidential, setIsAdolescentConfidential] = useState(false);

  // Optional ICE / SOCRATES structured aids
  const [iceIdeas, setIceIdeas] = useState("");
  const [iceConcerns, setIceConcerns] = useState("");
  const [iceExpectations, setIceExpectations] = useState("");
  const [whyNowNote, setWhyNowNote] = useState("");
  const [socratesSummary, setSocratesSummary] = useState("");

  // Batch somatometry & vitals
  const [weightKg, setWeightKg] = useState("");
  const [heightOrLengthCm, setHeightOrLengthCm] = useState("");
  const [heightMode, setHeightMode] = useState<"length" | "height">("length");
  const [headCircumferenceCm, setHeadCircumferenceCm] = useState("");
  const [temperatureC, setTemperatureC] = useState("");
  const [heartRateBpm, setHeartRateBpm] = useState("");
  const [respiratoryRateRpm, setRespiratoryRateRpm] = useState("");
  const [systolicMmhg, setSystolicMmhg] = useState("");
  const [diastolicMmhg, setDiastolicMmhg] = useState("");

  // Optional vaccine review
  const [vaccineReview, setVaccineReview] = useState("");
  const [vaccineName, setVaccineName] = useState("");
  const [vaccineDate, setVaccineDate] = useState("");

  // Idempotent retry state across partial failures
  const [completedSteps, setCompletedSteps] = useState<Set<string>>(new Set());
  const [stepIndex, setStepIndex] = useState(0);
  const stepPanelRef = useRef<HTMLDivElement | null>(null);
  const createdOpIdRef = useRef<string | null>(null);
  const createdEncounterIdRef = useRef<string | null>(null);
  const createdLinkRef = useRef<EncounterLinkInput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busyRef = useRef(false);

  const steps = useMemo(
    () =>
      canWriteMeasurements
        ? ([
            { id: "soap", label: "Consulta y SOAP" },
            { id: "vitals", label: "Somatometría y vitales" },
            { id: "followup", label: "Seguimiento y vacunas" },
          ] as const)
        : ([
            { id: "soap", label: "Consulta y SOAP" },
            { id: "followup", label: "Seguimiento y vacunas" },
          ] as const),
    [canWriteMeasurements],
  );
  const safeStepIndex = Math.min(stepIndex, steps.length - 1);
  const currentStep = steps[safeStepIndex];
  const isLastStep = safeStepIndex === steps.length - 1;

  const occDayForProfile =
    occurredAt.slice(0, 10) || new Date().toISOString().slice(0, 10);
  const visitProfile = useMemo(
    () => resolvePediatricVisitProfile(birthDate, occDayForProfile),
    [birthDate, occDayForProfile],
  );
  const patientAgeLabel = birthDate
    ? formatAdministrativeExactAge(birthDate, occDayForProfile)
    : null;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const nowIso = new Date().toISOString();
    const initialProfile = resolvePediatricVisitProfile(birthDate, nowIso.slice(0, 10));
    setStepIndex(0);
    setError(null);
    setEncounterKind(initialEncounterKind);
    setCompletedSteps(new Set());
    createdOpIdRef.current = null;
    createdEncounterIdRef.current = null;
    createdLinkRef.current = null;
    setProfessionalId("");
    setContacts([]);
    setInformantContactId("");
    setOccurredAt(toLocalDateTimeInput(nowIso, zone));
    setReason("");
    setHistoryPresentIllness("");
    setFeeding("");
    setFindings("");
    setDevelopment("");
    setAssessment("");
    setIndications("");
    setNextDate("");
    setNextAction("");
    setIsAdolescentConfidential(false);
    setIceIdeas("");
    setIceConcerns("");
    setIceExpectations("");
    setWhyNowNote("");
    setSocratesSummary("");
    setWeightKg("");
    setHeightOrLengthCm("");
    setHeightMode(initialProfile.defaultHeightMode);
    setHeadCircumferenceCm("");
    setTemperatureC("");
    setHeartRateBpm("");
    setRespiratoryRateRpm("");
    setSystolicMmhg("");
    setDiastolicMmhg("");
    setVaccineReview("");
    setVaccineName("");
    setVaccineDate("");

    void getBookingContext()
      .then((ctx) => {
        if (cancelled) return;
        const firstProf = ctx.professionals.find((p) => p.accepted?.status === "active")
          ?.accepted?.professionalId;
        if (firstProf) setProfessionalId(firstProf);
      })
      .catch(() => {});

    void listPatientContacts({ patientId, status: "active" })
      .then((rows) => {
        if (cancelled) return;
        const views = rows
          .map((r) => visibleOf(r))
          .filter((v): v is RelationshipView => v !== null && v.relationship.status === "active");
        setContacts(views);
        const guardian = views.find((v) => v.relationship.isResponsibleContact);
        if (guardian) setInformantContactId(guardian.relationship.contactPersonId);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [open, patientId, zone, birthDate, initialEncounterKind]);

  const validVaccines = immunizations
    .map((r) => visibleClinical(r))
    .filter((v): v is ImmunizationState => v !== null && v.recordStatus !== "entered-in-error")
    .slice(0, 3);

  async function resolveEncounterLink(opId: string | null): Promise<EncounterLinkInput | null> {
    if (createdLinkRef.current) return createdLinkRef.current;
    if (!opId) return null;
    try {
      const list = (await listEncounters(patientId)) as EntityView<EncounterState>[];
      const match = list.find(
        (row) =>
          row.provisional?.operationId === opId ||
          (row.accepted !== null &&
            createdEncounterIdRef.current !== null &&
            row.accepted.state.encounterId === createdEncounterIdRef.current),
      );
      const link = encounterLinkFromRow(match);
      if (link) createdLinkRef.current = link;
      return link;
    } catch {
      return null;
    }
  }

  function validateSoapStep(): { ok: true; occurredIso: string; occDay: string } | { ok: false; message: string } {
    const occurredIso = fromLocalDateTimeInput(occurredAt, zone);
    if (!occurredIso || Date.parse(occurredIso) > Date.now()) {
      return { ok: false, message: "Indica una fecha y hora válida (ya ocurrida) para la consulta." };
    }
    const occDay = occurredAt.slice(0, 10);
    if (encounterKind === "well_child" && isFirstVisit) {
      const years = civilAgeYearsOn(birthDate, occDay);
      if (years === null || years < 0 || years >= 18) {
        return {
          ok: false,
          message:
            "El primer control Niño Sano requiere fecha de nacimiento y edad pediátrica (<18 años).",
        };
      }
    }
    return { ok: true, occurredIso, occDay };
  }

  function validateVitalsStep() {
    return canWriteMeasurements
      ? validatePediatricBatchMeasurements({
          weightKg,
          heightOrLengthCm,
          heightMode,
          headCircumferenceCm,
          temperatureC,
          heartRateBpm,
          respiratoryRateRpm,
          systolicMmhg,
          diastolicMmhg,
        })
      : ({ ok: true as const, items: [] });
  }

  function validateFollowUpStep(occDay: string): string | null {
    if (nextDate.trim() && (!isValidClinicalDate(nextDate.trim()) || nextDate.trim() < occDay)) {
      return "Indica una fecha de próximo control igual o posterior a esta consulta.";
    }
    if (canWriteImmunizations && (vaccineName.trim() || vaccineDate.trim())) {
      if (!vaccineName.trim()) return "Indica el nombre de la vacuna declarada.";
      if (!isValidClinicalDate(vaccineDate.trim())) return "Indica una fecha válida para la dosis.";
      if (birthDate && vaccineDate.trim() < birthDate) {
        return "La fecha de la vacuna no puede ser anterior al nacimiento.";
      }
      if (vaccineDate.trim() > occDay) {
        return "La fecha de la vacuna no puede ser posterior a la consulta.";
      }
    }
    return null;
  }

  function goToStep(nextIndex: number) {
    if (saving || nextIndex === safeStepIndex) return;
    if (nextIndex > safeStepIndex) {
      if (currentStep.id === "soap") {
        const soap = validateSoapStep();
        if (!soap.ok) {
          setError(soap.message);
          return;
        }
      } else if (currentStep.id === "vitals") {
        const vitals = validateVitalsStep();
        if (!vitals.ok) {
          setError(vitals.message);
          return;
        }
      }
    }
    setError(null);
    setStepIndex(nextIndex);
    requestAnimationFrame(() => {
      stepPanelRef.current?.focus({ preventScroll: true });
    });
  }

  function handleFormSubmit(event: FormEvent) {
    event.preventDefault();
    if (!isLastStep) {
      goToStep(safeStepIndex + 1);
      return;
    }
    void submitVisit();
  }

  async function submitVisit() {
    if (busyRef.current) return;

    const soap = validateSoapStep();
    if (!soap.ok) {
      setStepIndex(0);
      setError(soap.message);
      return;
    }
    const { occurredIso, occDay } = soap;

    const batchCheck = validateVitalsStep();
    if (!batchCheck.ok) {
      const vitalsIdx = steps.findIndex((s) => s.id === "vitals");
      if (vitalsIdx >= 0) setStepIndex(vitalsIdx);
      setError(batchCheck.message);
      return;
    }

    const followUpErr = validateFollowUpStep(occDay);
    if (followUpErr) {
      setStepIndex(steps.length - 1);
      setError(followUpErr);
      return;
    }

    if (
      !completedSteps.has("encounter") &&
      !hasPediatricVisitClinicalContent({
        historyPresentIllness,
        findings,
        assessment,
        indications,
        feeding,
        development,
        nextDate,
        nextAction,
        vaccineReview,
        vaccineName,
        vaccineDate,
        iceIdeas,
        iceConcerns,
        iceExpectations,
        whyNowNote,
        socratesSummary,
        measurementsCount: batchCheck.items.length,
      })
    ) {
      setError(
        "Registra al menos un dato clínico (historia actual, hallazgos, valoración, plan, mediciones, vacunas o seguimiento) antes de guardar.",
      );
      return;
    }

    if (!professionalId) {
      setStepIndex(0);
      setError("No hay un profesional activo disponible para registrar la atención.");
      return;
    }

    busyRef.current = true;
    setSaving(true);
    setError(null);

    const nextDone = new Set(completedSteps);
    try {
      if (!nextDone.has("encounter")) {
        const payload = buildPediatricEncounterPayload({
          patientId,
          attendingProfessionalId: professionalId,
          occurredAt: occurredIso,
          capturedAtLocal: new Date().toISOString(),
          encounterKind,
          informantContactId: informantContactId || null,
          reason,
          historyPresentIllness,
          findings,
          assessment,
          indications,
          nextDate,
          nextAction,
          feeding,
          development,
          vaccineReview,
          iceIdeas,
          iceConcerns,
          iceExpectations,
          whyNowNote,
          socratesSummary,
          isAdolescentConfidential: canMarkConfidential && isAdolescentConfidential,
        });
        const outcome = await createEncounter(payload);
        if (outcome !== "noChanges" && "saved" in outcome) {
          createdOpIdRef.current = outcome.saved.operationId;
          try {
            const list = (await listEncounters(patientId)) as EntityView<EncounterState>[];
            const createdRow = list.find((r) => r.provisional?.operationId === outcome.saved.operationId);
            if (createdRow?.provisional?.state.encounterId) {
              createdEncounterIdRef.current = createdRow.provisional.state.encounterId;
            }
          } catch {
            // best effort
          }
        }
        nextDone.add("encounter");
        setCompletedSteps(new Set(nextDone));
      }

      const encLink = await resolveEncounterLink(createdOpIdRef.current);
      if (
        createdOpIdRef.current &&
        !encLink &&
        (batchCheck.items.some((i) => !nextDone.has(i.stepKey)) ||
          (canWriteImmunizations &&
            vaccineName.trim() &&
            vaccineDate.trim() &&
            !nextDone.has("vaccine")))
      ) {
        throw new Error(
          "No se pudo enlazar la atención recién creada con las mediciones pendientes.",
        );
      }

      for (const item of batchCheck.items) {
        if (nextDone.has(item.stepKey)) continue;
        await recordMeasurement({
          patientId,
          encounter: encLink,
          kind: item.kind,
          measuredAt: occurredIso,
          capturedAtLocal: new Date().toISOString(),
          method: null,
          bodySite: null,
          value: item.value,
          systolicValue: item.systolicValue,
          diastolicValue: item.diastolicValue,
          unit: item.unit,
        });
        nextDone.add(item.stepKey);
        setCompletedSteps(new Set(nextDone));
      }

      if (
        canWriteImmunizations &&
        vaccineName.trim() &&
        vaccineDate.trim() &&
        !nextDone.has("vaccine")
      ) {
        await recordImmunization({
          patientId,
          encounter: encLink,
          vaccineName: vaccineName.trim(),
          recordKind: "reported",
          sourceType: "related_person",
          occurrenceDate: vaccineDate.trim(),
          capturedAtLocal: new Date().toISOString(),
        });
        nextDone.add("vaccine");
        setCompletedSteps(new Set(nextDone));
      }

      await onSaved();
      onClose();
    } catch (err: unknown) {
      setCompletedSteps(new Set(nextDone));
      setError(
        `${clinicalErrorMessage(err)} Los pasos ya guardados (${nextDone.size}) se conservarán sin duplicar al reintentar.`,
      );
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  const encounterLocked = completedSteps.has("encounter");

  function handleRequestClose() {
    if (saving) return;
    if (completedSteps.size > 0) {
      void onSaved();
    }
    onClose();
  }

  return (
    <Modal
      open={open}
      title={
        encounterKind === "morbidity"
          ? "Consulta de Morbilidad"
          : isFirstVisit
            ? "Consulta Niño Sano (primer control)"
            : "Consulta Niño Sano"
      }
      onClose={handleRequestClose}
      maxWidth={820}
      closedBy={saving ? "none" : "any"}
      footer={
        <>
          {safeStepIndex === 0 ? (
            <button type="button" className="btn" onClick={handleRequestClose} disabled={saving}>
              Cancelar
            </button>
          ) : (
            <button
              type="button"
              className="btn"
              disabled={saving}
              onClick={() => goToStep(safeStepIndex - 1)}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              Atrás
            </button>
          )}
          <div className="profile-wizard-footer-actions">
            {!isLastStep ? (
              <>
                <button
                  type="button"
                  className="btn"
                  disabled={saving}
                  onClick={() => void submitVisit()}
                >
                  {saving ? "Guardando…" : "Guardar"}
                </button>
                <button
                  type="submit"
                  form={`${formId}-pediatric`}
                  className="btn btn--primary"
                  disabled={saving}
                >
                  Siguiente
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </>
            ) : (
              <button
                type="submit"
                form={`${formId}-pediatric`}
                className="btn btn--primary"
                disabled={saving}
              >
                {saving
                  ? "Guardando…"
                  : encounterKind === "morbidity"
                    ? "Guardar consulta"
                    : "Guardar control"}
              </button>
            )}
          </div>
        </>
      }
    >
      <div className="patient-wizard-body">
        <ol className="patient-wizard-steps" aria-label="Pasos de la consulta pediátrica">
          {steps.map((step, idx) => {
            const isCurrent = idx === safeStepIndex;
            const isDone = idx < safeStepIndex;
            return (
              <li
                key={step.id}
                className={`patient-wizard-step${isCurrent ? " is-current" : ""}${isDone ? " is-done" : ""}`}
                aria-current={isCurrent ? "step" : undefined}
              >
                <button
                  type="button"
                  className="patient-wizard-step-btn"
                  disabled={saving || isCurrent}
                  onClick={() => goToStep(idx)}
                >
                  <span className="patient-wizard-step-num tabular" aria-hidden="true">
                    {isDone ? <Check size={14} /> : idx + 1}
                  </span>
                  <span>{step.label}</span>
                </button>
              </li>
            );
          })}
        </ol>

        <form
          id={`${formId}-pediatric`}
          className="clinical-editor-form"
          onSubmit={handleFormSubmit}
          noValidate
        >
          {encounterLocked && (
            <p className="notice small" role="status">
              Atención guardada localmente. Reintenta para completar solo los pasos pendientes sin duplicar registros.
            </p>
          )}

          {error && (
            <p className="notice" role="alert">
              {error}
            </p>
          )}

          {(previousNextAction || previousNextDate) && (
            <p className="notice">
              <strong>Acuerdo anterior:</strong> {previousNextAction || "Control"}
              {previousNextDate ? ` · ${formatClinicalKnownDate(previousNextDate, zone)}` : ""}
            </p>
          )}

          <div ref={stepPanelRef} className="profile-wizard-step-panel" tabIndex={-1}>
            {currentStep.id === "soap" && (
              <>
                <div className="pediatric-visit-kind-bar">
                  <div className="pediatric-tabs" role="group" aria-label="Tipo de consulta pediátrica">
                    <button
                      type="button"
                      className="btn small-button"
                      aria-pressed={encounterKind === "well_child"}
                      disabled={saving || encounterLocked}
                      onClick={() => {
                        if (getPediatricReasonPresets(encounterKind, visitProfile.stage).includes(reason)) {
                          setReason("");
                        }
                        setEncounterKind("well_child");
                      }}
                    >
                      Consulta Niño Sano
                    </button>
                    <button
                      type="button"
                      className="btn small-button"
                      aria-pressed={encounterKind === "morbidity"}
                      disabled={saving || encounterLocked}
                      onClick={() => {
                        if (getPediatricReasonPresets(encounterKind, visitProfile.stage).includes(reason)) {
                          setReason("");
                        }
                        setEncounterKind("morbidity");
                      }}
                    >
                      Consulta de Morbilidad
                    </button>
                  </div>
                  {visitProfile.stageShortLabel && (
                    <span className="pediatric-visit-stage-hint">
                      {visitProfile.stageShortLabel}
                      {patientAgeLabel ? ` · ${patientAgeLabel}` : ""}
                    </span>
                  )}
                </div>

                <fieldset className="clinical-editor-grid" disabled={encounterLocked || saving}>
                  <legend className="sr-only">Fecha e informante de la consulta</legend>
                  <div className="field">
                    <label htmlFor={`${formId}-occurred`}>Fecha y hora</label>
                    <DatePicker
                      id={`${formId}-occurred`}
                      mode="datetime"
                      timeZone={zone}
                      required
                      value={occurredAt}
                      onChange={setOccurredAt}
                    />
                  </div>

                  <div className="field">
                    <label htmlFor={`${formId}-informant`}>Informante / acompañante</label>
                    <Select
                      id={`${formId}-informant`}
                      value={informantContactId}
                      disabled={encounterLocked || saving}
                      onChange={(e) => setInformantContactId(e.target.value)}
                    >
                      <option value="">Sin especificar</option>
                      {contacts.map((c) => (
                        <option key={c.relationship.contactPersonId} value={c.relationship.contactPersonId}>
                          {c.contactFullName}
                          {c.relationship.isResponsibleContact ? " (Representante legal)" : ""}
                        </option>
                      ))}
                    </Select>
                  </div>
                </fieldset>

                <fieldset className="clinical-editor-group" disabled={encounterLocked || saving}>
                  <legend>Registro SOAP</legend>
                  <PediatricReasonField
                    formId={formId}
                    encounterKind={encounterKind}
                    ageStage={visitProfile.stage}
                    value={reason}
                    onChange={setReason}
                    disabled={encounterLocked || saving}
                    resetKey={open}
                  />

                  <div className="clinical-editor-grid">
                    <div className="field">
                      <label htmlFor={`${formId}-hpi`}>Historia actual (opcional)</label>
                      <textarea
                        id={`${formId}-hpi`}
                        rows={2}
                        maxLength={2000}
                        value={historyPresentIllness}
                        onChange={(e) => setHistoryPresentIllness(e.target.value)}
                        placeholder="Evolución de síntomas o resumen del intervalo"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`${formId}-findings`}>Hallazgos / examen (opcional)</label>
                      <textarea
                        id={`${formId}-findings`}
                        rows={2}
                        maxLength={2000}
                        value={findings}
                        onChange={(e) => setFindings(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`${formId}-assessment`}>Valoración / impresión (opcional)</label>
                      <textarea
                        id={`${formId}-assessment`}
                        rows={2}
                        maxLength={2000}
                        value={assessment}
                        onChange={(e) => setAssessment(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`${formId}-indications`}>Plan e indicaciones (opcional)</label>
                      <textarea
                        id={`${formId}-indications`}
                        rows={2}
                        maxLength={2000}
                        value={indications}
                        onChange={(e) => setIndications(e.target.value)}
                      />
                    </div>
                  </div>

                  {encounterKind === "well_child" && visitProfile.showEarlyChildhoodPrimary && (
                    <div className="clinical-editor-grid">
                      <div className="field">
                        <label htmlFor={`${formId}-feeding`}>Alimentación (opcional)</label>
                        <input
                          id={`${formId}-feeding`}
                          type="text"
                          maxLength={500}
                          value={feeding}
                          onChange={(e) => setFeeding(e.target.value)}
                          placeholder={visitProfile.feedingPlaceholder}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor={`${formId}-development`}>Desarrollo (opcional)</label>
                        <input
                          id={`${formId}-development`}
                          type="text"
                          maxLength={500}
                          value={development}
                          onChange={(e) => setDevelopment(e.target.value)}
                          placeholder={visitProfile.developmentPlaceholder}
                        />
                      </div>
                    </div>
                  )}

                  {canMarkConfidential && visitProfile.showConfidentialPrimary && (
                    <label className="checkbox-row" htmlFor={`${formId}-confidential`}>
                      <input
                        id={`${formId}-confidential`}
                        type="checkbox"
                        checked={isAdolescentConfidential}
                        onChange={(e) => setIsAdolescentConfidential(e.target.checked)}
                      />
                      <span className="pediatric-confidential-text">
                        <Lock size={14} aria-hidden="true" />
                        <span>Confidencial adolescente (LOPNNA) — oculto a asistentes</span>
                      </span>
                    </label>
                  )}

                  {((encounterKind === "well_child" && !visitProfile.showEarlyChildhoodPrimary) ||
                    (canMarkConfidential && !visitProfile.showConfidentialPrimary)) && (
                    <details
                      className="care-disclosure"
                      open={
                        Boolean(
                          (encounterKind === "well_child" &&
                            !visitProfile.showEarlyChildhoodPrimary &&
                            (feeding.trim() || development.trim())) ||
                            (canMarkConfidential &&
                              !visitProfile.showConfidentialPrimary &&
                              isAdolescentConfidential),
                        ) || undefined
                      }
                    >
                      <summary>Opciones avanzadas</summary>
                      <div className="fields">
                        {encounterKind === "well_child" && !visitProfile.showEarlyChildhoodPrimary && (
                          <div className="clinical-editor-grid">
                            <div className="field">
                              <label htmlFor={`${formId}-feeding`}>Alimentación (opcional)</label>
                              <input
                                id={`${formId}-feeding`}
                                type="text"
                                maxLength={500}
                                value={feeding}
                                onChange={(e) => setFeeding(e.target.value)}
                                placeholder={visitProfile.feedingPlaceholder}
                              />
                            </div>
                            <div className="field">
                              <label htmlFor={`${formId}-development`}>Desarrollo (opcional)</label>
                              <input
                                id={`${formId}-development`}
                                type="text"
                                maxLength={500}
                                value={development}
                                onChange={(e) => setDevelopment(e.target.value)}
                                placeholder={visitProfile.developmentPlaceholder}
                              />
                            </div>
                          </div>
                        )}
                        {canMarkConfidential && !visitProfile.showConfidentialPrimary && (
                          <label className="checkbox-row" htmlFor={`${formId}-confidential`}>
                            <input
                              id={`${formId}-confidential`}
                              type="checkbox"
                              checked={isAdolescentConfidential}
                              onChange={(e) => setIsAdolescentConfidential(e.target.checked)}
                            />
                            <span className="pediatric-confidential-text">
                              <Lock size={14} aria-hidden="true" />
                              <span>Confidencial adolescente (LOPNNA) — oculto a asistentes</span>
                            </span>
                          </label>
                        )}
                      </div>
                    </details>
                  )}
                </fieldset>
              </>
            )}

            {currentStep.id === "vitals" && (
              <PediatricVisitVitalsStep
                formId={formId}
                visitProfile={visitProfile}
                weightKg={weightKg}
                onWeightKgChange={setWeightKg}
                heightOrLengthCm={heightOrLengthCm}
                onHeightOrLengthCmChange={setHeightOrLengthCm}
                heightMode={heightMode}
                onHeightModeChange={setHeightMode}
                headCircumferenceCm={headCircumferenceCm}
                onHeadCircumferenceCmChange={setHeadCircumferenceCm}
                temperatureC={temperatureC}
                onTemperatureCChange={setTemperatureC}
                heartRateBpm={heartRateBpm}
                onHeartRateBpmChange={setHeartRateBpm}
                respiratoryRateRpm={respiratoryRateRpm}
                onRespiratoryRateRpmChange={setRespiratoryRateRpm}
                systolicMmhg={systolicMmhg}
                onSystolicMmhgChange={setSystolicMmhg}
                diastolicMmhg={diastolicMmhg}
                onDiastolicMmhgChange={setDiastolicMmhg}
              />
            )}

            {currentStep.id === "followup" && (
              <PediatricVisitFollowUpStep
                formId={formId}
                zone={zone}
                encounterLocked={encounterLocked}
                saving={saving}
                nextDate={nextDate}
                onNextDateChange={setNextDate}
                nextAction={nextAction}
                onNextActionChange={setNextAction}
                canReadImmunizations={canReadImmunizations}
                canWriteImmunizations={canWriteImmunizations}
                validVaccines={validVaccines}
                vaccineReview={vaccineReview}
                onVaccineReviewChange={setVaccineReview}
                vaccineName={vaccineName}
                onVaccineNameChange={setVaccineName}
                vaccineDate={vaccineDate}
                onVaccineDateChange={setVaccineDate}
                iceIdeas={iceIdeas}
                onIceIdeasChange={setIceIdeas}
                iceConcerns={iceConcerns}
                onIceConcernsChange={setIceConcerns}
                iceExpectations={iceExpectations}
                onIceExpectationsChange={setIceExpectations}
                whyNowNote={whyNowNote}
                onWhyNowNoteChange={setWhyNowNote}
                socratesSummary={socratesSummary}
                onSocratesSummaryChange={setSocratesSummary}
              />
            )}
          </div>
        </form>
      </div>
    </Modal>
  );
}

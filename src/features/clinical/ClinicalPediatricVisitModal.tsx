import { FormEvent, useEffect, useId, useRef, useState } from "react";
import { Lock } from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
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
import { clinicalErrorMessage } from "./presentation";
import { formatClinicalKnownDate, isValidClinicalDate } from "./record-helpers";
import {
  ageDaysOn,
  buildPediatricEncounterPayload,
  civilAgeYearsOn,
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
  const createdOpIdRef = useRef<string | null>(null);
  const createdEncounterIdRef = useRef<string | null>(null);
  const createdLinkRef = useRef<EncounterLinkInput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busyRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const nowIso = new Date().toISOString();
    const days = ageDaysOn(birthDate, nowIso.slice(0, 10));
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
    setHeightMode(days !== null && days > 730 ? "height" : "length");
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

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;

    const occurredIso = fromLocalDateTimeInput(occurredAt, zone);
    if (!occurredIso || Date.parse(occurredIso) > Date.now()) {
      setError("Indica una fecha y hora válida (ya ocurrida) para la consulta.");
      return;
    }
    const occDay = occurredAt.slice(0, 10);

    if (encounterKind === "well_child" && isFirstVisit) {
      const years = civilAgeYearsOn(birthDate, occDay);
      if (years === null || years < 0 || years >= 18) {
        setError(
          "El primer control Niño Sano requiere fecha de nacimiento y edad pediátrica (<18 años).",
        );
        return;
      }
    }

    if (nextDate.trim() && (!isValidClinicalDate(nextDate.trim()) || nextDate.trim() < occDay)) {
      setError("Indica una fecha de próximo control igual o posterior a esta consulta.");
      return;
    }

    const batchCheck = canWriteMeasurements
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
      : { ok: true as const, items: [] };
    if (!batchCheck.ok) {
      setError(batchCheck.message);
      return;
    }

    if (canWriteImmunizations && (vaccineName.trim() || vaccineDate.trim())) {
      if (!vaccineName.trim()) {
        setError("Indica el nombre de la vacuna declarada.");
        return;
      }
      if (!isValidClinicalDate(vaccineDate.trim())) {
        setError("Indica una fecha válida para la dosis.");
        return;
      }
      if (birthDate && vaccineDate.trim() < birthDate) {
        setError("La fecha de la vacuna no puede ser anterior al nacimiento.");
        return;
      }
      if (vaccineDate.trim() > occDay) {
        setError("La fecha de la vacuna no puede ser posterior a la consulta.");
        return;
      }
    }

    if (!professionalId) {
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
      onClose={() => {
        if (saving) return;
        if (completedSteps.size > 0) {
          void onSaved();
        }
        onClose();
      }}
      maxWidth={720}
    >
      <form
        id={`${formId}-pediatric`}
        className="clinical-editor-form"
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
      >
        <div className="toolbar" role="group" aria-label="Tipo de consulta pediátrica">
          <button
            type="button"
            className={`btn small-button${encounterKind === "well_child" ? " btn--primary" : ""}`}
            aria-pressed={encounterKind === "well_child"}
            disabled={saving || encounterLocked}
            onClick={() => setEncounterKind("well_child")}
          >
            Consulta Niño Sano
          </button>
          <button
            type="button"
            className={`btn small-button${encounterKind === "morbidity" ? " btn--primary" : ""}`}
            aria-pressed={encounterKind === "morbidity"}
            disabled={saving || encounterLocked}
            onClick={() => setEncounterKind("morbidity")}
          >
            Consulta de Morbilidad
          </button>
        </div>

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
          <div className="field">
            <label htmlFor={`${formId}-reason`}>Motivo de consulta</label>
            <input
              id={`${formId}-reason`}
              type="text"
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                encounterKind === "morbidity"
                  ? "Ej. Fiebre de 48 h, tos productiva"
                  : "Control de niño sano"
              }
            />
          </div>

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

          <div className="clinical-editor-grid">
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

          {canMarkConfidential && (
            <div className="notice small" role="status">
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={isAdolescentConfidential}
                  onChange={(e) => setIsAdolescentConfidential(e.target.checked)}
                />
                <span>
                  <Lock size={14} aria-hidden="true" /> Marcar como confidencial adolescente (LOPNNA) — independiente del tipo de consulta y oculto a asistentes
                </span>
              </label>
            </div>
          )}

          {encounterKind === "well_child" && (
            <div className="clinical-editor-grid">
              <div className="field">
                <label htmlFor={`${formId}-feeding`}>Alimentación (opcional)</label>
                <input
                  id={`${formId}-feeding`}
                  type="text"
                  maxLength={500}
                  value={feeding}
                  onChange={(e) => setFeeding(e.target.value)}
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
                />
              </div>
            </div>
          )}
        </fieldset>

        {canWriteMeasurements && (
          <fieldset className="clinical-editor-group">
            <legend>Somatometría y signos vitales en lote (opcional)</legend>
            <div className="clinical-editor-grid">
              <div className="field">
                <label htmlFor={`${formId}-weight`}>Peso (kg)</label>
                <input
                  id={`${formId}-weight`}
                  type="text"
                  inputMode="decimal"
                  className="tabular-nums"
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                  placeholder="Ej. 8.4"
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-height`}>
                  {heightMode === "length" ? "Longitud (cm)" : "Talla de pie (cm)"}
                </label>
                <div className="group">
                  <input
                    id={`${formId}-height`}
                    type="text"
                    inputMode="decimal"
                    className="tabular-nums"
                    value={heightOrLengthCm}
                    onChange={(e) => setHeightOrLengthCm(e.target.value)}
                    placeholder={heightMode === "length" ? "Ej. 68.5" : "Ej. 102.0"}
                  />
                  <Select
                    aria-label="Modalidad de longitud o talla"
                    value={heightMode}
                    onChange={(e) => setHeightMode(e.target.value as "length" | "height")}
                  >
                    <option value="length">Longitud</option>
                    <option value="height">Talla</option>
                  </Select>
                </div>
              </div>
              <div className="field">
                <label htmlFor={`${formId}-hc`}>Perímetro cefálico (cm)</label>
                <input
                  id={`${formId}-hc`}
                  type="text"
                  inputMode="decimal"
                  className="tabular-nums"
                  value={headCircumferenceCm}
                  onChange={(e) => setHeadCircumferenceCm(e.target.value)}
                  placeholder="Ej. 43.2"
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-temp`}>Temperatura (°C)</label>
                <input
                  id={`${formId}-temp`}
                  type="text"
                  inputMode="decimal"
                  className="tabular-nums"
                  value={temperatureC}
                  onChange={(e) => setTemperatureC(e.target.value)}
                  placeholder="Ej. 36.8"
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-hr`}>FC (lpm)</label>
                <input
                  id={`${formId}-hr`}
                  type="text"
                  inputMode="decimal"
                  className="tabular-nums"
                  value={heartRateBpm}
                  onChange={(e) => setHeartRateBpm(e.target.value)}
                  placeholder="Ej. 110"
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-rr`}>FR (rpm)</label>
                <input
                  id={`${formId}-rr`}
                  type="text"
                  inputMode="decimal"
                  className="tabular-nums"
                  value={respiratoryRateRpm}
                  onChange={(e) => setRespiratoryRateRpm(e.target.value)}
                  placeholder="Ej. 28"
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-sbp`}>PA sistólica (mmHg)</label>
                <input
                  id={`${formId}-sbp`}
                  type="text"
                  inputMode="decimal"
                  className="tabular-nums"
                  value={systolicMmhg}
                  onChange={(e) => setSystolicMmhg(e.target.value)}
                  placeholder="Ej. 95"
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-dbp`}>PA diastólica (mmHg)</label>
                <input
                  id={`${formId}-dbp`}
                  type="text"
                  inputMode="decimal"
                  className="tabular-nums"
                  value={diastolicMmhg}
                  onChange={(e) => setDiastolicMmhg(e.target.value)}
                  placeholder="Ej. 60"
                />
              </div>
            </div>
          </fieldset>
        )}

        <details className="care-disclosure">
          <summary>Ayudas clínicas ICE y SOCRATES / OLDCARTS (opcional)</summary>
          <div className="fields">
            <div className="clinical-editor-grid">
              <div className="field">
                <label htmlFor={`${formId}-ice-ideas`}>Ideas (ICE)</label>
                <input
                  id={`${formId}-ice-ideas`}
                  type="text"
                  maxLength={500}
                  value={iceIdeas}
                  onChange={(e) => setIceIdeas(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-ice-concerns`}>Preocupaciones (ICE)</label>
                <input
                  id={`${formId}-ice-concerns`}
                  type="text"
                  maxLength={500}
                  value={iceConcerns}
                  onChange={(e) => setIceConcerns(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-ice-exp`}>Expectativas (ICE)</label>
                <input
                  id={`${formId}-ice-exp`}
                  type="text"
                  maxLength={500}
                  value={iceExpectations}
                  onChange={(e) => setIceExpectations(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-why-now`}>¿Por qué hoy?</label>
                <input
                  id={`${formId}-why-now`}
                  type="text"
                  maxLength={500}
                  value={whyNowNote}
                  onChange={(e) => setWhyNowNote(e.target.value)}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor={`${formId}-socrates`}>Resumen SOCRATES / OLDCARTS</label>
              <textarea
                id={`${formId}-socrates`}
                rows={2}
                maxLength={1500}
                value={socratesSummary}
                onChange={(e) => setSocratesSummary(e.target.value)}
                placeholder="Inicio, localización, carácter, irradiación, agravantes/atenuantes, tiempo, severidad"
              />
            </div>
          </div>
        </details>

        {canReadImmunizations && (
          <details className="care-disclosure">
            <summary>Revisar vacunas</summary>
            {validVaccines.length > 0 ? (
              <ul className="muted">
                {validVaccines.map((v) => (
                  <li key={v.immunizationId}>
                    {v.vaccineName} · {formatClinicalKnownDate(v.occurrenceDate, zone)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Sin vacunas registradas.</p>
            )}
            <div className="field">
              <label htmlFor={`${formId}-vax-review`}>Observaciones de la revisión (opcional)</label>
              <textarea
                id={`${formId}-vax-review`}
                rows={2}
                value={vaccineReview}
                onChange={(e) => setVaccineReview(e.target.value)}
              />
            </div>
            {canWriteImmunizations && (
              <div className="clinical-editor-grid">
                <div className="field">
                  <label htmlFor={`${formId}-vax-name`}>Vacuna declarada (opcional)</label>
                  <input
                    id={`${formId}-vax-name`}
                    type="text"
                    maxLength={120}
                    value={vaccineName}
                    onChange={(e) => setVaccineName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor={`${formId}-vax-date`}>Fecha de la dosis</label>
                  <DatePicker
                    id={`${formId}-vax-date`}
                    timeZone={zone}
                    value={vaccineDate}
                    onChange={setVaccineDate}
                  />
                </div>
              </div>
            )}
          </details>
        )}

        <fieldset className="clinical-editor-group">
          <legend>Seguimiento</legend>
          <div className="clinical-editor-grid">
            <div className="field">
              <label htmlFor={`${formId}-next-date`}>Fecha del próximo control (opcional)</label>
              <DatePicker
                id={`${formId}-next-date`}
                timeZone={zone}
                value={nextDate}
                onChange={setNextDate}
              />
            </div>
            <div className="field">
              <label htmlFor={`${formId}-next-action`}>Acuerdo o acción pendiente (opcional)</label>
              <input
                id={`${formId}-next-action`}
                type="text"
                maxLength={300}
                value={nextAction}
                onChange={(e) => setNextAction(e.target.value)}
              />
            </div>
          </div>
        </fieldset>

        <p className="muted small">
          Guardar confirma persistencia local, no aceptación remota.
        </p>

        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving
              ? "Guardando…"
              : encounterKind === "morbidity"
                ? "Guardar consulta"
                : "Guardar control"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

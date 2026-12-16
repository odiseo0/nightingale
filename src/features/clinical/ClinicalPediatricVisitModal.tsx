import { FormEvent, useEffect, useId, useRef, useState } from "react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import {
  createEncounter,
  recordImmunization,
  recordMeasurement,
  visibleClinical,
  type EntityView,
  type ImmunizationState,
} from "../../shared/api/clinical";
import { getBookingContext } from "../../shared/api/appointments";
import { clinicalErrorMessage } from "./presentation";
import { formatClinicalKnownDate } from "./record-helpers";
import {
  serializePediatricEncounterFields,
  validatePediatricVisitDraft,
} from "./pediatric-helpers";
import { fromLocalDateTimeInput, toLocalDateTimeInput } from "./visit-helpers";

interface Props {
  open: boolean;
  patientId: string;
  patientName?: string;
  zone: string;
  birthDate: string | null;
  isFirstVisit: boolean;
  canWriteMeasurements: boolean;
  canReadImmunizations: boolean;
  canWriteImmunizations: boolean;
  immunizations: EntityView<ImmunizationState>[];
  previousNextAction?: string;
  previousNextDate?: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

/** T35 · Guardado compuesto recuperable del control pediátrico (encuentro + mediciones + vacuna opcional). */
export default function ClinicalPediatricVisitModal({
  open,
  patientId,
  zone,
  birthDate,
  isFirstVisit,
  canWriteMeasurements,
  canReadImmunizations,
  canWriteImmunizations,
  immunizations,
  previousNextAction,
  previousNextDate,
  onClose,
  onSaved,
}: Props) {
  const formId = useId();
  const [professionalId, setProfessionalId] = useState("");
  const [occurredAt, setOccurredAt] = useState("");
  const [companion, setCompanion] = useState("");
  const [concern, setConcern] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [feeding, setFeeding] = useState("");
  const [development, setDevelopment] = useState("");
  const [vaccineReview, setVaccineReview] = useState("");
  const [vaccineName, setVaccineName] = useState("");
  const [vaccineDate, setVaccineDate] = useState("");
  const [nextDate, setNextDate] = useState("");
  const [nextAction, setNextAction] = useState("");

  // Track completed sub-operations across retries so partial failure never duplicates writes.
  const [completedSteps, setCompletedSteps] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busyRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError(null);
    setCompletedSteps(new Set());
    setProfessionalId("");
    setOccurredAt(toLocalDateTimeInput(new Date().toISOString(), zone));
    setCompanion("");
    setConcern("");
    setWeightKg("");
    setFeeding("");
    setDevelopment("");
    setVaccineReview("");
    setVaccineName("");
    setVaccineDate("");
    setNextDate("");
    setNextAction("");
    void getBookingContext()
      .then((ctx) => {
        if (cancelled) return;
        const firstProf = ctx.professionals.find((p) => p.accepted?.status === "active")
          ?.accepted?.professionalId;
        if (firstProf) setProfessionalId(firstProf);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, patientId, zone]);

  const validVaccines = immunizations
    .map((r) => visibleClinical(r))
    .filter((v): v is ImmunizationState => v !== null && v.recordStatus !== "entered-in-error")
    .slice(0, 3);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;

    const occurredIso = fromLocalDateTimeInput(occurredAt, zone);
    if (!occurredIso) {
      setError("Indica una fecha y hora válida para el control.");
      return;
    }

    const check = validatePediatricVisitDraft({
      occurredAt: occurredAt.trim(),
      birthDate,
      isFirstVisit,
      details: {
        companion,
        feeding,
        development,
        vaccineReview,
        nextDate,
        nextAction,
      },
      weightKg,
      vaccineName,
      vaccineDate,
      canWriteMeasurements,
      canWriteImmunizations,
    });
    if (!check.ok) {
      setError(check.message);
      return;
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
        const fields = serializePediatricEncounterFields(
          {
            companion,
            feeding,
            development,
            vaccineReview,
            nextDate,
            nextAction,
          },
          concern,
        );
        await createEncounter({
          patientId,
          appointmentId: null,
          attendingProfessionalId: professionalId,
          occurredAt: occurredIso,
          endedAt: null,
          capturedAtLocal: new Date().toISOString(),
          reason: fields.reason,
          reasonSourceType: "professional",
          historyPresentIllness: fields.historyPresentIllness,
          findings: fields.findings,
          assessment: fields.assessment,
          indications: fields.indications,
        });
        nextDone.add("encounter");
        setCompletedSteps(new Set(nextDone));
      }

      if (canWriteMeasurements && weightKg.trim() && !nextDone.has("weight")) {
        const weightNumber = Number(weightKg.trim().replace(",", "."));
        await recordMeasurement({
          patientId,
          encounter: null,
          kind: "weight",
          measuredAt: occurredIso,
          capturedAtLocal: new Date().toISOString(),
          method: null,
          bodySite: null,
          value: weightNumber,
          systolicValue: null,
          diastolicValue: null,
          unit: "kg",
        });
        nextDone.add("weight");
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
          encounter: null,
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
        `${clinicalErrorMessage(err)} Los pasos ya guardados (${nextDone.size}) se conservarán al reintentar.`,
      );
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      title={isFirstVisit ? "Registrar primer control pediátrico" : "Registrar control pediátrico"}
      onClose={() => {
        if (!saving) onClose();
      }}
      maxWidth={640}
    >
      <form
        id={`${formId}-pediatric`}
        className="clinical-editor-form"
        onSubmit={handleSubmit}
        noValidate
      >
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

        <div className="clinical-editor-grid">
          <div className="field">
            <label htmlFor={`${formId}-occurred`}>Fecha y hora del control</label>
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
            <label htmlFor={`${formId}-companion`}>Acompañante (opcional)</label>
            <input
              id={`${formId}-companion`}
              type="text"
              maxLength={120}
              value={companion}
              onChange={(e) => setCompanion(e.target.value)}
              placeholder="Nombre y relación"
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor={`${formId}-concern`}>Motivo referido (opcional)</label>
          <input
            id={`${formId}-concern`}
            type="text"
            maxLength={300}
            value={concern}
            onChange={(e) => setConcern(e.target.value)}
            placeholder="Control de niño sano"
          />
        </div>

        {canWriteMeasurements && (
          <div className="field">
            <label htmlFor={`${formId}-weight`}>Peso en kg (opcional)</label>
            <input
              id={`${formId}-weight`}
              type="text"
              inputMode="decimal"
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
              placeholder="Ej. 5.4"
            />
          </div>
        )}

        <div className="clinical-editor-grid">
          <div className="field">
            <label htmlFor={`${formId}-feeding`}>Alimentación (opcional)</label>
            <textarea
              id={`${formId}-feeding`}
              rows={2}
              maxLength={1000}
              value={feeding}
              onChange={(e) => setFeeding(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor={`${formId}-development`}>Desarrollo (opcional)</label>
            <textarea
              id={`${formId}-development`}
              rows={2}
              maxLength={1000}
              value={development}
              onChange={(e) => setDevelopment(e.target.value)}
            />
          </div>
        </div>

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
              <label htmlFor={`${formId}-vax-review`}>
                Observaciones de la revisión (opcional)
              </label>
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
                  <label htmlFor={`${formId}-vax-name`}>
                    Vacuna declarada (opcional)
                  </label>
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
              <label htmlFor={`${formId}-next-date`}>
                Fecha del próximo control (opcional)
              </label>
              <DatePicker
                id={`${formId}-next-date`}
                timeZone={zone}
                value={nextDate}
                onChange={setNextDate}
              />
            </div>
            <div className="field">
              <label htmlFor={`${formId}-next-action`}>
                Acuerdo o acción pendiente (opcional)
              </label>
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

        <p className="muted">
          Guardar confirma persistencia local, no aceptación remota.
        </p>

        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? "Guardando..." : "Guardar control"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

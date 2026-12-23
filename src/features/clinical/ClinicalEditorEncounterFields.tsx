import { Plus, Trash } from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Select from "../../components/primitives/Select";
import type { ProfessionalView } from "../../shared/api/appointments";
import * as api from "../../shared/api/clinical";
import type { MedicationInstructionEntry } from "./care-helpers";
import ClinicalEncounterPediatricFields from "./ClinicalEncounterPediatricFields";
import { formatClinicalKnownDate, SOURCE_TYPE_LABELS } from "./record-helpers";
import {
  formatMeasurementReading,
  MEASUREMENT_DEFINITIONS,
  toLocalDateTimeInput,
  type MeasurementKind,
} from "./visit-helpers";

export interface DraftMeasurementItem {
  kind: MeasurementKind;
  unit: string;
  value: number | null;
  systolicValue: number | null;
  diastolicValue: number | null;
  measuredAtIso: string;
}

interface EligibleVisitOption {
  appointmentId: string;
  startsAt: string;
  serviceName: string;
}

interface ClinicalEditorEncounterFieldsProps {
  editorBaseId: string;
  zone: string;
  isEditing: boolean;
  current: Record<string, unknown> | null;
  defaultOccurredLocal: string;
  activeProfessionals: ProfessionalView[];
  eligibleVisits: EligibleVisitOption[];
  medicationInstructions: MedicationInstructionEntry[];
  canWriteMeasurements: boolean;
  pediatricsModuleActive?: boolean;
  draftMeasurements: DraftMeasurementItem[];
  value: (name: string, fallback?: string) => string;
  set: (name: string, nextValue: string) => void;
  onOpenInstructionModal: (editIndex: number | null) => void;
  onRemoveInstruction: (index: number) => void;
  onOpenMeasurementModal: () => void;
  onRemoveMeasurement: (index: number) => void;
}

export function ClinicalEditorEncounterFields({
  editorBaseId,
  zone,
  isEditing,
  current,
  defaultOccurredLocal,
  activeProfessionals,
  eligibleVisits,
  medicationInstructions,
  canWriteMeasurements,
  pediatricsModuleActive = false,
  draftMeasurements,
  value,
  set,
  onOpenInstructionModal,
  onRemoveInstruction,
  onOpenMeasurementModal,
  onRemoveMeasurement,
}: ClinicalEditorEncounterFieldsProps) {
  return (
    <>
      <fieldset className="clinical-editor-group">
        <legend>Datos de la atención</legend>
        {!isEditing && (
          <>
            <label className="field">
              <span>Profesional que atiende</span>
              <Select
                name="attendingProfessionalId"
                value={value("attendingProfessionalId")}
                onChange={(e) => set("attendingProfessionalId", e.target.value)}
                required
              >
                {activeProfessionals.length !== 1 && (
                  <option value="">Selecciona un profesional</option>
                )}
                {activeProfessionals.map((prof) => (
                  <option key={prof.professionalId} value={prof.professionalId}>
                    {prof.publicName}
                  </option>
                ))}
              </Select>
            </label>

            {eligibleVisits.length > 0 && (
              <label className="field">
                <span>
                  Cita vinculada <small>(opcional)</small>
                </span>
                <Select
                  name="appointmentId"
                  value={value("appointmentId")}
                  onChange={(e) => set("appointmentId", e.target.value)}
                >
                  <option value="">Sin cita vinculada</option>
                  {eligibleVisits.map((visit) => (
                    <option key={visit.appointmentId} value={visit.appointmentId}>
                      {formatClinicalKnownDate(visit.startsAt, zone)} · {visit.serviceName}
                    </option>
                  ))}
                </Select>
              </label>
            )}
          </>
        )}

        <div className="field">
          <label htmlFor={`${editorBaseId}-occurred`}>Fecha y hora</label>
          <DatePicker
            id={`${editorBaseId}-occurred`}
            mode="datetime"
            timeZone={zone}
            name="occurredAtLocal"
            value={value("occurredAtLocal", defaultOccurredLocal)}
            onChange={(val) => set("occurredAtLocal", val)}
            required
          />
        </div>

        {isEditing && (
          <div className="field">
            <label htmlFor={`${editorBaseId}-ended`}>
              Fin de la atención <small>(opcional)</small>
            </label>
            <DatePicker
              id={`${editorBaseId}-ended`}
              mode="datetime"
              timeZone={zone}
              name="endedAtLocal"
              value={value(
                "endedAtLocal",
                current?.endedAt
                  ? toLocalDateTimeInput(String(current.endedAt), zone)
                  : "",
              )}
              onChange={(val) => set("endedAtLocal", val)}
            />
          </div>
        )}
      </fieldset>

      <fieldset className="clinical-editor-group">
        <legend>Registro de la atención</legend>
        <label className="field">
          <span>
            Motivo <small>(opcional)</small>
          </span>
          <textarea
            name="reason"
            rows={2}
            maxLength={3000}
            value={value("reason")}
            onChange={(e) => set("reason", e.target.value)}
          />
        </label>

        <label className="field">
          <span>Fuente del motivo</span>
          <Select
            name="reasonSourceType"
            value={value("reasonSourceType", "professional")}
            onChange={(e) => set("reasonSourceType", e.target.value)}
          >
            {(Object.entries(SOURCE_TYPE_LABELS) as [api.SourceType, string][]).map(
              ([srcKey, label]) => (
                <option key={srcKey} value={srcKey}>
                  {label}
                </option>
              ),
            )}
          </Select>
        </label>

        <label className="field">
          <span>
            Historia actual <small>(opcional)</small>
          </span>
          <textarea
            name="historyPresentIllness"
            rows={2}
            maxLength={3000}
            value={value("historyPresentIllness")}
            onChange={(e) => set("historyPresentIllness", e.target.value)}
            placeholder="Relato cronológico de la enfermedad actual"
          />
        </label>

        <label className="field">
          <span>
            Hallazgos <small>(opcional)</small>
          </span>
          <textarea
            name="findings"
            rows={2}
            maxLength={3000}
            value={value("findings")}
            onChange={(e) => set("findings", e.target.value)}
          />
        </label>

        <label className="field">
          <span>
            Valoración <small>(opcional)</small>
          </span>
          <textarea
            name="assessment"
            rows={2}
            maxLength={3000}
            value={value("assessment")}
            onChange={(e) => set("assessment", e.target.value)}
          />
        </label>

        <label className="field">
          <span>
            Indicaciones <small>(opcional)</small>
          </span>
          <textarea
            name="indications"
            rows={2}
            maxLength={3000}
            value={value("indications")}
            onChange={(e) => set("indications", e.target.value)}
          />
        </label>
      </fieldset>

      {(pediatricsModuleActive ||
        value("encounterKind") === "well_child" ||
        value("encounterKind") === "morbidity" ||
        Boolean(
          value("iceIdeas").trim() ||
            value("iceConcerns").trim() ||
            value("iceExpectations").trim() ||
            value("whyNowNote").trim() ||
            value("socratesSummary").trim(),
        )) && (
        <ClinicalEncounterPediatricFields
          encounterKind={value("encounterKind") as "" | api.EncounterKind}
          iceIdeas={value("iceIdeas")}
          iceConcerns={value("iceConcerns")}
          iceExpectations={value("iceExpectations")}
          whyNowNote={value("whyNowNote")}
          socratesSummary={value("socratesSummary")}
          onChangeKind={(v) => set("encounterKind", v)}
          onChangeIceIdeas={(v) => set("iceIdeas", v)}
          onChangeIceConcerns={(v) => set("iceConcerns", v)}
          onChangeIceExpectations={(v) => set("iceExpectations", v)}
          onChangeWhyNowNote={(v) => set("whyNowNote", v)}
          onChangeSocratesSummary={(v) => set("socratesSummary", v)}
        />
      )}

      <section
        className="clinical-draft-section"
        aria-labelledby="draft-instructions-title"
      >
        <div className="clinical-history-head">
          <h3 id="draft-instructions-title">Indicaciones de medicación</h3>
          <button
            type="button"
            className="btn small-button"
            onClick={() => onOpenInstructionModal(null)}
          >
            <Plus size={14} aria-hidden="true" />
            Añadir indicación
          </button>
        </div>
        {medicationInstructions.length > 0 && (
          <ul className="medication-instruction-list">
            {medicationInstructions.map((entry, idx) => (
              <li key={idx}>
                <div className="medication-instruction-content">
                  <strong>{entry.name}</strong>
                  <p className="clinical-prose">{entry.instructions}</p>
                </div>
                <div className="group">
                  <button
                    type="button"
                    className="btn btn--subtle small-button"
                    onClick={() => onOpenInstructionModal(idx)}
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    className="btn btn--subtle small-button"
                    onClick={() => onRemoveInstruction(idx)}
                  >
                    Quitar
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {!isEditing && canWriteMeasurements && (
        <section
          className="clinical-draft-section"
          aria-labelledby="draft-measurements-title"
        >
          <div className="clinical-history-head">
            <h3 id="draft-measurements-title">Mediciones de la atención</h3>
            <button
              type="button"
              className="btn small-button"
              onClick={onOpenMeasurementModal}
            >
              <Plus size={14} aria-hidden="true" />
              Añadir medición
            </button>
          </div>
          {draftMeasurements.length > 0 && (
            <>
              <ol className="clinical-draft-measurements">
                {draftMeasurements.map((m, idx) => {
                  const def = MEASUREMENT_DEFINITIONS[m.kind];
                  return (
                    <li key={idx}>
                      <div>
                        <strong>
                          {def.label} · {formatMeasurementReading(m)} {def.displayUnit}
                        </strong>
                        <p className="small muted">
                          {formatClinicalKnownDate(m.measuredAtIso, zone)}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn btn--subtle small-button"
                        onClick={() => onRemoveMeasurement(idx)}
                      >
                        <Trash size={14} aria-hidden="true" />
                        Quitar
                      </button>
                    </li>
                  );
                })}
              </ol>
              <p className="small muted">Se guardan al registrar la atención.</p>
            </>
          )}
        </section>
      )}
    </>
  );
}

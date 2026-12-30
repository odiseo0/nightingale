import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { CaretRight } from "@phosphor-icons/react";
import Select from "../../components/primitives/Select";
import type { AppointmentState } from "../../shared/api/appointments";
import type { SourceType, SpecialtyTemplateState } from "../../shared/api/clinical";
import { VoiceFieldHeader } from "../voice/VoiceDictationButton";
import { formatClinicalKnownDate } from "./record-helpers";

interface ProgressiveDisclosureProps {
  label: string;
  defaultOpen?: boolean;
  forceOpen?: boolean;
  children: ReactNode;
}

/**
 * Divulgación progresiva accesible con `<details>`/`<summary>` nativo (sin
 * headings dentro de `<summary>`). Regla "Cero datos ocultos": si `forceOpen`
 * es true (existe un valor guardado), se abre automáticamente.
 */
export function ProgressiveDisclosure({
  label,
  defaultOpen = false,
  forceOpen = false,
  children,
}: ProgressiveDisclosureProps) {
  const [open, setOpen] = useState(defaultOpen || forceOpen);
  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);
  return (
    <details
      className="consultation-disclosure"
      open={open}
      onToggle={(event) => setOpen((event.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="consultation-disclosure__summary">
        <CaretRight size={14} aria-hidden="true" className="consultation-disclosure__caret" />
        <span>{label}</span>
      </summary>
      <div className="consultation-disclosure__content">{children}</div>
    </details>
  );
}

interface ConsultationSoapCardProps {
  patientId?: string;
  encounterId?: string | null;
  isEditing: boolean;
  zone: string;
  accountDisplayName?: string | null;
  gpMode: boolean;
  disabled: boolean;
  level2HasSavedData: boolean;
  reason: string;
  hpi: string;
  findings: string;
  showFindingsField: boolean;
  assessment: string;
  indications: string;
  structuredMedicationCount?: number;
  reasonSourceType: SourceType;
  appointmentId: string;
  eligibleAppointments: AppointmentState[];
  occurredAtLocal: string;
  endedAtLocal: string;
  iceIdeas: string;
  iceConcerns: string;
  iceExpectations: string;
  whyNowNote: string;
  socratesSummary: string;
  generalTemplates: Array<SpecialtyTemplateState & { readOnly?: boolean }>;
  templateValues: Record<string, Record<string, string>>;
  onReasonChange: (value: string) => void;
  onHpiChange: (value: string) => void;
  onFindingsChange: (value: string) => void;
  onAssessmentChange: (value: string) => void;
  onIndicationsChange: (value: string) => void;
  onReasonSourceTypeChange: (value: SourceType) => void;
  onAppointmentIdChange: (value: string) => void;
  onOccurredAtLocalChange: (value: string) => void;
  onEndedAtLocalChange: (value: string) => void;
  onIceIdeasChange: (value: string) => void;
  onIceConcernsChange: (value: string) => void;
  onIceExpectationsChange: (value: string) => void;
  onWhyNowNoteChange: (value: string) => void;
  onSocratesSummaryChange: (value: string) => void;
  onTemplateValueChange: (templateId: string, fieldKey: string, value: string) => void;
}

/** Tarjeta SOAP de la consulta unificada con Nivel 1 visible y Nivel 2 auto-expandible. */
export default function ConsultationSoapCard({
  patientId = "",
  encounterId = null,
  isEditing,
  zone,
  accountDisplayName,
  disabled,
  level2HasSavedData,
  reason,
  hpi,
  findings,
  showFindingsField,
  assessment,
  indications,
  structuredMedicationCount = 0,
  reasonSourceType,
  appointmentId,
  eligibleAppointments,
  occurredAtLocal,
  endedAtLocal,
  iceIdeas,
  iceConcerns,
  iceExpectations,
  whyNowNote,
  socratesSummary,
  generalTemplates,
  templateValues,
  onReasonChange,
  onHpiChange,
  onFindingsChange,
  onAssessmentChange,
  onIndicationsChange,
  onReasonSourceTypeChange,
  onAppointmentIdChange,
  onOccurredAtLocalChange,
  onEndedAtLocalChange,
  onIceIdeasChange,
  onIceConcernsChange,
  onIceExpectationsChange,
  onWhyNowNoteChange,
  onSocratesSummaryChange,
  onTemplateValueChange,
}: ConsultationSoapCardProps) {
  const baseId = useId();
  const reasonRef = useRef<HTMLInputElement>(null);
  const hpiRef = useRef<HTMLTextAreaElement>(null);
  const assessmentRef = useRef<HTMLTextAreaElement>(null);
  const indicationsRef = useRef<HTMLTextAreaElement>(null);
  return (
    <section id="consulta-soap" className="consultation-card" aria-labelledby={`${baseId}-soap-title`}>
      <div className="consultation-card__header">
        <h2 id={`${baseId}-soap-title`} className="consultation-card__title">
          {isEditing ? "Consulta médica en edición" : "Nueva consulta médica"}
        </h2>
        {accountDisplayName && (
          <span className="small muted">{accountDisplayName}</span>
        )}
      </div>

      <div className="field">
        <VoiceFieldHeader
          htmlFor={`${baseId}-reason`}
          label="Motivo de consulta"
          targetId="soap-reason"
          targetKind="consultation"
          fieldLabel="Motivo de consulta"
          value={reason}
          onChangeValue={onReasonChange}
          inputRef={reasonRef}
          patientId={patientId || null}
          encounterId={encounterId}
          disabled={disabled}
        />
        <input
          id={`${baseId}-reason`}
          ref={reasonRef}
          type="text"
          maxLength={3000}
          disabled={disabled}
          placeholder="Ej. Control de hipertensión arterial"
          value={reason}
          onChange={(e) => onReasonChange(e.target.value)}
        />
      </div>

      <div className="field">
        <VoiceFieldHeader
          htmlFor={`${baseId}-hpi`}
          label="Enfermedad actual"
          targetId="soap-hpi"
          targetKind="consultation"
          fieldLabel="Enfermedad actual"
          value={hpi}
          onChangeValue={onHpiChange}
          inputRef={hpiRef}
          patientId={patientId || null}
          encounterId={encounterId}
          disabled={disabled}
        />
        <textarea
          id={`${baseId}-hpi`}
          ref={hpiRef}
          rows={3}
          maxLength={4000}
          disabled={disabled}
          placeholder="Evolución, síntomas asociados y contexto…"
          value={hpi}
          onChange={(e) => onHpiChange(e.target.value)}
        />
      </div>

      <div className="field">
        <VoiceFieldHeader
          htmlFor={`${baseId}-assessment`}
          label="Valoración clínica"
          targetId="soap-assessment"
          targetKind="consultation"
          fieldLabel="Valoración clínica"
          value={assessment}
          onChangeValue={onAssessmentChange}
          inputRef={assessmentRef}
          patientId={patientId || null}
          encounterId={encounterId}
          disabled={disabled}
        />
        <textarea
          id={`${baseId}-assessment`}
          ref={assessmentRef}
          rows={2}
          maxLength={4000}
          disabled={disabled}
          placeholder="Análisis e impresión clínica…"
          value={assessment}
          onChange={(e) => onAssessmentChange(e.target.value)}
        />
      </div>

      <div className="field">
        <VoiceFieldHeader
          htmlFor={`${baseId}-indications`}
          label="Plan e indicaciones"
          targetId="soap-indications"
          targetKind="consultation"
          fieldLabel="Plan e indicaciones"
          value={indications}
          onChangeValue={onIndicationsChange}
          inputRef={indicationsRef}
          patientId={patientId || null}
          encounterId={encounterId}
          disabled={disabled}
        />
        <textarea
          id={`${baseId}-indications`}
          ref={indicationsRef}
          rows={2}
          maxLength={4000}
          disabled={disabled}
          placeholder="Medidas generales, tratamiento y signos de alarma…"
          value={indications}
          onChange={(e) => onIndicationsChange(e.target.value)}
        />
        {structuredMedicationCount > 0 && (
          <small className="muted tabular">
            Esta atención conserva {structuredMedicationCount}{" "}
            {structuredMedicationCount === 1
              ? "indicación estructurada de medicación"
              : "indicaciones estructuradas de medicación"}{" "}
            que se mantendrán intactas al guardar.
          </small>
        )}
      </div>

      <ProgressiveDisclosure
        label="Más detalles clínicos (ICE, SOCRATES, cita y campos personalizados)"
        forceOpen={level2HasSavedData}
      >
        {showFindingsField && (
          <div className="field">
            <label htmlFor={`${baseId}-findings`}>Hallazgos previos registrados</label>
            <textarea
              id={`${baseId}-findings`}
              rows={2}
              disabled={disabled}
              value={findings}
              onChange={(e) => onFindingsChange(e.target.value)}
            />
          </div>
        )}
        <div className="settings-grid-2">
          <div className="field">
            <label htmlFor={`${baseId}-source`}>Fuente del motivo</label>
            <Select
              id={`${baseId}-source`}
              value={reasonSourceType}
              disabled={disabled}
              onChange={(e) => onReasonSourceTypeChange(e.target.value as SourceType)}
            >
              <option value="patient">Paciente</option>
              <option value="related_person">Familiar / acompañante</option>
              <option value="professional">Profesional</option>
              <option value="external_document">Documento externo</option>
              <option value="unknown">Sin especificar</option>
            </Select>
          </div>

          <div className="field">
            <label htmlFor={`${baseId}-appt`}>Cita vinculada</label>
            <Select
              id={`${baseId}-appt`}
              value={appointmentId}
              disabled={disabled || isEditing}
              onChange={(e) => onAppointmentIdChange(e.target.value)}
            >
              <option value="">Sin cita vinculada</option>
              {eligibleAppointments.map((st) => (
                <option key={st.appointmentId} value={st.appointmentId}>
                  {formatClinicalKnownDate(st.startsAt, zone)} · {st.serviceName}
                </option>
              ))}
            </Select>
            {isEditing && (
              <small className="muted">El vínculo con la cita se fija al crear la atención.</small>
            )}
          </div>

          <div className="field">
            <label htmlFor={`${baseId}-start`}>Inicio de la atención</label>
            <input
              id={`${baseId}-start`}
              type="datetime-local"
              className="tabular"
              value={occurredAtLocal}
              disabled={disabled}
              onChange={(e) => onOccurredAtLocalChange(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor={`${baseId}-end`}>Fin de la atención (opcional)</label>
            <input
              id={`${baseId}-end`}
              type="datetime-local"
              className="tabular"
              value={endedAtLocal}
              disabled={disabled}
              onChange={(e) => onEndedAtLocalChange(e.target.value)}
            />
          </div>
        </div>

        <div className="settings-grid-2">
          <div className="field">
            <label htmlFor={`${baseId}-ice-ideas`}>Ideas del paciente (ICE)</label>
            <input
              id={`${baseId}-ice-ideas`}
              value={iceIdeas}
              disabled={disabled}
              onChange={(e) => onIceIdeasChange(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor={`${baseId}-ice-concerns`}>Preocupaciones (ICE)</label>
            <input
              id={`${baseId}-ice-concerns`}
              value={iceConcerns}
              disabled={disabled}
              onChange={(e) => onIceConcernsChange(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor={`${baseId}-ice-exp`}>Expectativas (ICE)</label>
            <input
              id={`${baseId}-ice-exp`}
              value={iceExpectations}
              disabled={disabled}
              onChange={(e) => onIceExpectationsChange(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor={`${baseId}-whynow`}>¿Por qué consulta hoy?</label>
            <input
              id={`${baseId}-whynow`}
              value={whyNowNote}
              disabled={disabled}
              onChange={(e) => onWhyNowNoteChange(e.target.value)}
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor={`${baseId}-socrates`}>Resumen semiológico (SOCRATES)</label>
          <textarea
            id={`${baseId}-socrates`}
            rows={2}
            value={socratesSummary}
            disabled={disabled}
            onChange={(e) => onSocratesSummaryChange(e.target.value)}
          />
        </div>

        {generalTemplates.length > 0 && (
          <div className="settings-stack">
            {generalTemplates.map((tpl) => {
              const tplDisabled = disabled || Boolean(tpl.readOnly);
              return (
              <fieldset key={tpl.templateId} className="settings-fieldset">
                <legend className="settings-fieldset-legend">
                  {tpl.name}
                  {tpl.readOnly ? " (solo lectura)" : ""}
                </legend>
                <div className="settings-grid-2">
                  {tpl.fields.map((f) => {
                    const val = templateValues[tpl.templateId]?.[f.fieldKey] ?? "";
                    const fId = `${baseId}-tpl-${tpl.templateId}-${f.fieldKey}`;
                    return (
                      <div key={f.fieldKey} className="field">
                        <label htmlFor={fId}>
                          {f.label}
                          {f.required ? " *" : ""}
                        </label>
                        {f.fieldKind === "boolean" ? (
                          <Select
                            id={fId}
                            value={val}
                            disabled={tplDisabled}
                            required={f.required && !tpl.readOnly}
                            onChange={(e) =>
                              onTemplateValueChange(tpl.templateId, f.fieldKey, e.target.value)
                            }
                          >
                            <option value="">Sin indicar</option>
                            <option value="true">Sí</option>
                            <option value="false">No</option>
                          </Select>
                        ) : (
                          <input
                            id={fId}
                            required={f.required && !tpl.readOnly}
                            className={
                              f.fieldKind === "number" || f.fieldKind === "date_partial"
                                ? "tabular"
                                : undefined
                            }
                            type={
                              f.fieldKind === "number"
                                ? "number"
                                : f.fieldKind === "date_partial"
                                  ? "date"
                                  : "text"
                            }
                            value={val}
                            disabled={tplDisabled}
                            onChange={(e) =>
                              onTemplateValueChange(tpl.templateId, f.fieldKey, e.target.value)
                            }
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </fieldset>
              );
            })}
          </div>
        )}
      </ProgressiveDisclosure>
    </section>
  );
}

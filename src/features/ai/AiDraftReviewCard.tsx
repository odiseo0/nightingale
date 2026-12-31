import { useEffect, useId, useState } from "react";
import {
  Check,
  CircleNotch,
  Lock,
  ShieldCheck,
  Sparkle,
  Trash,
  Warning,
  X,
} from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import TimePicker from "../../components/primitives/TimePicker";
import {
  formatMicroUsd,
  privacyBadgeMeta,
  type AiAddendumDraft,
  type AiDiagnosisDraft,
  type AiDiagnosticOrderDraft,
  type AiDraftBundle,
  type AiEncounterDraft,
  type AiFollowUpDraft,
  type AiMeasurementDraft,
  type AiPrescriptionDraft,
} from "../../shared/api/ai";

export interface SelectedAiDraftPayload {
  encounterDraft: AiEncounterDraft | null;
  addendumDraft: AiAddendumDraft | null;
  measurements: AiMeasurementDraft[];
  diagnoses: AiDiagnosisDraft[];
  prescriptionDraft: AiPrescriptionDraft | null;
  diagnosticOrderDraft: AiDiagnosticOrderDraft | null;
  followUpDraft: AiFollowUpDraft | null;
}

interface Props {
  bundle: AiDraftBundle;
  applying?: boolean;
  canWriteEncounters?: boolean;
  canWriteAddendum?: boolean;
  canWriteMeasurements?: boolean;
  canDraftDocuments?: boolean;
  isConfidentialEncounter?: boolean;
  encounterOnly?: boolean;
  onApply: (selected: SelectedAiDraftPayload) => void | Promise<void>;
  onDismiss: () => void;
}

/**
 * Unified Human-in-the-Loop draft review card (`T30`: `A02` / `R17` / `D43` / `D62`).
 * Never writes directly to SQLite; every section is editable, permission-gated, and opt-in.
 */
export default function AiDraftReviewCard({
  bundle,
  applying = false,
  canWriteEncounters = true,
  canWriteAddendum,
  canWriteMeasurements = true,
  canDraftDocuments = true,
  isConfidentialEncounter = false,
  encounterOnly = false,
  onApply,
  onDismiss,
}: Props) {
  const baseId = useId();
  const isClosedMode = bundle.encounterClosed || bundle.mode === "addendum";
  const canApplyAddendum = canWriteAddendum ?? canWriteEncounters;

  const [applyEncounter, setApplyEncounter] = useState(false);
  const [encounter, setEncounter] = useState<AiEncounterDraft>({
    reason: null,
    hpi: null,
    findings: null,
    assessment: null,
    indications: null,
  });

  const [applyAddendum, setApplyAddendum] = useState(false);
  const [addendumNote, setAddendumNote] = useState("");

  const [measurements, setMeasurements] = useState<AiMeasurementDraft[]>([]);
  const [selectedMeasurements, setSelectedMeasurements] = useState<boolean[]>([]);

  const [diagnoses, setDiagnoses] = useState<AiDiagnosisDraft[]>([]);
  const [selectedDiagnoses, setSelectedDiagnoses] = useState<boolean[]>([]);

  const [applyPrescription, setApplyPrescription] = useState(false);
  const [prescriptionDraft, setPrescriptionDraft] = useState<AiPrescriptionDraft | null>(null);

  const [applyOrder, setApplyOrder] = useState(false);
  const [orderDraft, setOrderDraft] = useState<AiDiagnosticOrderDraft | null>(null);

  const [applyFollowUp, setApplyFollowUp] = useState(false);
  const [followUpDraft, setFollowUpDraft] = useState<AiFollowUpDraft | null>(null);

  useEffect(() => {
    const closed = bundle.encounterClosed || bundle.mode === "addendum";
    setApplyEncounter(!closed && canWriteEncounters && Boolean(bundle.encounterDraft));
    setEncounter(
      bundle.encounterDraft ?? {
        reason: null,
        hpi: null,
        findings: null,
        assessment: null,
        indications: null,
      },
    );
    setApplyAddendum(closed && canApplyAddendum && Boolean(bundle.addendumDraft?.note));
    setAddendumNote(bundle.addendumDraft?.note ?? bundle.rawFallbackText ?? "");
    setMeasurements(bundle.measurements);
    setSelectedMeasurements(bundle.measurements.map(() => canWriteMeasurements));
    setDiagnoses(bundle.diagnoses);
    setSelectedDiagnoses(bundle.diagnoses.map(() => false));
    setApplyPrescription(false);
    setPrescriptionDraft(bundle.prescriptionDraft);
    setApplyOrder(false);
    setOrderDraft(bundle.diagnosticOrderDraft);
    setApplyFollowUp(false);
    setFollowUpDraft(bundle.followUpDraft);
  }, [bundle, canWriteEncounters, canApplyAddendum, canWriteMeasurements]);

  const badge = privacyBadgeMeta(bundle.privacyReport.privacyBadge);
  const docsAllowed = canDraftDocuments && !isConfidentialEncounter && !encounterOnly;

  const hasAnySelection = isClosedMode
    ? canApplyAddendum && applyAddendum && addendumNote.trim().length > 0
    : (canWriteEncounters &&
        applyEncounter &&
        Boolean(
          encounter.reason ||
            encounter.hpi ||
            encounter.findings ||
            encounter.assessment ||
            encounter.indications,
        )) ||
      (!encounterOnly &&
        canWriteMeasurements &&
        selectedMeasurements.some(Boolean)) ||
      (!encounterOnly &&
        canWriteEncounters &&
        selectedDiagnoses.some(Boolean)) ||
      (docsAllowed && applyPrescription && Boolean(prescriptionDraft?.items.length)) ||
      (docsAllowed && applyOrder && Boolean(orderDraft?.items.length)) ||
      (!encounterOnly && applyFollowUp && Boolean(followUpDraft));

  function handleConfirm() {
    if (!hasAnySelection || applying) return;
    if (isClosedMode) {
      void onApply({
        encounterDraft: null,
        addendumDraft:
          canApplyAddendum && applyAddendum && addendumNote.trim()
            ? { note: addendumNote.trim() }
            : null,
        measurements: [],
        diagnoses: [],
        prescriptionDraft: null,
        diagnosticOrderDraft: null,
        followUpDraft: null,
      });
      return;
    }

    void onApply({
      encounterDraft: canWriteEncounters && applyEncounter ? encounter : null,
      addendumDraft: null,
      measurements:
        !encounterOnly && canWriteMeasurements
          ? measurements.filter((_, idx) => selectedMeasurements[idx])
          : [],
      diagnoses:
        !encounterOnly && canWriteEncounters
          ? diagnoses.filter((_, idx) => selectedDiagnoses[idx])
          : [],
      prescriptionDraft: docsAllowed && applyPrescription ? prescriptionDraft : null,
      diagnosticOrderDraft: docsAllowed && applyOrder ? orderDraft : null,
      followUpDraft: !encounterOnly && applyFollowUp ? followUpDraft : null,
    });
  }

  return (
    <section className="consultation-card ai-draft-card" aria-label="Borrador revisable de IA">
      <div className="ai-draft-card__head">
        <div>
          <h2 className="consultation-card__title">
            <Sparkle size={18} aria-hidden="true" />
            Borrador revisable de IA (Human-in-the-Loop)
          </h2>
          <p className="small muted">
            Marca y edita lo que deseas aplicar. Nada se guarda en el expediente hasta confirmar.
          </p>
        </div>

        <div className="ai-draft-card__meta">
          <span className="badge" data-tone={badge.tone}>
            <ShieldCheck size={14} aria-hidden="true" />
            {badge.label}
          </span>
          {bundle.billedMicroUsd !== null && (
            <span className="badge tabular" data-tone="neutral">
              Costo: {formatMicroUsd(bundle.billedMicroUsd)}
            </span>
          )}
          <button
            type="button"
            className="btn btn--subtle small-button"
            disabled={applying}
            onClick={onDismiss}
          >
            <X size={14} aria-hidden="true" />
            Descartar
          </button>
        </div>
      </div>

      {bundle.privacyReport.excludedConfidentialRecords > 0 && (
        <p className="small muted">
          <Lock size={14} aria-hidden="true" /> Se excluyeron{" "}
          <span className="tabular">{bundle.privacyReport.excludedConfidentialRecords}</span>{" "}
          registro(s) confidenciales LOPNNA.
        </p>
      )}

      {bundle.warnings.length > 0 && (
        <div className="notice small" role="status">
          <Warning size={14} aria-hidden="true" /> {bundle.warnings.join(" ")}
        </div>
      )}

      {isClosedMode ? (
        <div className="ai-draft-section">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={applyAddendum}
              disabled={!canApplyAddendum}
              onChange={(e) => setApplyAddendum(e.target.checked)}
            />
            <strong>Borrador de adenda inmutable (consulta cerrada)</strong>
          </label>
          <label htmlFor={`${baseId}-addendum-note`} className="small muted">
            Nota de adenda
          </label>
          <textarea
            id={`${baseId}-addendum-note`}
            rows={4}
            disabled={!canApplyAddendum}
            value={addendumNote}
            onChange={(e) => setAddendumNote(e.target.value)}
            placeholder="Nota de adenda revisable…"
          />
        </div>
      ) : (
        <div className="ai-draft-sections">
          {bundle.rawFallbackText && !bundle.encounterDraft && (
            <div className="ai-draft-section">
              <p className="small muted">Respuesta textual del modelo:</p>
              <pre className="ai-draft-fallback">{bundle.rawFallbackText}</pre>
            </div>
          )}

          {bundle.encounterDraft && canWriteEncounters && (
            <div className="ai-draft-section">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={applyEncounter}
                  onChange={(e) => setApplyEncounter(e.target.checked)}
                />
                <strong>Atención clínica (SOAP editable)</strong>
              </label>

              {applyEncounter && (
                <div className="ai-draft-soap-grid">
                  {encounter.reason !== null && (
                    <label className="field">
                      <span>Motivo</span>
                      <input
                        type="text"
                        className="input-text"
                        value={encounter.reason ?? ""}
                        onChange={(e) => setEncounter({ ...encounter, reason: e.target.value })}
                      />
                    </label>
                  )}
                  {encounter.hpi !== null && (
                    <label className="field">
                      <span>Enfermedad actual</span>
                      <textarea
                        rows={3}
                        value={encounter.hpi ?? ""}
                        onChange={(e) => setEncounter({ ...encounter, hpi: e.target.value })}
                      />
                    </label>
                  )}
                  {encounter.findings !== null && (
                    <label className="field">
                      <span>Hallazgos</span>
                      <textarea
                        rows={2}
                        value={encounter.findings ?? ""}
                        onChange={(e) => setEncounter({ ...encounter, findings: e.target.value })}
                      />
                    </label>
                  )}
                  {encounter.assessment !== null && (
                    <label className="field">
                      <span>Valoración</span>
                      <textarea
                        rows={2}
                        value={encounter.assessment ?? ""}
                        onChange={(e) => setEncounter({ ...encounter, assessment: e.target.value })}
                      />
                    </label>
                  )}
                  {encounter.indications !== null && (
                    <label className="field">
                      <span>Plan e indicaciones</span>
                      <textarea
                        rows={2}
                        value={encounter.indications ?? ""}
                        onChange={(e) => setEncounter({ ...encounter, indications: e.target.value })}
                      />
                    </label>
                  )}
                </div>
              )}
            </div>
          )}

          {!encounterOnly && measurements.length > 0 && canWriteMeasurements && (
            <div className="ai-draft-section">
              <strong>Mediciones detectadas (R17)</strong>
              <div className="ai-draft-checklist">
                {measurements.map((m, idx) => (
                  <div key={`${m.kind}-${idx}`} className="ai-draft-inline-row">
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedMeasurements[idx])}
                        onChange={(e) =>
                          setSelectedMeasurements((prev) =>
                            prev.map((v, i) => (i === idx ? e.target.checked : v)),
                          )
                        }
                      />
                      <span>{m.label}:</span>
                    </label>
                    {m.kind === "blood_pressure" ? (
                      <div className="ai-draft-bp-inputs">
                        <input
                          type="number"
                          aria-label={`${m.label} sistólica`}
                          className="input-text tabular"
                          value={m.systolicValue ?? ""}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            const num = raw === "" ? null : Number(raw);
                            setMeasurements((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? {
                                      ...row,
                                      systolicValue:
                                        num !== null && Number.isFinite(num) ? num : null,
                                    }
                                  : row,
                              ),
                            );
                          }}
                        />
                        <span>/</span>
                        <input
                          type="number"
                          aria-label={`${m.label} diastólica`}
                          className="input-text tabular"
                          value={m.diastolicValue ?? ""}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            const num = raw === "" ? null : Number(raw);
                            setMeasurements((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? {
                                      ...row,
                                      diastolicValue:
                                        num !== null && Number.isFinite(num) ? num : null,
                                    }
                                  : row,
                              ),
                            );
                          }}
                        />
                        <span className="small muted">{m.unit}</span>
                      </div>
                    ) : (
                      <div className="ai-draft-bp-inputs">
                        <input
                          type="number"
                          step="any"
                          aria-label={m.label}
                          className="input-text tabular"
                          value={m.value ?? ""}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            const num = raw === "" ? null : Number(raw);
                            setMeasurements((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, value: num !== null && Number.isFinite(num) ? num : null }
                                  : row,
                              ),
                            );
                          }}
                        />
                        <span className="small muted">{m.unit}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {!encounterOnly && diagnoses.length > 0 && canWriteEncounters && (
            <div className="ai-draft-section">
              <strong>Diagnósticos CIE-10 mencionados por el médico</strong>
              <div className="ai-draft-checklist">
                {diagnoses.map((dx, idx) => (
                  <div key={`${dx.icd10Code}-${idx}`} className="ai-draft-inline-row">
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedDiagnoses[idx])}
                        onChange={(e) =>
                          setSelectedDiagnoses((prev) =>
                            prev.map((v, i) => (i === idx ? e.target.checked : v)),
                          )
                        }
                      />
                      <strong className="tabular">{dx.icd10Code}</strong>
                    </label>
                    <input
                      type="text"
                      aria-label={`Descripción ${dx.icd10Code}`}
                      className="input-text"
                      value={dx.display}
                      onChange={(e) =>
                        setDiagnoses((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, display: e.target.value } : row,
                          ),
                        )
                      }
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {docsAllowed && prescriptionDraft && prescriptionDraft.items.length > 0 && (
            <div className="ai-draft-section">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={applyPrescription}
                  onChange={(e) => setApplyPrescription(e.target.checked)}
                />
                <strong>
                  Borrador de récipe ({prescriptionDraft.items.length} medicamento(s) · solo borrador)
                </strong>
              </label>
              <div className="ai-draft-checklist">
                {prescriptionDraft.items.map((item, idx) => (
                  <div key={`${item.medicationName}-${idx}`} className="ai-draft-doc-item">
                    <input
                      type="text"
                      aria-label="Medicamento"
                      className="input-text"
                      value={item.medicationName}
                      onChange={(e) =>
                        setPrescriptionDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                items: prev.items.map((it, i) =>
                                  i === idx ? { ...it, medicationName: e.target.value } : it,
                                ),
                              }
                            : prev,
                        )
                      }
                    />
                    <input
                      type="text"
                      aria-label="Dosis e indicaciones"
                      className="input-text"
                      placeholder="Dosis / frecuencia / duración"
                      value={
                        item.instructions ??
                        [item.dosage, item.frequency, item.duration].filter(Boolean).join(" · ")
                      }
                      onChange={(e) =>
                        setPrescriptionDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                items: prev.items.map((it, i) =>
                                  i === idx ? { ...it, instructions: e.target.value } : it,
                                ),
                              }
                            : prev,
                        )
                      }
                    />
                    <button
                      type="button"
                      className="btn btn--subtle small-button"
                      aria-label="Quitar medicamento"
                      onClick={() =>
                        setPrescriptionDraft((prev) =>
                          prev
                            ? { ...prev, items: prev.items.filter((_, i) => i !== idx) }
                            : prev,
                        )
                      }
                    >
                      <Trash size={14} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {docsAllowed && orderDraft && orderDraft.items.length > 0 && (
            <div className="ai-draft-section">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={applyOrder}
                  onChange={(e) => setApplyOrder(e.target.checked)}
                />
                <strong>
                  Borrador de orden diagnóstica ({orderDraft.items.length} estudio(s) · solo borrador)
                </strong>
              </label>
              <div className="ai-draft-checklist">
                {orderDraft.items.map((item, idx) => (
                  <div key={`${item.examName}-${idx}`} className="ai-draft-doc-item">
                    <input
                      type="text"
                      aria-label="Estudio diagnóstico"
                      className="input-text"
                      value={item.examName}
                      onChange={(e) =>
                        setOrderDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                items: prev.items.map((it, i) =>
                                  i === idx ? { ...it, examName: e.target.value } : it,
                                ),
                              }
                            : prev,
                        )
                      }
                    />
                    <button
                      type="button"
                      className="btn btn--subtle small-button"
                      aria-label="Quitar estudio"
                      onClick={() =>
                        setOrderDraft((prev) =>
                          prev
                            ? { ...prev, items: prev.items.filter((_, i) => i !== idx) }
                            : prev,
                        )
                      }
                    >
                      <Trash size={14} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!encounterOnly && followUpDraft && (
            <div className="ai-draft-section">
              <div className="ai-draft-inline-row">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={applyFollowUp}
                    onChange={(e) => setApplyFollowUp(e.target.checked)}
                  />
                  <strong>Borrador de cita de control:</strong>
                </label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  aria-label="Días para seguimiento"
                  className="input-text tabular"
                  value={followUpDraft.suggestedDays ?? ""}
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    const num = raw === "" ? null : Number(raw);
                    setFollowUpDraft({
                      ...followUpDraft,
                      suggestedDays: num !== null && Number.isFinite(num) && num > 0 ? num : null,
                    });
                  }}
                />
                <DatePicker
                  aria-label="Fecha preferida de seguimiento"
                  value={followUpDraft.preferredDate ?? ""}
                  onChange={(val) =>
                    setFollowUpDraft({
                      ...followUpDraft,
                      preferredDate: val || null,
                    })
                  }
                />
                <TimePicker
                  aria-label="Hora preferida de seguimiento"
                  value={followUpDraft.preferredTime ?? ""}
                  onChange={(val) =>
                    setFollowUpDraft({
                      ...followUpDraft,
                      preferredTime: val || null,
                    })
                  }
                />
              </div>
            </div>
          )}
        </div>
      )}

      <div className="dialog-actions">
        <button
          type="button"
          className="btn btn--primary"
          disabled={!hasAnySelection || applying}
          onClick={handleConfirm}
        >
          {applying ? (
            <CircleNotch size={14} className="spin" aria-hidden="true" />
          ) : (
            <Check size={14} aria-hidden="true" />
          )}
          Aplicar seleccionados
        </button>
      </div>
    </section>
  );
}

import { useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarPlus, Check, CircleNotch, FloppyDisk, Lock } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import ConsultationDocumentsPanel from "./ConsultationDocumentsPanel";
import ConsultationSoapCard from "./ConsultationSoapCard";
import EncounterAddendaPanel from "./EncounterAddendaPanel";
import { EncounterClosureInlineConfirm } from "./EncounterClosureModal";
import EncounterDiagnosesBlock from "./EncounterDiagnosesBlock";
import GeneralConsultationVitalsBlock from "./GeneralConsultationVitalsBlock";
import GeneralPhysicalExamBlock from "./GeneralPhysicalExamBlock";
import { useGeneralConsultation } from "./useGeneralConsultation";

const WIZARD_STEPS = [
  { id: "vitals-soap", label: "Vitales y consulta" },
  { id: "exam", label: "Examen físico" },
  { id: "diagnoses", label: "Diagnósticos" },
  { id: "docs-followup", label: "Documentos y seguimiento" },
] as const;

interface ClinicalGeneralConsultationModalProps {
  open: boolean;
  patientId: string;
  encounterId?: string | null;
  initialAppointmentId?: string;
  onClose: () => void;
  onSaved: (encounterId: string) => void | Promise<void>;
  onScheduleFollowUp: (url: string) => void;
}

/**
 * Wizard modal de 4 pasos para Nueva consulta / Edición de Medicina General.
 * Reutiliza `useGeneralConsultation`, nunca anida otro `<Modal>`, mantiene los
 * pasos montados para preservar borradores y guarda antes de agendar seguimiento.
 */
export default function ClinicalGeneralConsultationModal({
  open,
  patientId,
  encounterId = null,
  initialAppointmentId = "",
  onClose,
  onSaved,
  onScheduleFollowUp,
}: ClinicalGeneralConsultationModalProps) {
  const baseId = useId();
  const [stepIndex, setStepIndex] = useState(0);
  const [discardPromptOpen, setDiscardPromptOpen] = useState(false);
  const [closurePromptOpen, setClosurePromptOpen] = useState(false);
  const [closureError, setClosureError] = useState<string | null>(null);
  const stepPanelRef = useRef<HTMLDivElement | null>(null);
  const keepEditingRef = useRef<HTMLButtonElement | null>(null);
  const hadSideMutationsRef = useRef(false);

  const c = useGeneralConsultation({
    patientId,
    initialEncounterId: encounterId,
    initialCitaParam: initialAppointmentId,
    active: open,
    onSaved: async (savedId) => {
      hadSideMutationsRef.current = false;
      await onSaved(savedId);
    },
    onScheduleFollowUp: (url) => {
      setDiscardPromptOpen(false);
      if (hadSideMutationsRef.current && c.activeEncounterIdRef.current) {
        hadSideMutationsRef.current = false;
        void onSaved(c.activeEncounterIdRef.current);
      }
      onClose();
      onScheduleFollowUp(url);
    },
  });

  useEffect(() => {
    if (open) {
      setStepIndex(0);
      setDiscardPromptOpen(false);
      setClosurePromptOpen(false);
      setClosureError(null);
      hadSideMutationsRef.current = false;
    }
  }, [open, patientId, encounterId]);

  useEffect(() => {
    if (discardPromptOpen) {
      requestAnimationFrame(() => keepEditingRef.current?.focus({ preventScroll: true }));
    }
  }, [discardPromptOpen]);

  function closeAndSync(skipSync = false) {
    if (!skipSync && hadSideMutationsRef.current && c.activeEncounterIdRef.current) {
      hadSideMutationsRef.current = false;
      void onSaved(c.activeEncounterIdRef.current);
    }
    setDiscardPromptOpen(false);
    onClose();
  }

  function requestClose() {
    if (c.saving) return;
    if (c.dirtyRef.current && !c.savedExitRef.current) {
      if (discardPromptOpen) {
        setDiscardPromptOpen(false);
        requestAnimationFrame(() => stepPanelRef.current?.focus({ preventScroll: true }));
      } else {
        setDiscardPromptOpen(true);
      }
      return;
    }
    closeAndSync();
  }

  function goToStep(nextIndex: number) {
    if (c.saving || nextIndex === stepIndex || nextIndex < 0 || nextIndex >= WIZARD_STEPS.length) return;
    if (c.canWriteEncounters && stepIndex === 0 && nextIndex > 0) {
      const step0Err = c.validateStepZero();
      if (step0Err) {
        c.setSaveError(step0Err);
        return;
      }
    }
    c.setSaveError(null);
    setStepIndex(nextIndex);
    requestAnimationFrame(() => {
      stepPanelRef.current?.focus({ preventScroll: true });
    });
  }

  async function ensureEncounterSaved(): Promise<string | null> {
    const step0Err = c.validateStepZero();
    if (step0Err) {
      c.setSaveError(step0Err);
      setStepIndex(0);
      requestAnimationFrame(() => stepPanelRef.current?.focus({ preventScroll: true }));
      return null;
    }
    return c.saveConsultationCore({ allowEmptyEncounterForLinkedRecord: true });
  }

  function validateBeforeFinish(requireStepZero: boolean): boolean {
    if (c.docsDirty) {
      c.setSaveError("Tienes un borrador de documento sin guardar. Guárdalo o cancélalo antes de finalizar.");
      setStepIndex(3);
      return false;
    }
    if (requireStepZero) {
      const step0Err = c.validateStepZero();
      if (step0Err) {
        c.setSaveError(step0Err);
        setStepIndex(0);
        requestAnimationFrame(() => stepPanelRef.current?.focus({ preventScroll: true }));
        return false;
      }
    }
    return true;
  }

  async function handleSaveAndFinish() {
    if (!validateBeforeFinish(false)) return;
    if (c.activeEncounterIdRef.current && !c.dirty) {
      c.savedExitRef.current = true;
      closeAndSync();
      return;
    }
    if (!validateBeforeFinish(true)) return;
    const savedId = await c.saveConsultationCore();
    if (!savedId) return;
    hadSideMutationsRef.current = false;
    c.savedExitRef.current = true;
    setDiscardPromptOpen(false);
    onClose();
  }

  async function handleCheckoutAndClose() {
    const needsSave = !c.isEncounterClosed && c.canWriteEncounters && (c.dirty || !c.activeEncounterIdRef.current);
    if (!validateBeforeFinish(needsSave)) return;
    const ok = await c.finishAndNotifyReception();
    if (ok) {
      c.savedExitRef.current = true;
      closeAndSync();
    }
  }

  async function handleFollowUp(days: number | null) {
    if (c.canWriteEncounters && !c.docsDirty) {
      const step0Err = c.validateStepZero();
      if (step0Err) {
        c.setSaveError(step0Err);
        setStepIndex(0);
        requestAnimationFrame(() => stepPanelRef.current?.focus({ preventScroll: true }));
        return;
      }
    }
    await c.handleFollowUp(days);
  }

  const isEditing = Boolean(encounterId || c.activeEncounterId);
  const modalTitle = isEditing ? "Editar consulta médica" : "Nueva consulta médica";
  const hasUnsaved = c.dirty || c.docsDirty;
  const isLastStep = stepIndex === WIZARD_STEPS.length - 1;

  return (
    <Modal
      open={open}
      onClose={requestClose}
      title={modalTitle}
      maxWidth={820}
      closedBy={c.saving ? "none" : hasUnsaved ? "closerequest" : "any"}
      footer={
        <>
          {stepIndex === 0 ? (
            <button type="button" className="btn" disabled={c.saving} onClick={requestClose}>
              Cancelar
            </button>
          ) : (
            <button type="button" className="btn" disabled={c.saving} onClick={() => goToStep(stepIndex - 1)}>
              <ArrowLeft size={16} aria-hidden="true" />
              Atrás
            </button>
          )}
          <div className="profile-wizard-footer-actions">
            {c.canCloseEncounter && hasUnsaved && (
              <span id={`${baseId}-close-hint`} className="small muted">
                Guarda los cambios pendientes para cerrar.
              </span>
            )}
            {c.canCloseEncounter && (
              <button
                type="button"
                className="btn"
                disabled={c.saving || hasUnsaved}
                aria-describedby={hasUnsaved ? `${baseId}-close-hint` : undefined}
                onClick={() => {
                  setClosureError(null);
                  setClosurePromptOpen(true);
                }}
              >
                <Lock size={16} aria-hidden="true" />
                Cerrar consulta
              </button>
            )}
            {!c.loading && !c.fatalError && c.canWriteEncounters && !isLastStep && (
              <button
                type="button"
                className="btn"
                disabled={c.saving}
                onClick={async () => {
                  const step0Err = c.validateStepZero();
                  if (step0Err) {
                    c.setSaveError(step0Err);
                    setStepIndex(0);
                    requestAnimationFrame(() => stepPanelRef.current?.focus({ preventScroll: true }));
                    return;
                  }
                  await c.saveConsultationCore();
                }}
              >
                <FloppyDisk size={16} aria-hidden="true" />
                {c.saving ? "Guardando…" : "Guardar consulta"}
              </button>
            )}
            {!isLastStep ? (
              <button
                type="button"
                className="btn btn--primary"
                disabled={c.loading || c.saving}
                onClick={() => goToStep(stepIndex + 1)}
              >
                Siguiente
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            ) : !c.loading && !c.canWriteEncounters ? (
              <>
                {c.canNotifyReceptionCheckout && (
                  <button type="button" className="btn" disabled={c.saving} onClick={() => void handleCheckoutAndClose()}>
                    Finalizar y avisar a recepción
                  </button>
                )}
                <button type="button" className="btn btn--primary" disabled={c.saving} onClick={requestClose}>
                  Cerrar
                </button>
              </>
            ) : (
              <>
                {c.canNotifyReceptionCheckout && (
                  <button type="button" className="btn" disabled={c.loading || c.saving} onClick={() => void handleCheckoutAndClose()}>
                    Finalizar y avisar a recepción
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={c.loading || c.saving || !c.canWriteEncounters}
                  onClick={() => void handleSaveAndFinish()}
                >
                  <Check size={16} aria-hidden="true" />
                  {c.saving ? "Guardando…" : "Guardar y finalizar"}
                </button>
              </>
            )}
          </div>
        </>
      }
    >
      <div className="patient-wizard-body">
        {discardPromptOpen && (
          <div className="patient-wizard-discard" role="alert">
            <p className="small">
              Tienes cambios sin guardar en esta consulta. ¿Deseas descartarlos y cerrar?
            </p>
            <div className="group">
              <button
                ref={keepEditingRef}
                type="button"
                className="btn btn--primary small-button"
                onClick={() => {
                  setDiscardPromptOpen(false);
                  requestAnimationFrame(() => stepPanelRef.current?.focus({ preventScroll: true }));
                }}
              >
                Seguir editando
              </button>
              <button
                type="button"
                className="btn small-button"
                onClick={() => {
                  c.savedExitRef.current = true;
                  closeAndSync(false);
                }}
              >
                Descartar y cerrar
              </button>
            </div>
          </div>
        )}

        {closurePromptOpen && (
          <EncounterClosureInlineConfirm
            busy={c.saving}
            error={closureError}
            onCancel={() => {
              setClosurePromptOpen(false);
              setClosureError(null);
            }}
            onConfirm={async () => {
              const result = await c.closeActiveEncounter();
              if (result.ok) {
                setClosurePromptOpen(false);
                setClosureError(null);
              } else if (result.error) {
                setClosureError(result.error);
              }
            }}
          />
        )}

        {c.loading ? (
          <div className="state-block" role="status">
            <CircleNotch size={24} className="spin" aria-hidden="true" />
            <p>Cargando consulta…</p>
          </div>
        ) : c.fatalError || !c.permissions ? (
          <p className="field-error" role="alert">
            {c.fatalError ?? "No se pudo cargar la consulta clínica."}
          </p>
        ) : (
          <>
            <ol className="patient-wizard-steps" aria-label="Pasos de la consulta médica">
              {WIZARD_STEPS.map((step, idx) => {
                const isCurrent = idx === stepIndex;
                const isDone = idx < stepIndex;
                return (
                  <li
                    key={step.id}
                    className={`patient-wizard-step${isCurrent ? " is-current" : ""}${isDone ? " is-done" : ""}`}
                    aria-current={isCurrent ? "step" : undefined}
                  >
                    <button
                      type="button"
                      className="patient-wizard-step-btn"
                      disabled={c.saving || isCurrent}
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

            {c.encStateView?.isAdolescentConfidential && (
              <span className="badge" data-tone="amber">
                <Lock size={14} aria-hidden="true" />
                Confidencial (LOPNNA)
              </span>
            )}
            {c.isEncounterInvalidated && (
              <p className="notice" role="alert">
                Esta atención fue anulada por error y se muestra en solo lectura.
              </p>
            )}
            {c.isEncounterClosed && (
              <p className="notice" role="status">
                Esta atención está cerrada y se muestra en solo lectura.
              </p>
            )}
            {!c.gpMode && (
              <p className="notice" role="status">
                Esta cuenta tiene módulos de especialidad activos ({c.enabledModules.join(", ")}). La captura exclusiva de Medicina General permanece deshabilitada.
              </p>
            )}

            {c.isEncounterClosed && c.encStateView && !c.isEncounterInvalidated && (
              <EncounterAddendaPanel
                key={c.encStateView.encounterId}
                encounter={c.encStateView}
                addenda={c.addenda}
                zone={c.zone}
                canWriteEncounters={Boolean(c.permissions && c.permissions.encounters === "read_write")}
                isOwner={c.viewerRole === "owner"}
                professional={c.professional}
                headingLevel="h3"
                onChanged={() => {
                  hadSideMutationsRef.current = true;
                  return c.loadWorkspace({
                    preserveForm: true,
                    encounterIdOverride: c.encStateView?.encounterId ?? undefined,
                  });
                }}
              />
            )}

            <div
              ref={stepPanelRef}
              tabIndex={-1}
              className="consultation-wizard-panel"
            >
              <div className="consultation-wizard-step-pane" hidden={stepIndex !== 0}>
                {c.gpMode && (
                  <GeneralConsultationVitalsBlock
                    draft={c.vitalsDraft}
                    sources={c.vitalSources}
                    showAdultBmi={c.showAdultBmi}
                    disabled={!c.canWriteMeasurements || c.saving}
                    onChange={(next) => {
                      c.setVitalsDraft(next);
                      c.markDirty();
                    }}
                  />
                )}
                <ConsultationSoapCard
                  patientId={patientId}
                  encounterId={c.activeEncounterId}
                  isEditing={isEditing}
                  zone={c.zone}
                  accountDisplayName={c.account?.displayName ?? null}
                  gpMode={c.gpMode}
                  disabled={!open || stepIndex !== 0 || !c.canWriteEncounters || c.saving}
                  level2HasSavedData={c.level2HasSavedData}
                  reason={c.reason}
                  hpi={c.hpi}
                  findings={c.findings}
                  showFindingsField={c.findings.trim().length > 0 || Boolean(c.encStateView?.findings)}
                  assessment={c.assessment}
                  indications={c.indications}
                  structuredMedicationCount={c.structuredMeds.length}
                  reasonSourceType={c.reasonSourceType}
                  appointmentId={c.appointmentId}
                  eligibleAppointments={c.selectableAppointments}
                  occurredAtLocal={c.occurredAtLocal}
                  endedAtLocal={c.endedAtLocal}
                  iceIdeas={c.iceIdeas}
                  iceConcerns={c.iceConcerns}
                  iceExpectations={c.iceExpectations}
                  whyNowNote={c.whyNowNote}
                  socratesSummary={c.socratesSummary}
                  generalTemplates={c.generalTemplates}
                  templateValues={c.templateValues}
                  onReasonChange={(val) => { c.setReason(val); c.markDirty(); }}
                  onHpiChange={(val) => { c.setHpi(val); c.markDirty(); }}
                  onFindingsChange={(val) => { c.setFindings(val); c.markDirty(); }}
                  onAssessmentChange={(val) => { c.setAssessment(val); c.markDirty(); }}
                  onIndicationsChange={(val) => { c.setIndications(val); c.markDirty(); }}
                  onReasonSourceTypeChange={(val) => { c.setReasonSourceType(val); c.markDirty(); }}
                  onAppointmentIdChange={(val) => { c.setAppointmentId(val); c.markDirty(); }}
                  onOccurredAtLocalChange={(val) => { c.setOccurredAtLocal(val); c.setOccurredAtTouched(true); c.markDirty(); }}
                  onEndedAtLocalChange={(val) => { c.setEndedAtLocal(val); c.markDirty(); }}
                  onIceIdeasChange={(val) => { c.setIceIdeas(val); c.markDirty(); }}
                  onIceConcernsChange={(val) => { c.setIceConcerns(val); c.markDirty(); }}
                  onIceExpectationsChange={(val) => { c.setIceExpectations(val); c.markDirty(); }}
                  onWhyNowNoteChange={(val) => { c.setWhyNowNote(val); c.markDirty(); }}
                  onSocratesSummaryChange={(val) => { c.setSocratesSummary(val); c.markDirty(); }}
                  onTemplateValueChange={c.setTemplateFieldValue}
                />
              </div>

              <div className="consultation-wizard-step-pane" hidden={stepIndex !== 1}>
                {c.gpMode || c.examRow !== null ? (
                  <GeneralPhysicalExamBlock
                    draft={c.examDraft}
                    defaultExpanded
                    disabled={!c.gpMode || !c.canWriteEncounters || c.saving}
                    onChange={(next) => {
                      c.setExamDraft(next);
                      c.markDirty();
                    }}
                  />
                ) : (
                  <p className="muted">El examen físico adulto solo aplica al flujo base de Medicina General.</p>
                )}
              </div>

              <div className="consultation-wizard-step-pane" hidden={stepIndex !== 2}>
                <EncounterDiagnosesBlock
                  patientId={patientId}
                  encounterId={c.activeEncounterId}
                  diagnoses={c.diagnoses}
                  conditions={c.conditions}
                  canWriteConditions={c.canWriteConditions}
                  disabled={!c.canWriteEncounters || c.saving}
                  onEnsureEncounterSaved={ensureEncounterSaved}
                  onChanged={(encId) => {
                    hadSideMutationsRef.current = true;
                    return c.loadWorkspace({
                      preserveForm: true,
                      encounterIdOverride: encId ?? c.activeEncounterIdRef.current ?? undefined,
                    });
                  }}
                />
              </div>

              <div className="consultation-wizard-step-pane" hidden={stepIndex !== 3}>
                <ConsultationDocumentsPanel
                  patientId={patientId}
                  encounterId={c.activeEncounterId}
                  zone={c.zone}
                  primaryDiagnosisLabel={c.primaryDxLabel}
                  encounterIndications={c.indications}
                  isConfidentialEncounter={c.isConfidentialEncounter}
                  documents={c.documents}
                  identifiers={c.identifiers}
                  canRead={c.docPermissions?.clinicalDocumentsRead === "granted"}
                  canDraft={c.docPermissions?.clinicalDocumentsDraft === "granted" && !c.isReadOnlyEncounter && !c.isConfidentialEncounter}
                  isOwner={c.viewerRole === "owner"}
                  disabled={c.saving}
                  onDirtyChange={c.setDocsDirty}
                  onEnsureEncounterSaved={ensureEncounterSaved}
                  onChanged={(encId) => {
                    hadSideMutationsRef.current = true;
                    return c.loadWorkspace({
                      preserveForm: true,
                      encounterIdOverride: encId ?? c.activeEncounterIdRef.current ?? undefined,
                    });
                  }}
                />

                <section id="consulta-seguimiento" className="consultation-card" aria-labelledby={`${baseId}-followup-title`}>
                  <div className="consultation-card__header">
                    <h2 id={`${baseId}-followup-title`} className="consultation-card__title">
                      <CalendarPlus size={18} aria-hidden="true" /> Próximo seguimiento
                    </h2>
                  </div>
                  <p className="small muted">
                    Al elegir un plazo, guardamos automáticamente esta consulta y abrimos el agendamiento del control.
                  </p>
                  <div className="consultation-followup-chips">
                    <button type="button" className="btn" disabled={c.saving} onClick={() => void handleFollowUp(7)}>En 7 días</button>
                    <button type="button" className="btn" disabled={c.saving} onClick={() => void handleFollowUp(15)}>En 15 días</button>
                    <button type="button" className="btn" disabled={c.saving} onClick={() => void handleFollowUp(30)}>En 30 días</button>
                    <button type="button" className="btn btn--subtle" disabled={c.saving} onClick={() => void handleFollowUp(null)}>Agendar fecha abierta</button>
                  </div>
                </section>
              </div>
            </div>

            {c.saveError && (
              <p className="field-error small" role="alert">
                {c.saveError}
              </p>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

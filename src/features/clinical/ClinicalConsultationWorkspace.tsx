import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, CalendarPlus, CircleNotch, FloppyDisk, Lock, Sparkle } from "@phosphor-icons/react";
import { useOptionalSessionAccess } from "../../app/SessionAccessContext";
import Modal from "../../components/primitives/Modal";
import {
  buildMeasurementBatchInputs,
  generateConsultationDraft,
  parseAiError,
  type AiDraftBundle,
  type SoapDraftOverrides,
} from "../../shared/api/ai";
import {
  addEncounterAddendum,
  addEncounterDiagnosis,
  recordMeasurementsBatch,
  type MeasurementState,
} from "../../shared/api/clinical";
import {
  createDiagnosticOrderDraft,
  createPrescriptionDraft,
} from "../../shared/api/clinical-documents";
import { insertTextAtCursorWithLimit } from "../../shared/api/voice";
import { showToast } from "../../shared/ui/toast";
import AiDraftReviewCard, { type SelectedAiDraftPayload } from "../ai/AiDraftReviewCard";
import AiPreVisitBriefing from "../ai/AiPreVisitBriefing";
import { PatientRecordHeader } from "../patients/PatientRecordHeader";
import ConsultationCaptureBar from "../voice/ConsultationCaptureBar";
import { ClinicalSafetyStrip } from "./ClinicalSafetyStrip";
import ConsultationDocumentsPanel from "./ConsultationDocumentsPanel";
import ConsultationSoapCard, { ProgressiveDisclosure } from "./ConsultationSoapCard";
import EncounterAddendaPanel from "./EncounterAddendaPanel";
import { EncounterClosureModal } from "./EncounterClosureModal";
import EncounterDiagnosesBlock from "./EncounterDiagnosesBlock";
import GeneralConsultationVitalsBlock from "./GeneralConsultationVitalsBlock";
import GeneralPhysicalExamBlock from "./GeneralPhysicalExamBlock";
import { useGeneralConsultation } from "./useGeneralConsultation";

export { ProgressiveDisclosure };

export interface ConsultationWorkspaceSlots {
  beforeSoap?: ReactNode;
  afterSoap?: ReactNode;
  afterDiagnoses?: ReactNode;
}

/**
 * T04–T06 · Espacio de Consulta Unificada en ruta dedicada (deep-link).
 * - `/paciente/:patientId/clinica/consulta/nueva`
 * - `/paciente/:patientId/clinica/consulta/:encounterId`
 */
export default function ClinicalConsultationWorkspace({ slots }: { slots?: ConsultationWorkspaceSlots } = {}) {
  const { patientId = "", encounterId: routeEncounterId } = useParams<{ patientId: string; encounterId?: string }>();
  const [searchParams] = useSearchParams();
  const initialCitaParam = searchParams.get("cita") ?? "";
  const navigate = useNavigate();
  const baseId = useId();
  const sessionAccess = useOptionalSessionAccess();
  const accountId = sessionAccess?.coreAccountId ?? "";

  const bypassBlockerOnceRef = useRef(false);
  const promotedEncounterIdRef = useRef<string | null>(null);
  const keepEditingRef = useRef<HTMLButtonElement | null>(null);
  const [closureOpen, setClosureOpen] = useState(false);
  const [closureError, setClosureError] = useState<string | null>(null);
  const [voiceUnsaved, setVoiceUnsaved] = useState(false);
  const [aiDraftBundle, setAiDraftBundle] = useState<AiDraftBundle | null>(null);
  const [aiStructuring, setAiStructuring] = useState(false);
  const [aiApplying, setAiApplying] = useState(false);
  const [aiDraftError, setAiDraftError] = useState<string | null>(null);
  const [aiAddendumInput, setAiAddendumInput] = useState("");
  const voiceUnsavedRef = useRef(false);
  voiceUnsavedRef.current = voiceUnsaved;

  const c = useGeneralConsultation({
    patientId,
    initialEncounterId: routeEncounterId ?? null,
    initialCitaParam,
    active: true,
    shouldSkipResetForEncounterId: (id) => {
      if (promotedEncounterIdRef.current === id) {
        promotedEncounterIdRef.current = null;
        return true;
      }
      return false;
    },
    onAfterCreate: (savedEncounterId, { promoteUrl }) => {
      if (promoteUrl && !routeEncounterId) {
        promotedEncounterIdRef.current = savedEncounterId;
        bypassBlockerOnceRef.current = true;
        navigate(`/paciente/${patientId}/clinica/consulta/${savedEncounterId}`, { replace: true });
      }
    },
    onScheduleFollowUp: (url) => {
      navigate(url);
    },
  });

  const blocker = useBlocker(() => {
    if (bypassBlockerOnceRef.current) {
      bypassBlockerOnceRef.current = false;
      return false;
    }
    return (c.dirtyRef.current && !c.savedExitRef.current) || voiceUnsavedRef.current;
  });

  const aiGenRef = useRef(0);
  const [aiDraftKey, setAiDraftKey] = useState(0);

  useEffect(() => {
    setClosureOpen(false);
    setClosureError(null);
  }, [patientId, routeEncounterId]);

  useEffect(() => {
    aiGenRef.current += 1;
    setAiDraftBundle(null);
    setAiDraftError(null);
    setAiAddendumInput("");
  }, [patientId, routeEncounterId]);

  const canUseClosedAddendumAi = Boolean(
    c.isEncounterClosed &&
      c.encStateView &&
      !c.isEncounterInvalidated &&
      c.hasEncounterWritePermission &&
      !c.isConfidentialEncounter,
  );

  async function handleRequestAiStructure(inputText: string) {
    if (
      aiStructuring ||
      !inputText.trim() ||
      c.isConfidentialEncounter ||
      (!c.canWriteEncounters && !canUseClosedAddendumAi)
    ) {
      return;
    }
    const req = ++aiGenRef.current;
    setAiStructuring(true);
    setAiDraftError(null);
    try {
      const bundle = await generateConsultationDraft({
        patientId,
        encounterId: c.activeEncounterId,
        clinicianInput: inputText,
      });
      if (req !== aiGenRef.current) return;
      setAiDraftBundle(bundle);
      setAiDraftKey((k) => k + 1);
    } catch (err: unknown) {
      if (req === aiGenRef.current) {
        setAiDraftError(parseAiError(err).message);
      }
    } finally {
      if (req === aiGenRef.current) {
        setAiStructuring(false);
      }
    }
  }

  async function handleApplyAiDraft(selected: SelectedAiDraftPayload) {
    if (aiApplying) return;
    setAiApplying(true);
    setAiDraftError(null);
    const appliedBlocks: string[] = [];
    const canDraftDocs =
      c.docPermissions?.clinicalDocumentsDraft === "granted" && !c.isConfidentialEncounter;
    const wantsMeasurements = c.canWriteMeasurements && selected.measurements.length > 0;
    const wantsDiagnoses = c.canWriteEncounters && selected.diagnoses.length > 0;
    const wantsPrescription =
      canDraftDocs &&
      Boolean(selected.prescriptionDraft && selected.prescriptionDraft.items.length > 0);
    const wantsDiagnosticOrder =
      canDraftDocs &&
      Boolean(selected.diagnosticOrderDraft && selected.diagnosticOrderDraft.items.length > 0);
    const needsSavedEncounter =
      wantsMeasurements || wantsDiagnoses || wantsPrescription || wantsDiagnosticOrder;
    let targetEncounterId = c.activeEncounterId;
    try {
      if (
        selected.addendumDraft &&
        c.activeEncounterId &&
        canUseClosedAddendumAi
      ) {
        await addEncounterAddendum({
          patientId,
          encounterId: c.activeEncounterId,
          body: selected.addendumDraft.note,
        });
        await c.loadWorkspace({ preserveForm: true, encounterIdOverride: c.activeEncounterId });
        showToast("Adenda guardada desde el borrador revisado.", { tone: "success" });
        setAiDraftBundle(null);
        setAiAddendumInput("");
        return;
      }

      let soapOverrides: SoapDraftOverrides | undefined;
      if (selected.encounterDraft && c.canWriteEncounters) {
        const d = selected.encounterDraft;
        soapOverrides = {
          reason: d.reason ?? c.reason,
          hpi: d.hpi ?? c.hpi,
          findings: d.findings ?? c.findings,
          assessment: d.assessment ?? c.assessment,
          indications: d.indications ?? c.indications,
        };
        if (d.reason) c.setReason(d.reason);
        if (d.hpi) c.setHpi(d.hpi);
        if (d.findings) c.setFindings(d.findings);
        if (d.assessment) c.setAssessment(d.assessment);
        if (d.indications) c.setIndications(d.indications);
        c.markDirty();
        appliedBlocks.push("nota SOAP");
      }

      if (needsSavedEncounter && !targetEncounterId) {
        const createdId = await c.saveConsultationCore({ soapOverrides });
        if (!createdId) {
          setAiDraftError(
            "No se pudo guardar la consulta antes de aplicar los bloques seleccionados.",
          );
          return;
        }
        targetEncounterId = createdId;
      }

      if (wantsMeasurements) {
        const inputs = buildMeasurementBatchInputs<MeasurementState["kind"]>(
          patientId,
          targetEncounterId,
          selected.measurements,
        );
        if (inputs.length > 0) {
          await recordMeasurementsBatch(inputs);
          appliedBlocks.push("signos vitales");
        }
      }

      if (targetEncounterId && wantsDiagnoses) {
        for (const dx of selected.diagnoses) {
          await addEncounterDiagnosis({
            patientId,
            encounterId: targetEncounterId,
            icd10Code: dx.icd10Code,
            icd10Display: dx.display,
            label: dx.display,
          });
        }
        appliedBlocks.push("diagnósticos");
      }

      if (wantsPrescription && selected.prescriptionDraft) {
        await createPrescriptionDraft({
          patientId,
          encounterId: targetEncounterId,
          items: selected.prescriptionDraft.items.map((item) => ({
            medicationName: item.medicationName,
            dosageInstructions:
              item.instructions ||
              [item.dosage, item.frequency, item.duration].filter(Boolean).join(" · ") ||
              "Según indicación médica",
            dosageForm: item.presentation,
            frequency: item.frequency,
            duration: item.duration,
          })),
          generalInstructions: selected.prescriptionDraft.generalIndications,
        });
        appliedBlocks.push("receta");
      }

      if (wantsDiagnosticOrder && selected.diagnosticOrderDraft) {
        await createDiagnosticOrderDraft({
          patientId,
          encounterId: targetEncounterId,
          clinicalReason:
            selected.diagnosticOrderDraft.clinicalIndication ||
            c.reason.trim() ||
            "Evaluación diagnóstica",
          items: selected.diagnosticOrderDraft.items.map((item) => ({
            examName: item.examName,
            itemNotes: item.instructions,
          })),
        });
        appliedBlocks.push("orden diagnóstica");
      }

      if (targetEncounterId && needsSavedEncounter) {
        await c.loadWorkspace({ preserveForm: true, encounterIdOverride: targetEncounterId });
      }

      showToast("Borrador seleccionado aplicado.", { tone: "success" });
      setAiDraftBundle(null);

      if (selected.followUpDraft) {
        await c.handleFollowUp(selected.followUpDraft.suggestedDays ?? null, {
          soapOverrides,
          preferredDate: selected.followUpDraft.preferredDate,
          preferredTime: selected.followUpDraft.preferredTime,
        });
      }
    } catch (err: unknown) {
      if (targetEncounterId && appliedBlocks.length > 0) {
        await c
          .loadWorkspace({ preserveForm: true, encounterIdOverride: targetEncounterId })
          .catch(() => {});
      }
      const baseMsg = parseAiError(err).message;
      setAiDraftError(
        appliedBlocks.length > 0
          ? `Se aplicó parcialmente (${appliedBlocks.join(", ")}), pero falló un bloque siguiente: ${baseMsg}`
          : baseMsg,
      );
    } finally {
      setAiApplying(false);
    }
  }

  useEffect(() => {
    if (!((c.dirty || c.docsDirty) && !c.savedExitRef.current) && !voiceUnsaved) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [c.dirty, c.docsDirty, voiceUnsaved]);

  function scrollToAnchor(id: string) {
    const prefersReduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(id)?.scrollIntoView({ behavior: prefersReduced ? "auto" : "smooth", block: "start" });
  }

  if (c.loading) {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Cargando espacio de consulta…</p>
      </div>
    );
  }
  if (c.fatalError || !c.permissions) {
    return (
      <section className="card">
        <h1>Consulta médica</h1>
        <p className="field-error" role="alert">{c.fatalError ?? "No se pudo cargar la consulta clínica."}</p>
        <Link className="btn" to={`/paciente/${patientId}/clinica`}>
          <ArrowLeft size={16} aria-hidden="true" />
          Volver a la ficha clínica
        </Link>
      </section>
    );
  }

  return (
    <div className="consultation-workspace">
      <PatientRecordHeader
        patientId={patientId}
        patientName={c.patientName}
        activeTab="clinical"
        canReadClinical
        sticky
        subtitle={c.headerSubtitle}
        badges={c.encStateView?.isAdolescentConfidential ? <span className="badge" data-tone="amber"><Lock size={14} aria-hidden="true" />Confidencial (LOPNNA)</span> : undefined}
        actionsAriaLabel="Acciones de consulta"
        actions={<Link className="btn" to={`/paciente/${patientId}/clinica`}><ArrowLeft size={16} aria-hidden="true" />Volver a la ficha</Link>}
        belowHeader={<ClinicalSafetyStrip data={c.stripData} onSelectSection={(sec) => navigate(`/paciente/${patientId}/clinica?seccion=${encodeURIComponent(sec)}`)} />}
      />

      <div className="consultation-workspace__layout">
        <nav className="consultation-workspace__anchors" aria-label="Secciones de la consulta">
          {c.gpMode && <button type="button" className="consultation-workspace__anchor" onClick={() => scrollToAnchor("consulta-vitales")}>Signos vitales</button>}
          <button type="button" className="consultation-workspace__anchor" onClick={() => scrollToAnchor("consulta-soap")}>Nota SOAP</button>
          {(c.gpMode || c.examRow !== null) && <button type="button" className="consultation-workspace__anchor" onClick={() => scrollToAnchor("consulta-examen")}>Examen físico</button>}
          <button type="button" className="consultation-workspace__anchor" onClick={() => scrollToAnchor("consulta-diagnosticos")}>Diagnósticos</button>
          {(c.docPermissions?.clinicalDocumentsRead === "granted" || c.docPermissions?.clinicalDocumentsDraft === "granted") && (
            <button type="button" className="consultation-workspace__anchor" onClick={() => scrollToAnchor("consulta-documentos")}>Documentos</button>
          )}
          {c.isEncounterClosed && c.encStateView && !c.isEncounterInvalidated && (
            <button type="button" className="consultation-workspace__anchor" onClick={() => scrollToAnchor("consulta-adendas")}>Adendas</button>
          )}
          <button type="button" className="consultation-workspace__anchor" onClick={() => scrollToAnchor("consulta-seguimiento")}>Seguimiento</button>
        </nav>

        <div className="consultation-workspace__body">
          {c.isEncounterInvalidated && <p className="notice" role="alert">Esta atención fue anulada por error y se muestra en solo lectura.</p>}
          {c.isEncounterClosed && <p className="notice" role="status">Esta atención está cerrada y se muestra en solo lectura.</p>}
          {!c.gpMode && <p className="notice" role="status">Esta cuenta tiene módulos de especialidad activos ({c.enabledModules.join(", ")}). La captura exclusiva de Medicina General permanece deshabilitada; los registros históricos se muestran en solo lectura.</p>}

          {c.gpMode && (
            <GeneralConsultationVitalsBlock
              draft={c.vitalsDraft}
              sources={c.vitalSources}
              showAdultBmi={c.showAdultBmi}
              disabled={!c.canWriteMeasurements || c.saving}
              onChange={(next) => { c.setVitalsDraft(next); c.markDirty(); }}
            />
          )}

          {!c.isEncounterInvalidated && <AiPreVisitBriefing patientId={patientId} />}

          {slots?.beforeSoap}

          {!c.isEncounterClosed && !c.isEncounterInvalidated && c.canWriteEncounters && (
            <ConsultationCaptureBar
              accountId={accountId}
              patientId={patientId}
              encounterId={c.activeEncounterId}
              isConfidentialEncounter={c.isConfidentialEncounter}
              disabled={c.saving}
              onUnsavedCaptureChange={setVoiceUnsaved}
              aiStructuring={aiStructuring}
              onRequestAiStructure={
                !c.isConfidentialEncounter && c.canWriteEncounters
                  ? handleRequestAiStructure
                  : undefined
              }
              onInsertHpi={(text) => {
                const res = insertTextAtCursorWithLimit(c.hpi, text, null, null, 4000);
                const changed = res.value !== c.hpi;
                if (changed) {
                  c.setHpi(res.value);
                  c.markDirty();
                }
                if (res.truncated) {
                  showToast(
                    changed
                      ? "Texto recortado al límite de 4000 caracteres en Enfermedad actual. Tu borrador de voz sigue visible."
                      : "Enfermedad actual ya alcanzó el límite de 4000 caracteres. Tu borrador de voz sigue visible.",
                    { tone: "info" },
                  );
                }
                return { changed, truncated: res.truncated };
              }}
              onInsertAssessment={(text) => {
                const res = insertTextAtCursorWithLimit(c.assessment, text, null, null, 4000);
                const changed = res.value !== c.assessment;
                if (changed) {
                  c.setAssessment(res.value);
                  c.markDirty();
                }
                if (res.truncated) {
                  showToast(
                    changed
                      ? "Texto recortado al límite de 4000 caracteres en Valoración. Tu borrador de voz sigue visible."
                      : "Valoración ya alcanzó el límite de 4000 caracteres. Tu borrador de voz sigue visible.",
                    { tone: "info" },
                  );
                }
                return { changed, truncated: res.truncated };
              }}
              onInsertIndications={(text) => {
                const res = insertTextAtCursorWithLimit(c.indications, text, null, null, 4000);
                const changed = res.value !== c.indications;
                if (changed) {
                  c.setIndications(res.value);
                  c.markDirty();
                }
                if (res.truncated) {
                  showToast(
                    changed
                      ? "Texto recortado al límite de 4000 caracteres en Plan e indicaciones. Tu borrador de voz sigue visible."
                      : "Plan e indicaciones ya alcanzó el límite de 4000 caracteres. Tu borrador de voz sigue visible.",
                    { tone: "info" },
                  );
                }
                return { changed, truncated: res.truncated };
              }}
            />
          )}

          {aiDraftError && (
            <p className="field-error small" role="alert">
              {aiDraftError}
            </p>
          )}

          {aiDraftBundle && (
            <AiDraftReviewCard
              key={aiDraftKey}
              bundle={aiDraftBundle}
              applying={aiApplying}
              canWriteEncounters={c.canWriteEncounters}
              canWriteAddendum={canUseClosedAddendumAi}
              canWriteMeasurements={c.canWriteMeasurements}
              canDraftDocuments={c.docPermissions?.clinicalDocumentsDraft === "granted"}
              isConfidentialEncounter={c.isConfidentialEncounter}
              onApply={handleApplyAiDraft}
              onDismiss={() => setAiDraftBundle(null)}
            />
          )}

          <ConsultationSoapCard
            patientId={patientId}
            encounterId={c.activeEncounterId}
            isEditing={Boolean(c.activeEncounterId)}
            zone={c.zone}
            accountDisplayName={c.account?.displayName ?? null}
            gpMode={c.gpMode}
            disabled={!c.canWriteEncounters || c.saving}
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

          {slots?.afterSoap}

          {(c.gpMode || c.examRow !== null) && (
            <GeneralPhysicalExamBlock
              draft={c.examDraft}
              disabled={!c.gpMode || !c.canWriteEncounters || c.saving}
              onChange={(next) => { c.setExamDraft(next); c.markDirty(); }}
            />
          )}

          <EncounterDiagnosesBlock
            patientId={patientId}
            encounterId={c.activeEncounterId}
            diagnoses={c.diagnoses}
            conditions={c.conditions}
            canWriteConditions={c.canWriteConditions}
            disabled={!c.canWriteEncounters || c.saving}
            onEnsureEncounterSaved={() => c.saveConsultationCore({ allowEmptyEncounterForLinkedRecord: true })}
            onChanged={(encId) => c.loadWorkspace({ preserveForm: true, encounterIdOverride: encId ?? c.activeEncounterIdRef.current ?? undefined })}
          />

          {slots?.afterDiagnoses}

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
            onEnsureEncounterSaved={() => c.saveConsultationCore({ allowEmptyEncounterForLinkedRecord: true })}
            onChanged={(encId) => c.loadWorkspace({ preserveForm: true, encounterIdOverride: encId ?? c.activeEncounterIdRef.current ?? undefined })}
          />

          {c.isEncounterClosed && c.encStateView && !c.isEncounterInvalidated && (
            <>
              {canUseClosedAddendumAi && (
                <section className="consultation-card" aria-label="Borrador de adenda con IA">
                  <div className="ai-briefing-head">
                    <div>
                      <h2 className="consultation-card__title">
                        <Sparkle size={18} aria-hidden="true" />
                        Borrador de adenda con IA (consulta cerrada)
                      </h2>
                      <p className="small muted">
                        Genera una propuesta de adenda revisable sin modificar la consulta cerrada.
                      </p>
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor={`${baseId}-ai-addendum-input`}>Puntos para la adenda</label>
                    <textarea
                      id={`${baseId}-ai-addendum-input`}
                      rows={2}
                      value={aiAddendumInput}
                      onChange={(e) => setAiAddendumInput(e.target.value)}
                      placeholder="Dicta o escribe los puntos para proponer una adenda…"
                    />
                  </div>
                  <div className="form-actions">
                    <button
                      type="button"
                      className="btn btn--subtle small-button"
                      disabled={aiStructuring || !aiAddendumInput.trim()}
                      onClick={() => void handleRequestAiStructure(aiAddendumInput)}
                    >
                      {aiStructuring ? (
                        <CircleNotch size={14} className="spin" aria-hidden="true" />
                      ) : (
                        <Sparkle size={14} aria-hidden="true" />
                      )}
                      Proponer adenda con IA
                    </button>
                  </div>
                </section>
              )}
              <EncounterAddendaPanel
                key={c.encStateView.encounterId}
                encounter={c.encStateView}
                addenda={c.addenda}
                zone={c.zone}
                canWriteEncounters={Boolean(c.permissions && c.permissions.encounters === "read_write")}
                isOwner={c.viewerRole === "owner"}
                professional={c.professional}
                sectionId="consulta-adendas"
                headingLevel="h2"
                onChanged={() =>
                  c.loadWorkspace({
                    preserveForm: true,
                    encounterIdOverride: c.encStateView?.encounterId ?? undefined,
                  })
                }
              />
            </>
          )}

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
              <button
                type="button"
                className="btn"
                disabled={c.saving}
                onClick={() => {
                  if (voiceUnsavedRef.current) {
                    c.setSaveError("Detén «Modo consulta» o inserta/limpia tu borrador de voz antes de agendar el seguimiento.");
                    return;
                  }
                  void c.handleFollowUp(7);
                }}
              >
                En 7 días
              </button>
              <button
                type="button"
                className="btn"
                disabled={c.saving}
                onClick={() => {
                  if (voiceUnsavedRef.current) {
                    c.setSaveError("Detén «Modo consulta» o inserta/limpia tu borrador de voz antes de agendar el seguimiento.");
                    return;
                  }
                  void c.handleFollowUp(15);
                }}
              >
                En 15 días
              </button>
              <button
                type="button"
                className="btn"
                disabled={c.saving}
                onClick={() => {
                  if (voiceUnsavedRef.current) {
                    c.setSaveError("Detén «Modo consulta» o inserta/limpia tu borrador de voz antes de agendar el seguimiento.");
                    return;
                  }
                  void c.handleFollowUp(30);
                }}
              >
                En 30 días
              </button>
              <button
                type="button"
                className="btn btn--subtle"
                disabled={c.saving}
                onClick={() => {
                  if (voiceUnsavedRef.current) {
                    c.setSaveError("Detén «Modo consulta» o inserta/limpia tu borrador de voz antes de agendar el seguimiento.");
                    return;
                  }
                  void c.handleFollowUp(null);
                }}
              >
                Agendar fecha abierta
              </button>
            </div>
          </section>

          <footer className="consultation-footer-bar">
            <div id={`${baseId}-footer-status`}>
              {c.saveError ? (
                <span className="field-error" role="alert">{c.saveError}</span>
              ) : voiceUnsaved ? (
                <span className="small muted">
                  Detén «Modo consulta» o inserta/limpia el borrador de voz antes de cerrar o salir.
                </span>
              ) : c.dirty || c.docsDirty ? (
                <span className="small muted">
                  {c.canCloseEncounter
                    ? "Guarda los cambios pendientes antes de cerrar la consulta."
                    : "Tienes cambios sin guardar en esta consulta."}
                </span>
              ) : (
                <span className="small muted">Sin cambios pendientes.</span>
              )}
            </div>
            <div className="group">
              {c.canNotifyReceptionCheckout && (
                <button
                  type="button"
                  className="btn"
                  disabled={c.saving}
                  onClick={() => {
                    if (voiceUnsavedRef.current) {
                      c.setSaveError("Detén «Modo consulta» o inserta/limpia tu borrador de voz antes de finalizar la consulta.");
                      return;
                    }
                    void c.finishAndNotifyReception();
                  }}
                >
                  Finalizar y avisar a recepción
                </button>
              )}
              {c.canCloseEncounter && (
                <button
                  type="button"
                  className="btn"
                  disabled={c.saving || c.dirty || c.docsDirty || voiceUnsaved}
                  aria-describedby={c.dirty || c.docsDirty || voiceUnsaved ? `${baseId}-footer-status` : undefined}
                  onClick={() => {
                    setClosureError(null);
                    setClosureOpen(true);
                  }}
                >
                  <Lock size={16} aria-hidden="true" />
                  Cerrar consulta
                </button>
              )}
              <button type="button" className="btn btn--primary" disabled={!c.canWriteEncounters || c.saving} onClick={() => void c.saveConsultationCore()}>
                <FloppyDisk size={16} aria-hidden="true" />
                {c.saving ? "Guardando…" : "Guardar consulta"}
              </button>
            </div>
          </footer>
        </div>
      </div>

      <EncounterClosureModal
        open={closureOpen}
        busy={c.saving}
        error={closureError}
        onClose={() => setClosureOpen(false)}
        onConfirm={async () => {
          const result = await c.closeActiveEncounter();
          if (result.ok) {
            setClosureOpen(false);
            setClosureError(null);
          } else if (result.error) {
            setClosureError(result.error);
          }
        }}
      />

      <Modal open={blocker.state === "blocked"} title="Cambios sin guardar" onClose={() => blocker.reset?.()} initialFocusRef={keepEditingRef} alert>
        <p className="muted">Si sales ahora, los cambios no guardados de esta consulta se perderán.</p>
        <div className="dialog-actions">
          <button ref={keepEditingRef} type="button" className="btn btn--primary" onClick={() => blocker.reset?.()}>Seguir editando</button>
          <button type="button" className="btn" onClick={() => blocker.proceed?.()}>Descartar y salir</button>
        </div>
      </Modal>
    </div>
  );
}

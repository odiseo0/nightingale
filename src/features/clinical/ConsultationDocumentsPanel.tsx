import { useEffect, useId, useRef, useState } from "react";
import { FilePdf, FileText, PaperPlaneTilt, Plus } from "@phosphor-icons/react";
import Select from "../../components/primitives/Select";
import {
  createDiagnosticOrderDraft,
  createMedicalCertificateDraft,
  createMedicalLeaveDraft,
  createPrescriptionDraft,
  createSpecialistReferralDraft,
  openClinicalDocumentArtifactPdf,
  syncAndEmitClinicalDocument,
  type ClinicalDocumentView,
  type CopyKind,
  type DocumentType,
  type MedicalLeaveScope,
  type ReferralPriority,
} from "../../shared/api/clinical-documents";
import type { IdentifierState } from "../../shared/api/patients";
import { civilToday } from "../appointments/presentation";
import { addDaysIso, computeInclusiveRestDays } from "./consultation-helpers";
import {
  DOCUMENT_TYPE_SHORT_LABELS,
  documentTitleOf,
  formatDocumentError,
} from "./document-helpers";

interface ConsultationDocumentsPanelProps {
  patientId: string;
  encounterId: string | null;
  zone: string;
  primaryDiagnosisLabel?: string | null;
  encounterIndications?: string | null;
  isConfidentialEncounter?: boolean;
  documents: ClinicalDocumentView[];
  identifiers?: IdentifierState[];
  canRead: boolean;
  canDraft: boolean;
  isOwner: boolean;
  disabled?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onEnsureEncounterSaved: () => Promise<string | null>;
  onChanged: (encounterId?: string) => Promise<void>;
}

type InlineDocKind =
  | "prescription"
  | "diagnostic_order"
  | "medical_leave"
  | "medical_certificate"
  | "specialist_referral";

const INLINE_DOC_TABS: ReadonlyArray<{ id: InlineDocKind; short: string; label: string }> = [
  { id: "prescription", short: "REC", label: "Récipe" },
  { id: "diagnostic_order", short: "ORD", label: "Orden" },
  { id: "medical_leave", short: "REP", label: "Reposo" },
  { id: "medical_certificate", short: "CST", label: "Constancia" },
  { id: "specialist_referral", short: "REF", label: "Referencia" },
];

const COPY_FOR_TYPE: Partial<Record<DocumentType, CopyKind>> = {
  prescription: "patient",
  diagnostic_order: "diagnostic_order",
  parent_guidance: "parent_guidance",
  informed_consent: "informed_consent",
  vaccination_certificate: "vaccination_certificate",
  medical_leave: "medical_leave",
  medical_certificate: "medical_certificate",
  specialist_referral: "specialist_referral",
};

/**
 * T06 · Panel inline de documentos clínicos (REC/ORD/REP/CST/REF) dentro de
 * la consulta unificada — CERO modales anidados (`DESIGN-RULES.md` §20).
 * En `REP`, `includeDiagnosis` inicia explícitamente en `false`.
 */
export default function ConsultationDocumentsPanel({
  patientId,
  encounterId,
  zone,
  primaryDiagnosisLabel = null,
  encounterIndications = null,
  isConfidentialEncounter = false,
  documents,
  identifiers = [],
  canRead,
  canDraft,
  isOwner,
  disabled = false,
  onDirtyChange,
  onEnsureEncounterSaved,
  onChanged,
}: ConsultationDocumentsPanelProps) {
  const baseId = useId();
  const today = civilToday(zone);
  const [activeKind, setActiveKind] = useState<InlineDocKind | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // REC
  const [medName, setMedName] = useState("");
  const [medDosage, setMedDosage] = useState("");
  const [medNotes, setMedNotes] = useState("");
  // ORD
  const [examName, setExamName] = useState("");
  const [examReason, setExamReason] = useState("");
  const [examNotes, setExamNotes] = useState("");
  // REP (includeDiagnosis defaults explicitly to false)
  const [leaveScope, setLeaveScope] = useState<MedicalLeaveScope>("work");
  const [leaveStart, setLeaveStart] = useState(today);
  const [leaveEnd, setLeaveEnd] = useState(addDaysIso(today, 2));
  const [leaveDatesTouched, setLeaveDatesTouched] = useState(false);
  const [includeDiagnosis, setIncludeDiagnosis] = useState(false);
  const [leaveDiagnosisText, setLeaveDiagnosisText] = useState("");
  const [leaveRecommendations, setLeaveRecommendations] = useState("");
  // CST
  const [certPurpose, setCertPurpose] = useState("Constancia de asistencia médica");
  const [certRecipient, setCertRecipient] = useState("");
  const [certBody, setCertBody] = useState("");
  // REF
  const [refSpecialty, setRefSpecialty] = useState("");
  const [refProfessional, setRefProfessional] = useState("");
  const [refPriority, setRefPriority] = useState<ReferralPriority>("routine");
  const [refReason, setRefReason] = useState("");
  const [refSummary, setRefSummary] = useState("");
  const [selectedIdentifierId, setSelectedIdentifierId] = useState<string>(identifiers[0]?.id ?? "");

  useEffect(() => {
    if (!leaveDatesTouched) {
      setLeaveStart(today);
      setLeaveEnd(addDaysIso(today, 2));
    }
  }, [today, leaveDatesTouched]);

  useEffect(() => {
    if (!selectedIdentifierId || !identifiers.some((i) => i.id === selectedIdentifierId)) {
      setSelectedIdentifierId(identifiers[0]?.id ?? "");
    }
  }, [identifiers, selectedIdentifierId]);

  function resetTabFields(kind: InlineDocKind) {
    if (kind === "prescription") {
      setMedName("");
      setMedDosage("");
      setMedNotes("");
    } else if (kind === "diagnostic_order") {
      setExamName("");
      setExamReason("");
      setExamNotes("");
    } else if (kind === "medical_leave") {
      setLeaveScope("work");
      setLeaveStart(today);
      setLeaveEnd(addDaysIso(today, 2));
      setLeaveDatesTouched(false);
      setIncludeDiagnosis(false);
      setLeaveDiagnosisText("");
      setLeaveRecommendations("");
    } else if (kind === "medical_certificate") {
      setCertPurpose("Constancia de asistencia médica");
      setCertRecipient("");
      setCertBody("");
    } else {
      setRefSpecialty("");
      setRefProfessional("");
      setRefPriority("routine");
      setRefReason("");
      setRefSummary("");
    }
  }

  // Track dirtiness across every inline tab so switching/toggling tabs never hides unsaved drafts.
  const inlineDirty = Boolean(
    medName.trim() ||
      medDosage.trim() ||
      medNotes.trim() ||
      examName.trim() ||
      examReason.trim() ||
      examNotes.trim() ||
      leaveDatesTouched ||
      leaveScope !== "work" ||
      includeDiagnosis ||
      leaveDiagnosisText.trim() ||
      leaveRecommendations.trim() ||
      certPurpose.trim() !== "Constancia de asistencia médica" ||
      certRecipient.trim() ||
      certBody.trim() ||
      refSpecialty.trim() ||
      refProfessional.trim() ||
      refPriority !== "routine" ||
      refReason.trim() ||
      refSummary.trim(),
  );

  useEffect(() => {
    onDirtyChange?.(inlineDirty);
    return () => {
      onDirtyChange?.(false);
    };
  }, [inlineDirty, onDirtyChange]);

  if (!canRead && !canDraft) {
    return null;
  }

  const restDays = computeInclusiveRestDays(leaveStart, leaveEnd);
  const linkedDocs = encounterId
    ? documents.filter((d) => d.visible.encounterId === encounterId)
    : [];

  function validateActiveForm(): string | null {
    if (!activeKind) return "Selecciona un tipo de documento.";
    if (activeKind === "prescription") {
      if (!medName.trim() || !medDosage.trim()) {
        return "Indica el medicamento y la pauta de dosificación.";
      }
      return null;
    }
    if (activeKind === "diagnostic_order") {
      if (!examName.trim()) {
        return "Indica el estudio o examen solicitado.";
      }
      return null;
    }
    if (activeKind === "medical_leave") {
      if (restDays === null) {
        return "El rango de fechas del reposo debe ser válido (1 a 365 días inclusive).";
      }
      if (includeDiagnosis && !leaveDiagnosisText.trim()) {
        return "Indica el diagnóstico que deseas incluir o desmarca la opción.";
      }
      return null;
    }
    if (activeKind === "medical_certificate") {
      if (!certPurpose.trim() || !certBody.trim()) {
        return "Indica el propósito y el texto de la constancia.";
      }
      return null;
    }
    if (!refSpecialty.trim() || !refReason.trim()) {
      return "Indica la especialidad destino y el motivo de referencia.";
    }
    return null;
  }

  async function syncAndEmitDocument(
    documentId: string,
    opts?: { fromExisting?: boolean },
  ): Promise<{ ok: boolean; message: string }> {
    try {
      const result = await syncAndEmitClinicalDocument({
        documentId,
        selectedPatientIdentifierId: selectedIdentifierId || identifiers[0]?.id || null,
      });
      if (result.status === "accepted") {
        return { ok: true, message: "Documento emitido correctamente." };
      }
      return {
        ok: false,
        message: `No se pudo emitir el documento (estado: ${result.status}). El borrador permanece guardado en esta lista.`,
      };
    } catch (err: unknown) {
      const msg = formatDocumentError(err);
      return {
        ok: false,
        message: opts?.fromExisting ? msg : `Borrador guardado. ${msg}`,
      };
    }
  }

  const effectiveCanDraft = canDraft && !isConfidentialEncounter;

  async function saveDraft(emitAfter: boolean) {
    if (isConfidentialEncounter) {
      setError("No se pueden vincular documentos clínicos a una atención confidencial de adolescencia (D52).");
      return;
    }
    if (!effectiveCanDraft || !activeKind || busyRef.current) return;
    const validationError = validateActiveForm();
    if (validationError) {
      setError(validationError);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const targetEncounterId = encounterId ?? (await onEnsureEncounterSaved());
      if (!targetEncounterId) {
        setError("Guarda primero la consulta para vincular el documento.");
        return;
      }
      let saved;
      if (activeKind === "prescription") {
        saved = await createPrescriptionDraft({
          patientId,
          encounterId: targetEncounterId,
          items: [{ medicationName: medName.trim(), dosageInstructions: medDosage.trim() }],
          generalInstructions: medNotes.trim() || null,
        });
        setMedName("");
        setMedDosage("");
        setMedNotes("");
      } else if (activeKind === "diagnostic_order") {
        saved = await createDiagnosticOrderDraft({
          patientId,
          encounterId: targetEncounterId,
          clinicalReason:
            examReason.trim() ||
            primaryDiagnosisLabel?.trim() ||
            "Estudio diagnóstico solicitado en consulta",
          items: [{ examName: examName.trim(), itemNotes: examNotes.trim() || null }],
          generalInstructions: null,
        });
        setExamName("");
        setExamReason("");
        setExamNotes("");
      } else if (activeKind === "medical_leave") {
        saved = await createMedicalLeaveDraft({
          patientId,
          encounterId: targetEncounterId,
          scope: leaveScope,
          startDate: leaveStart,
          endDate: leaveEnd,
          includeDiagnosis,
          diagnosisText: includeDiagnosis ? leaveDiagnosisText.trim() : null,
          recommendations: leaveRecommendations.trim() || null,
        });
        setIncludeDiagnosis(false);
        setLeaveDiagnosisText("");
        setLeaveRecommendations("");
        setLeaveDatesTouched(false);
      } else if (activeKind === "medical_certificate") {
        saved = await createMedicalCertificateDraft({
          patientId,
          encounterId: targetEncounterId,
          purpose: certPurpose.trim(),
          certificateBody: certBody.trim(),
          recipient: certRecipient.trim() || null,
        });
        setCertBody("");
        setCertRecipient("");
      } else {
        saved = await createSpecialistReferralDraft({
          patientId,
          encounterId: targetEncounterId,
          targetSpecialty: refSpecialty.trim(),
          targetProfessionalName: refProfessional.trim() || null,
          priority: refPriority,
          referralReason: refReason.trim(),
          clinicalSummary: refSummary.trim() || null,
        });
        setRefSpecialty("");
        setRefProfessional("");
        setRefReason("");
        setRefSummary("");
      }

      if (emitAfter && isOwner) {
        try {
          const outcome = await syncAndEmitDocument(saved.documentId, { fromExisting: false });
          if (outcome.ok) {
            setNotice(outcome.message);
          } else {
            setError(outcome.message);
          }
        } catch (emitErr: unknown) {
          setError(
            `Borrador guardado, pero no se pudo emitir: ${formatDocumentError(emitErr)}`,
          );
        }
      } else {
        setNotice("Borrador guardado.");
      }
      resetTabFields(activeKind);
      setActiveKind(null);
      await onChanged(targetEncounterId);
    } catch (err: unknown) {
      setError(formatDocumentError(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function handleEmitExisting(doc: ClinicalDocumentView) {
    if (!isOwner || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const outcome = await syncAndEmitDocument(doc.documentId, { fromExisting: true });
      if (outcome.ok) {
        setNotice(outcome.message);
      } else {
        setError(outcome.message);
      }
      await onChanged(encounterId ?? undefined);
    } catch (err: unknown) {
      setError(formatDocumentError(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function handleOpenPdf(doc: ClinicalDocumentView, copyKind: CopyKind) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await openClinicalDocumentArtifactPdf({ documentId: doc.documentId, copyKind });
    } catch (err: unknown) {
      setError(formatDocumentError(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <section
      id="consulta-documentos"
      className="consultation-card"
      aria-labelledby={`${baseId}-title`}
    >
      <div className="consultation-card__header">
        <h2 id={`${baseId}-title`} className="consultation-card__title">
          <FileText size={18} aria-hidden="true" /> Documentos de la consulta
        </h2>
        <span className="badge tabular" data-tone="neutral">
          {linkedDocs.length}
        </span>
      </div>

      {isConfidentialEncounter && (
        <p className="notice small" role="status">
          Atención confidencial de adolescencia (LOPNNA): no se vinculan ni crean documentos clínicos desde esta consulta para preservar la confidencialidad.
        </p>
      )}

      {effectiveCanDraft && (
        <div className="consultation-doc-tabs" role="group" aria-label="Crear documento clínico">
          {INLINE_DOC_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className="general-exam-chip"
              aria-pressed={activeKind === tab.id}
              disabled={disabled || busy}
              onClick={() => {
                setActiveKind((prev) => (prev === tab.id ? null : tab.id));
                setError(null);
              }}
            >
              <Plus size={14} aria-hidden="true" />
              <span>
                {tab.label} ({tab.short})
              </span>
            </button>
          ))}
        </div>
      )}

      {effectiveCanDraft && encounterIndications?.trim() && (
        <div className="group" role="group" aria-label="Puente explícito desde indicaciones (A02)">
          <button
            type="button"
            className="btn btn--subtle small-button"
            disabled={disabled || busy}
            onClick={() => {
              const trimmed = encounterIndications.trim();
              setMedNotes((prev) => prev.trim() || trimmed);
              setActiveKind("prescription");
              setError(null);
            }}
          >
            Crear borrador de récipe con estas indicaciones
          </button>
          <button
            type="button"
            className="btn btn--subtle small-button"
            disabled={disabled || busy}
            onClick={() => {
              const trimmed = encounterIndications.trim();
              setExamNotes((prev) => prev.trim() || trimmed);
              setActiveKind("diagnostic_order");
              setError(null);
            }}
          >
            Crear borrador de orden con estas indicaciones
          </button>
        </div>
      )}

      {effectiveCanDraft && activeKind && (
        <fieldset className="consultation-fieldset" disabled={disabled || busy}>
          <div className="consultation-doc-form">
            {activeKind === "prescription" && (
              <>
                <div className="settings-grid-2">
                  <div className="field">
                    <label htmlFor={`${baseId}-med`}>Medicamento</label>
                    <input
                      id={`${baseId}-med`}
                      maxLength={200}
                      value={medName}
                      onChange={(e) => setMedName(e.target.value)}
                      placeholder="Ej. Losartán 50 mg"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`${baseId}-dose`}>Indicaciones</label>
                    <input
                      id={`${baseId}-dose`}
                      maxLength={500}
                      value={medDosage}
                      onChange={(e) => setMedDosage(e.target.value)}
                      placeholder="Ej. 1 tableta cada 24 h"
                    />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor={`${baseId}-rxnotes`}>Notas generales (opcional)</label>
                  <textarea
                    id={`${baseId}-rxnotes`}
                    rows={2}
                    maxLength={2000}
                    value={medNotes}
                    onChange={(e) => setMedNotes(e.target.value)}
                  />
                </div>
              </>
            )}

            {activeKind === "diagnostic_order" && (
              <>
                <div className="settings-grid-2">
                  <div className="field">
                    <label htmlFor={`${baseId}-exam`}>Examen o estudio solicitado</label>
                    <input
                      id={`${baseId}-exam`}
                      maxLength={200}
                      value={examName}
                      onChange={(e) => setExamName(e.target.value)}
                      placeholder="Ej. Hematología completa"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`${baseId}-ereason`}>Motivo clínico (opcional)</label>
                    <input
                      id={`${baseId}-ereason`}
                      maxLength={500}
                      value={examReason}
                      onChange={(e) => setExamReason(e.target.value)}
                      placeholder={primaryDiagnosisLabel || "Ej. Control anual"}
                    />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor={`${baseId}-examnotes`}>Indicaciones (opcional)</label>
                  <textarea
                    id={`${baseId}-examnotes`}
                    rows={2}
                    maxLength={2000}
                    value={examNotes}
                    onChange={(e) => setExamNotes(e.target.value)}
                    placeholder="Ej. En ayunas"
                  />
                </div>
              </>
            )}

            {activeKind === "medical_leave" && (
              <>
                <div className="settings-grid-2">
                  <div className="field">
                    <label htmlFor={`${baseId}-lscope`}>Ámbito del reposo</label>
                    <Select
                      id={`${baseId}-lscope`}
                      value={leaveScope}
                      onChange={(e) => setLeaveScope(e.target.value as MedicalLeaveScope)}
                    >
                      <option value="work">Laboral</option>
                      <option value="school">Escolar / académico</option>
                      <option value="physical_activity">Actividad física</option>
                      <option value="other">Otro</option>
                    </Select>
                  </div>
                  <div className="field">
                    <label htmlFor={`${baseId}-lstart`}>Inicio</label>
                    <input
                      id={`${baseId}-lstart`}
                      type="date"
                      className="tabular"
                      value={leaveStart}
                      onChange={(e) => {
                        setLeaveDatesTouched(true);
                        setLeaveStart(e.target.value);
                      }}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`${baseId}-lend`}>Fin</label>
                    <input
                      id={`${baseId}-lend`}
                      type="date"
                      className="tabular"
                      value={leaveEnd}
                      onChange={(e) => {
                        setLeaveDatesTouched(true);
                        setLeaveEnd(e.target.value);
                      }}
                    />
                  </div>
                  <div className="field">
                    <span className="small muted">Días de reposo (inclusivo)</span>
                    <strong className="tabular">
                      {restDays !== null
                        ? `${restDays} ${restDays === 1 ? "día" : "días"}`
                        : "Rango inválido"}
                    </strong>
                  </div>
                </div>
                <label className="settings-check-row" htmlFor={`${baseId}-lincdx`}>
                  <input
                    id={`${baseId}-lincdx`}
                    type="checkbox"
                    checked={includeDiagnosis}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setIncludeDiagnosis(checked);
                      if (checked && !leaveDiagnosisText && primaryDiagnosisLabel) {
                        setLeaveDiagnosisText(primaryDiagnosisLabel);
                      } else if (!checked) {
                        setLeaveDiagnosisText("");
                      }
                    }}
                  />
                  <span>Incluir diagnóstico en el PDF del reposo (opcional, desactivado por defecto)</span>
                </label>
                {includeDiagnosis && (
                  <div className="field">
                    <label htmlFor={`${baseId}-ldx`}>Diagnóstico a mostrar</label>
                    <input
                      id={`${baseId}-ldx`}
                      maxLength={300}
                      value={leaveDiagnosisText}
                      onChange={(e) => setLeaveDiagnosisText(e.target.value)}
                    />
                  </div>
                )}
                <div className="field">
                  <label htmlFor={`${baseId}-lrec`}>Recomendaciones (opcional)</label>
                  <textarea
                    id={`${baseId}-lrec`}
                    rows={2}
                    maxLength={2000}
                    value={leaveRecommendations}
                    onChange={(e) => setLeaveRecommendations(e.target.value)}
                  />
                </div>
              </>
            )}

            {activeKind === "medical_certificate" && (
              <>
                <div className="settings-grid-2">
                  <div className="field">
                    <label htmlFor={`${baseId}-cpurp`}>Propósito</label>
                    <input
                      id={`${baseId}-cpurp`}
                      maxLength={300}
                      value={certPurpose}
                      onChange={(e) => setCertPurpose(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`${baseId}-crecip`}>Destinatario (opcional)</label>
                    <input
                      id={`${baseId}-crecip`}
                      maxLength={200}
                      value={certRecipient}
                      onChange={(e) => setCertRecipient(e.target.value)}
                      placeholder="Ej. A quien pueda interesar"
                    />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor={`${baseId}-cbody`}>Cuerpo de la constancia</label>
                  <textarea
                    id={`${baseId}-cbody`}
                    rows={3}
                    maxLength={4000}
                    value={certBody}
                    onChange={(e) => setCertBody(e.target.value)}
                    placeholder="Se hace constar que…"
                  />
                </div>
              </>
            )}

            {activeKind === "specialist_referral" && (
              <>
                <div className="settings-grid-2">
                  <div className="field">
                    <label htmlFor={`${baseId}-rspec`}>Especialidad destino</label>
                    <input
                      id={`${baseId}-rspec`}
                      maxLength={160}
                      value={refSpecialty}
                      onChange={(e) => setRefSpecialty(e.target.value)}
                      placeholder="Ej. Cardiología"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`${baseId}-rprio`}>Prioridad</label>
                    <Select
                      id={`${baseId}-rprio`}
                      value={refPriority}
                      onChange={(e) => setRefPriority(e.target.value as ReferralPriority)}
                    >
                      <option value="routine">Rutinaria</option>
                      <option value="priority">Prioritaria</option>
                      <option value="urgent">Urgente</option>
                    </Select>
                  </div>
                  <div className="field">
                    <label htmlFor={`${baseId}-rprof`}>Profesional destino (opcional)</label>
                    <input
                      id={`${baseId}-rprof`}
                      maxLength={200}
                      value={refProfessional}
                      onChange={(e) => setRefProfessional(e.target.value)}
                    />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor={`${baseId}-rreason`}>Motivo de referencia</label>
                  <textarea
                    id={`${baseId}-rreason`}
                    rows={2}
                    maxLength={1000}
                    value={refReason}
                    onChange={(e) => setRefReason(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor={`${baseId}-rsum`}>Resumen clínico (opcional)</label>
                  <textarea
                    id={`${baseId}-rsum`}
                    rows={2}
                    maxLength={4000}
                    value={refSummary}
                    onChange={(e) => setRefSummary(e.target.value)}
                  />
                </div>
              </>
            )}

            {isOwner && identifiers.length > 1 && (
              <div className="field">
                <label htmlFor={`${baseId}-ident`}>Documento de identidad en el PDF</label>
                <Select
                  id={`${baseId}-ident`}
                  value={selectedIdentifierId}
                  onChange={(e) => setSelectedIdentifierId(e.target.value)}
                >
                  {identifiers.map((ident) => (
                    <option key={ident.id} value={ident.id}>
                      {ident.documentType.toUpperCase()} · {ident.documentNumber}
                    </option>
                  ))}
                </Select>
              </div>
            )}

            <div className="group">
              <button
                type="button"
                className="btn"
                onClick={() => void saveDraft(false)}
              >
                Guardar borrador
              </button>
              {isOwner && (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => void saveDraft(true)}
                >
                  <PaperPlaneTilt size={16} aria-hidden="true" />
                  Guardar y emitir
                </button>
              )}
              <button
                type="button"
                className="btn btn--subtle"
                onClick={() => {
                  resetTabFields(activeKind);
                  setActiveKind(null);
                  setError(null);
                }}
              >
                Cancelar
              </button>
            </div>
          </div>
        </fieldset>
      )}

      {canRead && linkedDocs.length > 0 && (
        <ul className="consultation-dx-list">
          {linkedDocs.map((doc) => {
            const isDraft = doc.visible.status === "draft";
            const isIssued = doc.visible.status === "issued";
            const isRx = doc.visible.documentType === "prescription";
            const singleCopy = COPY_FOR_TYPE[doc.visible.documentType];
            return (
              <li key={doc.documentId} className="consultation-dx-item">
                <div className="consultation-dx-item__main">
                  <span className="badge" data-tone={isIssued ? "success" : "amber"}>
                    {isIssued ? "Emitido" : isDraft ? "Borrador" : doc.visible.status}
                  </span>
                  <strong>{documentTitleOf(doc.visible)}</strong>
                  <span className="small muted">
                    {DOCUMENT_TYPE_SHORT_LABELS[doc.visible.documentType]}
                  </span>
                </div>
                <div className="group">
                  {isDraft && isOwner && (
                    <button
                      type="button"
                      className="btn btn--subtle small-button"
                      disabled={busy}
                      onClick={() => void handleEmitExisting(doc)}
                    >
                      <PaperPlaneTilt size={14} aria-hidden="true" />
                      Emitir
                    </button>
                  )}
                  {isIssued && isRx && (
                    <>
                      <button
                        type="button"
                        className="btn btn--subtle small-button"
                        disabled={busy}
                        onClick={() => void handleOpenPdf(doc, "pharmacy")}
                      >
                        <FilePdf size={14} aria-hidden="true" />
                        PDF farmacia
                      </button>
                      <button
                        type="button"
                        className="btn btn--subtle small-button"
                        disabled={busy}
                        onClick={() => void handleOpenPdf(doc, "patient")}
                      >
                        <FilePdf size={14} aria-hidden="true" />
                        PDF paciente
                      </button>
                    </>
                  )}
                  {isIssued && !isRx && singleCopy && (
                    <button
                      type="button"
                      className="btn btn--subtle small-button"
                      disabled={busy}
                      onClick={() => void handleOpenPdf(doc, singleCopy)}
                    >
                      <FilePdf size={14} aria-hidden="true" />
                      Abrir PDF
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="small muted" role="status">
          {notice}
        </p>
      )}
    </section>
  );
}

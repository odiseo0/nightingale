import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import type { EncounterState, EntityView as ClinicalEntityView } from "../../shared/api/clinical";
import { visibleClinical } from "../../shared/api/clinical";
import {
  createMedicalCertificateDraft,
  createMedicalLeaveDraft,
  createSpecialistReferralDraft,
  updateMedicalCertificateDraft,
  updateMedicalLeaveDraft,
  updateSpecialistReferralDraft,
  type ClinicalDocumentState,
  type ClinicalDocumentView,
  type DocumentDraftSaved,
  type DraftBaseInput,
  type MedicalLeaveScope,
  type ReferralPriority,
} from "../../shared/api/clinical-documents";
import { civilToday } from "../appointments/presentation";
import { addDaysIso, computeInclusiveRestDays } from "./consultation-helpers";
import { formatDocumentError } from "./document-helpers";
import { sanitizeDocumentEncounterId } from "./document-prefill";
import { formatClinicalKnownDate } from "./record-helpers";

export type GeneralDocumentKind =
  | "medical_leave"
  | "medical_certificate"
  | "specialist_referral";

interface Props {
  open: boolean;
  kind: GeneralDocumentKind;
  patientId: string;
  zone: string;
  mode: "create" | "edit";
  editingView: ClinicalDocumentView | null;
  prefillFrom: ClinicalDocumentState | null;
  initialAppointmentId?: string | null;
  encounters: ClinicalEntityView<EncounterState>[];
  canReadEncounters?: boolean;
  onClose: () => void;
  onSaved: (saved: DocumentDraftSaved, message: string) => void;
}

const TITLES: Record<GeneralDocumentKind, { create: string; edit: string }> = {
  medical_leave: { create: "Nuevo reposo médico", edit: "Editar borrador de reposo" },
  medical_certificate: { create: "Nueva constancia médica", edit: "Editar borrador de constancia" },
  specialist_referral: { create: "Nueva referencia a especialista", edit: "Editar borrador de referencia" },
};

function draftBaseOf(view: ClinicalDocumentView): DraftBaseInput {
  if (view.provisional) {
    return { kind: "local_operation", operationId: view.provisional.operationId };
  }
  return { kind: "accepted", version: view.accepted?.version ?? view.visible.version };
}

/**
 * Editor modal para borradores de Reposo (`REP`), Constancia (`CST`) y
 * Referencia (`REF`) desde la sección Documentos clínicos.
 * En `REP`, `includeDiagnosis` inicia explícitamente en `false`.
 */
export default function ClinicalGeneralDocumentEditorModal({
  open,
  kind,
  patientId,
  zone,
  mode,
  editingView,
  prefillFrom,
  initialAppointmentId = null,
  encounters,
  canReadEncounters = false,
  onClose,
  onSaved,
}: Props) {
  const baseId = useId();
  const today = civilToday(zone);
  const [encounterId, setEncounterId] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const lastResetKeyRef = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // REP
  const [scope, setScope] = useState<MedicalLeaveScope>("work");
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(addDaysIso(today, 2));
  const [includeDiagnosis, setIncludeDiagnosis] = useState(false);
  const [diagnosisText, setDiagnosisText] = useState("");
  const [recommendations, setRecommendations] = useState("");
  // CST
  const [purpose, setPurpose] = useState("Constancia de asistencia médica");
  const [recipient, setRecipient] = useState("");
  const [certificateBody, setCertificateBody] = useState("");
  // REF
  const [targetSpecialty, setTargetSpecialty] = useState("");
  const [targetProfessionalName, setTargetProfessionalName] = useState("");
  const [priority, setPriority] = useState<ReferralPriority>("routine");
  const [referralReason, setReferralReason] = useState("");
  const [clinicalSummary, setClinicalSummary] = useState("");
  const [studiesSummary, setStudiesSummary] = useState("");

  const editingDocId = editingView?.documentId ?? "";
  const prefillDocId = prefillFrom?.id ?? "";
  const resetKey = open ? `${kind}:${mode}:${editingDocId}:${prefillDocId}` : null;

  useEffect(() => {
    if (!open || !resetKey) {
      lastResetKeyRef.current = null;
      return;
    }
    if (lastResetKeyRef.current === resetKey) return;
    lastResetKeyRef.current = resetKey;
    setError(null);
    const source = mode === "edit" ? editingView?.visible ?? null : prefillFrom;
    setEncounterId(
      sanitizeDocumentEncounterId(source?.encounterId, encounters, canReadEncounters),
    );
    if (kind === "medical_leave") {
      const ml = source?.medicalLeave;
      setScope(ml?.scope ?? "work");
      setStartDate(ml?.startDate ?? today);
      setEndDate(ml?.endDate ?? addDaysIso(today, 2));
      setIncludeDiagnosis(ml?.includeDiagnosis === true);
      setDiagnosisText(ml?.diagnosisText ?? "");
      setRecommendations(ml?.recommendations ?? "");
    } else if (kind === "medical_certificate") {
      const mc = source?.medicalCertificate;
      setPurpose(mc?.purpose ?? "Constancia de asistencia médica");
      setRecipient(mc?.recipient ?? "");
      setCertificateBody(mc?.certificateBody ?? "");
    } else {
      const sr = source?.specialistReferral;
      setTargetSpecialty(sr?.targetSpecialty ?? "");
      setTargetProfessionalName(sr?.targetProfessionalName ?? "");
      setPriority(sr?.priority ?? "routine");
      setReferralReason(sr?.referralReason ?? "");
      setClinicalSummary(sr?.clinicalSummary ?? "");
      setStudiesSummary(sr?.studiesSummary ?? "");
    }
  }, [open, resetKey, kind, mode, editingView, prefillFrom, today, encounters, canReadEncounters]);

  const restDays = computeInclusiveRestDays(startDate, endDate);
  const validEncounters = encounters
    .map((r) => visibleClinical(r))
    .filter(
      (e): e is EncounterState =>
        e !== null && e.recordStatus === "valid" && !e.isAdolescentConfidential,
    )
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;
    setError(null);

    const isEdit = mode === "edit" && editingView !== null;
    const encValue = encounterId.trim() || null;

    if (kind === "medical_leave") {
      if (restDays === null) {
        setError("El rango de fechas debe ser válido (1 a 365 días inclusive).");
        return;
      }
      if (includeDiagnosis && !diagnosisText.trim()) {
        setError("Indica el diagnóstico a mostrar o desactiva la opción de incluir diagnóstico.");
        return;
      }
    } else if (kind === "medical_certificate") {
      if (!purpose.trim() || !certificateBody.trim()) {
        setError("Indica el propósito y el texto de la constancia.");
        return;
      }
    } else {
      if (!targetSpecialty.trim() || !referralReason.trim()) {
        setError("Indica la especialidad destino y el motivo de referencia.");
        return;
      }
    }

    busyRef.current = true;
    setBusy(true);
    try {
      let saved: DocumentDraftSaved;

      if (kind === "medical_leave") {
        const safeDiagnosis = includeDiagnosis ? diagnosisText.trim() : null;
        saved = isEdit
          ? await updateMedicalLeaveDraft({
              documentId: editingView.documentId,
              base: draftBaseOf(editingView),
              patch: {
                encounterId: encValue,
                scope,
                startDate,
                endDate,
                includeDiagnosis,
                diagnosisText: safeDiagnosis,
                recommendations: recommendations.trim() || null,
              },
            })
          : await createMedicalLeaveDraft({
              patientId,
              appointmentId: prefillFrom?.appointmentId ?? initialAppointmentId ?? null,
              encounterId: encValue,
              scope,
              startDate,
              endDate,
              includeDiagnosis,
              diagnosisText: safeDiagnosis,
              recommendations: recommendations.trim() || null,
            });
      } else if (kind === "medical_certificate") {
        saved = isEdit
          ? await updateMedicalCertificateDraft({
              documentId: editingView.documentId,
              base: draftBaseOf(editingView),
              patch: {
                encounterId: encValue,
                purpose: purpose.trim(),
                certificateBody: certificateBody.trim(),
                recipient: recipient.trim() || null,
              },
            })
          : await createMedicalCertificateDraft({
              patientId,
              appointmentId: prefillFrom?.appointmentId ?? initialAppointmentId ?? null,
              encounterId: encValue,
              purpose: purpose.trim(),
              certificateBody: certificateBody.trim(),
              recipient: recipient.trim() || null,
            });
      } else {
        saved = isEdit
          ? await updateSpecialistReferralDraft({
              documentId: editingView.documentId,
              base: draftBaseOf(editingView),
              patch: {
                encounterId: encValue,
                targetSpecialty: targetSpecialty.trim(),
                targetProfessionalName: targetProfessionalName.trim() || null,
                priority,
                referralReason: referralReason.trim(),
                clinicalSummary: clinicalSummary.trim() || null,
                studiesSummary: studiesSummary.trim() || null,
              },
            })
          : await createSpecialistReferralDraft({
              patientId,
              appointmentId: prefillFrom?.appointmentId ?? initialAppointmentId ?? null,
              encounterId: encValue,
              targetSpecialty: targetSpecialty.trim(),
              targetProfessionalName: targetProfessionalName.trim() || null,
              priority,
              referralReason: referralReason.trim(),
              clinicalSummary: clinicalSummary.trim() || null,
              studiesSummary: studiesSummary.trim() || null,
            });
      }
      onSaved(saved, isEdit ? "Borrador actualizado localmente." : "Borrador guardado localmente.");
    } catch (err: unknown) {
      setError(formatDocumentError(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      title={mode === "edit" ? TITLES[kind].edit : TITLES[kind].create}
      maxWidth={620}
      onClose={() => { if (!busy) onClose(); }}
    >
      <form className="clinical-editor-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}

        <fieldset className="consultation-fieldset" disabled={busy}>
        <div className="field">
          <label htmlFor={`${baseId}-enc`}>Atención vinculada (opcional)</label>
          <Select id={`${baseId}-enc`} value={encounterId} onChange={(e) => setEncounterId(e.target.value)}>
            <option value="">Sin atención vinculada</option>
            {validEncounters.map((enc) => (
              <option key={enc.encounterId} value={enc.encounterId}>
                {formatClinicalKnownDate(enc.occurredAt, zone)} · {enc.reason || "Atención clínica"}
              </option>
            ))}
          </Select>
        </div>

        {kind === "medical_leave" && (
          <>
            <div className="settings-grid-2">
              <div className="field">
                <label htmlFor={`${baseId}-scope`}>Ámbito del reposo</label>
                <Select id={`${baseId}-scope`} value={scope} onChange={(e) => setScope(e.target.value as MedicalLeaveScope)}>
                  <option value="work">Laboral</option>
                  <option value="school">Escolar / académico</option>
                  <option value="physical_activity">Actividad física</option>
                  <option value="other">Otro</option>
                </Select>
              </div>
              <div className="field">
                <span className="small muted">Días de reposo (inclusivo)</span>
                <strong className="tabular">
                  {restDays !== null ? `${restDays} ${restDays === 1 ? "día" : "días"}` : "Rango inválido"}
                </strong>
              </div>
              <div className="field">
                <label htmlFor={`${baseId}-start`}>Fecha inicio</label>
                <input id={`${baseId}-start`} type="date" className="tabular" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor={`${baseId}-end`}>Fecha fin</label>
                <input id={`${baseId}-end`} type="date" className="tabular" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </div>
            </div>
            <label className="settings-check-row" htmlFor={`${baseId}-incdx`}>
              <input
                id={`${baseId}-incdx`}
                type="checkbox"
                checked={includeDiagnosis}
                onChange={(e) => setIncludeDiagnosis(e.target.checked)}
              />
              <span>Incluir diagnóstico en el PDF del reposo (opcional, desactivado por defecto)</span>
            </label>
            {includeDiagnosis && (
              <div className="field">
                <label htmlFor={`${baseId}-dx`}>Diagnóstico a mostrar</label>
                <input id={`${baseId}-dx`} maxLength={300} value={diagnosisText} onChange={(e) => setDiagnosisText(e.target.value)} />
              </div>
            )}
            <div className="field">
              <label htmlFor={`${baseId}-rec`}>Recomendaciones (opcional)</label>
              <textarea id={`${baseId}-rec`} rows={2} maxLength={2000} value={recommendations} onChange={(e) => setRecommendations(e.target.value)} />
            </div>
          </>
        )}

        {kind === "medical_certificate" && (
          <>
            <div className="settings-grid-2">
              <div className="field">
                <label htmlFor={`${baseId}-purpose`}>Propósito</label>
                <input id={`${baseId}-purpose`} maxLength={300} value={purpose} onChange={(e) => setPurpose(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor={`${baseId}-recipient`}>Destinatario (opcional)</label>
                <input id={`${baseId}-recipient`} maxLength={200} value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder="Ej. A quien pueda interesar" />
              </div>
            </div>
            <div className="field">
              <label htmlFor={`${baseId}-body`}>Cuerpo de la constancia</label>
              <textarea id={`${baseId}-body`} rows={4} maxLength={4000} value={certificateBody} onChange={(e) => setCertificateBody(e.target.value)} />
            </div>
          </>
        )}

        {kind === "specialist_referral" && (
          <>
            <div className="settings-grid-2">
              <div className="field">
                <label htmlFor={`${baseId}-spec`}>Especialidad destino</label>
                <input id={`${baseId}-spec`} maxLength={160} value={targetSpecialty} onChange={(e) => setTargetSpecialty(e.target.value)} placeholder="Ej. Cardiología" />
              </div>
              <div className="field">
                <label htmlFor={`${baseId}-prio`}>Prioridad</label>
                <Select id={`${baseId}-prio`} value={priority} onChange={(e) => setPriority(e.target.value as ReferralPriority)}>
                  <option value="routine">Rutinaria</option>
                  <option value="priority">Prioritaria</option>
                  <option value="urgent">Urgente</option>
                </Select>
              </div>
              <div className="field">
                <label htmlFor={`${baseId}-prof`}>Profesional destino (opcional)</label>
                <input id={`${baseId}-prof`} maxLength={200} value={targetProfessionalName} onChange={(e) => setTargetProfessionalName(e.target.value)} />
              </div>
            </div>
            <div className="field">
              <label htmlFor={`${baseId}-reason`}>Motivo de referencia</label>
              <textarea id={`${baseId}-reason`} rows={2} maxLength={1000} value={referralReason} onChange={(e) => setReferralReason(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor={`${baseId}-summary`}>Resumen clínico (opcional)</label>
              <textarea id={`${baseId}-summary`} rows={2} maxLength={4000} value={clinicalSummary} onChange={(e) => setClinicalSummary(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor={`${baseId}-studies`}>Estudios relevantes (opcional)</label>
              <textarea id={`${baseId}-studies`} rows={2} maxLength={2000} value={studiesSummary} onChange={(e) => setStudiesSummary(e.target.value)} />
            </div>
          </>
        )}
        </fieldset>

        <div className="dialog-actions">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? "Guardando…" : "Guardar borrador"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

import { FormEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { Lock, ShieldWarning } from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import AiEncounterDraftTrigger from "../ai/AiEncounterDraftTrigger";
import Select from "../../components/primitives/Select";
import { getBookingContext, type AppointmentState, type EntityRow as AppointmentRow } from "../../shared/api/appointments";
import {
  createEncounter,
  listEncounters,
  recordMeasurementsBatch,
  updateEncounter,
  visibleClinical,
  type AllergyState,
  type EncounterKind,
  type EncounterState,
  type EntityView,
  type SourceType,
} from "../../shared/api/clinical";
import { parseEncounterIndications, serializeEncounterIndications } from "./care-helpers";
import { VoiceFieldHeader } from "../voice/VoiceDictationButton";
import ClinicalEncounterPediatricFields from "./ClinicalEncounterPediatricFields";
import ClinicalVitalsBatchFieldset, {
  buildBatchVitalsInputs,
  EMPTY_BATCH_VITALS,
  hasAnyBatchVital,
  type BatchVitalsDraft,
} from "./ClinicalVitalsBatchFieldset";
import { clinicalErrorMessage } from "./presentation";
import {
  activeAllergiesOf,
  baseOfClinical,
  formatClinicalKnownDate,
  SOURCE_TYPE_LABELS,
} from "./record-helpers";
import {
  buildCorrectionDiff,
  eligibleAppointmentsForEncounter,
  encounterLinkFromRow,
  fromLocalDateTimeInput,
  hasEncounterClinicalContent,
  toLocalDateTimeInput,
} from "./visit-helpers";

export { ClinicalNoteModal, type NoteModalProps } from "./ClinicalNoteModal";

interface EncounterModalProps {
  open: boolean;
  patientId: string;
  patientName?: string;
  identityLine?: string;
  zone: string;
  canReadAllergies: boolean;
  canWriteMeasurements?: boolean;
  canDraftDocuments?: boolean;
  canMarkConfidential?: boolean;
  pediatricsModuleActive?: boolean;
  allergies: EntityView<AllergyState>[];
  appointments: AppointmentRow<AppointmentState>[];
  editingRow: EntityView<EncounterState> | null;
  onClose: () => void;
  onSaved: (savedId?: string) => Promise<void>;
  onCreateDocumentDraft?: (
    kind: "prescription" | "diagnostic_order",
    indications: string,
    encounterId?: string,
  ) => void;
}

/** Modal de registro y corrección de atenciones clínicas. */
export function ClinicalEncounterModal({
  open,
  patientId,
  zone,
  canReadAllergies,
  canWriteMeasurements = false,
  canDraftDocuments = false,
  canMarkConfidential = false,
  pediatricsModuleActive = false,
  allergies,
  appointments,
  editingRow,
  onClose,
  onSaved,
  onCreateDocumentDraft,
}: EncounterModalProps) {
  const current = editingRow ? visibleClinical(editingRow) : null;
  const isEditing = Boolean(current);
  const isClosedEncounter = current?.clinicalLockStatus === "closed";
  const isInvalidatedEncounter = current?.recordStatus === "entered-in-error";
  const editingEncounterId = current?.encounterId ?? null;
  const occurredLabelId = useId();
  const endedLabelId = useId();

  const [professionals, setProfessionals] = useState<
    { professionalId: string; publicName: string }[]
  >([]);
  const [profStatus, setProfStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [profRetryTick, setProfRetryTick] = useState(0);
  const [attendingProfessionalId, setAttendingProfessionalId] = useState("");
  const [appointmentId, setAppointmentId] = useState("");
  const [occurredAtLocal, setOccurredAtLocal] = useState("");
  const [endedAtLocal, setEndedAtLocal] = useState("");
  const [reason, setReason] = useState("");
  const [reasonSourceType, setReasonSourceType] = useState<SourceType>("professional");
  const [historyPresentIllness, setHistoryPresentIllness] = useState("");
  const [findings, setFindings] = useState("");
  const [assessment, setAssessment] = useState("");
  const [generalIndications, setGeneralIndications] = useState("");
  const [encounterKind, setEncounterKind] = useState<"" | EncounterKind>("");
  const [iceIdeas, setIceIdeas] = useState("");
  const [iceConcerns, setIceConcerns] = useState("");
  const [iceExpectations, setIceExpectations] = useState("");
  const [whyNowNote, setWhyNowNote] = useState("");
  const [socratesSummary, setSocratesSummary] = useState("");
  const [isAdolescentConfidential, setIsAdolescentConfidential] = useState(false);
  const [vitalsDraft, setVitalsDraft] = useState<BatchVitalsDraft>(EMPTY_BATCH_VITALS);
  const [correctionReason, setCorrectionReason] = useState("");
  const [initialSnapshot, setInitialSnapshot] = useState("");
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const createdEncounterRef = useRef<{
    encounterId?: string;
    linkedEncounter: ReturnType<typeof encounterLinkFromRow>;
    opId: string;
  } | null>(null);
  const vitalsSavedRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const reasonInputRef = useRef<HTMLInputElement>(null);
  const hpiRef = useRef<HTMLTextAreaElement>(null);
  const findingsRef = useRef<HTMLTextAreaElement>(null);
  const assessmentRef = useRef<HTMLTextAreaElement>(null);
  const indicationsRef = useRef<HTMLTextAreaElement>(null);
  const currentRef = useRef(current);
  currentRef.current = current;
  const professionalsRef = useRef(professionals);
  professionalsRef.current = professionals;
  const zoneRef = useRef(zone);
  zoneRef.current = zone;

  const eligibleVisits = useMemo(
    () => eligibleAppointmentsForEncounter(appointments),
    [appointments],
  );

  const activeAllergies = useMemo(
    () =>
      canReadAllergies
        ? activeAllergiesOf(allergies)
            .map((row) => visibleClinical(row)?.substance ?? "")
            .filter(Boolean)
        : [],
    [canReadAllergies, allergies],
  );

  useEffect(() => {
    if (!open || isEditing) return;
    let cancelled = false;
    setProfStatus("loading");
    getBookingContext()
      .then((ctx) => {
        if (cancelled) return;
        const active = (ctx?.professionals ?? [])
          .map((row) => row.accepted)
          .filter((p): p is NonNullable<typeof p> => p !== null && p.status === "active")
          .map((p) => ({ professionalId: p.professionalId, publicName: p.publicName }));
        setProfessionals(active);
        setProfStatus("ready");
        if (active.length === 1) {
          setAttendingProfessionalId((prev) => prev || active[0].professionalId);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setProfStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [open, isEditing, profRetryTick]);

  useEffect(() => {
    if (!open) {
      createdEncounterRef.current = null;
      vitalsSavedRef.current = false;
      return;
    }
    createdEncounterRef.current = null;
    vitalsSavedRef.current = false;
    setError(null);
    setConfirmDiscard(false);
    const item = currentRef.current;
    const currentZone = zoneRef.current;
    const profList = professionalsRef.current;
    if (item) {
      const parsed = parseEncounterIndications(item.indications);
      const initOcc = toLocalDateTimeInput(item.occurredAt, currentZone);
      const initEnd = item.endedAt ? toLocalDateTimeInput(item.endedAt, currentZone) : "";
      const initHpi = item.historyPresentIllness ?? "";
      setAttendingProfessionalId(item.attendingProfessionalId);
      setAppointmentId(item.appointmentId ?? "");
      setOccurredAtLocal(initOcc);
      setEndedAtLocal(initEnd);
      setReason(item.reason ?? "");
      setReasonSourceType(item.reasonSourceType);
      setHistoryPresentIllness(initHpi);
      setFindings(item.findings ?? "");
      setAssessment(item.assessment ?? "");
      setGeneralIndications(parsed.generalIndications);
      setEncounterKind(item.encounterKind ?? "");
      setIceIdeas(item.iceIdeas ?? "");
      setIceConcerns(item.iceConcerns ?? "");
      setIceExpectations(item.iceExpectations ?? "");
      setWhyNowNote(item.whyNowNote ?? "");
      setSocratesSummary(item.socratesSummary ?? "");
      setIsAdolescentConfidential(Boolean(item.isAdolescentConfidential));
      setVitalsDraft(EMPTY_BATCH_VITALS);
      setCorrectionReason("");
      setInitialSnapshot(
        JSON.stringify({
          reason: item.reason ?? "",
          reasonSourceType: item.reasonSourceType,
          hpi: initHpi,
          findings: item.findings ?? "",
          assessment: item.assessment ?? "",
          generalIndications: parsed.generalIndications,
          encounterKind: item.encounterKind ?? "",
          iceIdeas: item.iceIdeas ?? "",
          iceConcerns: item.iceConcerns ?? "",
          iceExpectations: item.iceExpectations ?? "",
          whyNowNote: item.whyNowNote ?? "",
          socratesSummary: item.socratesSummary ?? "",
          isAdolescentConfidential: Boolean(item.isAdolescentConfidential),
          occurredAtLocal: initOcc,
          endedAtLocal: initEnd,
          correctionReason: "",
        }),
      );
    } else {
      const initProf = profList.length === 1 ? profList[0].professionalId : "";
      const initOcc = toLocalDateTimeInput(new Date().toISOString(), currentZone);
      setAttendingProfessionalId(initProf);
      setAppointmentId("");
      setOccurredAtLocal(initOcc);
      setEndedAtLocal("");
      setReason("");
      setReasonSourceType("professional");
      setHistoryPresentIllness("");
      setFindings("");
      setAssessment("");
      setGeneralIndications("");
      setEncounterKind("");
      setIceIdeas("");
      setIceConcerns("");
      setIceExpectations("");
      setWhyNowNote("");
      setSocratesSummary("");
      setIsAdolescentConfidential(false);
      setVitalsDraft(EMPTY_BATCH_VITALS);
      setCorrectionReason("");
      setInitialSnapshot(
        JSON.stringify({
          reason: "",
          reasonSourceType: "professional",
          hpi: "",
          findings: "",
          assessment: "",
          generalIndications: "",
          encounterKind: "",
          iceIdeas: "",
          iceConcerns: "",
          iceExpectations: "",
          whyNowNote: "",
          socratesSummary: "",
          isAdolescentConfidential: false,
          occurredAtLocal: initOcc,
          endedAtLocal: "",
          correctionReason: "",
        }),
      );
    }
  }, [open, editingEncounterId]);

  const encounterDirty =
    open &&
    (hasAnyBatchVital(vitalsDraft) ||
      JSON.stringify({
      reason,
      reasonSourceType,
      hpi: historyPresentIllness,
      findings,
      assessment,
      generalIndications,
      encounterKind,
      iceIdeas,
      iceConcerns,
      iceExpectations,
      whyNowNote,
      socratesSummary,
      isAdolescentConfidential,
      occurredAtLocal,
      endedAtLocal,
      correctionReason,
    }) !== initialSnapshot);

  function requestEncounterClose() {
    if (saving) return;
    if (!isClosedEncounter && encounterDirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    onClose();
  }

  async function persistEncounter(closeAfter: boolean): Promise<{ ok: boolean; encounterId?: string }> {
    if (busyRef.current || isClosedEncounter) return { ok: false };
    setError(null);

    const origOccurredLocal = current ? toLocalDateTimeInput(current.occurredAt, zone) : "";
    const occurredIso =
      isEditing && current && occurredAtLocal === origOccurredLocal
        ? current.occurredAt
        : fromLocalDateTimeInput(occurredAtLocal, zone);
    if (!occurredIso || Date.parse(occurredIso) > Date.now()) {
      setError("Indica una fecha y hora de atención ya ocurrida.");
      return { ok: false };
    }

    const origEndedLocal =
      current && current.endedAt ? toLocalDateTimeInput(current.endedAt, zone) : "";
    const endedIso = !endedAtLocal
      ? null
      : isEditing && current && current.endedAt && endedAtLocal === origEndedLocal
        ? current.endedAt
        : fromLocalDateTimeInput(endedAtLocal, zone);
    if (
      endedAtLocal &&
      (!endedIso || Date.parse(endedIso) < Date.parse(occurredIso) || Date.parse(endedIso) > Date.now())
    ) {
      setError("Indica un fin ya ocurrido, igual o posterior al inicio.");
      return { ok: false };
    }

    if (isEditing && current && editingRow) {
      const cleanCorrectionReason = correctionReason.trim();
      if (!cleanCorrectionReason) {
        setError("Escribe el motivo de la corrección.");
        return { ok: false };
      }
      const parsedOrig = parseEncounterIndications(current.indications);
      const cleanGeneralIndications = generalIndications.trim();
      const combinedIndicationsNext =
        serializeEncounterIndications(cleanGeneralIndications, parsedOrig.medicationInstructions) ??
        "";
      const origCombinedIndications = current.indications ?? "";

      const nextMap: Record<string, string> = {
        occurredAt: occurredIso,
        endedAt: endedIso ?? "",
        reason: reason.trim(),
        reasonSourceType,
        historyPresentIllness: historyPresentIllness.trim(),
        findings: findings.trim(),
        assessment: assessment.trim(),
        generalIndications: cleanGeneralIndications,
        encounterKind,
        iceIdeas: iceIdeas.trim(),
        iceConcerns: iceConcerns.trim(),
        iceExpectations: iceExpectations.trim(),
        whyNowNote: whyNowNote.trim(),
        socratesSummary: socratesSummary.trim(),
        isAdolescentConfidential: isAdolescentConfidential ? "true" : "false",
      };
      const origMap: Record<string, string> = {
        occurredAt: current.occurredAt,
        endedAt: current.endedAt ?? "",
        reason: current.reason ?? "",
        reasonSourceType: current.reasonSourceType,
        historyPresentIllness: current.historyPresentIllness ?? "",
        findings: current.findings ?? "",
        assessment: current.assessment ?? "",
        generalIndications: parsedOrig.generalIndications,
        encounterKind: current.encounterKind ?? "",
        iceIdeas: current.iceIdeas ?? "",
        iceConcerns: current.iceConcerns ?? "",
        iceExpectations: current.iceExpectations ?? "",
        whyNowNote: current.whyNowNote ?? "",
        socratesSummary: current.socratesSummary ?? "",
        isAdolescentConfidential: current.isAdolescentConfidential ? "true" : "false",
      };
      const diff = buildCorrectionDiff(origMap, nextMap, [
        { key: "occurredAt", label: "Fecha y hora", format: (v) => formatClinicalKnownDate(v, zone) },
        { key: "endedAt", label: "Fin de la atención", format: (v) => formatClinicalKnownDate(v, zone) },
        { key: "reason", label: "Motivo" },
        {
          key: "reasonSourceType",
          label: "Fuente del motivo",
          format: (v) => SOURCE_TYPE_LABELS[v as SourceType] ?? v,
        },
        { key: "historyPresentIllness", label: "Historia actual" },
        { key: "findings", label: "Hallazgos" },
        { key: "assessment", label: "Valoración" },
        { key: "generalIndications", label: "Indicaciones" },
        { key: "encounterKind", label: "Tipo de atención" },
        { key: "iceIdeas", label: "ICE — Ideas" },
        { key: "iceConcerns", label: "ICE — Preocupaciones" },
        { key: "iceExpectations", label: "ICE — Expectativas" },
        { key: "whyNowNote", label: "¿Por qué hoy?" },
        { key: "socratesSummary", label: "Resumen SOCRATES" },
        { key: "isAdolescentConfidential", label: "Confidencial LOPNNA" },
      ]);
      if (diff.length === 0) {
        setError("Cambia al menos un dato del registro antes de continuar.");
        return { ok: false };
      }
      const base = baseOfClinical(editingRow);
      if (!base) {
        setError("No se encontró la versión base de la atención.");
        return { ok: false };
      }

      const patch: Record<string, unknown> = { correctionReason: cleanCorrectionReason };
      for (const item of diff) {
        if (item.key === "generalIndications") continue;
        if (item.key === "isAdolescentConfidential") {
          patch.isAdolescentConfidential = isAdolescentConfidential;
        } else if (item.key === "encounterKind") {
          patch.encounterKind = nextMap.encounterKind || "general";
        } else {
          patch[item.key] = nextMap[item.key] || null;
        }
      }
      if (combinedIndicationsNext !== origCombinedIndications) {
        patch.indications = combinedIndicationsNext || null;
      }

      busyRef.current = true;
      setSaving(true);
      try {
        await updateEncounter(current.encounterId, base, patch);
        if (closeAfter) onClose();
        await onSaved(current.encounterId);
        return { ok: true, encounterId: current.encounterId };
      } catch (err: unknown) {
        setError(clinicalErrorMessage(err));
        return { ok: false };
      } finally {
        busyRef.current = false;
        setSaving(false);
      }
    }

    if (!attendingProfessionalId) {
      setError("Selecciona el profesional que atiende.");
      return { ok: false };
    }

    const batchVitals =
      canWriteMeasurements && hasAnyBatchVital(vitalsDraft)
        ? buildBatchVitalsInputs({
            draft: vitalsDraft,
            patientId,
            measuredAtIso: occurredIso,
          })
        : { inputs: [], error: null };
    if (batchVitals.error) {
      setError(batchVitals.error);
      return { ok: false };
    }

    if (
      !createdEncounterRef.current &&
      !hasEncounterClinicalContent({
        reason,
        historyPresentIllness,
        findings,
        assessment,
        indications: generalIndications,
        iceIdeas,
        iceConcerns,
        iceExpectations,
        whyNowNote,
        socratesSummary,
        hasMeasurements: batchVitals.inputs.length > 0,
      })
    ) {
      setError(
        "Registra al menos un dato clínico (motivo, historia, hallazgos, valoración, indicaciones o signos vitales) antes de guardar.",
      );
      return { ok: false };
    }

    busyRef.current = true;
    setSaving(true);
    try {
      const isConfidential = canMarkConfidential && isAdolescentConfidential;
      let createdEncounterId = createdEncounterRef.current?.encounterId;
      let linkedEncounter = createdEncounterRef.current?.linkedEncounter ?? null;

      if (!createdEncounterRef.current) {
        const existingIds = new Set(
          ((await listEncounters(patientId).catch(() => [])) as EntityView<EncounterState>[])
            .map((r) => visibleClinical(r)?.encounterId)
            .filter((id): id is string => Boolean(id)),
        );
        const outcome = await createEncounter({
          patientId,
          appointmentId: appointmentId || null,
          attendingProfessionalId,
          assistantUserId: null,
          occurredAt: occurredIso,
          endedAt: endedIso,
          capturedAtLocal: new Date().toISOString(),
          reason: reason.trim() || null,
          reasonSourceType,
          historyPresentIllness: historyPresentIllness.trim() || null,
          findings: findings.trim() || null,
          assessment: assessment.trim() || null,
          indications: generalIndications.trim() || null,
          ...(encounterKind ? { encounterKind } : {}),
          ...(iceIdeas.trim() ? { iceIdeas: iceIdeas.trim() } : {}),
          ...(iceConcerns.trim() ? { iceConcerns: iceConcerns.trim() } : {}),
          ...(iceExpectations.trim() ? { iceExpectations: iceExpectations.trim() } : {}),
          ...(whyNowNote.trim() ? { whyNowNote: whyNowNote.trim() } : {}),
          ...(socratesSummary.trim() ? { socratesSummary: socratesSummary.trim() } : {}),
          ...(isConfidential ? { isAdolescentConfidential: true } : {}),
        });
        if (outcome !== "noChanges") {
          const opId = outcome.saved.operationId;
          const rows = (await listEncounters(patientId)) as EntityView<EncounterState>[];
          const created =
            rows.find(
              (r) =>
                r.provisional?.operationId === opId ||
                r.operations.some((op) => op.operationId === opId),
            ) ??
            rows.find((r) => {
              const st = visibleClinical(r);
              return Boolean(st && !existingIds.has(st.encounterId));
            });
          createdEncounterId = created ? visibleClinical(created)?.encounterId : undefined;
          // D52: never link measurements or documents to a confidential adolescent encounter.
          linkedEncounter = isConfidential ? null : encounterLinkFromRow(created);
          createdEncounterRef.current = { encounterId: createdEncounterId, linkedEncounter, opId };
        }
      }

      if (batchVitals.inputs.length > 0 && !vitalsSavedRef.current) {
        await recordMeasurementsBatch(
          batchVitals.inputs.map((item) => ({
            ...item,
            encounter: isConfidential ? null : linkedEncounter,
          })),
        );
        vitalsSavedRef.current = true;
      }
      if (closeAfter) onClose();
      await onSaved(createdEncounterId);
      return { ok: true, encounterId: createdEncounterId };
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
      return { ok: false };
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    await persistEncounter(true);
  }

  async function handleBridgeToDocument(kind: "prescription" | "diagnostic_order") {
    if (!onCreateDocumentDraft || isClosedEncounter || isAdolescentConfidential || saving) return;
    const trimmedIndications = generalIndications.trim();
    if (!trimmedIndications) return;
    if (!isEditing || encounterDirty) {
      const saved = await persistEncounter(false);
      if (!saved.ok) return;
      onCreateDocumentDraft(kind, trimmedIndications, saved.encounterId);
      return;
    }
    onCreateDocumentDraft(kind, trimmedIndications, current?.encounterId);
  }

  return (
    <Modal
      open={open}
      onClose={requestEncounterClose}
      maxWidth={680}
      title={isEditing ? "Corregir atención clínica" : "Registrar atención clínica"}
      initialFocusRef={reasonInputRef}
    >
      <form className="fields" onSubmit={(e) => void handleSubmit(e)}>
        {isClosedEncounter && (
          <p className="notice small" role="status">
            <span>
              Esta atención está cerrada formalmente y no admite cambios en el texto original. Para aclaratorias posteriores, registra una adenda desde la ficha de la atención.
            </span>
          </p>
        )}
        {activeAllergies.length > 0 && (
          <div className="clinical-modal-safety" role="status">
            <ShieldWarning size={16} aria-hidden="true" />
            <span>
              <strong>Alergias activas:</strong> {activeAllergies.join(", ")}
            </span>
          </div>
        )}

        <fieldset disabled={isClosedEncounter} className="consultation-fieldset">
        <fieldset className="clinical-editor-group">
          <legend>Datos de la atención</legend>
          <div className={!isEditing && professionals.length !== 1 ? "field-pair" : undefined}>
            {!isEditing && (professionals.length !== 1 || profStatus === "error") && (
              <div className="field">
                <label className="field">
                  <span>Profesional que atiende</span>
                  <Select
                    value={attendingProfessionalId}
                    onChange={(e) => setAttendingProfessionalId(e.target.value)}
                    required
                    disabled={profStatus === "loading"}
                    placeholder={
                      profStatus === "loading"
                        ? "Cargando profesionales…"
                        : "Selecciona un profesional"
                    }
                    options={professionals.map((prof) => ({
                      value: prof.professionalId,
                      label: prof.publicName,
                    }))}
                  />
                </label>
                {profStatus === "error" && (
                  <div className="field-error small" role="alert">
                    <span>No se pudo cargar la lista de profesionales.</span>{" "}
                    <button
                      type="button"
                      className="btn btn--subtle small-button"
                      onClick={() => setProfRetryTick((n) => n + 1)}
                    >
                      Reintentar
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="field">
              <span id={occurredLabelId} className="field-label">
                Fecha y hora
              </span>
              <DatePicker
                mode="datetime"
                aria-labelledby={occurredLabelId}
                timeZone={zone}
                value={occurredAtLocal}
                onChange={setOccurredAtLocal}
                required
              />
            </div>
          </div>

          {(canMarkConfidential || Boolean(current?.isAdolescentConfidential)) && (
            <div className="notice small" role="status">
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={isAdolescentConfidential}
                  disabled={!canMarkConfidential}
                  onChange={(e) => setIsAdolescentConfidential(e.target.checked)}
                />
                <span>
                  <Lock size={14} aria-hidden="true" /> Atención confidencial adolescente (LOPNNA) — oculta a asistentes
                </span>
              </label>
            </div>
          )}

          <details
            className="patient-form-optional"
            open={Boolean(appointmentId || endedAtLocal || reasonSourceType !== "professional")}
          >
            <summary>Metadatos secundarios (cita, fin, fuente del motivo)</summary>
            <div className="patient-form-optional__body">
              {!isEditing && eligibleVisits.length > 0 && (
                <label className="field">
                  <span>
                    Cita vinculada <small>(opcional)</small>
                  </span>
                  <Select
                    value={appointmentId}
                    onChange={(e) => setAppointmentId(e.target.value)}
                    placeholder="Sin cita vinculada"
                    options={eligibleVisits.map((visit) => ({
                      value: visit.appointmentId,
                      label: `${formatClinicalKnownDate(visit.startsAt, zone)} · ${visit.serviceName}`,
                    }))}
                  />
                </label>
              )}

              <label className="field">
                <span>Fuente del motivo</span>
                <Select
                  value={reasonSourceType}
                  onChange={(e) => setReasonSourceType(e.target.value as SourceType)}
                  options={(Object.entries(SOURCE_TYPE_LABELS) as [SourceType, string][]).map(
                    ([key, label]) => ({ value: key, label }),
                  )}
                />
              </label>

              {isEditing && (
                <div className="field">
                  <span id={endedLabelId} className="field-label">
                    Fin de la atención <small>(opcional)</small>
                  </span>
                  <DatePicker
                    mode="datetime"
                    aria-labelledby={endedLabelId}
                    timeZone={zone}
                    value={endedAtLocal}
                    onChange={setEndedAtLocal}
                  />
                </div>
              )}
            </div>
          </details>
        </fieldset>

        {!isEditing && !isClosedEncounter && canWriteMeasurements && (
          <ClinicalVitalsBatchFieldset
            draft={vitalsDraft}
            disabled={saving}
            onChange={setVitalsDraft}
          />
        )}

        <fieldset className="clinical-editor-group">
          <legend>Registro de la atención</legend>
          <div className="field">
            <VoiceFieldHeader htmlFor={`${occurredLabelId}-reason`} label={<>Motivo <small>(opcional)</small></>} targetId="enc-modal-reason" targetKind="consultation" fieldLabel="Motivo" value={reason} onChangeValue={setReason} inputRef={reasonInputRef} patientId={patientId} encounterId={editingEncounterId} disabled={saving || isClosedEncounter || isInvalidatedEncounter || !open} />
            <input
              id={`${occurredLabelId}-reason`}
              ref={reasonInputRef}
              type="text"
              maxLength={3000}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Motivo principal de la consulta"
            />
          </div>

          <div className="field">
            <VoiceFieldHeader htmlFor={`${occurredLabelId}-hpi`} label={<>Historia actual <small>(opcional)</small></>} targetId="enc-modal-hpi" targetKind="consultation" fieldLabel="Historia actual" value={historyPresentIllness} onChangeValue={setHistoryPresentIllness} inputRef={hpiRef} patientId={patientId} encounterId={editingEncounterId} disabled={saving || isClosedEncounter || isInvalidatedEncounter || !open} />
            <textarea
              id={`${occurredLabelId}-hpi`}
              ref={hpiRef}
              rows={3}
              maxLength={4000}
              value={historyPresentIllness}
              onChange={(e) => setHistoryPresentIllness(e.target.value)}
              placeholder="Relato cronológico de la enfermedad actual"
            />
          </div>

          <div className="field-pair">
            <div className="field">
              <VoiceFieldHeader htmlFor={`${occurredLabelId}-findings`} label={<>Hallazgos <small>(opcional)</small></>} targetId="enc-modal-findings" targetKind="consultation" fieldLabel="Hallazgos" value={findings} onChangeValue={setFindings} inputRef={findingsRef} patientId={patientId} encounterId={editingEncounterId} disabled={saving || isClosedEncounter || isInvalidatedEncounter || !open} />
              <textarea
                id={`${occurredLabelId}-findings`}
                ref={findingsRef}
                rows={3}
                maxLength={4000}
                value={findings}
                onChange={(e) => setFindings(e.target.value)}
              />
            </div>

            <div className="field">
              <VoiceFieldHeader htmlFor={`${occurredLabelId}-assessment`} label={<>Valoración <small>(opcional)</small></>} targetId="enc-modal-assessment" targetKind="consultation" fieldLabel="Valoración" value={assessment} onChangeValue={setAssessment} inputRef={assessmentRef} patientId={patientId} encounterId={editingEncounterId} disabled={saving || isClosedEncounter || isInvalidatedEncounter || !open} />
              <textarea
                id={`${occurredLabelId}-assessment`}
                ref={assessmentRef}
                rows={3}
                maxLength={4000}
                value={assessment}
                onChange={(e) => setAssessment(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <VoiceFieldHeader htmlFor={`${occurredLabelId}-indications`} label={<>Indicaciones <small>(opcional)</small></>} targetId="enc-modal-indications" targetKind="consultation" fieldLabel="Indicaciones" value={generalIndications} onChangeValue={setGeneralIndications} inputRef={indicationsRef} patientId={patientId} encounterId={editingEncounterId} disabled={saving || isClosedEncounter || isInvalidatedEncounter || !open} />
            <textarea
              id={`${occurredLabelId}-indications`}
              ref={indicationsRef}
              rows={2}
              maxLength={4000}
              value={generalIndications}
              onChange={(e) => setGeneralIndications(e.target.value)}
            />
          </div>

          {canDraftDocuments &&
            onCreateDocumentDraft &&
            generalIndications.trim() &&
            !isClosedEncounter &&
            !isAdolescentConfidential && (
              <div className="group">
                <button
                  type="button"
                  className="btn btn--subtle small-button"
                  disabled={saving}
                  onClick={() => void handleBridgeToDocument("prescription")}
                >
                  Crear borrador de récipe con estas indicaciones
                </button>
                <button
                  type="button"
                  className="btn btn--subtle small-button"
                  disabled={saving}
                  onClick={() => void handleBridgeToDocument("diagnostic_order")}
                >
                  Crear borrador de orden con estas indicaciones
                </button>
              </div>
            )}
        </fieldset>

        {(pediatricsModuleActive ||
          encounterKind === "well_child" ||
          encounterKind === "morbidity" ||
          Boolean(
            iceIdeas.trim() ||
              iceConcerns.trim() ||
              iceExpectations.trim() ||
              whyNowNote.trim() ||
              socratesSummary.trim(),
          )) && (
          <details
            className="patient-form-optional"
            open={Boolean(
              iceIdeas.trim() ||
                iceConcerns.trim() ||
                iceExpectations.trim() ||
                whyNowNote.trim() ||
                socratesSummary.trim(),
            )}
          >
            <summary>ICE / SOCRATES y tipo de atención (opcional)</summary>
            <div className="patient-form-optional__body">
              <ClinicalEncounterPediatricFields
                encounterKind={encounterKind}
                iceIdeas={iceIdeas}
                iceConcerns={iceConcerns}
                iceExpectations={iceExpectations}
                whyNowNote={whyNowNote}
                socratesSummary={socratesSummary}
                onChangeKind={setEncounterKind}
                onChangeIceIdeas={setIceIdeas}
                onChangeIceConcerns={setIceConcerns}
                onChangeIceExpectations={setIceExpectations}
                onChangeWhyNowNote={setWhyNowNote}
                onChangeSocratesSummary={setSocratesSummary}
              />
            </div>
          </details>
        )}

        {isEditing && (
          <label className="field">
            <span>Motivo de la corrección</span>
            <input
              type="text"
              maxLength={240}
              value={correctionReason}
              onChange={(e) => setCorrectionReason(e.target.value)}
              placeholder="Ej. Precisión del dato clínico"
              required={!isClosedEncounter}
            />
          </label>
        )}
        </fieldset>

        <p className="small muted">
          Guardar confirma persistencia local, no aceptación remota.
        </p>

        {error && (
          <p className="field-error small" role="alert">
            {error}
          </p>
        )}

        {confirmDiscard && (
          <p className="notice small" role="status">
            Hay cambios sin guardar. Presione "Descartar cambios" para cerrar o siga editando.
          </p>
        )}

        <div className="dialog-actions">
          <AiEncounterDraftTrigger
            patientId={patientId}
            encounterId={current?.encounterId ?? editingEncounterId ?? null}
            clinicianInput={[reason, historyPresentIllness, findings, assessment, generalIndications]
              .filter(Boolean)
              .join("\n")}
            disabled={!open || saving || isClosedEncounter || isInvalidatedEncounter}
            isConfidentialEncounter={isAdolescentConfidential}
            onApplyEncounterDraft={(d) => {
              if (d.reason) setReason(d.reason);
              if (d.hpi) setHistoryPresentIllness(d.hpi);
              if (d.findings) setFindings(d.findings);
              if (d.assessment) setAssessment(d.assessment);
              if (d.indications) setGeneralIndications(d.indications);
            }}
          />
          {confirmDiscard && (
            <button
              type="button"
              className="btn btn--danger"
              onClick={() => {
                setConfirmDiscard(false);
                onClose();
              }}
            >
              Descartar cambios
            </button>
          )}
          <button
            type="button"
            className="btn"
            disabled={saving}
            onClick={() => (confirmDiscard ? setConfirmDiscard(false) : requestEncounterClose())}
          >
            {confirmDiscard ? "Seguir editando" : isClosedEncounter ? "Cerrar" : "Cancelar"}
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving || isClosedEncounter}>
            {saving ? "Guardando…" : isEditing ? "Guardar corrección" : "Guardar atención"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

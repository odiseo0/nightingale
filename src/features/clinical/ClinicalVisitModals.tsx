import { FormEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { Lock, ShieldWarning } from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import { getBookingContext, type AppointmentState, type EntityRow as AppointmentRow } from "../../shared/api/appointments";
import {
  createEncounter,
  createNote,
  updateEncounter,
  updateNote,
  visibleClinical,
  type AllergyState,
  type EncounterState,
  type EntityView,
  type NoteState,
  type SourceType,
} from "../../shared/api/clinical";
import { parseEncounterIndications, serializeEncounterIndications } from "./care-helpers";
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
  toLocalDateTimeInput,
} from "./visit-helpers";

interface NoteModalProps {
  open: boolean;
  patientId: string;
  patientName?: string;
  identityLine?: string;
  zone: string;
  canReadEncounters: boolean;
  canMarkConfidential?: boolean;
  encounters: EntityView<EncounterState>[];
  editingRow: EntityView<NoteState> | null;
  onClose: () => void;
  onSaved: (savedId?: string) => Promise<void>;
}

/** Modal de registro y corrección de notas clínicas. */
export function ClinicalNoteModal({
  open,
  patientId,
  zone,
  canReadEncounters,
  canMarkConfidential = false,
  encounters,
  editingRow,
  onClose,
  onSaved,
}: NoteModalProps) {
  const current = editingRow ? visibleClinical(editingRow) : null;
  const isEditing = Boolean(current);
  const editingNoteId = current?.noteId ?? null;
  const currentRef = useRef(current);
  currentRef.current = current;

  const [encounterId, setEncounterId] = useState("");
  const [body, setBody] = useState("");
  const [isAdolescentConfidential, setIsAdolescentConfidential] = useState(false);
  const [correctionReason, setCorrectionReason] = useState("");
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const bodyTextareaRef = useRef<HTMLTextAreaElement>(null);

  const validEncounters = useMemo(
    () =>
      encounters
        .map((row) => ({ row, state: visibleClinical(row) }))
        .filter(
          (item): item is { row: EntityView<EncounterState>; state: EncounterState } =>
            item.state !== null && item.state.recordStatus !== "entered-in-error",
        )
        .sort((a, b) => b.state.occurredAt.localeCompare(a.state.occurredAt)),
    [encounters],
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirmDiscard(false);
    const item = currentRef.current;
    if (item) {
      setEncounterId(item.encounterId ?? "");
      setBody(item.body);
      setIsAdolescentConfidential(Boolean(item.isAdolescentConfidential));
      setCorrectionReason("");
    } else {
      setEncounterId("");
      setBody("");
      setIsAdolescentConfidential(false);
      setCorrectionReason("");
    }
  }, [open, editingNoteId]);

  const noteDirty =
    open &&
    (isEditing && current
      ? body !== current.body ||
        isAdolescentConfidential !== Boolean(current.isAdolescentConfidential) ||
        correctionReason.trim() !== ""
      : encounterId !== "" || body !== "" || isAdolescentConfidential);

  function requestNoteClose() {
    if (saving) return;
    if (noteDirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    onClose();
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;

    const cleanBody = body.trim();
    if (!cleanBody) {
      setError("Escribe el contenido de la nota.");
      return;
    }

    if (isEditing && current && editingRow) {
      const cleanReason = correctionReason.trim();
      if (!cleanReason) {
        setError("Escribe el motivo de la corrección.");
        return;
      }
      const diff = buildCorrectionDiff(
        {
          body: current.body,
          isAdolescentConfidential: current.isAdolescentConfidential ? "true" : "false",
        },
        {
          body: cleanBody,
          isAdolescentConfidential: isAdolescentConfidential ? "true" : "false",
        },
        [
          { key: "body", label: "Nota clínica" },
          { key: "isAdolescentConfidential", label: "Confidencial LOPNNA" },
        ],
      );
      if (diff.length === 0) {
        setError("Cambia al menos un dato del registro antes de continuar.");
        return;
      }
      const base = baseOfClinical(editingRow);
      if (!base) {
        setError("No se encontró la versión base de la nota.");
        return;
      }

      busyRef.current = true;
      setSaving(true);
      setError(null);
      try {
        const patch: Record<string, unknown> = {
          body: cleanBody,
          correctionReason: cleanReason,
        };
        if (isAdolescentConfidential !== Boolean(current.isAdolescentConfidential)) {
          patch.isAdolescentConfidential = isAdolescentConfidential;
        }
        await updateNote(current.noteId, base, patch);
        onClose();
        await onSaved(current.noteId);
      } catch (err: unknown) {
        setError(clinicalErrorMessage(err));
      } finally {
        busyRef.current = false;
        setSaving(false);
      }
      return;
    }

    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const matched = encounterId
        ? validEncounters.find((item) => item.state.encounterId === encounterId)?.row
        : undefined;
      await createNote({
        patientId,
        body: cleanBody,
        encounter: encounterLinkFromRow(matched),
        capturedAtLocal: new Date().toISOString(),
        ...(canMarkConfidential && isAdolescentConfidential
          ? { isAdolescentConfidential: true }
          : {}),
      });
      onClose();
      await onSaved();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={requestNoteClose}
      maxWidth={540}
      title={isEditing ? "Corregir nota clínica" : "Nueva nota clínica"}
      initialFocusRef={bodyTextareaRef}
    >
      <form className="fields" onSubmit={(e) => void handleSubmit(e)}>
        {!isEditing && canReadEncounters && validEncounters.length > 0 && (
          <label className="field">
            <span>
              Atención vinculada <small>(opcional)</small>
            </span>
            <Select
              value={encounterId}
              onChange={(e) => setEncounterId(e.target.value)}
              placeholder="Sin vincular"
              options={validEncounters.map(({ state }) => ({
                value: state.encounterId,
                label: `${formatClinicalKnownDate(state.occurredAt, zone)} · ${state.reason || "Atención clínica"}`,
              }))}
            />
          </label>
        )}

        <label className="field">
          <span>Nota clínica</span>
          <textarea
            ref={bodyTextareaRef}
            rows={5}
            maxLength={4000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Escribe la evolución, observación o seguimiento clínico"
            required
          />
        </label>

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
                <Lock size={14} aria-hidden="true" /> Nota confidencial adolescente (LOPNNA) — visible solo para el titular
              </span>
            </label>
          </div>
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
              required
            />
          </label>
        )}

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

        <div className="form-actions">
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
            onClick={() => (confirmDiscard ? setConfirmDiscard(false) : requestNoteClose())}
          >
            {confirmDiscard ? "Seguir editando" : "Cancelar"}
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? "Guardando…" : isEditing ? "Guardar corrección" : "Guardar nota"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface EncounterModalProps {
  open: boolean;
  patientId: string;
  patientName?: string;
  identityLine?: string;
  zone: string;
  canReadAllergies: boolean;
  canMarkConfidential?: boolean;
  allergies: EntityView<AllergyState>[];
  appointments: AppointmentRow<AppointmentState>[];
  editingRow: EntityView<EncounterState> | null;
  onClose: () => void;
  onSaved: (savedId?: string) => Promise<void>;
}

/** Modal de registro y corrección de atenciones clínicas. */
export function ClinicalEncounterModal({
  open,
  patientId,
  zone,
  canReadAllergies,
  canMarkConfidential = false,
  allergies,
  appointments,
  editingRow,
  onClose,
  onSaved,
}: EncounterModalProps) {
  const current = editingRow ? visibleClinical(editingRow) : null;
  const isEditing = Boolean(current);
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
  const [isAdolescentConfidential, setIsAdolescentConfidential] = useState(false);
  const [correctionReason, setCorrectionReason] = useState("");
  const [initialSnapshot, setInitialSnapshot] = useState("");
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const reasonInputRef = useRef<HTMLInputElement>(null);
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
    if (!open) return;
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
      setIsAdolescentConfidential(Boolean(item.isAdolescentConfidential));
      setCorrectionReason("");
      setInitialSnapshot(
        JSON.stringify({
          reason: item.reason ?? "",
          reasonSourceType: item.reasonSourceType,
          hpi: initHpi,
          findings: item.findings ?? "",
          assessment: item.assessment ?? "",
          generalIndications: parsed.generalIndications,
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
      setIsAdolescentConfidential(false);
      setCorrectionReason("");
      setInitialSnapshot(
        JSON.stringify({
          reason: "",
          reasonSourceType: "professional",
          hpi: "",
          findings: "",
          assessment: "",
          generalIndications: "",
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
    JSON.stringify({
      reason,
      reasonSourceType,
      hpi: historyPresentIllness,
      findings,
      assessment,
      generalIndications,
      isAdolescentConfidential,
      occurredAtLocal,
      endedAtLocal,
      correctionReason,
    }) !== initialSnapshot;

  function requestEncounterClose() {
    if (saving) return;
    if (encounterDirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    onClose();
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;
    setError(null);

    const origOccurredLocal = current ? toLocalDateTimeInput(current.occurredAt, zone) : "";
    const occurredIso =
      isEditing && current && occurredAtLocal === origOccurredLocal
        ? current.occurredAt
        : fromLocalDateTimeInput(occurredAtLocal, zone);
    if (!occurredIso || Date.parse(occurredIso) > Date.now()) {
      setError("Indica una fecha y hora de atención ya ocurrida.");
      return;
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
      return;
    }

    if (isEditing && current && editingRow) {
      const cleanCorrectionReason = correctionReason.trim();
      if (!cleanCorrectionReason) {
        setError("Escribe el motivo de la corrección.");
        return;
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
        { key: "isAdolescentConfidential", label: "Confidencial LOPNNA" },
      ]);
      if (diff.length === 0) {
        setError("Cambia al menos un dato del registro antes de continuar.");
        return;
      }
      const base = baseOfClinical(editingRow);
      if (!base) {
        setError("No se encontró la versión base de la atención.");
        return;
      }

      const patch: Record<string, unknown> = { correctionReason: cleanCorrectionReason };
      for (const item of diff) {
        if (item.key === "generalIndications") continue;
        if (item.key === "isAdolescentConfidential") {
          patch.isAdolescentConfidential = isAdolescentConfidential;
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
        onClose();
        await onSaved(current.encounterId);
      } catch (err: unknown) {
        setError(clinicalErrorMessage(err));
      } finally {
        busyRef.current = false;
        setSaving(false);
      }
      return;
    }

    if (!attendingProfessionalId) {
      setError("Selecciona el profesional que atiende.");
      return;
    }

    busyRef.current = true;
    setSaving(true);
    try {
      await createEncounter({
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
        ...(canMarkConfidential && isAdolescentConfidential
          ? { isAdolescentConfidential: true }
          : {}),
      });
      onClose();
      await onSaved();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      maxWidth={680}
      title={isEditing ? "Corregir atención clínica" : "Registrar atención clínica"}
      initialFocusRef={reasonInputRef}
    >
      <form className="fields" onSubmit={(e) => void handleSubmit(e)}>
        {activeAllergies.length > 0 && (
          <div className="clinical-modal-safety" role="status">
            <ShieldWarning size={16} aria-hidden="true" />
            <span>
              <strong>Alergias activas:</strong> {activeAllergies.join(", ")}
            </span>
          </div>
        )}

        <fieldset className="clinical-editor-group">
          <legend>Datos de la atención</legend>
          <div className={!isEditing ? "field-pair" : undefined}>
            {!isEditing && (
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
                        : professionals.length !== 1
                          ? "Selecciona un profesional"
                          : undefined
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
        </fieldset>

        <fieldset className="clinical-editor-group">
          <legend>Registro de la atención</legend>
          <div className="field-pair">
            <label className="field">
              <span>
                Motivo <small>(opcional)</small>
              </span>
              <input
                ref={reasonInputRef}
                type="text"
                maxLength={3000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Motivo principal de la consulta"
              />
            </label>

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
          </div>

          <label className="field">
            <span>
              Historia actual <small>(opcional)</small>
            </span>
            <textarea
              rows={3}
              maxLength={4000}
              value={historyPresentIllness}
              onChange={(e) => setHistoryPresentIllness(e.target.value)}
              placeholder="Relato cronológico de la enfermedad actual"
            />
          </label>

          <div className="field-pair">
            <label className="field">
              <span>
                Hallazgos <small>(opcional)</small>
              </span>
              <textarea
                rows={3}
                maxLength={4000}
                value={findings}
                onChange={(e) => setFindings(e.target.value)}
              />
            </label>

            <label className="field">
              <span>
                Valoración <small>(opcional)</small>
              </span>
              <textarea
                rows={3}
                maxLength={4000}
                value={assessment}
                onChange={(e) => setAssessment(e.target.value)}
              />
            </label>
          </div>

          <label className="field">
            <span>
              Indicaciones <small>(opcional)</small>
            </span>
            <textarea
              rows={2}
              maxLength={4000}
              value={generalIndications}
              onChange={(e) => setGeneralIndications(e.target.value)}
            />
          </label>
        </fieldset>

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
                <Lock size={14} aria-hidden="true" /> Nota confidencial adolescente (LOPNNA) — visible solo para el titular
              </span>
            </label>
          </div>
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
              required
            />
          </label>
        )}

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

        <div className="form-actions">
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
            {confirmDiscard ? "Seguir editando" : "Cancelar"}
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? "Guardando…" : isEditing ? "Guardar corrección" : "Guardar atención"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

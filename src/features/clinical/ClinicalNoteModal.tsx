import { FormEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { Lock } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import {
  createNote,
  updateNote,
  visibleClinical,
  type EncounterState,
  type EntityView,
  type NoteState,
} from "../../shared/api/clinical";
import { VoiceFieldHeader } from "../voice/VoiceDictationButton";
import { clinicalErrorMessage } from "./presentation";
import { baseOfClinical, formatClinicalKnownDate } from "./record-helpers";
import { buildCorrectionDiff, encounterLinkFromRow } from "./visit-helpers";

export interface NoteModalProps {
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
  const bodyFieldId = useId();

  const validEncounters = useMemo(
    () =>
      encounters
        .map((row) => ({ row, state: visibleClinical(row) }))
        .filter(
          (item): item is { row: EntityView<EncounterState>; state: EncounterState } =>
            item.state !== null &&
            item.state.recordStatus !== "entered-in-error" &&
            item.state.clinicalLockStatus !== "closed" &&
            (!item.state.isAdolescentConfidential || isAdolescentConfidential),
        )
        .sort((a, b) => b.state.occurredAt.localeCompare(a.state.occurredAt)),
    [encounters, isAdolescentConfidential],
  );

  const isLinkedEncounterLocked = useMemo(() => {
    if (!encounterId) return false;
    const match = encounters
      .map((row) => visibleClinical(row))
      .find((state) => state?.encounterId === encounterId);
    return (
      match?.clinicalLockStatus === "closed" ||
      match?.recordStatus === "entered-in-error"
    );
  }, [encounters, encounterId]);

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
          correctionReason: cleanReason,
        };
        if (cleanBody !== current.body) {
          patch.body = cleanBody;
        }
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

        <div className="field">
          <VoiceFieldHeader
            htmlFor={bodyFieldId}
            label="Nota clínica"
            targetId={`note-body-${editingNoteId ?? "new"}`}
            targetKind="field"
            fieldLabel="Nota clínica"
            value={body}
            onChangeValue={setBody}
            inputRef={bodyTextareaRef}
            patientId={patientId}
            encounterId={encounterId || null}
            disabled={saving || isLinkedEncounterLocked || !open}
          />
          <textarea
            id={bodyFieldId}
            ref={bodyTextareaRef}
            rows={5}
            maxLength={4000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Escribe la evolución, observación o seguimiento clínico"
            required
          />
        </div>

        {(canMarkConfidential || Boolean(current?.isAdolescentConfidential)) && (
          <div className="notice small" role="status">
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={isAdolescentConfidential}
                disabled={!canMarkConfidential}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setIsAdolescentConfidential(checked);
                  if (!checked && encounterId && encounters.some((r) => { const v = visibleClinical(r); return v?.encounterId === encounterId && v.isAdolescentConfidential; })) setEncounterId("");
                }}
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

        <div className="dialog-actions">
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

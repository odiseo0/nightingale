import { FormEvent, useEffect, useId, useRef, useState } from "react";
import { Lock, NotePencil } from "@phosphor-icons/react";
import type { ProfessionalProfileView } from "../../shared/api/account";
import {
  addEncounterAddendum,
  visibleClinical,
  type EncounterAddendumState,
  type EncounterState,
  type EntityView,
} from "../../shared/api/clinical";
import { showToast } from "../../shared/ui/toast";
import { VoiceFieldHeader } from "../voice/VoiceDictationButton";
import {
  compareEncounterAddenda,
  resolveEncounterAuthorLabel,
} from "./history-print-helpers";
import { clinicalErrorMessage } from "./presentation";
import { formatClinicalKnownDate } from "./record-helpers";

interface EncounterAddendaPanelProps {
  encounter: EncounterState;
  addenda: readonly EntityView<EncounterAddendumState>[];
  zone: string;
  canWriteEncounters: boolean;
  isOwner: boolean;
  professional?: ProfessionalProfileView | null;
  sectionId?: string;
  headingLevel?: "h2" | "h3" | "h4";
  onChanged: () => void | Promise<void>;
}

const MAX_ADDENDUM_LENGTH = 4000;

export { resolveEncounterAuthorLabel };

/**
 * Muestra el sello de cierre formal y la lista cronológica de adendas inmutables,
 * junto al formulario limpio "Añadir adenda" (offline-capable vía `sync_outbox`).
 */
export default function EncounterAddendaPanel({
  encounter,
  addenda,
  zone,
  canWriteEncounters,
  isOwner,
  professional = null,
  sectionId,
  headingLevel = "h3",
  onChanged,
}: EncounterAddendaPanelProps) {
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const titleId = useId();
  const fieldId = useId();
  const Heading = headingLevel;

  useEffect(() => {
    setBody("");
    setError(null);
  }, [encounter.encounterId]);

  const items = addenda
    .map((row) => visibleClinical(row))
    .filter((item): item is EncounterAddendumState => item !== null && item.encounterId === encounter.encounterId)
    .sort(compareEncounterAddenda);

  const isClosed = encounter.clinicalLockStatus === "closed";
  const isValid = encounter.recordStatus === "valid";
  const canAddAddendum =
    isClosed && isValid && canWriteEncounters && (!encounter.isAdolescentConfidential || isOwner);
  const closedByLabel = resolveEncounterAuthorLabel(
    encounter.closedByUserId,
    professional,
    "Propietario de la cuenta",
  );

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current || !canAddAddendum) return;
    const trimmed = body.trim();
    if (!trimmed) {
      setError("Escribe el texto de la adenda antes de guardar.");
      return;
    }
    if (trimmed.length > MAX_ADDENDUM_LENGTH) {
      setError(`La adenda no puede superar ${MAX_ADDENDUM_LENGTH} caracteres.`);
      return;
    }
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await addEncounterAddendum({
        patientId: encounter.patientId,
        encounterId: encounter.encounterId,
        body: trimmed,
        capturedAtLocal: new Date().toISOString(),
      });
      setBody("");
      showToast("Adenda guardada en este equipo", { tone: "success" });
      await onChanged();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  return (
    <section
      id={sectionId}
      className="encounter-addenda-panel"
      aria-labelledby={titleId}
    >
      <div className="encounter-addenda-panel__head">
        <div className="encounter-addenda-panel__title-group">
          <Heading id={titleId} className="encounter-addenda-panel__title">
            <Lock size={16} aria-hidden="true" />
            Consulta cerrada y adendas
          </Heading>
          {isClosed && (
            <p className="small muted tabular">
              Cerrada por {closedByLabel}
              {encounter.closedAt ? ` · ${formatClinicalKnownDate(encounter.closedAt, zone)}` : ""}
            </p>
          )}
        </div>
        {items.length > 0 && (
          <span className="badge badge--plain tabular" data-tone="neutral">
            {items.length} {items.length === 1 ? "adenda" : "adendas"}
          </span>
        )}
      </div>

      {items.length === 0 ? (
        <p className="small muted">
          Aún no hay adendas registradas para esta atención.
        </p>
      ) : (
        <ol className="encounter-addenda-list" role="list">
          {items.map((item) => (
            <li key={item.addendumId} className="encounter-addendum-item">
              <header className="encounter-addendum-item__meta">
                <span className="small tabular">
                  <time dateTime={item.createdAt}>
                    {formatClinicalKnownDate(item.createdAt, zone)}
                  </time>
                  {" · "}
                  {resolveEncounterAuthorLabel(item.authorUserId, professional, "Profesional autorizado")}
                </span>
                {item.isAdolescentConfidential && (
                  <span className="badge" data-tone="amber">
                    <Lock size={14} aria-hidden="true" />
                    Confidencial (LOPNNA)
                  </span>
                )}
              </header>
              <p className="clinical-prose encounter-addendum-item__body">{item.body}</p>
            </li>
          ))}
        </ol>
      )}

      {canAddAddendum && (
        <form className="encounter-addenda-form" onSubmit={(e) => void handleSubmit(e)}>
          <div className="field">
            <VoiceFieldHeader
              htmlFor={fieldId}
              label="Añadir adenda"
              targetId={`addendum-${encounter.encounterId}`}
              targetKind="addendum"
              fieldLabel="Añadir adenda"
              value={body}
              onChangeValue={setBody}
              inputRef={bodyRef}
              patientId={encounter.patientId}
              encounterId={encounter.encounterId}
              disabled={saving || !canAddAddendum}
            />
            <textarea
              id={fieldId}
              ref={bodyRef}
              rows={3}
              maxLength={MAX_ADDENDUM_LENGTH}
              value={body}
              disabled={saving}
              placeholder="Aclaratoria o evolución posterior al cierre (queda registrada como inmutable)…"
              onChange={(e) => setBody(e.target.value)}
            />
          </div>
          <div className="encounter-addenda-form__footer">
            <span className="small muted tabular">
              {body.length} / {MAX_ADDENDUM_LENGTH} caracteres
            </span>
            <button type="submit" className="btn btn--primary small-button" disabled={saving || !body.trim()}>
              <NotePencil size={14} aria-hidden="true" />
              {saving ? "Guardando…" : "Guardar adenda"}
            </button>
          </div>
          {error && (
            <p className="field-error small" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </section>
  );
}

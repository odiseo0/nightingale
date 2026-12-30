import { FormEvent, useEffect, useId, useRef, useState } from "react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import {
  addDentalTreatment,
  invalidateDentalFinding,
  invalidateDentalTreatment,
  listDentalTreatments,
  recordDentalFinding,
  resolveDentalFinding,
  updateDentalFinding,
  updateDentalTreatment,
  visibleClinical,
  type DentalFindingKind,
  type DentalFindingState,
  type DentalSurface,
  type DentalTreatmentKind,
  type DentalTreatmentState,
  type DentalTreatmentStatus,
  type EncounterState,
  type EntityView,
  type OdontogramLayer,
} from "../../shared/api/clinical";
import { civilToday } from "../appointments/presentation";
import { clinicalErrorMessage } from "./presentation";
import {
  baseOfClinical,
  formatClinicalKnownDate,
  isValidClinicalDate,
} from "./record-helpers";
import {
  DENTAL_FINDING_KIND_LABELS,
  DENTAL_SURFACE_LABELS,
  DENTAL_TREATMENT_KIND_LABELS,
  DENTAL_TREATMENT_STATUS_LABELS,
  ODONTOGRAM_LAYER_LABELS,
  effectiveOdontogramLayer,
  hasDuplicateActiveDentalFinding,
  isPreexistingFinding,
} from "./specialty-helpers";
import Select from "../../components/primitives/Select";

interface FindingModalProps {
  open: boolean;
  patientId: string;
  patientName?: string;
  zone: string;
  toothFdi: number;
  allFindings: EntityView<DentalFindingState>[];
  encounters: EntityView<EncounterState>[];
  canReadEncounters: boolean;
  editingRow: EntityView<DentalFindingState> | null;
  onClose: () => void;
  onSaved: (findingId?: string) => Promise<void>;
}

export function DentalFindingEditorModal({
  open,
  patientId,
  zone,
  toothFdi,
  allFindings,
  encounters,
  canReadEncounters,
  editingRow,
  onClose,
  onSaved,
}: FindingModalProps) {
  const formId = useId();
  const current = editingRow ? visibleClinical(editingRow) : null;
  const isEditing = Boolean(current);

  const [layer, setLayer] = useState<OdontogramLayer>("active_finding");
  const [findingKind, setFindingKind] = useState<DentalFindingKind>("caries");
  const [surface, setSurface] = useState<DentalSurface | "">("");
  const [recordedDate, setRecordedDate] = useState("");
  const [encounterId, setEncounterId] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busyRef = useRef(false);

  const validEncounters = encounters
    .map((r) => visibleClinical(r))
    .filter((e): e is EncounterState => e !== null && e.recordStatus !== "entered-in-error" && !e.isAdolescentConfidential);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (current) {
      setLayer(effectiveOdontogramLayer(current));
      setFindingKind(current.findingKind);
      setSurface(current.surface ?? "");
      setRecordedDate(current.recordedDate ?? "");
      setEncounterId(current.encounterId ?? "");
      setNote(current.note ?? "");
    } else {
      setLayer("active_finding");
      setFindingKind("caries");
      setSurface("");
      setRecordedDate(civilToday(zone));
      setEncounterId("");
      setNote("");
    }
  }, [open, current]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;

    if (isEditing && current && isPreexistingFinding(current)) {
      setError("La capa preexistente es inmutable y no puede editarse.");
      return;
    }

    const trimmedDate = recordedDate.trim();
    if (trimmedDate && !isValidClinicalDate(trimmedDate)) {
      setError("La fecha conocida debe usar formato AAAA, AAAA-MM o AAAA-MM-DD.");
      return;
    }

    const normalizedSurface = surface || null;
    if (
      hasDuplicateActiveDentalFinding(
        allFindings,
        { layer, toothFdi, findingKind, surface: normalizedSurface },
        current?.findingId,
      )
    ) {
      setError("Ya existe un registro activo de este tipo y superficie en esta capa y pieza.");
      return;
    }

    busyRef.current = true;
    setSaving(true);
    setError(null);

    try {
      const normalizedNote = note.trim() || null;
      if (isEditing && editingRow && current) {
        const base = baseOfClinical(editingRow);
        if (!base) {
          setError("Base de edición no disponible.");
          return;
        }
        const patch: Record<string, unknown> = {};
        if (layer !== effectiveOdontogramLayer(current)) patch.layer = layer;
        if (findingKind !== current.findingKind) patch.findingKind = findingKind;
        if (normalizedSurface !== (current.surface ?? null)) {
          patch.surface = normalizedSurface;
        }
        if ((trimmedDate || null) !== (current.recordedDate ?? null)) {
          patch.recordedDate = trimmedDate || null;
        }
        if (normalizedNote !== (current.note ?? null)) patch.note = normalizedNote;
        if (Object.keys(patch).length > 0) {
          await updateDentalFinding(current.findingId, base, patch);
        }
      } else {
        await recordDentalFinding({
          layer,
          toothFdi,
          findingKind,
          surface: normalizedSurface,
          patientId,
          encounterId: encounterId || null,
          recordedDate: trimmedDate || null,
          capturedAtLocal: new Date().toISOString(),
          note: normalizedNote,
        });
      }
      await onSaved(current?.findingId);
      onClose();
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
      title={isEditing ? `Editar hallazgo · Pieza ${toothFdi}` : `Registrar hallazgo · Pieza ${toothFdi}`}
      onClose={onClose}
      maxWidth={540}
    >
      <form
        id={`${formId}-finding`}
        className="clinical-editor-form"
        onSubmit={handleSubmit}
        noValidate
      >
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}

        <div className="field">
          <label htmlFor={`${formId}-layer`}>
            Capa del odontograma <span aria-hidden="true">*</span>
          </label>
          <Select
            id={`${formId}-layer`}
            value={layer}
            onChange={(e) => setLayer(e.target.value as OdontogramLayer)}
          >
            {(Object.keys(ODONTOGRAM_LAYER_LABELS) as OdontogramLayer[])
              .filter((option) => !isEditing || option !== "preexisting")
              .map((option) => (
                <option key={option} value={option}>
                  {ODONTOGRAM_LAYER_LABELS[option]}
                </option>
              ))}
          </Select>
          {!isEditing && layer === "preexisting" && (
            <p className="muted">
              Las preexistencias quedan inmutables tras su registro; solo admiten anulación con motivo.
            </p>
          )}
        </div>

        <div className="clinical-editor-grid">
          <div className="field">
            <label htmlFor={`${formId}-kind`}>
              Hallazgo <span aria-hidden="true">*</span>
            </label>
            <Select
              id={`${formId}-kind`}
              value={findingKind}
              onChange={(e) => setFindingKind(e.target.value as DentalFindingKind)}
            >
              {(Object.keys(DENTAL_FINDING_KIND_LABELS) as DentalFindingKind[]).map(
                (kind) => (
                  <option key={kind} value={kind}>
                    {DENTAL_FINDING_KIND_LABELS[kind]}
                  </option>
                ),
              )}
            </Select>
          </div>

          <div className="field">
            <label htmlFor={`${formId}-surface`}>Superficie (opcional)</label>
            <Select
              id={`${formId}-surface`}
              value={surface}
              onChange={(e) => setSurface(e.target.value as DentalSurface | "")}
            >
              <option value="">Sin especificar</option>
              {(Object.keys(DENTAL_SURFACE_LABELS) as DentalSurface[]).map((surf) => (
                <option key={surf} value={surf}>
                  {DENTAL_SURFACE_LABELS[surf]}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="field">
          <label htmlFor={`${formId}-date`}>Fecha conocida (opcional)</label>
          <DatePicker
            id={`${formId}-date`}
            timeZone={zone}
            value={recordedDate}
            onChange={setRecordedDate}
          />
        </div>

        {!isEditing && canReadEncounters && validEncounters.length > 0 && (
          <div className="field">
            <label htmlFor={`${formId}-encounter`}>Consulta asociada (opcional)</label>
            <Select
              id={`${formId}-encounter`}
              value={encounterId}
              onChange={(e) => setEncounterId(e.target.value)}
            >
              <option value="">Sin consulta asociada</option>
              {validEncounters.map((enc) => (
                <option key={enc.encounterId} value={enc.encounterId}>
                  {formatClinicalKnownDate(enc.occurredAt, zone)} ·{" "}
                  {enc.reason || "Consulta"}
                </option>
              ))}
            </Select>
          </div>
        )}

        <div className="field">
          <label htmlFor={`${formId}-note`}>Nota (opcional)</label>
          <textarea
            id={`${formId}-note`}
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? "Guardando..." : "Guardar hallazgo"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function DentalFindingResolveModal({
  row,
  onClose,
  onResolved,
}: {
  row: EntityView<DentalFindingState> | null;
  patientName?: string;
  onClose: () => void;
  onResolved: () => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const state = row ? visibleClinical(row) : null;

  useEffect(() => {
    setError(null);
  }, [row]);

  async function handleResolve() {
    if (!row || !state || busyRef.current) return;
    const base = baseOfClinical(row);
    if (!base) return;
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await resolveDentalFinding(state.findingId, base);
      await onResolved();
      onClose();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal
      open={Boolean(row)}
      title="Resolver hallazgo dental"
      onClose={onClose}
      maxWidth={480}
    >
      {state && (
        <p className="muted">
          Pieza {state.toothFdi} ({DENTAL_FINDING_KIND_LABELS[state.findingKind]})
        </p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      <p className="muted">
        Resolver conserva el hallazgo y su historial como antecedente resuelto, a diferencia de anularlo por error.
      </p>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose} disabled={saving}>
          Cancelar
        </button>
        <button
          type="button"
          className="btn btn--primary"
          disabled={saving}
          onClick={handleResolve}
        >
          {saving ? "Resolviendo..." : "Confirmar resolución"}
        </button>
      </div>
    </Modal>
  );
}

interface TreatmentModalProps {
  open: boolean;
  patientId: string;
  patientName?: string;
  zone?: string;
  findingId: string;
  toothFdi: number;
  editingRow: EntityView<DentalTreatmentState> | null;
  forcePerform?: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function DentalTreatmentEditorModal({
  open,
  patientId,
  zone = "UTC",
  findingId,
  toothFdi,
  editingRow,
  forcePerform = false,
  onClose,
  onSaved,
}: TreatmentModalProps) {
  const formId = useId();
  const current = editingRow ? visibleClinical(editingRow) : null;
  const isEditing = Boolean(current);

  const [treatmentKind, setTreatmentKind] = useState<DentalTreatmentKind>("filling");
  const [treatmentStatus, setTreatmentStatus] =
    useState<DentalTreatmentStatus>("planned");
  const [performedDate, setPerformedDate] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busyRef = useRef(false);
  const wasOpenRef = useRef(false);
  const createdTreatmentIdRef = useRef<string | null>(null);

  useEffect(() => {
    const opening = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open) {
      createdTreatmentIdRef.current = null;
      return;
    }
    if (!opening) return;
    createdTreatmentIdRef.current = null;
    setError(null);
    if (current) {
      setTreatmentKind(current.treatmentKind);
      setTreatmentStatus(forcePerform ? "performed" : current.treatmentStatus);
      setPerformedDate(
        current.performedDate ??
          (forcePerform ? civilToday(zone) : ""),
      );
      setNote(current.note ?? "");
    } else {
      setTreatmentKind("filling");
      setTreatmentStatus("planned");
      setPerformedDate("");
      setNote("");
    }
  }, [open, current, forcePerform, zone]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;

    const trimmedDate = performedDate.trim();
    const todayIso = civilToday(zone);
    if (treatmentStatus === "performed") {
      if (!trimmedDate || !isValidClinicalDate(trimmedDate) || trimmedDate > todayIso) {
        setError("Indique una fecha válida de realización (no futura).");
        return;
      }
    }

    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const normalizedNote = note.trim() || null;
      if (isEditing && editingRow && current) {
        const base = baseOfClinical(editingRow);
        if (!base) {
          setError("Base de edición no disponible.");
          return;
        }
        const patch: Record<string, unknown> = {};
        if (treatmentKind !== current.treatmentKind) {
          patch.treatmentKind = treatmentKind;
        }
        if (treatmentStatus !== current.treatmentStatus) {
          patch.treatmentStatus = treatmentStatus;
        }
        const nextDate =
          treatmentStatus === "performed" ? trimmedDate || null : current.performedDate;
        if (nextDate !== (current.performedDate ?? null)) {
          patch.performedDate = nextDate;
        }
        if (normalizedNote !== (current.note ?? null)) patch.note = normalizedNote;
        if (Object.keys(patch).length > 0) {
          await updateDentalTreatment(current.treatmentId, base, patch);
        }
      } else {
        let createdRow: EntityView<DentalTreatmentState> | undefined;
        if (!createdTreatmentIdRef.current) {
          const existingIds = new Set(
            ((await listDentalTreatments(patientId, findingId).catch(() => [])) as EntityView<DentalTreatmentState>[])
              .map((r) => visibleClinical(r)?.treatmentId)
              .filter((id): id is string => Boolean(id)),
          );
          const createdOutcome = await addDentalTreatment({
            treatmentKind,
            findingId,
            patientId,
            performedDate: null,
            note: normalizedNote,
          });
          if (createdOutcome !== "noChanges") {
            const opId = createdOutcome.saved.operationId;
            const allTreatments = (await listDentalTreatments(
              patientId,
              findingId,
            )) as EntityView<DentalTreatmentState>[];
            createdRow =
              allTreatments.find(
                (r) =>
                  r.provisional?.operationId === opId ||
                  r.operations.some((op) => op.operationId === opId),
              ) ??
              allTreatments.find((r) => {
                const st = visibleClinical(r);
                return Boolean(st && !existingIds.has(st.treatmentId));
              });
            const createdId = createdRow ? visibleClinical(createdRow)?.treatmentId : null;
            if (createdId) {
              createdTreatmentIdRef.current = createdId;
            }
          }
        } else {
          const allTreatments = (await listDentalTreatments(
            patientId,
            findingId,
          )) as EntityView<DentalTreatmentState>[];
          createdRow = allTreatments.find(
            (r) => visibleClinical(r)?.treatmentId === createdTreatmentIdRef.current,
          );
        }
        if (treatmentStatus === "performed") {
          const createdState = createdRow ? visibleClinical(createdRow) : null;
          const nextBase = createdRow ? baseOfClinical(createdRow) : null;
          if (!createdState || !nextBase) {
            setError(
              "La actuación se creó como planificada, pero no se pudo localizar su versión para marcarla como realizada. Vuelve a intentarlo o edítala desde la ficha.",
            );
            await onSaved();
            return;
          }
          await updateDentalTreatment(createdState.treatmentId, nextBase, {
            treatmentStatus: "performed",
            performedDate: trimmedDate,
          });
        }
      }
      await onSaved();
      onClose();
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
      title={
        forcePerform
          ? `Registrar realización · Pieza ${toothFdi}`
          : isEditing
            ? `Editar actuación · Pieza ${toothFdi}`
            : `Añadir actuación · Pieza ${toothFdi}`
      }
      onClose={onClose}
      maxWidth={520}
    >
      <form
        id={`${formId}-treatment`}
        className="clinical-editor-form"
        onSubmit={handleSubmit}
        noValidate
      >
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}

        {!forcePerform && (
          <div className="field">
            <label htmlFor={`${formId}-kind`}>Actuación</label>
            <Select
              id={`${formId}-kind`}
              value={treatmentKind}
              onChange={(e) => setTreatmentKind(e.target.value as DentalTreatmentKind)}
            >
              {(Object.keys(DENTAL_TREATMENT_KIND_LABELS) as DentalTreatmentKind[]).map(
                (k) => (
                  <option key={k} value={k}>
                    {DENTAL_TREATMENT_KIND_LABELS[k]}
                  </option>
                ),
              )}
            </Select>
          </div>
        )}

        {!isEditing && !forcePerform && (
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={treatmentStatus === "performed"}
              onChange={(e) => {
                if (e.target.checked) {
                  setTreatmentStatus("performed");
                  setPerformedDate((prev) => prev || civilToday(zone));
                } else {
                  setTreatmentStatus("planned");
                }
              }}
            />
            <span>Realizada hoy</span>
          </label>
        )}

        {isEditing && !forcePerform && (
          <div className="field">
            <label htmlFor={`${formId}-status`}>Estado</label>
            <Select
              id={`${formId}-status`}
              value={treatmentStatus}
              onChange={(e) =>
                setTreatmentStatus(e.target.value as DentalTreatmentStatus)
              }
            >
              {(Object.keys(DENTAL_TREATMENT_STATUS_LABELS) as DentalTreatmentStatus[]).map(
                (st) => (
                  <option key={st} value={st}>
                    {DENTAL_TREATMENT_STATUS_LABELS[st]}
                  </option>
                ),
              )}
            </Select>
          </div>
        )}

        {treatmentStatus === "performed" && (
          <div className="field">
            <label htmlFor={`${formId}-performed-date`}>
              Fecha de realización <span aria-hidden="true">*</span>
            </label>
            <DatePicker
              id={`${formId}-performed-date`}
              timeZone={zone}
              required
              value={performedDate}
              onChange={setPerformedDate}
            />
          </div>
        )}

        <div className="field">
          <label htmlFor={`${formId}-note`}>Nota (opcional)</label>
          <textarea
            id={`${formId}-note`}
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? "Guardando..." : "Guardar actuación"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export type DentalInvalidateTarget =
  | { kind: "finding"; row: EntityView<DentalFindingState>; title: string }
  | { kind: "treatment"; row: EntityView<DentalTreatmentState>; title: string };

export function DentalInvalidateModal({
  target,
  onClose,
  onInvalidated,
}: {
  target: DentalInvalidateTarget | null;
  patientName?: string;
  onClose: () => void;
  onInvalidated: () => Promise<void>;
}) {
  const formId = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busyRef = useRef(false);

  useEffect(() => {
    setReason("");
    setError(null);
  }, [target]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!target || busyRef.current) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setError("Indique el motivo de anulación.");
      return;
    }

    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      if (target.kind === "finding") {
        const base = baseOfClinical(target.row);
        const state = visibleClinical(target.row);
        if (!base || !state) return;
        await invalidateDentalFinding(state.findingId, base, trimmed);
      } else {
        const base = baseOfClinical(target.row);
        const state = visibleClinical(target.row);
        if (!base || !state) return;
        await invalidateDentalTreatment(state.treatmentId, base, trimmed);
      }
      await onInvalidated();
      onClose();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal
      open={Boolean(target)}
      title={target ? `Anular ${target.title}` : "Anular"}
      onClose={onClose}
      alert
      maxWidth={500}
    >
      {target?.kind === "finding" &&
        visibleClinical(target.row) &&
        isPreexistingFinding(visibleClinical(target.row)!) && (
          <p className="notice" role="status">
            Este registro pertenece a la capa preexistente (inmutable) y requiere un motivo explícito para anularse por error de captura.
          </p>
        )}
      <form
        id={`${formId}-invalidate`}
        className="clinical-editor-form"
        onSubmit={handleSubmit}
        noValidate
      >
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        <div className="field">
          <label htmlFor={`${formId}-reason`}>
            Motivo de anulación <span aria-hidden="true">*</span>
          </label>
          <textarea
            id={`${formId}-reason`}
            rows={3}
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--danger" disabled={saving}>
            {saving ? "Anulando..." : "Confirmar anulación"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

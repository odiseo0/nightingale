import { FormEvent, useEffect, useId, useRef, useState } from "react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import {
  correctMeasurement,
  invalidateMeasurement,
  recordMeasurement,
  visibleClinical,
  type EncounterState,
  type EntityView,
  type MeasurementState,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";
import { baseOfClinical, formatClinicalKnownDate } from "./record-helpers";
import {
  encounterLinkFromRow,
  fromLocalDateTimeInput,
  MEASUREMENT_DEFINITIONS,
  toLocalDateTimeInput,
  validateMeasurementDraft,
  type MeasurementKind,
} from "./visit-helpers";
import Select from "../../components/primitives/Select";

interface EditorProps {
  open: boolean;
  patientId: string;
  patientName?: string;
  identityLine?: string;
  zone: string;
  defaultKind: MeasurementKind;
  encounters: EntityView<EncounterState>[];
  canReadEncounters: boolean;
  editingRow: EntityView<MeasurementState> | null;
  onClose: () => void;
  onSaved: (kind: MeasurementKind, entityId?: string) => Promise<void>;
}

/** T24 · Modal de registro y corrección de mediciones clínicas con unidades UCUM fijas. */
export function ClinicalMeasurementEditorModal({
  open,
  patientId,
  zone,
  defaultKind,
  encounters,
  canReadEncounters,
  editingRow,
  onClose,
  onSaved,
}: EditorProps) {
  const current = editingRow ? visibleClinical(editingRow) : null;
  const isEditing = Boolean(current);

  const [kind, setKind] = useState<MeasurementKind>(defaultKind);
  const [valueText, setValueText] = useState("");
  const [systolicText, setSystolicText] = useState("");
  const [diastolicText, setDiastolicText] = useState("");
  const [measuredLocal, setMeasuredLocal] = useState("");
  const [encounterId, setEncounterId] = useState("");
  const [method, setMethod] = useState("");
  const [bodySite, setBodySite] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const valueInputRef = useRef<HTMLInputElement | null>(null);
  const measuredAtId = useId();

  const validEncounters = encounters
    .map((row) => ({ row, state: visibleClinical(row) }))
    .filter(
      (item): item is { row: EntityView<EncounterState>; state: EncounterState } =>
        item.state !== null &&
        item.state.recordStatus !== "entered-in-error" &&
        !item.state.isAdolescentConfidential,
    )
    .sort((a, b) => b.state.occurredAt.localeCompare(a.state.occurredAt));

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (current) {
      setKind(current.kind);
      setValueText(current.value !== null ? String(current.value) : "");
      setSystolicText(current.systolicValue !== null ? String(current.systolicValue) : "");
      setDiastolicText(current.diastolicValue !== null ? String(current.diastolicValue) : "");
      setMeasuredLocal(toLocalDateTimeInput(current.measuredAt, zone));
      setEncounterId(current.encounterId ?? "");
      setMethod(current.method ?? "");
      setBodySite(current.bodySite ?? "");
      setCorrectionReason("");
    } else {
      setKind(defaultKind);
      setValueText("");
      setSystolicText("");
      setDiastolicText("");
      setMeasuredLocal(toLocalDateTimeInput(new Date().toISOString(), zone));
      setEncounterId("");
      setMethod("");
      setBodySite("");
      setCorrectionReason("");
    }
  }, [open, current, defaultKind, zone]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;

    const validation = validateMeasurementDraft({
      kind,
      valueText,
      systolicText,
      diastolicText,
    });
    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    const origLocal = current ? toLocalDateTimeInput(current.measuredAt, zone) : "";
    const measuredIso =
      isEditing && current && measuredLocal === origLocal
        ? current.measuredAt
        : fromLocalDateTimeInput(measuredLocal, zone);
    if (!measuredIso || Date.parse(measuredIso) > Date.now()) {
      setError("Indica una fecha y hora de toma ya ocurrida.");
      return;
    }

    if (isEditing && !correctionReason.trim()) {
      setError("Escribe el motivo de la corrección.");
      return;
    }

    busyRef.current = true;
    setSaving(true);
    setError(null);

    try {
      if (current && editingRow) {
        const base = baseOfClinical(editingRow);
        if (!base) throw new Error("No se encontró la versión base de la medición.");
        const patch: Record<string, unknown> = {
          correctionReason: correctionReason.trim(),
        };
        if (measuredIso !== current.measuredAt) patch.measuredAt = measuredIso;
        if (validation.values.value !== current.value) patch.value = validation.values.value;
        if (validation.values.systolicValue !== current.systolicValue) {
          patch.systolicValue = validation.values.systolicValue;
        }
        if (validation.values.diastolicValue !== current.diastolicValue) {
          patch.diastolicValue = validation.values.diastolicValue;
        }
        const cleanMethod = method.trim() || null;
        if (cleanMethod !== (current.method ?? null)) patch.method = cleanMethod;
        const cleanSite = bodySite.trim() || null;
        if (cleanSite !== (current.bodySite ?? null)) patch.bodySite = cleanSite;
        if (Object.keys(patch).length <= 1) {
          setError("Cambia al menos un dato de la medición antes de guardar.");
          return;
        }

        await correctMeasurement(current.measurementId, base, patch);
        onClose();
        await onSaved(kind, current.measurementId);
      } else {
        const linkedRow = encounterId
          ? validEncounters.find((e) => e.state.encounterId === encounterId)?.row
          : undefined;
        await recordMeasurement({
          patientId,
          encounter: encounterLinkFromRow(linkedRow),
          kind,
          measuredAt: measuredIso,
          capturedAtLocal: new Date().toISOString(),
          method: method.trim() || null,
          bodySite: bodySite.trim() || null,
          value: validation.values.value,
          systolicValue: validation.values.systolicValue,
          diastolicValue: validation.values.diastolicValue,
          unit: validation.values.unit,
        });
        onClose();
        await onSaved(kind);
      }
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  const def = MEASUREMENT_DEFINITIONS[kind];

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      maxWidth={540}
      initialFocusRef={!isEditing ? valueInputRef : undefined}
      title={isEditing ? "Corregir medición" : "Registrar medición"}
    >
      <form className="fields" onSubmit={(e) => void handleSubmit(e)}>
        {isEditing ? (
          <p>
            <strong>{def.label}</strong>
          </p>
        ) : (
          <label className="field">
            <span>Tipo de medición</span>
            <Select
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as MeasurementKind);
                setValueText("");
                setSystolicText("");
                setDiastolicText("");
                setError(null);
              }}
            >
              {(Object.entries(MEASUREMENT_DEFINITIONS) as [MeasurementKind, typeof def][]).map(
                ([k, item]) => (
                  <option key={k} value={k}>
                    {item.label}
                  </option>
                ),
              )}
            </Select>
          </label>
        )}

        {def.paired ? (
          <>
            <div className="field-pair">
              <label className="field">
                <span>Sistólica ({def.displayUnit})</span>
                <input
                  ref={valueInputRef}
                  type="text"
                  inputMode="decimal"
                  className="tabular-nums"
                  maxLength={20}
                  value={systolicText}
                  onChange={(e) => setSystolicText(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Diastólica ({def.displayUnit})</span>
                <input
                  type="text"
                  inputMode="decimal"
                  className="tabular-nums"
                  maxLength={20}
                  value={diastolicText}
                  onChange={(e) => setDiastolicText(e.target.value)}
                />
              </label>
            </div>
            <p className="small muted">Registra al menos uno de los dos valores.</p>
          </>
        ) : (
          <label className="field">
            <span>Valor ({def.displayUnit})</span>
            <input
              ref={valueInputRef}
              type="text"
              inputMode="decimal"
              className="tabular-nums"
              maxLength={20}
              value={valueText}
              onChange={(e) => setValueText(e.target.value)}
              required
            />
          </label>
        )}

        <div className="field">
          <label htmlFor={measuredAtId}>Fecha y hora de la toma</label>
          <DatePicker
            id={measuredAtId}
            mode="datetime"
            timeZone={zone}
            value={measuredLocal}
            onChange={setMeasuredLocal}
            required
          />
        </div>

        {!isEditing && canReadEncounters && validEncounters.length > 0 && (
          <label className="field">
            <span>
              Atención vinculada <small>(opcional)</small>
            </span>
            <Select
              value={encounterId}
              onChange={(e) => setEncounterId(e.target.value)}
            >
              <option value="">Sin vincular</option>
              {validEncounters.map(({ state }) => (
                <option key={state.encounterId} value={state.encounterId}>
                  {formatClinicalKnownDate(state.occurredAt, zone)} ·{" "}
                  {state.reason || "Atención clínica"}
                </option>
              ))}
            </Select>
          </label>
        )}

        <div className="field-pair">
          <label className="field">
            <span>
              Método <small>(opcional)</small>
            </span>
            <input
              type="text"
              maxLength={120}
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            />
          </label>
          <label className="field">
            <span>
              Sitio anatómico <small>(opcional)</small>
            </span>
            <input
              type="text"
              maxLength={120}
              value={bodySite}
              onChange={(e) => setBodySite(e.target.value)}
            />
          </label>
        </div>

        {isEditing && (
          <label className="field">
            <span>Motivo de la corrección</span>
            <textarea
              rows={2}
              maxLength={240}
              value={correctionReason}
              onChange={(e) => setCorrectionReason(e.target.value)}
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

        <div className="form-actions">
          <button type="button" className="btn" disabled={saving} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? "Guardando…" : "Guardar medición"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface InvalidateProps {
  open: boolean;
  row: EntityView<MeasurementState> | null;
  onClose: () => void;
  onInvalidated: () => Promise<void>;
}

export function ClinicalMeasurementInvalidateModal({
  open,
  row,
  onClose,
  onInvalidated,
}: InvalidateProps) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (open) {
      setReason("");
      setError(null);
    }
  }, [open]);

  async function handleInvalidate() {
    if (!row || busyRef.current) return;
    const base = baseOfClinical(row);
    const state = visibleClinical(row);
    if (!base || !state) return;
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await invalidateMeasurement(state.measurementId, base, reason.trim() || undefined);
      onClose();
      await onInvalidated();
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
      title="¿Anular esta medición por error?"
      alert
      initialFocusRef={cancelBtnRef}
    >
      <div className="fields">
        <p className="muted">
          La medición quedará marcada como «Anulada por error» y no contará en las series.
        </p>
        <label className="field">
          <span>
            Motivo de anulación <small>(opcional)</small>
          </span>
          <input
            type="text"
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        {error && (
          <p className="field-error small" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn"
            disabled={saving}
            onClick={onClose}
          >
            Conservar medición
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={saving}
            onClick={() => void handleInvalidate()}
          >
            {saving ? "Anulando…" : "Anular por error"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

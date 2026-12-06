import { FormEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { Plus, Trash } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  correctDiagnosticReport,
  visibleClinical,
  type DiagnosticReportState,
  type DiagnosticResultKind,
  type DiagnosticResultState,
  type EntityView,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";
import { baseOfClinical } from "./record-helpers";
import {
  buildAtomicCorrectionPayload,
  generateUuidV7,
  type DiagnosticResultDraft,
} from "./report-helpers";

interface Props {
  open: boolean;
  patientName: string;
  reportRow: EntityView<DiagnosticReportState> | null;
  validResultRows: EntityView<DiagnosticResultState>[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}

function toDraft(result: DiagnosticResultState): DiagnosticResultDraft {
  return {
    resultId: result.resultId,
    analyteName: result.analyteName,
    resultKind: result.resultKind,
    value: result.value ?? "",
    unit: result.unit ?? "",
    referenceLow: result.referenceLow ?? "",
    referenceHigh: result.referenceHigh ?? "",
    referenceText: result.referenceText ?? "",
    textValue: result.textValue ?? "",
  };
}

function emptyDraft(): DiagnosticResultDraft {
  return {
    resultId: generateUuidV7(),
    analyteName: "",
    resultKind: "numeric",
    value: "",
    unit: "",
    referenceLow: "",
    referenceHigh: "",
    referenceText: "",
    textValue: "",
  };
}

/** T29 · Corrección atómica del conjunto completo de resultados del estudio. */
export default function ClinicalReportCorrectionModal({
  open,
  patientName,
  reportRow,
  validResultRows,
  onClose,
  onSaved,
}: Props) {
  const formId = useId();
  const report = reportRow ? visibleClinical(reportRow) : null;
  const existingResults = useMemo(
    () =>
      validResultRows
        .map((row) => visibleClinical(row))
        .filter((r): r is DiagnosticResultState => r !== null),
    [validResultRows],
  );

  const [reason, setReason] = useState("");
  const [drafts, setDrafts] = useState<DiagnosticResultDraft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [errorTarget, setErrorTarget] = useState<{
    rowIndex: number | null;
    field: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const busyRef = useRef(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open) return;
    setReason("");
    setError(null);
    setErrorTarget(null);
    setDrafts(
      existingResults.length > 0
        ? existingResults.map(toDraft)
        : [emptyDraft()],
    );
  }, [open, existingResults]);

  const previewDiff = useMemo(() => {
    const existingById = new Map(existingResults.map((r) => [r.resultId, r]));
    const draftIds = new Set(drafts.map((d) => d.resultId));
    let added = 0;
    let modified = 0;
    let unchanged = 0;
    for (const d of drafts) {
      const prev = existingById.get(d.resultId);
      if (!prev) {
        added += 1;
        continue;
      }
      const same =
        d.analyteName.trim() === prev.analyteName &&
        d.resultKind === prev.resultKind &&
        (d.value.trim() || null) === (prev.value ?? null) &&
        (d.unit.trim() || null) === (prev.unit ?? null) &&
        (d.referenceLow.trim() || null) === (prev.referenceLow ?? null) &&
        (d.referenceHigh.trim() || null) === (prev.referenceHigh ?? null) &&
        (d.referenceText.trim() || null) === (prev.referenceText ?? null) &&
        (d.textValue.trim() || null) === (prev.textValue ?? null);
      if (same) unchanged += 1;
      else modified += 1;
    }
    let removed = 0;
    for (const prev of existingResults) {
      if (!draftIds.has(prev.resultId)) removed += 1;
    }
    return { added, modified, removed, unchanged };
  }, [drafts, existingResults]);

  function updateRow(index: number, patch: Partial<DiagnosticResultDraft>) {
    setDrafts((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)),
    );
    if (errorTarget?.rowIndex === index) {
      setErrorTarget(null);
    }
  }

  function addRow() {
    setDrafts((prev) => [...prev, emptyDraft()]);
  }

  function removeRow(index: number) {
    setDrafts((prev) => prev.filter((_, idx) => idx !== index));
    setErrorTarget(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!reportRow || !report || busyRef.current) return;

    const built = buildAtomicCorrectionPayload(reason, drafts, existingResults);
    if (!built.ok) {
      setError(built.message);
      setErrorTarget({ rowIndex: built.rowIndex, field: built.field });
      if (built.field === "correctionReason") {
        reasonRef.current?.focus();
      } else if (built.rowIndex !== null) {
        const el = document.getElementById(
          `${formId}-row-${built.rowIndex}-${built.field}`,
        );
        el?.focus();
      }
      return;
    }

    const base = baseOfClinical(reportRow);
    if (!base) {
      setError("Base de edición no disponible.");
      return;
    }

    busyRef.current = true;
    setSaving(true);
    setError(null);
    setErrorTarget(null);

    try {
      await correctDiagnosticReport(report.reportId, base, built.payload);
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
      title="Corregir resultados del estudio"
      onClose={onClose}
      maxWidth={680}
    >
      <p className="muted">
        {report ? `${patientName} · ${report.sourceName}` : patientName}
      </p>
      <form
        id={`${formId}-correction`}
        className="clinical-editor-form"
        onSubmit={handleSubmit}
        noValidate
      >
        {error && (
          <p id={`${formId}-error`} className="notice" role="alert">
            {error}
          </p>
        )}

        <p className="muted">
          La corrección atómica actualiza el estudio completo en una sola operación: conserva resultados sin cambios, versiona los modificados, crea los nuevos e invalida los omitidos.
        </p>

        <div className="field">
          <label htmlFor={`${formId}-reason`}>
            Motivo de la corrección <span aria-hidden="true">*</span>
          </label>
          <textarea
            ref={reasonRef}
            id={`${formId}-reason`}
            name="correctionReason"
            rows={2}
            required
            aria-invalid={errorTarget?.field === "correctionReason"}
            aria-describedby={
              errorTarget?.field === "correctionReason"
                ? `${formId}-error`
                : undefined
            }
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (errorTarget?.field === "correctionReason") setErrorTarget(null);
            }}
            placeholder="Ej. Rectificación de unidades o transcripción de informe definitivo"
          />
        </div>

        <p className="diagnostic-correction-summary">
          Resumen de cambios: {previewDiff.unchanged} sin cambios ·{" "}
          {previewDiff.modified} modificados · {previewDiff.added} nuevos ·{" "}
          {previewDiff.removed} omitidos (se invalidarán).
        </p>

        {drafts.map((row, index) => {
          const rowError = errorTarget?.rowIndex === index;
          const rowTitle = row.analyteName.trim() || "Nuevo resultado";
          return (
            <fieldset
              key={row.resultId}
              className="diagnostic-correction-row clinical-editor-group"
            >
              <legend>
                Resultado {index + 1} · {rowTitle}
              </legend>

              <div className="field">
                <label htmlFor={`${formId}-row-${index}-analyteName`}>
                  Analito o parámetro <span aria-hidden="true">*</span>
                </label>
                <input
                  id={`${formId}-row-${index}-analyteName`}
                  type="text"
                  required
                  aria-invalid={rowError && errorTarget?.field === "analyteName"}
                  value={row.analyteName}
                  onChange={(e) =>
                    updateRow(index, { analyteName: e.target.value })
                  }
                />
              </div>

              <fieldset className="diagnostic-radio-group">
                <legend>Tipo de resultado</legend>
                <label
                  className="diagnostic-radio-option"
                  htmlFor={`${formId}-row-${index}-numeric`}
                >
                  <input
                    id={`${formId}-row-${index}-numeric`}
                    name={`${formId}-kind-${row.resultId}`}
                    type="radio"
                    checked={row.resultKind === "numeric"}
                    onChange={() =>
                      updateRow(index, { resultKind: "numeric" as DiagnosticResultKind })
                    }
                  />
                  <span>Numérico</span>
                </label>
                <label
                  className="diagnostic-radio-option"
                  htmlFor={`${formId}-row-${index}-text`}
                >
                  <input
                    id={`${formId}-row-${index}-text`}
                    name={`${formId}-kind-${row.resultId}`}
                    type="radio"
                    checked={row.resultKind === "text"}
                    onChange={() =>
                      updateRow(index, { resultKind: "text" as DiagnosticResultKind })
                    }
                  />
                  <span>Texto</span>
                </label>
              </fieldset>

              {row.resultKind === "numeric" ? (
                <div className="clinical-editor-grid">
                  <div className="field">
                    <label htmlFor={`${formId}-row-${index}-value`}>
                      Valor <span aria-hidden="true">*</span>
                    </label>
                    <input
                      id={`${formId}-row-${index}-value`}
                      type="text"
                      inputMode="decimal"
                      required
                      aria-invalid={rowError && errorTarget?.field === "value"}
                      value={row.value}
                      onChange={(e) =>
                        updateRow(index, { value: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`${formId}-row-${index}-unit`}>
                      Unidad <span aria-hidden="true">*</span>
                    </label>
                    <input
                      id={`${formId}-row-${index}-unit`}
                      type="text"
                      required
                      aria-invalid={rowError && errorTarget?.field === "unit"}
                      value={row.unit}
                      onChange={(e) =>
                        updateRow(index, { unit: e.target.value })
                      }
                    />
                  </div>
                </div>
              ) : (
                <div className="field">
                  <label htmlFor={`${formId}-row-${index}-textValue`}>
                    Resultado en texto <span aria-hidden="true">*</span>
                  </label>
                  <textarea
                    id={`${formId}-row-${index}-textValue`}
                    rows={2}
                    required
                    aria-invalid={rowError && errorTarget?.field === "textValue"}
                    value={row.textValue}
                    onChange={(e) =>
                      updateRow(index, { textValue: e.target.value })
                    }
                  />
                </div>
              )}

              <div className="clinical-editor-grid">
                <div className="field">
                  <label htmlFor={`${formId}-row-${index}-referenceLow`}>
                    Referencia inferior
                  </label>
                  <input
                    id={`${formId}-row-${index}-referenceLow`}
                    type="text"
                    inputMode="decimal"
                    aria-invalid={
                      rowError && errorTarget?.field === "referenceLow"
                    }
                    value={row.referenceLow}
                    onChange={(e) =>
                      updateRow(index, { referenceLow: e.target.value })
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor={`${formId}-row-${index}-referenceHigh`}>
                    Referencia superior
                  </label>
                  <input
                    id={`${formId}-row-${index}-referenceHigh`}
                    type="text"
                    inputMode="decimal"
                    aria-invalid={
                      rowError && errorTarget?.field === "referenceHigh"
                    }
                    value={row.referenceHigh}
                    onChange={(e) =>
                      updateRow(index, { referenceHigh: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor={`${formId}-row-${index}-referenceText`}>
                  Texto de referencia
                </label>
                <input
                  id={`${formId}-row-${index}-referenceText`}
                  type="text"
                  value={row.referenceText}
                  onChange={(e) =>
                    updateRow(index, { referenceText: e.target.value })
                  }
                />
              </div>

              <button
                type="button"
                className="btn small-button"
                onClick={() => removeRow(index)}
                disabled={drafts.length <= 1}
              >
                <Trash size={14} aria-hidden="true" />
                Quitar resultado
              </button>
            </fieldset>
          );
        })}

        <div className="dialog-actions">
          <button type="button" className="btn small-button" onClick={addRow}>
            <Plus size={14} aria-hidden="true" />
            Añadir resultado a la corrección
          </button>
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? "Aplicando corrección..." : "Aplicar corrección atómica"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

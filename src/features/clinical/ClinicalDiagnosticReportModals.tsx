import { FormEvent, useEffect, useId, useRef, useState } from "react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import {
  addDiagnosticReportResult,
  addDiagnosticReportResultsBatch,
  createDiagnosticReport,
  invalidateDiagnosticReport,
  invalidateDiagnosticReportResult,
  invalidateReportAttachment,
  listDiagnosticReports,
  updateDiagnosticReport,
  updateDiagnosticReportResult,
  visibleClinical,
  type DentalImagingModality,
  type DiagnosticReportKind,
  type DiagnosticReportState,
  type DiagnosticReportStatus,
  type DiagnosticResultKind,
  type DiagnosticResultState,
  type EncounterState,
  type EntityView,
  type ReportAttachmentState,
  type SourceType,
} from "../../shared/api/clinical";
import { civilToday } from "../appointments/presentation";
import { ClinicalInvalidateModal } from "./ClinicalInvalidateModal";
import ClinicalReportInitialResultsFieldset, {
  buildInitialReportResultInputs,
  createEmptyInitialResultRow,
  type InitialResultRowDraft,
} from "./ClinicalReportInitialResultsFieldset";
import { clinicalErrorMessage } from "./presentation";
import {
  baseOfClinical,
  formatClinicalKnownDate,
  isValidClinicalDate,
} from "./record-helpers";
import {
  DENTAL_IMAGING_MODALITY_LABELS,
  parseTeethFdiInput,
  REPORT_KIND_LABELS,
  REPORT_SOURCE_TYPE_LABELS,
  REPORT_STATUS_LABELS,
  validateDiagnosticResultDraft,
} from "./report-helpers";

export type DiagnosticInvalidateTarget =
  | { kind: "report"; row: EntityView<DiagnosticReportState>; title: string }
  | { kind: "result"; row: EntityView<DiagnosticResultState>; title: string }
  | {
      kind: "attachment";
      row: EntityView<ReportAttachmentState>;
      attachmentId: string;
      title: string;
    };

interface ReportModalProps {
  open: boolean;
  patientId: string;
  patientName?: string;
  zone: string;
  encounters: EntityView<EncounterState>[];
  canReadEncounters: boolean;
  dentistryModuleActive?: boolean;
  editingRow: EntityView<DiagnosticReportState> | null;
  onClose: () => void;
  onSaved: (reportId?: string) => Promise<void>;
}

export function DiagnosticReportEditorModal({
  open,
  patientId,
  zone,
  encounters,
  canReadEncounters,
  dentistryModuleActive = true,
  editingRow,
  onClose,
  onSaved,
}: ReportModalProps) {
  const formId = useId();
  const current = editingRow ? visibleClinical(editingRow) : null;
  const isEditing = Boolean(current);

  const [sourceName, setSourceName] = useState("");
  const [sourceType, setSourceType] = useState<SourceType | "">("external_document");
  const [reportKind, setReportKind] = useState<DiagnosticReportKind>("laboratory");
  const [reportStatus, setReportStatus] = useState<DiagnosticReportStatus>("final");
  const [imagingModality, setImagingModality] = useState<DentalImagingModality | "">("");
  const [teethFdiInput, setTeethFdiInput] = useState("");
  const [sampleDate, setSampleDate] = useState("");
  const [issuedDate, setIssuedDate] = useState("");
  const [encounterId, setEncounterId] = useState("");
  const [clinicalSummary, setClinicalSummary] = useState("");
  const [initialResults, setInitialResults] = useState<InitialResultRowDraft[]>([]);
  const nextResultKeyRef = useRef(1);
  const [invalidField, setInvalidField] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const wasOpenRef = useRef(false);
  const createdReportIdRef = useRef<string | null>(null);
  const resultsSavedRef = useRef(false);

  const sourceNameRef = useRef<HTMLInputElement>(null);
  const teethFdiRef = useRef<HTMLInputElement>(null);
  const sampleDateRef = useRef<HTMLInputElement>(null);
  const issuedDateRef = useRef<HTMLInputElement>(null);

  const validEncounters = encounters
    .map((r) => visibleClinical(r))
    .filter((e): e is EncounterState => e !== null && e.recordStatus !== "entered-in-error" && !e.isAdolescentConfidential);

  useEffect(() => {
    const opening = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open) {
      createdReportIdRef.current = null;
      resultsSavedRef.current = false;
      return;
    }
    if (!opening) return;
    createdReportIdRef.current = null;
    resultsSavedRef.current = false;
    setError(null);
    setInvalidField(null);
    if (current) {
      setSourceName(current.sourceName);
      setSourceType(current.sourceType ?? "");
      setReportKind(current.reportKind);
      setReportStatus(current.reportStatus);
      setImagingModality(current.imagingModality ?? "");
      setTeethFdiInput(current.teethFdi?.join(", ") ?? "");
      setSampleDate(current.sampleDate ?? "");
      setIssuedDate(current.issuedDate ?? "");
      setEncounterId(current.encounterId ?? "");
      setClinicalSummary(current.clinicalSummary ?? "");
    } else {
      setSourceName("");
      setSourceType("external_document");
      setReportKind("laboratory");
      setReportStatus("final");
      setImagingModality("");
      setTeethFdiInput("");
      setSampleDate("");
      setIssuedDate(civilToday(zone));
      setEncounterId("");
      setClinicalSummary("");
      setInitialResults([]);
    }
  }, [open, current]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;

    const trimmedSource = sourceName.trim();
    if (!trimmedSource) {
      setInvalidField("sourceName");
      setError("Indique el laboratorio, centro o fuente del estudio.");
      sourceNameRef.current?.focus();
      return;
    }
    if (sampleDate && !isValidClinicalDate(sampleDate)) {
      setInvalidField("sampleDate");
      setError("La fecha de toma debe usar el formato AAAA-MM-DD.");
      sampleDateRef.current?.focus();
      return;
    }
    if (issuedDate && !isValidClinicalDate(issuedDate)) {
      setInvalidField("issuedDate");
      setError("La fecha de emisión debe usar el formato AAAA-MM-DD.");
      issuedDateRef.current?.focus();
      return;
    }

    let normalizedTeethFdi: number[] | null = null;
    if (reportKind === "imaging") {
      const parsedTeeth = parseTeethFdiInput(teethFdiInput);
      if (!parsedTeeth.ok) {
        setInvalidField("teethFdi");
        setError(parsedTeeth.error);
        teethFdiRef.current?.focus();
        return;
      }
      normalizedTeethFdi = parsedTeeth.teeth;
    }
    const normalizedModality =
      reportKind === "imaging" && imagingModality ? imagingModality : null;

    busyRef.current = true;
    setSaving(true);
    setError(null);
    setInvalidField(null);

    try {
      const normalizedSummary = clinicalSummary.trim() || null;
      const normalizedSourceType = sourceType || null;
      const normalizedSampleDate = sampleDate.trim() || null;
      const normalizedIssuedDate = issuedDate.trim() || null;

      if (isEditing && editingRow && current) {
        const base = baseOfClinical(editingRow);
        if (!base) {
          setError("Base de edición no disponible.");
          return;
        }
        const patch: Record<string, unknown> = {};
        if (trimmedSource !== current.sourceName) patch.sourceName = trimmedSource;
        if (normalizedSourceType !== (current.sourceType ?? null)) {
          patch.sourceType = normalizedSourceType;
        }
        if (reportKind !== current.reportKind) patch.reportKind = reportKind;
        if (reportStatus !== current.reportStatus) patch.reportStatus = reportStatus;
        if (normalizedModality !== (current.imagingModality ?? null)) {
          patch.imagingModality = normalizedModality;
        }
        const currentTeethKey = (current.teethFdi ?? []).join(",");
        const nextTeethKey = (normalizedTeethFdi ?? []).join(",");
        if (nextTeethKey !== currentTeethKey) {
          patch.teethFdi = normalizedTeethFdi;
        }
        if (normalizedSampleDate !== (current.sampleDate ?? null)) {
          patch.sampleDate = normalizedSampleDate;
        }
        if (normalizedIssuedDate !== (current.issuedDate ?? null)) {
          patch.issuedDate = normalizedIssuedDate;
        }
        if (normalizedSummary !== (current.clinicalSummary ?? null)) {
          patch.clinicalSummary = normalizedSummary;
        }

        if (Object.keys(patch).length > 0) {
          await updateDiagnosticReport(current.reportId, base, patch);
        }
        await onSaved(current.reportId);
      } else {
        const precheckBatch = buildInitialReportResultInputs({
          rows: initialResults,
          patientId,
          reportId: "019a0000-0000-7000-8000-000000000000",
        });
        if (precheckBatch.error) {
          setError(precheckBatch.error);
          return;
        }
        let createdReportId = createdReportIdRef.current ?? undefined;
        if (!createdReportId) {
          const existingIds = new Set(
            ((await listDiagnosticReports(patientId).catch(() => [])) as EntityView<DiagnosticReportState>[])
              .map((r) => visibleClinical(r)?.reportId)
              .filter((id): id is string => Boolean(id)),
          );
          const createdOutcome = await createDiagnosticReport({
            patientId,
            sourceName: trimmedSource,
            sourceType: normalizedSourceType,
            reportKind,
            reportStatus,
            imagingModality: normalizedModality,
            teethFdi: normalizedTeethFdi,
            encounterId: encounterId || null,
            sampleDate: normalizedSampleDate,
            issuedDate: normalizedIssuedDate,
            clinicalSummary: normalizedSummary,
            capturedAtLocal: new Date().toISOString(),
          });
          if (createdOutcome !== "noChanges") {
            const opId = createdOutcome.saved.operationId;
            const allReports = (await listDiagnosticReports(patientId)) as EntityView<DiagnosticReportState>[];
            const match =
              allReports.find(
                (r) =>
                  r.provisional?.operationId === opId ||
                  r.operations.some((op) => op.operationId === opId),
              ) ??
              allReports.find((r) => {
                const st = visibleClinical(r);
                return Boolean(st && !existingIds.has(st.reportId));
              });
            createdReportId = match ? visibleClinical(match)?.reportId : undefined;
            if (createdReportId) {
              createdReportIdRef.current = createdReportId;
            }
          }
        }
        if (precheckBatch.inputs.length > 0 && !resultsSavedRef.current) {
          if (!createdReportId) {
            setError(
              "El estudio fue creado localmente, pero no se pudo localizar su identificador para guardar los analitos. Cierra y agrégalos desde el detalle del estudio.",
            );
            await onSaved(undefined);
            return;
          }
          await addDiagnosticReportResultsBatch(
            precheckBatch.inputs.map((item) => ({ ...item, reportId: createdReportId! })),
          );
          resultsSavedRef.current = true;
        }
        await onSaved(createdReportId);
      }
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
      title={isEditing ? "Editar metadatos del estudio" : "Registrar estudio diagnóstico"}
      initialFocusRef={sourceNameRef}
      onClose={() => {
        if (!saving) onClose();
      }}
      maxWidth={600}
    >
      <form
        id={`${formId}-report`}
        className="clinical-editor-form"
        onSubmit={handleSubmit}
        noValidate
      >
        {error && (
          <p id={`${formId}-error`} className="notice" role="alert">
            {error}
          </p>
        )}

        <div className="field">
          <label htmlFor={`${formId}-source-name`}>
            Centro, laboratorio o fuente <span aria-hidden="true">*</span>
          </label>
          <input
            ref={sourceNameRef}
            id={`${formId}-source-name`}
            name="sourceName"
            type="text"
            required
            aria-invalid={invalidField === "sourceName"}
            aria-describedby={invalidField === "sourceName" ? `${formId}-error` : undefined}
            value={sourceName}
            onChange={(e) => {
              setSourceName(e.target.value);
              if (invalidField === "sourceName") setInvalidField(null);
            }}
            placeholder="Ej. Laboratorio Central"
          />
        </div>

        <div className="clinical-editor-grid">
          <div className="field">
            <label htmlFor={`${formId}-report-kind`}>Tipo de estudio</label>
            <Select
              id={`${formId}-report-kind`}
              name="reportKind"
              value={reportKind}
              onChange={(e) => setReportKind(e.target.value as DiagnosticReportKind)}
              options={(Object.keys(REPORT_KIND_LABELS) as DiagnosticReportKind[]).map((kind) => ({
                value: kind,
                label: REPORT_KIND_LABELS[kind],
              }))}
            />
          </div>

          <div className="field">
            <label htmlFor={`${formId}-report-status`}>Estado del informe</label>
            <Select
              id={`${formId}-report-status`}
              name="reportStatus"
              value={reportStatus}
              onChange={(e) => setReportStatus(e.target.value as DiagnosticReportStatus)}
              options={(Object.keys(REPORT_STATUS_LABELS) as DiagnosticReportStatus[]).map(
                (status) => ({ value: status, label: REPORT_STATUS_LABELS[status] }),
              )}
            />
          </div>
        </div>

        {reportKind === "imaging" &&
          (dentistryModuleActive ||
            Boolean(current?.imagingModality) ||
            Boolean(current?.teethFdi?.length)) && (
          <div className="clinical-editor-grid">
            <div className="field">
              <label htmlFor={`${formId}-imaging-modality`}>
                Modalidad odontológica (opcional)
              </label>
              <Select
                id={`${formId}-imaging-modality`}
                name="imagingModality"
                value={imagingModality}
                onChange={(e) =>
                  setImagingModality(e.target.value as DentalImagingModality | "")
                }
                placeholder="Sin especificar"
                options={(
                  Object.keys(DENTAL_IMAGING_MODALITY_LABELS) as DentalImagingModality[]
                ).map((mod) => ({
                  value: mod,
                  label: DENTAL_IMAGING_MODALITY_LABELS[mod],
                }))}
              />
            </div>

            <div className="field">
              <label htmlFor={`${formId}-teeth-fdi`}>Piezas FDI (opcional)</label>
              <input
                ref={teethFdiRef}
                id={`${formId}-teeth-fdi`}
                name="teethFdi"
                type="text"
                aria-invalid={invalidField === "teethFdi"}
                aria-describedby={invalidField === "teethFdi" ? `${formId}-error` : undefined}
                value={teethFdiInput}
                onChange={(e) => {
                  setTeethFdiInput(e.target.value);
                  if (invalidField === "teethFdi") setInvalidField(null);
                }}
                placeholder="Ej. 16, 46"
              />
            </div>
          </div>
        )}

        <div className="clinical-editor-grid">
          <div className="field">
            <label htmlFor={`${formId}-source-type`}>Origen del dato</label>
            <Select
              id={`${formId}-source-type`}
              name="sourceType"
              value={sourceType}
              onChange={(e) => setSourceType(e.target.value as SourceType | "")}
              placeholder="Sin especificar"
              options={(Object.keys(REPORT_SOURCE_TYPE_LABELS) as SourceType[]).map((st) => ({
                value: st,
                label: REPORT_SOURCE_TYPE_LABELS[st],
              }))}
            />
          </div>

          {!isEditing && canReadEncounters && validEncounters.length > 0 && (
            <div className="field">
              <label htmlFor={`${formId}-encounter`}>Consulta relacionada (opcional)</label>
              <Select
                id={`${formId}-encounter`}
                name="encounterId"
                value={encounterId}
                onChange={(e) => setEncounterId(e.target.value)}
                placeholder="Sin consulta asociada"
                options={validEncounters.map((enc) => ({
                  value: enc.encounterId,
                  label: `${formatClinicalKnownDate(enc.occurredAt, zone)} · ${enc.reason || "Consulta"}`,
                }))}
              />
            </div>
          )}
        </div>

        <div className="clinical-editor-grid">
          <div className="field">
            <label htmlFor={`${formId}-sample-date`}>Fecha de toma</label>
            <DatePicker
              ref={sampleDateRef}
              id={`${formId}-sample-date`}
              name="sampleDate"
              timeZone={zone}
              aria-invalid={invalidField === "sampleDate"}
              aria-describedby={invalidField === "sampleDate" ? `${formId}-error` : undefined}
              value={sampleDate}
              onChange={(val) => {
                setSampleDate(val);
                if (invalidField === "sampleDate") setInvalidField(null);
              }}
            />
          </div>

          <div className="field">
            <label htmlFor={`${formId}-issued-date`}>Fecha de emisión</label>
            <DatePicker
              ref={issuedDateRef}
              id={`${formId}-issued-date`}
              name="issuedDate"
              timeZone={zone}
              aria-invalid={invalidField === "issuedDate"}
              aria-describedby={invalidField === "issuedDate" ? `${formId}-error` : undefined}
              value={issuedDate}
              onChange={(val) => {
                setIssuedDate(val);
                if (invalidField === "issuedDate") setInvalidField(null);
              }}
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor={`${formId}-summary`}>Resumen clínico del informe (opcional)</label>
          <textarea
            id={`${formId}-summary`}
            name="clinicalSummary"
            rows={3}
            value={clinicalSummary}
            onChange={(e) => setClinicalSummary(e.target.value)}
            placeholder="Transcripción breve de hallazgos o comentarios del estudio"
          />
        </div>

        {!isEditing && (
          <ClinicalReportInitialResultsFieldset
            formId={formId}
            rows={initialResults}
            disabled={saving}
            onAddRow={() => {
              const key = `init-res-${nextResultKeyRef.current++}`;
              setInitialResults((prev) => [...prev, createEmptyInitialResultRow(key)]);
            }}
            onRemoveRow={(key) =>
              setInitialResults((prev) => prev.filter((item) => item.key !== key))
            }
            onUpdateRow={(key, patch) =>
              setInitialResults((prev) =>
                prev.map((item) => (item.key === key ? { ...item, ...patch } : item)),
              )
            }
          />
        )}

        <p className="muted">
          Guardar confirma persistencia local, no aceptación remota.
        </p>

        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? "Guardando..." : isEditing ? "Guardar cambios" : "Registrar estudio"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface ResultModalProps {
  open: boolean;
  patientId: string;
  reportId: string;
  patientName?: string;
  editingRow: EntityView<DiagnosticResultState> | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function DiagnosticResultEditorModal({
  open,
  patientId,
  reportId,
  editingRow,
  onClose,
  onSaved,
}: ResultModalProps) {
  const formId = useId();
  const current = editingRow ? visibleClinical(editingRow) : null;
  const isEditing = Boolean(current);

  const [analyteName, setAnalyteName] = useState("");
  const [resultKind, setResultKind] = useState<DiagnosticResultKind>("numeric");
  const [value, setValue] = useState("");
  const [unit, setUnit] = useState("");
  const [referenceLow, setReferenceLow] = useState("");
  const [referenceHigh, setReferenceHigh] = useState("");
  const [referenceText, setReferenceText] = useState("");
  const [textValue, setTextValue] = useState("");
  const [invalidField, setInvalidField] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const wasOpenRef = useRef(false);
  const createdReportIdRef = useRef<string | null>(null);
  const resultsSavedRef = useRef(false);

  const analyteRef = useRef<HTMLInputElement>(null);
  const valueRef = useRef<HTMLInputElement>(null);
  const unitRef = useRef<HTMLInputElement>(null);
  const refLowRef = useRef<HTMLInputElement>(null);
  const refHighRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const opening = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open) {
      createdReportIdRef.current = null;
      resultsSavedRef.current = false;
      return;
    }
    if (!opening) return;
    createdReportIdRef.current = null;
    resultsSavedRef.current = false;
    setError(null);
    setInvalidField(null);
    if (current) {
      setAnalyteName(current.analyteName);
      setResultKind(current.resultKind);
      setValue(current.value ?? "");
      setUnit(current.unit ?? "");
      setReferenceLow(current.referenceLow ?? "");
      setReferenceHigh(current.referenceHigh ?? "");
      setReferenceText(current.referenceText ?? "");
      setTextValue(current.textValue ?? "");
    } else {
      setAnalyteName("");
      setResultKind("numeric");
      setValue("");
      setUnit("");
      setReferenceLow("");
      setReferenceHigh("");
      setReferenceText("");
      setTextValue("");
    }
  }, [open, current]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;

    const validation = validateDiagnosticResultDraft({
      resultId: current?.resultId ?? "",
      analyteName,
      resultKind,
      value,
      unit,
      referenceLow,
      referenceHigh,
      referenceText,
      textValue,
    });

    if (!validation.ok) {
      setInvalidField(validation.field);
      setError(validation.message);
      if (validation.field === "analyteName") analyteRef.current?.focus();
      else if (validation.field === "value") valueRef.current?.focus();
      else if (validation.field === "unit") unitRef.current?.focus();
      else if (validation.field === "referenceLow") refLowRef.current?.focus();
      else if (validation.field === "referenceHigh") refHighRef.current?.focus();
      else if (validation.field === "textValue") textRef.current?.focus();
      return;
    }

    busyRef.current = true;
    setSaving(true);
    setError(null);
    setInvalidField(null);

    try {
      const normalized = validation.value;
      if (isEditing && editingRow && current) {
        const base = baseOfClinical(editingRow);
        if (!base) {
          setError("Base de edición no disponible.");
          return;
        }
        const patch: Record<string, unknown> = {};
        if (normalized.analyteName !== current.analyteName) {
          patch.analyteName = normalized.analyteName;
        }
        if (normalized.resultKind !== current.resultKind) {
          patch.resultKind = normalized.resultKind;
        }
        if (normalized.value !== (current.value ?? null)) patch.value = normalized.value;
        if (normalized.unit !== (current.unit ?? null)) patch.unit = normalized.unit;
        if (normalized.referenceLow !== (current.referenceLow ?? null)) {
          patch.referenceLow = normalized.referenceLow;
        }
        if (normalized.referenceHigh !== (current.referenceHigh ?? null)) {
          patch.referenceHigh = normalized.referenceHigh;
        }
        if (normalized.referenceText !== (current.referenceText ?? null)) {
          patch.referenceText = normalized.referenceText;
        }
        if (normalized.textValue !== (current.textValue ?? null)) {
          patch.textValue = normalized.textValue;
        }

        if (Object.keys(patch).length > 0) {
          await updateDiagnosticReportResult(current.resultId, base, patch);
        }
      } else {
        await addDiagnosticReportResult({
          reportId,
          patientId,
          analyteName: normalized.analyteName,
          resultKind: normalized.resultKind,
          value: normalized.value,
          unit: normalized.unit,
          referenceLow: normalized.referenceLow,
          referenceHigh: normalized.referenceHigh,
          referenceText: normalized.referenceText,
          textValue: normalized.textValue,
        });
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
      title={isEditing ? "Editar resultado" : "Añadir resultado"}
      onClose={() => {
        if (!saving) onClose();
      }}
      maxWidth={600}
    >
      <form
        id={`${formId}-result`}
        className="clinical-editor-form"
        onSubmit={handleSubmit}
        noValidate
      >
        {error && (
          <p id={`${formId}-error`} className="notice" role="alert">
            {error}
          </p>
        )}

        <div className="field">
          <label htmlFor={`${formId}-analyte`}>
            Analito o parámetro <span aria-hidden="true">*</span>
          </label>
          <input
            ref={analyteRef}
            id={`${formId}-analyte`}
            name="analyteName"
            type="text"
            required
            aria-invalid={invalidField === "analyteName"}
            aria-describedby={invalidField === "analyteName" ? `${formId}-error` : undefined}
            value={analyteName}
            onChange={(e) => {
              setAnalyteName(e.target.value);
              if (invalidField === "analyteName") setInvalidField(null);
            }}
            placeholder="Ej. Hemoglobina"
          />
        </div>

        <fieldset className="diagnostic-radio-group">
          <legend>Tipo de resultado</legend>
          <label className="diagnostic-radio-option" htmlFor={`${formId}-kind-numeric`}>
            <input
              id={`${formId}-kind-numeric`}
              name="resultKind"
              type="radio"
              value="numeric"
              checked={resultKind === "numeric"}
              onChange={() => setResultKind("numeric")}
            />
            <span>Numérico</span>
          </label>
          <label className="diagnostic-radio-option" htmlFor={`${formId}-kind-text`}>
            <input
              id={`${formId}-kind-text`}
              name="resultKind"
              type="radio"
              value="text"
              checked={resultKind === "text"}
              onChange={() => setResultKind("text")}
            />
            <span>Texto</span>
          </label>
        </fieldset>

        {resultKind === "numeric" ? (
          <div className="clinical-editor-grid">
            <div className="field">
              <label htmlFor={`${formId}-value`}>
                Valor <span aria-hidden="true">*</span>
              </label>
              <input
                ref={valueRef}
                id={`${formId}-value`}
                name="value"
                type="text"
                inputMode="decimal"
                required
                aria-invalid={invalidField === "value"}
                aria-describedby={invalidField === "value" ? `${formId}-error` : undefined}
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  if (invalidField === "value") setInvalidField(null);
                }}
                placeholder="Ej. 13.4 o 0"
              />
            </div>

            <div className="field">
              <label htmlFor={`${formId}-unit`}>
                Unidad <span aria-hidden="true">*</span>
              </label>
              <input
                ref={unitRef}
                id={`${formId}-unit`}
                name="unit"
                type="text"
                required
                aria-invalid={invalidField === "unit"}
                aria-describedby={invalidField === "unit" ? `${formId}-error` : undefined}
                value={unit}
                onChange={(e) => {
                  setUnit(e.target.value);
                  if (invalidField === "unit") setInvalidField(null);
                }}
                placeholder="Ej. g/dL"
              />
            </div>
          </div>
        ) : (
          <div className="field">
            <label htmlFor={`${formId}-text-value`}>
              Resultado en texto <span aria-hidden="true">*</span>
            </label>
            <textarea
              ref={textRef}
              id={`${formId}-text-value`}
              name="textValue"
              rows={3}
              required
              aria-invalid={invalidField === "textValue"}
              aria-describedby={invalidField === "textValue" ? `${formId}-error` : undefined}
              value={textValue}
              onChange={(e) => {
                setTextValue(e.target.value);
                if (invalidField === "textValue") setInvalidField(null);
              }}
              placeholder="Ej. Sin hallazgos agudos"
            />
          </div>
        )}

        <div className="clinical-editor-grid">
          <div className="field">
            <label htmlFor={`${formId}-ref-low`}>Referencia inferior (opcional)</label>
            <input
              ref={refLowRef}
              id={`${formId}-ref-low`}
              name="referenceLow"
              type="text"
              inputMode="decimal"
              aria-invalid={invalidField === "referenceLow"}
              aria-describedby={invalidField === "referenceLow" ? `${formId}-error` : undefined}
              value={referenceLow}
              onChange={(e) => {
                setReferenceLow(e.target.value);
                if (invalidField === "referenceLow") setInvalidField(null);
              }}
            />
          </div>

          <div className="field">
            <label htmlFor={`${formId}-ref-high`}>Referencia superior (opcional)</label>
            <input
              ref={refHighRef}
              id={`${formId}-ref-high`}
              name="referenceHigh"
              type="text"
              inputMode="decimal"
              aria-invalid={invalidField === "referenceHigh"}
              aria-describedby={invalidField === "referenceHigh" ? `${formId}-error` : undefined}
              value={referenceHigh}
              onChange={(e) => {
                setReferenceHigh(e.target.value);
                if (invalidField === "referenceHigh") setInvalidField(null);
              }}
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor={`${formId}-ref-text`}>Texto de referencia (opcional)</label>
          <input
            id={`${formId}-ref-text`}
            name="referenceText"
            type="text"
            value={referenceText}
            onChange={(e) => setReferenceText(e.target.value)}
            placeholder="Ej. Rango adulto en ayunas"
          />
        </div>

        <p className="muted">
          Los rangos de referencia se muestran tal cual fueron registrados, sin interpretación automática.
        </p>

        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="btn btn--primary" disabled={saving}>
            {saving ? "Guardando..." : isEditing ? "Guardar cambios" : "Añadir resultado"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface InvalidateModalProps {
  target: DiagnosticInvalidateTarget | null;
  patientName?: string;
  onClose: () => void;
  onInvalidated: () => Promise<void>;
}

export function DiagnosticInvalidateModal({
  target,
  onClose,
  onInvalidated,
}: InvalidateModalProps) {
  return (
    <ClinicalInvalidateModal
      open={Boolean(target)}
      title={target ? `Anular ${target.title}` : "Anular registro"}
      description="Esta acción es irreversible: el registro quedará anulado por error en el historial clínico, sin borrarse de la auditoría."
      requireReason
      confirmLabel="Anular por error"
      onClose={onClose}
      onConfirm={async (trimmed) => {
        if (!target || !trimmed) return;
        if (target.kind === "report") {
          const base = baseOfClinical(target.row);
          const state = visibleClinical(target.row);
          if (!base || !state) throw new Error("Base de edición no disponible.");
          await invalidateDiagnosticReport(state.reportId, base, trimmed);
        } else if (target.kind === "result") {
          const base = baseOfClinical(target.row);
          const state = visibleClinical(target.row);
          if (!base || !state) throw new Error("Base de edición no disponible.");
          await invalidateDiagnosticReportResult(state.resultId, base, trimmed);
        } else {
          const base = baseOfClinical(target.row);
          if (!base) throw new Error("Base de edición no disponible.");
          await invalidateReportAttachment(target.attachmentId, base, trimmed);
        }
        await onInvalidated();
      }}
    />
  );
}

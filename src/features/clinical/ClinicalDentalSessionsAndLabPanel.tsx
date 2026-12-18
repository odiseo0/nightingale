import { FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, Plus } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import DatePicker from "../../components/primitives/DatePicker";
import type { AppointmentState, EntityRow as AppointmentRow } from "../../shared/api/appointments";
import {
  createDentalLabOrder,
  invalidateDentalLabOrder,
  invalidateDentalSessionNote,
  listDentalLabOrders,
  listDentalSessionNotes,
  recordDentalSessionNote,
  updateDentalLabOrder,
  visibleClinical,
  type CementType,
  type DentalBranch,
  type DentalLabOrderState,
  type DentalSessionNoteState,
  type EntityView,
  type ExtractionComplexity,
  type IsolationKind,
  type LabClinicalStage,
  type LabOrderStatus,
} from "../../shared/api/clinical";
import { clinicalErrorMessage } from "./presentation";
import { baseOfClinical, formatClinicalKnownDate } from "./record-helpers";
import {
  buildDentalSessionPayload,
  CEMENT_TYPE_LABELS,
  DENTAL_BRANCH_LABELS,
  EXTRACTION_COMPLEXITY_LABELS,
  ISOLATION_KIND_LABELS,
  LAB_CLINICAL_STAGE_LABELS,
  LAB_ORDER_STATUS_LABELS,
  parseFdiListInput,
} from "./specialty-helpers";
import Select from "../../components/primitives/Select";

const ANESTHETIC_PRESETS = ["Lidocaína 2%", "Articaína 4%", "Mepivacaína 3%"] as const;
const CARPULE_PRESETS = ["0.5", "1", "1.5", "2"] as const;
const ADHESIVE_PRESETS = ["Universal", "Grabado total", "Autograbante"] as const;
const RESIN_SHADE_PRESETS = ["A1", "A2", "A3", "A3.5", "B1", "B2"] as const;
const CANAL_COUNT_PRESETS = ["1", "2", "3", "4"] as const;
const IRRIGANT_PRESETS = ["NaOCl 2.5%", "NaOCl 5.25%", "EDTA 17%", "CHX 2%"] as const;
const SUTURE_PRESETS = ["Seda 3-0", "Nylon 4-0", "Vicryl 4-0"] as const;

function QuickPresetChips({
  label,
  options,
  value,
  onSelect,
}: {
  label: string;
  options: readonly string[];
  value: string;
  onSelect: (next: string) => void;
}) {
  return (
    <div className="dental-quick-chips" role="group" aria-label={label}>
      {options.map((opt) => {
        const active = value === opt;
        return (
          <button
            key={opt}
            type="button"
            className="btn small-button dental-quick-chip"
            aria-pressed={active}
            onClick={() => onSelect(active ? "" : opt)}
          >
            {opt}
          </button>
        );
      })}
    </div>
  );
}

interface PanelProps {
  patientId: string;
  patientName: string;
  zone: string;
  writable: boolean;
  moduleInactive?: boolean;
  appointments?: AppointmentRow<AppointmentState>[];
  onChanged: () => Promise<void>;
}

export function ClinicalDentalSessionsPanel({
  patientId,
  patientName,
  zone,
  writable,
  moduleInactive = false,
  onChanged,
}: PanelProps) {
  const formId = useId();
  const [rows, setRows] = useState<EntityView<DentalSessionNoteState>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [branchFilter, setBranchFilter] = useState<"all" | DentalBranch>("all");
  const [editorOpen, setEditorOpen] = useState(false);

  const [branch, setBranch] = useState<DentalBranch>("operative");
  const [teethInput, setTeethInput] = useState("16");
  const [anestheticDrug, setAnestheticDrug] = useState("");
  const [carpules, setCarpules] = useState("");
  const [isolationKind, setIsolationKind] = useState<IsolationKind | "">("absolute_rubber_dam");
  const [adhesiveSystem, setAdhesiveSystem] = useState("");
  const [resinShade, setResinShade] = useState("");
  const [canalCount, setCanalCount] = useState("");
  const [workingLengthMm, setWorkingLengthMm] = useState("");
  const [irrigant, setIrrigant] = useState("");
  const [extractionComplexity, setExtractionComplexity] = useState<ExtractionComplexity | "">("");
  const [sutureMaterial, setSutureMaterial] = useState("");
  const [implantBrand, setImplantBrand] = useState("");
  const [cementType, setCementType] = useState<CementType | "">("");
  const [postOpBite, setPostOpBite] = useState(false);
  const [postOpExtraction, setPostOpExtraction] = useState(false);
  const [postOpWhiteDiet, setPostOpWhiteDiet] = useState(false);
  const [postOpNotes, setPostOpNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [invalidatingRow, setInvalidatingRow] = useState<EntityView<DentalSessionNoteState> | null>(
    null,
  );
  const [invalidateReason, setInvalidateReason] = useState("");
  const [invalidateError, setInvalidateError] = useState<string | null>(null);
  const [invalidating, setInvalidating] = useState(false);
  const busyRef = useRef(false);
  const loadGenRef = useRef(0);
  const activePatientIdRef = useRef(patientId);
  activePatientIdRef.current = patientId;
  const invalidateReasonRef = useRef<HTMLTextAreaElement>(null);
  const cancelInvalidateBtnRef = useRef<HTMLButtonElement>(null);

  const resetSessionForm = useCallback(() => {
    setBranch("operative");
    setTeethInput("16");
    setAnestheticDrug("");
    setCarpules("");
    setIsolationKind("absolute_rubber_dam");
    setAdhesiveSystem("");
    setResinShade("");
    setCanalCount("");
    setWorkingLengthMm("");
    setIrrigant("");
    setExtractionComplexity("");
    setSutureMaterial("");
    setImplantBrand("");
    setCementType("");
    setPostOpBite(false);
    setPostOpExtraction(false);
    setPostOpWhiteDiet(false);
    setPostOpNotes("");
  }, []);

  useEffect(() => {
    setRows([]);
    setEditorOpen(false);
    setError(null);
    resetSessionForm();
  }, [patientId, resetSessionForm]);

  const loadSessions = useCallback(async () => {
    const targetPatient = patientId;
    const gen = ++loadGenRef.current;
    setLoading(true);
    setError(null);
    try {
      const list = await listDentalSessionNotes(
        targetPatient,
        branchFilter === "all" ? {} : { branch: branchFilter },
      );
      if (gen !== loadGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setRows(list);
    } catch (err: unknown) {
      if (gen !== loadGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setError(clinicalErrorMessage(err));
    } finally {
      if (gen === loadGenRef.current && activePatientIdRef.current === targetPatient) {
        setLoading(false);
      }
    }
  }, [patientId, branchFilter]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const validRows = rows.filter((r) => {
    const s = visibleClinical(r);
    return s !== null && s.recordStatus !== "entered-in-error";
  });

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current || saving) return;
    const teethFdi = parseFdiListInput(teethInput);
    if (!teethFdi) {
      setError("Indique al menos una pieza FDI válida separada por coma (ej. 16, 26).");
      return;
    }
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await recordDentalSessionNote(
        buildDentalSessionPayload({
          patientId,
          encounterId: null,
          carePlanId: null,
          sessionAt: new Date().toISOString(),
          branch,
          teethFdi,
          anestheticDrug,
          anesthesiaCarpules: carpules,
          isolationKind,
          adhesiveSystem,
          resinShade,
          canalCount,
          workingLengthMm,
          irrigant,
          extractionComplexity,
          sutureMaterial,
          implantBrand,
          cementType,
          postOpBitePrecaution: postOpBite,
          postOpExtractionCare: postOpExtraction,
          postOpWhiteDiet,
          postOpNotes,
          capturedAtLocal: new Date().toISOString(),
        }),
      );
      setEditorOpen(false);
      resetSessionForm();
      await loadSessions();
      await onChanged();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  async function handleConfirmInvalidate(event: FormEvent) {
    event.preventDefault();
    if (!invalidatingRow || busyRef.current || invalidating) return;
    const trimmedReason = invalidateReason.trim();
    if (!trimmedReason) {
      setInvalidateError("Indique el motivo de anulación para registrar la corrección.");
      invalidateReasonRef.current?.focus();
      return;
    }
    const state = visibleClinical(invalidatingRow);
    const base = baseOfClinical(invalidatingRow);
    if (!state || !base) return;
    busyRef.current = true;
    setInvalidating(true);
    setInvalidateError(null);
    try {
      await invalidateDentalSessionNote(state.sessionId, base, trimmedReason);
      setInvalidatingRow(null);
      setInvalidateReason("");
      await loadSessions();
      await onChanged();
    } catch (err: unknown) {
      setInvalidateError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setInvalidating(false);
    }
  }

  function handleSelectBranch(next: DentalBranch) {
    setBranch(next);
    if (next !== "operative") {
      setAdhesiveSystem("");
      setResinShade("");
    }
    if (next !== "endodontics") {
      setCanalCount("");
      setWorkingLengthMm("");
      setIrrigant("");
    }
    if (next !== "surgery_extraction") {
      setExtractionComplexity("");
      setSutureMaterial("");
    }
    if (next !== "rehabilitation_implants") {
      setImplantBrand("");
      setCementType("");
    }
  }

  return (
    <div className="perio-panel">
      <div className="clinical-history-head">
        <div>
          <h3>Evolución técnica por sesión</h3>
          <p className="muted">
            {patientName} · Registro técnico privado aislado de historia administrativa.
          </p>
        </div>
        {writable && !editorOpen && (
          <button
            type="button"
            className="btn btn--primary small-button"
            onClick={() => setEditorOpen(true)}
          >
            <Plus size={16} aria-hidden="true" />
            Nueva nota técnica
          </button>
        )}
      </div>

      {moduleInactive && (
        <p className="notice" role="status">
          El módulo de Odontología está desactivado en esta cuenta. Las notas técnicas se conservan en solo lectura.
        </p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {editorOpen ? (
        <form className="clinical-editor-form dental-session-form" onSubmit={handleSubmit}>
          <fieldset className="dental-session-group">
            <legend className="dental-session-group-title">Procedimiento</legend>
            <div className="field">
              <span id={`${formId}-branch-label`}>Rama clínica</span>
              <div
                className="dental-branch-pills"
                role="group"
                aria-labelledby={`${formId}-branch-label`}
              >
                {(Object.keys(DENTAL_BRANCH_LABELS) as DentalBranch[]).map((b) => (
                  <button
                    key={b}
                    type="button"
                    className="btn small-button dental-branch-pill"
                    aria-pressed={branch === b}
                    onClick={() => handleSelectBranch(b)}
                  >
                    {DENTAL_BRANCH_LABELS[b]}
                  </button>
                ))}
              </div>
            </div>

            <div className="dental-session-row-2">
              <div className="field">
                <label htmlFor={`${formId}-teeth`}>Piezas FDI (separadas por coma)</label>
                <input
                  id={`${formId}-teeth`}
                  type="text"
                  className="tabular-nums"
                  value={teethInput}
                  onChange={(e) => setTeethInput(e.target.value)}
                  placeholder="Ej. 16, 26"
                  required
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-isolation`}>Aislamiento</label>
                <Select
                  id={`${formId}-isolation`}
                  value={isolationKind}
                  onChange={(e) => setIsolationKind(e.target.value as IsolationKind | "")}
                >
                  <option value="">Sin especificar</option>
                  {(Object.keys(ISOLATION_KIND_LABELS) as IsolationKind[]).map((iso) => (
                    <option key={iso} value={iso}>
                      {ISOLATION_KIND_LABELS[iso]}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          </fieldset>

          <fieldset className="dental-session-group">
            <legend className="dental-session-group-title">
              Anestesia y detalles · {DENTAL_BRANCH_LABELS[branch]}
            </legend>
            <div className="dental-session-row-2">
              <div className="field">
                <label htmlFor={`${formId}-drug`}>Anestésico</label>
                <input
                  id={`${formId}-drug`}
                  type="text"
                  value={anestheticDrug}
                  onChange={(e) => setAnestheticDrug(e.target.value)}
                  placeholder="Ej. Lidocaína 2%"
                />
                <QuickPresetChips
                  label="Anestésicos frecuentes"
                  options={ANESTHETIC_PRESETS}
                  value={anestheticDrug}
                  onSelect={setAnestheticDrug}
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-carpules`}>Carpules</label>
                <input
                  id={`${formId}-carpules`}
                  type="text"
                  inputMode="decimal"
                  className="tabular-nums"
                  value={carpules}
                  onChange={(e) => setCarpules(e.target.value)}
                  placeholder="Ej. 1.5"
                />
                <QuickPresetChips
                  label="Cantidad rápida de carpules"
                  options={CARPULE_PRESETS}
                  value={carpules}
                  onSelect={setCarpules}
                />
              </div>
            </div>

            {branch === "operative" && (
              <div className="dental-session-row-2">
                <div className="field">
                  <label htmlFor={`${formId}-adh`}>Sistema adhesivo</label>
                  <input
                    id={`${formId}-adh`}
                    type="text"
                    value={adhesiveSystem}
                    onChange={(e) => setAdhesiveSystem(e.target.value)}
                    placeholder="Ej. Universal"
                  />
                  <QuickPresetChips
                    label="Adhesivos frecuentes"
                    options={ADHESIVE_PRESETS}
                    value={adhesiveSystem}
                    onSelect={setAdhesiveSystem}
                  />
                </div>
                <div className="field">
                  <label htmlFor={`${formId}-shade`}>Color de resina</label>
                  <input
                    id={`${formId}-shade`}
                    type="text"
                    value={resinShade}
                    onChange={(e) => setResinShade(e.target.value)}
                    placeholder="Ej. A2"
                  />
                  <QuickPresetChips
                    label="Tonos Vita frecuentes"
                    options={RESIN_SHADE_PRESETS}
                    value={resinShade}
                    onSelect={setResinShade}
                  />
                </div>
              </div>
            )}

            {branch === "endodontics" && (
              <div className="dental-session-row-3">
                <div className="field">
                  <label htmlFor={`${formId}-canals`}>Conductos</label>
                  <input
                    id={`${formId}-canals`}
                    type="number"
                    min={1}
                    max={8}
                    className="tabular-nums"
                    value={canalCount}
                    onChange={(e) => setCanalCount(e.target.value)}
                    placeholder="Ej. 3"
                  />
                  <QuickPresetChips
                    label="Número de conductos"
                    options={CANAL_COUNT_PRESETS}
                    value={canalCount}
                    onSelect={setCanalCount}
                  />
                </div>
                <div className="field">
                  <label htmlFor={`${formId}-wl`}>Longitud de trabajo (mm)</label>
                  <input
                    id={`${formId}-wl`}
                    type="text"
                    inputMode="decimal"
                    className="tabular-nums"
                    value={workingLengthMm}
                    onChange={(e) => setWorkingLengthMm(e.target.value)}
                    placeholder="Ej. 21.5"
                  />
                </div>
                <div className="field">
                  <label htmlFor={`${formId}-irr`}>Irrigante</label>
                  <input
                    id={`${formId}-irr`}
                    type="text"
                    value={irrigant}
                    onChange={(e) => setIrrigant(e.target.value)}
                    placeholder="Ej. NaOCl 2.5%"
                  />
                  <QuickPresetChips
                    label="Irrigantes frecuentes"
                    options={IRRIGANT_PRESETS}
                    value={irrigant}
                    onSelect={setIrrigant}
                  />
                </div>
              </div>
            )}

            {branch === "surgery_extraction" && (
              <div className="dental-session-row-2">
                <div className="field">
                  <label htmlFor={`${formId}-ext`}>Complejidad</label>
                  <Select
                    id={`${formId}-ext`}
                    value={extractionComplexity}
                    onChange={(e) =>
                      setExtractionComplexity(e.target.value as ExtractionComplexity | "")
                    }
                  >
                    <option value="">Sin especificar</option>
                    {(Object.keys(EXTRACTION_COMPLEXITY_LABELS) as ExtractionComplexity[]).map(
                      (c) => (
                        <option key={c} value={c}>
                          {EXTRACTION_COMPLEXITY_LABELS[c]}
                        </option>
                      ),
                    )}
                  </Select>
                </div>
                <div className="field">
                  <label htmlFor={`${formId}-sut`}>Sutura</label>
                  <input
                    id={`${formId}-sut`}
                    type="text"
                    value={sutureMaterial}
                    onChange={(e) => setSutureMaterial(e.target.value)}
                    placeholder="Ej. Seda 3-0"
                  />
                  <QuickPresetChips
                    label="Suturas frecuentes"
                    options={SUTURE_PRESETS}
                    value={sutureMaterial}
                    onSelect={setSutureMaterial}
                  />
                </div>
              </div>
            )}

            {branch === "rehabilitation_implants" && (
              <div className="dental-session-row-2">
                <div className="field">
                  <label htmlFor={`${formId}-imp`}>Marca de implante</label>
                  <input
                    id={`${formId}-imp`}
                    type="text"
                    value={implantBrand}
                    onChange={(e) => setImplantBrand(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor={`${formId}-cem`}>Cementado</label>
                  <Select
                    id={`${formId}-cem`}
                    value={cementType}
                    onChange={(e) => setCementType(e.target.value as CementType | "")}
                  >
                    <option value="">Sin especificar</option>
                    {(Object.keys(CEMENT_TYPE_LABELS) as CementType[]).map((c) => (
                      <option key={c} value={c}>
                        {CEMENT_TYPE_LABELS[c]}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            )}
          </fieldset>

          <fieldset className="dental-session-group">
            <legend className="dental-session-group-title">Indicaciones postoperatorias</legend>
            <div className="dental-toggle-chips" role="group" aria-label="Indicaciones postoperatorias">
              <button
                type="button"
                className="btn small-button dental-toggle-chip"
                aria-pressed={postOpBite}
                onClick={() => setPostOpBite((prev) => !prev)}
              >
                {postOpBite && <Check size={14} aria-hidden="true" />}
                Cuidado de mordida
              </button>
              <button
                type="button"
                className="btn small-button dental-toggle-chip"
                aria-pressed={postOpExtraction}
                onClick={() => setPostOpExtraction((prev) => !prev)}
              >
                {postOpExtraction && <Check size={14} aria-hidden="true" />}
                Cuidados post-exodoncia
              </button>
              <button
                type="button"
                className="btn small-button dental-toggle-chip"
                aria-pressed={postOpWhiteDiet}
                onClick={() => setPostOpWhiteDiet((prev) => !prev)}
              >
                {postOpWhiteDiet && <Check size={14} aria-hidden="true" />}
                Dieta blanca
              </button>
            </div>

            <div className="field">
              <label htmlFor={`${formId}-postop`}>Notas postoperatorias (opcional)</label>
              <textarea
                id={`${formId}-postop`}
                className="dental-notes-textarea"
                rows={2}
                value={postOpNotes}
                onChange={(e) => setPostOpNotes(e.target.value)}
                placeholder="Indicaciones breves para control o egreso"
              />
            </div>
          </fieldset>

          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => setEditorOpen(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Guardando..." : "Guardar"}
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="clinical-filter" role="group" aria-label="Filtrar por rama">
            <button
              type="button"
              className="btn small-button"
              aria-pressed={branchFilter === "all"}
              onClick={() => setBranchFilter("all")}
            >
              Todas las ramas
            </button>
            {(Object.keys(DENTAL_BRANCH_LABELS) as DentalBranch[]).map((b) => (
              <button
                key={b}
                type="button"
                className="btn small-button"
                aria-pressed={branchFilter === b}
                onClick={() => setBranchFilter(b)}
              >
                {DENTAL_BRANCH_LABELS[b]}
              </button>
            ))}
          </div>

          {loading ? (
            <p className="muted">Cargando sesiones técnicas...</p>
          ) : validRows.length === 0 ? (
            <p className="muted">Sin notas técnicas registradas para este paciente.</p>
          ) : (
            <ul className="care-entries">
              {validRows.map((row) => {
                const s = visibleClinical(row);
                if (!s) return null;
                return (
                  <li key={s.sessionId}>
                    <div>
                      <strong className="tabular-nums">
                        {formatClinicalKnownDate(s.sessionAt, zone)} · {DENTAL_BRANCH_LABELS[s.branch]}
                      </strong>
                      <div className="muted tabular-nums">
                        Piezas: {s.teethFdi.join(", ")}
                        {s.anestheticDrug ? ` · Anestesia: ${s.anestheticDrug}` : ""}
                        {s.anesthesiaCarpules ? ` (${s.anesthesiaCarpules} carp.)` : ""}
                      </div>
                      {s.postOpNotes && <div className="muted">{s.postOpNotes}</div>}
                    </div>
                    <div className="group">
                      {writable && (
                        <button
                          type="button"
                          className="btn small-button"
                          onClick={() => {
                            setInvalidatingRow(row);
                            setInvalidateReason("");
                            setInvalidateError(null);
                          }}
                        >
                          Anular
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      <Modal
        open={Boolean(invalidatingRow)}
        title="Anular nota técnica dental"
        onClose={() => {
          if (!invalidating) {
            setInvalidatingRow(null);
            setInvalidateReason("");
            setInvalidateError(null);
          }
        }}
        alert
        initialFocusRef={cancelInvalidateBtnRef}
        maxWidth={500}
      >
        <p className="small muted">
          Esta acción es irreversible: la nota técnica quedará anulada por error sin borrarse del
          historial de auditoría.
        </p>
        <form className="clinical-editor-form" onSubmit={handleConfirmInvalidate} noValidate>
          {invalidateError && (
            <p className="field-error small" role="alert">
              {invalidateError}
            </p>
          )}
          <div className="field">
            <label htmlFor={`${formId}-session-inv-reason`}>
              Motivo de anulación <span aria-hidden="true">*</span>
            </label>
            <textarea
              ref={invalidateReasonRef}
              id={`${formId}-session-inv-reason`}
              name="correctionReason"
              rows={3}
              required
              aria-invalid={Boolean(invalidateError)}
              value={invalidateReason}
              onChange={(e) => {
                setInvalidateReason(e.target.value);
                setInvalidateError(null);
              }}
              placeholder="Ej. Error de captura en paciente o piezas registradas"
            />
          </div>
          <div className="dialog-actions">
            <button
              ref={cancelInvalidateBtnRef}
              type="button"
              className="btn"
              disabled={invalidating}
              onClick={() => {
                setInvalidatingRow(null);
                setInvalidateReason("");
                setInvalidateError(null);
              }}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--danger" disabled={invalidating}>
              {invalidating ? "Anulando..." : "Anular por error"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function ClinicalDentalLabPanel({
  patientId,
  patientName,
  zone,
  writable,
  moduleInactive = false,
  appointments = [],
  onChanged,
}: PanelProps) {
  const formId = useId();
  const [rows, setRows] = useState<EntityView<DentalLabOrderState>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  const [appointmentId, setAppointmentId] = useState("");
  const [laboratoryName, setLaboratoryName] = useState("");
  const [workType, setWorkType] = useState("");
  const [teethInput, setTeethInput] = useState("16");
  const [material, setMaterial] = useState("");
  const [shadeSpec, setShadeSpec] = useState("");
  const [promisedDate, setPromisedDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [invalidatingRow, setInvalidatingRow] = useState<EntityView<DentalLabOrderState> | null>(
    null,
  );
  const [invalidateReason, setInvalidateReason] = useState("");
  const [invalidateError, setInvalidateError] = useState<string | null>(null);
  const [invalidating, setInvalidating] = useState(false);
  const invalidateReasonRef = useRef<HTMLTextAreaElement>(null);
  const cancelInvalidateBtnRef = useRef<HTMLButtonElement>(null);
  const busyRef = useRef(false);
  const loadGenRef = useRef(0);
  const activePatientIdRef = useRef(patientId);
  activePatientIdRef.current = patientId;

  const visibleAppointments = useMemo(
    () =>
      appointments.filter((row) => {
        const s = row.provisional?.state ?? row.accepted?.state;
        return Boolean(s && s.status !== "cancelled");
      }),
    [appointments],
  );

  useEffect(() => {
    setRows([]);
    setEditorOpen(false);
    setError(null);
    setAppointmentId("");
    setLaboratoryName("");
    setWorkType("");
    setTeethInput("16");
    setMaterial("");
    setShadeSpec("");
    setPromisedDate("");
  }, [patientId]);

  const loadOrders = useCallback(async () => {
    const targetPatient = patientId;
    const gen = ++loadGenRef.current;
    setLoading(true);
    setError(null);
    try {
      const list = await listDentalLabOrders(targetPatient);
      if (gen !== loadGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setRows(list);
    } catch (err: unknown) {
      if (gen !== loadGenRef.current || activePatientIdRef.current !== targetPatient) return;
      setError(clinicalErrorMessage(err));
    } finally {
      if (gen === loadGenRef.current && activePatientIdRef.current === targetPatient) {
        setLoading(false);
      }
    }
  }, [patientId]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const validRows = rows.filter((r) => {
    const o = visibleClinical(r);
    return o !== null && o.recordStatus !== "entered-in-error";
  });

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current || saving) return;
    const teethFdi = parseFdiListInput(teethInput);
    if (!teethFdi || !laboratoryName.trim() || !workType.trim()) {
      setError("Complete laboratorio, trabajo y piezas FDI válidas.");
      return;
    }
    busyRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await createDentalLabOrder({
        patientId,
        encounterId: null,
        carePlanId: null,
        appointmentId: appointmentId.trim() || null,
        laboratoryName: laboratoryName.trim(),
        workType: workType.trim(),
        teethFdi,
        material: material.trim() || null,
        shadeSpec: shadeSpec.trim() || null,
        clinicalStage: "structure_try_in",
        orderStatus: "ordered",
        promisedDate: promisedDate.trim() || null,
      });
      setEditorOpen(false);
      setAppointmentId("");
      setLaboratoryName("");
      setWorkType("");
      setMaterial("");
      setShadeSpec("");
      setPromisedDate("");
      await loadOrders();
      await onChanged();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  async function handleAdvance(
    row: EntityView<DentalLabOrderState>,
    patch: { orderStatus?: LabOrderStatus; clinicalStage?: LabClinicalStage; appointmentId?: string | null },
  ) {
    if (busyRef.current) return;
    const state = visibleClinical(row);
    const base = baseOfClinical(row);
    if (!state || !base) return;
    busyRef.current = true;
    try {
      await updateDentalLabOrder(state.orderId, base, patch);
      await loadOrders();
      await onChanged();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
    }
  }

  async function handleConfirmInvalidate(event: FormEvent) {
    event.preventDefault();
    if (!invalidatingRow || busyRef.current || invalidating) return;
    const trimmedReason = invalidateReason.trim();
    if (!trimmedReason) {
      setInvalidateError("Indique el motivo de anulación para registrar la corrección.");
      invalidateReasonRef.current?.focus();
      return;
    }
    const state = visibleClinical(invalidatingRow);
    const base = baseOfClinical(invalidatingRow);
    if (!state || !base) return;
    busyRef.current = true;
    setInvalidating(true);
    setInvalidateError(null);
    try {
      await invalidateDentalLabOrder(state.orderId, base, trimmedReason);
      setInvalidatingRow(null);
      setInvalidateReason("");
      await loadOrders();
      await onChanged();
    } catch (err: unknown) {
      setInvalidateError(clinicalErrorMessage(err));
    } finally {
      busyRef.current = false;
      setInvalidating(false);
    }
  }

  return (
    <div className="perio-panel">
      <div className="clinical-history-head">
        <div>
          <h3>Laboratorio dental externo</h3>
          <p className="muted">
            {patientName} · Seguimiento de etapas protésicas, material y color.
          </p>
        </div>
        {writable && !editorOpen && (
          <button
            type="button"
            className="btn btn--primary small-button"
            onClick={() => setEditorOpen(true)}
          >
            <Plus size={16} aria-hidden="true" />
            Nueva orden de laboratorio
          </button>
        )}
      </div>

      {moduleInactive && (
        <p className="notice" role="status">
          El módulo de Odontología está desactivado en esta cuenta. Las órdenes se conservan en solo lectura.
        </p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {editorOpen ? (
        <form className="clinical-editor-form" onSubmit={handleCreate}>
          <div className="clinical-editor-grid">
            <div className="field">
              <label htmlFor={`${formId}-lab`}>Laboratorio</label>
              <input
                id={`${formId}-lab`}
                type="text"
                value={laboratoryName}
                onChange={(e) => setLaboratoryName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor={`${formId}-work`}>Trabajo solicitado</label>
              <input
                id={`${formId}-work`}
                type="text"
                value={workType}
                onChange={(e) => setWorkType(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor={`${formId}-teeth`}>Piezas FDI</label>
              <input
                id={`${formId}-teeth`}
                type="text"
                className="tabular-nums"
                value={teethInput}
                onChange={(e) => setTeethInput(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="clinical-editor-grid">
            <div className="field">
              <label htmlFor={`${formId}-mat`}>Material (opcional)</label>
              <input
                id={`${formId}-mat`}
                type="text"
                value={material}
                onChange={(e) => setMaterial(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${formId}-shade`}>Color / guía (opcional)</label>
              <input
                id={`${formId}-shade`}
                type="text"
                value={shadeSpec}
                onChange={(e) => setShadeSpec(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${formId}-promised`}>Fecha comprometida (opcional)</label>
              <DatePicker
                id={`${formId}-promised`}
                timeZone={zone}
                value={promisedDate}
                onChange={setPromisedDate}
              />
            </div>
            {visibleAppointments.length > 0 && (
              <div className="field">
                <label htmlFor={`${formId}-appt`}>Cita vinculada (opcional)</label>
                <Select
                  id={`${formId}-appt`}
                  value={appointmentId}
                  onChange={(e) => setAppointmentId(e.target.value)}
                >
                  <option value="">Sin cita asociada</option>
                  {visibleAppointments.map((row) => {
                    const s = row.provisional?.state ?? row.accepted?.state;
                    if (!s) return null;
                    return (
                      <option key={s.appointmentId} value={s.appointmentId}>
                        {formatClinicalKnownDate(s.startsAt, zone)} · {s.bookingReason || s.serviceName || "Cita"}
                      </option>
                    );
                  })}
                </Select>
              </div>
            )}
          </div>
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => setEditorOpen(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Guardando..." : "Crear orden"}
            </button>
          </div>
        </form>
      ) : loading ? (
        <p className="muted">Cargando órdenes de laboratorio...</p>
      ) : validRows.length === 0 ? (
        <p className="muted">Sin órdenes de laboratorio registradas.</p>
      ) : (
        <ul className="care-entries">
          {validRows.map((row) => {
            const o = visibleClinical(row);
            if (!o) return null;
            return (
              <li key={o.orderId}>
                <div>
                  <strong>
                    {o.workType} · {o.laboratoryName}
                  </strong>
                  <div className="muted tabular-nums">
                    Piezas: {o.teethFdi.join(", ")} · Etapa: {LAB_CLINICAL_STAGE_LABELS[o.clinicalStage]} · Estado:{" "}
                    {LAB_ORDER_STATUS_LABELS[o.orderStatus]}
                    {o.promisedDate ? ` · Entrega: ${formatClinicalKnownDate(o.promisedDate, zone)}` : ""}
                  </div>
                </div>
                <div className="group">
                  {writable && o.orderStatus !== "cemented" && o.orderStatus !== "cancelled" && (
                    <>
                      <label className="field">
                        <span className="small muted">Etapa clínica</span>
                        <Select
                          aria-label={`Etapa clínica para ${o.workType}`}
                          value={o.clinicalStage}
                          onChange={(e) =>
                            void handleAdvance(row, {
                              clinicalStage: e.target.value as LabClinicalStage,
                            })
                          }
                        >
                          {(Object.keys(LAB_CLINICAL_STAGE_LABELS) as LabClinicalStage[]).map(
                            (st) => (
                              <option key={st} value={st}>
                                {LAB_CLINICAL_STAGE_LABELS[st]}
                              </option>
                            ),
                          )}
                        </Select>
                      </label>
                      {visibleAppointments.length > 0 && (
                        <label className="field">
                          <span className="small muted">Cita vinculada</span>
                          <Select
                            aria-label={`Cita vinculada para ${o.workType}`}
                            value={o.appointmentId ?? ""}
                            onChange={(e) =>
                              void handleAdvance(row, {
                                appointmentId: e.target.value.trim() || null,
                              })
                            }
                          >
                            <option value="">Sin cita asociada</option>
                            {visibleAppointments.map((appt) => {
                              const s = appt.provisional?.state ?? appt.accepted?.state;
                              if (!s) return null;
                              return (
                                <option key={s.appointmentId} value={s.appointmentId}>
                                  {formatClinicalKnownDate(s.startsAt, zone)} · {s.bookingReason || s.serviceName || "Cita"}
                                </option>
                              );
                            })}
                          </Select>
                        </label>
                      )}
                      <button
                        type="button"
                        className="btn small-button"
                        onClick={() =>
                          handleAdvance(row, {
                            orderStatus:
                              o.orderStatus === "ordered"
                                ? "sent_to_lab"
                                : o.orderStatus === "sent_to_lab"
                                  ? "received_from_lab"
                                  : o.orderStatus === "received_from_lab"
                                    ? "try_in_completed"
                                    : "cemented",
                          })
                        }
                      >
                        Avanzar estado
                      </button>
                    </>
                  )}
                  {writable && (
                    <button
                      type="button"
                      className="btn small-button"
                      onClick={() => {
                        setInvalidatingRow(row);
                        setInvalidateReason("");
                        setInvalidateError(null);
                      }}
                    >
                      Anular
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={Boolean(invalidatingRow)}
        title="Anular orden de laboratorio dental"
        onClose={() => {
          if (!invalidating) {
            setInvalidatingRow(null);
            setInvalidateReason("");
            setInvalidateError(null);
          }
        }}
        alert
        initialFocusRef={cancelInvalidateBtnRef}
        maxWidth={500}
      >
        <p className="small muted">
          Esta acción es irreversible: la orden quedará anulada por error sin borrarse del historial
          de auditoría.
        </p>
        <form className="clinical-editor-form" onSubmit={handleConfirmInvalidate} noValidate>
          {invalidateError && (
            <p className="field-error small" role="alert">
              {invalidateError}
            </p>
          )}
          <div className="field">
            <label htmlFor={`${formId}-lab-inv-reason`}>
              Motivo de anulación <span aria-hidden="true">*</span>
            </label>
            <textarea
              ref={invalidateReasonRef}
              id={`${formId}-lab-inv-reason`}
              name="correctionReason"
              rows={3}
              required
              aria-invalid={Boolean(invalidateError)}
              value={invalidateReason}
              onChange={(e) => {
                setInvalidateReason(e.target.value);
                setInvalidateError(null);
              }}
              placeholder="Ej. Orden duplicada o asignada a paciente incorrecto"
            />
          </div>
          <div className="dialog-actions">
            <button
              ref={cancelInvalidateBtnRef}
              type="button"
              className="btn"
              disabled={invalidating}
              onClick={() => {
                setInvalidatingRow(null);
                setInvalidateReason("");
                setInvalidateError(null);
              }}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--danger" disabled={invalidating}>
              {invalidating ? "Anulando..." : "Anular por error"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

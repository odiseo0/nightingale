import { FormEvent, useCallback, useEffect, useId, useState } from "react";
import { Plus } from "@phosphor-icons/react";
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
  CEMENT_TYPE_LABELS,
  DENTAL_BRANCH_LABELS,
  EXTRACTION_COMPLEXITY_LABELS,
  ISOLATION_KIND_LABELS,
  LAB_CLINICAL_STAGE_LABELS,
  LAB_ORDER_STATUS_LABELS,
  parseFdiListInput,
} from "./specialty-helpers";

interface PanelProps {
  patientId: string;
  patientName: string;
  zone: string;
  writable: boolean;
  moduleInactive?: boolean;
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

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listDentalSessionNotes(
        patientId,
        branchFilter === "all" ? {} : { branch: branchFilter },
      );
      setRows(list);
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      setLoading(false);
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
    if (saving) return;
    const teethFdi = parseFdiListInput(teethInput);
    if (!teethFdi) {
      setError("Indique al menos una pieza FDI válida separada por coma (ej. 16, 26).");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await recordDentalSessionNote({
        patientId,
        encounterId: null,
        carePlanId: null,
        sessionAt: new Date().toISOString(),
        branch,
        teethFdi,
        anestheticDrug: anestheticDrug.trim() || null,
        anesthesiaCarpules: carpules.trim() || null,
        isolationKind: isolationKind || null,
        adhesiveSystem: adhesiveSystem.trim() || null,
        resinShade: resinShade.trim() || null,
        canalCount: canalCount.trim() ? Number(canalCount.trim()) : null,
        workingLengthMm: workingLengthMm.trim() || null,
        irrigant: irrigant.trim() || null,
        extractionComplexity: extractionComplexity || null,
        sutureMaterial: sutureMaterial.trim() || null,
        implantBrand: implantBrand.trim() || null,
        cementType: cementType || null,
        postOpBitePrecaution: postOpBite,
        postOpExtractionCare: postOpExtraction,
        postOpWhiteDiet: postOpWhiteDiet,
        postOpNotes: postOpNotes.trim() || null,
        capturedAtLocal: new Date().toISOString(),
      });
      setEditorOpen(false);
      await loadSessions();
      await onChanged();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleInvalidate(row: EntityView<DentalSessionNoteState>) {
    const state = visibleClinical(row);
    const base = baseOfClinical(row);
    if (!state || !base) return;
    try {
      await invalidateDentalSessionNote(state.sessionId, base, "Registro técnico anulado");
      await loadSessions();
      await onChanged();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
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
        <form className="clinical-editor-form" onSubmit={handleSubmit}>
          <div className="clinical-editor-grid">
            <div className="field">
              <label htmlFor={`${formId}-branch`}>Rama clínica</label>
              <select
                id={`${formId}-branch`}
                value={branch}
                onChange={(e) => setBranch(e.target.value as DentalBranch)}
              >
                {(Object.keys(DENTAL_BRANCH_LABELS) as DentalBranch[]).map((b) => (
                  <option key={b} value={b}>
                    {DENTAL_BRANCH_LABELS[b]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor={`${formId}-teeth`}>Piezas FDI (separadas por coma)</label>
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
              <label htmlFor={`${formId}-drug`}>Anestésico</label>
              <input
                id={`${formId}-drug`}
                type="text"
                value={anestheticDrug}
                onChange={(e) => setAnestheticDrug(e.target.value)}
                placeholder="Ej. Lidocaína 2%"
              />
            </div>
            <div className="field">
              <label htmlFor={`${formId}-carpules`}>Carpules</label>
              <input
                id={`${formId}-carpules`}
                type="text"
                className="tabular-nums"
                value={carpules}
                onChange={(e) => setCarpules(e.target.value)}
                placeholder="Ej. 1.5"
              />
            </div>
            <div className="field">
              <label htmlFor={`${formId}-isolation`}>Aislamiento</label>
              <select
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
              </select>
            </div>
          </div>

          {branch === "operative" && (
            <div className="clinical-editor-grid">
              <div className="field">
                <label htmlFor={`${formId}-adh`}>Sistema adhesivo</label>
                <input
                  id={`${formId}-adh`}
                  type="text"
                  value={adhesiveSystem}
                  onChange={(e) => setAdhesiveSystem(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-shade`}>Color de resina</label>
                <input
                  id={`${formId}-shade`}
                  type="text"
                  value={resinShade}
                  onChange={(e) => setResinShade(e.target.value)}
                />
              </div>
            </div>
          )}

          {branch === "endodontics" && (
            <div className="clinical-editor-grid">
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
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-wl`}>Longitud de trabajo (mm)</label>
                <input
                  id={`${formId}-wl`}
                  type="text"
                  className="tabular-nums"
                  value={workingLengthMm}
                  onChange={(e) => setWorkingLengthMm(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor={`${formId}-irr`}>Irrigante</label>
                <input
                  id={`${formId}-irr`}
                  type="text"
                  value={irrigant}
                  onChange={(e) => setIrrigant(e.target.value)}
                />
              </div>
            </div>
          )}

          {branch === "surgery_extraction" && (
            <div className="clinical-editor-grid">
              <div className="field">
                <label htmlFor={`${formId}-ext`}>Complejidad</label>
                <select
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
                </select>
              </div>
              <div className="field">
                <label htmlFor={`${formId}-sut`}>Sutura</label>
                <input
                  id={`${formId}-sut`}
                  type="text"
                  value={sutureMaterial}
                  onChange={(e) => setSutureMaterial(e.target.value)}
                />
              </div>
            </div>
          )}

          {branch === "rehabilitation_implants" && (
            <div className="clinical-editor-grid">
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
                <select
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
                </select>
              </div>
            </div>
          )}

          <div className="group" role="group" aria-label="Indicaciones postoperatorias">
            <label className="perio-check">
              <input
                type="checkbox"
                checked={postOpBite}
                onChange={(e) => setPostOpBite(e.target.checked)}
              />
              Cuidado de mordida
            </label>
            <label className="perio-check">
              <input
                type="checkbox"
                checked={postOpExtraction}
                onChange={(e) => setPostOpExtraction(e.target.checked)}
              />
              Cuidados post-exodoncia
            </label>
            <label className="perio-check">
              <input
                type="checkbox"
                checked={postOpWhiteDiet}
                onChange={(e) => setPostOpWhiteDiet(e.target.checked)}
              />
              Dieta blanca
            </label>
          </div>

          <div className="field">
            <label htmlFor={`${formId}-postop`}>Notas postoperatorias (opcional)</label>
            <textarea
              id={`${formId}-postop`}
              rows={2}
              value={postOpNotes}
              onChange={(e) => setPostOpNotes(e.target.value)}
            />
          </div>

          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => setEditorOpen(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Guardando..." : "Guardar nota técnica"}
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
                      {row.provisional && (
                        <span className="badge" data-tone="amber">
                          Guardado localmente
                        </span>
                      )}
                      {writable && (
                        <button
                          type="button"
                          className="btn small-button"
                          onClick={() => handleInvalidate(row)}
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
    </div>
  );
}

export function ClinicalDentalLabPanel({
  patientId,
  patientName,
  zone,
  writable,
  moduleInactive = false,
  onChanged,
}: PanelProps) {
  const formId = useId();
  const [rows, setRows] = useState<EntityView<DentalLabOrderState>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  const [laboratoryName, setLaboratoryName] = useState("");
  const [workType, setWorkType] = useState("");
  const [teethInput, setTeethInput] = useState("16");
  const [material, setMaterial] = useState("");
  const [shadeSpec, setShadeSpec] = useState("");
  const [promisedDate, setPromisedDate] = useState("");
  const [saving, setSaving] = useState(false);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listDentalLabOrders(patientId);
      setRows(list);
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      setLoading(false);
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
    if (saving) return;
    const teethFdi = parseFdiListInput(teethInput);
    if (!teethFdi || !laboratoryName.trim() || !workType.trim()) {
      setError("Complete laboratorio, trabajo y piezas FDI válidas.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await createDentalLabOrder({
        patientId,
        encounterId: null,
        carePlanId: null,
        appointmentId: null,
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
      setSaving(false);
    }
  }

  async function handleAdvance(
    row: EntityView<DentalLabOrderState>,
    patch: { orderStatus?: LabOrderStatus; clinicalStage?: LabClinicalStage },
  ) {
    const state = visibleClinical(row);
    const base = baseOfClinical(row);
    if (!state || !base) return;
    try {
      await updateDentalLabOrder(state.orderId, base, patch);
      await loadOrders();
      await onChanged();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    }
  }

  async function handleInvalidate(row: EntityView<DentalLabOrderState>) {
    const state = visibleClinical(row);
    const base = baseOfClinical(row);
    if (!state || !base) return;
    try {
      await invalidateDentalLabOrder(state.orderId, base, "Orden de laboratorio anulada");
      await loadOrders();
      await onChanged();
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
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
              <input
                id={`${formId}-promised`}
                type="text"
                className="tabular-nums"
                placeholder="AAAA-MM-DD"
                value={promisedDate}
                onChange={(e) => setPromisedDate(e.target.value)}
              />
            </div>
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
                  {row.provisional && (
                    <span className="badge" data-tone="amber">
                      Guardado localmente
                    </span>
                  )}
                  {writable && o.orderStatus !== "cemented" && o.orderStatus !== "cancelled" && (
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
                                : "cemented",
                        })
                      }
                    >
                      Avanzar estado
                    </button>
                  )}
                  {writable && (
                    <button
                      type="button"
                      className="btn small-button"
                      onClick={() => handleInvalidate(row)}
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
    </div>
  );
}

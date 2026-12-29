import { FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Plus } from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import {
  createDentalLabOrder,
  invalidateDentalLabOrder,
  listDentalLabOrders,
  updateDentalLabOrder,
  visibleClinical,
  type DentalLabOrderState,
  type EntityView,
  type LabClinicalStage,
  type LabOrderStatus,
} from "../../shared/api/clinical";
import {
  DentalOdontogramQuickChips,
  type DentalSessionsLabPanelProps,
} from "./ClinicalDentalSessionsPanel";
import { clinicalErrorMessage } from "./presentation";
import { baseOfClinical, formatClinicalKnownDate } from "./record-helpers";
import {
  LAB_CLINICAL_STAGE_LABELS,
  LAB_ORDER_STATUS_LABELS,
  parseFdiListInput,
  toggleFdiInListInput,
} from "./specialty-helpers";

export function ClinicalDentalLabPanel({
  patientId,
  patientName,
  zone,
  writable,
  moduleInactive = false,
  appointments = [],
  activeOdontogramTeeth = [],
  onChanged,
}: DentalSessionsLabPanelProps) {
  const formId = useId();
  const [rows, setRows] = useState<EntityView<DentalLabOrderState>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  const [appointmentId, setAppointmentId] = useState("");
  const [laboratoryName, setLaboratoryName] = useState("");
  const [workType, setWorkType] = useState("");
  const [teethInput, setTeethInput] = useState("");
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
    setFormError(null);
    setInvalidatingRow(null);
    setInvalidateReason("");
    setInvalidateError(null);
    setAppointmentId("");
    setLaboratoryName("");
    setWorkType("");
    setTeethInput("");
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
      setFormError("Complete laboratorio, trabajo y piezas FDI válidas.");
      return;
    }
    busyRef.current = true;
    setSaving(true);
    setFormError(null);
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
      setFormError(null);
      setAppointmentId("");
      setLaboratoryName("");
      setWorkType("");
      setTeethInput("");
      setMaterial("");
      setShadeSpec("");
      setPromisedDate("");
      await loadOrders();
      await onChanged();
    } catch (err: unknown) {
      setFormError(clinicalErrorMessage(err));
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
        {writable && (
          <button
            type="button"
            className="btn btn--primary small-button"
            onClick={() => {
              setFormError(null);
              setEditorOpen(true);
            }}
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

      {loading ? (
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
        open={editorOpen}
        title="Nueva orden de laboratorio dental"
        closedBy={saving ? "none" : "any"}
        onClose={() => {
          if (!saving) {
            setEditorOpen(false);
            setFormError(null);
          }
        }}
        maxWidth={640}
      >
        <form className="clinical-editor-form" onSubmit={handleCreate} noValidate>
          {formError && (
            <p className="field-error small" role="alert">
              {formError}
            </p>
          )}
          <div className="clinical-editor-grid">
            <div className="field">
              <label htmlFor={`${formId}-lab`}>Laboratorio</label>
              <input
                id={`${formId}-lab`}
                type="text"
                value={laboratoryName}
                aria-invalid={Boolean(formError && !laboratoryName.trim()) || undefined}
                onChange={(e) => {
                  setLaboratoryName(e.target.value);
                  if (formError) setFormError(null);
                }}
                required
              />
            </div>
            <div className="field">
              <label htmlFor={`${formId}-work`}>Trabajo solicitado</label>
              <input
                id={`${formId}-work`}
                type="text"
                value={workType}
                aria-invalid={Boolean(formError && !workType.trim()) || undefined}
                onChange={(e) => {
                  setWorkType(e.target.value);
                  if (formError) setFormError(null);
                }}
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
                placeholder="Ej. 16, 26"
                aria-invalid={Boolean(formError && !teethInput.trim()) || undefined}
                onChange={(e) => {
                  setTeethInput(e.target.value);
                  if (formError) setFormError(null);
                }}
                required
              />
              <DentalOdontogramQuickChips
                teethInput={teethInput}
                activeOdontogramTeeth={activeOdontogramTeeth}
                onToggle={(fdi) => {
                  setTeethInput((prev) => toggleFdiInListInput(prev, fdi));
                  if (formError) setFormError(null);
                }}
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
          <div className="form-actions">
            <button
              type="button"
              className="btn"
              disabled={saving}
              onClick={() => {
                setEditorOpen(false);
                setFormError(null);
              }}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Guardando..." : "Crear orden"}
            </button>
          </div>
        </form>
      </Modal>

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

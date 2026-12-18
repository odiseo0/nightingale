import type { FormEvent, RefObject } from "react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import {
  MEASUREMENT_DEFINITIONS,
  type CorrectionDiffItem,
  type MeasurementKind,
} from "./visit-helpers";

interface BlockerLike {
  state: string;
  reset?: () => void;
  proceed?: () => void;
}

interface ClinicalEditorModalsProps {
  editorBaseId: string;
  zone: string;
  patientName: string;
  identityLine: string;
  status: "idle" | "saving" | "saved" | "error";

  instructionModalOpen: boolean;
  instructionEditIndex: number | null;
  instructionDrugName: string;
  instructionBody: string;
  instructionError: string | null;
  setInstructionModalOpen: (open: boolean) => void;
  setInstructionDrugName: (val: string) => void;
  setInstructionBody: (val: string) => void;
  saveDraftInstruction: (event: FormEvent) => void;

  measureModalOpen: boolean;
  measureKind: MeasurementKind;
  measureValue: string;
  measureSystolic: string;
  measureDiastolic: string;
  measureLocalTime: string;
  measureError: string | null;
  setMeasureModalOpen: (open: boolean) => void;
  setMeasureKind: (kind: MeasurementKind) => void;
  setMeasureValue: (val: string) => void;
  setMeasureSystolic: (val: string) => void;
  setMeasureDiastolic: (val: string) => void;
  setMeasureLocalTime: (val: string) => void;
  setMeasureError: (err: string | null) => void;
  addDraftMeasurement: (event: FormEvent) => void;

  reviewModalOpen: boolean;
  setReviewModalOpen: (open: boolean) => void;
  correctionReason: string;
  correctionDiff: CorrectionDiffItem[];
  commitCorrection: () => Promise<void>;

  blocker: BlockerLike;
  discardCancelBtnRef: RefObject<HTMLButtonElement | null>;
}

export function ClinicalEditorModals({
  editorBaseId,
  zone,
  patientName,
  identityLine,
  status,
  instructionModalOpen,
  instructionEditIndex,
  instructionDrugName,
  instructionBody,
  instructionError,
  setInstructionModalOpen,
  setInstructionDrugName,
  setInstructionBody,
  saveDraftInstruction,
  measureModalOpen,
  measureKind,
  measureValue,
  measureSystolic,
  measureDiastolic,
  measureLocalTime,
  measureError,
  setMeasureModalOpen,
  setMeasureKind,
  setMeasureValue,
  setMeasureSystolic,
  setMeasureDiastolic,
  setMeasureLocalTime,
  setMeasureError,
  addDraftMeasurement,
  reviewModalOpen,
  setReviewModalOpen,
  correctionReason,
  correctionDiff,
  commitCorrection,
  blocker,
  discardCancelBtnRef,
}: ClinicalEditorModalsProps) {
  return (
    <>
      <Modal
        open={instructionModalOpen}
        onClose={() => setInstructionModalOpen(false)}
        title={
          instructionEditIndex !== null
            ? "Editar indicación"
            : "Añadir indicación de medicación"
        }
      >
        <form className="fields" onSubmit={saveDraftInstruction}>
          <div className="clinical-editor-visit">
            <strong>{patientName}</strong>
            {identityLine && <span className="small muted">{identityLine}</span>}
          </div>
          <label className="field">
            <span>Medicamento</span>
            <input
              type="text"
              maxLength={180}
              value={instructionDrugName}
              onChange={(e) => setInstructionDrugName(e.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>Indicación</span>
            <textarea
              rows={3}
              maxLength={1500}
              value={instructionBody}
              onChange={(e) => setInstructionBody(e.target.value)}
              required
            />
          </label>
          <p className="small muted">
            Incluye dosis, vía, frecuencia o duración según corresponda.
          </p>
          {instructionError && (
            <p className="field-error small" role="alert">
              {instructionError}
            </p>
          )}
          <div className="form-actions">
            <button
              type="button"
              className="btn"
              onClick={() => setInstructionModalOpen(false)}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary">
              {instructionEditIndex !== null ? "Guardar cambios" : "Añadir a la atención"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={measureModalOpen}
        onClose={() => setMeasureModalOpen(false)}
        title="Añadir medición"
      >
        <form className="fields" onSubmit={addDraftMeasurement}>
          <label className="field">
            <span>Tipo de medición</span>
            <Select
              value={measureKind}
              onChange={(e) => {
                setMeasureKind(e.target.value as MeasurementKind);
                setMeasureError(null);
              }}
            >
              {(Object.entries(MEASUREMENT_DEFINITIONS) as [MeasurementKind, typeof MEASUREMENT_DEFINITIONS[MeasurementKind]][]).map(
                ([k, def]) => (
                  <option key={k} value={k}>
                    {def.label}
                  </option>
                ),
              )}
            </Select>
          </label>

          {MEASUREMENT_DEFINITIONS[measureKind].paired ? (
            <>
              <div className="field-pair">
                <label className="field">
                  <span>Sistólica (mmHg)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={measureSystolic}
                    onChange={(e) => setMeasureSystolic(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>Diastólica (mmHg)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={measureDiastolic}
                    onChange={(e) => setMeasureDiastolic(e.target.value)}
                  />
                </label>
              </div>
              <p className="small muted">Registra al menos uno de los dos valores.</p>
            </>
          ) : (
            <label className="field">
              <span>Valor ({MEASUREMENT_DEFINITIONS[measureKind].displayUnit})</span>
              <input
                type="text"
                inputMode="decimal"
                value={measureValue}
                onChange={(e) => setMeasureValue(e.target.value)}
                required
              />
            </label>
          )}

          <div className="field">
            <label htmlFor={`${editorBaseId}-measure-time`}>Fecha y hora de la toma</label>
            <DatePicker
              id={`${editorBaseId}-measure-time`}
              mode="datetime"
              timeZone={zone}
              value={measureLocalTime}
              onChange={setMeasureLocalTime}
              required
            />
          </div>

          {measureError && (
            <p className="field-error small" role="alert">
              {measureError}
            </p>
          )}

          <div className="form-actions">
            <button
              type="button"
              className="btn"
              onClick={() => setMeasureModalOpen(false)}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary">
              Añadir a la atención
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={reviewModalOpen}
        onClose={() => {
          if (status !== "saving") setReviewModalOpen(false);
        }}
        title="Revisar corrección"
      >
        <div className="clinical-correction-review">
          <div className="clinical-editor-visit">
            <strong>{patientName}</strong>
            {identityLine && <span className="small muted">{identityLine}</span>}
          </div>
          <dl className="clinical-entry-fields">
            <div>
              <dt>Motivo de la corrección</dt>
              <dd>{correctionReason}</dd>
            </div>
          </dl>
          {correctionDiff.map((item) => (
            <section key={item.key}>
              <h3>{item.label}</h3>
              <dl className="clinical-change-pair">
                <div>
                  <dt>Antes</dt>
                  <dd>{item.before}</dd>
                </div>
                <div>
                  <dt>Después</dt>
                  <dd>{item.after}</dd>
                </div>
              </dl>
            </section>
          ))}
          <div className="form-actions">
            <button
              type="button"
              className="btn"
              disabled={status === "saving"}
              onClick={() => setReviewModalOpen(false)}
            >
              Volver a corregir
            </button>
            <button
              type="button"
              className="btn btn--primary"
              disabled={status === "saving"}
              onClick={() => void commitCorrection()}
            >
              {status === "saving" ? "Guardando…" : "Guardar corrección"}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={blocker.state === "blocked"}
        onClose={() => blocker.reset?.()}
        title="¿Descartar cambios?"
        alert
        initialFocusRef={discardCancelBtnRef}
      >
        <div className="fields">
          <p className="muted">Los cambios de este registro se perderán.</p>
          <div className="form-actions">
            <button
              ref={discardCancelBtnRef}
              type="button"
              className="btn"
              onClick={() => blocker.reset?.()}
            >
              Seguir editando
            </button>
            <button
              type="button"
              className="btn btn--danger"
              onClick={() => blocker.proceed?.()}
            >
              Descartar cambios
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}

import type { FormEvent } from "react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import Select from "../../components/primitives/Select";
import TimePicker from "../../components/primitives/TimePicker";

export interface RuleDraft {
  weekdays: number[];
  start: string;
  end: string;
  validFrom: string;
  validUntil: string;
}

export interface ExceptionDraft {
  date: string;
  kind: string;
  start: string;
  end: string;
}

export interface BlockDraft {
  start: string;
  end: string;
  reason: string;
  global: boolean;
}

interface Props {
  editorKind: "none" | "rule" | "exception" | "block";
  isEditingRule: boolean;
  isEditingException: boolean;
  isEditingBlock: boolean;
  ruleDraft: RuleDraft;
  exceptionDraft: ExceptionDraft;
  blockDraft: BlockDraft;
  setRuleDraft: React.Dispatch<React.SetStateAction<RuleDraft>>;
  setExceptionDraft: React.Dispatch<React.SetStateAction<ExceptionDraft>>;
  setBlockDraft: React.Dispatch<React.SetStateAction<BlockDraft>>;
  weekdayLabel: string[];
  weekdayShort: string[];
  toggleWeekday: (iso: number) => void;
  zone: string;
  dateBaseId: string;
  saving: boolean;
  formError: string | null;
  onClose: () => void;
  onSubmitRule: (event: FormEvent<HTMLFormElement>) => void;
  onSubmitException: (event: FormEvent<HTMLFormElement>) => void;
  onSubmitBlock: (event: FormEvent<HTMLFormElement>) => void;
}

export default function ScheduleEditorModals({
  editorKind,
  isEditingRule,
  isEditingException,
  isEditingBlock,
  ruleDraft,
  exceptionDraft,
  blockDraft,
  setRuleDraft,
  setExceptionDraft,
  setBlockDraft,
  weekdayLabel,
  weekdayShort,
  toggleWeekday,
  zone,
  dateBaseId,
  saving,
  formError,
  onClose,
  onSubmitRule,
  onSubmitException,
  onSubmitBlock,
}: Props) {
  return (
    <>
      <Modal
        open={editorKind === "rule"}
        title={isEditingRule ? "Editar regla semanal" : "Nueva regla semanal"}
        onClose={onClose}
        maxWidth={560}
      >
        <form className="clinical-editor-form" onSubmit={onSubmitRule}>
          {formError && (
            <div className="notice notice--danger" role="alert">
              <p>{formError}</p>
            </div>
          )}
          {isEditingRule ? (
            <div className="field settings-field-compact">
              <label htmlFor={`${dateBaseId}-rule-weekday`}>Día de la semana</label>
              <Select
                id={`${dateBaseId}-rule-weekday`}
                value={ruleDraft.weekdays[0] ?? 1}
                onChange={(e) =>
                  setRuleDraft({ ...ruleDraft, weekdays: [Number(e.target.value)] })
                }
              >
                {weekdayLabel.map((label, index) => (
                  <option key={label} value={index + 1}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
          ) : (
            <fieldset className="settings-fieldset">
              <legend className="small muted">Días de la semana (puedes elegir varios)</legend>
              <div className="settings-schedule-days">
                {weekdayShort.map((short, idx) => {
                  const iso = idx + 1;
                  const active = ruleDraft.weekdays.includes(iso);
                  return (
                    <button
                      key={short}
                      type="button"
                      className="settings-schedule-day-pill"
                      aria-pressed={active}
                      aria-label={weekdayLabel[idx]}
                      onClick={() => toggleWeekday(iso)}
                    >
                      {short}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="btn small-button"
                  onClick={() => setRuleDraft((prev) => ({ ...prev, weekdays: [1, 2, 3, 4, 5] }))}
                >
                  Lun–Vie
                </button>
                <button
                  type="button"
                  className="btn small-button"
                  onClick={() => setRuleDraft((prev) => ({ ...prev, weekdays: [6] }))}
                >
                  Sáb
                </button>
              </div>
            </fieldset>
          )}
          <div className="settings-grid-2">
            <div className="field">
              <label htmlFor={`${dateBaseId}-rule-start`}>Inicio</label>
              <TimePicker
                id={`${dateBaseId}-rule-start`}
                required
                value={ruleDraft.start}
                onChange={(val) => setRuleDraft({ ...ruleDraft, start: val })}
              />
            </div>
            <div className="field">
              <label htmlFor={`${dateBaseId}-rule-end`}>Fin</label>
              <TimePicker
                id={`${dateBaseId}-rule-end`}
                required
                allowEndOfDay
                value={ruleDraft.end}
                onChange={(val) => setRuleDraft({ ...ruleDraft, end: val })}
              />
            </div>
          </div>
          <div className="settings-grid-2">
            <div className="field">
              <label htmlFor={`${dateBaseId}-rule-from`}>Válida desde</label>
              <DatePicker
                id={`${dateBaseId}-rule-from`}
                timeZone={zone}
                value={ruleDraft.validFrom}
                onChange={(val) => setRuleDraft({ ...ruleDraft, validFrom: val })}
              />
            </div>
            <div className="field">
              <label htmlFor={`${dateBaseId}-rule-until`}>Válida hasta (opcional)</label>
              <DatePicker
                id={`${dateBaseId}-rule-until`}
                timeZone={zone}
                value={ruleDraft.validUntil}
                onChange={(val) => setRuleDraft({ ...ruleDraft, validUntil: val })}
              />
            </div>
          </div>
          <div className="dialog-actions">
            <button type="button" className="btn" disabled={saving} onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving
                ? "Guardando…"
                : isEditingRule
                  ? "Guardar cambios"
                  : ruleDraft.weekdays.length > 1
                    ? `Guardar ${ruleDraft.weekdays.length} reglas`
                    : "Guardar regla"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={editorKind === "exception"}
        title={isEditingException ? "Editar excepción" : "Nueva excepción por fecha"}
        onClose={onClose}
        maxWidth={540}
      >
        <form className="clinical-editor-form" onSubmit={onSubmitException}>
          {formError && (
            <div className="notice notice--danger" role="alert">
              <p>{formError}</p>
            </div>
          )}
          <p className="small muted">
            Una excepción cambia la atención de un día concreto: cierre total o horario de
            reemplazo.
          </p>
          <div className="settings-grid-2">
            <div className="field">
              <label htmlFor={`${dateBaseId}-exc-date`}>Fecha</label>
              <DatePicker
                id={`${dateBaseId}-exc-date`}
                timeZone={zone}
                disabled={isEditingException}
                value={exceptionDraft.date}
                onChange={(val) => setExceptionDraft({ ...exceptionDraft, date: val })}
              />
            </div>
            <div className="field">
              <label htmlFor={`${dateBaseId}-exc-kind`}>Tipo</label>
              <Select
                id={`${dateBaseId}-exc-kind`}
                value={exceptionDraft.kind}
                onChange={(e) => setExceptionDraft({ ...exceptionDraft, kind: e.target.value })}
              >
                <option value="closed">Cierre (día completo)</option>
                <option value="replacement">Horario de reemplazo</option>
              </Select>
            </div>
            {exceptionDraft.kind === "replacement" && (
              <>
                <div className="field">
                  <label htmlFor={`${dateBaseId}-exc-start`}>Inicio</label>
                  <TimePicker
                    id={`${dateBaseId}-exc-start`}
                    required
                    value={exceptionDraft.start}
                    onChange={(val) => setExceptionDraft({ ...exceptionDraft, start: val })}
                  />
                </div>
                <div className="field">
                  <label htmlFor={`${dateBaseId}-exc-end`}>Fin</label>
                  <TimePicker
                    id={`${dateBaseId}-exc-end`}
                    required
                    allowEndOfDay
                    value={exceptionDraft.end}
                    onChange={(val) => setExceptionDraft({ ...exceptionDraft, end: val })}
                  />
                </div>
              </>
            )}
          </div>
          <div className="dialog-actions">
            <button type="button" className="btn" disabled={saving} onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving
                ? "Guardando…"
                : isEditingException
                  ? "Guardar cambios"
                  : "Guardar excepción"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={editorKind === "block"}
        title={isEditingBlock ? "Editar bloqueo" : "Nuevo bloqueo"}
        onClose={onClose}
        maxWidth={560}
      >
        <form className="clinical-editor-form" onSubmit={onSubmitBlock}>
          {formError && (
            <div className="notice notice--danger" role="alert">
              <p>{formError}</p>
            </div>
          )}
          <p className="small muted">
            Un bloqueo impide reservar en un intervalo concreto. El bloqueo global solo lo gestiona
            el profesional propio; el proceso local valida el permiso.
          </p>
          <div className="settings-grid-2">
            <div className="field">
              <label htmlFor={`${dateBaseId}-block-start`}>Inicio</label>
              <DatePicker
                id={`${dateBaseId}-block-start`}
                mode="datetime"
                timeZone={zone}
                value={blockDraft.start}
                onChange={(val) => setBlockDraft({ ...blockDraft, start: val })}
              />
            </div>
            <div className="field">
              <label htmlFor={`${dateBaseId}-block-end`}>Fin</label>
              <DatePicker
                id={`${dateBaseId}-block-end`}
                mode="datetime"
                timeZone={zone}
                value={blockDraft.end}
                onChange={(val) => setBlockDraft({ ...blockDraft, end: val })}
              />
            </div>
          </div>
          <div className="field settings-field-compact">
            <label htmlFor={`${dateBaseId}-block-reason`}>Motivo</label>
            <Select
              id={`${dateBaseId}-block-reason`}
              value={blockDraft.reason}
              onChange={(e) => setBlockDraft({ ...blockDraft, reason: e.target.value })}
            >
              <option value="vacation">Vacaciones</option>
              <option value="administrative">Administrativo</option>
              <option value="unavailable">No disponible</option>
            </Select>
          </div>
          {!isEditingBlock && (
            <label className="settings-check-row" htmlFor={`${dateBaseId}-block-global`}>
              <input
                id={`${dateBaseId}-block-global`}
                type="checkbox"
                checked={blockDraft.global}
                onChange={(e) => setBlockDraft({ ...blockDraft, global: e.target.checked })}
              />
              <span>Bloqueo global (toda la cuenta, solo profesional propio)</span>
            </label>
          )}
          <div className="dialog-actions">
            <button type="button" className="btn" disabled={saving} onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Guardando…" : isEditingBlock ? "Guardar cambios" : "Guardar bloqueo"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}

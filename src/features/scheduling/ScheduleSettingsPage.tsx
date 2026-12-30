import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CircleNotch, Lock, Plus, Power } from "@phosphor-icons/react";
import DatePicker from "../../components/primitives/DatePicker";
import Modal from "../../components/primitives/Modal";
import TimePicker, { parseTimeValue } from "../../components/primitives/TimePicker";
import {
  createBlock, createException, createRule, listBlocks, listExceptions, listRules,
  setBlockStatus, setExceptionStatus, setRuleStatus,
  type BlockState, type EntityRow, type ExceptionState, type RuleState,
} from "../../shared/api/scheduling";
import { getBookingContext } from "../../shared/api/appointments";
import { getAccountView } from "../../shared/api/account";
import { civilToday, formatDateTime, mutationErrorMessage } from "../appointments/presentation";
import { fromLocalDateTimeInput } from "../clinical/visit-helpers";
import {
  subscribeAccountChanges,
  subscribeOutboxChanges,
  subscribeSyncUpdates,
} from "../../shared/api/sync-events";
import Select from "../../components/primitives/Select";
import NoActiveAccountState, { isNoActiveAccountError } from "../settings/NoActiveAccountState";

const weekdayLabel = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

const blockReasonLabel: Record<string, string> = {
  vacation: "Vacaciones",
  administrative: "Administrativo",
  unavailable: "No disponible",
};

const minutesToTime = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const timeToMinutes = (time: string): number | null => {
  const parsed = parseTimeValue(time);
  return parsed ? parsed.hour * 60 + parsed.minute : null;
};

function baseOf<T>(row: EntityRow<T>): { acceptedVersion?: number; operationId?: string } {
  return row.provisional
    ? { operationId: row.provisional.operationId }
    : { acceptedVersion: row.accepted!.version };
}

/** S12 · Horarios: reglas semanales, excepciones y bloqueos con controles
 * nativos; la conversión a minutos/instantes ocurre solo en la frontera DTO. */
export default function ScheduleSettingsPage() {
  const [rules, setRules] = useState<EntityRow<RuleState>[] | null>(null);
  const [exceptions, setExceptions] = useState<EntityRow<ExceptionState>[] | null>(null);
  const [blocks, setBlocks] = useState<EntityRow<BlockState>[] | null>(null);
  const [zone, setZone] = useState("UTC");
  const [professionals, setProfessionals] = useState<{ professionalId: string; publicName: string }[]>([]);
  const [professionalId, setProfessionalId] = useState("");
  const [accountId, setAccountId] = useState<string | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "no-session" | "error">("loading");
  const [editor, setEditor] = useState<"none" | "rule" | "exception" | "block">("none");
  const [ruleDraft, setRuleDraft] = useState({ weekday: "2", start: "09:00", end: "12:00", validFrom: "", validUntil: "" });
  const [exceptionDraft, setExceptionDraft] = useState({ date: "", kind: "closed", start: "09:00", end: "12:00" });
  const [blockDraft, setBlockDraft] = useState({ start: "", end: "", reason: "vacation", global: false });
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const savingRef = useRef(false);
  const generation = useRef(0);
  const dateBaseId = useId();

  const load = useCallback(async () => {
    const request = ++generation.current;
    try {
      const [ruleRows, exceptionRows, blockRows, context, screen] = await Promise.all([
        listRules(), listExceptions(), listBlocks(), getBookingContext(), getAccountView(),
      ]);
      if (request !== generation.current) return;
      const activeProfs = (context.professionals ?? [])
        .map((row) => row.provisional ?? row.accepted ?? null)
        .filter((p): p is NonNullable<typeof p> => p !== null && (!("status" in p) || p.status === "active"))
        .map((p) => ({ professionalId: p.professionalId, publicName: p.publicName }));
      setRules(ruleRows);
      setExceptions(exceptionRows);
      setBlocks(blockRows);
      setZone(screen.account?.timeZone ?? context.timeZone ?? "UTC");
      setProfessionals(activeProfs);
      setProfessionalId((prev) =>
        prev && activeProfs.some((p) => p.professionalId === prev)
          ? prev
          : (activeProfs[0]?.professionalId ?? ""),
      );
      setAccountId(screen.account?.accountId ?? null);
      setPhase("ready");
    } catch (error: unknown) {
      if (request === generation.current) {
        setPhase(isNoActiveAccountError(error) ? "no-session" : "error");
      }
    }
  }, []);

  useEffect(() => {
    void load();
    const onChange = () => {
      void load();
    };
    const offSync = subscribeSyncUpdates(onChange);
    const offOutbox = subscribeOutboxChanges(onChange);
    const offAccount = subscribeAccountChanges(onChange);
    return () => {
      generation.current += 1;
      offSync();
      offOutbox();
      offAccount();
    };
  }, [load]);

  function closeEditor() {
    if (saving) return;
    setFormError(null);
    setEditor("none");
  }

  async function run(work: () => Promise<unknown>, success = "Cambios guardados.") {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    try {
      await work();
      setNotice(success);
      setEditor("none");
      await load();
    } catch (error: unknown) {
      setFormError(mutationErrorMessage(error));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function submitRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!professionalId) { setFormError("No hay un profesional activo seleccionado."); return; }
    const start = timeToMinutes(ruleDraft.start);
    const end = timeToMinutes(ruleDraft.end);
    if (start === null || end === null) { setFormError("Indica una hora válida de inicio y fin."); return; }
    if (end <= start) { setFormError("La hora de fin debe ser posterior al inicio."); return; }
    const validFrom = ruleDraft.validFrom.trim() || civilToday(zone);
    if (ruleDraft.validUntil.trim() && ruleDraft.validUntil.trim() < validFrom) {
      setFormError("La fecha límite de la regla no puede ser anterior al inicio.");
      return;
    }
    void run(() => createRule({
      professionalId,
      isoWeekday: Number(ruleDraft.weekday),
      localStartMinute: start,
      localEndMinute: end,
      validFrom,
      ...(ruleDraft.validUntil ? { validUntil: ruleDraft.validUntil } : {}),
    }), "Regla guardada.");
  }

  function submitException(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!professionalId) { setFormError("No hay un profesional activo seleccionado."); return; }
    if (!exceptionDraft.date) { setFormError("Indica la fecha de la excepción."); return; }
    let exceptionStart: number | undefined;
    let exceptionEnd: number | undefined;
    if (exceptionDraft.kind === "replacement") {
      const start = timeToMinutes(exceptionDraft.start);
      const end = timeToMinutes(exceptionDraft.end);
      if (start === null || end === null) {
        setFormError("Indica una hora válida de inicio y fin para el horario de reemplazo.");
        return;
      }
      if (end <= start) {
        setFormError("La hora de fin de la excepción debe ser posterior al inicio.");
        return;
      }
      exceptionStart = start;
      exceptionEnd = end;
    }
    void run(() => createException({
      professionalId,
      localDate: exceptionDraft.date,
      kind: exceptionDraft.kind as "closed" | "replacement",
      ...(exceptionDraft.kind === "replacement" && exceptionStart !== undefined && exceptionEnd !== undefined
        ? { localStartMinute: exceptionStart, localEndMinute: exceptionEnd }
        : {}),
    }), "Excepción guardada.");
  }

  function submitBlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!professionalId) { setFormError("No hay un profesional activo seleccionado."); return; }
    if (!blockDraft.start || !blockDraft.end) { setFormError("Indica inicio y fin del bloqueo."); return; }
    const startsAtIso = fromLocalDateTimeInput(blockDraft.start, zone);
    const endsAtIso = fromLocalDateTimeInput(blockDraft.end, zone);
    if (!startsAtIso || !endsAtIso) {
      setFormError("Indica fechas y horas válidas para el bloqueo.");
      return;
    }
    if (Date.parse(endsAtIso) <= Date.parse(startsAtIso)) {
      setFormError("El fin del bloqueo debe ser posterior al inicio.");
      return;
    }
    void run(() => createBlock({
      professionalId,
      /* El contrato usa accountId ausente/null = bloqueo global; el bloqueo de
         la cuenta exige el identificador de la cuenta activa. */
      ...(blockDraft.global || !accountId
        ? { accountId: null }
        : { accountId }),
      startsAt: startsAtIso,
      endsAt: endsAtIso,
      reasonCode: blockDraft.reason as "vacation" | "administrative" | "unavailable",
    }), "Bloqueo guardado.");
  }

  if (phase === "loading") {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Cargando los horarios…</p>
      </div>
    );
  }

  if (phase === "no-session") {
    return <NoActiveAccountState />;
  }

  if (phase === "error") {
    return (
      <div className="state-block" role="alert">
        <p>No se pudo leer la agenda local.</p>
        <button type="button" className="btn" onClick={() => void load()}>Reintentar</button>
      </div>
    );
  }

  const visibleRules = (rules ?? []).filter((row) => {
    const s = row.provisional?.state ?? row.accepted?.state ?? null;
    return Boolean(s && (!professionalId || s.professionalId === professionalId));
  });
  const visibleExceptions = (exceptions ?? []).filter((row) => {
    const s = row.provisional?.state ?? row.accepted?.state ?? null;
    return Boolean(s && (!professionalId || s.professionalId === professionalId));
  });
  const visibleBlocks = (blocks ?? []).filter((row) => {
    const s = row.provisional?.state ?? row.accepted?.state ?? null;
    return Boolean(s && (!professionalId || s.professionalId === professionalId));
  });

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-heading">Horarios y bloqueos</h1>
          <p className="muted">Reglas semanales, excepciones por fecha y bloqueos de la cuenta.</p>
        </div>
        {professionals.length > 1 && (
          <div className="field settings-field-compact">
            <label htmlFor={`${dateBaseId}-professional`}>Profesional</label>
            <Select
              id={`${dateBaseId}-professional`}
              value={professionalId}
              onChange={(e) => setProfessionalId(e.target.value)}
            >
              {professionals.map((p) => (
                <option key={p.professionalId} value={p.professionalId}>
                  {p.publicName}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>

      {notice && <div className="notice" role="status" aria-live="polite"><p>{notice}</p></div>}
      {editor === "none" && formError && <div className="notice" role="alert"><p>{formError}</p></div>}

      <p className="notice">
        <Lock size={16} aria-hidden="true" />{" "}
        Los cambios de horario no mueven ni cancelan citas existentes. Si una cita quedara fuera del
        horario o dentro de un bloqueo, el cambio se rechaza y el formulario se conserva para corregirlo.
      </p>

      <div className="settings-stack">
        {/* Reglas */}
        <section className="settings-panel" aria-labelledby="reglas-titulo">
          <div className="settings-block-head">
            <div className="settings-block-head-copy">
              <h2 id="reglas-titulo">Reglas semanales</h2>
              <p>Bloques recurrentes de atención por día de la semana.</p>
            </div>
            <button
              type="button"
              className="btn btn--primary small-button"
              onClick={() => {
                setFormError(null);
                setRuleDraft({ weekday: "2", start: "09:00", end: "12:00", validFrom: civilToday(zone), validUntil: "" });
                setEditor("rule");
              }}
            >
              <Plus size={14} aria-hidden="true" />
              Nueva regla
            </button>
          </div>
          {visibleRules.length === 0 ? <p className="muted">Sin reglas semanales.</p> : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Reglas semanales">
              <table className="data-table data-table--cards">
                <thead>
                  <tr><th scope="col">Día</th><th scope="col">Horario</th><th scope="col">Vigencia</th><th scope="col">Estado</th><th scope="col">Acciones</th></tr>
                </thead>
                <tbody>
                  {visibleRules.map((row) => {
                    const rule = row.provisional?.state ?? row.accepted?.state ?? null;
                    if (!rule) return null;
                    const busy = row.provisional !== null;
                    return (
                      <tr key={rule.ruleId}>
                        <td data-label="Día">{weekdayLabel[rule.isoWeekday - 1] ?? rule.isoWeekday}</td>
                        <td className="num" data-label="Horario">{minutesToTime(rule.localStartMinute)}–{minutesToTime(rule.localEndMinute)}</td>
                        <td className="num" data-label="Vigencia">{rule.validFrom}{rule.validUntil ? ` – ${rule.validUntil}` : " en adelante"}</td>
                        <td data-label="Estado">
                          <span className="badge" data-tone={rule.status === "active" ? "green" : "neutral"}>
                            {rule.status === "active" ? "Activa" : "Inactiva"}
                          </span>
                        </td>
                        <td data-label="Acciones">
                          <button type="button" className="btn small-button" disabled={busy || saving}
                            onClick={() => void run(() => setRuleStatus({
                              ruleId: rule.ruleId, base: baseOf(row),
                              status: rule.status === "active" ? "inactive" : "active",
                            }), `Regla ${rule.status === "active" ? "desactivada" : "activada"}.`)}>
                            <Power size={14} aria-hidden="true" />
                            {rule.status === "active" ? "Desactivar" : "Activar"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Excepciones */}
        <section className="settings-panel" aria-labelledby="excepciones-titulo">
          <div className="settings-block-head">
            <div className="settings-block-head-copy">
              <h2 id="excepciones-titulo">Excepciones por fecha</h2>
              <p>Cierre completo o reemplazo de horario en un día concreto.</p>
            </div>
            <button
              type="button"
              className="btn small-button"
              onClick={() => {
                setFormError(null);
                setExceptionDraft({ date: "", kind: "closed", start: "09:00", end: "12:00" });
                setEditor("exception");
              }}
            >
              <Plus size={14} aria-hidden="true" />
              Nueva excepción
            </button>
          </div>
          {visibleExceptions.length === 0 ? <p className="muted">Sin excepciones registradas.</p> : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Excepciones por fecha">
              <table className="data-table data-table--cards">
                <thead>
                  <tr><th scope="col">Fecha</th><th scope="col">Tipo</th><th scope="col">Horario</th><th scope="col">Estado</th><th scope="col">Acciones</th></tr>
                </thead>
                <tbody>
                  {visibleExceptions.map((row) => {
                    const exception = row.provisional?.state ?? row.accepted?.state ?? null;
                    if (!exception) return null;
                    const busy = row.provisional !== null;
                    return (
                      <tr key={exception.exceptionId}>
                        <td className="num" data-label="Fecha">{exception.localDate}</td>
                        <td data-label="Tipo">{exception.kind === "closed" ? "Cierre" : "Reemplazo"}</td>
                        <td className="num" data-label="Horario">
                          {exception.kind === "closed" ? "—" : `${minutesToTime(exception.localStartMinute ?? 0)}–${minutesToTime(exception.localEndMinute ?? 0)}`}
                        </td>
                        <td data-label="Estado">
                          <span className="badge" data-tone={exception.status === "active" ? "green" : "neutral"}>
                            {exception.status === "active" ? "Activa" : "Inactiva"}
                          </span>
                        </td>
                        <td data-label="Acciones">
                          <button type="button" className="btn small-button" disabled={busy || saving}
                            onClick={() => void run(() => setExceptionStatus({
                              exceptionId: exception.exceptionId, base: baseOf(row),
                              status: exception.status === "active" ? "inactive" : "active",
                            }), `Excepción ${exception.status === "active" ? "desactivada" : "activada"}.`)}>
                            <Power size={14} aria-hidden="true" />
                            {exception.status === "active" ? "Desactivar" : "Activar"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Bloqueos */}
        <section className="settings-panel" aria-labelledby="bloqueos-titulo">
          <div className="settings-block-head">
            <div className="settings-block-head-copy">
              <h2 id="bloqueos-titulo">Bloqueos</h2>
              <p>Intervalos puntuales que impiden nuevas reservas en esta consulta o globalmente.</p>
            </div>
            <button
              type="button"
              className="btn small-button"
              onClick={() => {
                setFormError(null);
                setBlockDraft({ start: "", end: "", reason: "vacation", global: false });
                setEditor("block");
              }}
            >
              <Plus size={14} aria-hidden="true" />
              Nuevo bloqueo
            </button>
          </div>
          {visibleBlocks.length === 0 ? <p className="muted">Sin bloqueos registrados.</p> : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Bloqueos de agenda">
              <table className="data-table data-table--cards">
                <thead>
                  <tr><th scope="col">Intervalo</th><th scope="col">Ámbito</th><th scope="col">Motivo</th><th scope="col">Estado</th><th scope="col">Acciones</th></tr>
                </thead>
                <tbody>
                  {visibleBlocks.map((row) => {
                    const block = row.provisional?.state ?? row.accepted?.state ?? null;
                    if (!block) return null;
                    const busy = row.provisional !== null;
                    return (
                      <tr key={block.blockId}>
                        <td className="num" data-label="Intervalo">{formatDateTime(zone, block.startsAt)} – {formatDateTime(zone, block.endsAt)}</td>
                        <td data-label="Ámbito">{block.blockAccountId ? "Cuenta" : "Global"}</td>
                        <td data-label="Motivo">{block.reasonCode ? (blockReasonLabel[block.reasonCode] ?? block.reasonCode) : "No registrado"}</td>
                        <td data-label="Estado">
                          <span className="badge" data-tone={block.status === "active" ? "green" : "neutral"}>
                            {block.status === "active" ? "Activo" : "Inactivo"}
                          </span>
                        </td>
                        <td data-label="Acciones">
                          <button type="button" className="btn small-button" disabled={busy || saving}
                            onClick={() => void run(() => setBlockStatus({
                              blockId: block.blockId, base: baseOf(row),
                              status: block.status === "active" ? "inactive" : "active",
                            }), `Bloqueo ${block.status === "active" ? "desactivado" : "activado"}.`)}>
                            <Power size={14} aria-hidden="true" />
                            {block.status === "active" ? "Desactivar" : "Activar"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <Modal
        open={editor === "rule"}
        title="Nueva regla semanal"
        onClose={closeEditor}
        maxWidth={560}
      >
        <form className="clinical-editor-form" onSubmit={(e) => void submitRule(e)}>
          {formError && <div className="notice" role="alert"><p>{formError}</p></div>}
          <div className="settings-grid-3">
            <div className="field">
              <label htmlFor={`${dateBaseId}-rule-weekday`}>Día de la semana</label>
              <Select
                id={`${dateBaseId}-rule-weekday`}
                value={ruleDraft.weekday}
                onChange={(e) => setRuleDraft({ ...ruleDraft, weekday: e.target.value })}
              >
                {weekdayLabel.map((label, index) => (
                  <option key={label} value={index + 1}>{label}</option>
                ))}
              </Select>
            </div>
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
            <button type="button" className="btn" disabled={saving} onClick={closeEditor}>Cancelar</button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Guardando…" : "Guardar regla"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={editor === "exception"}
        title="Nueva excepción por fecha"
        onClose={closeEditor}
        maxWidth={540}
      >
        <form className="clinical-editor-form" onSubmit={(e) => void submitException(e)}>
          {formError && <div className="notice" role="alert"><p>{formError}</p></div>}
          <p className="small muted">Una excepción cambia la atención de un día concreto: cierre total o horario de reemplazo.</p>
          <div className="settings-grid-2">
            <div className="field">
              <label htmlFor={`${dateBaseId}-exc-date`}>Fecha</label>
              <DatePicker
                id={`${dateBaseId}-exc-date`}
                timeZone={zone}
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
            <button type="button" className="btn" disabled={saving} onClick={closeEditor}>Cancelar</button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Guardando…" : "Guardar excepción"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={editor === "block"}
        title="Nuevo bloqueo"
        onClose={closeEditor}
        maxWidth={560}
      >
        <form className="clinical-editor-form" onSubmit={(e) => void submitBlock(e)}>
          {formError && <div className="notice" role="alert"><p>{formError}</p></div>}
          <p className="small muted">
            Un bloqueo impide reservar en un intervalo concreto. El bloqueo global solo lo gestiona el
            profesional propio; el proceso local valida el permiso.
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
          <label className="settings-check-row" htmlFor={`${dateBaseId}-block-global`}>
            <input
              id={`${dateBaseId}-block-global`}
              type="checkbox"
              checked={blockDraft.global}
              onChange={(e) => setBlockDraft({ ...blockDraft, global: e.target.checked })}
            />
            <span>Bloqueo global (toda la cuenta, solo profesional propio)</span>
          </label>
          <div className="dialog-actions">
            <button type="button" className="btn" disabled={saving} onClick={closeEditor}>Cancelar</button>
            <button type="submit" className="btn btn--primary" disabled={saving}>
              {saving ? "Guardando…" : "Guardar bloqueo"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}

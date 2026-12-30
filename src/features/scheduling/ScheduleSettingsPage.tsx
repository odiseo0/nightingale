import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CircleNotch, Lock, PencilSimple, Plus, Power } from "@phosphor-icons/react";
import Select from "../../components/primitives/Select";
import { getAccountView } from "../../shared/api/account";
import { getBookingContext } from "../../shared/api/appointments";
import {
  createBlock,
  createException,
  createRule,
  listBlocks,
  listExceptions,
  listRules,
  setBlockStatus,
  setExceptionStatus,
  setRuleStatus,
  updateBlock,
  updateException,
  updateRule,
  type BlockState,
  type EditBase,
  type EntityRow,
  type ExceptionState,
  type RuleState,
} from "../../shared/api/scheduling";
import {
  subscribeAccountChanges,
  subscribeOutboxChanges,
  subscribeSyncUpdates,
} from "../../shared/api/sync-events";
import { civilToday, formatDateTime, mutationErrorMessage } from "../appointments/presentation";
import { fromLocalDateTimeInput, toLocalDateTimeInput } from "../clinical/visit-helpers";
import NoActiveAccountState, { isNoActiveAccountError } from "../settings/NoActiveAccountState";
import { parseTimeValue } from "../../components/primitives/TimePicker";
import ScheduleEditorModals from "./ScheduleEditorModals";

const weekdayLabel = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const weekdayShort = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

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

function baseOf<T>(row: EntityRow<T>): EditBase {
  return row.provisional
    ? { operationId: row.provisional.operationId }
    : { acceptedVersion: row.accepted!.version };
}

type EditorState =
  | { kind: "none" }
  | { kind: "rule"; editing?: { ruleId: string; base: EditBase; originalValidUntil: string | null } }
  | { kind: "exception"; editing?: { exceptionId: string; base: EditBase } }
  | { kind: "block"; editing?: { blockId: string; base: EditBase } };

/** T20/S12 · Horarios: pills multi-día, edición de reglas/excepciones/bloqueos y filtro de inactivos. */
export default function ScheduleSettingsPage() {
  const [rules, setRules] = useState<EntityRow<RuleState>[] | null>(null);
  const [exceptions, setExceptions] = useState<EntityRow<ExceptionState>[] | null>(null);
  const [blocks, setBlocks] = useState<EntityRow<BlockState>[] | null>(null);
  const [zone, setZone] = useState("UTC");
  const [professionals, setProfessionals] = useState<{ professionalId: string; publicName: string }[]>([]);
  const [professionalId, setProfessionalId] = useState("");
  const [accountId, setAccountId] = useState<string | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [phase, setPhase] = useState<"loading" | "ready" | "no-session" | "error">("loading");
  const [editor, setEditor] = useState<EditorState>({ kind: "none" });
  const [ruleDraft, setRuleDraft] = useState({
    weekdays: [1, 2, 3, 4, 5],
    start: "09:00",
    end: "12:00",
    validFrom: "",
    validUntil: "",
  });
  const [exceptionDraft, setExceptionDraft] = useState({
    date: "",
    kind: "closed",
    start: "09:00",
    end: "12:00",
  });
  const [blockDraft, setBlockDraft] = useState({
    start: "",
    end: "",
    reason: "vacation",
    global: false,
  });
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
        listRules(),
        listExceptions(),
        listBlocks(),
        getBookingContext(),
        getAccountView(),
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
    const onAccountChange = () => {
      setEditor({ kind: "none" });
      setNotice(null);
      setFormError(null);
      void load();
    };
    const offSync = subscribeSyncUpdates(onChange);
    const offOutbox = subscribeOutboxChanges(onChange);
    const offAccount = subscribeAccountChanges(onAccountChange);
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
    setEditor({ kind: "none" });
  }

  async function run(work: () => Promise<unknown>, success = "Cambios guardados.") {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    try {
      await work();
      setNotice(success);
      setEditor({ kind: "none" });
      await load();
    } catch (error: unknown) {
      setFormError(mutationErrorMessage(error));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function toggleWeekday(iso: number) {
    setRuleDraft((prev) => {
      const next = prev.weekdays.includes(iso)
        ? prev.weekdays.filter((d) => d !== iso)
        : [...prev.weekdays, iso].sort((a, b) => a - b);
      return { ...prev, weekdays: next };
    });
  }

  async function submitRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editor.kind !== "rule" || savingRef.current) return;
    if (!professionalId) {
      setFormError("No hay un profesional activo seleccionado.");
      return;
    }
    const start = timeToMinutes(ruleDraft.start);
    const end = timeToMinutes(ruleDraft.end);
    if (start === null || end === null) {
      setFormError("Indica una hora válida de inicio y fin.");
      return;
    }
    if (end <= start) {
      setFormError("La hora de fin debe ser posterior al inicio.");
      return;
    }
    const validFrom = ruleDraft.validFrom.trim() || civilToday(zone);
    const trimmedUntil = ruleDraft.validUntil.trim();
    if (trimmedUntil && trimmedUntil < validFrom) {
      setFormError("La fecha límite de la regla no puede ser anterior al inicio.");
      return;
    }
    if (ruleDraft.weekdays.length === 0) {
      setFormError("Selecciona al menos un día de la semana.");
      return;
    }

    if (editor.editing) {
      const target = editor.editing;
      const patch = {
        isoWeekday: ruleDraft.weekdays[0],
        localStartMinute: start,
        localEndMinute: end,
        validFrom,
        ...(trimmedUntil
          ? { validUntil: trimmedUntil }
          : target.originalValidUntil !== null
            ? { validUntil: null }
            : {}),
      };
      await run(
        () => updateRule({ ruleId: target.ruleId, base: target.base, patch }),
        "Regla actualizada.",
      );
      return;
    }

    const orderedDays = [...ruleDraft.weekdays].sort((a, b) => a - b);
    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    const failedDays: number[] = [];
    let createdCount = 0;
    let lastError = "";
    try {
      for (const isoWeekday of orderedDays) {
        try {
          await createRule({
            professionalId,
            isoWeekday,
            localStartMinute: start,
            localEndMinute: end,
            validFrom,
            ...(trimmedUntil ? { validUntil: trimmedUntil } : {}),
          });
          createdCount += 1;
        } catch (err: unknown) {
          failedDays.push(isoWeekday);
          lastError = mutationErrorMessage(err);
        }
      }
      if (createdCount > 0) {
        await load();
      }
      if (failedDays.length === 0) {
        setNotice(
          createdCount === 1
            ? "Regla guardada."
            : `${createdCount} reglas semanales guardadas.`,
        );
        setEditor({ kind: "none" });
      } else {
        setRuleDraft((prev) => ({ ...prev, weekdays: failedDays }));
        setFormError(
          createdCount > 0
            ? `Se guardaron ${createdCount} reglas, pero fallaron ${failedDays.map((d) => weekdayShort[d - 1]).join(", ")}: ${lastError}`
            : lastError,
        );
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function submitException(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editor.kind !== "exception") return;
    if (!professionalId) {
      setFormError("No hay un profesional activo seleccionado.");
      return;
    }
    if (!editor.editing && !exceptionDraft.date) {
      setFormError("Indica la fecha de la excepción.");
      return;
    }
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

    if (editor.editing) {
      const target = editor.editing;
      void run(
        () =>
          updateException({
            exceptionId: target.exceptionId,
            base: target.base,
            patch: {
              kind: exceptionDraft.kind as "closed" | "replacement",
              ...(exceptionDraft.kind === "replacement" &&
              exceptionStart !== undefined &&
              exceptionEnd !== undefined
                ? { localStartMinute: exceptionStart, localEndMinute: exceptionEnd }
                : {}),
            },
          }),
        "Excepción actualizada.",
      );
      return;
    }

    void run(
      () =>
        createException({
          professionalId,
          localDate: exceptionDraft.date,
          kind: exceptionDraft.kind as "closed" | "replacement",
          ...(exceptionDraft.kind === "replacement" &&
          exceptionStart !== undefined &&
          exceptionEnd !== undefined
            ? { localStartMinute: exceptionStart, localEndMinute: exceptionEnd }
            : {}),
        }),
      "Excepción guardada.",
    );
  }

  function submitBlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editor.kind !== "block") return;
    if (!professionalId) {
      setFormError("No hay un profesional activo seleccionado.");
      return;
    }
    if (!blockDraft.start || !blockDraft.end) {
      setFormError("Indica inicio y fin del bloqueo.");
      return;
    }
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

    if (editor.editing) {
      const target = editor.editing;
      void run(
        () =>
          updateBlock({
            blockId: target.blockId,
            base: target.base,
            patch: {
              startsAt: startsAtIso,
              endsAt: endsAtIso,
              reasonCode: blockDraft.reason as "vacation" | "administrative" | "unavailable",
            },
          }),
        "Bloqueo actualizado.",
      );
      return;
    }

    void run(
      () =>
        createBlock({
          professionalId,
          ...(blockDraft.global || !accountId ? { accountId: null } : { accountId }),
          startsAt: startsAtIso,
          endsAt: endsAtIso,
          reasonCode: blockDraft.reason as "vacation" | "administrative" | "unavailable",
        }),
      "Bloqueo guardado.",
    );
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
    return Boolean(
      s &&
        (!professionalId || s.professionalId === professionalId) &&
        (showInactive || s.status === "active"),
    );
  });
  const visibleExceptions = (exceptions ?? []).filter((row) => {
    const s = row.provisional?.state ?? row.accepted?.state ?? null;
    return Boolean(
      s &&
        (!professionalId || s.professionalId === professionalId) &&
        (showInactive || s.status === "active"),
    );
  });
  const visibleBlocks = (blocks ?? []).filter((row) => {
    const s = row.provisional?.state ?? row.accepted?.state ?? null;
    return Boolean(
      s &&
        (!professionalId || s.professionalId === professionalId) &&
        (showInactive || s.status === "active"),
    );
  });

  const isEditingRule = editor.kind === "rule" && Boolean(editor.editing);
  const isEditingException = editor.kind === "exception" && Boolean(editor.editing);
  const isEditingBlock = editor.kind === "block" && Boolean(editor.editing);

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-heading">Horarios y bloqueos</h1>
          <p className="muted">Reglas semanales, excepciones por fecha y bloqueos de la cuenta.</p>
        </div>
        <div className="group">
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
          <label className="settings-check-row" htmlFor={`${dateBaseId}-show-inactive`}>
            <input
              id={`${dateBaseId}-show-inactive`}
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
            />
            <span className="muted">Mostrar inactivos</span>
          </label>
        </div>
      </div>

      {notice && <div className="notice" role="status" aria-live="polite"><p>{notice}</p></div>}
      {editor.kind === "none" && formError && <div className="notice notice--danger" role="alert"><p>{formError}</p></div>}

      <p className="notice">
        <Lock size={16} aria-hidden="true" />{" "}
        Los cambios de horario no mueven ni cancelan citas existentes. Si una cita quedara fuera del
        horario o dentro de un bloqueo, el cambio se rechaza y el formulario se conserva para corregirlo.
      </p>

      <div className="settings-stack">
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
                setRuleDraft({
                  weekdays: [1, 2, 3, 4, 5],
                  start: "09:00",
                  end: "12:00",
                  validFrom: civilToday(zone),
                  validUntil: "",
                });
                setEditor({ kind: "rule" });
              }}
            >
              <Plus size={14} aria-hidden="true" />
              Nueva regla
            </button>
          </div>
          {visibleRules.length === 0 ? (
            <p className="muted">Sin reglas semanales{showInactive ? "." : " activas."}</p>
          ) : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Reglas semanales">
              <table className="data-table data-table--cards">
                <thead>
                  <tr>
                    <th scope="col">Día</th>
                    <th scope="col">Horario</th>
                    <th scope="col">Vigencia</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRules.map((row) => {
                    const rule = row.provisional?.state ?? row.accepted?.state ?? null;
                    if (!rule) return null;
                    const busy = row.provisional !== null;
                    return (
                      <tr key={rule.ruleId}>
                        <td data-label="Día">{weekdayLabel[rule.isoWeekday - 1] ?? rule.isoWeekday}</td>
                        <td className="num tabular-nums" data-label="Horario">
                          {minutesToTime(rule.localStartMinute)}–{minutesToTime(rule.localEndMinute)}
                        </td>
                        <td className="num tabular-nums" data-label="Vigencia">
                          {rule.validFrom}{rule.validUntil ? ` – ${rule.validUntil}` : " en adelante"}
                        </td>
                        <td data-label="Estado">
                          <span className="badge" data-tone={rule.status === "active" ? "green" : "neutral"}>
                            {rule.status === "active" ? "Activa" : "Inactiva"}
                          </span>
                        </td>
                        <td data-label="Acciones">
                          <div className="group">
                            <button
                              type="button"
                              className="btn small-button"
                              disabled={busy || saving}
                              onClick={() => {
                                setFormError(null);
                                setRuleDraft({
                                  weekdays: [rule.isoWeekday],
                                  start: minutesToTime(rule.localStartMinute),
                                  end: minutesToTime(rule.localEndMinute),
                                  validFrom: rule.validFrom,
                                  validUntil: rule.validUntil ?? "",
                                });
                                setEditor({
                                  kind: "rule",
                                  editing: {
                                    ruleId: rule.ruleId,
                                    base: baseOf(row),
                                    originalValidUntil: rule.validUntil,
                                  },
                                });
                              }}
                            >
                              <PencilSimple size={14} aria-hidden="true" />
                              Editar
                            </button>
                            <button
                              type="button"
                              className="btn small-button"
                              disabled={busy || saving}
                              onClick={() =>
                                void run(
                                  () =>
                                    setRuleStatus({
                                      ruleId: rule.ruleId,
                                      base: baseOf(row),
                                      status: rule.status === "active" ? "inactive" : "active",
                                    }),
                                  `Regla ${rule.status === "active" ? "desactivada" : "activada"}.`,
                                )
                              }
                            >
                              <Power size={14} aria-hidden="true" />
                              {rule.status === "active" ? "Desactivar" : "Activar"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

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
                setEditor({ kind: "exception" });
              }}
            >
              <Plus size={14} aria-hidden="true" />
              Nueva excepción
            </button>
          </div>
          {visibleExceptions.length === 0 ? (
            <p className="muted">Sin excepciones registradas{showInactive ? "." : " activas."}</p>
          ) : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Excepciones por fecha">
              <table className="data-table data-table--cards">
                <thead>
                  <tr>
                    <th scope="col">Fecha</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Horario</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleExceptions.map((row) => {
                    const exception = row.provisional?.state ?? row.accepted?.state ?? null;
                    if (!exception) return null;
                    const busy = row.provisional !== null;
                    return (
                      <tr key={exception.exceptionId}>
                        <td className="num tabular-nums" data-label="Fecha">{exception.localDate}</td>
                        <td data-label="Tipo">{exception.kind === "closed" ? "Cierre" : "Reemplazo"}</td>
                        <td className="num tabular-nums" data-label="Horario">
                          {exception.kind === "closed"
                            ? "—"
                            : `${minutesToTime(exception.localStartMinute ?? 0)}–${minutesToTime(exception.localEndMinute ?? 0)}`}
                        </td>
                        <td data-label="Estado">
                          <span className="badge" data-tone={exception.status === "active" ? "green" : "neutral"}>
                            {exception.status === "active" ? "Activa" : "Inactiva"}
                          </span>
                        </td>
                        <td data-label="Acciones">
                          <div className="group">
                            <button
                              type="button"
                              className="btn small-button"
                              disabled={busy || saving}
                              onClick={() => {
                                setFormError(null);
                                setExceptionDraft({
                                  date: exception.localDate,
                                  kind: exception.kind,
                                  start: minutesToTime(exception.localStartMinute ?? 540),
                                  end: minutesToTime(exception.localEndMinute ?? 720),
                                });
                                setEditor({
                                  kind: "exception",
                                  editing: {
                                    exceptionId: exception.exceptionId,
                                    base: baseOf(row),
                                  },
                                });
                              }}
                            >
                              <PencilSimple size={14} aria-hidden="true" />
                              Editar
                            </button>
                            <button
                              type="button"
                              className="btn small-button"
                              disabled={busy || saving}
                              onClick={() =>
                                void run(
                                  () =>
                                    setExceptionStatus({
                                      exceptionId: exception.exceptionId,
                                      base: baseOf(row),
                                      status: exception.status === "active" ? "inactive" : "active",
                                    }),
                                  `Excepción ${exception.status === "active" ? "desactivada" : "activada"}.`,
                                )
                              }
                            >
                              <Power size={14} aria-hidden="true" />
                              {exception.status === "active" ? "Desactivar" : "Activar"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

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
                setEditor({ kind: "block" });
              }}
            >
              <Plus size={14} aria-hidden="true" />
              Nuevo bloqueo
            </button>
          </div>
          {visibleBlocks.length === 0 ? (
            <p className="muted">Sin bloqueos registrados{showInactive ? "." : " activos."}</p>
          ) : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Bloqueos de agenda">
              <table className="data-table data-table--cards">
                <thead>
                  <tr>
                    <th scope="col">Intervalo</th>
                    <th scope="col">Ámbito</th>
                    <th scope="col">Motivo</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleBlocks.map((row) => {
                    const block = row.provisional?.state ?? row.accepted?.state ?? null;
                    if (!block) return null;
                    const busy = row.provisional !== null;
                    return (
                      <tr key={block.blockId}>
                        <td className="num tabular-nums" data-label="Intervalo">
                          {formatDateTime(zone, block.startsAt)} – {formatDateTime(zone, block.endsAt)}
                        </td>
                        <td data-label="Ámbito">{block.blockAccountId ? "Cuenta" : "Global"}</td>
                        <td data-label="Motivo">
                          {block.reasonCode ? (blockReasonLabel[block.reasonCode] ?? block.reasonCode) : "No registrado"}
                        </td>
                        <td data-label="Estado">
                          <span className="badge" data-tone={block.status === "active" ? "green" : "neutral"}>
                            {block.status === "active" ? "Activo" : "Inactivo"}
                          </span>
                        </td>
                        <td data-label="Acciones">
                          <div className="group">
                            <button
                              type="button"
                              className="btn small-button"
                              disabled={busy || saving}
                              onClick={() => {
                                setFormError(null);
                                setBlockDraft({
                                  start: toLocalDateTimeInput(block.startsAt, zone),
                                  end: toLocalDateTimeInput(block.endsAt, zone),
                                  reason: block.reasonCode ?? "vacation",
                                  global: block.blockAccountId === null,
                                });
                                setEditor({
                                  kind: "block",
                                  editing: {
                                    blockId: block.blockId,
                                    base: baseOf(row),
                                  },
                                });
                              }}
                            >
                              <PencilSimple size={14} aria-hidden="true" />
                              Editar
                            </button>
                            <button
                              type="button"
                              className="btn small-button"
                              disabled={busy || saving}
                              onClick={() =>
                                void run(
                                  () =>
                                    setBlockStatus({
                                      blockId: block.blockId,
                                      base: baseOf(row),
                                      status: block.status === "active" ? "inactive" : "active",
                                    }),
                                  `Bloqueo ${block.status === "active" ? "desactivado" : "activado"}.`,
                                )
                              }
                            >
                              <Power size={14} aria-hidden="true" />
                              {block.status === "active" ? "Desactivar" : "Activar"}
                            </button>
                          </div>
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

      <ScheduleEditorModals
        editorKind={editor.kind}
        isEditingRule={isEditingRule}
        isEditingException={isEditingException}
        isEditingBlock={isEditingBlock}
        ruleDraft={ruleDraft}
        exceptionDraft={exceptionDraft}
        blockDraft={blockDraft}
        setRuleDraft={setRuleDraft}
        setExceptionDraft={setExceptionDraft}
        setBlockDraft={setBlockDraft}
        weekdayLabel={weekdayLabel}
        weekdayShort={weekdayShort}
        toggleWeekday={toggleWeekday}
        zone={zone}
        dateBaseId={dateBaseId}
        saving={saving}
        formError={formError}
        onClose={closeEditor}
        onSubmitRule={(e) => void submitRule(e)}
        onSubmitException={(e) => void submitException(e)}
        onSubmitBlock={(e) => void submitBlock(e)}
      />
    </>
  );
}

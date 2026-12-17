import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useBlocker } from "react-router-dom";
import { CircleNotch } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  getAccountView, getPreferences, setPreference, updateAccountDetails, updateAccountPolicy,
  updateAccountSpecialtyModules,
  type AccountScreen, type AccountView, type HourFormat, type SpecialtyModule,
} from "../../shared/api/account";
import { toggleSpecialtyModule } from "../clinical/record-helpers";
import { setDisplayHourFormat } from "../appointments/presentation";

/** S12 · Cuenta: datos compartidos (canal remoto) y preferencias del
 * dispositivo (canal local), separados. Solo tema claro implementado. */
export default function AccountSettingsPage() {
  const [screen, setScreen] = useState<AccountScreen | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "no-session" | "error">("loading");
  const [form, setForm] = useState<Record<string, string>>({});
  const [grace, setGrace] = useState("");
  const [modules, setModules] = useState<SpecialtyModule[]>([]);
  const [showInactive, setShowInactive] = useState(false);
  const [hourFormat, setHourFormat] = useState<HourFormat>("24");
  const [saving, setSaving] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const savingRef = useRef(false);
  const savedRef = useRef(false);
  const dirtyRef = useRef(false);
  const baseId = useId();

  const load = useCallback(async (options?: { preserveForm?: boolean }) => {
    try {
      const [view, preferences] = await Promise.all([getAccountView(), getPreferences()]);
      setScreen(view);
      setShowInactive(preferences.servicesShowInactive);
      setHourFormat(preferences.hourFormat);
      setDisplayHourFormat(preferences.hourFormat);
      const account = view.account;
      if (account && !options?.preserveForm) {
        setForm({
          displayName: account.displayName,
          locationName: account.locationName,
          locationAddress: account.locationAddress,
          locationCity: account.locationCity,
          locationState: account.locationState,
        });
        setGrace(String(account.policy.noShowGraceMinutes));
        setModules(account.enabledSpecialtyModules ?? []);
      }
      if (!options?.preserveForm) {
        savedRef.current = false;
      }
      setPhase(view.account ? "ready" : "no-session");
    } catch {
      if (!options?.preserveForm) {
        setPhase("error");
      }
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const account: AccountView | null = screen?.account ?? null;
  const original = account ? {
    displayName: account.displayName,
    locationName: account.locationName,
    locationAddress: account.locationAddress,
    locationCity: account.locationCity,
    locationState: account.locationState,
  } : null;
  const originalModules = account?.enabledSpecialtyModules ?? [];
  const originalModulesSet = new Set(originalModules);
  const currentModulesSet = new Set(modules);
  const modulesDirty = account !== null
    && (currentModulesSet.size !== originalModulesSet.size
      || modules.some((item) => !originalModulesSet.has(item)));
  const dirty = (original !== null && JSON.stringify(form) !== JSON.stringify(original))
    || (account !== null && grace !== String(account.policy.noShowGraceMinutes))
    || modulesDirty;
  dirtyRef.current = dirty;
  const blocker = useBlocker(() => dirtyRef.current && !savedRef.current);

  useEffect(() => {
    if (dirty) savedRef.current = false;
  }, [dirty]);

  useEffect(() => {
    if (!dirty || savedRef.current) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  async function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!account || savingRef.current) return;
    const cleanGrace = grace.trim();
    if (!/^\d+$/.test(cleanGrace)) {
      setFormError("Los minutos de tolerancia deben ser un número entero no negativo.");
      return;
    }
    savingRef.current = true;
    setSaving("details");
    setFormError(null);
    setNotice(null);
    const messages: string[] = [];
    try {
      let currentVersion = account.version;
      const patch: Record<string, string> = {};
      for (const key of Object.keys(form)) {
        if (form[key] !== original![key as keyof typeof original]) patch[key] = form[key];
      }
      if (Object.keys(patch).length > 0) {
        const result = await updateAccountDetails({ expectedVersion: currentVersion, patch });
        const msg = resultMessage(result.status, result.refreshStatus);
        if (result.status !== "accepted") {
          setFormError(msg);
          await load({ preserveForm: true });
          return;
        }
        messages.push(msg);
        if (typeof result.entityVersion === "number") currentVersion = result.entityVersion;
      }
      const newGrace = Number(cleanGrace);
      if (newGrace !== account.policy.noShowGraceMinutes) {
        const result = await updateAccountPolicy({ expectedVersion: currentVersion, noShowGraceMinutes: newGrace });
        const msg = resultMessage(result.status, result.refreshStatus);
        if (result.status !== "accepted") {
          if (messages.length > 0) setNotice(messages.join(" "));
          setFormError(msg);
          await load({ preserveForm: true });
          return;
        }
        messages.push(msg);
        if (typeof result.entityVersion === "number") currentVersion = result.entityVersion;
      }
      if (modulesDirty) {
        const result = await updateAccountSpecialtyModules({
          expectedVersion: currentVersion,
          enabledSpecialtyModules: modules,
        });
        const msg = resultMessage(result.status, result.refreshStatus);
        if (result.status !== "accepted") {
          if (messages.length > 0) setNotice(messages.join(" "));
          setFormError(msg);
          await load({ preserveForm: true });
          return;
        }
        messages.push(msg);
      }
      setNotice(messages.length > 0 ? messages.join(" ") : "Sin cambios que guardar.");
      savedRef.current = true;
      await load();
    } catch (error: unknown) {
      if (messages.length > 0) {
        setNotice(messages.join(" "));
        await load({ preserveForm: true });
      }
      setFormError(errorMessageOf(error));
    } finally {
      savingRef.current = false;
      setSaving(null);
    }
  }

  async function toggleShowInactive(value: boolean) {
    setShowInactive(value);
    try {
      await setPreference({ key: "servicesShowInactive", value });
      setNotice("Preferencia del dispositivo guardada (no requiere conexión).");
    } catch {
      setNotice("No se pudo guardar la preferencia local.");
      setShowInactive(!value);
    }
  }

  async function changeHourFormat(value: HourFormat) {
    const previous = hourFormat;
    setHourFormat(value);
    setDisplayHourFormat(value);
    try {
      await setPreference({ key: "hourFormat", value });
      setNotice("Formato de hora guardado en este dispositivo (no requiere conexión).");
    } catch {
      setHourFormat(previous);
      setDisplayHourFormat(previous);
      setNotice("No se pudo guardar el formato de hora local.");
    }
  }

  if (phase === "loading") {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={22} aria-hidden="true" />
        <p>Cargando la configuración de la cuenta…</p>
      </div>
    );
  }

  if (phase === "no-session") {
    return (
      <div className="state-block" role="alert">
        <p>No hay una cuenta activa en este equipo.</p>
        <p className="muted">Activa una cuenta para ver y editar su configuración.</p>
      </div>
    );
  }

  if (phase === "error" || !account || !screen) {
    return (
      <div className="state-block" role="alert">
        <p>No se pudo leer la configuración local de la cuenta.</p>
        <button type="button" className="btn" onClick={() => void load()}>Reintentar</button>
      </div>
    );
  }

  const canManage = screen.canManage;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-heading">Cuenta y preferencias</h1>
          <p className="muted">
            Datos compartidos de la consulta y ajustes locales de este equipo
            {!canManage && " · solo lectura (sin permiso de gestión)"}
          </p>
        </div>
      </div>

      {notice && (
        <div className="notice" role="status" aria-live="polite">
          <p>{notice}</p>
        </div>
      )}
      {formError && (
        <div className="notice" role="alert">
          <p>{formError}</p>
          <button
            type="button"
            className="btn small-button"
            onClick={() => {
              setFormError(null);
              void load();
            }}
          >
            Recargar datos del servidor
          </button>
        </div>
      )}

      <div className="settings-stack">
        <section className="settings-panel" aria-labelledby={`${baseId}-shared-title`}>
          <div className="settings-block-head">
            <div className="settings-block-head-copy">
              <h2 id={`${baseId}-shared-title`}>Datos compartidos de la cuenta</h2>
            </div>
            <span className="badge" data-tone={canManage ? "blue" : "neutral"}>
              {canManage ? "Editable" : "Solo lectura"}
            </span>
          </div>

          <form className="settings-form" onSubmit={(event) => void saveDetails(event)}>
            <fieldset className="settings-fieldset-root" disabled={!canManage || saving !== null}>
              <fieldset className="settings-fieldset">
                <legend className="settings-fieldset-legend">Identidad de la consulta</legend>
                <div className="settings-grid-2">
                  <div className="field">
                    <label htmlFor={`${baseId}-display-name`}>Nombre de la consulta</label>
                    <input
                      id={`${baseId}-display-name`}
                      name="displayName"
                      type="text"
                      autoComplete="organization"
                      value={form.displayName ?? ""}
                      onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`${baseId}-location-name`}>Nombre del lugar</label>
                    <input
                      id={`${baseId}-location-name`}
                      name="locationName"
                      type="text"
                      value={form.locationName ?? ""}
                      onChange={(e) => setForm({ ...form, locationName: e.target.value })}
                    />
                  </div>
                </div>
              </fieldset>

              <fieldset className="settings-fieldset">
                <legend className="settings-fieldset-legend">Ubicación</legend>
                <div className="field">
                  <label htmlFor={`${baseId}-location-address`}>Dirección</label>
                  <input
                    id={`${baseId}-location-address`}
                    name="locationAddress"
                    type="text"
                    autoComplete="street-address"
                    value={form.locationAddress ?? ""}
                    onChange={(e) => setForm({ ...form, locationAddress: e.target.value })}
                  />
                </div>
                <div className="settings-grid-2">
                  <div className="field">
                    <label htmlFor={`${baseId}-location-city`}>Ciudad</label>
                    <input
                      id={`${baseId}-location-city`}
                      name="locationCity"
                      type="text"
                      autoComplete="address-level2"
                      value={form.locationCity ?? ""}
                      onChange={(e) => setForm({ ...form, locationCity: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`${baseId}-location-state`}>Estado</label>
                    <input
                      id={`${baseId}-location-state`}
                      name="locationState"
                      type="text"
                      autoComplete="address-level1"
                      value={form.locationState ?? ""}
                      onChange={(e) => setForm({ ...form, locationState: e.target.value })}
                    />
                  </div>
                </div>
              </fieldset>

              <fieldset className="settings-fieldset">
                <legend className="settings-fieldset-legend">Política de ausencias</legend>
                <div className="field settings-field-compact">
                  <label htmlFor={`${baseId}-grace-minutes`}>Margen de ausencia (minutos)</label>
                  <input
                    id={`${baseId}-grace-minutes`}
                    name="noShowGraceMinutes"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    aria-describedby={`${baseId}-grace-hint`}
                    value={grace}
                    onChange={(e) => setGrace(e.target.value)}
                  />
                  <small id={`${baseId}-grace-hint`}>
                    Tiempo de espera antes de considerar ausente una cita.
                  </small>
                </div>
              </fieldset>

              <fieldset className="specialty-modules-group" aria-describedby="specialty-modules-hint">
                <legend>Módulos clínicos de la cuenta</legend>
                <p id="specialty-modules-hint" className="muted specialty-modules-hint">
                  Activa solo los módulos que usa tu consulta. Desactivar un módulo oculta la captura activa y conserva los registros históricos en solo lectura.
                </p>
                <div className="specialty-modules-clusters">
                  {(
                    [
                      [
                        { id: "pediatrics", label: "Pediatría", parent: null, parentLabel: null },
                        { id: "neonatology", label: "Neonatología", parent: "pediatrics", parentLabel: "Pediatría" },
                        { id: "adolescent_medicine", label: "Medicina del Adolescente", parent: "pediatrics", parentLabel: "Pediatría" },
                      ],
                      [
                        { id: "dentistry", label: "Odontología", parent: null, parentLabel: null },
                        { id: "orthodontics", label: "Ortodoncia", parent: "dentistry", parentLabel: "Odontología" },
                        { id: "endodontics", label: "Endodoncia", parent: "dentistry", parentLabel: "Odontología" },
                      ],
                      [
                        { id: "pediatric_dentistry", label: "Odontopediatría · Activa Pediatría y Odontología", parent: null, parentLabel: null },
                      ],
                    ] as { id: SpecialtyModule; label: string; parent: SpecialtyModule | null; parentLabel: string | null }[][]
                  ).map((cluster, clusterIdx) => (
                    <div
                      key={clusterIdx}
                      className={`specialty-module-cluster${cluster.length === 1 ? " specialty-module-cluster--wide" : ""}`}
                    >
                      {cluster.map((item) => {
                        const parentMissing = item.parent !== null && !modules.includes(item.parent);
                        const inputId = `specialty-module-${item.id}`;
                        const depId = `specialty-module-dep-${item.id}`;
                        return (
                          <div
                            key={item.id}
                            className={`specialty-module-row${item.parent ? " specialty-module-row--child" : ""}`}
                            data-disabled={parentMissing ? "true" : undefined}
                          >
                            <input
                              id={inputId}
                              name={`specialtyModule_${item.id}`}
                              type="checkbox"
                              checked={modules.includes(item.id)}
                              disabled={parentMissing}
                              aria-describedby={parentMissing ? depId : undefined}
                              onChange={(e) => setModules((prev) => toggleSpecialtyModule(prev, item.id, e.target.checked))}
                            />
                            <label htmlFor={inputId}>{item.label}</label>
                            {parentMissing && item.parentLabel && (
                              <span id={depId} className="specialty-module-dep">
                                Requiere {item.parentLabel}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </fieldset>
            </fieldset>

            <div className="settings-form-footer">
              {!canManage ? (
                <p className="muted">Tu acceso permite solo lectura de estos datos.</p>
              ) : dirty ? (
                <p className="muted">Tienes cambios pendientes por guardar en la consulta.</p>
              ) : null}
              <button
                type="submit"
                className="btn btn--primary"
                disabled={!canManage || saving !== null || !dirty}
              >
                {saving === "details" ? "Guardando…" : "Guardar datos de cuenta"}
              </button>
            </div>
          </form>
        </section>

        <section className="settings-panel" aria-labelledby={`${baseId}-local-title`}>
          <div className="settings-block-head">
            <div className="settings-block-head-copy">
              <h2 id={`${baseId}-local-title`}>Preferencias de este dispositivo</h2>
              <p>Se guardan localmente en este equipo sin necesidad de conexión.</p>
            </div>
            <span className="badge badge--local">Local</span>
          </div>

          <label className="settings-check-row" htmlFor={`${baseId}-show-inactive`}>
            <input
              id={`${baseId}-show-inactive`}
              name="servicesShowInactive"
              type="checkbox"
              checked={showInactive}
              onChange={(event) => void toggleShowInactive(event.target.checked)}
            />
            <span>Mostrar servicios inactivos en el catálogo</span>
          </label>

          <div className="settings-grid-2">
            <div className="field">
              <label htmlFor="account-hour-format">Formato de hora en este dispositivo</label>
              <select
                id="account-hour-format"
                name="hourFormat"
                value={hourFormat}
                onChange={(event) => void changeHourFormat(event.target.value as HourFormat)}
              >
                <option value="24">24 horas</option>
                <option value="12">12 horas</option>
              </select>
            </div>

            <div className="settings-meta-box">
              <span className="settings-meta-box-label">Tema</span>
              <span className="settings-meta-box-value">Claro</span>
              <small className="muted">
                Único tema implementado. Otras opciones llegarán con la decisión de diseño correspondiente.
              </small>
            </div>
          </div>
        </section>
      </div>

      <Modal
        open={blocker.state === "blocked"}
        title="Cambios sin guardar"
        onClose={() => blocker.reset?.()}
        alert
      >
        <p className="muted">Si sales ahora, los cambios de la cuenta no se guardarán.</p>
        <div className="dialog-actions">
          <button type="button" className="btn btn--primary" onClick={() => blocker.reset?.()}>
            Seguir editando
          </button>
          <button type="button" className="btn" onClick={() => blocker.proceed?.()}>
            Descartar y salir
          </button>
        </div>
      </Modal>
    </>
  );
}

function resultMessage(
  status: "accepted" | "conflict" | "rejected" | "retryable_failure",
  refreshStatus: "requested" | "failed" | "not_requested",
): string {
  const base = status === "accepted"
    ? "Cambio aceptado."
    : status === "conflict"
      ? "La cuenta cambió desde otro acceso; vuelve a cargar e inténtalo de nuevo."
      : status === "rejected"
        ? "Cambio no aceptado; revisa el permiso de tu acceso."
        : "Fallo temporal al enviar; el cambio no se guardó. Inténtalo de nuevo.";
  const refresh = refreshStatus === "failed"
    ? " La vista no se actualizó; los datos locales se conservan y no se presentan como actualizados."
    : "";
  return base + refresh;
}

function errorMessageOf(error: unknown): string {
  const code = typeof error === "object" && error !== null && "code" in error
    ? String((error as { code: string }).code)
    : "TEMPORARY_FAILURE";
  if (code === "VERSION_CONFLICT") return "La base local cambió; vuelve a cargar e inténtalo de nuevo.";
  if (code === "PERMISSION_DENIED" || code === "AUTHENTICATION_REQUIRED") {
    return "Tu acceso no permite esta acción; inicia sesión con una cuenta autorizada.";
  }
  return `No se pudo completar la acción (${code}). Inténtalo de nuevo.`;
}

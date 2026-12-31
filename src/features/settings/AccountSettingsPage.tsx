import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useBlocker, useLocation } from "react-router-dom";
import { CircleNotch, SlidersHorizontal } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import { useOptionalSessionAccess } from "../../app/SessionAccessContext";
import {
  getAccountView, getPreferences, setPreference, updateAccountDetails, updateAccountPolicy,
  updateAccountSpecialtyModules, updateProfessionalProfile,
  type AccountScreen, type AccountView, type HourFormat, type ProfessionalProfileView,
  type SpecialtyModule,
} from "../../shared/api/account";
import { SPECIALTY_CLUSTERS, toggleSpecialtyModule } from "../clinical/record-helpers";
import { setDisplayHourFormat } from "../appointments/presentation";
import { syncNow } from "../../shared/api/identity";
import {
  subscribeAccountChanges,
  subscribeSyncUpdates,
} from "../../shared/api/sync-events";
import { showToast } from "../../shared/ui/toast";
import Select from "../../components/primitives/Select";
import {
  getVoiceStatus,
  subscribeVoiceDownloadProgress,
  type VoiceStatusView,
} from "../../shared/api/voice";
import VoiceSetupModal from "../voice/VoiceSetupModal";
import AccountCommunicationsSection from "./AccountCommunicationsSection";
import NoActiveAccountState, { isNoActiveAccountError } from "./NoActiveAccountState";

/** S12 · Cuenta: datos compartidos (canal remoto) y preferencias del
 * dispositivo (canal local), separados. Solo tema claro implementado. */
export default function AccountSettingsPage() {
  const session = useOptionalSessionAccess();
  const location = useLocation();
  const [screen, setScreen] = useState<AccountScreen | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "syncing" | "no-session" | "error">("loading");
  const [form, setForm] = useState<Record<string, string>>({});
  const [grace, setGrace] = useState("");
  const [modules, setModules] = useState<SpecialtyModule[]>([]);
  const [profForm, setProfForm] = useState({
    publicName: "",
    licenseMpps: "",
    medicalBoardNumber: "",
    specialtyTitle: "",
    professionalSubtitle: "",
  });
  const [hourFormat, setHourFormat] = useState<HourFormat>("24");
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatusView | null>(null);
  const [voiceSetupOpen, setVoiceSetupOpen] = useState(false);
  const [commDirty, setCommDirty] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const savingRef = useRef(false);
  const savedRef = useRef(false);
  const dirtyRef = useRef(false);
  const generationRef = useRef(0);
  const accountDirtyRef = useRef(false);
  const profDirtyRef = useRef(false);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const baseId = useId();

  useEffect(() => {
    let active = true;
    const refreshVoice = () => {
      void getVoiceStatus()
        .then((view) => {
          if (active) setVoiceStatus(view);
        })
        .catch(() => {});
    };
    refreshVoice();
    const unsub = subscribeVoiceDownloadProgress((evt) => {
      if (active && evt.phase === "ready") {
        refreshVoice();
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const load = useCallback(async (options?: { preserveAccountForm?: boolean; preserveProfForm?: boolean }) => {
    const request = ++generationRef.current;
    try {
      const [view, preferences] = await Promise.all([getAccountView(), getPreferences()]);
      if (request !== generationRef.current) return;
      setScreen(view);
      setHourFormat(preferences.hourFormat);
      setDisplayHourFormat(preferences.hourFormat);
      const account = view.account;
      if (account && !options?.preserveAccountForm) {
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
      if (view.professional && !options?.preserveProfForm) {
        setProfForm({
          publicName: view.professional.publicName ?? "",
          licenseMpps: view.professional.licenseMpps ?? "",
          medicalBoardNumber: view.professional.medicalBoardNumber ?? "",
          specialtyTitle: view.professional.specialtyTitle ?? "",
          professionalSubtitle: view.professional.professionalSubtitle ?? "",
        });
      }
      if (!options?.preserveAccountForm && !options?.preserveProfForm) {
        savedRef.current = false;
      }
      setPhase(view.account ? "ready" : "syncing");
    } catch (error: unknown) {
      if (request !== generationRef.current) return;
      if (!options?.preserveAccountForm && !options?.preserveProfForm) {
        setPhase(isNoActiveAccountError(error) ? "no-session" : "error");
      }
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      generationRef.current += 1;
    };
  }, [load]);

  useEffect(() => {
    const offSync = subscribeSyncUpdates(() => {
      if (phaseRef.current === "syncing") {
        void load();
      } else if (phaseRef.current === "ready") {
        void load({
          preserveAccountForm: accountDirtyRef.current,
          preserveProfForm: profDirtyRef.current,
        });
      }
    });
    const offAccount = subscribeAccountChanges(() => {
      savedRef.current = false;
      void load();
    });
    return () => {
      offSync();
      offAccount();
    };
  }, [load]);

  const account: AccountView | null = screen?.account ?? null;
  const professional: ProfessionalProfileView | null = screen?.professional ?? null;
  const original = account ? {
    displayName: account.displayName,
    locationName: account.locationName,
    locationAddress: account.locationAddress,
    locationCity: account.locationCity,
    locationState: account.locationState,
  } : null;
  const originalProf = professional ? {
    publicName: professional.publicName ?? "",
    licenseMpps: professional.licenseMpps ?? "",
    medicalBoardNumber: professional.medicalBoardNumber ?? "",
    specialtyTitle: professional.specialtyTitle ?? "",
    professionalSubtitle: professional.professionalSubtitle ?? "",
  } : null;
  const trimProf = (v: typeof profForm) => ({
    publicName: v.publicName.trim(),
    licenseMpps: v.licenseMpps.trim(),
    medicalBoardNumber: v.medicalBoardNumber.trim(),
    specialtyTitle: v.specialtyTitle.trim(),
    professionalSubtitle: v.professionalSubtitle.trim(),
  });
  const profDirty = originalProf !== null && JSON.stringify(trimProf(profForm)) !== JSON.stringify(trimProf(originalProf));
  const originalModules = account?.enabledSpecialtyModules ?? [];
  const originalModulesSet = new Set(originalModules);
  const currentModulesSet = new Set(modules);
  const modulesDirty = account !== null
    && (currentModulesSet.size !== originalModulesSet.size
      || modules.some((item) => !originalModulesSet.has(item)));
  const accountDirty = (original !== null && JSON.stringify(form) !== JSON.stringify(original))
    || (account !== null && grace !== String(account.policy.noShowGraceMinutes))
    || modulesDirty;
  const dirty = accountDirty || profDirty || commDirty;
  accountDirtyRef.current = accountDirty;
  profDirtyRef.current = profDirty;
  dirtyRef.current = dirty;
  const blocker = useBlocker(() => dirtyRef.current && !savedRef.current);

  useEffect(() => {
    if (dirty) savedRef.current = false;
  }, [dirty]);

  useEffect(() => {
    if (phase === "ready" && location.hash === "#comunicaciones") {
      document.getElementById("comunicaciones")?.scrollIntoView({ block: "start" });
    }
  }, [phase, location.hash]);

  useEffect(() => {
    if (!dirty || savedRef.current) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  async function handleNonAccepted(status: "conflict" | "rejected" | "retryable_failure") {
    if (status === "conflict") {
      await syncNow().catch(() => null);
      await load({ preserveAccountForm: true, preserveProfForm: profDirty });
      showToast(
        "Los datos de la cuenta cambiaron en el servidor. Ya actualizamos la versión más reciente; revisa tus cambios y vuelve a guardar.",
        { tone: "error", durationMs: 6500 },
      );
      return;
    }
    showToast(resultErrorMessage(status), { tone: "error", durationMs: 6500 });
    await load({ preserveAccountForm: true, preserveProfForm: profDirty });
  }

  async function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!account || savingRef.current) return;
    const cleanGrace = grace.trim();
    if (!/^\d+$/.test(cleanGrace)) {
      showToast("Los minutos de tolerancia deben ser un número entero mayor o igual a 0.", {
        tone: "error",
        durationMs: 6500,
      });
      return;
    }
    savingRef.current = true;
    setSaving("details");
    let updatedCount = 0;
    let refreshFailed = false;
    try {
      let currentVersion = account.version;
      const patch: Record<string, string> = {};
      for (const key of Object.keys(form)) {
        if (form[key] !== original![key as keyof typeof original]) patch[key] = form[key];
      }
      if (Object.keys(patch).length > 0) {
        const result = await updateAccountDetails({ expectedVersion: currentVersion, patch });
        if (result.status !== "accepted") {
          await handleNonAccepted(result.status);
          return;
        }
        updatedCount += 1;
        if (result.refreshStatus === "failed") refreshFailed = true;
        if (typeof result.entityVersion === "number") currentVersion = result.entityVersion;
      }
      const newGrace = Number(cleanGrace);
      if (newGrace !== account.policy.noShowGraceMinutes) {
        const result = await updateAccountPolicy({ expectedVersion: currentVersion, noShowGraceMinutes: newGrace });
        if (result.status !== "accepted") {
          await handleNonAccepted(result.status);
          return;
        }
        updatedCount += 1;
        if (result.refreshStatus === "failed") refreshFailed = true;
        if (typeof result.entityVersion === "number") currentVersion = result.entityVersion;
      }
      if (modulesDirty) {
        const result = await updateAccountSpecialtyModules({
          expectedVersion: currentVersion,
          enabledSpecialtyModules: modules,
        });
        if (result.status !== "accepted") {
          await handleNonAccepted(result.status);
          return;
        }
        updatedCount += 1;
        if (result.refreshStatus === "failed") refreshFailed = true;
      }
      if (updatedCount === 0) {
        showToast("Sin cambios que guardar.", { tone: "info" });
      } else if (refreshFailed) {
        showToast(
          "Cambios guardados en el servidor, pero no se pudo actualizar la vista local. Revisa la conexión antes de volver a guardar.",
          { tone: "error", durationMs: 6500 },
        );
      } else {
        showToast("Datos de la cuenta actualizados.", { tone: "success" });
      }
      savedRef.current = !profDirty && !commDirty;
      await load({ preserveProfForm: profDirty });
    } catch (error: unknown) {
      const code = errorCodeOf(error);
      if (code === "VERSION_CONFLICT") {
        await syncNow().catch(() => null);
        await load({ preserveAccountForm: true, preserveProfForm: profDirty });
      } else if (updatedCount > 0) {
        await load({ preserveAccountForm: true, preserveProfForm: profDirty });
      }
      showToast(errorMessageOf(error), { tone: "error", durationMs: 6500 });
    } finally {
      savingRef.current = false;
      setSaving(null);
    }
  }

  async function saveProfessionalProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!professional || savingRef.current) return;
    const cleanPublicName = profForm.publicName.trim();
    if (!cleanPublicName) {
      showToast("Indica el nombre público del profesional.", { tone: "error" });
      return;
    }
    savingRef.current = true;
    setSaving("professional");
    try {
      await updateProfessionalProfile({
        professionalId: professional.professionalId,
        expectedVersion: professional.version,
        publicName: cleanPublicName,
        licenseMpps: profForm.licenseMpps.trim() || null,
        medicalBoardNumber: profForm.medicalBoardNumber.trim() || null,
        specialtyTitle: profForm.specialtyTitle.trim() || null,
        professionalSubtitle: profForm.professionalSubtitle.trim() || null,
      });
      savedRef.current = !accountDirty && !commDirty;
      showToast("Cambios guardados", { tone: "success" });
      await load({ preserveAccountForm: accountDirty });
    } catch (error: unknown) {
      const code = errorCodeOf(error);
      if (code === "NO_CHANGES") {
        setProfForm(trimProf(profForm));
        savedRef.current = !accountDirty && !commDirty;
        showToast(professionalErrorMessage(error), { tone: "info" });
        return;
      }
      if (code === "VERSION_CONFLICT") {
        await syncNow().catch(() => null);
        await load({ preserveAccountForm: accountDirty, preserveProfForm: true });
      }
      showToast(professionalErrorMessage(error), { tone: "error", durationMs: 6500 });
    } finally {
      savingRef.current = false;
      setSaving(null);
    }
  }

  async function changeHourFormat(value: HourFormat) {
    const previous = hourFormat;
    setHourFormat(value);
    setDisplayHourFormat(value);
    try {
      await setPreference({ key: "hourFormat", value });
      setScreen((prev) =>
        prev ? { ...prev, preferences: { ...prev.preferences, hourFormat: value } } : prev,
      );
      session?.updatePreferences((prev) => ({ ...prev, hourFormat: value }));
      showToast("Formato de hora actualizado.", { tone: "success" });
    } catch {
      setHourFormat(previous);
      setDisplayHourFormat(previous);
      showToast("No se pudo guardar el formato de hora local.", { tone: "error" });
    }
  }

  if (phase === "loading") {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Cargando la configuración de la cuenta…</p>
      </div>
    );
  }

  if (phase === "syncing") {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Sincronizando los datos iniciales de la consulta…</p>
        <button
          type="button"
          className="btn"
          disabled={saving !== null}
          onClick={() => {
            setSaving("sync");
            void syncNow().catch(() => null).finally(() => {
              setSaving(null);
              void load();
            });
          }}
        >
          Sincronizar ahora
        </button>
      </div>
    );
  }

  if (phase === "no-session") {
    return <NoActiveAccountState />;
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
                  Medicina General es el flujo base cuando no hay especialidades marcadas. Activa solo los módulos adicionales que usa tu consulta; desactivar un módulo conserva sus registros previos en solo lectura.
                </p>
                <div className="specialty-modules-clusters">
                  <div className="specialty-module-cluster specialty-module-cluster--wide">
                    <div className="specialty-module-row">
                      <input
                        id="specialty-module-general"
                        name="specialtyModule_general"
                        type="checkbox"
                        checked={modules.length === 0}
                        aria-describedby="specialty-module-desc-general"
                        onChange={(e) => {
                          if (e.target.checked) {
                            setModules([]);
                          } else {
                            showToast(
                              "Medicina General es el flujo base cuando no hay especialidades activas. Marca una especialidad debajo si deseas cambiar.",
                              { tone: "info" },
                            );
                          }
                        }}
                      />
                      <label htmlFor="specialty-module-general">Medicina General (consulta base)</label>
                      <span id="specialty-module-desc-general" className="specialty-module-dep">
                        {modules.length === 0
                          ? "Base activa · Consulta unificada, CIE-10, examen físico adulto y documentos (para cambiar, activa una especialidad debajo)."
                          : "Márcalo para volver a Medicina General (desactiva las especialidades; tus registros previos se conservan en solo lectura)."}
                      </span>
                    </div>
                  </div>
                  {SPECIALTY_CLUSTERS.map((cluster, clusterIdx) => (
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
              ) : accountDirty ? (
                <p className="muted">Tienes cambios pendientes por guardar en la consulta.</p>
              ) : null}
              <div className="group">
                {canManage && accountDirty && (
                  <button
                    type="button"
                    className="btn"
                    disabled={saving !== null}
                    onClick={() => {
                      if (original) setForm(original);
                      setGrace(String(account.policy.noShowGraceMinutes));
                      setModules(account.enabledSpecialtyModules ?? []);
                    }}
                  >
                    Descartar
                  </button>
                )}
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={!canManage || saving !== null || !accountDirty}
                >
                  {saving === "details" ? "Guardando…" : "Guardar datos de cuenta"}
                </button>
              </div>
            </div>
          </form>
        </section>

        {professional && (
          <section className="settings-panel" aria-labelledby={`${baseId}-prof-title`}>
            <div className="settings-block-head">
              <div className="settings-block-head-copy">
                <h2 id={`${baseId}-prof-title`}>Perfil profesional y credenciales</h2>
                <p>Se muestran en historias clínicas imprimibles, récipes, reposos, constancias y referencias.</p>
              </div>
              <span className="badge" data-tone={canManage ? "blue" : "neutral"}>
                {canManage ? "Editable" : "Solo lectura"}
              </span>
            </div>

            <form className="settings-form" onSubmit={(event) => void saveProfessionalProfile(event)}>
              <fieldset className="settings-fieldset-root" disabled={!canManage || saving !== null}>
                <div className="settings-grid-2">
                  <div className="field">
                    <label htmlFor={`${baseId}-prof-name`}>Nombre público</label>
                    <input
                      id={`${baseId}-prof-name`}
                      type="text"
                      required
                      maxLength={200}
                      value={profForm.publicName}
                      onChange={(e) => setProfForm({ ...profForm, publicName: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`${baseId}-prof-specialty`}>Título / especialidad</label>
                    <input
                      id={`${baseId}-prof-specialty`}
                      type="text"
                      maxLength={160}
                      placeholder="Ej. Médico Cirujano · Medicina General"
                      value={profForm.specialtyTitle}
                      onChange={(e) => setProfForm({ ...profForm, specialtyTitle: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`${baseId}-prof-mpps`}>Registro MPPS</label>
                    <input
                      id={`${baseId}-prof-mpps`}
                      type="text"
                      className="tabular"
                      maxLength={80}
                      value={profForm.licenseMpps}
                      onChange={(e) => setProfForm({ ...profForm, licenseMpps: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`${baseId}-prof-cm`}>Colegio de Médicos (CM)</label>
                    <input
                      id={`${baseId}-prof-cm`}
                      type="text"
                      className="tabular"
                      maxLength={80}
                      value={profForm.medicalBoardNumber}
                      onChange={(e) => setProfForm({ ...profForm, medicalBoardNumber: e.target.value })}
                    />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor={`${baseId}-prof-subtitle`}>Subtítulo profesional (opcional)</label>
                  <input
                    id={`${baseId}-prof-subtitle`}
                    type="text"
                    maxLength={200}
                    placeholder="Ej. Universidad Central de Venezuela"
                    value={profForm.professionalSubtitle}
                    onChange={(e) => setProfForm({ ...profForm, professionalSubtitle: e.target.value })}
                  />
                </div>
              </fieldset>

              <div className="settings-form-footer">
                {profDirty ? (
                  <p className="muted">Tienes cambios pendientes en tus credenciales.</p>
                ) : null}
                <div className="group">
                  {canManage && profDirty && (
                    <button
                      type="button"
                      className="btn"
                      disabled={saving !== null}
                      onClick={() => {
                        if (originalProf) setProfForm(originalProf);
                      }}
                    >
                      Descartar
                    </button>
                  )}
                  <button
                    type="submit"
                    className="btn btn--primary"
                    disabled={!canManage || saving !== null || !profDirty}
                  >
                    {saving === "professional" ? "Guardando…" : "Guardar perfil profesional"}
                  </button>
                </div>
              </div>
            </form>
          </section>
        )}

        <AccountCommunicationsSection
          account={account}
          canManage={canManage}
          onRefresh={() =>
            load({ preserveAccountForm: accountDirty, preserveProfForm: profDirty })
          }
          onDirtyChange={setCommDirty}
        />

        <section className="settings-panel" aria-labelledby={`${baseId}-local-title`}>
          <div className="settings-block-head">
            <div className="settings-block-head-copy">
              <h2 id={`${baseId}-local-title`}>Preferencias de este dispositivo</h2>
              <p>Se guardan localmente en este equipo sin necesidad de conexión.</p>
            </div>
            <span className="badge badge--local">Local</span>
          </div>

          <div className="field settings-field-compact">
            <label htmlFor="account-hour-format">Formato de hora en este dispositivo</label>
            <Select
              id="account-hour-format"
              name="hourFormat"
              value={hourFormat}
              onChange={(event) => void changeHourFormat(event.target.value as HourFormat)}
            >
              <option value="24">24 horas</option>
              <option value="12">12 horas</option>
            </Select>
          </div>

          <div className="voice-engine-section">
            <div className="voice-model-card__head">
              <div>
                <h3 className="voice-engine-section__title">Voz local offline</h3>
                <p className="small muted">
                  {voiceStatus?.ready
                    ? `Motor activo: ${
                        voiceStatus.models.find((m) => m.active)?.label ??
                        (voiceStatus.activeEngine === "tiny_asr"
                          ? "TinyASR Español (en RAM)"
                          : "whisper.cpp")
                      }`
                    : "Configura TinyASR Español (de fábrica / ~33 MB) o whisper.cpp como alternativa opcional."}
                </p>
              </div>
              <button
                type="button"
                className="btn btn--subtle small-button"
                onClick={() => setVoiceSetupOpen(true)}
              >
                <SlidersHorizontal size={14} aria-hidden="true" />
                Configurar voz local
              </button>
            </div>
          </div>
        </section>
      </div>

      {voiceSetupOpen && (
        <VoiceSetupModal
          open
          onClose={() => {
            setVoiceSetupOpen(false);
            void getVoiceStatus()
              .then((view) => setVoiceStatus(view))
              .catch(() => {});
          }}
          onReady={(updated) => {
            setVoiceStatus(updated);
            setVoiceSetupOpen(false);
            showToast("Motor de voz local listo.", { tone: "success" });
          }}
        />
      )}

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

function errorCodeOf(error: unknown): string {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as { code: string }).code)
    : "TEMPORARY_FAILURE";
}

function resultErrorMessage(status: "rejected" | "retryable_failure"): string {
  if (status === "rejected") {
    return "Cambio no aceptado por el servidor; revisa el permiso de tu acceso.";
  }
  return "No se pudo completar el guardado en el servidor por un fallo temporal. Inténtalo de nuevo.";
}

function errorMessageOf(error: unknown): string {
  const code = errorCodeOf(error);
  if (code === "SERVICE_UNAVAILABLE") {
    return "No hay conexión configurada con Nightingale API. Abre la aplicación con la conexión local activa e inténtalo de nuevo.";
  }
  if (code === "VERSION_CONFLICT") {
    return "Los datos locales estaban desactualizados respecto al servidor. Sincronizamos la versión reciente; revisa tus cambios e inténtalo de nuevo.";
  }
  if (code === "PERMISSION_DENIED" || code === "AUTHENTICATION_REQUIRED") {
    return "Tu acceso actual no permite modificar la cuenta; inicia sesión con una cuenta autorizada.";
  }
  return "No se pudo conectar o completar el guardado en el servidor. Comprueba tu conexión e inténtalo de nuevo.";
}

function professionalErrorMessage(error: unknown): string {
  const code = errorCodeOf(error);
  if (code === "VALIDATION_ERROR") {
    return "Revisa los campos del perfil profesional e inténtalo de nuevo.";
  }
  if (code === "NO_CHANGES") {
    return "Sin cambios nuevos que guardar en el perfil profesional.";
  }
  if (code === "PERMISSION_DENIED" || code === "AUTHENTICATION_REQUIRED") {
    return "Tu acceso actual no permite modificar el perfil profesional.";
  }
  if (code === "VERSION_CONFLICT") {
    return "El perfil profesional cambió en el servidor. Ya actualizamos la versión más reciente; revisa tus cambios e inténtalo de nuevo.";
  }
  if (code === "SERVICE_UNAVAILABLE") {
    return "El servicio local no está disponible en este momento. Inténtalo de nuevo.";
  }
  return "No se pudo guardar el perfil profesional. Inténtalo de nuevo.";
}

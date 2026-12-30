import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowsClockwise, SignOut } from "@phosphor-icons/react";
import Modal from "../../components/primitives/Modal";
import {
  checkAccountOperationResult,
  getAccountView,
  listAccountDevices,
  restoreAccountDevice,
  revokeAccountDevice,
  type AccountCommandError,
  type AccountDevice,
  type AccountDevicesPage,
  type AccountScreen,
} from "../../shared/api/account";
import {
  getCoreStatus,
  isSyncCycleComplete,
  listOwnDevices,
  logout,
  revokeOwnDevice,
  rotateOwnDeviceToken,
  syncNow,
  type CoreStatus,
  type OwnDeviceSummary,
  type OwnDevicesResult,
} from "../../shared/api/identity";
import { getPendingOperations, type PendingOperations } from "../../shared/api/sync";
import { subscribeAccountChanges } from "../../shared/api/sync-events";
import { useOptionalAuthGate } from "../identity/AuthGate";
import { clearWizardRole } from "../identity/wizard/types";
import { clinicalErrorMessage } from "../clinical/presentation";

const ACCESS_STATUS_LABELS: Record<NonNullable<CoreStatus["access"]>, string> = {
  active: "Activa",
  inactive: "Inactiva",
  revoked: "Revocada",
  registration_required: "Registro pendiente",
};

/** T42 · Administración de dispositivos: equipo actual, lista de dispositivos de cuenta y revocación/restauración remota. */
export default function DevicesSettingsPage() {
  const authGate = useOptionalAuthGate();
  const [status, setStatus] = useState<CoreStatus | null>(null);
  const [screen, setScreen] = useState<AccountScreen | null>(null);
  const [pending, setPending] = useState<PendingOperations | null>(null);
  const [ownDevices, setOwnDevices] = useState<OwnDevicesResult | null>(null);
  const [devicesPage, setDevicesPage] = useState<AccountDevicesPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<AccountDevice | null>(null);
  const [ownRevokeTarget, setOwnRevokeTarget] = useState<OwnDeviceSummary | null>(null);
  const [deviceBusyId, setDeviceBusyId] = useState<string | null>(null);
  const [rotatingToken, setRotatingToken] = useState(false);
  const [pendingCheck, setPendingCheck] = useState<{ operationId: string; label: string } | null>(
    null,
  );
  const [checkingOp, setCheckingOp] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const logoutCancelRef = useRef<HTMLButtonElement>(null);
  const revokeCancelRef = useRef<HTMLButtonElement>(null);
  const ownRevokeCancelRef = useRef<HTMLButtonElement>(null);
  const generationRef = useRef(0);
  const actionGenRef = useRef(0);
  const mountedRef = useRef(true);

  const load = useCallback(async (): Promise<"ok" | "error" | "stale"> => {
    const request = ++generationRef.current;
    if (mountedRef.current) {
      setLoading(true);
      setError(null);
    }
    try {
      const [core, acc, ops, mine] = await Promise.all([
        getCoreStatus(),
        getAccountView().catch(() => null),
        getPendingOperations().catch(() => null),
        listOwnDevices().catch(() => null),
      ]);
      if (request !== generationRef.current || !mountedRef.current) return "stale";
      setStatus(core);
      setScreen(acc);
      setPending(ops);
      setOwnDevices(core.signedIn ? mine : null);
      if (acc?.viewerRole === "owner") {
        const devices = await listAccountDevices().catch(() => null);
        if (request !== generationRef.current || !mountedRef.current) return "stale";
        setDevicesPage(devices);
        return devices !== null ? "ok" : "error";
      }
      setDevicesPage(null);
      return "ok";
    } catch (err: unknown) {
      if (request === generationRef.current && mountedRef.current) {
        setError(clinicalErrorMessage(err));
        return "error";
      }
      return "stale";
    } finally {
      if (request === generationRef.current && mountedRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    const offAccount = subscribeAccountChanges(() => {
      if (!mountedRef.current) return;
      actionGenRef.current += 1;
      setLogoutOpen(false);
      setRevokeTarget(null);
      setOwnRevokeTarget(null);
      setPendingCheck(null);
      setLoggingOut(false);
      setDeviceBusyId(null);
      setRotatingToken(false);
      setCheckingOp(false);
      setChecking(false);
      setNotice(null);
      setError(null);
      void load();
    });
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      actionGenRef.current += 1;
      offAccount();
    };
  }, [load]);

  const anyBusy = checking || loggingOut || deviceBusyId !== null || rotatingToken || checkingOp;

  async function handleRotateOwnToken(device: OwnDeviceSummary) {
    if (anyBusy) return;
    const actionGen = actionGenRef.current;
    setRotatingToken(true);
    setError(null);
    setNotice(null);
    try {
      await rotateOwnDeviceToken(device.id);
      if (!mountedRef.current || actionGen !== actionGenRef.current) return;
      setNotice("Credencial de este equipo rotada correctamente.");
      await load();
    } catch (err: unknown) {
      if (mountedRef.current && actionGen === actionGenRef.current) {
        setError(clinicalErrorMessage(err));
      }
    } finally {
      if (mountedRef.current && actionGen === actionGenRef.current) {
        setRotatingToken(false);
      }
    }
  }

  async function handleRevokeOwnDevice() {
    if (!ownRevokeTarget || anyBusy) return;
    const actionGen = actionGenRef.current;
    const target = ownRevokeTarget;
    setDeviceBusyId(target.id);
    setError(null);
    setNotice(null);
    try {
      const result = await revokeOwnDevice(target.id);
      if (!mountedRef.current || actionGen !== actionGenRef.current) return;
      setOwnRevokeTarget(null);
      if (result.revokedCurrentDevice) {
        clearWizardRole();
        await authGate?.refreshCore();
        if (mountedRef.current && actionGen === actionGenRef.current) {
          setNotice("Acceso revocado y sesión cerrada en este equipo.");
        }
      } else {
        setNotice(`Acceso revocado para "${target.displayName}".`);
        await load();
      }
    } catch (err: unknown) {
      if (mountedRef.current && actionGen === actionGenRef.current) {
        setOwnRevokeTarget(null);
        setError(clinicalErrorMessage(err));
      }
    } finally {
      if (mountedRef.current && actionGen === actionGenRef.current) {
        setDeviceBusyId(null);
      }
    }
  }

  async function handleCheckState() {
    if (anyBusy) return;
    const actionGen = actionGenRef.current;
    setChecking(true);
    setError(null);
    setNotice(null);
    try {
      const report = await syncNow();
      if (!mountedRef.current || actionGen !== actionGenRef.current) return;
      const loadStatus = await load();
      if (!mountedRef.current || actionGen !== actionGenRef.current || loadStatus === "stale") return;
      if (isSyncCycleComplete(report) && loadStatus === "ok") {
        setNotice(
          "Estado comprobado con la API usando las operaciones registradas, sin repetir acciones previas.",
        );
      } else if (report.outcome === "offline") {
        setError("Sin conexión: se muestra el último estado local conocido.");
      } else if (report.outcome === "access_denied") {
        setError("Acceso denegado por Nightingale API. Revisa tu sesión y permisos.");
      } else if (report.outcome === "recovery_required") {
        setError("Se requiere recuperar la sincronización con conexión antes de confirmar el estado.");
      } else if (!isSyncCycleComplete(report)) {
        setError("La comprobación remota no se completó. Se muestra el estado local vigente.");
      } else {
        setError("No se pudo actualizar la lista completa de dispositivos.");
      }
    } catch (err: unknown) {
      if (mountedRef.current && actionGen === actionGenRef.current) {
        setError(clinicalErrorMessage(err));
      }
    } finally {
      if (mountedRef.current && actionGen === actionGenRef.current) {
        setChecking(false);
      }
    }
  }

  async function handleConfirmLogout() {
    if (anyBusy) return;
    const actionGen = actionGenRef.current;
    generationRef.current += 1;
    setLoggingOut(true);
    setError(null);
    setNotice(null);
    try {
      await logout();
      clearWizardRole();
      if (!mountedRef.current || actionGen !== actionGenRef.current) return;
      setLogoutOpen(false);
      setLoading(false);
      setStatus(null);
      setScreen(null);
      setPending(null);
      setOwnDevices(null);
      setOwnRevokeTarget(null);
      setDevicesPage(null);
      setPendingCheck(null);
      setRevokeTarget(null);
      await authGate?.refreshCore();
      if (mountedRef.current && actionGen === actionGenRef.current) {
        setNotice("Sesión cerrada en este equipo.");
      }
    } catch (err: unknown) {
      if (mountedRef.current && actionGen === actionGenRef.current) {
        setLogoutOpen(false);
        setLoading(false);
        setError(clinicalErrorMessage(err));
      }
    } finally {
      if (mountedRef.current && actionGen === actionGenRef.current) {
        setLoggingOut(false);
      }
    }
  }

  async function handleRevokeDevice() {
    if (!revokeTarget || anyBusy) return;
    const actionGen = actionGenRef.current;
    const target = revokeTarget;
    setDeviceBusyId(target.deviceId);
    setError(null);
    setNotice(null);
    setPendingCheck(null);
    try {
      const result = await revokeAccountDevice({
        deviceId: target.deviceId,
        expectedVersion: target.version,
      });
      if (!mountedRef.current || actionGen !== actionGenRef.current) return;
      setRevokeTarget(null);
      if (result.status === "accepted") {
        setNotice(`Dispositivo "${target.displayName}" revocado en la cuenta.`);
        await load();
      } else {
        setError("El dispositivo cambió en otro equipo. Recarga la lista.");
      }
    } catch (err: unknown) {
      if (!mountedRef.current || actionGen !== actionGenRef.current) return;
      const opId = (err as AccountCommandError | null)?.operationId;
      if (opId) {
        setPendingCheck({
          operationId: opId,
          label: `Revocación de ${target.displayName}`,
        });
      }
      setRevokeTarget(null);
      setError(clinicalErrorMessage(err));
    } finally {
      if (mountedRef.current && actionGen === actionGenRef.current) {
        setDeviceBusyId(null);
      }
    }
  }

  async function handleRestoreDevice(device: AccountDevice) {
    if (anyBusy) return;
    const actionGen = actionGenRef.current;
    setDeviceBusyId(device.deviceId);
    setError(null);
    setNotice(null);
    setPendingCheck(null);
    try {
      const result = await restoreAccountDevice({
        deviceId: device.deviceId,
        expectedVersion: device.version,
      });
      if (!mountedRef.current || actionGen !== actionGenRef.current) return;
      if (result.status === "accepted") {
        setNotice(`Acceso restaurado para "${device.displayName}".`);
        await load();
      } else {
        setError("No se pudo restaurar el dispositivo.");
      }
    } catch (err: unknown) {
      if (!mountedRef.current || actionGen !== actionGenRef.current) return;
      const opId = (err as AccountCommandError | null)?.operationId;
      if (opId) {
        setPendingCheck({
          operationId: opId,
          label: `Restauración de ${device.displayName}`,
        });
      }
      setError(clinicalErrorMessage(err));
    } finally {
      if (mountedRef.current && actionGen === actionGenRef.current) {
        setDeviceBusyId(null);
      }
    }
  }

  async function handleCheckPendingOperation() {
    if (!pendingCheck || anyBusy) return;
    const actionGen = actionGenRef.current;
    const currentCheck = pendingCheck;
    setCheckingOp(true);
    setError(null);
    setNotice(null);
    try {
      const result = await checkAccountOperationResult(currentCheck.operationId);
      if (!mountedRef.current || actionGen !== actionGenRef.current) return;
      setPendingCheck(null);
      if (result.status === "accepted") {
        setNotice("La operación interrumpida fue aceptada por Nightingale API.");
        await load();
      } else {
        setError(`La operación terminó con estado: ${result.status}.`);
      }
    } catch (err: unknown) {
      if (mountedRef.current && actionGen === actionGenRef.current) {
        setError(clinicalErrorMessage(err));
      }
    } finally {
      if (mountedRef.current && actionGen === actionGenRef.current) {
        setCheckingOp(false);
      }
    }
  }

  const outbox = status?.sync?.outbox;
  const unknownCount = outbox?.unknown ?? 0;

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-heading">Dispositivos</h1>
          <p className="muted">
            Estado de autorización de este equipo, operaciones pendientes y administración remota de dispositivos.
          </p>
        </div>
        <div className="group">
          <button
            type="button"
            className="btn small-button"
            disabled={anyBusy}
            onClick={() => void handleCheckState()}
          >
            <ArrowsClockwise size={14} aria-hidden="true" />
            {checking ? "Comprobando..." : "Comprobar estado"}
          </button>
          {status?.signedIn && (
            <button
              type="button"
              className="btn small-button"
              disabled={anyBusy}
              onClick={() => setLogoutOpen(true)}
            >
              <SignOut size={14} aria-hidden="true" />
              Cerrar sesión en este equipo
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="notice" role="alert">
          <p>{error}</p>
        </div>
      )}
      {pendingCheck && (
        <div className="notice" role="status" aria-live="polite">
          <p>{pendingCheck.label}: resultado pendiente de comprobación.</p>
          <button
            type="button"
            className="btn small-button"
            disabled={anyBusy}
            onClick={() => void handleCheckPendingOperation()}
          >
            {checkingOp ? "Comprobando..." : "Comprobar resultado sin repetir"}
          </button>
        </div>
      )}
      {notice && (
        <p className="notice" role="status" aria-live="polite">
          {notice}
        </p>
      )}

      {loading ? (
        <p className="muted">Cargando estado del dispositivo...</p>
      ) : (
        <div className="settings-stack">
          <section className="settings-panel" aria-label="Este equipo">
            <div className="settings-block-head">
              <div className="settings-block-head-copy">
                <h2>Este equipo</h2>
                <p>Estado de la sesión local, permisos activos y cola de sincronización.</p>
              </div>
              <span className="badge" data-tone={status?.signedIn ? "green" : "neutral"}>
                {status?.signedIn ? "Sesión activa" : "Sin sesión"}
              </span>
            </div>
            <dl className="clinical-entry-fields">
              <div>
                <dt>Sesión</dt>
                <dd>{status?.signedIn ? "Activa" : "Sin sesión"}</dd>
              </div>
              <div>
                <dt>Acceso de la cuenta</dt>
                <dd>{status?.access ? ACCESS_STATUS_LABELS[status.access] : "No disponible"}</dd>
              </div>
              <div>
                <dt>Cuenta seleccionada</dt>
                <dd>{screen?.account?.displayName ?? status?.accountId ?? "Ninguna"}</dd>
              </div>
              <div>
                <dt>Última sincronización</dt>
                <dd className="num">
                  {status?.lastSyncAt
                    ? new Date(status.lastSyncAt).toLocaleString("es")
                    : "Sin registro"}
                </dd>
              </div>
              <div>
                <dt>Operaciones pendientes / por comprobar</dt>
                <dd className="num">
                  {pending?.total ?? outbox?.pending ?? 0} pendientes · {unknownCount} con resultado por comprobar
                </dd>
              </div>
            </dl>
          </section>

          {status?.signedIn && (
            <section className="settings-panel" aria-label="Mis dispositivos">
              <div className="settings-block-head">
                <div className="settings-block-head-copy">
                  <h2>Mis dispositivos</h2>
                  <p>Equipos personales vinculados a tu usuario en Nightingale.</p>
                </div>
              </div>
              {ownDevices === null ? (
                <p className="muted">
                  No se pudo consultar tu lista de dispositivos en línea en este momento.
                </p>
              ) : ownDevices.items.length === 0 ? (
                <p className="muted">No hay dispositivos registrados para tu usuario.</p>
              ) : (
                <div
                  className="table-scroll"
                  tabIndex={0}
                  role="region"
                  aria-label="Lista de mis dispositivos"
                >
                  <table className="data-table data-table--cards">
                    <thead>
                      <tr>
                        <th scope="col">Dispositivo</th>
                        <th scope="col">Estado</th>
                        <th scope="col">Versión</th>
                        <th scope="col">Última actividad</th>
                        <th scope="col">Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ownDevices.items.map((device) => {
                        const isCurrent = device.id === ownDevices.currentDeviceId;
                        return (
                          <tr key={device.id}>
                            <th scope="row">
                              {device.displayName}
                              {isCurrent && " (Este equipo)"}
                            </th>
                            <td data-label="Estado">
                              <span
                                className="badge"
                                data-tone={device.status === "active" ? "green" : "red"}
                              >
                                {device.status === "active" ? "Activo" : "Revocado"}
                              </span>
                            </td>
                            <td className="tabular-nums" data-label="Versión">
                              {device.clientVersion}
                            </td>
                            <td className="tabular-nums" data-label="Última actividad">
                              {device.lastSeenAt
                                ? new Date(device.lastSeenAt).toLocaleString("es")
                                : "Sin registro"}
                            </td>
                            <td data-label="Acciones">
                              {device.status === "active" ? (
                                isCurrent ? (
                                  <button
                                    type="button"
                                    className="btn small-button"
                                    disabled={anyBusy}
                                    onClick={() => void handleRotateOwnToken(device)}
                                  >
                                    {rotatingToken ? "Rotando…" : "Rotar credencial"}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn small-button"
                                    disabled={anyBusy}
                                    onClick={() => setOwnRevokeTarget(device)}
                                  >
                                    Revocar acceso
                                  </button>
                                )
                              ) : (
                                <span className="muted">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {screen?.viewerRole === "owner" && (
            <section className="settings-panel" aria-label="Dispositivos de la cuenta">
              <div className="settings-block-head">
                <div className="settings-block-head-copy">
                  <h2>Dispositivos de la cuenta</h2>
                  <p>Equipos autorizados que han sincronizado con esta consulta.</p>
                </div>
              </div>
              {devicesPage === null ? (
                <p className="muted">
                  No se pudo consultar la lista remota de dispositivos en este momento.
                </p>
              ) : devicesPage.items.length === 0 ? (
                <p className="muted">No hay dispositivos registrados en esta cuenta.</p>
              ) : (
                <div
                  className="table-scroll"
                  tabIndex={0}
                  role="region"
                  aria-label="Lista de dispositivos de la cuenta"
                >
                  <table className="data-table data-table--cards">
                    <thead>
                      <tr>
                        <th scope="col">Dispositivo</th>
                        <th scope="col">Estado</th>
                        <th scope="col">Versión</th>
                        <th scope="col">Última actividad</th>
                        <th scope="col">Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {devicesPage.items.map((device) => {
                        const isCurrent = device.deviceId === devicesPage.currentDeviceId;
                        return (
                          <tr key={device.deviceId}>
                            <th scope="row">
                              {device.displayName}
                              {isCurrent && " (Este equipo)"}
                            </th>
                            <td data-label="Estado">
                              <span className="badge" data-tone={device.status === "active" ? "green" : "red"}>
                                {device.status === "active" ? "Activo" : "Revocado"}
                              </span>
                            </td>
                            <td className="num" data-label="Versión">{device.clientVersion}</td>
                            <td className="num" data-label="Última actividad">
                              {device.lastSeenAt
                                ? new Date(device.lastSeenAt).toLocaleString("es")
                                : "Sin registro"}
                            </td>
                            <td data-label="Acciones">
                              {isCurrent ? (
                                <span className="muted">Usa “Cerrar sesión” arriba</span>
                              ) : device.status === "active" ? (
                                <button
                                  type="button"
                                  className="btn small-button"
                                  disabled={anyBusy}
                                  onClick={() => setRevokeTarget(device)}
                                >
                                  Revocar acceso
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="btn small-button"
                                  disabled={anyBusy}
                                  onClick={() => void handleRestoreDevice(device)}
                                >
                                  Restaurar acceso
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      <Modal
        open={logoutOpen}
        title="Cerrar sesión en este equipo"
        onClose={() => { if (!loggingOut) setLogoutOpen(false); }}
        alert
        initialFocusRef={logoutCancelRef}
        maxWidth={480}
      >
        <p className="muted">
          Se revocará la credencial local de este dispositivo. Deberás volver a iniciar sesión para sincronizar con Nightingale API.
        </p>
        <div className="dialog-actions">
          <button
            ref={logoutCancelRef}
            type="button"
            className="btn"
            disabled={loggingOut}
            onClick={() => setLogoutOpen(false)}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={loggingOut}
            onClick={() => void handleConfirmLogout()}
          >
            {loggingOut ? "Cerrando..." : "Confirmar cierre"}
          </button>
        </div>
      </Modal>

      <Modal
        open={revokeTarget !== null}
        title="Revocar acceso remoto"
        onClose={() => { if (deviceBusyId === null) setRevokeTarget(null); }}
        alert
        initialFocusRef={revokeCancelRef}
        maxWidth={480}
      >
        <p className="muted">
          El dispositivo “{revokeTarget?.displayName}” perderá acceso a esta cuenta al sincronizar.
        </p>
        <div className="dialog-actions">
          <button
            ref={revokeCancelRef}
            type="button"
            className="btn"
            disabled={deviceBusyId !== null}
            onClick={() => setRevokeTarget(null)}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={deviceBusyId !== null}
            onClick={() => void handleRevokeDevice()}
          >
            {deviceBusyId !== null ? "Revocando..." : "Confirmar revocación"}
          </button>
        </div>
      </Modal>

      <Modal
        open={ownRevokeTarget !== null}
        title="Revocar dispositivo personal"
        onClose={() => { if (deviceBusyId === null) setOwnRevokeTarget(null); }}
        alert
        initialFocusRef={ownRevokeCancelRef}
        maxWidth={480}
      >
        <p className="muted">
          El equipo “{ownRevokeTarget?.displayName}” perderá su credencial y deberá iniciar sesión
          de nuevo.
        </p>
        <div className="dialog-actions">
          <button
            ref={ownRevokeCancelRef}
            type="button"
            className="btn"
            disabled={deviceBusyId !== null}
            onClick={() => setOwnRevokeTarget(null)}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={deviceBusyId !== null}
            onClick={() => void handleRevokeOwnDevice()}
          >
            {deviceBusyId !== null ? "Revocando..." : "Confirmar revocación"}
          </button>
        </div>
      </Modal>
    </>
  );
}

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
  logout,
  syncNow,
  type CoreStatus,
} from "../../shared/api/identity";
import { getPendingOperations, type PendingOperations } from "../../shared/api/sync";
import { clinicalErrorMessage } from "../clinical/presentation";

/** T42 · Administración de dispositivos: equipo actual, lista de dispositivos de cuenta y revocación/restauración remota. */
export default function DevicesSettingsPage() {
  const [status, setStatus] = useState<CoreStatus | null>(null);
  const [screen, setScreen] = useState<AccountScreen | null>(null);
  const [pending, setPending] = useState<PendingOperations | null>(null);
  const [devicesPage, setDevicesPage] = useState<AccountDevicesPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<AccountDevice | null>(null);
  const [deviceBusyId, setDeviceBusyId] = useState<string | null>(null);
  const [pendingCheck, setPendingCheck] = useState<{ operationId: string; label: string } | null>(
    null,
  );
  const [checkingOp, setCheckingOp] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const logoutCancelRef = useRef<HTMLButtonElement>(null);
  const revokeCancelRef = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [core, acc, ops] = await Promise.all([
        getCoreStatus(),
        getAccountView().catch(() => null),
        getPendingOperations().catch(() => null),
      ]);
      setStatus(core);
      setScreen(acc);
      setPending(ops);
      if (acc?.viewerRole === "owner") {
        const devices = await listAccountDevices().catch(() => null);
        setDevicesPage(devices);
      } else {
        setDevicesPage(null);
      }
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCheckState() {
    if (checking) return;
    setChecking(true);
    setError(null);
    setNotice(null);
    try {
      await syncNow();
      await load();
      setNotice(
        "Estado comprobado con la API usando las operaciones registradas, sin repetir acciones previas.",
      );
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      setChecking(false);
    }
  }

  async function handleConfirmLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setError(null);
    try {
      await logout();
      setLogoutOpen(false);
      await load();
      setNotice("Sesión cerrada en este equipo.");
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      setLoggingOut(false);
    }
  }

  async function handleRevokeDevice() {
    if (!revokeTarget || deviceBusyId) return;
    setDeviceBusyId(revokeTarget.deviceId);
    setError(null);
    setNotice(null);
    setPendingCheck(null);
    try {
      const result = await revokeAccountDevice({
        deviceId: revokeTarget.deviceId,
        expectedVersion: revokeTarget.version,
      });
      const name = revokeTarget.displayName;
      setRevokeTarget(null);
      if (result.status === "accepted") {
        setNotice(`Dispositivo "${name}" revocado en la cuenta.`);
        await load();
      } else {
        setError("El dispositivo cambió en otro equipo. Recarga la lista.");
      }
    } catch (err: unknown) {
      const opId = (err as AccountCommandError | null)?.operationId;
      if (opId) {
        setPendingCheck({
          operationId: opId,
          label: `Revocación de ${revokeTarget.displayName}`,
        });
      }
      setRevokeTarget(null);
      setError(clinicalErrorMessage(err));
    } finally {
      setDeviceBusyId(null);
    }
  }

  async function handleRestoreDevice(device: AccountDevice) {
    if (deviceBusyId) return;
    setDeviceBusyId(device.deviceId);
    setError(null);
    setNotice(null);
    setPendingCheck(null);
    try {
      const result = await restoreAccountDevice({
        deviceId: device.deviceId,
        expectedVersion: device.version,
      });
      if (result.status === "accepted") {
        setNotice(`Acceso restaurado para "${device.displayName}".`);
        await load();
      } else {
        setError("No se pudo restaurar el dispositivo.");
      }
    } catch (err: unknown) {
      const opId = (err as AccountCommandError | null)?.operationId;
      if (opId) {
        setPendingCheck({
          operationId: opId,
          label: `Restauración de ${device.displayName}`,
        });
      }
      setError(clinicalErrorMessage(err));
    } finally {
      setDeviceBusyId(null);
    }
  }

  async function handleCheckPendingOperation() {
    if (!pendingCheck || checkingOp) return;
    setCheckingOp(true);
    setError(null);
    try {
      const result = await checkAccountOperationResult(pendingCheck.operationId);
      setPendingCheck(null);
      if (result.status === "accepted") {
        setNotice("La operación interrumpida fue aceptada por Nightingale API.");
        await load();
      } else {
        setError(`La operación terminó con estado: ${result.status}.`);
      }
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      setCheckingOp(false);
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
            disabled={checking}
            onClick={() => void handleCheckState()}
          >
            <ArrowsClockwise size={14} aria-hidden="true" />
            {checking ? "Comprobando..." : "Comprobar estado"}
          </button>
          {status?.signedIn && (
            <button
              type="button"
              className="btn small-button"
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
          {pendingCheck && (
            <button
              type="button"
              className="btn small-button"
              disabled={checkingOp}
              onClick={() => void handleCheckPendingOperation()}
            >
              {checkingOp ? "Comprobando..." : "Comprobar resultado sin repetir"}
            </button>
          )}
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
                <dd>{status?.access ?? "No disponible"}</dd>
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
                                  disabled={deviceBusyId === device.deviceId}
                                  onClick={() => setRevokeTarget(device)}
                                >
                                  Revocar acceso
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="btn small-button"
                                  disabled={deviceBusyId === device.deviceId}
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
    </>
  );
}

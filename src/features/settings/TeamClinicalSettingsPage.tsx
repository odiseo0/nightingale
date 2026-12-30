import { useCallback, useEffect, useRef, useState } from "react";
import { ShieldCheck } from "@phosphor-icons/react";
import { useOptionalSessionAccess } from "../../app/SessionAccessContext";
import Modal from "../../components/primitives/Modal";
import {
  checkAccountOperationResult,
  getAccountView,
  listAccountInvitations,
  listAccountMembers,
  setMembershipStatus,
  type AccountCommandError,
  type AccountInvitation,
  type AccountMember,
} from "../../shared/api/account";
import { subscribeAccountChanges } from "../../shared/api/sync-events";
import { clinicalErrorMessage } from "../clinical/presentation";
import NoActiveAccountState, { isNoActiveAccountError } from "./NoActiveAccountState";
import TeamInvitationsSection from "./TeamInvitationsSection";
import TeamMemberPermissionsModal from "./TeamMemberPermissionsModal";

/** T19/T41 · Equipo, membresías, invitaciones y permisos unificados por miembro (online, solo propietario). */
export default function TeamClinicalSettingsPage() {
  const session = useOptionalSessionAccess();
  const [role, setRole] = useState<string>(
    () => session?.accountScreen?.viewerRole ?? "assistant",
  );
  const [noSession, setNoSession] = useState(false);
  const [members, setMembers] = useState<AccountMember[]>([]);
  const [invitations, setInvitations] = useState<AccountInvitation[]>([]);
  const [teamLoading, setTeamLoading] = useState(false);
  const [selectedMember, setSelectedMember] = useState<AccountMember | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pendingOperationId, setPendingOperationId] = useState<string | null>(null);
  const [checkingOp, setCheckingOp] = useState(false);
  const [statusTarget, setStatusTarget] = useState<AccountMember | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const statusCancelRef = useRef<HTMLButtonElement>(null);
  const genRef = useRef(0);

  const loadTeam = useCallback(async () => {
    const req = ++genRef.current;
    setTeamLoading(true);
    try {
      const [membersPage, invitationsPage] = await Promise.all([
        listAccountMembers(),
        listAccountInvitations(),
      ]);
      if (req !== genRef.current) return;
      setMembers(membersPage.items);
      setInvitations(invitationsPage.items);
    } catch (err: unknown) {
      if (req === genRef.current) setError(clinicalErrorMessage(err));
    } finally {
      if (req === genRef.current) setTeamLoading(false);
    }
  }, []);

  const syncRoleAndTeam = useCallback(async () => {
    if (session?.accountScreen) {
      setNoSession(false);
      setRole(session.accountScreen.viewerRole);
      if (session.accountScreen.viewerRole === "owner") {
        await loadTeam();
      }
      return;
    }
    try {
      const view = await getAccountView();
      setNoSession(false);
      setRole(view.viewerRole);
      if (view.viewerRole === "owner") {
        await loadTeam();
      }
    } catch (err: unknown) {
      if (isNoActiveAccountError(err)) {
        setNoSession(true);
      } else {
        setError(clinicalErrorMessage(err));
      }
    }
  }, [session?.accountScreen, loadTeam]);

  useEffect(() => {
    void syncRoleAndTeam();
    const offAccount = subscribeAccountChanges(() => {
      genRef.current += 1;
      setMembers([]);
      setInvitations([]);
      setSelectedMember(null);
      setStatusTarget(null);
      setPendingOperationId(null);
      setError("");
      setMessage("");
      void syncRoleAndTeam();
    });
    return () => {
      genRef.current += 1;
      offAccount();
    };
  }, [syncRoleAndTeam]);

  async function handleConfirmMembershipStatus() {
    if (!statusTarget || statusBusy) return;
    setStatusBusy(true);
    setError("");
    setMessage("");
    setPendingOperationId(null);
    const nextStatus = statusTarget.status === "active" ? "inactive" : "active";
    try {
      const result = await setMembershipStatus({
        userId: statusTarget.userId,
        expectedVersion: statusTarget.version,
        status: nextStatus,
      });
      setStatusTarget(null);
      if (result.status === "accepted") {
        setMessage("Estado de membresía actualizado en Nightingale API.");
        await loadTeam();
      } else {
        setError("El cambio de membresía requiere revisión antes de reintentar.");
      }
    } catch (err: unknown) {
      setStatusTarget(null);
      setPendingOperationId((err as AccountCommandError | null)?.operationId ?? null);
      setError(clinicalErrorMessage(err));
    } finally {
      setStatusBusy(false);
    }
  }

  async function handleCheckOperation() {
    if (!pendingOperationId || checkingOp) return;
    setCheckingOp(true);
    setError("");
    try {
      const result = await checkAccountOperationResult(pendingOperationId);
      setPendingOperationId(null);
      if (result.status === "accepted") {
        setMessage("La operación pendiente fue aceptada por Nightingale API.");
        await loadTeam();
      } else {
        setError(`La operación terminó con estado: ${result.status}.`);
      }
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      setCheckingOp(false);
    }
  }

  if (noSession) {
    return <NoActiveAccountState />;
  }

  return (
    <div className="settings-stack">
      <div className="page-header">
        <div>
          <h1 className="page-heading">Equipo y permisos</h1>
          <p className="muted">
            Cambio exclusivo del propietario y con conexión. Administra invitaciones y permisos de clínica, documentos, inventario y facturación en un solo panel por miembro.
          </p>
        </div>
      </div>

      {role !== "owner" && (
        <p className="notice">Solo el propietario puede gestionar el equipo y sus permisos.</p>
      )}

      {error && (
        <div className="notice notice--danger" role="alert">
          <p>{error}</p>
          {pendingOperationId && (
            <button
              type="button"
              className="btn small-button"
              disabled={checkingOp}
              onClick={() => void handleCheckOperation()}
            >
              {checkingOp ? "Comprobando..." : "Comprobar resultado"}
            </button>
          )}
        </div>
      )}

      {message && (
        <p className="notice" role="status" aria-live="polite">
          {message}
        </p>
      )}

      {role === "owner" && (
        <section className="settings-panel" aria-label="Miembros de la cuenta">
          <div className="settings-block-head">
            <div className="settings-block-head-copy">
              <h2>Miembros de la cuenta</h2>
              <p>Abre un asistente para editar todos sus permisos en una sola operación.</p>
            </div>
          </div>
          {teamLoading ? (
            <p className="muted">Cargando miembros...</p>
          ) : members.length === 0 ? (
            <p className="muted">No hay miembros cargados.</p>
          ) : (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Miembros del equipo">
              <table className="data-table data-table--cards">
                <thead>
                  <tr>
                    <th scope="col">Nombre</th>
                    <th scope="col">Rol</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((member) => (
                    <tr key={member.userId}>
                      <th scope="row">{member.displayName}</th>
                      <td data-label="Rol">
                        {member.role === "owner" ? "Propietario" : "Asistente"}
                      </td>
                      <td data-label="Estado">
                        <span
                          className="badge"
                          data-tone={member.status === "active" ? "green" : "neutral"}
                        >
                          {member.status === "active" ? "Activo" : "Inactivo"}
                        </span>
                      </td>
                      <td data-label="Acciones">
                        {member.role === "assistant" ? (
                          <div className="group">
                            <button
                              type="button"
                              className="btn small-button"
                              onClick={() => {
                                setError("");
                                setMessage("");
                                setPendingOperationId(null);
                                setSelectedMember(member);
                              }}
                            >
                              <ShieldCheck size={14} aria-hidden="true" />
                              Configurar permisos
                            </button>
                            <button
                              type="button"
                              className="btn small-button"
                              onClick={() => setStatusTarget(member)}
                            >
                              {member.status === "active" ? "Desactivar" : "Reactivar"}
                            </button>
                          </div>
                        ) : (
                          <span className="muted">Acceso completo</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {role === "owner" && (
        <TeamInvitationsSection
          invitations={invitations}
          loading={teamLoading}
          onRefresh={loadTeam}
          onNotice={(msg) => {
            setError("");
            setPendingOperationId(null);
            setMessage(msg);
          }}
          onError={(msg, opId) => {
            setMessage("");
            setPendingOperationId(opId ?? null);
            setError(msg);
          }}
        />
      )}

      <TeamMemberPermissionsModal
        member={selectedMember}
        open={selectedMember !== null}
        onClose={() => setSelectedMember(null)}
        onSaved={async (msg) => {
          setError("");
          setPendingOperationId(null);
          setMessage(msg);
          await loadTeam();
        }}
      />

      <Modal
        open={statusTarget !== null}
        title={
          statusTarget?.status === "active"
            ? "Desactivar miembro del equipo"
            : "Reactivar miembro del equipo"
        }
        onClose={() => {
          if (!statusBusy) setStatusTarget(null);
        }}
        alert={statusTarget?.status === "active"}
        initialFocusRef={statusCancelRef}
        maxWidth={460}
      >
        <p className="muted">
          {statusTarget?.status === "active"
            ? `${statusTarget?.displayName} perderá acceso a esta cuenta al sincronizar.`
            : `${statusTarget?.displayName} recuperará acceso a esta cuenta según su asiento disponible.`}
        </p>
        <div className="dialog-actions">
          <button
            ref={statusCancelRef}
            type="button"
            className="btn"
            disabled={statusBusy}
            onClick={() => setStatusTarget(null)}
          >
            Cancelar
          </button>
          <button
            type="button"
            className={statusTarget?.status === "active" ? "btn btn--danger" : "btn btn--primary"}
            disabled={statusBusy}
            onClick={() => void handleConfirmMembershipStatus()}
          >
            {statusBusy ? "Aplicando..." : "Confirmar cambio"}
          </button>
        </div>
      </Modal>
    </div>
  );
}

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Modal from "../../components/primitives/Modal";
import {
  checkAccountOperationResult,
  getAccountView,
  getMemberClinicalPermissions,
  listAccountInvitations,
  listAccountMembers,
  setMemberClinicalDocumentPermissions,
  setMemberClinicalPermissions,
  setMembershipStatus,
  type AccountCommandError,
  type AccountInvitation,
  type AccountMember,
  type ClinicalDocumentAccess,
  type ClinicalDocumentPermissions,
  type ClinicalPermissions,
} from "../../shared/api/account";
import {
  clinicalErrorMessage,
  sectionLabels,
  type ClinicalSectionKey,
} from "../clinical/presentation";
import TeamInvitationsSection from "./TeamInvitationsSection";
import TeamInventoryPermissionsSection from "./TeamInventoryPermissionsSection";
import TeamBillingPermissionsSection from "./TeamBillingPermissionsSection";
import Select from "../../components/primitives/Select";
import NoActiveAccountState, { isNoActiveAccountError } from "./NoActiveAccountState";

const initial: ClinicalPermissions = {
  clinicalProfile: "read_write",
  conditions: "read_write",
  allergies: "read_write",
  encounters: "read_write",
  notes: "read_write",
  measurements: "read_write",
  immunizations: "read_write",
  antecedents: "read_write",
  carePlans: "read_write",
  declaredMedications: "read_write",
  diagnosticReports: "read_write",
  specialtyTemplates: "read_write",
};

const initialDocPermissions: ClinicalDocumentPermissions = {
  clinicalDocumentsRead: "none",
  clinicalDocumentsDraft: "none",
};

/** T41 · Equipo, membresías, invitaciones y permisos clínicos por sección (online y exclusivo del propietario). */
export default function TeamClinicalSettingsPage() {
  const [role, setRole] = useState("assistant");
  const [noSession, setNoSession] = useState(false);
  const [members, setMembers] = useState<AccountMember[]>([]);
  const [invitations, setInvitations] = useState<AccountInvitation[]>([]);
  const [teamLoading, setTeamLoading] = useState(false);
  const [userId, setUserId] = useState("");
  const [version, setVersion] = useState(1);
  const [permissions, setPermissions] = useState(initial);
  const [docPermissions, setDocPermissions] = useState<ClinicalDocumentPermissions>(
    initialDocPermissions,
  );
  const [docBusy, setDocBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pendingOperationId, setPendingOperationId] = useState<string | null>(null);
  const [checkingOp, setCheckingOp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusTarget, setStatusTarget] = useState<AccountMember | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const statusCancelRef = useRef<HTMLButtonElement>(null);

  const loadTeam = useCallback(async () => {
    setTeamLoading(true);
    try {
      const [membersPage, invitationsPage] = await Promise.all([
        listAccountMembers(),
        listAccountInvitations(),
      ]);
      setMembers(membersPage.items);
      setInvitations(invitationsPage.items);
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    } finally {
      setTeamLoading(false);
    }
  }, []);

  useEffect(() => {
    getAccountView()
      .then((view) => {
        setNoSession(false);
        setRole(view.viewerRole);
        if (view.viewerRole === "owner") {
          void loadTeam();
        }
      })
      .catch((err) => {
        if (isNoActiveAccountError(err)) {
          setNoSession(true);
        } else {
          setError(clinicalErrorMessage(err));
        }
      });
  }, [loadTeam]);

  async function selectMemberPermissions(member: AccountMember) {
    setError("");
    setMessage("");
    setPendingOperationId(null);
    try {
      const loaded = await getMemberClinicalPermissions(member.userId);
      setUserId(loaded.userId);
      setVersion(loaded.membershipVersion);
      setPermissions(loaded.clinicalPermissions);
      setMessage(`Permisos actuales de ${member.displayName} cargados.`);
    } catch (err: unknown) {
      setError(clinicalErrorMessage(err));
    }
  }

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

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    setError("");
    setPendingOperationId(null);
    try {
      const result = await setMemberClinicalPermissions({
        userId,
        expectedMembershipVersion: version,
        clinicalPermissions: permissions,
      });
      setMessage(
        result.status === "accepted"
          ? "Permisos aceptados por API. La siguiente captura usará el nuevo alcance."
          : "El cambio requiere revisión antes de volver a intentarlo.",
      );
      if (result.status === "accepted" && role === "owner") {
        await loadTeam();
      }
    } catch (err: unknown) {
      setPendingOperationId((err as AccountCommandError | null)?.operationId ?? null);
      setError(clinicalErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitDocPermissions(event: FormEvent) {
    event.preventDefault();
    if (!userId.trim()) return;
    setDocBusy(true);
    setMessage("");
    setError("");
    setPendingOperationId(null);
    try {
      const result = await setMemberClinicalDocumentPermissions({
        userId,
        expectedMembershipVersion: version,
        clinicalDocumentPermissions: docPermissions,
      });
      setMessage(
        result.status === "accepted"
          ? "Permisos de documentos clínicos aceptados por Nightingale API."
          : "El cambio de permisos de documentos requiere revisión antes de reintentar.",
      );
      if (result.status === "accepted" && role === "owner") {
        await loadTeam();
      }
    } catch (err: unknown) {
      setPendingOperationId((err as AccountCommandError | null)?.operationId ?? null);
      setError(clinicalErrorMessage(err));
    } finally {
      setDocBusy(false);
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
          <h1 className="page-heading">Equipo y permisos clínicos</h1>
          <p className="muted">
            Cambio exclusivo del propietario y solo con conexión. Puede invalidar capturas y cursores actuales.
          </p>
        </div>
      </div>

      {role!=="owner" && (
        <p className="notice">Solo el propietario puede cambiar estos permisos.</p>
      )}

      {error && (
        <div className="notice" role="alert">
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
              <p>Selecciona un asistente para consultar y editar sus permisos por sección.</p>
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
                    <th scope="col">Versión</th>
                    <th scope="col">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((member) => (
                    <tr key={member.userId}>
                      <th scope="row">{member.displayName}</th>
                      <td data-label="Rol">{member.role === "owner" ? "Propietario" : "Asistente"}</td>
                      <td data-label="Estado">
                        <span className="badge" data-tone={member.status === "active" ? "green" : "neutral"}>
                          {member.status === "active" ? "Activo" : "Inactivo"}
                        </span>
                      </td>
                      <td className="num" data-label="Versión">{member.version}</td>
                      <td data-label="Acciones">
                        {member.role === "assistant" ? (
                          <div className="group">
                            <button
                              type="button"
                              className="btn small-button"
                              onClick={() => void selectMemberPermissions(member)}
                            >
                              Permisos clínicos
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

      <form className="settings-panel settings-form" onSubmit={submit}>
        <div className="settings-block-head">
          <div className="settings-block-head-copy">
            <h2>Permisos clínicos por sección</h2>
            <p>Controla el nivel de lectura y escritura de cada módulo clínico para el miembro seleccionado.</p>
          </div>
        </div>
        <div className="settings-grid-2">
          <div className="field">
            <label htmlFor="team-member-user-id">UUID del miembro</label>
            <input
              id="team-member-user-id"
              name="userId"
              value={userId}
              onChange={(event) => setUserId(event.target.value)}
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              disabled={role!=="owner"}
            />
          </div>
          <div className="field settings-field-compact">
            <label htmlFor="team-membership-version">Versión de membresía</label>
            <input
              id="team-membership-version"
              name="expectedMembershipVersion"
              type="number"
              min={1}
              value={version}
              onChange={(event) => setVersion(Number(event.target.value))}
              required
              disabled={role!=="owner"}
            />
          </div>
        </div>

        <div className="table-scroll" tabIndex={0} role="region" aria-label="Matriz de permisos clínicos">
          <table className="data-table data-table--cards">
            <thead>
              <tr>
                <th scope="col">Sección</th>
                <th scope="col">Nivel</th>
              </tr>
            </thead>
            <tbody>
              {(Object.keys(sectionLabels) as ClinicalSectionKey[]).map((key) => (
                <tr key={key}>
                  <th scope="row">{sectionLabels[key]}</th>
                  <td data-label="Nivel">
                    <Select
                      className="select"
                      aria-label={sectionLabels[key]}
                      value={permissions[key]}
                      disabled={role!=="owner"}
                      onChange={(event) =>
                        setPermissions((previous) => ({
                          ...previous,
                          [key]: event.target.value,
                        }))
                      }
                    >
                      <option value="none">Sin acceso</option>
                      <option value="read">Lectura</option>
                      <option value="read_write">Lectura y escritura</option>
                    </Select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="settings-form-footer">
          <p className="muted">El cambio de permisos exige conexión y actualiza la época de sincronización.</p>
          <button
            className="btn btn--primary"
            disabled={role!=="owner" || busy}
            type="submit"
          >
            {busy ? "Guardando..." : "Guardar permisos online"}
          </button>
        </div>
      </form>

      <form
        className="settings-panel settings-form"
        onSubmit={submitDocPermissions}
      >
        <div className="settings-block-head">
          <div className="settings-block-head-copy">
            <h2>Documentos clínicos (récipes y órdenes)</h2>
            <p>
              Permisos online independientes de la historia clínica. Los asistentes solo pueden leer
              documentos o preparar borradores; emitir, sustituir, anular y otorgar accesos al paciente
              son exclusivos del profesional titular.
            </p>
          </div>
        </div>

        <div className="settings-grid-2">
          <div className="field">
            <label htmlFor="team-doc-read">Lectura de documentos clínicos</label>
            <Select
              id="team-doc-read"
              value={docPermissions.clinicalDocumentsRead}
              disabled={role !== "owner"}
              onChange={(event) =>
                setDocPermissions((prev) => ({
                  ...prev,
                  clinicalDocumentsRead: event.target.value as ClinicalDocumentAccess,
                }))
              }
            >
              <option value="none">Sin acceso</option>
              <option value="granted">Permitido</option>
            </Select>
          </div>

          <div className="field">
            <label htmlFor="team-doc-draft">Borradores de documentos clínicos</label>
            <Select
              id="team-doc-draft"
              value={docPermissions.clinicalDocumentsDraft}
              disabled={role !== "owner"}
              onChange={(event) =>
                setDocPermissions((prev) => ({
                  ...prev,
                  clinicalDocumentsDraft: event.target.value as ClinicalDocumentAccess,
                }))
              }
            >
              <option value="none">Sin acceso</option>
              <option value="granted">Permitido</option>
            </Select>
          </div>
        </div>

        <div className="settings-form-footer">
          <p className="muted">Se aplica al miembro seleccionado arriba.</p>
          <button
            className="btn btn--primary"
            disabled={role !== "owner" || docBusy || !userId.trim()}
            type="submit"
          >
            {docBusy ? "Guardando..." : "Guardar permisos de documentos"}
          </button>
        </div>
      </form>

      <TeamInventoryPermissionsSection
        role={role}
        userId={userId}
        version={version}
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

      <TeamBillingPermissionsSection
        role={role}
        userId={userId}
        version={version}
        onRefresh={loadTeam}
        onVersionSynced={(nextVersion) => setVersion(nextVersion)}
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

      <Modal
        open={statusTarget !== null}
        title={
          statusTarget?.status === "active"
            ? "Desactivar miembro del equipo"
            : "Reactivar miembro del equipo"
        }
        onClose={() => { if (!statusBusy) setStatusTarget(null); }}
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

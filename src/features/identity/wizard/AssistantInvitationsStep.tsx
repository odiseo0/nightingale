import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import {
  ArrowsClockwise,
  Check,
  CheckCircle,
  CircleNotch,
  Copy,
  SignOut,
  Ticket,
  Warning,
} from "@phosphor-icons/react";
import { getPreferences, setPreference } from "../../../shared/api/account";
import {
  acceptInvitation,
  activateAccount,
  extractIdentityErrorMessage,
  listOwnInvitations,
  redeemInvitation,
  syncNow,
  type OwnInvitation,
} from "../../../shared/api/identity";
import { showToast } from "../../../shared/ui/toast";
import { DEFAULT_ONBOARDING_STATE } from "../../onboarding/catalog";
import { clearWizardRole } from "./types";

interface AssistantInvitationsStepProps {
  userId: string | null;
  onAccepted: () => Promise<void>;
  onSwitchToOwner: () => void;
  onLogout: () => Promise<void>;
}

function formatExpiration(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat("es", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(date);
  } catch {
    return iso;
  }
}

export default function AssistantInvitationsStep({
  userId,
  onAccepted,
  onSwitchToOwner,
  onLogout,
}: AssistantInvitationsStepProps) {
  const codeId = useId();
  const [invitations, setInvitations] = useState<OwnInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [acceptedMap, setAcceptedMap] = useState<Record<string, string>>({});
  const [redeemCode, setRedeemCode] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [redeemedAccountId, setRedeemedAccountId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const copyTimerRef = useRef<number | null>(null);

  const activateAndFinish = useCallback(
    async (accountId: string) => {
      await activateAccount(accountId);
      void syncNow().catch(() => null);

      try {
        const prefs = await getPreferences().catch(() => null);
        await setPreference({
          key: "onboardingState",
          value: {
            ...(prefs?.onboardingState ?? DEFAULT_ONBOARDING_STATE),
            welcomeStatus: "completed",
          },
        });
      } catch {
        // Mejor esfuerzo: no bloquea el ingreso a la consulta recién activada.
      }

      clearWizardRole();
      await onAccepted();
    },
    [onAccepted],
  );

  const loadInvitations = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const items = await listOwnInvitations();
      if (!mountedRef.current) return;
      setInvitations(items.filter((item) => item.status === "pending"));
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      setErrorMessage(
        extractIdentityErrorMessage(
          error,
          "No se pudieron consultar tus invitaciones. Comprueba la conexión e inténtalo de nuevo.",
        ),
      );
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadInvitations();
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, [loadInvitations]);

  async function handleCopyUserId() {
    if (!userId) return;
    try {
      await navigator.clipboard.writeText(userId);
      setCopied(true);
      showToast("Identificador copiado.", { tone: "success" });
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setCopied(false);
      }, 2500);
    } catch {
      setErrorMessage("No se pudo copiar automáticamente. Selecciona el identificador y cópialo.");
    }
  }

  async function handleRedeemSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (redeeming || acceptingId) return;
    const trimmed = redeemCode.trim();
    if (!redeemedAccountId && !trimmed) {
      setErrorMessage("Ingresa el código que te compartió el médico titular.");
      return;
    }
    setRedeeming(true);
    setErrorMessage(null);
    try {
      let accountId = redeemedAccountId;
      if (!accountId) {
        const result = await redeemInvitation(trimmed);
        accountId = result.accountId;
        if (mountedRef.current) setRedeemedAccountId(accountId);
      }
      await activateAndFinish(accountId);
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      setErrorMessage(
        extractIdentityErrorMessage(
          error,
          "No se pudo canjear el código de invitación. Verifica que sea correcto y esté vigente.",
        ),
      );
    } finally {
      if (mountedRef.current) setRedeeming(false);
    }
  }

  async function handleAccept(invitation: OwnInvitation) {
    if (acceptingId || redeeming) return;
    setAcceptingId(invitation.id);
    setErrorMessage(null);
    try {
      let accountId = acceptedMap[invitation.id];
      if (!accountId) {
        const result = await acceptInvitation(invitation.id);
        accountId = result.accountId;
        if (mountedRef.current) {
          setAcceptedMap((prev) => ({ ...prev, [invitation.id]: accountId }));
        }
      }
      await activateAndFinish(accountId);
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      setErrorMessage(
        extractIdentityErrorMessage(
          error,
          "No se pudo completar la aceptación de la invitación. Inténtalo de nuevo.",
        ),
      );
    } finally {
      if (mountedRef.current) setAcceptingId(null);
    }
  }

  return (
    <div className="auth-wizard-step">
      <div className="auth-card__head">
        <h1 id="registro-titulo" className="auth-card__title" tabIndex={-1}>
          Únete a una consulta
        </h1>
        <p className="auth-card__subtitle">
          Canjea el código que te envió el médico titular o acepta una invitación pendiente dirigida a tu usuario.
        </p>
      </div>

      {errorMessage && (
        <div className="notice notice--danger" role="alert">
          <Warning size={18} aria-hidden="true" />
          <p>{errorMessage}</p>
        </div>
      )}

      <form
        className="settings-inline-editor settings-form"
        onSubmit={(event) => void handleRedeemSubmit(event)}
      >
        <div className="field">
          <label htmlFor={codeId}>Código de invitación</label>
          <input
            id={codeId}
            name="redeemCode"
            type="text"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={128}
            placeholder="Pega el código compartido por el titular"
            disabled={redeeming || Boolean(acceptingId) || Boolean(redeemedAccountId)}
            value={redeemCode}
            onChange={(event) => setRedeemCode(event.target.value)}
          />
        </div>
        <div className="settings-form-footer">
          <p className="small muted">El código se valida en línea y activa la consulta en este equipo.</p>
          <button
            type="submit"
            className="btn btn--primary"
            disabled={redeeming || Boolean(acceptingId)}
          >
            {redeeming ? (
              <CircleNotch size={16} className="spin" aria-hidden="true" />
            ) : (
              <Ticket size={16} aria-hidden="true" />
            )}
            {redeeming
              ? "Activando consulta…"
              : redeemedAccountId
                ? "Reintentar activación"
                : "Canjear código"}
          </button>
        </div>
      </form>

      <div className="auth-invitation-header">
        <h2 className="section-heading">Invitaciones pendientes</h2>
        <button
          type="button"
          className="btn"
          disabled={loading || Boolean(acceptingId) || redeeming}
          onClick={() => void loadInvitations()}
        >
          {loading ? (
            <CircleNotch size={16} className="spin" aria-hidden="true" />
          ) : (
            <ArrowsClockwise size={16} aria-hidden="true" />
          )}
          Comprobar invitaciones
        </button>
      </div>

      {loading ? (
        <div className="state-block" role="status" aria-live="polite">
          <CircleNotch size={24} className="spin" aria-hidden="true" />
          <p className="muted">Buscando invitaciones pendientes…</p>
        </div>
      ) : invitations.length === 0 ? (
        <div className="notice" role="status">
          <p>
            No tienes invitaciones directas pendientes. Canjea el código de invitación arriba o pulsa{" "}
            <strong>Comprobar invitaciones</strong>.
          </p>
        </div>
      ) : (
        <ul className="auth-invitation-list">
          {invitations.map((invitation) => {
            const isAlreadyAccepted = Boolean(acceptedMap[invitation.id]);
            const isBusy = acceptingId === invitation.id;
            const displayName = invitation.accountDisplayName?.trim() || "Consulta médica";
            return (
              <li key={invitation.id} className="auth-invitation-card">
                <div className="auth-invitation-card__meta">
                  <strong className="auth-invitation-card__name">{displayName}</strong>
                  <span className="small muted tabular">
                    Vence: {formatExpiration(invitation.expiresAt)}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={Boolean(acceptingId) || redeeming}
                  onClick={() => void handleAccept(invitation)}
                >
                  {isBusy ? (
                    <CircleNotch size={16} className="spin" aria-hidden="true" />
                  ) : (
                    <CheckCircle size={16} aria-hidden="true" />
                  )}
                  {isBusy
                    ? "Activando consulta…"
                    : isAlreadyAccepted
                      ? "Reintentar activación"
                      : "Aceptar y abrir consulta"}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <details className="settings-disclosure">
        <summary>¿Necesitas compartir tu identificador de usuario?</summary>
        <section className="auth-uuid-box" aria-label="Tu identificador de usuario">
          <div className="auth-uuid-box__info">
            <span className="small muted">Tu ID de usuario</span>
            <code className="auth-uuid-code tabular">{userId ?? "No disponible"}</code>
          </div>
          <button
            type="button"
            className="btn"
            disabled={!userId}
            onClick={() => void handleCopyUserId()}
          >
            {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
            {copied ? "Copiado" : "Copiar ID"}
          </button>
        </section>
      </details>

      <div className="auth-wizard__secondary-links">
        <button
          type="button"
          className="btn btn--subtle"
          disabled={Boolean(acceptingId) || redeeming}
          onClick={onSwitchToOwner}
        >
          Crear mi propia consulta
        </button>
        <button
          type="button"
          className="btn btn--subtle"
          disabled={Boolean(acceptingId) || redeeming}
          onClick={() => void onLogout()}
        >
          <SignOut size={16} aria-hidden="true" />
          Cerrar sesión local
        </button>
      </div>
    </div>
  );
}

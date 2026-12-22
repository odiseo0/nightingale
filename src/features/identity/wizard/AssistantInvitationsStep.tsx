import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowsClockwise,
  Check,
  CheckCircle,
  CircleNotch,
  Copy,
  SignOut,
  Warning,
} from "@phosphor-icons/react";
import { getPreferences, setPreference } from "../../../shared/api/account";
import {
  acceptInvitation,
  activateAccount,
  extractIdentityErrorMessage,
  listOwnInvitations,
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
  const [invitations, setInvitations] = useState<OwnInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [acceptedMap, setAcceptedMap] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const copyTimerRef = useRef<number | null>(null);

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

  async function handleAccept(invitation: OwnInvitation) {
    if (acceptingId) return;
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
          Comparte tu identificador de usuario con el médico titular para que te envíe una invitación.
        </p>
      </div>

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

      {errorMessage && (
        <div className="notice notice--danger" role="alert">
          <Warning size={18} aria-hidden="true" />
          <p>{errorMessage}</p>
        </div>
      )}

      <div className="auth-invitation-header">
        <h2 className="section-heading">Invitaciones pendientes</h2>
        <button
          type="button"
          className="btn"
          disabled={loading || Boolean(acceptingId)}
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
            Aún no tienes invitaciones pendientes. Cuando el titular te invite con tu ID, pulsa{" "}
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
                  disabled={Boolean(acceptingId)}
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

      <div className="auth-wizard__secondary-links">
        <button
          type="button"
          className="btn btn--subtle"
          disabled={Boolean(acceptingId)}
          onClick={onSwitchToOwner}
        >
          Crear mi propia consulta
        </button>
        <button
          type="button"
          className="btn btn--subtle"
          disabled={Boolean(acceptingId)}
          onClick={() => void onLogout()}
        >
          <SignOut size={16} aria-hidden="true" />
          Cerrar sesión local
        </button>
      </div>
    </div>
  );
}

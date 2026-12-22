import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle,
  CircleNotch,
  Compass,
  Eye,
  EyeSlash,
  ShieldCheck,
  SignIn,
  SignOut,
  UserPlus,
  Warning,
} from "@phosphor-icons/react";
import { getAccountView } from "../../shared/api/account";
import {
  activateAccount,
  completeMfa,
  extractIdentityErrorCode,
  extractIdentityErrorMessage,
  getCoreStatus,
  listAccounts,
  loginWithCredentials,
  logout,
  type AccountChoice,
  type CoreStatus,
} from "../../shared/api/identity";
import { getBookingContext, type BookingContext } from "../../shared/api/appointments";
import { listRules } from "../../shared/api/scheduling";
import { useOptionalOnboarding } from "../onboarding/OnboardingContext";
import { useOptionalAuthGate } from "./AuthGate";
import { clearWizardRole } from "./wizard/types";

type Phase = "loading" | "ready" | "error";

interface MfaPendingState {
  methods: string[];
  expiresAt: string;
}

const DEFAULT_ACTION_ERROR =
  "No se pudo completar la acción. Comprueba el acceso, la configuración y la conexión.";

/** S01 · Acceso y preparación: inicio de sesión nativo con MFA TOTP, selección de
 * cuenta y preparación derivada de datos descargados. */
export default function AccessPage() {
  const navigate = useNavigate();
  const onboarding = useOptionalOnboarding();
  const authGate = useOptionalAuthGate();
  const [phase, setPhase] = useState<Phase>(() =>
    authGate?.core && !authGate.core.signedIn ? "ready" : "loading",
  );
  const [core, setCore] = useState<CoreStatus | null>(() => authGate?.core ?? null);
  const [accounts, setAccounts] = useState<AccountChoice[]>([]);
  const [accountsLoaded, setAccountsLoaded] = useState(false);
  const [accountLabel, setAccountLabel] = useState<string | null>(null);
  const [context, setContext] = useState<BookingContext | null>(null);
  const [ruleCount, setRuleCount] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [mfaPending, setMfaPending] = useState<MfaPendingState | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [signedInDisplayName, setSignedInDisplayName] = useState("");

  const identifierId = useId();
  const passwordId = useId();
  const otpId = useId();
  const otpHintId = useId();

  const identifierInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const otpInputRef = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);

  const refresh = useCallback(async () => {
    if (busyRef.current) return;
    const request = ++generation.current;
    try {
      const status = await getCoreStatus();
      if (request !== generation.current) return;
      setCore(status);
      if (status.signedIn && !status.accountId) {
        const choices = await listAccounts().catch(() => null);
        if (request === generation.current && choices) {
          setAccounts(choices);
          setAccountsLoaded(true);
        }
      } else {
        setAccountsLoaded(false);
      }
      if (status.accountId) {
        const [screen, booking, rules] = await Promise.all([
          getAccountView().catch(() => null),
          getBookingContext().catch(() => null),
          listRules().catch(() => null),
        ]);
        if (request !== generation.current) return;
        setAccountLabel(screen?.account?.displayName ?? null);
        setContext(booking);
        setRuleCount(rules ? rules.length : null);
      } else {
        setAccountLabel(null);
        setContext(null);
        setRuleCount(null);
      }
      setPhase("ready");
    } catch {
      if (request === generation.current) setPhase("error");
    }
  }, []);

  const ready = core?.signedIn && core.accountId && core.access === "active";
  const initialSyncing = Boolean(
    ready &&
      !accountLabel &&
      (!core?.sync?.cursorReady ||
        core?.sync?.snapshotPending ||
        (core?.sync && core.sync.phase !== "idle")),
  );

  useEffect(() => {
    mountedRef.current = true;
    void refresh();
    const timer = window.setInterval(() => void refresh(), initialSyncing ? 1500 : 5000);
    return () => {
      mountedRef.current = false;
      generation.current += 1;
      window.clearInterval(timer);
    };
  }, [refresh, initialSyncing]);

  useEffect(() => {
    if (mfaPending) {
      otpInputRef.current?.focus();
    }
  }, [mfaPending]);

  async function activateAndSync(accountId: string) {
    await activateAccount(accountId);
  }

  async function finishAuthentication(choices: AccountChoice[], displayName: string) {
    setMfaPending(null);
    setMfaCode("");
    setPassword("");
    setShowPassword(false);
    setAccounts(choices);
    setAccountsLoaded(true);
    if (choices.length === 0) {
      await authGate?.refreshCore();
      navigate("/registro", {
        replace: true,
        state: { displayName },
      });
      return;
    }
    const activeChoices = choices.filter((item) => item.status === "active");
    if (activeChoices.length === 1) {
      await activateAndSync(activeChoices[0].id);
    }
  }

  async function runAction(
    name: string,
    work: () => Promise<void>,
    options?: { success?: string; onError?: (err: unknown) => void },
  ) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(name);
    setMessage(null);
    setErrorMessage(null);
    let caught: unknown = null;
    let failed = false;
    try {
      await work();
      if (options?.success) setMessage(options.success);
    } catch (err) {
      failed = true;
      caught = err;
      setErrorMessage(extractIdentityErrorMessage(err, DEFAULT_ACTION_ERROR));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(null);
    }
    if (authGate) {
      await authGate.refreshCore();
      if (!mountedRef.current) return;
    }
    await refresh();
    if (!mountedRef.current) return;
    onboarding?.refreshAccount();
    if (failed) {
      options?.onError?.(caught);
    }
  }

  function handleLoginSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current || !core?.configured) return;

    const cleanIdentifier = identifier.trim();
    const submittedPassword = password;
    setPassword("");
    setShowPassword(false);

    if (!cleanIdentifier || !submittedPassword) {
      setErrorMessage("Ingresa tu usuario y contraseña.");
      if (!cleanIdentifier) {
        identifierInputRef.current?.focus();
      } else {
        passwordInputRef.current?.focus();
      }
      return;
    }

    void runAction(
      "login",
      async () => {
        const outcome = await loginWithCredentials(cleanIdentifier, submittedPassword);
        if (outcome.status === "mfa_required") {
          setMfaCode("");
          setMfaPending({ methods: outcome.methods, expiresAt: outcome.expiresAt });
          return;
        }
        setSignedInDisplayName(outcome.displayName);
        await finishAuthentication(outcome.accounts, outcome.displayName);
      },
      {
        onError: (err) => {
          if (extractIdentityErrorCode(err) === "VALIDATION_ERROR") {
            window.requestAnimationFrame(() => passwordInputRef.current?.focus());
          }
        },
      },
    );
  }

  function handleMfaSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current || !core?.configured) return;

    const cleanCode = mfaCode.replace(/\D/g, "");
    if (cleanCode.length !== 6) {
      setErrorMessage("Ingresa el código de 6 dígitos de tu aplicación autenticadora.");
      otpInputRef.current?.focus();
      return;
    }

    void runAction(
      "mfa",
      async () => {
        const outcome = await completeMfa(cleanCode);
        if (outcome.status === "authenticated") {
          setSignedInDisplayName(outcome.displayName);
          await finishAuthentication(outcome.accounts, outcome.displayName);
        }
      },
      {
        onError: (err) => {
          setMfaCode("");
          if (extractIdentityErrorCode(err) === "VALIDATION_ERROR") {
            setMfaPending(null);
            window.requestAnimationFrame(() => passwordInputRef.current?.focus());
          } else {
            window.requestAnimationFrame(() => otpInputRef.current?.focus());
          }
        },
      },
    );
  }

  function handleReturnToLogin() {
    if (busyRef.current) return;
    setMfaPending(null);
    setMfaCode("");
    setPassword("");
    setShowPassword(false);
    setErrorMessage(null);
    setMessage(null);
    window.requestAnimationFrame(() => identifierInputRef.current?.focus());
  }

  if (phase === "loading") {
    return (
      <div className="state-block" role="status">
        <CircleNotch size={24} className="spin" aria-hidden="true" />
        <p>Comprobando el acceso local…</p>
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className="state-block" role="alert">
        <p>No se pudo leer el estado de acceso local.</p>
        <button type="button" className="btn" onClick={() => void refresh()}>Reintentar</button>
      </div>
    );
  }

  if (
    !busy &&
    core?.signedIn &&
    !core.accountId &&
    accountsLoaded &&
    accounts.length === 0
  ) {
    return (
      <Navigate
        to="/registro"
        replace
        state={{ displayName: signedInDisplayName }}
      />
    );
  }

  const accountReady = ready;
  const isImmersive = !core?.signedIn || !core.accountId;

  const hasAccessNotices = Boolean(
    message ||
      errorMessage ||
      (core && !core.configured) ||
      (core?.signedIn && (core.access === "revoked" || core.access === "inactive")) ||
      core?.outcome === "offline" ||
      core?.outcome === "recovery_required",
  );

  const accessNotices = (
    <>
      {message && (
        <div className="notice" role="status">
          <p>{message}</p>
        </div>
      )}
      {errorMessage && (
        <div className="notice notice--danger" role="alert">
          <Warning size={18} aria-hidden="true" />
          <p>{errorMessage}</p>
        </div>
      )}
      {core && !core.configured && (
        <div className="notice" role="alert">
          <p>
            El servicio remoto no está configurado en este equipo.{" "}
            {import.meta.env.DEV
              ? "El diagnóstico sigue disponible en Desarrollo."
              : "Puedes revisar el estado en Diagnóstico técnico."}
          </p>
        </div>
      )}
      {core?.signedIn && core.access === "revoked" && (
        <div className="notice" role="alert">
          <Warning size={18} aria-hidden="true" />
          <p>El acceso fue revocado. Los datos y pendientes se conservan; al reconectar se aplicará la política de acceso vigente.</p>
        </div>
      )}
      {core?.signedIn && core.access === "inactive" && (
        <div className="notice" role="alert">
          <Warning size={18} aria-hidden="true" />
          <p>La cuenta está inactiva. Revisa la configuración de la cuenta cuando tengas conexión.</p>
        </div>
      )}
      {core?.outcome === "offline" && (
        <div className="notice">
          <p>Sin conexión: trabajas con los últimos permisos válidos. Los cambios de permiso requieren conexión.</p>
        </div>
      )}
      {core?.outcome === "recovery_required" && (
        <div className="notice" role="alert">
          <Warning size={18} aria-hidden="true" />
          <p>Se requiere recuperar la vista local. Conéctate para recuperarla; los datos locales y pendientes no se borran.</p>
        </div>
      )}
    </>
  );

  const authForms = !core?.signedIn ? (
    mfaPending ? (
      <form
        className={isImmersive ? "fields access-form auth-access-form" : "fields access-form"}
        onSubmit={handleMfaSubmit}
        noValidate
      >
        <div className="access-mfa-header">
          <ShieldCheck size={18} aria-hidden="true" />
          <p className="text-strong">Verificación en dos pasos</p>
        </div>
        <div className="field">
          <label htmlFor={otpId}>Código de verificación</label>
          <p id={otpHintId} className="small muted">
            Ingresa el código de 6 dígitos de tu aplicación autenticadora.
          </p>
          <input
            ref={otpInputRef}
            id={otpId}
            name="otp"
            type="text"
            className="access-otp-input"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            enterKeyHint="done"
            required
            disabled={!!busy || !core?.configured}
            aria-describedby={otpHintId}
            value={mfaCode}
            onChange={(event) =>
              setMfaCode(event.target.value.replace(/\D/g, "").slice(0, 6))
            }
          />
        </div>
        <div className="toolbar">
          <button
            type="submit"
            className={isImmersive ? "btn btn--primary auth-submit-btn" : "btn btn--primary"}
            disabled={!!busy || !core?.configured}
          >
            {busy === "mfa"
              ? <CircleNotch size={16} className="spin" aria-hidden="true" />
              : <ShieldCheck size={16} aria-hidden="true" />}
            {busy === "mfa" ? "Verificando…" : "Verificar código"}
          </button>
          <button
            type="button"
            className="btn"
            disabled={!!busy}
            onClick={handleReturnToLogin}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Volver al inicio de sesión
          </button>
        </div>
      </form>
    ) : (
      <form
        className={isImmersive ? "fields access-form auth-access-form" : "fields access-form"}
        onSubmit={handleLoginSubmit}
        noValidate
      >
        <div className="field">
          <label htmlFor={identifierId}>Usuario o correo electrónico</label>
          <input
            ref={identifierInputRef}
            id={identifierId}
            name="username"
            type="text"
            autoComplete="username"
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            enterKeyHint="next"
            required
            disabled={!!busy || !core?.configured}
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={passwordId}>Contraseña</label>
          <div className="access-password-field">
            <input
              ref={passwordInputRef}
              id={passwordId}
              name="password"
              type={showPassword ? "text" : "password"}
              className="access-password-input"
              autoComplete="current-password"
              enterKeyHint="done"
              required
              disabled={!!busy || !core?.configured}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button
              type="button"
              className="access-password-toggle"
              aria-pressed={showPassword}
              aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
              disabled={!!busy || !core?.configured}
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword
                ? <EyeSlash size={16} aria-hidden="true" />
                : <Eye size={16} aria-hidden="true" />}
            </button>
          </div>
        </div>
        <div className="toolbar">
          <button
            type="submit"
            className={isImmersive ? "btn btn--primary auth-submit-btn" : "btn btn--primary"}
            disabled={!!busy || !core?.configured}
          >
            {busy === "login"
              ? <CircleNotch size={16} className="spin" aria-hidden="true" />
              : <SignIn size={16} aria-hidden="true" />}
            {busy === "login" ? "Iniciando sesión…" : "Iniciar sesión"}
          </button>
        </div>
      </form>
    )
  ) : (
    <div className="toolbar">
      <p className="muted">
        {core.accountId
          ? `Cuenta activa${accountLabel ? `: ${accountLabel}` : ""}.`
          : "Sesión iniciada. Elige la cuenta de esta consulta."}
      </p>
      <button
        type="button"
        className="btn"
        disabled={!!busy}
        onClick={() =>
          void runAction("logout", async () => {
            await logout();
            clearWizardRole();
            setAccounts([]);
            setAccountsLoaded(false);
            setContext(null);
            setMfaPending(null);
            setMfaCode("");
            setPassword("");
            setShowPassword(false);
            setSignedInDisplayName("");
          })
        }
      >
        <SignOut size={16} aria-hidden="true" />
        {busy === "logout" ? "Cerrando sesión…" : "Cerrar sesión local"}
      </button>
    </div>
  );

  const accountChoicesList = accounts.length > 0 && (
    <ul className="stack-list stack-list--compact stack-list--mt">
      {accounts.map((account) => (
        <li key={account.id}>
          <button
            type="button"
            className={core?.accountId ? "btn" : "btn btn--primary"}
            disabled={!!busy || account.status !== "active"}
            onClick={() =>
              void runAction(
                "activate",
                () => activateAndSync(account.id),
                { success: "Cuenta activada. Preparando los datos iniciales." },
              )
            }
          >
            {account.displayName}
            {account.id === core?.accountId ? " · Actual" : ""}
            {account.status !== "active" && " (inactiva)"}
          </button>
        </li>
      ))}
    </ul>
  );

  if (isImmersive) {
    return (
      <>
        <section className="auth-card" aria-labelledby="acceso-titulo">
          <div className="auth-card__head">
            <h1 id="acceso-titulo" className="auth-card__title">
              {core?.signedIn
                ? "Elige o crea tu consulta"
                : mfaPending
                  ? "Verifica tu identidad"
                  : "Inicia sesión en Nightingale"}
            </h1>
            <p className="auth-card__subtitle">
              {core?.signedIn
                ? "Activa una cuenta autorizada o configura tu consulta para empezar."
                : mfaPending
                  ? "Completa el segundo paso para abrir tu consulta en este equipo."
                  : "Accede con tu usuario y contraseña para abrir tu consulta local."}
            </p>
          </div>
          {hasAccessNotices && <div className="auth-card__notice-stack">{accessNotices}</div>}
          {authForms}
          {accountChoicesList}
          {!core?.signedIn && !mfaPending && (
            <div className="auth-access-switch">
              <p className="auth-access-switch__copy">¿Aún no tienes cuenta?</p>
              <Link to="/registro" className="btn auth-access-cta">
                <UserPlus size={16} aria-hidden="true" />
                Crear cuenta
              </Link>
            </div>
          )}
          {core?.signedIn && !core.accountId && (
            <div className="auth-access-switch">
              <p className="auth-access-switch__copy">¿Necesitas crear una consulta nueva?</p>
              <Link
                to="/registro"
                state={{ displayName: signedInDisplayName }}
                className="btn auth-access-cta"
              >
                <UserPlus size={16} aria-hidden="true" />
                Abrir registro guiado
              </Link>
            </div>
          )}
        </section>
        <p className="auth-access-footer">
          Tus datos locales se conservan en este equipo.{" "}
          {import.meta.env.DEV ? (
            <Link to="/desarrollo">Desarrollo</Link>
          ) : (
            <Link to="/diagnostico">Diagnóstico técnico</Link>
          )}
        </p>
      </>
    );
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-heading">Acceso y preparación</h1>
          <p className="muted">
            {accountReady
              ? `Acceso activo${accountLabel ? ` · ${accountLabel}` : ""}. Los datos locales y los pendientes se conservan.`
              : "Inicia sesión y activa una cuenta autorizada para trabajar con esta consulta."}
          </p>
        </div>
        {ready && (
          <button type="button" className="btn btn--primary" onClick={() => navigate("/agenda")}>
            Ir a la agenda
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        )}
      </div>

      {accessNotices}

      {/* Acceso */}
      <section className="card card--padded" aria-labelledby="acceso-titulo">
        <h2 id="acceso-titulo" className="section-heading section-heading--spaced">Acceso</h2>
        {authForms}
        {accountChoicesList}
      </section>

      {/* Preparación */}
      {ready && (
        <section className="card card--padded" aria-labelledby="preparacion-titulo">
          <h2 id="preparacion-titulo" className="section-heading section-heading--spaced">Preparación de la consulta</h2>
          {initialSyncing ? (
            <div className="prep-step" role="status">
              <CircleNotch size={18} className="spin" aria-hidden="true" />
              <div>
                <p className="text-strong">Descargando datos iniciales de la consulta…</p>
                <p className="small muted">Puedes entrar a la agenda en cualquier momento mientras termina la descarga.</p>
              </div>
            </div>
          ) : (
            <ul className="stack-list stack-list--compact">
              <PreparationStep
                ok={Boolean(accountLabel)}
                title={`Cuenta y zona${context ? ` (${context.timeZone})` : ""}`}
                detail={accountLabel ? `Cuenta activa: ${accountLabel}` : "Sin datos de cuenta descargados."}
              />
              <PreparationStep
                ok={(context?.professionals.length ?? 0) > 0}
                title="Perfil profesional"
                detail={`${context?.professionals.length ?? 0} profesional(es) en el contexto local.`}
              />
              <PreparationStep
                ok={(context?.offers.length ?? 0) > 0}
                title="Servicios y ofertas"
                detail={`${context?.offers.length ?? 0} oferta(s) de servicio disponibles.`}
              />
              <PreparationStep
                ok={(ruleCount ?? 0) > 0}
                title="Horario semanal"
                detail={ruleCount === null ? "Sin datos de horario descargados." : `${ruleCount} regla(s) de horario activas.`}
              />
            </ul>
          )}
          <p className="small muted card-footnote">
            La gestión detallada de cuenta, servicios y horarios vive en{" "}
            <Link to="/configuracion">Configuración</Link>
            {import.meta.env.DEV ? (
              <>
                {" "}
                (también disponible en <Link to="/desarrollo">Desarrollo</Link>)
              </>
            ) : null}
            . No hace falta completar nada más para abrir la agenda.
          </p>
          {onboarding?.isEligible && (
            <div className="toolbar stack-list--mt">
              <button
                type="button"
                className="btn"
                onClick={onboarding.openWizard}
              >
                <Compass size={16} aria-hidden="true" />
                Abrir guía rápida
              </button>
            </div>
          )}
        </section>
      )}
    </>
  );
}

function PreparationStep({ ok, title, detail }: { ok: boolean; title: string; detail: string }) {
  return (
    <li className="prep-step">
      {ok
        ? <CheckCircle size={18} aria-hidden="true" className="prep-step-icon prep-step-icon--ok" />
        : <Warning size={18} aria-hidden="true" className="prep-step-icon prep-step-icon--pending" />}
      <div>
        <p className="text-strong">{title}</p>
        <p className="small muted">{detail}</p>
      </div>
    </li>
  );
}

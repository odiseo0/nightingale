import { type FormEvent, useEffect, useId, useState } from "react";
import {
  activateAccount,
  completeMfa,
  extractIdentityErrorCode,
  extractIdentityErrorMessage,
  getCoreStatus,
  listAccounts,
  loginWithCredentials,
  logout,
  syncNow,
  type AccountChoice,
  type CoreStatus,
} from "./shared/api/identity";
import {
  subscribeAccountChanges,
  subscribeOutboxChanges,
  subscribeSyncUpdates,
} from "./shared/api/sync-events";

export default function CorePanel() {
  const [view, setView] = useState<CoreStatus | null>(null);
  const [accounts, setAccounts] = useState<AccountChoice[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [mfaPending, setMfaPending] = useState(false);
  const [mfaCode, setMfaCode] = useState("");

  const identifierId = useId();
  const passwordId = useId();
  const otpId = useId();

  useEffect(() => {
    let current = true;
    let gen = 0;
    const refresh = () => {
      const req = ++gen;
      return getCoreStatus()
        .then((value) => {
          if (current && req === gen) setView(value);
        })
        .catch(() => {
          if (current && req === gen) setErrorMessage("No se pudo leer el estado de acceso.");
        });
    };
    void refresh();
    const onChange = () => {
      void refresh();
    };
    const offSync = subscribeSyncUpdates(onChange);
    const offOutbox = subscribeOutboxChanges(onChange);
    const offAccount = subscribeAccountChanges(onChange);
    return () => {
      current = false;
      offSync();
      offOutbox();
      offAccount();
    };
  }, []);

  async function act(name: string, work: () => Promise<unknown>, onError?: (err: unknown) => void) {
    setBusy(name);
    setErrorMessage(null);
    try {
      await work();
      setView(await getCoreStatus());
    } catch (err) {
      onError?.(err);
      setErrorMessage(
        extractIdentityErrorMessage(
          err,
          "No se pudo completar la acción. Comprueba el acceso, la configuración y la conexión.",
        ),
      );
      await getCoreStatus().then(setView).catch(() => {});
    } finally {
      setBusy(null);
    }
  }

  function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanId = identifier.trim();
    const submittedPassword = password;
    setPassword("");
    if (!cleanId || !submittedPassword) {
      setErrorMessage("Ingresa tu usuario y contraseña.");
      return;
    }
    void act("login", async () => {
      const outcome = await loginWithCredentials(cleanId, submittedPassword);
      if (outcome.status === "mfa_required") {
        setMfaCode("");
        setMfaPending(true);
        return;
      }
      setMfaPending(false);
      setMfaCode("");
      setAccounts(outcome.accounts);
    });
  }

  function handleMfa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanCode = mfaCode.replace(/\D/g, "");
    if (cleanCode.length !== 6) {
      setErrorMessage("Ingresa el código de 6 dígitos.");
      return;
    }
    void act(
      "mfa",
      async () => {
        const outcome = await completeMfa(cleanCode);
        if (outcome.status === "authenticated") {
          setMfaPending(false);
          setMfaCode("");
          setAccounts(outcome.accounts);
        }
      },
      (err) => {
        setMfaCode("");
        if (extractIdentityErrorCode(err) === "VALIDATION_ERROR") {
          setMfaPending(false);
        }
      },
    );
  }

  const outbox = view?.sync?.outbox;
  let label = "Sin sesión";
  if (view?.signedIn) {
    label = !view.accountId ? "Elige una cuenta" : "Estado local disponible";
    if (view.sync && view.sync.phase !== "idle") label = "Sincronizando";
    else if (view.access === "revoked" || view.access === "inactive" || view.outcome === "access_denied") label = "Acceso denegado";
    else if (view.outcome === "offline") label = "Sin conexión; se conserva el trabajo local";
    else if (view.outcome === "failed" || view.outcome === "retry_waiting") label = "Servicio no disponible; puedes reintentar";
    else if (outbox && (outbox.conflicts + outbox.rejected + outbox.reviewRequired + outbox.otherEpoch > 0)) label = "Hay operaciones que requieren revisión";
    else if (outbox && (outbox.pending + outbox.unknown + outbox.retryable + outbox.inFlight > 0)) label = "Hay operaciones pendientes";
    else if (view.outcome === "complete") label = "Descarga completada";
    else if (view.outcome === "recovery_required") label = "Se requiere recuperar la vista local";
  }

  return (
    <section aria-labelledby="core-heading" className="fields">
      <h2 id="core-heading" className="section-heading">Acceso y sincronización</h2>
      <p role="status">
        {busy === "login" ? "Validando credenciales…" : busy === "mfa" ? "Verificando código…" : label}
      </p>
      {view && !view.configured && <p>La API de desarrollo aún no está configurada. El diagnóstico local sigue disponible.</p>}
      {!view?.signedIn ? (
        mfaPending ? (
          <form className="fields access-form" onSubmit={handleMfa} noValidate>
            <div className="field">
              <label htmlFor={otpId}>Código de verificación</label>
              <input
                id={otpId}
                name="otp"
                type="text"
                className="access-otp-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                disabled={!!busy || !view?.configured}
                value={mfaCode}
                onChange={(event) => setMfaCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              />
            </div>
            <div className="toolbar">
              <button type="submit" className="btn btn--primary" disabled={!!busy || !view?.configured}>
                Verificar código
              </button>
              <button
                type="button"
                className="btn"
                disabled={!!busy}
                onClick={() => {
                  setMfaPending(false);
                  setMfaCode("");
                  setErrorMessage(null);
                }}
              >
                Volver
              </button>
            </div>
          </form>
        ) : (
          <form className="fields access-form" onSubmit={handleLogin} noValidate>
            <div className="field">
              <label htmlFor={identifierId}>Usuario o correo</label>
              <input
                id={identifierId}
                name="username"
                type="text"
                autoComplete="username"
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                required
                disabled={!!busy || !view?.configured}
                value={identifier}
                onChange={(event) => setIdentifier(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={passwordId}>Contraseña</label>
              <input
                id={passwordId}
                name="password"
                type="password"
                autoComplete="current-password"
                required
                disabled={!!busy || !view?.configured}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
            <div className="toolbar">
              <button type="submit" className="btn btn--primary" disabled={!!busy || !view?.configured}>
                Iniciar sesión
              </button>
            </div>
          </form>
        )
      ) : null}
      <div className="toolbar">
        {view?.signedIn && (
          <>
            <button type="button" className="btn" disabled={!!busy} onClick={() => void act("accounts", async () => setAccounts(await listAccounts()))}>
              Elegir cuenta
            </button>
            <button type="button" className="btn" disabled={!!busy || !view.accountId || !view.configured} onClick={() => void act("sync", syncNow)}>
              Sincronizar ahora
            </button>
          </>
        )}
        {view?.configured && (
          <button
            type="button"
            className="btn"
            disabled={!!busy}
            onClick={() =>
              void act("logout", async () => {
                await logout();
                setAccounts([]);
                setMfaPending(false);
                setMfaCode("");
                setPassword("");
              })
            }
          >
            Cerrar sesión local
          </button>
        )}
      </div>
      {accounts.length > 0 && (
        <ul className="stack-list stack-list--compact">
          {accounts.map((account) => (
            <li key={account.id}>
              <button
                type="button"
                className="btn"
                disabled={!!busy || account.status !== "active"}
                onClick={() =>
                  void act("activate", async () => {
                    await activateAccount(account.id);
                    setAccounts([]);
                  })
                }
              >
                {account.displayName}{account.id === view?.accountId ? " · Actual" : ""}
              </button>
            </li>
          ))}
        </ul>
      )}
      {outbox && (
        <dl className="fact-grid">
          <div><dt>Pendientes</dt><dd>{outbox.pending + outbox.retryable + outbox.unknown + outbox.inFlight}</dd></div>
          <div><dt>Conflictos</dt><dd>{outbox.conflicts}</dd></div>
          <div><dt>Rechazos y revisiones</dt><dd>{outbox.rejected + outbox.reviewRequired + outbox.otherEpoch}</dd></div>
        </dl>
      )}
      {!!view?.reviews.length && (
        <ul aria-label="Operaciones para revisión" className="stack-list stack-list--compact">
          {view.reviews.map((row) => (
            <li key={row.operationId}><code>{row.operationId}</code> · {row.status}{row.code ? ` · ${row.code}` : ""}</li>
          ))}
        </ul>
      )}
      <p>Las operaciones pendientes conservan su estado hasta que la API confirme el resultado.</p>
      {view?.lastSyncAt != null && <p>Último intercambio en esta ejecución (UTC): {new Date(view.lastSyncAt).toISOString()}</p>}
      {errorMessage && <p role="alert">{errorMessage}</p>}
    </section>
  );
}

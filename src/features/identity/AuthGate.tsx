import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { CircleNotch, Warning } from "@phosphor-icons/react";
import AppLayout from "../../app/AppLayout";
import { getCoreStatus, type CoreStatus } from "../../shared/api/identity";
import { subscribeAccountChanges, subscribeSyncUpdates } from "../../shared/api/sync-events";
import { clearSensitiveSessionStorage } from "../../shared/ui/session-storage";
import { resolveAuthGateMode } from "./auth-gate-logic";
import AuthShell from "./AuthShell";

export interface AuthGateContextValue {
  core: CoreStatus | null;
  refreshCore: () => Promise<CoreStatus | null>;
}

export const AuthGateContext = createContext<AuthGateContextValue | null>(null);

export function useOptionalAuthGate(): AuthGateContextValue | null {
  return useContext(AuthGateContext);
}

const loadingFallback = (
  <div className="state-block" role="status" aria-live="polite">
    <CircleNotch size={24} className="spin" aria-hidden="true" />
    <p className="muted">Cargando vista…</p>
  </div>
);

export default function AuthGate() {
  const location = useLocation();
  const [core, setCore] = useState<CoreStatus | null>(null);
  const [loadError, setLoadError] = useState(false);
  const generation = useRef(0);

  const refreshCore = useCallback(async (): Promise<CoreStatus | null> => {
    const request = ++generation.current;
    try {
      const status = await getCoreStatus();
      if (request !== generation.current) return null;
      if (!status.signedIn) {
        clearSensitiveSessionStorage();
      }
      setCore(status);
      setLoadError(false);
      return status;
    } catch {
      if (request === generation.current) {
        setLoadError(true);
      }
      return null;
    }
  }, []);

  useEffect(() => {
    void refreshCore();
    const offAccount = subscribeAccountChanges(() => {
      void refreshCore();
    });
    const offSync = subscribeSyncUpdates(() => {
      void refreshCore();
    });
    return () => {
      generation.current += 1;
      offAccount();
      offSync();
    };
  }, [refreshCore]);

  const handleRetry = useCallback(() => {
    setLoadError(false);
    void refreshCore();
  }, [refreshCore]);

  const handleAuthChanged = useCallback(() => {
    void refreshCore();
  }, [refreshCore]);

  const contextValue = useMemo<AuthGateContextValue>(
    () => ({ core, refreshCore }),
    [core, refreshCore],
  );

  if (loadError && core === null) {
    return (
      <AuthGateContext.Provider value={contextValue}>
        <AuthShell core={null} variant="default">
          <section className="auth-card" role="alert">
            <div className="auth-card__head">
              <Warning size={24} aria-hidden="true" />
              <h1 className="auth-card__title">No se pudo iniciar</h1>
              <p className="auth-card__subtitle">
                No se pudo comprobar el estado local de Nightingale.
              </p>
            </div>
            <button
              type="button"
              className="btn btn--primary auth-submit-btn"
              onClick={handleRetry}
            >
              Reintentar
            </button>
          </section>
        </AuthShell>
      </AuthGateContext.Provider>
    );
  }

  const decision = resolveAuthGateMode(core, location.pathname, import.meta.env.DEV);

  if (decision.mode === "loading") {
    return (
      <AuthGateContext.Provider value={contextValue}>
        <main className="auth-shell auth-shell--loading" role="status" aria-live="polite">
          <CircleNotch size={24} className="spin" aria-hidden="true" />
          <p className="muted">Cargando Nightingale…</p>
        </main>
      </AuthGateContext.Provider>
    );
  }

  if (decision.mode === "redirect") {
    return (
      <AuthGateContext.Provider value={contextValue}>
        <Navigate to={decision.to} replace />
      </AuthGateContext.Provider>
    );
  }

  if (decision.mode === "auth_shell") {
    return (
      <AuthGateContext.Provider value={contextValue}>
        <AuthShell core={core}>
          <Suspense fallback={loadingFallback}>
            <Outlet />
          </Suspense>
        </AuthShell>
      </AuthGateContext.Provider>
    );
  }

  return (
    <AuthGateContext.Provider value={contextValue}>
      <AppLayout initialCore={core} onAuthChanged={handleAuthChanged} />
    </AuthGateContext.Provider>
  );
}

import { type ReactNode, useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowLeft, Code, Wrench } from "@phosphor-icons/react";
import ToastHost from "../../components/primitives/ToastHost";
import type { CoreStatus } from "../../shared/api/identity";
import { isRegistrationRoute } from "./auth-gate-logic";

interface AuthShellProps {
  core: CoreStatus | null;
  variant?: "default" | "wizard" | "wide";
  children: ReactNode;
}

function titleForPath(pathname: string): string {
  if (/^\/registro(\/|$)/.test(pathname)) return "Crear cuenta · Nightingale";
  if (/^\/diagnostico(\/|$)/.test(pathname)) return "Diagnóstico · Nightingale";
  if (/^\/desarrollo(\/|$)/.test(pathname)) return "Desarrollo · Nightingale";
  return "Acceso · Nightingale";
}

export default function AuthShell({ core, variant, children }: AuthShellProps) {
  const location = useLocation();
  const isAccessView = /^\/acceso(\/|$)/.test(location.pathname);
  const isSupportView = /^\/(diagnostico|desarrollo)(\/|$)/.test(location.pathname);
  const isRegisterView = isRegistrationRoute(location.pathname);

  useEffect(() => {
    document.title = titleForPath(location.pathname);
  }, [location.pathname]);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [location.pathname]);

  const isWideLayout = variant === "wide" || (!variant && isSupportView);
  const isWizardLayout =
    variant === "wizard" ||
    (!variant && (isRegisterView || Boolean(core?.signedIn && !core.accountId)));

  const containerClass = isWideLayout
    ? "auth-shell__container auth-shell__container--wide"
    : isWizardLayout
      ? "auth-shell__container auth-shell__container--wizard"
      : "auth-shell__container";

  return (
    <div className={isRegisterView ? "auth-shell auth-shell--wizard" : "auth-shell"}>
      <a href="#contenido" className="skip-link">
        Ir al contenido
      </a>
      <header className="auth-shell__header">
        {isAccessView ? (
          <div className="auth-shell__brand">
            <span className="app-brand-mark" aria-hidden="true">
              N
            </span>
            <span>Nightingale</span>
          </div>
        ) : (
          <Link to="/acceso" className="auth-shell__brand" aria-label="Nightingale · Acceso">
            <span className="app-brand-mark" aria-hidden="true">
              N
            </span>
            <span>Nightingale</span>
          </Link>
        )}
        <nav className="auth-shell__nav" aria-label="Soporte y acceso">
          {isSupportView ? (
            <Link to="/acceso" className="btn btn--subtle auth-shell__nav-link">
              <ArrowLeft size={16} aria-hidden="true" />
              <span>Volver a acceso</span>
            </Link>
          ) : (
            <>
              <Link to="/diagnostico" className="btn btn--subtle auth-shell__nav-link">
                <Wrench size={16} aria-hidden="true" />
                <span>Diagnóstico</span>
              </Link>
              {import.meta.env.DEV && (
                <Link to="/desarrollo" className="btn btn--subtle auth-shell__nav-link">
                  <Code size={16} aria-hidden="true" />
                  <span>Desarrollo</span>
                </Link>
              )}
            </>
          )}
        </nav>
      </header>
      <main id="contenido" className="auth-shell__main" tabIndex={-1}>
        <div className={containerClass}>{children}</div>
      </main>
      <ToastHost />
    </div>
  );
}

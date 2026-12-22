import type { CoreStatus } from "../../shared/api/identity";

export type AuthGateDecision =
  | { mode: "loading" }
  | { mode: "redirect"; to: string }
  | { mode: "auth_shell" }
  | { mode: "app_layout" };

export function isAuthRoute(pathname: string): boolean {
  return /^\/(acceso|registro)(\/|$)/.test(pathname);
}

export function isRegistrationRoute(pathname: string): boolean {
  return /^\/registro(\/|$)/.test(pathname);
}

export function isPreAuthSupportRoute(pathname: string, isDev: boolean): boolean {
  return (
    /^\/diagnostico(\/|$)/.test(pathname) ||
    (isDev && /^\/desarrollo(\/|$)/.test(pathname))
  );
}

/**
 * Decides whether to show the immersive AuthShell or the operational AppLayout.
 * Reads strictly from local SQLite status (`CoreStatus`) so offline boots with an
 * already-activated account enter AppLayout without touching the network.
 */
export function resolveAuthGateMode(
  core: CoreStatus | null,
  pathname: string,
  isDev: boolean,
): AuthGateDecision {
  if (core === null) {
    return { mode: "loading" };
  }
  if (isRegistrationRoute(pathname)) {
    return { mode: "auth_shell" };
  }
  if (!core.signedIn || !core.accountId) {
    if (isAuthRoute(pathname) || isPreAuthSupportRoute(pathname, isDev)) {
      return { mode: "auth_shell" };
    }
    return { mode: "redirect", to: "/acceso" };
  }
  return { mode: "app_layout" };
}

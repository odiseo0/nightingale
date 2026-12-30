import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowsClockwise,
  BookOpenText,
  CalendarBlank,
  CalendarPlus,
  CaretLeft,
  CaretUpDown,
  ChartBar,
  Check,
  CircleNotch,
  Gear,
  MagnifyingGlass,
  Package,
  Plus,
  Question,
  Receipt,
  SignIn,
  SquaresFour,
  UserPlus,
  Users,
  X,
} from "@phosphor-icons/react";
import CommandPalette from "../features/search/CommandPalette";
import { buildPaletteQuickActions } from "../features/search/patient-search";
import Modal from "../components/primitives/Modal";
import ToastHost from "../components/primitives/ToastHost";
import HelpOnboardingHub from "../features/onboarding/HelpOnboardingHub";
import { OnboardingProvider } from "../features/onboarding/OnboardingContext";
import SpotlightTour from "../features/onboarding/SpotlightTour";
import WelcomeWizardModal from "../features/onboarding/WelcomeWizardModal";
import {
  extractIdentityErrorMessage,
  listLocalAccounts,
  switchAccount,
  type CoreStatus,
  type LocalAccountSummary,
} from "../shared/api/identity";
import { listCatalog } from "../shared/api/services";
import { showToast } from "../shared/ui/toast";
import { activeWorkArea, breadcrumbFor, identitySummary } from "./navigation";
import { SessionAccessProvider, useSessionAccess } from "./SessionAccessContext";

interface AppLayoutProps {
  initialCore?: CoreStatus | null;
  onAuthChanged?: () => void;
}

export default function AppLayout({ initialCore = null, onAuthChanged }: AppLayoutProps = {}) {
  return (
    <SessionAccessProvider initialCore={initialCore} onAuthChanged={onAuthChanged}>
      <AppLayoutContent />
    </SessionAccessProvider>
  );
}

function AppLayoutContent() {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    accountScreen,
    attentionCount,
    signedIn,
    accessStatus,
    coreAccountId,
    canReadInventory,
    canManageInventory,
    canReadBilling,
    refreshSession,
    updatePreferences,
  } = useSessionAccess();
  const account = accountScreen?.account ?? null;
  const sessionActive = Boolean(signedIn && coreAccountId && accessStatus === "active");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpNavigating, setHelpNavigating] = useState(false);
  const [desktopCreateOpen, setDesktopCreateOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [localAccounts, setLocalAccounts] = useState<LocalAccountSummary[]>([]);
  const [localAccountsState, setLocalAccountsState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [accountSwitchBusy, setAccountSwitchBusy] = useState<string | null>(null);
  const [accountSwitchError, setAccountSwitchError] = useState<string | null>(null);
  const desktopCreateWrapRef = useRef<HTMLDivElement>(null);
  const desktopCreateMenuRef = useRef<HTMLDivElement>(null);
  const desktopCreateTriggerRef = useRef<HTMLButtonElement>(null);
  const accountMenuWrapRef = useRef<HTMLDivElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const accountMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const paletteTriggerRef = useRef<HTMLButtonElement>(null);
  const [phoneMenu, setPhoneMenu] = useState<"create" | "more" | null>(null);
  const [bookableState, setBookableState] = useState<{ accountId: string; canBook: boolean } | null>(null);
  const createTriggerRef = useRef<HTMLButtonElement>(null);
  const moreTriggerRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const pendingFocusRef = useRef<HTMLButtonElement | null>(null);
  const pendingHelpRef = useRef(false);
  const pendingPaletteRef = useRef(false);
  const mountedRef = useRef(true);
  const switchInFlightRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const closePhoneMenu = (restoreFocus: boolean, target: "create" | "more" | null = phoneMenu) => {
    pendingFocusRef.current =
      restoreFocus && target
        ? target === "create"
          ? createTriggerRef.current
          : moreTriggerRef.current
        : null;
    setPhoneMenu(null);
  };

  useEffect(() => {
    if (phoneMenu !== null) return;
    if (pendingHelpRef.current) {
      pendingHelpRef.current = false;
      moreTriggerRef.current?.focus({ preventScroll: true });
      setHelpOpen(true);
      return;
    }
    if (pendingPaletteRef.current) {
      pendingPaletteRef.current = false;
      paletteTriggerRef.current?.focus({ preventScroll: true });
      setPaletteOpen(true);
      return;
    }
    const target = pendingFocusRef.current;
    if (target) {
      pendingFocusRef.current = null;
      target.focus({ preventScroll: true });
    }
  }, [phoneMenu]);

  /* Ctrl/Cmd+K abre la búsqueda global y bloquea Alt+ArrowBack/Forward fuera de Agenda. */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) return;
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.keyCode !== 229 &&
        event.key.toLowerCase() === "k"
      ) {
        if (!paletteOpen && document.querySelector('dialog[open], [role="alertdialog"]')) return;
        event.preventDefault();
        setDesktopCreateOpen(false);
        setAccountMenuOpen(false);
        if (phoneMenu !== null) {
          pendingPaletteRef.current = true;
          setPhoneMenu(null);
          return;
        }
        setPaletteOpen((open) => !open);
        return;
      }
      if (
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight")
      ) {
        const hasDialog = Boolean(
          document.querySelector('dialog[open], .phone-links:not([hidden]), [role="alertdialog"]'),
        );
        let hasOpenPopoverOrMenu = false;
        try {
          hasOpenPopoverOrMenu = Boolean(
            document.querySelector('[role="menu"], :popover-open:not(.ng-toast-stack)'),
          );
        } catch {
          hasOpenPopoverOrMenu = Boolean(document.querySelector('[role="menu"]'));
        }
        const target = event.target as {
          tagName?: string;
          isContentEditable?: boolean;
          getAttribute?: (name: string) => string | null;
          closest?: (selector: string) => unknown;
        } | null;
        const tag = target?.tagName?.toUpperCase();
        const role = target?.getAttribute?.("role");
        const inEditable =
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          tag === "OPTION" ||
          Boolean(target?.isContentEditable) ||
          role === "textbox" ||
          role === "combobox" ||
          role === "listbox" ||
          Boolean(
            typeof target?.closest === "function" &&
              target.closest('select, [contenteditable="true"], [role="textbox"], [role="combobox"], [role="listbox"]'),
          );
        if (location.pathname !== "/agenda" || hasDialog || hasOpenPopoverOrMenu || inEditable) {
          event.preventDefault();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [paletteOpen, phoneMenu, location.pathname]);

  useEffect(() => {
    const syncPopover = (el: HTMLDivElement | null, isOpen: boolean) => {
      if (!el || typeof el.showPopover !== "function" || typeof el.hidePopover !== "function") {
        return;
      }
      try {
        if (isOpen) {
          if (!el.matches(":popover-open")) el.showPopover();
        } else if (el.matches(":popover-open")) {
          el.hidePopover();
        }
      } catch {
        /* nodo desconectado */
      }
    };
    syncPopover(accountMenuRef.current, accountMenuOpen);
    syncPopover(desktopCreateMenuRef.current, desktopCreateOpen);
  }, [accountMenuOpen, desktopCreateOpen]);

  const refreshAccountView = useCallback(() => {
    void refreshSession();
  }, [refreshSession]);

  useEffect(() => {
    setPhoneMenu(null);
    setDesktopCreateOpen(false);
    setAccountMenuOpen(false);
  }, [location.key]);

  useEffect(() => {
    if (!desktopCreateOpen && !accountMenuOpen) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (desktopCreateOpen && desktopCreateWrapRef.current && !desktopCreateWrapRef.current.contains(target)) {
        setDesktopCreateOpen(false);
      }
      if (accountMenuOpen && accountMenuWrapRef.current && !accountMenuWrapRef.current.contains(target)) {
        setAccountMenuOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (desktopCreateOpen) {
        setDesktopCreateOpen(false);
        desktopCreateTriggerRef.current?.focus({ preventScroll: true });
      }
      if (accountMenuOpen) {
        setAccountMenuOpen(false);
        accountMenuTriggerRef.current?.focus({ preventScroll: true });
      }
    }
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [desktopCreateOpen, accountMenuOpen]);

  useEffect(() => {
    if (!accountMenuOpen || !signedIn) return;
    let cancelled = false;
    setAccountSwitchError(null);
    setLocalAccountsState("loading");
    void listLocalAccounts()
      .then((rows) => {
        if (!cancelled) {
          setLocalAccounts(rows);
          setLocalAccountsState("ready");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLocalAccounts([]);
          setLocalAccountsState("error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [accountMenuOpen, signedIn]);

  useEffect(() => {
    const container = accountMenuOpen
      ? accountMenuRef.current
      : desktopCreateOpen
        ? desktopCreateMenuRef.current
        : null;
    if (!container) return;
    const timer = window.setTimeout(() => {
      const first = container.querySelector<HTMLElement>(
        '[role^="menuitem"]:not(:disabled):not([aria-disabled="true"])',
      );
      first?.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [accountMenuOpen, desktopCreateOpen, localAccountsState]);

  function onMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        '[role^="menuitem"]:not(:disabled):not([aria-disabled="true"])',
      ),
    );
    if (items.length === 0) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLElement);
    let next = 0;
    if (event.key === "ArrowDown") next = current < 0 ? 0 : (current + 1) % items.length;
    else if (event.key === "ArrowUp") next = current <= 0 ? items.length - 1 : current - 1;
    else if (event.key === "Home") next = 0;
    else next = items.length - 1;
    items[next]?.focus({ preventScroll: true });
  }

  const runAccountSwitch = useCallback(async (accountId: string) => {
    if (switchInFlightRef.current) return;
    if (accountId === coreAccountId) {
      setAccountMenuOpen(false);
      return;
    }
    switchInFlightRef.current = true;
    setAccountSwitchBusy(accountId);
    setAccountSwitchError(null);
    try {
      await switchAccount(accountId);
      setAccountMenuOpen(false);
      await refreshSession();
    } catch (err: unknown) {
      const message = extractIdentityErrorMessage(err, "No se pudo cambiar de cuenta.");
      if (mountedRef.current) {
        setAccountSwitchError(message);
      }
      showToast(message, { tone: "error", durationMs: 6500 });
    } finally {
      switchInFlightRef.current = false;
      if (mountedRef.current) {
        setAccountSwitchBusy(null);
      }
    }
  }, [coreAccountId, refreshSession]);

  const pendingAccountSwitchId = (
    location.state as { pendingAccountSwitchId?: unknown } | null
  )?.pendingAccountSwitchId;

  useEffect(() => {
    if (
      location.pathname !== "/agenda" ||
      typeof pendingAccountSwitchId !== "string" ||
      !pendingAccountSwitchId
    ) {
      return;
    }
    navigate("/agenda", { replace: true, state: null });
    void runAccountSwitch(pendingAccountSwitchId);
  }, [location.pathname, pendingAccountSwitchId, navigate, runAccountSwitch]);

  async function handleSwitchLocalAccount(accountId: string) {
    if (accountSwitchBusy || switchInFlightRef.current) return;
    if (accountId === coreAccountId) {
      setAccountMenuOpen(false);
      return;
    }
    if (location.pathname === "/agenda") {
      await runAccountSwitch(accountId);
      return;
    }
    // Defer SQLite account switch until navigation lands on /agenda so useBlocker can cancel cleanly.
    setAccountMenuOpen(false);
    navigate("/agenda", { state: { pendingAccountSwitchId: accountId } });
  }

  useEffect(() => {
    if ((phoneMenu !== "create" && !desktopCreateOpen && !paletteOpen) || !account) return;
    let cancelled = false;
    void listCatalog().then(({ offers, professionals }) => {
      if (cancelled) return;
      const activeProfessionals = new Set(professionals
        .filter(({ accepted }) => accepted?.status === "active")
        .map(({ accepted }) => accepted?.professionalId));
      const canBook = offers.some(({ accepted }) => accepted?.status === "active"
        && accepted.serviceStatus === "active"
        && activeProfessionals.has(accepted.professionalId));
      setBookableState({ accountId: account.accountId, canBook });
    }).catch(() => {
      if (!cancelled) setBookableState({ accountId: account.accountId, canBook: false });
    });
    return () => { cancelled = true; };
  }, [phoneMenu, desktopCreateOpen, paletteOpen, account]);

  useEffect(() => {
    if (!phoneMenu) return;
    const mql = window.matchMedia("(max-width: 44rem)");
    if (!mql.matches) {
      setPhoneMenu(null);
      return;
    }
    const onMediaChange = (event: MediaQueryListEvent) => {
      if (!event.matches) setPhoneMenu(null);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const getFocusables = () => {
      const sheet = sheetRef.current;
      if (!sheet) return [];
      return Array.from(
        sheet.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      );
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        pendingFocusRef.current =
          phoneMenu === "create" ? createTriggerRef.current : moreTriggerRef.current;
        setPhoneMenu(null);
        return;
      }
      if (event.key === "Tab") {
        const focusables = getFocusables();
        if (focusables.length === 0) {
          event.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (!sheetRef.current?.contains(active)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
          return;
        }
        if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    const timer = window.setTimeout(() => {
      const [first] = getFocusables();
      first?.focus({ preventScroll: true });
    }, 0);
    window.addEventListener("keydown", onKeyDown);
    mql.addEventListener("change", onMediaChange);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
      mql.removeEventListener("change", onMediaChange);
      document.body.style.overflow = prevOverflow;
    };
  }, [phoneMenu]);

  const identity = identitySummary(accountScreen, signedIn, accessStatus);

  useEffect(() => {
    if (phoneMenu === "create" && !(identity.canCreate && account)) {
      setPhoneMenu(null);
    }
  }, [phoneMenu, identity.canCreate, account]);
  const workArea = activeWorkArea(location.pathname);
  const breadcrumb = breadcrumbFor(location.pathname);
  const isMoreActive =
    workArea === "facturacion" ||
    workArea === "inventario" ||
    workArea === "analitica" ||
    workArea === "configuracion" ||
    /^\/(acceso|cambios|diagnostico|desarrollo)(\/|$)/.test(location.pathname);

  useEffect(() => {
    document.title = `${breadcrumb.current} · Nightingale`;
  }, [breadcrumb.current]);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [location.pathname]);

  const moreAriaLabel = `Más opciones · ${identity.practiceName}${attentionCount > 0 ? ` · ${attentionCount} por revisar` : ""}`;
  const canCreateFromShell = identity.canCreate && Boolean(account);
  const canBookForPalette =
    canCreateFromShell &&
    bookableState?.accountId === coreAccountId &&
    bookableState.canBook;
  const paletteQuickActions = useMemo(
    () =>
      identity.canSearchPatients
        ? buildPaletteQuickActions({
            canCreate: canCreateFromShell,
            canBook: canBookForPalette,
            canReadBilling,
            canReadInventory,
          })
        : [],
    [identity.canSearchPatients, canCreateFromShell, canBookForPalette, canReadBilling, canReadInventory],
  );

  return (
    <OnboardingProvider
      accountScreen={accountScreen}
      signedIn={signedIn}
      accessStatus={accessStatus}
      canReadInventory={canReadInventory}
      canManageInventory={canManageInventory}
      onPreferencesChange={updatePreferences}
      onRefreshAccount={refreshAccountView}
    >
      <div className="app-shell">
      <a
        href="#contenido"
        className="skip-link"
        aria-hidden={phoneMenu !== null || undefined}
        inert={phoneMenu !== null}
      >
        Ir al contenido
      </a>
      <aside
        className="app-sidebar"
        aria-label="Consulta"
        aria-hidden={phoneMenu !== null || undefined}
        inert={phoneMenu !== null}
      >
        <NavLink to="/agenda" className="app-brand" aria-label="Nightingale">
          <span className="app-brand-mark" aria-hidden="true">N</span>
          <span>Nightingale</span>
        </NavLink>
        <p className="app-practice-name">{identity.practiceName}</p>
        <nav className="app-nav" aria-label="Principal" data-onboarding-target="shell-nav">
          <Link
            to="/agenda"
            className="nav-link nav-link--agenda"
            aria-current={workArea === "agenda" ? "page" : undefined}
          >
            <CalendarBlank size={18} aria-hidden="true" />
            <span>Agenda</span>
          </Link>
          <Link
            to="/pacientes"
            className="nav-link nav-link--patients"
            aria-current={workArea === "pacientes" ? "page" : undefined}
          >
            <Users size={18} aria-hidden="true" />
            <span>Pacientes</span>
          </Link>
          {identity.canCreate && account && (
            <div className="phone-create">
              <button
                ref={createTriggerRef}
                type="button"
                className="btn btn--subtle phone-create-button"
                aria-expanded={phoneMenu === "create"}
                aria-controls="phone-create-links"
                onClick={() => {
                  setPhoneMenu(phoneMenu === "create" ? null : "create");
                }}
              >
                <span className="phone-create-symbol" aria-hidden="true">
                  <Plus size={18} />
                </span>
                <span>Crear</span>
              </button>
            </div>
          )}
          {canReadBilling && (
            <Link
              to="/facturacion"
              className="nav-link nav-link--wide"
              aria-current={workArea === "facturacion" ? "page" : undefined}
            >
              <Receipt size={18} aria-hidden="true" />
              <span>Facturación</span>
            </Link>
          )}
          {canReadInventory && (
            <Link
              to="/inventario"
              className="nav-link nav-link--wide"
              aria-current={workArea === "inventario" ? "page" : undefined}
            >
              <Package size={18} aria-hidden="true" />
              <span>Inventario</span>
            </Link>
          )}
          <Link
            to="/analitica"
            className="nav-link nav-link--wide"
            aria-current={workArea === "analitica" ? "page" : undefined}
          >
            <ChartBar size={18} aria-hidden="true" />
            <span>Analítica</span>
          </Link>
          <Link
            to="/vademecum"
            className="nav-link nav-link--vademecum"
            aria-current={workArea === "vademecum" ? "page" : undefined}
          >
            <BookOpenText size={18} aria-hidden="true" />
            <span>Vademecum</span>
          </Link>
          <div className="nav-separator" aria-hidden="true" />
          <Link
            to="/configuracion"
            className="nav-link nav-link--settings"
            aria-current={workArea === "configuracion" ? "page" : undefined}
          >
            <Gear size={18} aria-hidden="true" />
            <span>Configuración</span>
          </Link>
          {!sessionActive && (
            <NavLink to="/acceso" className="nav-link nav-link--wide">
              <SignIn size={18} aria-hidden="true" />
              <span>Acceso</span>
            </NavLink>
          )}
          {attentionCount > 0 && (
            <NavLink to="/cambios" className="nav-link nav-link--wide">
              <ArrowsClockwise size={18} aria-hidden="true" />
              <span>Por revisar</span>
            </NavLink>
          )}
          <div className="phone-more">
            <button
              ref={moreTriggerRef}
              type="button"
              className="nav-link phone-more-button"
              aria-label={moreAriaLabel}
              aria-expanded={phoneMenu === "more"}
              aria-controls="phone-more-links"
              data-active={isMoreActive ? "true" : undefined}
              onClick={() => setPhoneMenu(phoneMenu === "more" ? null : "more")}
            >
              <span className="phone-more-icon">
                <SquaresFour size={18} aria-hidden="true" />
                {attentionCount > 0 && (
                  <span className="phone-nav-badge tabular" aria-hidden="true">
                    {attentionCount}
                  </span>
                )}
              </span>
              <span>Más</span>
            </button>
          </div>
        </nav>
        <div className="app-nav app-nav--utilities">
          <div className="app-identity-wrap" ref={accountMenuWrapRef}>
            {signedIn ? (
              <button
                ref={accountMenuTriggerRef}
                type="button"
                className="app-identity app-identity-trigger"
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                aria-controls="account-switcher-menu"
                onClick={() => setAccountMenuOpen((open) => !open)}
              >
                <span className="avatar" data-tone={identity.avatarTone} aria-hidden="true">
                  {identity.initials}
                </span>
                <span className="app-identity-copy">
                  <span className="app-identity-name">{identity.practiceName}</span>
                  {identity.roleLine && <span className="app-identity-role">{identity.roleLine}</span>}
                </span>
                <CaretUpDown size={16} aria-hidden="true" />
              </button>
            ) : (
              <div className="app-identity">
                <span className="avatar" data-tone={identity.avatarTone} aria-hidden="true">
                  {identity.initials}
                </span>
                <span className="app-identity-copy">
                  <span className="app-identity-name">{identity.practiceName}</span>
                  {identity.roleLine && <span className="app-identity-role">{identity.roleLine}</span>}
                </span>
              </div>
            )}
            {accountMenuOpen && (
              <div
                ref={accountMenuRef}
                id="account-switcher-menu"
                popover="manual"
                className="shell-popover-menu shell-popover-menu--up"
                role="menu"
                aria-label="Cambiar de consulta"
                onKeyDown={onMenuKeyDown}
              >
                <p className="shell-popover-caption">Cuentas en este equipo</p>
                {localAccountsState === "loading" && (
                  <p className="small muted shell-popover-error" role="status">
                    Cargando cuentas…
                  </p>
                )}
                {localAccountsState === "error" && (
                  <p className="small field-error shell-popover-error" role="alert">
                    No se pudieron leer las cuentas locales.
                  </p>
                )}
                {localAccounts.filter((item) => item.accessStatus === "active").map((item) => {
                  const label = item.displayName?.trim() || "Consulta sin nombre";
                  const roleText = item.role === "owner" ? "Titular" : "Asistente";
                  const statusUnavailable =
                    item.accountStatus === "inactive" || item.accountStatus === "suspended";
                  const statusSuffix =
                    item.accountStatus === "inactive"
                      ? " · Inactiva"
                      : item.accountStatus === "suspended"
                        ? " · Suspendida"
                        : "";
                  return (
                    <button
                      key={item.accountId}
                      type="button"
                      role="menuitemradio"
                      aria-checked={item.isSelected}
                      className="shell-popover-item"
                      disabled={accountSwitchBusy !== null || statusUnavailable}
                      onClick={() => void handleSwitchLocalAccount(item.accountId)}
                    >
                      <span className="shell-popover-item-copy">
                        <strong>{label}</strong>
                        <span className="small muted">{roleText}{statusSuffix}</span>
                      </span>
                      {item.isSelected && <Check size={16} aria-hidden="true" />}
                    </button>
                  );
                })}
                {accountSwitchError && (
                  <p className="small field-error shell-popover-error" role="alert">
                    {accountSwitchError}
                  </p>
                )}
                <div className="nav-separator" aria-hidden="true" />
                <NavLink
                  to="/acceso"
                  role="menuitem"
                  className="shell-popover-item"
                  onClick={() => setAccountMenuOpen(false)}
                >
                  <SignIn size={16} aria-hidden="true" />
                  <span>Administrar acceso y cuentas</span>
                </NavLink>
              </div>
            )}
          </div>
          <button
            type="button"
            className="nav-link"
            data-onboarding-target="shell-help"
            onClick={() => setHelpOpen(true)}
          >
            <Question size={18} aria-hidden="true" />
            <span>Ayuda</span>
          </button>
        </div>
      </aside>

      <div
        className="app-main"
        aria-hidden={phoneMenu !== null || undefined}
        inert={phoneMenu !== null}
      >
        <header className="app-topbar">
          <div className="mobile-topbar-context">
            {breadcrumb.parent ? (
              <Link
                to={breadcrumb.parent.to}
                className="icon-btn mobile-back-btn"
                aria-label={`Volver a ${breadcrumb.parent.label}`}
              >
                <CaretLeft size={18} aria-hidden="true" />
              </Link>
            ) : (
              <span className="app-brand-mark mobile-brand-mark" aria-hidden="true">
                N
              </span>
            )}
            <div className="mobile-topbar-copy">
              <span className="mobile-topbar-title">{breadcrumb.current}</span>
              <span className="mobile-topbar-practice">{identity.practiceName}</span>
            </div>
          </div>
          <nav className="breadcrumbs" aria-label="Ubicación">
            <span>Consulta</span>
            <span aria-hidden="true">/</span>
            {breadcrumb.parent && (
              <>
                <Link to={breadcrumb.parent.to}>{breadcrumb.parent.label}</Link>
                <span aria-hidden="true">/</span>
              </>
            )}
            <strong>{breadcrumb.current}</strong>
          </nav>
          <div className="toolbar">
            {identity.canCreate && account && (
              <div className="desktop-create-wrap" ref={desktopCreateWrapRef}>
                <button
                  ref={desktopCreateTriggerRef}
                  type="button"
                  className="btn btn--primary topbar-create-btn"
                  aria-haspopup="menu"
                  aria-expanded={desktopCreateOpen}
                  aria-controls="desktop-create-menu"
                  onClick={() => setDesktopCreateOpen((open) => !open)}
                >
                  <Plus size={16} aria-hidden="true" />
                  <span>Crear</span>
                </button>
                {desktopCreateOpen && (
                  <div
                    ref={desktopCreateMenuRef}
                    id="desktop-create-menu"
                    popover="manual"
                    className="shell-popover-menu shell-popover-menu--down"
                    role="menu"
                    aria-label="Crear nuevo registro"
                    onKeyDown={onMenuKeyDown}
                  >
                    {bookableState?.accountId === account.accountId ? (
                      bookableState.canBook ? (
                        <NavLink
                          to="/cita/nueva"
                          role="menuitem"
                          className="shell-popover-item"
                          onClick={() => setDesktopCreateOpen(false)}
                        >
                          <CalendarPlus size={16} aria-hidden="true" />
                          <span className="shell-popover-item-copy">
                            <strong>Nueva cita</strong>
                            <span className="small muted">Agendar horario</span>
                          </span>
                        </NavLink>
                      ) : (
                        <button type="button" role="menuitem" className="shell-popover-item" disabled>
                          <CalendarPlus size={16} aria-hidden="true" />
                          <span className="shell-popover-item-copy">
                            <strong>Nueva cita</strong>
                            <span className="small muted">Configura un servicio activo</span>
                          </span>
                        </button>
                      )
                    ) : (
                      <button type="button" role="menuitem" className="shell-popover-item" disabled>
                        <CalendarPlus size={16} aria-hidden="true" />
                        <span className="shell-popover-item-copy">
                          <strong>Nueva cita</strong>
                          <span className="small muted">Comprobando servicios…</span>
                        </span>
                      </button>
                    )}
                    <NavLink
                      to="/pacientes?registrar=1"
                      role="menuitem"
                      className="shell-popover-item"
                      onClick={() => setDesktopCreateOpen(false)}
                    >
                      <UserPlus size={16} aria-hidden="true" />
                      <span className="shell-popover-item-copy">
                        <strong>Nuevo paciente</strong>
                        <span className="small muted">Ficha administrativa</span>
                      </span>
                    </NavLink>
                  </div>
                )}
              </div>
            )}
            <button
              ref={paletteTriggerRef}
              type="button"
              className="btn btn--subtle topbar-search-btn"
              data-onboarding-target="shell-search"
              onClick={() => {
                if (phoneMenu !== null) {
                  pendingPaletteRef.current = true;
                  setPhoneMenu(null);
                  return;
                }
                setPaletteOpen(true);
              }}
              aria-label="Buscar paciente"
              aria-haspopup="dialog"
            >
              <MagnifyingGlass size={16} aria-hidden="true" />
              <span className="topbar-search-label">Buscar paciente</span>
              <kbd className="search-shortcut">Ctrl K</kbd>
            </button>
          </div>
        </header>
        <main id="contenido" className="app-content" tabIndex={-1}>
          <Suspense
            fallback={
              <div className="state-block" role="status" aria-live="polite">
                <CircleNotch size={24} className="spin" aria-hidden="true" />
                <p className="muted">Cargando vista…</p>
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </div>

      <div
        className="phone-sheet-backdrop"
        hidden={phoneMenu === null}
        onClick={() => closePhoneMenu(true)}
        aria-hidden="true"
      />

      {identity.canCreate && account && (
        <div
          ref={phoneMenu === "create" ? sheetRef : undefined}
          className="phone-links"
          id="phone-create-links"
          role="dialog"
          aria-modal="true"
          aria-label="Crear nuevo registro"
          hidden={phoneMenu !== "create"}
        >
          <div className="phone-sheet-handle" aria-hidden="true" />
          <div className="phone-sheet-head">
            <h2 className="section-heading">Crear</h2>
            <button
              type="button"
              className="icon-btn"
              aria-label="Cerrar menú Crear"
              onClick={() => closePhoneMenu(true, "create")}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="phone-sheet-list">
            {bookableState?.accountId === account.accountId ? (
              bookableState.canBook ? (
                <NavLink
                  to="/cita/nueva"
                  className="phone-sheet-item"
                  onClick={() => setPhoneMenu(null)}
                >
                  <span className="phone-sheet-icon" aria-hidden="true">
                    <CalendarPlus size={18} />
                  </span>
                  <span className="phone-sheet-copy">
                    <strong>Nueva cita</strong>
                    <span className="small muted">Agendar horario para un paciente</span>
                  </span>
                </NavLink>
              ) : (
                <button type="button" className="phone-sheet-item" disabled>
                  <span className="phone-sheet-icon" aria-hidden="true">
                    <CalendarPlus size={18} />
                  </span>
                  <span className="phone-sheet-copy">
                    <strong>Nueva cita</strong>
                    <span className="small muted">Configura un servicio activo para agendar</span>
                  </span>
                </button>
              )
            ) : (
              <button type="button" className="phone-sheet-item" disabled>
                <span className="phone-sheet-icon" aria-hidden="true">
                  <CalendarPlus size={18} />
                </span>
                <span className="phone-sheet-copy">
                  <strong>Nueva cita</strong>
                  <span className="small muted">Comprobando servicios activos...</span>
                </span>
              </button>
            )}
            <NavLink
              to="/pacientes?registrar=1"
              className="phone-sheet-item"
              onClick={() => setPhoneMenu(null)}
            >
              <span className="phone-sheet-icon" aria-hidden="true">
                <UserPlus size={18} />
              </span>
              <span className="phone-sheet-copy">
                <strong>Nuevo paciente</strong>
                <span className="small muted">Registrar ficha administrativa</span>
              </span>
            </NavLink>
          </div>
        </div>
      )}

      <div
        ref={phoneMenu === "more" ? sheetRef : undefined}
        className="phone-links"
        id="phone-more-links"
        role="dialog"
        aria-modal="true"
        aria-label="Más opciones"
        hidden={phoneMenu !== "more"}
      >
        <div className="phone-sheet-handle" aria-hidden="true" />
        <div className="phone-sheet-head">
          <div className="phone-sheet-identity">
            <span className="avatar" data-tone={identity.avatarTone} aria-hidden="true">
              {identity.initials}
            </span>
            <div className="phone-sheet-copy">
              <strong>{identity.practiceName}</strong>
              {identity.roleLine && <span className="small muted">{identity.roleLine}</span>}
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Cerrar menú Más"
            onClick={() => closePhoneMenu(true, "more")}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="phone-sheet-list">
          {canReadBilling && (
            <NavLink
              to="/facturacion"
              className="phone-sheet-item"
              onClick={() => setPhoneMenu(null)}
            >
              <span className="phone-sheet-icon" aria-hidden="true">
                <Receipt size={18} />
              </span>
              <span className="phone-sheet-copy">
                <strong>Facturación</strong>
                <span className="small muted">Cargos, pagos y revisión de reportes</span>
              </span>
            </NavLink>
          )}
          {canReadInventory && (
            <NavLink
              to="/inventario"
              className="phone-sheet-item"
              onClick={() => setPhoneMenu(null)}
            >
              <span className="phone-sheet-icon" aria-hidden="true">
                <Package size={18} />
              </span>
              <span className="phone-sheet-copy">
                <strong>Inventario</strong>
                <span className="small muted">Insumos, lotes e instrumental</span>
              </span>
            </NavLink>
          )}
          <NavLink
            to="/analitica"
            className="phone-sheet-item"
            onClick={() => setPhoneMenu(null)}
          >
            <span className="phone-sheet-icon" aria-hidden="true">
              <ChartBar size={18} />
            </span>
            <span className="phone-sheet-copy">
              <strong>Analítica</strong>
              <span className="small muted">Citas, pacientes, finanzas e inventario</span>
            </span>
          </NavLink>
          {attentionCount > 0 && (
            <NavLink
              to="/cambios"
              className="phone-sheet-item"
              onClick={() => setPhoneMenu(null)}
            >
              <span className="phone-sheet-icon" aria-hidden="true">
                <ArrowsClockwise size={18} />
              </span>
              <span className="phone-sheet-copy">
                <strong>Por revisar</strong>
                <span className="small muted">Cambios que piden decisión</span>
              </span>
              <span className="badge tabular" data-tone="amber">
                {attentionCount}
              </span>
            </NavLink>
          )}
          <div className="phone-sheet-separator" aria-hidden="true" />
          <NavLink
            to="/configuracion"
            className="phone-sheet-item"
            onClick={() => setPhoneMenu(null)}
          >
            <span className="phone-sheet-icon" aria-hidden="true">
              <Gear size={18} />
            </span>
            <span className="phone-sheet-copy">
              <strong>Configuración</strong>
              <span className="small muted">Cuenta, servicios, horarios y equipo</span>
            </span>
          </NavLink>
          <NavLink
            to="/acceso"
            className="phone-sheet-item"
            onClick={() => setPhoneMenu(null)}
          >
            <span className="phone-sheet-icon" aria-hidden="true">
              <SignIn size={18} />
            </span>
            <span className="phone-sheet-copy">
              <strong>Acceso y cuenta</strong>
              <span className="small muted">Sesión y preparación inicial</span>
            </span>
          </NavLink>
          <button
            type="button"
            className="phone-sheet-item"
            onClick={() => {
              pendingHelpRef.current = true;
              setPhoneMenu(null);
            }}
          >
            <span className="phone-sheet-icon" aria-hidden="true">
              <Question size={18} />
            </span>
            <span className="phone-sheet-copy">
              <strong>Ayuda</strong>
              <span className="small muted">Guía rápida y diagnóstico técnico</span>
            </span>
          </button>
        </div>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        canSearch={identity.canSearchPatients}
        canCreate={canCreateFromShell}
        quickActions={paletteQuickActions}
      />

      <Modal
        open={helpOpen}
        onClose={() => { setHelpOpen(false); setHelpNavigating(false); }}
        title="Ayuda"
        maxWidth={780}
        restoreFocus={!helpNavigating}
        footer={
          <div className="help-modal-footer">
            <div className="help-modal-footer__links">
              <NavLink
                to="/diagnostico"
                className="btn"
                onClick={() => { setHelpNavigating(true); setHelpOpen(false); }}
              >
                Abrir diagnóstico técnico
              </NavLink>
              {import.meta.env.DEV && (
                <NavLink
                  to="/desarrollo"
                  className="btn"
                  onClick={() => { setHelpNavigating(true); setHelpOpen(false); }}
                >
                  Herramientas de desarrollo
                </NavLink>
              )}
            </div>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => { setHelpNavigating(false); setHelpOpen(false); }}
            >
              Cerrar
            </button>
          </div>
        }
      >
        <div className="help-modal-body">
          <p className="muted">
            Estás en <strong>{breadcrumb.current}</strong>. La navegación muestra solo superficies funcionales;{" "}
            {import.meta.env.DEV
              ? "el diagnóstico técnico vive fuera del trabajo diario en Desarrollo."
              : "el diagnóstico técnico vive fuera del trabajo diario en Diagnóstico técnico."}
          </p>
          <ul className="help-list">
            <li>Agenda: día, semana y mes de citas con detalle y acciones del ciclo.</li>
            <li>Pacientes: directorio, ficha administrativa, registro y registro clínico.</li>
            {canReadBilling && (
              <li>Facturación: cargos, pagos y revisión de reportes.</li>
            )}
            {canReadInventory && (
              <li>Inventario: existencias del consultorio, lotes FEFO, instrumental y reposición.</li>
            )}
            <li>Analítica: métricas de citas, pacientes, finanzas e inventario de la cuenta.</li>
            <li>Por revisar: aparece solo cuando un conflicto o rechazo necesita tu decisión.</li>
            <li>Vademecum: consulta en línea del catálogo venezolano de referencia (solo lectura).</li>
            <li>Configuración: cuenta, servicios, horarios y permisos clínicos.</li>
          </ul>
          {helpOpen && (
            <HelpOnboardingHub
              onActionStart={() => {
                setHelpNavigating(true);
                setHelpOpen(false);
              }}
            />
          )}
        </div>
      </Modal>

      <ToastHost />
      </div>
      <WelcomeWizardModal />
      <SpotlightTour />
    </OnboardingProvider>
  );
}

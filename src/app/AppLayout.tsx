import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  ArrowsClockwise,
  BookOpenText,
  CalendarBlank,
  CalendarPlus,
  CaretLeft,
  ChartBar,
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
import Modal from "../components/primitives/Modal";
import ToastHost from "../components/primitives/ToastHost";
import HelpOnboardingHub from "../features/onboarding/HelpOnboardingHub";
import { OnboardingProvider } from "../features/onboarding/OnboardingContext";
import SpotlightTour from "../features/onboarding/SpotlightTour";
import WelcomeWizardModal from "../features/onboarding/WelcomeWizardModal";
import { getAccountView, type AccountScreen } from "../shared/api/account";
import { setDisplayHourFormat } from "../features/appointments/presentation";
import { getCoreStatus, type CoreStatus } from "../shared/api/identity";
import { getBillingAccess } from "../shared/api/billing";
import { getInventoryAccess } from "../shared/api/inventory";
import { listCatalog } from "../shared/api/services";
import { activeWorkArea, breadcrumbFor, identitySummary } from "./navigation";

interface AppLayoutProps {
  initialCore?: CoreStatus | null;
  onAuthChanged?: () => void;
}

export default function AppLayout({ initialCore = null, onAuthChanged }: AppLayoutProps = {}) {
  const location = useLocation();
  const [accountScreen, setAccountScreen] = useState<AccountScreen | null>(null);
  const account = accountScreen?.account ?? null;
  /* Por revisar solo cuenta asuntos que exigen una decisión: conflicto,
   * rechazo o revisión requerida. El proceso normal sigue invisible. */
  const [attentionCount, setAttentionCount] = useState(0);
  const [signedIn, setSignedIn] = useState(initialCore?.signedIn ?? false);
  const [accessStatus, setAccessStatus] = useState<CoreStatus["access"]>(initialCore?.access ?? null);
  const [coreAccountId, setCoreAccountId] = useState<string | null>(initialCore?.accountId ?? null);
  const [accountRefreshTick, setAccountRefreshTick] = useState(0);
  const [canReadInventory, setCanReadInventory] = useState(false);
  const [canManageInventory, setCanManageInventory] = useState(false);
  const [canReadBilling, setCanReadBilling] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpNavigating, setHelpNavigating] = useState(false);
  const paletteTriggerRef = useRef<HTMLButtonElement>(null);
  const [phoneMenu, setPhoneMenu] = useState<"create" | "more" | null>(null);
  const [bookableState, setBookableState] = useState<{ accountId: string; canBook: boolean } | null>(null);
  const createTriggerRef = useRef<HTMLButtonElement>(null);
  const moreTriggerRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const pendingFocusRef = useRef<HTMLButtonElement | null>(null);
  const pendingHelpRef = useRef(false);
  const pendingPaletteRef = useRef(false);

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

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getAccountView(),
      getInventoryAccess().catch(() => null),
      getBillingAccess().catch(() => null),
    ])
      .then(([screen, invAccess, billingAccess]) => {
        if (cancelled) return;
        setAccountScreen(screen);
        setDisplayHourFormat(screen.preferences.hourFormat);
        setCanReadInventory(Boolean(invAccess?.canRead));
        setCanManageInventory(Boolean(invAccess?.canManage));
        setCanReadBilling(
          Boolean(
            billingAccess?.billingRead ||
              billingAccess?.billingCharges ||
              billingAccess?.billingReview,
          ),
        );
      })
      .catch(() => {
        if (cancelled) return;
        setAccountScreen(null);
        setCanReadInventory(false);
        setCanManageInventory(false);
        setCanReadBilling(false);
      });
    return () => { cancelled = true; };
  }, [location.pathname, signedIn, accessStatus, coreAccountId, accountRefreshTick]);

  /* Ctrl/Cmd+K abre la búsqueda global (con alternativa visible en la barra). */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        if (!paletteOpen && document.querySelector("dialog[open]")) return;
        event.preventDefault();
        if (phoneMenu !== null) {
          pendingPaletteRef.current = true;
          setPhoneMenu(null);
          return;
        }
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [paletteOpen, phoneMenu]);

  useEffect(() => {
    if (!initialCore) return;
    setSignedIn(initialCore.signedIn);
    setAccessStatus(initialCore.access);
    setCoreAccountId(initialCore.accountId ?? null);
  }, [initialCore]);

  /* Enlace condicional a Por revisar: solo hay contador cuando existe algo
   * que requiera intervención; pendiente/enviando/desconocido no se muestran. */
  useEffect(() => {
    let cancelled = false;
    const refresh = () => getCoreStatus()
      .then((status) => {
        if (cancelled) return;
        setSignedIn(status.signedIn);
        setAccessStatus(status.access);
        setCoreAccountId(status.accountId ?? null);
        if (!status.signedIn || !status.accountId) {
          onAuthChanged?.();
        }
        const outbox = status.sync?.outbox;
        setAttentionCount(outbox ? outbox.conflicts + outbox.rejected + outbox.reviewRequired : 0);
      })
      .catch(() => { /* sin sesión: sin contador */ });
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [location.pathname, accountRefreshTick, onAuthChanged]);

  const refreshAccountView = useCallback(() => {
    setAccountRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    setPhoneMenu(null);
  }, [location.key]);

  useEffect(() => {
    if (phoneMenu !== "create" || !account) return;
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
  }, [phoneMenu, account]);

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

  return (
    <OnboardingProvider
      accountScreen={accountScreen}
      signedIn={signedIn}
      accessStatus={accessStatus}
      canReadInventory={canReadInventory}
      canManageInventory={canManageInventory}
      onPreferencesChange={(preferences) =>
        setAccountScreen((prev) => (prev ? { ...prev, preferences } : prev))
      }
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
          <NavLink to="/acceso" className="nav-link nav-link--wide">
            <SignIn size={18} aria-hidden="true" />
            <span>Acceso</span>
          </NavLink>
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
          <div className="app-identity">
            <span className="avatar" data-tone={identity.avatarTone} aria-hidden="true">
              {identity.initials}
            </span>
            <span className="app-identity-copy">
              <span className="app-identity-name">{identity.practiceName}</span>
              {identity.roleLine && <span className="app-identity-role">{identity.roleLine}</span>}
            </span>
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

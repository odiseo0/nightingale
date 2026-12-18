import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  ArrowsClockwise,
  BookOpenText,
  CalendarBlank,
  CaretDown,
  Gear,
  MagnifyingGlass,
  Package,
  Plus,
  Question,
  SignIn,
  Users,
} from "@phosphor-icons/react";
import CommandPalette from "../features/search/CommandPalette";
import Modal from "../components/primitives/Modal";
import ToastHost from "../components/primitives/ToastHost";
import { getAccountView, type AccountScreen } from "../shared/api/account";
import { setDisplayHourFormat } from "../features/appointments/presentation";
import { getCoreStatus, type CoreStatus } from "../shared/api/identity";
import { getInventoryAccess } from "../shared/api/inventory";
import { listCatalog } from "../shared/api/services";
import { activeWorkArea, breadcrumbFor, identitySummary } from "./navigation";

export default function AppLayout() {
  const location = useLocation();
  const [accountScreen, setAccountScreen] = useState<AccountScreen | null>(null);
  const account = accountScreen?.account ?? null;
  /* Por revisar solo cuenta asuntos que exigen una decisión: conflicto,
   * rechazo o revisión requerida. El proceso normal sigue invisible. */
  const [attentionCount, setAttentionCount] = useState(0);
  const [signedIn, setSignedIn] = useState(true);
  const [accessStatus, setAccessStatus] = useState<CoreStatus["access"]>(null);
  const [canReadInventory, setCanReadInventory] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpNavigating, setHelpNavigating] = useState(false);
  const paletteTriggerRef = useRef<HTMLButtonElement>(null);
  const [phoneMenu, setPhoneMenu] = useState<"create" | "profile" | null>(null);
  const [bookableAccount, setBookableAccount] = useState<string | null>(null);
  const createMenuRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const createTriggerRef = useRef<HTMLButtonElement>(null);
  const profileTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getAccountView(),
      getInventoryAccess().catch(() => null),
    ])
      .then(([screen, invAccess]) => {
        if (cancelled) return;
        setAccountScreen(screen);
        setDisplayHourFormat(screen.preferences.hourFormat);
        setCanReadInventory(Boolean(invAccess?.canRead));
      })
      .catch(() => {
        if (cancelled) return;
        setAccountScreen(null);
        setCanReadInventory(false);
      });
    return () => { cancelled = true; };
  }, [location.pathname]);

  /* Ctrl/Cmd+K abre la búsqueda global (con alternativa visible en la barra). */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        if (!paletteOpen && document.querySelector("dialog[open]")) return;
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [paletteOpen]);

  /* Enlace condicional a Por revisar: solo hay contador cuando existe algo
   * que requiera intervención; pendiente/enviando/desconocido no se muestran. */
  useEffect(() => {
    let cancelled = false;
    const refresh = () => getCoreStatus()
      .then((status) => {
        if (cancelled) return;
        setSignedIn(status.signedIn);
        setAccessStatus(status.access);
        const outbox = status.sync?.outbox;
        setAttentionCount(outbox ? outbox.conflicts + outbox.rejected + outbox.reviewRequired : 0);
      })
      .catch(() => { /* sin sesión: sin contador */ });
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [location.pathname]);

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
      setBookableAccount(canBook ? account.accountId : null);
    }).catch(() => {
      if (!cancelled) setBookableAccount(null);
    });
    return () => { cancelled = true; };
  }, [phoneMenu, account]);

  useEffect(() => {
    if (!phoneMenu) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPhoneMenu(null);
        (phoneMenu === "create" ? createTriggerRef : profileTriggerRef).current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const container = phoneMenu === "create" ? createMenuRef.current : profileMenuRef.current;
      if (container && event.target instanceof Node && !container.contains(event.target)) {
        setPhoneMenu(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [phoneMenu]);

  const identity = identitySummary(accountScreen, signedIn, accessStatus);
  const workArea = activeWorkArea(location.pathname);
  const breadcrumb = breadcrumbFor(location.pathname);

  useEffect(() => {
    document.title = `${breadcrumb.current} · Nightingale`;
  }, [breadcrumb.current]);

  const profileAriaLabel = `Perfil · ${identity.practiceName}${identity.roleLine ? ` · ${identity.roleLine}` : ""}`;

  return (
    <div className="app-shell">
      <a href="#contenido" className="skip-link">
        Ir al contenido
      </a>
      <aside className="app-sidebar" aria-label="Consulta">
        <NavLink to="/agenda" className="app-brand" aria-label="Nightingale">
          <span className="app-brand-mark" aria-hidden="true">N</span>
          <span>Nightingale</span>
        </NavLink>
        <p className="app-practice-name">{identity.practiceName}</p>
        <div className="phone-profile" ref={profileMenuRef}>
          <button
            ref={profileTriggerRef}
            type="button"
            className="btn btn--subtle phone-profile-button"
            aria-label={profileAriaLabel}
            aria-expanded={phoneMenu === "profile"}
            aria-controls="phone-profile-links"
            onClick={() => setPhoneMenu(phoneMenu === "profile" ? null : "profile")}
          >
            <span className="avatar" data-tone={identity.avatarTone} aria-hidden="true">
              {identity.initials}
            </span>
            <CaretDown size={14} aria-hidden="true" />
          </button>
          <div className="phone-links" id="phone-profile-links" hidden={phoneMenu !== "profile"}>
            <p className="app-account-role">
              {identity.practiceName}
              {identity.roleLine ? ` · ${identity.roleLine}` : ""}
            </p>
            <NavLink to="/configuracion" className="nav-link" onClick={() => setPhoneMenu(null)}>
              Configuración
            </NavLink>
            {canReadInventory && (
              <NavLink to="/inventario" className="nav-link" onClick={() => setPhoneMenu(null)}>
                Inventario
              </NavLink>
            )}
            <NavLink to="/acceso" className="nav-link" onClick={() => setPhoneMenu(null)}>
              Acceso
            </NavLink>
            {attentionCount > 0 && (
              <NavLink to="/cambios" className="nav-link" onClick={() => setPhoneMenu(null)}>
                Por revisar
              </NavLink>
            )}
            <button type="button" className="nav-link" onClick={() => { setPhoneMenu(null); setHelpOpen(true); }}>
              Ayuda
            </button>
          </div>
        </div>
        <nav className="app-nav" aria-label="Principal">
          <Link
            to="/agenda"
            className="nav-link"
            aria-current={workArea === "agenda" ? "page" : undefined}
          >
            <CalendarBlank size={18} aria-hidden="true" />
            <span>Agenda</span>
          </Link>
          {identity.canCreate && account && (
            <div className="phone-create" ref={createMenuRef}>
              <button
                ref={createTriggerRef}
                type="button"
                className="btn btn--subtle phone-create-button"
                aria-expanded={phoneMenu === "create"}
                aria-controls="phone-create-links"
                onClick={() => {
                  setBookableAccount(null);
                  setPhoneMenu(phoneMenu === "create" ? null : "create");
                }}
              >
                <span className="phone-create-symbol" aria-hidden="true">
                  <Plus size={18} />
                </span>
                <span>Crear</span>
              </button>
              <div className="phone-links" id="phone-create-links" hidden={phoneMenu !== "create"}>
                {bookableAccount === account.accountId
                  ? <NavLink to="/cita/nueva" className="nav-link" onClick={() => setPhoneMenu(null)}>Nueva cita</NavLink>
                  : <button type="button" className="nav-link" disabled>Nueva cita</button>}
                <NavLink to="/pacientes/nueva" className="nav-link" onClick={() => setPhoneMenu(null)}>Nuevo paciente</NavLink>
              </div>
            </div>
          )}
          <Link
            to="/pacientes"
            className="nav-link nav-link--patients"
            aria-current={workArea === "pacientes" ? "page" : undefined}
          >
            <Users size={18} aria-hidden="true" />
            <span>Pacientes</span>
          </Link>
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
            to="/vademecum"
            className="nav-link"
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
            onClick={() => setHelpOpen(true)}
          >
            <Question size={18} aria-hidden="true" />
            <span>Ayuda</span>
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="app-topbar">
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
          <div className="toolbar" style={{ gap: 8 }}>
            <button
              ref={paletteTriggerRef}
              type="button"
              className="btn btn--subtle topbar-search-btn"
              onClick={() => setPaletteOpen(true)}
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
          <Outlet />
        </main>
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
        restoreFocus={!helpNavigating}
      >
        <p className="muted">
          Estás en <strong>{breadcrumb.current}</strong>. La navegación muestra solo superficies funcionales;
          el diagnóstico técnico vive fuera del trabajo diario en Desarrollo.
        </p>
        <ul style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 6 }}>
          <li>Agenda: día, semana y mes de citas con detalle y acciones del ciclo.</li>
          <li>Pacientes: directorio, ficha administrativa, registro y registro clínico.</li>
          {canReadInventory && (
            <li>Inventario: existencias del consultorio, lotes FEFO, instrumental y reposición.</li>
          )}
          <li>Por revisar: aparece solo cuando un conflicto o rechazo necesita tu decisión.</li>
          <li>Vademecum: consulta en línea del catálogo venezolano de referencia (solo lectura).</li>
          <li>Configuración: cuenta, servicios, horarios y permisos clínicos.</li>
        </ul>
        <div className="toolbar">
          <NavLink
            to="/diagnostico"
            className="btn"
            onClick={() => { setHelpNavigating(true); setHelpOpen(false); }}
          >
            Abrir diagnóstico técnico
          </NavLink>
          <NavLink
            to="/desarrollo"
            className="btn"
            onClick={() => { setHelpNavigating(true); setHelpOpen(false); }}
          >
            Herramientas de desarrollo
          </NavLink>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => { setHelpNavigating(false); setHelpOpen(false); }}
          >
            Cerrar
          </button>
        </div>
      </Modal>

      <ToastHost />
    </div>
  );
}

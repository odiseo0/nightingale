import { Suspense, useEffect, useState, type ComponentType } from "react";
import { NavLink, Outlet } from "react-router-dom";
import {
  Bell,
  Briefcase,
  CircleNotch,
  Clock,
  Desktop,
  FileText,
  SlidersHorizontal,
  UsersThree,
  type IconProps,
} from "@phosphor-icons/react";
import { getClinicalAccess } from "../../shared/api/clinical";
import { canReadSection } from "../clinical/presentation";

interface SettingsSectionItem {
  to: string;
  label: string;
  Icon: ComponentType<IconProps>;
}

interface SettingsSectionGroup {
  label: string;
  items: SettingsSectionItem[];
}

const BASE_GROUPS: SettingsSectionGroup[] = [
  {
    label: "Consulta",
    items: [
      { to: "/configuracion/cuenta", label: "Cuenta y preferencias", Icon: SlidersHorizontal },
      { to: "/configuracion/servicios", label: "Servicios", Icon: Briefcase },
      { to: "/configuracion/horarios", label: "Horarios y bloqueos", Icon: Clock },
    ],
  },
  {
    label: "Administración",
    items: [
      { to: "/configuracion/comunicaciones", label: "Comunicaciones", Icon: Bell },
      { to: "/configuracion/permisos-clinicos", label: "Equipo y permisos", Icon: UsersThree },
      { to: "/configuracion/dispositivos", label: "Dispositivos", Icon: Desktop },
    ],
  },
];

const CLINICAL_GROUP: SettingsSectionGroup = {
  label: "Registro clínico",
  items: [
    { to: "/configuracion/plantillas", label: "Plantillas clínicas", Icon: FileText },
  ],
};

/** S12 · Configuración con las siete secciones del producto en barra lateral agrupada. */
export default function SettingsLayout() {
  const [canTemplates, setCanTemplates] = useState(false);

  useEffect(() => {
    getClinicalAccess()
      .then((access) => {
        setCanTemplates(
          canReadSection(access.clinicalPermissions.specialtyTemplates),
        );
      })
      .catch(() => setCanTemplates(false));
  }, []);

  const groups = canTemplates ? [...BASE_GROUPS, CLINICAL_GROUP] : BASE_GROUPS;
  const allItems = groups.flatMap((group) => group.items);

  return (
    <div className="settings-layout">
      <nav
        className="settings-navigation"
        aria-label="Secciones de configuración"
        data-onboarding-target="settings-nav"
      >
        <div className="settings-rail">
          {groups.map((group) => (
            <div key={group.label} className="settings-nav-group">
              <p className="settings-nav-group-label">{group.label}</p>
              {group.items.map(({ to, label, Icon }) => (
                <NavLink key={to} to={to} className="settings-nav-link">
                  <Icon size={16} aria-hidden="true" />
                  <span>{label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </div>

        <div className="settings-mobile-strip">
          {allItems.map(({ to, label, Icon }) => (
            <NavLink key={to} to={to} className="settings-mobile-pill">
              <Icon size={16} aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>

      <div className="settings-content">
        <Suspense
          fallback={
            <div className="state-block" role="status" aria-live="polite">
              <CircleNotch size={24} className="spin" aria-hidden="true" />
              <p className="muted">Cargando sección…</p>
            </div>
          }
        >
          <Outlet />
        </Suspense>
      </div>
    </div>
  );
}

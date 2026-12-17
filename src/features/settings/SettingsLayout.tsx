import { useEffect, useId, useState, type ComponentType } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Bell,
  Briefcase,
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
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const selectId = useId();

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
  const activeRoute =
    allItems.find((item) => pathname.startsWith(item.to))?.to ??
    "/configuracion/cuenta";

  return (
    <div className="settings-layout">
      <nav className="settings-navigation" aria-label="Secciones de configuración">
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

        <div className="field settings-mobile-select">
          <label htmlFor={selectId}>Sección de configuración</label>
          <select
            id={selectId}
            value={activeRoute}
            onChange={(event) => navigate(event.target.value)}
          >
            {groups.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.items.map((item) => (
                  <option key={item.to} value={item.to}>
                    {item.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      </nav>

      <div className="settings-content">
        <Outlet />
      </div>
    </div>
  );
}

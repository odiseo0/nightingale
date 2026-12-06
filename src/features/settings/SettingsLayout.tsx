import { useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { getClinicalAccess } from "../../shared/api/clinical";
import { canReadSection } from "../clinical/presentation";

/** S12 · Configuración con las siete secciones del producto. */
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

  return (
    <>
      <nav className="tabs" aria-label="Secciones de configuración">
        <NavLink to="/configuracion/cuenta" className="tab">
          Cuenta y preferencias
        </NavLink>
        <NavLink to="/configuracion/servicios" className="tab">
          Servicios
        </NavLink>
        <NavLink to="/configuracion/horarios" className="tab">
          Horarios y bloqueos
        </NavLink>
        <NavLink to="/configuracion/comunicaciones" className="tab">
          Comunicaciones
        </NavLink>
        <NavLink to="/configuracion/permisos-clinicos" className="tab">
          Equipo y permisos
        </NavLink>
        <NavLink to="/configuracion/dispositivos" className="tab">
          Dispositivos
        </NavLink>
        {canTemplates && (
          <NavLink to="/configuracion/plantillas" className="tab">
            Plantillas clínicas
          </NavLink>
        )}
      </nav>
      <Outlet />
    </>
  );
}

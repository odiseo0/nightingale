import { Link } from "react-router-dom";

export function isNoActiveAccountError(error: unknown): boolean {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = String((error as { code?: unknown }).code);
    return code === "AUTHENTICATION_REQUIRED" || code === "PERMISSION_DENIED";
  }
  if (typeof error === "string") {
    return error.includes("AUTHENTICATION_REQUIRED") || error.includes("PERMISSION_DENIED");
  }
  return false;
}

export default function NoActiveAccountState() {
  return (
    <div className="state-block" role="status">
      <p>No hay una consulta activa en este equipo.</p>
      <p className="muted">
        Inicia sesión y crea o activa tu consulta para configurar esta sección.
      </p>
      <Link to="/acceso" className="btn btn--primary">
        Ir a Acceso y preparación
      </Link>
    </div>
  );
}

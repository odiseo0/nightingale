import { Link } from "react-router-dom";

const NO_ACTIVE_ACCOUNT_MESSAGE =
  /no tiene acceso activo|acceso a la cuenta no est[aá] activo|la cuenta no est[aá] activa|sin sesi[oó]n|sin cuenta activa/i;

export function isNoActiveAccountError(error: unknown): boolean {
  let code = "";
  let message = "";

  if (typeof error === "object" && error !== null) {
    const record = error as { code?: unknown; message?: unknown };
    code = typeof record.code === "string" ? record.code : "";
    message = typeof record.message === "string" ? record.message : "";
  } else if (typeof error === "string") {
    const trimmed = error.trim();
    if (trimmed.startsWith("{")) {
      try {
        const parsed = JSON.parse(trimmed) as { code?: unknown; message?: unknown };
        code = typeof parsed.code === "string" ? parsed.code : "";
        message = typeof parsed.message === "string" ? parsed.message : "";
      } catch {
        message = trimmed;
      }
    } else {
      if (trimmed.includes("AUTHENTICATION_REQUIRED")) code = "AUTHENTICATION_REQUIRED";
      else if (trimmed.includes("PERMISSION_DENIED")) code = "PERMISSION_DENIED";
      message = trimmed;
    }
  }

  if (code === "AUTHENTICATION_REQUIRED") {
    return true;
  }
  if (code === "PERMISSION_DENIED") {
    return message.trim().length === 0 || NO_ACTIVE_ACCOUNT_MESSAGE.test(message);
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

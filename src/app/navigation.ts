import type { AccountScreen } from "../shared/api/account";
import type { CoreStatus } from "../shared/api/identity";

export type WorkArea = "agenda" | "pacientes" | "facturacion" | "inventario" | "analitica" | "vademecum" | "configuracion" | null;

export interface Breadcrumb {
  parent?: { label: string; to: string };
  current: string;
}

export interface IdentitySummary {
  practiceName: string;
  roleLabel: string | null;
  statusNote: string | null;
  roleLine: string | null;
  canCreate: boolean;
  canSearchPatients: boolean;
  initials: string;
  avatarTone: 0 | 1 | 2 | 3 | 4;
}

export function activeWorkArea(pathname: string): WorkArea {
  if (/^\/(agenda|cita)(\/|$)/.test(pathname)) return "agenda";
  if (/^\/(pacientes|paciente)(\/|$)/.test(pathname)) return "pacientes";
  if (/^\/facturacion(\/|$)/.test(pathname)) return "facturacion";
  if (/^\/inventario(\/|$)/.test(pathname)) return "inventario";
  if (/^\/analitica(\/|$)/.test(pathname)) return "analitica";
  if (/^\/vademecum(\/|$)/.test(pathname)) return "vademecum";
  if (/^\/configuracion(\/|$)/.test(pathname)) return "configuracion";
  return null;
}

export function breadcrumbFor(pathname: string): Breadcrumb {
  if (/^\/agenda(\/|$)/.test(pathname)) return { current: "Agenda" };
  if (/^\/cita\/nueva(\/|$)/.test(pathname)) {
    return { parent: { label: "Agenda", to: "/agenda" }, current: "Nueva cita" };
  }
  if (/^\/cita\/.*\/reprogramar(\/|$)/.test(pathname)) {
    return { parent: { label: "Agenda", to: "/agenda" }, current: "Reprogramar cita" };
  }
  if (/^\/cita\//.test(pathname)) {
    return { parent: { label: "Agenda", to: "/agenda" }, current: "Detalle de cita" };
  }
  if (/^\/pacientes\/nueva(\/|$)/.test(pathname)) {
    return { parent: { label: "Pacientes", to: "/pacientes" }, current: "Registrar paciente" };
  }
  if (/^\/pacientes(\/|$)/.test(pathname)) return { current: "Pacientes" };
  if (/^\/paciente\/.*\/editar(\/|$)/.test(pathname)) {
    return { parent: { label: "Pacientes", to: "/pacientes" }, current: "Editar paciente" };
  }
  if (/^\/paciente\//.test(pathname)) {
    return { parent: { label: "Pacientes", to: "/pacientes" }, current: "Ficha" };
  }
  if (/^\/inventario\/conteo(\/|$)/.test(pathname)) {
    return { parent: { label: "Inventario", to: "/inventario" }, current: "Conteo rápido" };
  }
  if (/^\/inventario\/reposicion(\/|$)/.test(pathname)) {
    return { parent: { label: "Inventario", to: "/inventario" }, current: "Lista de reposición" };
  }
  if (/^\/inventario\/articulo\//.test(pathname)) {
    return { parent: { label: "Inventario", to: "/inventario" }, current: "Detalle de artículo" };
  }
  if (/^\/inventario(\/|$)/.test(pathname)) return { current: "Inventario" };
  if (/^\/facturacion(\/|$)/.test(pathname)) return { current: "Facturación" };
  if (/^\/analitica(\/|$)/.test(pathname)) return { current: "Analítica" };
  if (/^\/vademecum\/monografia\//.test(pathname)) {
    return { parent: { label: "Vademecum", to: "/vademecum" }, current: "Monografía" };
  }
  if (/^\/vademecum\/producto(\/|$)/.test(pathname)) {
    return {
      parent: { label: "Vademecum", to: "/vademecum?tab=productos" },
      current: "Producto registrado",
    };
  }
  if (/^\/vademecum(\/|$)/.test(pathname)) return { current: "Vademecum" };
  if (/^\/configuracion\/cuenta(\/|$)/.test(pathname)) {
    return { parent: { label: "Configuración", to: "/configuracion" }, current: "Cuenta y preferencias" };
  }
  if (/^\/configuracion\/servicios(\/|$)/.test(pathname)) {
    return { parent: { label: "Configuración", to: "/configuracion" }, current: "Servicios" };
  }
  if (/^\/configuracion\/horarios(\/|$)/.test(pathname)) {
    return { parent: { label: "Configuración", to: "/configuracion" }, current: "Horarios y bloqueos" };
  }
  if (/^\/configuracion\/comunicaciones(\/|$)/.test(pathname)) {
    return { parent: { label: "Configuración", to: "/configuracion" }, current: "Comunicaciones" };
  }
  if (/^\/configuracion\/permisos-clinicos(\/|$)/.test(pathname)) {
    return { parent: { label: "Configuración", to: "/configuracion" }, current: "Equipo y permisos" };
  }
  if (/^\/configuracion\/dispositivos(\/|$)/.test(pathname)) {
    return { parent: { label: "Configuración", to: "/configuracion" }, current: "Dispositivos" };
  }
  if (/^\/configuracion\/plantillas(\/|$)/.test(pathname)) {
    return { parent: { label: "Configuración", to: "/configuracion" }, current: "Plantillas clínicas" };
  }
  if (/^\/configuracion\/exportacion(\/|$)/.test(pathname)) {
    return { parent: { label: "Configuración", to: "/configuracion" }, current: "Respaldo y exportación" };
  }
  if (/^\/configuracion\/auditoria(\/|$)/.test(pathname)) {
    return { parent: { label: "Configuración", to: "/configuracion" }, current: "Auditoría" };
  }
  if (/^\/configuracion\/suscripcion(\/|$)/.test(pathname)) {
    return { parent: { label: "Configuración", to: "/configuracion" }, current: "Suscripción" };
  }
  if (/^\/configuracion\/inteligencia-artificial(\/|$)/.test(pathname)) {
    return { parent: { label: "Configuración", to: "/configuracion" }, current: "Inteligencia artificial" };
  }
  if (/^\/configuracion(\/|$)/.test(pathname)) return { current: "Configuración" };
  if (/^\/cambios(\/|$)/.test(pathname)) return { current: "Por revisar" };
  if (/^\/acceso(\/|$)/.test(pathname)) return { current: "Acceso y preparación" };
  if (/^\/registro(\/|$)/.test(pathname)) return { current: "Crear cuenta" };
  if (/^\/diagnostico(\/|$)/.test(pathname)) return { current: "Diagnóstico" };
  if (/^\/desarrollo(\/|$)/.test(pathname)) return { current: "Desarrollo" };
  return { current: "Agenda" };
}

export function initialsFor(name: string): string {
  const cleaned = name
    .trim()
    .replace(/^Consulta\s+de\s+/i, "")
    .replace(/^Dr(?:a)?\.\s+/i, "");
  const initials = cleaned
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0]?.toUpperCase() ?? "")
    .join("");
  return initials || "N";
}

export function avatarToneFor(seed: string): 0 | 1 | 2 | 3 | 4 {
  const sum = [...seed].reduce((acc, ch) => acc + (ch.codePointAt(0) ?? 0), 0);
  return (sum % 5) as 0 | 1 | 2 | 3 | 4;
}

export function identitySummary(
  screen: AccountScreen | null,
  signedIn: boolean,
  accessStatus: CoreStatus["access"],
): IdentitySummary {
  const account = screen?.account ?? null;
  const practiceName = account?.displayName?.trim() || "Sin cuenta activa";
  const roleLabel =
    signedIn && account
      ? screen?.viewerRole === "owner"
        ? "Titular"
        : screen?.viewerRole === "assistant"
          ? "Asistente"
          : null
      : null;

  let statusNote: string | null = null;
  if (!signedIn) {
    statusNote = "Sin sesión";
  } else if (accessStatus === "revoked") {
    statusNote = "Acceso revocado";
  } else if (accessStatus === "inactive") {
    statusNote = "Acceso inactivo";
  } else if (account?.status === "inactive") {
    statusNote = "Cuenta inactiva";
  }

  const roleLine = [roleLabel, statusNote].filter(Boolean).join(" · ") || null;
  const canCreate = Boolean(signedIn && account?.status === "active" && accessStatus === "active");
  const canSearchPatients = Boolean(signedIn && account && accessStatus === "active");

  return {
    practiceName,
    roleLabel,
    statusNote,
    roleLine,
    canCreate,
    canSearchPatients,
    initials: initialsFor(practiceName),
    avatarTone: avatarToneFor(account?.accountId ?? practiceName),
  };
}

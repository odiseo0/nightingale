import type { AccountScreen } from "../../shared/api/account.ts";
import type { BookingContext } from "../../shared/api/appointments.ts";
import type { EntityRow, RuleState } from "../../shared/api/scheduling.ts";

export type SetupChecklistItemId =
  | "account"
  | "professional"
  | "services"
  | "schedule"
  | "communications";

export interface SetupChecklistItem {
  id: SetupChecklistItemId;
  title: string;
  detail: string;
  done: boolean;
  optional: boolean;
  to: string;
  ctaLabel: string;
}

export interface SetupReadinessSummary {
  items: SetupChecklistItem[];
  completedRequired: number;
  totalRequired: number;
}

export interface SetupReadinessSnapshot {
  accountScreen: AccountScreen | null;
  bookingContext: BookingContext | null;
  scheduleRules: readonly EntityRow<RuleState>[];
}

export function evaluateSetupReadiness(
  snapshot: SetupReadinessSnapshot,
): SetupReadinessSummary {
  const account = snapshot.accountScreen?.account ?? null;
  const booking = snapshot.bookingContext;

  const activeProfessionals =
    booking?.professionals.filter((row) => {
      const accepted = row.accepted;
      return accepted ? accepted.status === "active" : Boolean(row.provisional);
    }) ?? [];

  const activeOffers =
    booking?.offers.filter((row) => {
      const serviceActive = row.accepted ? row.accepted.serviceStatus === "active" : true;
      const offerStatus = row.provisional?.status ?? row.accepted?.status;
      return serviceActive && offerStatus === "active";
    }) ?? [];

  const activeRules = snapshot.scheduleRules.filter((row) => {
    const visible = row.provisional?.state ?? row.accepted?.state ?? null;
    return visible?.status === "active";
  });

  const accountDone = Boolean(
    account?.displayName?.trim() && account?.timeZone?.trim(),
  );
  const professionalDone = activeProfessionals.length > 0;
  const servicesDone = activeOffers.length > 0;
  const scheduleDone = activeRules.length > 0;

  const requiredItems: SetupChecklistItem[] = [
    {
      id: "account",
      title: "Cuenta y zona horaria",
      detail: accountDone
        ? `${account?.displayName} (${account?.timeZone})`
        : "Define el nombre público, dirección y zona horaria de la consulta.",
      done: accountDone,
      optional: false,
      to: "/configuracion/cuenta",
      ctaLabel: accountDone ? "Revisar" : "Configurar",
    },
    {
      id: "professional",
      title: "Perfil profesional",
      detail: professionalDone
        ? `${activeProfessionals.length} profesional(es) activo(s) en la consulta.`
        : "Completa tu perfil profesional visible para asignar servicios y agenda.",
      done: professionalDone,
      optional: false,
      to: "/configuracion/servicios",
      ctaLabel: professionalDone ? "Revisar" : "Completar",
    },
    {
      id: "services",
      title: "Servicios y ofertas",
      detail: servicesDone
        ? `${activeOffers.length} oferta(s) activa(s) lista(s) para agendar.`
        : "Activa al menos un servicio con duración para crear citas.",
      done: servicesDone,
      optional: false,
      to: "/configuracion/servicios",
      ctaLabel: servicesDone ? "Ver servicios" : "Crear servicio",
    },
    {
      id: "schedule",
      title: "Horario semanal",
      detail: scheduleDone
        ? `${activeRules.length} regla(s) de horario activas.`
        : "Define tus bloques semanales de atención para mostrar disponibilidad.",
      done: scheduleDone,
      optional: false,
      to: "/configuracion/horarios",
      ctaLabel: scheduleDone ? "Ajustar" : "Definir horario",
    },
  ];

  const remindersEnabled = account?.policy.remindersEnabled ?? true;
  const optionalItem: SetupChecklistItem = {
    id: "communications",
    title: "Recordatorios y equipo",
    detail: remindersEnabled
      ? "Recordatorios activos en la política local. Revisa mensajes o permisos clínicos si trabajas con asistentes."
      : "Recordatorios desactivados en la política de la cuenta. Puedes activarlos o configurar permisos de equipo.",
    done: remindersEnabled,
    optional: true,
    to: "/configuracion/cuenta#comunicaciones",
    ctaLabel: "Abrir comunicaciones",
  };

  return {
    items: [...requiredItems, optionalItem],
    completedRequired: requiredItems.filter((item) => item.done).length,
    totalRequired: requiredItems.length,
  };
}

/** Carga el estado de preparación exclusivamente desde lecturas SQLite locales. */
export async function loadSetupReadiness(): Promise<SetupReadinessSummary> {
  const [{ getAccountView }, { getBookingContext }, { listRules }] =
    await Promise.all([
      import("../../shared/api/account.ts"),
      import("../../shared/api/appointments.ts"),
      import("../../shared/api/scheduling.ts"),
    ]);

  const [accountScreen, bookingContext, scheduleRules] = await Promise.all([
    getAccountView().catch(() => null),
    getBookingContext().catch(() => null),
    listRules().catch(() => []),
  ]);

  return evaluateSetupReadiness({
    accountScreen,
    bookingContext,
    scheduleRules,
  });
}

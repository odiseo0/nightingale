import { avatarToneFor, initialsFor } from "../../app/navigation.ts";
import { normalizeSearchText } from "../../components/primitives/picker-utils.ts";
import type { EntityRow, PatientDirectoryItem, ProfileState } from "../../shared/api/patients";
import { formatPatientDisplayName } from "../../shared/ui/format.ts";

export interface PatientSearchItem {
  patientId: string;
  fullName: string;
  initials: string;
  avatarTone: 0 | 1 | 2 | 3 | 4;
  contactText: string;
  incomplete: boolean;
  to: string;
}

export interface PaletteQuickAction {
  id: string;
  label: string;
  description: string;
  keywords: string;
  to: string;
}

export interface PaletteAccessFlags {
  canCreate: boolean;
  canBook?: boolean;
  canReadBilling: boolean;
  canReadInventory: boolean;
}

export function buildPaletteQuickActions(flags: PaletteAccessFlags): PaletteQuickAction[] {
  const actions: PaletteQuickAction[] = [
    {
      id: "go-agenda",
      label: "Ir a Agenda",
      description: "Citas del día, semana y mes",
      keywords: "agenda citas calendario hoy",
      to: "/agenda",
    },
    {
      id: "go-patients",
      label: "Ir a Pacientes",
      description: "Directorio administrativo local",
      keywords: "pacientes directorio lista ficha",
      to: "/pacientes",
    },
  ];
  if (flags.canCreate) {
    actions.push({
      id: "new-patient",
      label: "Registrar paciente",
      description: "Alta administrativa en el directorio",
      keywords: "nuevo registrar crear paciente alta",
      to: "/pacientes?registrar=1",
    });
    if (flags.canBook !== false) {
      actions.push({
        id: "new-appointment",
        label: "Nueva cita",
        description: "Agendar una cita nueva",
        keywords: "nueva agendar crear cita turno",
        to: "/cita/nueva",
      });
    }
  }
  if (flags.canReadBilling) {
    actions.push({
      id: "go-billing",
      label: "Ir a Facturación",
      description: "Cargos, borradores y pagos",
      keywords: "facturacion cargos pagos cobros recibos",
      to: "/facturacion",
    });
  }
  if (flags.canReadInventory) {
    actions.push({
      id: "go-inventory",
      label: "Ir a Inventario",
      description: "Existencias, lotes y reposición",
      keywords: "inventario insumos stock lotes reposicion",
      to: "/inventario",
    });
  }
  actions.push(
    {
      id: "go-vademecum",
      label: "Ir a Vademecum",
      description: "Catálogo venezolano de referencia",
      keywords: "vademecum medicamentos monografias productos",
      to: "/vademecum",
    },
    {
      id: "go-settings",
      label: "Ir a Configuración",
      description: "Cuenta, servicios, horarios y equipo",
      keywords: "configuracion ajustes cuenta servicios horarios dispositivos",
      to: "/configuracion",
    },
  );
  return actions;
}

export function filterQuickActions(
  actions: readonly PaletteQuickAction[],
  query: string,
): PaletteQuickAction[] {
  const needle = normalizeSearchText(query);
  if (!needle) return [...actions];
  return actions.filter((action) =>
    normalizeSearchText(`${action.label} ${action.description} ${action.keywords}`).includes(needle),
  );
}

export function formatPhone(code: string | null, phone: string | null): string | null {
  const number = phone?.trim();
  if (!number) return null;
  const prefix = code?.trim();
  return prefix ? `${prefix} ${number}` : number;
}

export function toPatientSearchItem(
  row: EntityRow<ProfileState>,
  responsiblePhone?: string | null,
): PatientSearchItem | null {
  const state = row.provisional?.state ?? row.accepted?.state ?? null;
  if (!state) return null;

  const fullName = formatPatientDisplayName(state.fullName);
  const directPhone = formatPhone(state.phoneCode, state.phone);
  const responsible = responsiblePhone?.trim() || null;
  const contactText = directPhone
    ? directPhone
    : responsible
      ? `Responsable · ${responsible}`
      : "Sin teléfono";

  return {
    patientId: state.patientId,
    fullName,
    initials: initialsFor(fullName),
    avatarTone: avatarToneFor(state.patientId),
    contactText,
    incomplete: state.completionStatus !== "complete",
    to: `/paciente/${state.patientId}`,
  };
}

export function toDirectorySearchItem(item: PatientDirectoryItem): PatientSearchItem | null {
  const responsiblePhone = item.responsible
    ? formatPhone(item.responsible.phoneCode, item.responsible.phone)
    : null;
  return toPatientSearchItem(item.row, responsiblePhone);
}

export function nextSearchIndex(
  current: number,
  count: number,
  key: "ArrowDown" | "ArrowUp",
): number {
  if (count <= 0) return -1;
  if (key === "ArrowDown") {
    return Math.min(count - 1, current < 0 ? 0 : current + 1);
  }
  return current <= 0 ? -1 : current - 1;
}

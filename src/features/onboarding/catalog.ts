import type {
  OnboardingState,
  OnboardingTourId,
  SpecialtyModule,
} from "../../shared/api/account.ts";
import type {
  ClinicalDocumentPermissions,
  ClinicalPermissions,
} from "../../shared/api/clinical.ts";

export const DEFAULT_ONBOARDING_STATE: OnboardingState = {
  schemaVersion: 1,
  welcomeStatus: "pending",
  bannerDismissed: false,
  tours: {
    agenda: false,
    patients: false,
    clinical: false,
    inventory: false,
    vademecum: false,
    settings: false,
  },
};

export type OnboardingTargetId =
  | "shell-nav"
  | "shell-search"
  | "shell-help"
  | "agenda-views"
  | "agenda-controls"
  | "agenda-new-appointment"
  | "patients-search"
  | "patients-new"
  | "patients-list"
  | "clinical-safety-strip"
  | "clinical-quick-actions"
  | "clinical-sections-nav"
  | "clinical-specialty-section"
  | "inventory-summary"
  | "inventory-actions"
  | "inventory-list"
  | "vademecum-banner"
  | "vademecum-tabs"
  | "vademecum-search"
  | "settings-nav";

export const ALL_ONBOARDING_TARGET_IDS: readonly OnboardingTargetId[] = [
  "shell-nav",
  "shell-search",
  "shell-help",
  "agenda-views",
  "agenda-controls",
  "agenda-new-appointment",
  "patients-search",
  "patients-new",
  "patients-list",
  "clinical-safety-strip",
  "clinical-quick-actions",
  "clinical-sections-nav",
  "clinical-specialty-section",
  "inventory-summary",
  "inventory-actions",
  "inventory-list",
  "vademecum-banner",
  "vademecum-tabs",
  "vademecum-search",
  "settings-nav",
];

export interface OnboardingCapabilities {
  viewerRole: "owner" | "assistant";
  canManage: boolean;
  canReadClinical: boolean;
  canReadSafetyStrip: boolean;
  canWriteNotes: boolean;
  canWriteEncounters: boolean;
  canReadEncounters: boolean;
  canReadSpecialtyTemplates: boolean;
  canReadInventory: boolean;
  canManageInventory: boolean;
  enabledSpecialtyModules: readonly SpecialtyModule[];
}

export interface OnboardingStep {
  id: string;
  targetId: OnboardingTargetId;
  title: string;
  body: string;
  placement?: "bottom" | "top" | "right" | "left";
  unavailableHint?: string;
}

export interface OnboardingTourDefinition {
  id: OnboardingTourId;
  title: string;
  summary: string;
  kind: "route" | "contextual";
  route?: string;
  routePattern?: RegExp;
  unavailableHint?: string;
  fallbackRoute?: string;
  fallbackCtaLabel?: string;
  steps: OnboardingStep[];
}

export type WizardStepKind = "welcome" | "workflow" | "setup" | "tours";

export interface WizardStepDefinition {
  id: WizardStepKind;
  title: string;
  subtitle: string;
}

const SPECIALTY_LABELS: Record<SpecialtyModule, string> = {
  pediatrics: "Pediatría",
  neonatology: "Neonatología",
  adolescent_medicine: "Medicina adolescente",
  dentistry: "Odontología",
  orthodontics: "Ortodoncia",
  endodontics: "Endodoncia",
  pediatric_dentistry: "Odontopediatría",
};

export function hasAnyClinicalReadAccess(
  permissions: ClinicalPermissions | null | undefined,
  docPermissions?: ClinicalDocumentPermissions | null,
): boolean {
  if (docPermissions?.clinicalDocumentsRead === "granted") return true;
  if (!permissions) return false;
  return Object.values(permissions).some((level) => level !== "none");
}

export function buildOnboardingCapabilities(input: {
  viewerRole: "owner" | "assistant";
  canManage: boolean;
  clinicalPermissions?: ClinicalPermissions | null;
  clinicalDocumentPermissions?: ClinicalDocumentPermissions | null;
  canReadInventory: boolean;
  canManageInventory?: boolean;
  enabledSpecialtyModules?: readonly SpecialtyModule[];
}): OnboardingCapabilities {
  const perms = input.clinicalPermissions ?? null;
  const docPerms = input.clinicalDocumentPermissions ?? null;
  const canReadClinical = hasAnyClinicalReadAccess(perms, docPerms);
  const canReadSafetyStrip = Boolean(
    perms &&
      (perms.clinicalProfile !== "none" ||
        perms.allergies !== "none" ||
        perms.conditions !== "none"),
  );
  return {
    viewerRole: input.viewerRole,
    canManage: input.canManage,
    canReadClinical,
    canReadSafetyStrip,
    canWriteNotes: perms?.notes === "read_write",
    canWriteEncounters: perms?.encounters === "read_write",
    canReadEncounters: Boolean(perms && perms.encounters !== "none"),
    canReadSpecialtyTemplates: Boolean(
      perms && perms.specialtyTemplates !== "none",
    ),
    canReadInventory: input.canReadInventory,
    canManageInventory: Boolean(input.canManageInventory),
    enabledSpecialtyModules: input.enabledSpecialtyModules ?? [],
  };
}

export function isOwnerManager(capabilities: OnboardingCapabilities): boolean {
  return capabilities.viewerRole === "owner" && capabilities.canManage;
}

export function getWizardSteps(
  capabilities: OnboardingCapabilities,
): WizardStepDefinition[] {
  const ownerManager = isOwnerManager(capabilities);
  const steps: WizardStepDefinition[] = [
    {
      id: "welcome",
      title: ownerManager
        ? "Bienvenido a tu consulta en Nightingale"
        : "Bienvenido al espacio de trabajo",
      subtitle: ownerManager
        ? "Una vista rápida para organizar tu consulta y recorrer las áreas principales."
        : "Conoce cómo moverte por la agenda y los módulos autorizados para tu rol.",
    },
    {
      id: "workflow",
      title: "Trabajo rápido en este equipo",
      subtitle:
        "Todo se guarda al instante en tu equipo; el sistema sincroniza en segundo plano.",
    },
  ];

  if (ownerManager) {
    steps.push({
      id: "setup",
      title: "Puesta en marcha de la consulta",
      subtitle:
        "Comprueba los datos esenciales de cuenta, servicios y horarios desde la configuración real.",
    });
  }

  steps.push({
    id: "tours",
    title: "Guías interactivas por módulo",
    subtitle:
      "Puedes iniciar un recorrido corto sobre la pantalla real ahora o retomarlo luego desde Ayuda.",
  });

  return steps;
}

function formatSpecialtyList(modules: readonly SpecialtyModule[]): string {
  const names = modules.map((mod) => SPECIALTY_LABELS[mod] ?? mod);
  return names.join(", ");
}

function getVisibleSpecialtyModules(
  capabilities: OnboardingCapabilities,
): SpecialtyModule[] {
  return capabilities.enabledSpecialtyModules.filter((mod) => {
    if (mod === "pediatrics" || mod === "neonatology" || mod === "adolescent_medicine") {
      return capabilities.canReadEncounters;
    }
    if (mod === "dentistry" || mod === "orthodontics" || mod === "endodontics") {
      return capabilities.canReadSpecialtyTemplates;
    }
    if (mod === "pediatric_dentistry") {
      return capabilities.canReadEncounters || capabilities.canReadSpecialtyTemplates;
    }
    return false;
  });
}

export function getAvailableTours(
  capabilities: OnboardingCapabilities,
): OnboardingTourDefinition[] {
  const tours: OnboardingTourDefinition[] = [
    {
      id: "agenda",
      title: "Agenda diaria y citas",
      summary: "Cambiar vistas, filtrar horarios, agendar citas y buscar pacientes.",
      kind: "route",
      route: "/agenda",
      steps: [
        {
          id: "agenda-shell-nav",
          targetId: "shell-nav",
          title: "Áreas de trabajo",
          body: "Desde esta barra alternas entre Agenda, Pacientes, los módulos permitidos y Configuración.",
          placement: "right",
        },
        {
          id: "agenda-views-step",
          targetId: "agenda-views",
          title: "Vistas Día, Semana y Mes",
          body: "Elige la escala que necesites para revisar bloques disponibles y citas programadas.",
          placement: "bottom",
        },
        {
          id: "agenda-controls-step",
          targetId: "agenda-controls",
          title: "Filtros y cambio rápido de fecha",
          body: "Cambia rápidamente de fecha o vuelve a Hoy; al pasar a Semana/Mes o tener varios servicios, aquí aparecen los filtros de estado y servicio.",
          placement: "bottom",
        },
        {
          id: "agenda-new-step",
          targetId: "agenda-new-appointment",
          title: "Nueva cita y guardado local",
          body: "Programa una cita en segundos. Se guarda de inmediato en este equipo y solo aparece en «Por revisar» si surge un conflicto.",
          placement: "bottom",
          unavailableHint:
            "El botón «Nueva cita» aparecerá aquí en cuanto tengas al menos un profesional y un servicio activo en Configuración → Servicios.",
        },
        {
          id: "agenda-search-step",
          targetId: "shell-search",
          title: "Búsqueda rápida de pacientes",
          body: "Abre la búsqueda local desde este botón o con Ctrl+K para ir directo a una ficha.",
          placement: "bottom",
        },
      ],
    },
    {
      id: "patients",
      title: "Directorio y ficha administrativa",
      summary: "Buscar pacientes, registrar contactos y abrir su ficha.",
      kind: "route",
      route: "/pacientes",
      steps: [
        {
          id: "patients-search-step",
          targetId: "patients-search",
          title: "Buscar en el directorio local",
          body: "Filtra por nombre, teléfono o documento dentro de los registros sincronizados en este equipo.",
          placement: "bottom",
        },
        {
          id: "patients-new-step",
          targetId: "patients-new",
          title: "Registrar paciente nuevo",
          body: "Crea una ficha administrativa mínima con datos de contacto y consentimiento de comunicación.",
          placement: "bottom",
        },
        {
          id: "patients-list-step",
          targetId: "patients-list",
          title: "Abrir ficha del paciente",
          body: "Selecciona un paciente para revisar sus citas, responsables y, si tienes permiso, su registro clínico.",
          placement: "top",
        },
      ],
    },
  ];

  if (capabilities.canReadClinical) {
    const clinicalSteps: OnboardingStep[] = [];
    if (capabilities.canReadSafetyStrip) {
      clinicalSteps.push({
        id: "clinical-safety-step",
        targetId: "clinical-safety-strip",
        title: "Resumen rápido de seguridad",
        body: "Al cambiar a cualquier sección clínica, esta cabecera fija muestra alergias y condiciones activas para consultarlas sin perder el contexto.",
        placement: "bottom",
      });
    }
    if (capabilities.canWriteNotes || capabilities.canWriteEncounters) {
      clinicalSteps.push({
        id: "clinical-actions-step",
        targetId: "clinical-quick-actions",
        title: "Notas y atenciones",
        body: "Registra nuevas notas o atenciones clínicas sin salir de la ficha del paciente.",
        placement: "bottom",
      });
    }
    clinicalSteps.push({
      id: "clinical-sections-step",
      targetId: "clinical-sections-nav",
      title: "Secciones clínicas autorizadas",
      body: "Solo se muestran las secciones permitidas para tu usuario; la información clínica permanece separada del área administrativa.",
      placement: "right",
    });
    const visibleModules = getVisibleSpecialtyModules(capabilities);
    if (visibleModules.length > 0) {
      clinicalSteps.push({
        id: "clinical-specialty-step",
        targetId: "clinical-specialty-section",
        title: "Módulos de especialidad activos",
        body: `Esta consulta tiene habilitado: ${formatSpecialtyList(visibleModules)}.`,
        placement: "right",
      });
    }

    tours.push({
      id: "clinical",
      title: "Registro clínico del paciente",
      summary: "Seguridad clínica, notas/atenciones y secciones permitidas.",
      kind: "contextual",
      routePattern: /^\/paciente\/[^/]+\/clinica(?:[/?#]|$)/,
      unavailableHint: "Disponible al abrir el registro clínico de un paciente.",
      fallbackRoute: "/pacientes",
      fallbackCtaLabel: "Ir a Pacientes",
      steps: clinicalSteps,
    });
  }

  if (capabilities.canReadInventory) {
    const actionsCopy = capabilities.canManageInventory
      ? "Registra conteos físicos rápidos, gestiona la reposición y administra ubicaciones o plantillas."
      : "Realiza conteos rápidos o revisa artículos pendientes de reposición según tus permisos.";
    tours.push({
      id: "inventory",
      title: "Inventario del consultorio",
      summary: "Alertas FEFO, existencias, conteo rápido y reposición.",
      kind: "route",
      route: "/inventario",
      steps: [
        {
          id: "inventory-summary-step",
          targetId: "inventory-summary",
          title: "Alertas y vencimientos FEFO",
          body: "Filtra al instante insumos agotados, bajo mínimo o próximos a vencer.",
          placement: "bottom",
        },
        {
          id: "inventory-actions-step",
          targetId: "inventory-actions",
          title: "Conteo rápido y reposición",
          body: actionsCopy,
          placement: "bottom",
        },
        {
          id: "inventory-list-step",
          targetId: "inventory-list",
          title: "Catálogo de insumos e instrumental",
          body: "Abre cualquier artículo para registrar consumos, lotes o seguimiento de esterilización.",
          placement: "top",
        },
      ],
    });
  }

  tours.push({
    id: "vademecum",
    title: "Vademecum de referencia",
    summary: "Consulta farmacológica en línea de solo lectura.",
    kind: "route",
    route: "/vademecum",
    steps: [
      {
        id: "vademecum-banner-step",
        targetId: "vademecum-banner",
        title: "Catálogo en línea independiente",
        body: "Es una referencia de solo lectura separada de las fichas de pacientes; requiere conexión a internet.",
        placement: "bottom",
      },
      {
        id: "vademecum-search-step",
        targetId: "vademecum-search",
        title: "Búsqueda rápida",
        body: "Busca por principio activo, código ATC o registro sanitario.",
        placement: "bottom",
      },
      {
        id: "vademecum-tabs-step",
        targetId: "vademecum-tabs",
        title: "Monografías y productos",
        body: "Alterna entre principios activos y productos registrados para consultar indicaciones o presentaciones.",
        placement: "bottom",
      },
    ],
  });

  const ownerManager = isOwnerManager(capabilities);
  tours.push({
    id: "settings",
    title: "Configuración y ayuda",
    summary: ownerManager
      ? "Cuenta, servicios, horarios, comunicaciones y permisos del equipo."
      : "Preferencias personales, ayuda y diagnóstico técnico.",
    kind: "route",
    route: "/configuracion/cuenta",
    steps: [
      {
        id: "settings-nav-step",
        targetId: "settings-nav",
        title: ownerManager
          ? "Secciones de administración"
          : "Preferencias de este equipo",
        body: ownerManager
          ? "Ajusta datos de consulta, servicios, horarios, recordatorios, permisos clínicos del equipo y dispositivos."
          : "Configura tus preferencias locales como formato de hora o visualización; la gestión de consulta pertenece al titular.",
        placement: "right",
      },
      {
        id: "settings-help-step",
        targetId: "shell-help",
        title: "Volver a estas guías",
        body: "Desde Ayuda puedes repetir cualquier recorrido, abrir el asistente inicial o revisar el diagnóstico técnico.",
        placement: "right",
        unavailableHint:
          "En pantallas pequeñas, Ayuda está dentro del menú «Más» en la barra inferior.",
      },
    ],
  });

  return tours;
}

export function isTourAvailableOnPath(
  tour: OnboardingTourDefinition,
  pathname: string,
): boolean {
  if (tour.kind === "route") return true;
  const cleanPath = pathname.split(/[?#]/, 1)[0] ?? pathname;
  return Boolean(tour.routePattern?.test(cleanPath));
}

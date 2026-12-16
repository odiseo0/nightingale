import type {
  BatchStatus,
  CatalogStatus,
  CostCurrency,
  CountingUnit,
  ExpiryBand,
  InstrumentStatus,
  ItemCategory,
  ItemKind,
  MovementKind,
  StockStatus,
  TemplateProfile,
} from "../../shared/api/inventory";

export const ITEM_KIND_LABELS: Record<ItemKind, string> = {
  consumable: "Consumible general",
  expirable_consumable: "Consumible con caducidad (FEFO)",
  reusable_instrument: "Instrumental reutilizable",
};

export const ITEM_CATEGORY_LABELS: Record<ItemCategory, string> = {
  ppe_biosafety: "EPP y bioseguridad",
  wound_care_injection: "Curación e inyectables",
  reusable_instruments: "Instrumental reutilizable",
  diagnostic_equipment: "Equipo diagnóstico",
  emergency_kit: "Botiquín de urgencia",
  specialty_supplies: "Insumos de especialidad",
  waste_and_office: "Desechos y consultorio",
};

export const COUNTING_UNIT_LABELS: Record<CountingUnit, { singular: string; plural: string }> = {
  unit: { singular: "unidad", plural: "unidades" },
  box: { singular: "caja", plural: "cajas" },
  pack: { singular: "paquete", plural: "paquetes" },
  bottle: { singular: "frasco", plural: "frascos" },
  roll: { singular: "rollo", plural: "rollos" },
  kit: { singular: "kit", plural: "kits" },
  set: { singular: "set", plural: "sets" },
  tray: { singular: "bandeja", plural: "bandejas" },
};

export const STOCK_STATUS_LABELS: Record<StockStatus, string> = {
  ok: "En orden",
  low_stock: "Bajo mínimo",
  out_of_stock: "Agotado",
};

export const EXPIRY_BAND_LABELS: Record<ExpiryBand, string> = {
  expired: "Vencido",
  expiring_30d: "Vence <=30 d",
  expiring_60d: "Vence <=60 d",
  expiring_90d: "Vence <=90 d",
  valid: "Vigente",
};

export const BATCH_STATUS_LABELS: Record<BatchStatus, string> = {
  active: "Activo",
  quarantined: "Cuarentena",
  depleted: "Agotado",
};

export const INSTRUMENT_STATUS_LABELS: Record<InstrumentStatus, string> = {
  operational: "Operativo",
  in_sterilization: "En esterilización",
  maintenance: "Mantenimiento",
  damaged: "Dañado",
  retired: "Retirado",
};

export const CATALOG_STATUS_LABELS: Record<CatalogStatus, string> = {
  active: "Activo",
  inactive: "Archivado",
};

export const MOVEMENT_KIND_LABELS: Record<MovementKind, string> = {
  purchase_in: "Ingreso de stock",
  usage_out: "Uso en consulta",
  cycle_count_adjustment: "Ajuste por conteo",
  waste_expired: "Merma por vencimiento",
  waste_damaged: "Merma por daño",
  return_in: "Devolución / reingreso",
  instrument_status_change: "Cambio de estado",
};

export const TEMPLATE_PROFILE_META: Record<
  TemplateProfile,
  { label: string; description: string }
> = {
  general: {
    label: "Consultorio general",
    description: "Guantes, gasas, jeringas, bioseguridad, alcohol y equipo básico.",
  },
  pediatrics: {
    label: "Pediatría",
    description: "Insumos pediátricos, baja lenguas, termometría y control infantil.",
  },
  dentistry: {
    label: "Odontología",
    description: "Anestesia dental, eyectores, resinas, fresas e instrumental clínico.",
  },
};

export const COST_CURRENCY_OPTIONS: CostCurrency[] = ["USD", "VES"];

export const ITEM_KIND_OPTIONS = (Object.keys(ITEM_KIND_LABELS) as ItemKind[]).map((value) => ({
  value,
  label: ITEM_KIND_LABELS[value],
}));

export const ITEM_CATEGORY_OPTIONS = (Object.keys(ITEM_CATEGORY_LABELS) as ItemCategory[]).map(
  (value) => ({ value, label: ITEM_CATEGORY_LABELS[value] }),
);

export const COUNTING_UNIT_OPTIONS = (Object.keys(COUNTING_UNIT_LABELS) as CountingUnit[]).map(
  (value) => ({ value, label: COUNTING_UNIT_LABELS[value].plural }),
);

export const INSTRUMENT_STATUS_OPTIONS = (
  Object.keys(INSTRUMENT_STATUS_LABELS) as InstrumentStatus[]
).map((value) => ({ value, label: INSTRUMENT_STATUS_LABELS[value] }));

export function formatQtyWithUnit(qty: number, unit: CountingUnit): string {
  const meta = COUNTING_UNIT_LABELS[unit] ?? { singular: "unidad", plural: "unidades" };
  return `${qty} ${Math.abs(qty) === 1 ? meta.singular : meta.plural}`;
}

export function formatCost(amount: string | null, currency: CostCurrency | null): string {
  if (!amount || !currency) return "—";
  return `${currency} ${amount}`;
}

export function inventoryErrorMessage(error: unknown): string {
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error === "object") {
    const record = error as { code?: unknown; message?: unknown };
    const code = typeof record.code === "string" ? record.code : "";
    const message = typeof record.message === "string" ? record.message.trim() : "";
    switch (code) {
      case "INSUFFICIENT_STOCK":
        return message || "No hay existencias utilizables suficientes para realizar este movimiento.";
      case "PERMISSION_DENIED":
        return message || "Tu perfil actual no tiene permiso para ejecutar esta acción.";
      case "DUPLICATE_NAME":
        return message || "Ya existe un registro con ese nombre en el catálogo.";
      case "VERSION_CONFLICT":
        return message || "El registro cambió en otra sesión. Recarga los datos e inténtalo de nuevo.";
      case "VALIDATION_ERROR":
        return message || "Revisa los campos obligatorios antes de continuar.";
      case "NOT_FOUND":
        return message || "No se encontró el registro solicitado.";
      case "AUTHENTICATION_REQUIRED":
        return "Debes iniciar sesión y seleccionar una cuenta activa.";
      case "ENTITY_INACTIVE":
        return message || "La ubicación o proveedor seleccionado está archivado.";
      case "ALREADY_EXISTS":
        return message || "Este registro ya existe en el catálogo.";
      case "BATCH_REQUIRED_FOR_EXPIRABLE":
        return message || "Los consumibles con caducidad requieren registrar lote y vencimiento para aumentar stock.";
      case "BATCH_UNAVAILABLE":
        return message || "El lote seleccionado no está disponible o se encuentra en cuarentena.";
      case "BATCH_EXPIRED":
        return message || "El lote seleccionado está vencido y no puede usarse en consulta.";
      case "ITEM_INACTIVE":
        return message || "El artículo está archivado; reactívalo antes de operar.";
      case "ITEM_KIND_MISMATCH":
        return message || "La operación no corresponde al tipo de artículo seleccionado.";
      default:
        if (message) return message;
    }
  }
  return "No se pudo completar la operación en inventario.";
}

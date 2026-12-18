import type { InventoryAccess, InventoryPermissions } from "../../shared/api/account";
import type {
  CatalogStatus,
  CostCurrency,
  CountingUnit,
  InstrumentStatus,
  InventoryBatchView,
  InventoryItemView,
  ItemCategory,
  ItemKind,
} from "../../shared/api/inventory";

export type InventoryAlertFilter = "all" | "out_of_stock" | "low_stock" | "expiring_30d" | "expired";

export interface InventoryFilters {
  query: string;
  category: ItemCategory | "all";
  locationId: string | "all";
  itemKind: ItemKind | "all";
  alert: InventoryAlertFilter;
  showInactive: boolean;
}

export interface ItemFormValues {
  name: string;
  sku: string;
  itemKind: ItemKind;
  category: ItemCategory;
  countingUnit: CountingUnit;
  packSizeNote: string;
  locationId: string;
  preferredSupplierId: string;
  initialQty: string;
  minStock: string;
  parLevel: string;
  instrumentStatus: InstrumentStatus;
  maintenanceNotes: string;
  nextMaintenanceDate: string;
  lastUnitCost: string;
  costCurrency: "" | CostCurrency;
  notes: string;
}

const DECIMAL_COST_RE = /^\d+(\.\d{1,2})?$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_V7_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isCanonicalUuidV7(value: string | null | undefined): boolean {
  return Boolean(value && UUID_V7_RE.test(value.trim()));
}

function isUsableBatchInAlert(batch: InventoryBatchView, band: "expiring_30d" | "expired"): boolean {
  return batch.qtyRemaining > 0 && batch.expiryBand === band;
}

export function sortBatchesFefo(batches: InventoryBatchView[]): InventoryBatchView[] {
  const rank = (b: InventoryBatchView): number => {
    if (b.status === "active" && b.qtyRemaining > 0) return 0;
    if (b.status === "quarantined" && b.qtyRemaining > 0) return 1;
    return 2;
  };
  return [...batches].sort((a, b) => {
    const rDiff = rank(a) - rank(b);
    if (rDiff !== 0) return rDiff;
    return a.expiresAt.localeCompare(b.expiresAt);
  });
}

export function nearestExpiringBatch(item: InventoryItemView): InventoryBatchView | null {
  const available = sortBatchesFefo(item.batches).filter((b) => b.qtyRemaining > 0);
  if (available.length === 0) return null;
  const expiredOrSoon = available.find(
    (b) => b.expiryBand === "expired" || b.expiryBand === "expiring_30d",
  );
  return expiredOrSoon ?? available[0] ?? null;
}

function alertPriority(item: InventoryItemView): number {
  if (item.status === "inactive") return 5;
  const trackStock = item.itemKind !== "reusable_instrument";
  if (trackStock && item.currentQty === 0) return 0;
  if (item.batches.some((b) => isUsableBatchInAlert(b, "expired"))) return 1;
  if (trackStock && item.stockStatus === "low_stock") return 2;
  if (item.batches.some((b) => isUsableBatchInAlert(b, "expiring_30d"))) return 3;
  return 4;
}

function matchesAlert(item: InventoryItemView, alert: InventoryAlertFilter): boolean {
  if (alert === "all") return true;
  if (item.status !== "active") return false;
  switch (alert) {
    case "out_of_stock":
      return item.itemKind !== "reusable_instrument" && item.currentQty === 0;
    case "low_stock":
      return (
        item.itemKind !== "reusable_instrument" &&
        item.currentQty > 0 &&
        item.currentQty <= item.minStock
      );
    case "expiring_30d":
      return item.batches.some((b) => isUsableBatchInAlert(b, "expiring_30d"));
    case "expired":
      return item.batches.some((b) => isUsableBatchInAlert(b, "expired"));
  }
}

export function filterInventoryItems(
  items: InventoryItemView[],
  filters: InventoryFilters,
): InventoryItemView[] {
  const q = filters.query.trim().toLocaleLowerCase("es");
  const filtered = items.filter((item) => {
    if (!filters.showInactive && item.status !== "active") return false;
    if (!matchesAlert(item, filters.alert)) return false;
    if (filters.category !== "all" && item.category !== filters.category) return false;
    if (filters.locationId !== "all" && (item.locationId ?? "") !== filters.locationId) return false;
    if (filters.itemKind !== "all" && item.itemKind !== filters.itemKind) return false;
    if (!q) return true;
    const haystack = [item.name, item.sku, item.packSizeNote, item.notes]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase("es");
    return haystack.includes(q);
  });

  return filtered.sort((a, b) => {
    const pDiff = alertPriority(a) - alertPriority(b);
    if (pDiff !== 0) return pDiff;
    return a.name.localeCompare(b.name, "es");
  });
}

function parseNonNegativeInt(raw: string): number | null {
  if (!/^\d+$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

function parsePositiveInt(raw: string): number | null {
  const n = parseNonNegativeInt(raw);
  return n !== null && n >= 1 ? n : null;
}

export function isValidIsoDate(raw: string): boolean {
  const trimmed = raw.trim();
  if (!ISO_DATE_RE.test(trimmed)) return false;
  const [y, m, d] = trimmed.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function validateCostPairInputs(
  amount: string,
  currency: string,
): { costError?: string; currencyError?: string } {
  const cleanCost = amount.trim();
  const cleanCurr = currency.trim();
  if (!cleanCost && !cleanCurr) return {};
  if (cleanCost && !cleanCurr) {
    return { currencyError: "Selecciona la moneda junto al costo." };
  }
  if (!cleanCost && cleanCurr) {
    return { costError: "Indica el monto o limpia la moneda." };
  }
  if (!DECIMAL_COST_RE.test(cleanCost)) {
    return { costError: "Ingresa un monto decimal válido (ej. 12.50)." };
  }
  return {};
}

export function validateItemForm(
  values: ItemFormValues,
  mode: "create" | "edit",
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!values.name.trim()) {
    errors.name = "El nombre del artículo es obligatorio.";
  }

  if (mode === "create") {
    const initQty = parseNonNegativeInt(values.initialQty);
    if (initQty === null) {
      errors.initialQty = "La cantidad inicial debe ser un número entero mayor o igual a 0.";
    } else if (values.itemKind === "expirable_consumable" && initQty > 0) {
      errors.initialQty = "Los consumibles con caducidad inician en 0; ingresa stock mediante lote.";
    }
  }

  const minStock = parseNonNegativeInt(values.minStock);
  const parLevel = parseNonNegativeInt(values.parLevel);
  if (minStock === null) {
    errors.minStock = "El stock mínimo debe ser un entero mayor o igual a 0.";
  }
  if (parLevel === null) {
    errors.parLevel = "El nivel ideal debe ser un entero mayor o igual a 0.";
  }
  if (minStock !== null && parLevel !== null && minStock > parLevel) {
    errors.parLevel = "El nivel ideal debe ser mayor o igual al stock mínimo.";
  }

  if (
    values.itemKind === "reusable_instrument" &&
    values.nextMaintenanceDate.trim() &&
    !isValidIsoDate(values.nextMaintenanceDate)
  ) {
    errors.nextMaintenanceDate = "Usa una fecha válida en formato AAAA-MM-DD.";
  }

  const costCheck = validateCostPairInputs(values.lastUnitCost, values.costCurrency);
  if (costCheck.costError) errors.lastUnitCost = costCheck.costError;
  if (costCheck.currencyError) errors.costCurrency = costCheck.currencyError;

  return errors;
}

export function createEmptyItemForm(defaultLocationId = ""): ItemFormValues {
  return {
    name: "",
    sku: "",
    itemKind: "consumable",
    category: "ppe_biosafety",
    countingUnit: "unit",
    packSizeNote: "",
    locationId: defaultLocationId,
    preferredSupplierId: "",
    initialQty: "0",
    minStock: "2",
    parLevel: "6",
    instrumentStatus: "operational",
    maintenanceNotes: "",
    nextMaintenanceDate: "",
    lastUnitCost: "",
    costCurrency: "",
    notes: "",
  };
}

export function formValuesFromItem(item: InventoryItemView): ItemFormValues {
  return {
    name: item.name,
    sku: item.sku ?? "",
    itemKind: item.itemKind,
    category: item.category,
    countingUnit: item.countingUnit,
    packSizeNote: item.packSizeNote ?? "",
    locationId: item.locationId ?? "",
    preferredSupplierId: item.preferredSupplierId ?? "",
    initialQty: String(item.currentQty),
    minStock: String(item.minStock),
    parLevel: String(item.parLevel),
    instrumentStatus: item.instrumentStatus ?? "operational",
    maintenanceNotes: item.maintenanceNotes ?? "",
    nextMaintenanceDate: item.nextMaintenanceDate ?? "",
    lastUnitCost: item.lastUnitCost ?? "",
    costCurrency: item.costCurrency ?? "",
    notes: item.notes ?? "",
  };
}

function nullableTrimmed(raw: string): string | null {
  const t = raw.trim();
  return t ? t : null;
}

export function buildItemUpdatePatch(
  original: InventoryItemView,
  values: ItemFormValues,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {
    name: values.name.trim(),
    sku: nullableTrimmed(values.sku),
    category: values.category,
    countingUnit: values.countingUnit,
    packSizeNote: nullableTrimmed(values.packSizeNote),
    locationId: nullableTrimmed(values.locationId),
    preferredSupplierId: nullableTrimmed(values.preferredSupplierId),
    minStock: Number(values.minStock.trim()),
    parLevel: Number(values.parLevel.trim()),
    lastUnitCost: nullableTrimmed(values.lastUnitCost),
    costCurrency: values.costCurrency ? values.costCurrency : null,
    notes: nullableTrimmed(values.notes),
  };
  if (original.itemKind === "reusable_instrument") {
    patch.maintenanceNotes = nullableTrimmed(values.maintenanceNotes);
    patch.nextMaintenanceDate = nullableTrimmed(values.nextMaintenanceDate);
  }
  return patch;
}

export function buildSupplierPhoneFields(
  phoneCode: string,
  phone: string,
): { phoneCode: string | null; phone: string | null; error?: string } {
  const cleanCode = phoneCode.trim();
  const cleanPhone = phone.trim();
  if (!cleanCode && !cleanPhone) {
    return { phoneCode: null, phone: null };
  }
  if (!cleanCode || !cleanPhone) {
    return {
      phoneCode: null,
      phone: null,
      error: "Indica código país (+58) y número de teléfono juntos, o deja ambos vacíos.",
    };
  }
  if (!/^\+\d{1,4}$/.test(cleanCode)) {
    return {
      phoneCode: null,
      phone: null,
      error: "El código telefónico debe iniciar con + seguido de 1 a 4 dígitos.",
    };
  }
  if (!/^\d{7,14}$/.test(cleanPhone)) {
    return {
      phoneCode: null,
      phone: null,
      error: "El número telefónico debe contener entre 7 y 14 dígitos sin espacios.",
    };
  }
  return { phoneCode: cleanCode, phone: cleanPhone };
}

export function validateRestockInForm(input: {
  itemKind: ItemKind;
  qty: string;
  batchCode: string;
  expiresAt: string;
  unitCost: string;
  costCurrency: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (parsePositiveInt(input.qty) === null) {
    errors.qty = "La cantidad a ingresar debe ser al menos 1.";
  }

  const hasBatch = Boolean(input.batchCode.trim());
  const hasExpiry = Boolean(input.expiresAt.trim());
  if (input.itemKind === "expirable_consumable") {
    if (!hasBatch) errors.batchCode = "Indica el código de lote.";
    if (!hasExpiry || !isValidIsoDate(input.expiresAt)) {
      errors.expiresAt = "Indica una fecha de vencimiento válida (AAAA-MM-DD).";
    }
  } else if (hasBatch !== hasExpiry) {
    if (!hasBatch) errors.batchCode = "Completa el lote junto con la fecha de vencimiento.";
    if (!hasExpiry) errors.expiresAt = "Indica la fecha de vencimiento del lote.";
  } else if (hasExpiry && !isValidIsoDate(input.expiresAt)) {
    errors.expiresAt = "Usa una fecha válida en formato AAAA-MM-DD.";
  }

  const costCheck = validateCostPairInputs(input.unitCost, input.costCurrency);
  if (costCheck.costError) errors.unitCost = costCheck.costError;
  if (costCheck.currencyError) errors.costCurrency = costCheck.currencyError;
  return errors;
}

export function normalizeInventoryPermissions(
  current: InventoryPermissions,
  field: keyof InventoryPermissions,
  value: InventoryAccess,
): InventoryPermissions {
  const next: InventoryPermissions = { ...current, [field]: value };
  if (field === "inventoryManage" && value === "granted") {
    next.inventoryUse = "granted";
    next.inventoryRead = "granted";
  } else if (field === "inventoryUse" && value === "granted") {
    next.inventoryRead = "granted";
  } else if (field === "inventoryRead" && value === "none") {
    next.inventoryUse = "none";
    next.inventoryManage = "none";
  } else if (field === "inventoryUse" && value === "none") {
    next.inventoryManage = "none";
  }
  return next;
}

export function statusNextCatalogAction(status: CatalogStatus): CatalogStatus {
  return status === "active" ? "inactive" : "active";
}

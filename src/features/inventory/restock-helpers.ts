import type {
  CostCurrency,
  CountingUnit,
  InventoryItemView,
  InventorySupplierView,
  ItemKind,
  RestockOrderView,
  RestockSuggestionView,
} from "../../shared/api/inventory";
import { isValidIsoDate, validateCostPairInputs } from "./inventory-helpers.ts";
import { COUNTING_UNIT_LABELS } from "./presentation.ts";

export interface SupplierRestockGroup {
  supplierId: string | null;
  supplierName: string;
  phoneDisplay: string | null;
  items: RestockSuggestionView[];
  totalSuggestedUnits: number;
}

export interface ReceiveLineDraft {
  itemId: string;
  itemName: string;
  itemKind: ItemKind;
  countingUnit: CountingUnit;
  requestedQty: number;
  receivedQty: string;
  batchCode: string;
  expiresAt: string;
  unitCost: string;
  costCurrency: "" | CostCurrency;
}

export function groupSuggestionsBySupplier(
  suggestions: RestockSuggestionView[],
  suppliers: InventorySupplierView[],
): SupplierRestockGroup[] {
  const supMap = new Map(suppliers.map((s) => [s.id, s]));
  const buckets = new Map<string, RestockSuggestionView[]>();

  for (const suggestion of suggestions) {
    const key = suggestion.preferredSupplierId ?? "__unassigned__";
    const list = buckets.get(key) ?? [];
    list.push(suggestion);
    buckets.set(key, list);
  }

  const groups: SupplierRestockGroup[] = [];
  for (const [key, list] of buckets.entries()) {
    const supplier = key === "__unassigned__" ? undefined : supMap.get(key);
    const items = [...list].sort((a, b) => a.name.localeCompare(b.name, "es"));
    const phoneDisplay = supplier
      ? [supplier.phoneCode, supplier.phone].filter(Boolean).join(" ") || null
      : null;
    const totalSuggestedUnits = items.reduce((sum, i) => sum + i.suggestedQty, 0);
    groups.push({
      supplierId: supplier ? supplier.id : null,
      supplierName: supplier ? supplier.name : "Sin proveedor asignado",
      phoneDisplay,
      items,
      totalSuggestedUnits,
    });
  }

  return groups.sort((a, b) => {
    if (a.supplierId === null && b.supplierId !== null) return 1;
    if (a.supplierId !== null && b.supplierId === null) return -1;
    return a.supplierName.localeCompare(b.supplierName, "es");
  });
}

export function formatWhatsAppRestockMessage(params: {
  practiceName: string;
  supplierName: string;
  dateLabel: string;
  lines: Array<{
    name: string;
    qty: number;
    countingUnit: CountingUnit;
    packSizeNote: string | null;
  }>;
}): string {
  const header = `*Pedido de reposición · ${params.practiceName}*`;
  const meta = `Proveedor: ${params.supplierName}\nFecha: ${params.dateLabel}`;
  const body = params.lines
    .filter((l) => l.qty > 0)
    .map((line) => {
      const unitMeta = COUNTING_UNIT_LABELS[line.countingUnit];
      const unitWord = Math.abs(line.qty) === 1 ? unitMeta.singular : unitMeta.plural;
      const pack = line.packSizeNote ? ` (${line.packSizeNote})` : "";
      return `- ${line.qty} ${unitWord} de ${line.name}${pack}`;
    })
    .join("\n");

  return [header, meta, body, "Gracias."].filter(Boolean).join("\n\n");
}

export function formatAccountLocalIsoDate(
  timeZone?: string | null,
  now: Date = new Date(),
): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      ...(timeZone ? { timeZone } : {}),
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  }
}

export function createReceiveDrafts(
  order: RestockOrderView,
  items: InventoryItemView[],
): ReceiveLineDraft[] {
  const itemMap = new Map(items.map((item) => [item.id, item]));
  return order.lines.map((line) => {
    const item = itemMap.get(line.itemId);
    return {
      itemId: line.itemId,
      itemName: item?.name ?? line.itemId,
      itemKind: item?.itemKind ?? "consumable",
      countingUnit: item?.countingUnit ?? "unit",
      requestedQty: line.requestedQty,
      receivedQty: String(line.requestedQty),
      batchCode: line.batchCode ?? "",
      expiresAt: line.expiresAt ?? "",
      unitCost: line.unitCost ?? item?.lastUnitCost ?? "",
      costCurrency: line.costCurrency ?? item?.costCurrency ?? "",
    };
  });
}

export function validateReceiveOrderDrafts(
  drafts: ReceiveLineDraft[],
): Record<string, string> {
  const errors: Record<string, string> = {};
  let hasPositiveQty = false;

  for (const draft of drafts) {
    const rawQty = draft.receivedQty.trim();
    if (!/^\d+$/.test(rawQty)) {
      errors[`${draft.itemId}:qty`] = "Ingresa un entero mayor o igual a 0.";
      continue;
    }
    const qty = Number(rawQty);
    if (qty > 0) hasPositiveQty = true;

    const hasBatch = Boolean(draft.batchCode.trim());
    const hasExpiry = Boolean(draft.expiresAt.trim());
    if (draft.itemKind === "expirable_consumable" && qty > 0) {
      if (!hasBatch) {
        errors[`${draft.itemId}:batch`] = "Obligatorio para artículo caducable.";
      }
      if (!hasExpiry || !isValidIsoDate(draft.expiresAt)) {
        errors[`${draft.itemId}:expiry`] = "Fecha AAAA-MM-DD obligatoria.";
      }
    } else if (hasBatch !== hasExpiry) {
      if (!hasBatch) errors[`${draft.itemId}:batch`] = "Indica lote junto con vencimiento.";
      if (!hasExpiry) errors[`${draft.itemId}:expiry`] = "Indica fecha de vencimiento.";
    } else if (hasExpiry && !isValidIsoDate(draft.expiresAt)) {
      errors[`${draft.itemId}:expiry`] = "Fecha inválida (AAAA-MM-DD).";
    }

    const costCheck = validateCostPairInputs(draft.unitCost, draft.costCurrency);
    if (costCheck.costError) errors[`${draft.itemId}:cost`] = costCheck.costError;
    if (costCheck.currencyError) errors[`${draft.itemId}:currency`] = costCheck.currencyError;
  }

  if (!hasPositiveQty && Object.keys(errors).length === 0) {
    errors._form = "Debes recibir al menos 1 unidad en una línea de la orden.";
  }
  return errors;
}

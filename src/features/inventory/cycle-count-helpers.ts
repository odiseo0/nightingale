import type { InventoryItemView } from "../../shared/api/inventory";
import { isCanonicalUuidV7 } from "./inventory-helpers.ts";

export interface CycleCountRow {
  item: InventoryItemView;
  countedRaw: string;
  countedQty: number | null;
  delta: number;
  hasChange: boolean;
  isInvalid: boolean;
  invalidReason?: string;
}

export interface CycleCountSummary {
  totalCount: number;
  touchedCount: number;
  changedCount: number;
  invalidCount: number;
}

const NON_NEGATIVE_INT_RE = /^\d+$/;

export function filterItemsForCycleCount(
  items: InventoryItemView[],
  locationFilter: string,
): InventoryItemView[] {
  return items
    .filter((item) => {
      if (item.status !== "active" || !isCanonicalUuidV7(item.id)) return false;
      if (locationFilter === "all") return true;
      if (locationFilter === "none") return item.locationId === null;
      return item.locationId === locationFilter;
    })
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export function buildCycleCountRows(
  items: InventoryItemView[],
  drafts: Record<string, string>,
): CycleCountRow[] {
  return items.map((item) => {
    const raw = (drafts[item.id] ?? "").trim();
    if (!raw) {
      return {
        item,
        countedRaw: "",
        countedQty: null,
        delta: 0,
        hasChange: false,
        isInvalid: false,
      };
    }
    if (!NON_NEGATIVE_INT_RE.test(raw)) {
      return {
        item,
        countedRaw: raw,
        countedQty: null,
        delta: 0,
        hasChange: false,
        isInvalid: true,
        invalidReason: "Entero >= 0",
      };
    }
    const qty = Number(raw);
    if (!Number.isSafeInteger(qty) || qty < 0) {
      return {
        item,
        countedRaw: raw,
        countedQty: null,
        delta: 0,
        hasChange: false,
        isInvalid: true,
        invalidReason: "Entero >= 0",
      };
    }
    const delta = qty - item.currentQty;
    if (item.itemKind === "expirable_consumable" && delta > 0) {
      return {
        item,
        countedRaw: raw,
        countedQty: qty,
        delta,
        hasChange: false,
        isInvalid: true,
        invalidReason: "Usa Ingresar stock con lote",
      };
    }
    return {
      item,
      countedRaw: raw,
      countedQty: qty,
      delta,
      hasChange: delta !== 0,
      isInvalid: false,
    };
  });
}

export function extractChangedCycleEntries(
  rows: CycleCountRow[],
): Array<{ itemId: string; countedQty: number }> {
  return rows
    .filter((row) => !row.isInvalid && row.hasChange && row.countedQty !== null)
    .map((row) => ({
      itemId: row.item.id,
      countedQty: row.countedQty as number,
    }));
}

export function summarizeCycleCount(rows: CycleCountRow[]): CycleCountSummary {
  let touchedCount = 0;
  let changedCount = 0;
  let invalidCount = 0;
  for (const row of rows) {
    if (row.countedRaw !== "") touchedCount += 1;
    if (row.isInvalid) invalidCount += 1;
    else if (row.hasChange) changedCount += 1;
  }
  return {
    totalCount: rows.length,
    touchedCount,
    changedCount,
    invalidCount,
  };
}

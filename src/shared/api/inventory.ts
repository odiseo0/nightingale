import { invoke } from "@tauri-apps/api/core";

export type CatalogStatus = "active" | "inactive";
export type ItemKind = "consumable" | "expirable_consumable" | "reusable_instrument";
export type ItemCategory =
  | "ppe_biosafety"
  | "wound_care_injection"
  | "reusable_instruments"
  | "diagnostic_equipment"
  | "emergency_kit"
  | "specialty_supplies"
  | "waste_and_office";
export type CountingUnit = "unit" | "box" | "pack" | "bottle" | "roll" | "kit" | "set" | "tray";
export type StockStatus = "ok" | "low_stock" | "out_of_stock";
export type ExpiryBand = "expired" | "expiring_30d" | "expiring_60d" | "expiring_90d" | "valid";
export type InstrumentStatus = "operational" | "in_sterilization" | "maintenance" | "damaged" | "retired";
export type BatchStatus = "active" | "quarantined" | "depleted";
export type MovementKind =
  | "purchase_in"
  | "usage_out"
  | "cycle_count_adjustment"
  | "waste_expired"
  | "waste_damaged"
  | "return_in"
  | "instrument_status_change";
export type RestockOrderStatus = "draft" | "sent" | "received" | "cancelled";
export type TemplateProfile = "general" | "pediatrics" | "dentistry";
export type CostCurrency = "USD" | "VES";

export interface InventoryAccessView {
  canRead: boolean;
  canUse: boolean;
  canManage: boolean;
  isOwner: boolean;
}

export interface LocalInventoryChange {
  operationId: string;
  action: string;
  expectedVersion: number;
  syncStatus: string;
  code: string | null;
}

export interface InventoryLocationView {
  id: string;
  accountId: string;
  name: string;
  description: string | null;
  status: CatalogStatus;
  createdAt: string | null;
  updatedAt: string | null;
  version: number;
  isProvisional: boolean;
  localChanges: LocalInventoryChange[];
}

export interface InventorySupplierView {
  id: string;
  accountId: string;
  name: string;
  phoneCode: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  status: CatalogStatus;
  createdAt: string | null;
  updatedAt: string | null;
  version: number;
  isProvisional: boolean;
  localChanges: LocalInventoryChange[];
}

export interface InventoryBatchView {
  id: string;
  accountId: string;
  itemId: string;
  batchCode: string;
  expiresAt: string;
  qtyRemaining: number;
  status: BatchStatus;
  expiryBand: ExpiryBand;
  quarantineReason: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  version: number;
  isProvisional: boolean;
}

export interface InventoryItemView {
  id: string;
  accountId: string;
  name: string;
  sku: string | null;
  templateItemCode: string | null;
  itemKind: ItemKind;
  category: ItemCategory;
  countingUnit: CountingUnit;
  packSizeNote: string | null;
  locationId: string | null;
  preferredSupplierId: string | null;
  currentQty: number;
  minStock: number;
  parLevel: number;
  stockStatus: StockStatus;
  suggestedReorderQty: number;
  instrumentStatus: InstrumentStatus | null;
  maintenanceNotes: string | null;
  nextMaintenanceDate: string | null;
  lastUnitCost: string | null;
  costCurrency: CostCurrency | null;
  notes: string | null;
  status: CatalogStatus;
  batches: InventoryBatchView[];
  createdAt: string | null;
  updatedAt: string | null;
  version: number;
  isProvisional: boolean;
  localChanges: LocalInventoryChange[];
}

export interface InventoryMovementView {
  id: string;
  accountId: string;
  itemId: string;
  batchId: string | null;
  restockOrderId: string | null;
  movementKind: MovementKind;
  qtyDelta: number;
  qtyBefore: number;
  qtyAfter: number;
  unitCost: string | null;
  costCurrency: CostCurrency | null;
  reason: string | null;
  actorUserId: string;
  occurredAt: string;
  createdAt: string;
  isProvisional: boolean;
}

export interface InventorySummaryView {
  outOfStockCount: number;
  lowStockCount: number;
  expiring30DCount: number;
  expiredCount: number;
  activeItemsCount: number;
}

export interface ExpiringBatchView {
  batchId: string;
  itemId: string;
  itemName: string;
  countingUnit: CountingUnit;
  locationId: string | null;
  batchCode: string;
  expiresAt: string;
  qtyRemaining: number;
  status: BatchStatus;
  expiryBand: ExpiryBand;
}

export interface RestockSuggestionView {
  itemId: string;
  name: string;
  itemKind: ItemKind;
  countingUnit: CountingUnit;
  packSizeNote: string | null;
  preferredSupplierId: string | null;
  currentQty: number;
  minStock: number;
  parLevel: number;
  suggestedQty: number;
  lastUnitCost: string | null;
  costCurrency: CostCurrency | null;
}

export interface RestockOrderLineView {
  id: string;
  itemId: string;
  requestedQty: number;
  receivedQty: number;
  unitCost: string | null;
  costCurrency: CostCurrency | null;
  batchCode: string | null;
  expiresAt: string | null;
}

export interface RestockOrderView {
  id: string;
  accountId: string;
  supplierId: string | null;
  status: RestockOrderStatus;
  notes: string | null;
  orderedAt: string | null;
  receivedAt: string | null;
  createdByUserId: string;
  lines: RestockOrderLineView[];
  createdAt: string | null;
  updatedAt: string | null;
  version: number;
  isProvisional: boolean;
  localChanges: LocalInventoryChange[];
}

export interface StarterTemplateItem {
  templateItemCode: string;
  profile: TemplateProfile;
  name: string;
  itemKind: ItemKind;
  category: ItemCategory;
  countingUnit: CountingUnit;
  packSizeNote: string | null;
  defaultMinStock: number;
  defaultParLevel: number;
  defaultLocationName: string;
}

export interface InventoryMutationResult {
  operationId: string;
  entityType: string;
  entityKey: string;
  syncStatus: string;
}

export const getInventoryAccess = () =>
  invoke<InventoryAccessView>("inventory_get_access");

export const getInventorySummary = () =>
  invoke<InventorySummaryView>("inventory_get_summary");

export const listInventoryLocations = () =>
  invoke<InventoryLocationView[]>("inventory_list_locations");

export const listInventorySuppliers = () =>
  invoke<InventorySupplierView[]>("inventory_list_suppliers");

export const listInventoryItems = () =>
  invoke<InventoryItemView[]>("inventory_list_items");

export const getInventoryItem = (itemId: string) =>
  invoke<InventoryItemView>("inventory_get_item", { request: { itemId } });

export const listInventoryItemMovements = (itemId: string) =>
  invoke<InventoryMovementView[]>("inventory_list_item_movements", { request: { itemId } });

export const listExpiringBatches = (band?: ExpiryBand) =>
  invoke<ExpiringBatchView[]>("inventory_list_expiring_batches", {
    request: band ? { band } : null,
  });

export const listRestockSuggestions = (supplierId?: string) =>
  invoke<RestockSuggestionView[]>("inventory_list_restock_suggestions", {
    request: supplierId ? { supplierId } : null,
  });

export const listRestockOrders = () =>
  invoke<RestockOrderView[]>("inventory_list_restock_orders");

export const getRestockOrder = (orderId: string) =>
  invoke<RestockOrderView>("inventory_get_restock_order", { request: { orderId } });

export const listInventoryTemplates = (profile?: TemplateProfile) =>
  invoke<StarterTemplateItem[]>("inventory_list_templates", {
    request: profile ? { profile } : null,
  });

export const createInventoryLocation = (request: { name: string; description?: string | null }) =>
  invoke<InventoryMutationResult>("inventory_create_location", { request });

export const updateInventoryLocation = (request: {
  id: string;
  expectedVersion: number;
  patch: { name?: string; description?: string | null };
}) => invoke<InventoryMutationResult>("inventory_update_location", { request });

export const setInventoryLocationStatus = (request: {
  id: string;
  expectedVersion: number;
  status: CatalogStatus;
}) => invoke<InventoryMutationResult>("inventory_set_location_status", { request });

export const createInventorySupplier = (request: {
  name: string;
  phoneCode?: string | null;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
}) => invoke<InventoryMutationResult>("inventory_create_supplier", { request });

export const updateInventorySupplier = (request: {
  id: string;
  expectedVersion: number;
  patch: {
    name?: string;
    phoneCode?: string | null;
    phone?: string | null;
    email?: string | null;
    notes?: string | null;
  };
}) => invoke<InventoryMutationResult>("inventory_update_supplier", { request });

export const setInventorySupplierStatus = (request: {
  id: string;
  expectedVersion: number;
  status: CatalogStatus;
}) => invoke<InventoryMutationResult>("inventory_set_supplier_status", { request });

export const createInventoryItem = (request: {
  name: string;
  sku?: string | null;
  itemKind: ItemKind;
  category: ItemCategory;
  countingUnit: CountingUnit;
  packSizeNote?: string | null;
  locationId?: string | null;
  preferredSupplierId?: string | null;
  initialQty?: number;
  minStock?: number;
  parLevel?: number;
  instrumentStatus?: InstrumentStatus | null;
  maintenanceNotes?: string | null;
  nextMaintenanceDate?: string | null;
  lastUnitCost?: string | null;
  costCurrency?: CostCurrency | null;
  notes?: string | null;
}) => invoke<InventoryMutationResult>("inventory_create_item", { request });

export const updateInventoryItem = (request: {
  id: string;
  expectedVersion: number;
  patch: Record<string, unknown>;
}) => invoke<InventoryMutationResult>("inventory_update_item", { request });

export const setInventoryItemStatus = (request: {
  id: string;
  expectedVersion: number;
  status: CatalogStatus;
}) => invoke<InventoryMutationResult>("inventory_set_item_status", { request });

export const applyInventoryTemplate = (profiles: TemplateProfile[]) =>
  invoke<InventoryMutationResult>("inventory_apply_template", { request: { profiles } });

export const recordInventoryUsage = (request: {
  itemId: string;
  qty: number;
  batchId?: string | null;
  reason?: string | null;
}) => invoke<InventoryMutationResult>("inventory_record_usage", { request });

export const recordInventoryWaste = (request: {
  itemId: string;
  kind: "waste_expired" | "waste_damaged";
  qty: number;
  batchId?: string | null;
  reason?: string | null;
}) => invoke<InventoryMutationResult>("inventory_record_waste", { request });

export const recordInventoryRestockIn = (request: {
  itemId: string;
  qty: number;
  batchCode?: string | null;
  expiresAt?: string | null;
  unitCost?: string | null;
  costCurrency?: CostCurrency | null;
  reason?: string | null;
}) => invoke<InventoryMutationResult>("inventory_record_restock_in", { request });

export const setInventoryBatchQuarantine = (request: {
  batchId: string;
  expectedVersion: number;
  quarantined: boolean;
  reason?: string | null;
}) => invoke<InventoryMutationResult>("inventory_set_batch_quarantine", { request });

export const submitInventoryCycleCount = (request: {
  entries: Array<{ itemId: string; countedQty: number }>;
  reason?: string | null;
}) => invoke<InventoryMutationResult>("inventory_submit_cycle_count", { request });

export const updateInventoryInstrumentStatus = (request: {
  itemId: string;
  expectedVersion: number;
  instrumentStatus: InstrumentStatus;
  maintenanceNotes?: string | null;
  nextMaintenanceDate?: string | null;
  reason?: string | null;
}) => invoke<InventoryMutationResult>("inventory_update_instrument_status", { request });

export const createInventoryRestockOrder = (request: {
  supplierId?: string | null;
  notes?: string | null;
  lines: Array<{ itemId: string; requestedQty: number }>;
}) => invoke<InventoryMutationResult>("inventory_create_restock_order", { request });

export const updateInventoryRestockOrder = (request: {
  id: string;
  expectedVersion: number;
  patch: Record<string, unknown>;
}) => invoke<InventoryMutationResult>("inventory_update_restock_order", { request });

export const markInventoryRestockOrderSent = (request: {
  orderId: string;
  expectedVersion: number;
}) => invoke<InventoryMutationResult>("inventory_mark_restock_order_sent", { request });

export const receiveInventoryRestockOrder = (request: {
  orderId: string;
  expectedVersion: number;
  lines: Array<{
    itemId: string;
    receivedQty: number;
    unitCost?: string | null;
    costCurrency?: CostCurrency | null;
    batchCode?: string | null;
    expiresAt?: string | null;
  }>;
  notes?: string | null;
}) => invoke<InventoryMutationResult>("inventory_receive_restock_order", { request });

export const cancelInventoryRestockOrder = (request: {
  orderId: string;
  expectedVersion: number;
  reason?: string | null;
}) => invoke<InventoryMutationResult>("inventory_cancel_restock_order", { request });

export type InventoryBatchMovementEntry = {
  op: "usage" | "waste" | "restock_in";
  itemId: string;
  qty: number;
  kind?: "waste_expired" | "waste_damaged" | null;
  batchId?: string | null;
  batchCode?: string | null;
  expiresAt?: string | null;
  unitCost?: string | null;
  costCurrency?: CostCurrency | null;
  reason?: string | null;
};

export const applyInventoryMovementsBatch = (entries: InventoryBatchMovementEntry[]) =>
  invoke<InventoryMutationResult[]>("inventory_apply_movements_batch", {
    request: { entries },
  });

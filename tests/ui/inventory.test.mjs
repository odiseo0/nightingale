import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { readAppCss } from "./_css.mjs";
import { activeWorkArea, breadcrumbFor } from "../../src/app/navigation.ts";
import {
  buildItemUpdatePatch,
  buildSupplierPhoneFields,
  createEmptyItemForm,
  filterInventoryItems,
  normalizeInventoryPermissions,
  sortBatchesFefo,
  validateItemForm,
  validateRestockInForm,
} from "../../src/features/inventory/inventory-helpers.ts";
import {
  EXPIRY_BAND_LABELS,
  INSTRUMENT_STATUS_LABELS,
  formatCost,
  formatQtyWithUnit,
  inventoryErrorMessage,
} from "../../src/features/inventory/presentation.ts";
import {
  buildCycleCountRows,
  extractChangedCycleEntries,
  filterItemsForCycleCount,
  summarizeCycleCount,
} from "../../src/features/inventory/cycle-count-helpers.ts";
import {
  formatAccountLocalIsoDate,
  formatWhatsAppRestockMessage,
  groupSuggestionsBySupplier,
  validateReceiveOrderDrafts,
} from "../../src/features/inventory/restock-helpers.ts";
import { reviewRoute } from "../../src/features/sync/presentation.ts";

function makeItem(overrides = {}) {
  return {
    id: "01900000-0000-7000-8000-000000000001",
    accountId: "acc-1",
    name: "Guantes de nitrilo M",
    sku: "GUA-M",
    templateItemCode: null,
    itemKind: "consumable",
    category: "ppe_biosafety",
    countingUnit: "box",
    packSizeNote: "Caja x 100",
    locationId: "loc-1",
    preferredSupplierId: "sup-1",
    currentQty: 5,
    minStock: 2,
    parLevel: 8,
    stockStatus: "ok",
    suggestedReorderQty: 3,
    instrumentStatus: null,
    maintenanceNotes: null,
    nextMaintenanceDate: null,
    lastUnitCost: "12.50",
    costCurrency: "USD",
    notes: null,
    status: "active",
    batches: [],
    createdAt: null,
    updatedAt: null,
    version: 1,
    isProvisional: false,
    localChanges: [],
    ...overrides,
  };
}

test("navegación de inventario identifica área activa y migas de pan", () => {
  assert.equal(activeWorkArea("/inventario"), "inventario");
  assert.equal(activeWorkArea("/inventario/articulo/123"), "inventario");
  assert.deepEqual(breadcrumbFor("/inventario"), { current: "Inventario" });
  assert.deepEqual(breadcrumbFor("/inventario/articulo/123"), {
    parent: { label: "Inventario", to: "/inventario" },
    current: "Detalle de artículo",
  });
});

test("filterInventoryItems aplica alertas, filtros combinados y orden determinista", () => {
  const okItem = makeItem({ id: "i-ok", name: "Alcohol", currentQty: 10, minStock: 2, stockStatus: "ok" });
  const lowItem = makeItem({ id: "i-low", name: "Gasas", currentQty: 2, minStock: 2, stockStatus: "low_stock" });
  const outItem = makeItem({ id: "i-out", name: "Jeringas", currentQty: 0, minStock: 4, stockStatus: "out_of_stock" });
  const expItem = makeItem({
    id: "i-exp",
    name: "Lidocaína",
    itemKind: "expirable_consumable",
    currentQty: 4,
    minStock: 1,
    stockStatus: "ok",
    batches: [
      {
        id: "b-1",
        accountId: "acc-1",
        itemId: "i-exp",
        batchCode: "L1",
        expiresAt: "2026-12-20",
        qtyRemaining: 4,
        status: "active",
        expiryBand: "expiring_30d",
        createdAt: null,
        updatedAt: null,
        version: 1,
        isProvisional: false,
      },
    ],
  });
  const archived = makeItem({ id: "i-arch", name: "Archivado", status: "inactive" });
  const instrumentOne = makeItem({
    id: "i-inst-1",
    name: "Estetoscopio clínico",
    itemKind: "reusable_instrument",
    category: "diagnostic_equipment",
    currentQty: 1,
    minStock: 1,
    parLevel: 1,
    stockStatus: "low_stock",
    instrumentStatus: "operational",
  });
  const instrumentZero = makeItem({
    id: "i-inst-0",
    name: "Balanza pesa-bebés",
    itemKind: "reusable_instrument",
    category: "diagnostic_equipment",
    currentQty: 0,
    minStock: 1,
    parLevel: 1,
    stockStatus: "out_of_stock",
    instrumentStatus: "operational",
  });

  const base = {
    query: "",
    category: "all",
    locationId: "all",
    itemKind: "all",
    alert: "all",
    showInactive: false,
  };

  const ordered = filterInventoryItems([okItem, lowItem, expItem, outItem, archived], base);
  assert.deepEqual(
    ordered.map((i) => i.id),
    ["i-out", "i-low", "i-exp", "i-ok"],
  );

  assert.deepEqual(
    filterInventoryItems([okItem, lowItem, expItem, outItem, instrumentOne, instrumentZero], {
      ...base,
      alert: "out_of_stock",
    }).map((i) => i.id),
    ["i-out"],
  );
  assert.deepEqual(
    filterInventoryItems([okItem, lowItem, expItem, outItem, instrumentOne, instrumentZero], {
      ...base,
      alert: "low_stock",
    }).map((i) => i.id),
    ["i-low"],
  );
  assert.deepEqual(
    filterInventoryItems([okItem, lowItem, expItem, outItem], { ...base, alert: "expiring_30d" }).map((i) => i.id),
    ["i-exp"],
  );
  assert.deepEqual(
    filterInventoryItems([okItem, archived], { ...base, showInactive: true }).map((i) => i.id),
    ["i-ok", "i-arch"],
  );
  assert.deepEqual(
    filterInventoryItems([okItem, expItem], { ...base, query: "lido" }).map((i) => i.id),
    ["i-exp"],
  );
});

test("sortBatchesFefo prioriza lotes activos por fecha de vencimiento antes de cuarentena y agotados", () => {
  const batches = [
    { id: "b-dep", accountId: "a", itemId: "i", batchCode: "L3", expiresAt: "2026-12-01", qtyRemaining: 0, status: "depleted", expiryBand: "expired", createdAt: null, updatedAt: null, version: 1, isProvisional: false },
    { id: "b-quar", accountId: "a", itemId: "i", batchCode: "L4", expiresAt: "2026-12-05", qtyRemaining: 2, status: "quarantined", expiryBand: "expiring_30d", createdAt: null, updatedAt: null, version: 1, isProvisional: false },
    { id: "b-later", accountId: "a", itemId: "i", batchCode: "L2", expiresAt: "2027-03-01", qtyRemaining: 5, status: "active", expiryBand: "valid", createdAt: null, updatedAt: null, version: 1, isProvisional: false },
    { id: "b-soon", accountId: "a", itemId: "i", batchCode: "L1", expiresAt: "2027-01-10", qtyRemaining: 3, status: "active", expiryBand: "expiring_30d", createdAt: null, updatedAt: null, version: 1, isProvisional: false },
  ];
  assert.deepEqual(
    sortBatchesFefo(batches).map((b) => b.id),
    ["b-soon", "b-later", "b-quar", "b-dep"],
  );
});

test("validaciones de artículo, reposición y permisos jerárquicos cumplen reglas de negocio", () => {
  const form = createEmptyItemForm("loc-1");
  form.name = "";
  form.minStock = "10";
  form.parLevel = "5";
  form.lastUnitCost = "12.50";
  form.costCurrency = "";
  const itemErrors = validateItemForm(form, "create");
  assert.ok(itemErrors.name);
  assert.ok(itemErrors.parLevel);
  assert.ok(itemErrors.costCurrency);

  const restockErrors = validateRestockInForm({
    itemKind: "expirable_consumable",
    qty: "2",
    batchCode: "",
    expiresAt: "invalid",
    unitCost: "",
    costCurrency: "",
  });
  assert.ok(restockErrors.batchCode);
  assert.ok(restockErrors.expiresAt);

  const patch = buildItemUpdatePatch(makeItem({ itemKind: "consumable" }), {
    ...createEmptyItemForm("loc-1"),
    name: "Guantes L",
    minStock: "3",
    parLevel: "9",
  });
  assert.equal(patch.instrumentStatus, undefined);
  assert.equal(patch.minStock, 3);
  assert.equal(patch.parLevel, 9);

  const grantedManage = normalizeInventoryPermissions(
    { inventoryRead: "none", inventoryUse: "none", inventoryManage: "none" },
    "inventoryManage",
    "granted",
  );
  assert.deepEqual(grantedManage, {
    inventoryRead: "granted",
    inventoryUse: "granted",
    inventoryManage: "granted",
  });

  const revokedRead = normalizeInventoryPermissions(grantedManage, "inventoryRead", "none");
  assert.deepEqual(revokedRead, {
    inventoryRead: "none",
    inventoryUse: "none",
    inventoryManage: "none",
  });

  assert.equal(formatQtyWithUnit(1, "box"), "1 caja");
  assert.equal(formatQtyWithUnit(3, "box"), "3 cajas");
  assert.equal(formatCost("12.50", "USD"), "USD 12.50");
  assert.equal(formatCost(null, null), "—");
  assert.match(inventoryErrorMessage({ code: "INSUFFICIENT_STOCK" }), /existencias/);
});

test("pantallas de inventario respetan sync silencioso, aislamiento clínico y UX accesible", () => {
  const files = [
    "src/features/inventory/InventoryPage.tsx",
    "src/features/inventory/InventoryItemDetailPage.tsx",
    "src/features/inventory/InventoryItemModal.tsx",
    "src/features/inventory/InventoryQuickRestockModal.tsx",
    "src/features/inventory/InventoryTemplatesModal.tsx",
    "src/features/inventory/InventoryCatalogSettingsModal.tsx",
    "src/features/inventory/InventoryWasteModal.tsx",
    "src/features/inventory/InventoryStatusBadge.tsx",
  ];
  for (const rel of files) {
    const src = readFileSync(rel, "utf8");
    assert.doesNotMatch(src, /isProvisional|syncStatus|Sincronizando|Pendiente de sync/, `Sync noise in ${rel}`);
    assert.doesNotMatch(src, /clinical|CommandPalette|patient-search/, `Clinical/search coupling in ${rel}`);
    assert.doesNotMatch(src, /:\s*any\b|\bas\s+any\b|@ts-ignore|@ts-nocheck/, `Loose TS type in ${rel}`);
  }
  const permModalSrc = readFileSync("src/features/settings/TeamMemberPermissionsModal.tsx", "utf8");
  assert.doesNotMatch(permModalSrc, /isProvisional|syncStatus|Sincronizando|Pendiente de sync/);
  assert.doesNotMatch(permModalSrc, /:\s*any\b|\bas\s+any\b|@ts-ignore|@ts-nocheck/);

  const page = readFileSync("src/features/inventory/InventoryPage.tsx", "utf8");
  assert.match(page, /from "@phosphor-icons\/react"/);
  assert.match(page, /className="data-table inv-table"/);
  assert.match(page, /className="inv-kpi-value num"/);
  assert.match(page, /StockStatusBadge/);

  const detail = readFileSync("src/features/inventory/InventoryItemDetailPage.tsx", "utf8");
  assert.match(detail, /sortBatchesFefo/);
  assert.match(detail, /setInventoryBatchQuarantine/);
  assert.match(detail, /Bitácora Kardex inmutable/);

  const search = readFileSync("src/features/search/CommandPalette.tsx", "utf8");
  assert.doesNotMatch(search, /inventory/i);

  const clinicalDir = path.join(process.cwd(), "src/features/clinical");
  for (const entry of readdirSync(clinicalDir)) {
    const full = path.join(clinicalDir, entry);
    if (!statSync(full).isFile()) continue;
    const text = readFileSync(full, "utf8");
    assert.doesNotMatch(text, /features\/inventory|shared\/api\/inventory/, `Clinical leak in ${entry}`);
  }

  assert.equal(existsSync("src/features/settings/TeamMemberPermissionsModal.tsx"), true);
});

test("conteo rápido, lista de reposición, WhatsApp, rutas SyncReview e impresión cumplen contrato", () => {
  assert.equal(activeWorkArea("/inventario/conteo"), "inventario");
  assert.equal(activeWorkArea("/inventario/reposicion"), "inventario");
  assert.deepEqual(breadcrumbFor("/inventario/conteo"), {
    parent: { label: "Inventario", to: "/inventario" },
    current: "Conteo rápido",
  });
  assert.deepEqual(breadcrumbFor("/inventario/reposicion"), {
    parent: { label: "Inventario", to: "/inventario" },
    current: "Lista de reposición",
  });

  const uid1 = "019a0000-0000-7000-8000-000000000001";
  const uid2 = "019a0000-0000-7000-8000-000000000002";
  const uid3 = "019a0000-0000-7000-8000-000000000003";
  const uid4 = "019a0000-0000-7000-8000-000000000004";
  const locItems = filterItemsForCycleCount(
    [
      makeItem({ id: uid1, name: "Zeta", locationId: "loc-1", currentQty: 5 }),
      makeItem({ id: uid2, name: "Alfa", locationId: "loc-1", currentQty: 3 }),
      makeItem({ id: uid3, name: "Otro", locationId: "loc-2", currentQty: 2 }),
      makeItem({ id: uid4, name: "Archivado", locationId: "loc-1", status: "inactive" }),
      makeItem({ id: "tpl-op1-gen_gloves", name: "Plantilla local", locationId: "loc-1", currentQty: 0 }),
    ],
    "loc-1",
  );
  assert.deepEqual(locItems.map((i) => i.id), [uid2, uid1]);

  const countRows = buildCycleCountRows(locItems, { [uid2]: "1", [uid1]: "5" });
  const summary = summarizeCycleCount(countRows);
  assert.equal(summary.totalCount, 2);
  assert.equal(summary.touchedCount, 2);
  assert.equal(summary.changedCount, 1);
  assert.equal(summary.invalidCount, 0);
  assert.deepEqual(extractChangedCycleEntries(countRows), [{ itemId: uid2, countedQty: 1 }]);

  const badRows = buildCycleCountRows(locItems, { [uid2]: "-3" });
  assert.equal(summarizeCycleCount(badRows).invalidCount, 1);

  const expRows = buildCycleCountRows(
    [makeItem({ id: uid3, itemKind: "expirable_consumable", currentQty: 4 })],
    { [uid3]: "7" },
  );
  assert.equal(expRows[0].isInvalid, true);
  assert.equal(summarizeCycleCount(expRows).invalidCount, 1);

  const suppliers = [
    {
      id: "sup-1",
      accountId: "acc-1",
      name: "MediSupply",
      phoneCode: "+58",
      phone: "4125550101",
      email: null,
      notes: null,
      status: "active",
      createdAt: null,
      updatedAt: null,
      version: 1,
      isProvisional: false,
      localChanges: [],
    },
  ];
  const groups = groupSuggestionsBySupplier(
    [
      {
        itemId: "i-2",
        name: "Jeringas",
        itemKind: "consumable",
        countingUnit: "box",
        packSizeNote: null,
        preferredSupplierId: null,
        currentQty: 0,
        minStock: 2,
        parLevel: 6,
        suggestedQty: 6,
        lastUnitCost: null,
        costCurrency: null,
      },
      {
        itemId: "i-1",
        name: "Guantes",
        itemKind: "consumable",
        countingUnit: "box",
        packSizeNote: "Caja x 100",
        preferredSupplierId: "sup-1",
        currentQty: 1,
        minStock: 2,
        parLevel: 5,
        suggestedQty: 4,
        lastUnitCost: "12.00",
        costCurrency: "USD",
      },
    ],
    suppliers,
  );
  assert.equal(groups.length, 2);
  assert.equal(groups[0].supplierName, "MediSupply");
  assert.equal(groups[1].supplierName, "Sin proveedor asignado");

  const waText = formatWhatsAppRestockMessage({
    practiceName: "Consulta Dra. Arias",
    supplierName: "MediSupply",
    dateLabel: "16 dic 2026",
    lines: [{ name: "Guantes", qty: 4, countingUnit: "box", packSizeNote: "Caja x 100" }],
  });
  assert.match(waText, /\*Pedido de reposición/);
  assert.match(waText, /- 4 cajas de Guantes \(Caja x 100\)/);

  const receiveErrors = validateReceiveOrderDrafts([
    {
      itemId: "i-exp",
      itemName: "Anestesia",
      itemKind: "expirable_consumable",
      countingUnit: "box",
      requestedQty: 3,
      receivedQty: "3",
      batchCode: "",
      expiresAt: "",
      unitCost: "10.00",
      costCurrency: "",
    },
  ]);
  assert.ok(receiveErrors["i-exp:batch"]);
  assert.ok(receiveErrors["i-exp:expiry"]);
  assert.ok(receiveErrors["i-exp:currency"]);

  assert.equal(reviewRoute("inventory_item", "item-1"), "/inventario/articulo/item-1");
  assert.equal(reviewRoute("inventory_restock_order", "ord-1"), "/inventario/reposicion");
  assert.equal(reviewRoute("inventory_location", "loc-1"), "/inventario");

  for (const rel of [
    "src/features/inventory/InventoryCycleCountPage.tsx",
    "src/features/inventory/InventoryRestockPage.tsx",
    "src/features/inventory/InventoryReceiveOrderModal.tsx",
  ]) {
    const src = readFileSync(rel, "utf8");
    assert.doesNotMatch(src, /isProvisional|syncStatus|Sincronizando|Pendiente de sync/, `Sync noise in ${rel}`);
    assert.doesNotMatch(src, /clinical|CommandPalette|patient-search/, `Clinical/search coupling in ${rel}`);
  }

  const cyclePage = readFileSync("src/features/inventory/InventoryCycleCountPage.tsx", "utf8");
  assert.match(cyclePage, /event\.key !== "Enter"/);
  assert.match(cyclePage, /submitInventoryCycleCount/);

  const restockPage = readFileSync("src/features/inventory/InventoryRestockPage.tsx", "utf8");
  assert.match(restockPage, /Copiar para WhatsApp/);
  assert.match(restockPage, /window\.print\(\)/);
  assert.match(restockPage, /Recibir pedido/);

  const css = readAppCss();
  assert.match(css, /@media print/);
});

test("reglas de regresión: tray, in_sterilization, teléfonos, 2 decimales, TZ y GET permisos", () => {
  assert.equal(formatQtyWithUnit(2, "tray"), "2 bandejas");
  assert.equal(INSTRUMENT_STATUS_LABELS.in_sterilization, "En esterilización");
  assert.equal(EXPIRY_BAND_LABELS.expiring_30d, "Vence <=30 d");

  const emptyPhone = buildSupplierPhoneFields("", "");
  assert.deepEqual(emptyPhone, { phoneCode: null, phone: null });
  assert.ok(buildSupplierPhoneFields("+58", "").error);
  assert.ok(buildSupplierPhoneFields("58", "4141234567").error);
  assert.deepEqual(buildSupplierPhoneFields("+58", "4141234567"), {
    phoneCode: "+58",
    phone: "4141234567",
  });

  const expCreate = validateItemForm(
    {
      ...createEmptyItemForm(),
      name: "Anestesia",
      itemKind: "expirable_consumable",
      initialQty: "2",
      lastUnitCost: "12.345",
      costCurrency: "USD",
    },
    "create",
  );
  assert.ok(expCreate.initialQty);
  assert.ok(expCreate.lastUnitCost);

  const instPatch = buildItemUpdatePatch(
    makeItem({ itemKind: "reusable_instrument", instrumentStatus: "operational" }),
    {
      ...createEmptyItemForm(),
      name: "Pinza Kelly",
      itemKind: "reusable_instrument",
      instrumentStatus: "damaged",
    },
  );
  assert.equal("instrumentStatus" in instPatch, false);

  assert.equal(
    formatAccountLocalIsoDate("America/Caracas", new Date("2026-12-17T02:00:00Z")),
    "2026-12-16",
  );
  assert.match(formatAccountLocalIsoDate(undefined, new Date("2026-12-17T12:00:00Z")), /^\d{4}-\d{2}-\d{2}$/);
  assert.match(formatAccountLocalIsoDate("Invalid/Zone", new Date("2026-12-17T12:00:00Z")), /^\d{4}-\d{2}-\d{2}$/);

  const permSection = readFileSync("src/features/settings/TeamMemberPermissionsModal.tsx", "utf8");
  assert.match(permSection, /getMemberPermissions/);

  const invDir = path.resolve("src/features/inventory");
  const hardcodedTzFiles = readdirSync(invDir)
    .filter((name) => name.endsWith(".ts") || name.endsWith(".tsx"))
    .filter((name) => /['"]America\/Caracas['"]/.test(readFileSync(path.join(invDir, name), "utf8")));
  assert.deepEqual(hardcodedTzFiles, [], `Hardcoded America/Caracas in inventory: ${hardcodedTzFiles.join(", ")}`);

  for (const pageFile of ["InventoryPage.tsx", "InventoryItemDetailPage.tsx", "InventoryRestockPage.tsx"]) {
    const src = readFileSync(path.join(invDir, pageFile), "utf8");
    assert.doesNotMatch(src, /useState\(["']UTC["']\)/, `${pageFile} should fallback to OS local zone, not UTC`);
    assert.match(src, /timeZone=\{timeZone\}/, `${pageFile} must propagate timeZone={timeZone}`);
  }
  const invPage = readFileSync(path.join(invDir, "InventoryPage.tsx"), "utf8");
  assert.match(invPage, /<InventoryItemModal[\s\S]*?timeZone=\{timeZone\}[\s\S]*?\/>/);
  assert.match(invPage, /<InventoryQuickRestockModal[\s\S]*?timeZone=\{timeZone\}[\s\S]*?\/>/);
  const detailPage = readFileSync(path.join(invDir, "InventoryItemDetailPage.tsx"), "utf8");
  assert.match(detailPage, /<InventoryItemModal[\s\S]*?timeZone=\{timeZone\}[\s\S]*?\/>/);
  assert.match(detailPage, /<InventoryQuickRestockModal[\s\S]*?timeZone=\{timeZone\}[\s\S]*?\/>/);
  const restockPage = readFileSync(path.join(invDir, "InventoryRestockPage.tsx"), "utf8");
  assert.match(restockPage, /<InventoryReceiveOrderModal[\s\S]*?timeZone=\{timeZone\}[\s\S]*?\/>/);
});

test("T23 inventario incluye lote atómico ACL, -N/merma en fila, lote inicial, useBlocker y WhatsApp 1-clic", () => {
  const libRs = readFileSync("src-tauri/src/lib.rs", "utf8");
  const buildRs = readFileSync("src-tauri/build.rs", "utf8");
  const caps = readFileSync("src-tauri/capabilities/default.json", "utf8");
  assert.match(libRs, /inventory_apply_movements_batch/);
  assert.match(buildRs, /"inventory_apply_movements_batch"/);
  assert.match(caps, /"allow-inventory-apply-movements-batch"/);

  const page = readFileSync("src/features/inventory/InventoryPage.tsx", "utf8");
  assert.match(page, /refreshDynamic/);
  assert.match(page, /InventoryWasteModal/);
  assert.match(page, /applyInventoryMovementsBatch/);
  assert.match(page, /Baja vencido/);

  const itemModal = readFileSync("src/features/inventory/InventoryItemModal.tsx", "utf8");
  assert.match(itemModal, /Registrar lote inicial ahora/);
  assert.match(itemModal, /recordInventoryRestockIn/);

  const cyclePage = readFileSync("src/features/inventory/InventoryCycleCountPage.tsx", "utf8");
  assert.match(cyclePage, /useBlocker/);
  assert.match(cyclePage, /beforeunload/);
  assert.match(cyclePage, /InventoryQuickRestockModal/);
  assert.match(cyclePage, /Registrar lote sobrante/);

  const restockPage = readFileSync("src/features/inventory/InventoryRestockPage.tsx", "utf8");
  assert.match(restockPage, /Crear orden y enviar por WhatsApp/);
  assert.match(restockPage, /wa\.me/);

  const catalogModal = readFileSync("src/features/inventory/InventoryCatalogSettingsModal.tsx", "utf8");
  assert.match(catalogModal, /Ubicaciones \(<span className="tabular-nums">\{locations\.length\}<\/span>\)/);
  assert.match(catalogModal, /Proveedores \(<span className="tabular-nums">\{suppliers\.length\}<\/span>\)/);
  assert.match(catalogModal, /resetLocationForm\(\)/);
  assert.match(catalogModal, /resetSupplierForm\(\)/);
});

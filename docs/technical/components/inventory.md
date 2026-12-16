# Inventario de consultorio (`inventory`)

Responsabilidad: gestión diaria y local-first de insumos consumibles, insumos
con caducidad FEFO, instrumental reutilizable, ubicaciones, proveedores,
conteos físicos rápidos y órdenes de reposición del consultorio. El componente
es dueño de su dominio puro, casos de uso Rust locales, vistas SQLite
proyectadas, intenciones offline, comandos IPC tipados y vistas React bajo
`/inventario`.

## Límites duros y aislamiento

- **Cero acoplamiento clínico:** no pertenece a `clinical_records`, no depende de
  los 12 permisos clínicos, no lee ni escribe encuentros, diagnósticos ni notas,
  y `clinical/` jamás importa símbolos de `inventory`.
- **Cero exposición en búsqueda administrativa global:** `CommandPalette` y
  `patient-search.ts` nunca mezclan artículos ni movimientos de inventario con el
  directorio de pacientes.
- **Aislamiento financiero (`billing`):** no existen precios de venta al
  paciente ni reglas de facturación dentro del inventario; `lastUnitCost` /
  `unitCost` (`USD`/`VES`) son datos estrictamente informativos de compra.
- **Sincronización silenciosa en el flujo diario:** la vista diaria no muestra
  insignias, contadores técnicos ni banners de sincronización pendiente; solo los
  conflictos reales o rechazos (`INSUFFICIENT_STOCK`, permisos, versión) aparecen
  en «Por revisar» (`/cambios`).

## Datos SQLite y separación aceptado / local (`0028` + `0029` + `0030`)

- `0028_identity_inventory_access.sql`: persiste `inventory_permissions_json`
  en `identity_account_access` (`inventoryRead`, `inventoryUse`,
  `inventoryManage`) junto con su sincronización desde `identity`.
- `0029_inventory.sql` + `0030_inventory_batch_quarantine_reason.sql`:
  - **Vistas aceptadas** (escritas exclusivamente por `InventoryProjector` en
    `sync` desde audiencia cerrada `"inventory"`): `inventory_locations_view`,
    `inventory_suppliers_view`, `inventory_items_view`, `inventory_batches_view`
    (incluyendo `quarantine_reason`), `inventory_movements_view`,
    `inventory_restock_orders_view`.
  - **Intenciones locales offline** (`inventory_local_intents`): cada mutación
    local escribe atómicamente en `sync_outbox` (encadenando automáticamente
    `depends_on` con hasta 8 operaciones previas sin resolver sobre la entidad o
    sus referencias) + `inventory_local_intents` dentro de una transacción
    `IMMEDIATE`; la lectura pliega únicamente las intenciones sin resolver con
    versiones provisionales incrementales, movimientos Kardex RFC3339 y fecha
    civil según `account_view.time_zone`, dejando de aplicarlas si la operación
    entra en `conflict` o `rejected` (conservando el rastro en `SyncReviewPage`).

## Modelo de permisos

- `Owner` dispone de acceso completo (`read` + `use` + `manage`).
- `Assistant` usa los tres permisos jerárquicos de cuenta (`inventory_read`,
  `inventory_use`, `inventory_manage`) configurables **únicamente en línea**
  por el titular desde `Configuración -> Equipo y permisos`
  (`account_get_member_inventory_permissions` + `account_set_member_inventory_permissions`):
  - `inventory_read`: tablero diario, detalle, Kardex, lista de reposición.
  - `inventory_use`: salidas rápidas (`-1`) y conteo físico rápido por ubicación.
  - `inventory_manage`: alta/edición/archivo, ingresos, lotes y cuarentena FEFO,
    mermas, estado operativo del instrumental, ubicaciones, proveedores,
    plantillas iniciales y órdenes de reposición.

## Contratos e interfaz

- **Contratos oficiales:** `docs/contracts/api-v1/` (6 archivos validados por
  `sync::contract_tests`, 22 acciones de inventario y audiencia cerrada
  `"inventory"`).
- **Comandos Tauri IPC:** 33 comandos tipados (`inventory_*`) en
  `src-tauri/src/components/inventory/adapters/inbound.rs` y
  `src/shared/api/inventory.ts`, más `account_get_member_inventory_permissions`
  y `account_set_member_inventory_permissions` en `account`.
  Incluye unidades `tray`, estado operativo `in_sterilization` y razón de
  cuarentena en lotes (`quarantineReason`).
- **Rutas React (`src/features/inventory/`):**
  - `/inventario`: Tablero de Estado Diario con KPIs accionables, filtros, `-1/+1`,
    alta/edición por `itemKind`, plantillas iniciales y gestión de catálogos.
  - `/inventario/articulo/:itemId`: Detalle, Kardex inmutable, lotes/cuarentena
    FEFO, mermas e instrumental reutilizable.
  - `/inventario/conteo`: Conteo rápido por ubicación operable por teclado (`Tab`/`Enter`).
  - `/inventario/reposicion`: Sugeridos agrupados por proveedor habitual, formato
    para WhatsApp, hoja imprimible y recepción en un paso.

## Pruebas principales

- `cargo test --workspace --locked inventory`
- `pnpm test:ui` (`tests/ui/inventory.test.mjs`, `architecture-and-design-rules.test.mjs`)
- `pnpm build`

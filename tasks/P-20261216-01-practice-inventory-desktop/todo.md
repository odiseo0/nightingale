# Task List: P-20261216-01-practice-inventory-desktop

**Plan:** [plan.md](plan.md)  
**Updated:** 2026-12-16

---

## T01: Importar contrato oficial `api-v1` y permisos de inventario en `identity`

**Status:** Done

**Description:** Copiar la exportación oficial del contrato `api-v1` publicada tras `C04` de `nightingale-api/tasks/P-20261216-01-practice-inventory-api` hacia `docs/contracts/api-v1/` sin ediciones manuales, actualizar `sync::contract_tests` para validar las nuevas acciones/proyecciones de inventario y añadir los permisos de inventario en `identity`. Propietarios: `sync` e `identity`.

**Acceptance criteria:**
- [x] `docs/contracts/api-v1/` coincide exactamente con el paquete exportado por `nightingale-api` y `sync::contract_tests` valida todas las operaciones/proyecciones de `inventory`.
- [x] `identity` proyecta los permisos de inventario del miembro activo conservando las últimas credenciales válidas sin conexión y rechazando cambios de permisos offline.
- [x] El workspace Rust compila limpio y sin regresiones en contratos previos.

**Verification:**
- [x] Focused tests: `cargo test --workspace --locked contract_tests` (25/25 `ok`)
- [x] Build or broader check: `cargo test --workspace --locked identity` (19/19 `lib` + 1/1 `core_persistence` `ok`, 2 ignorados preexistentes)
- [x] Manual check: Confirmar en `docs/contracts/README.md` que la huella/corte del contrato coincide con `nightingale-api`. (`sourceSha256=b6b2631c...`, 202 rutas, 415 esquemas, 166 acciones).

**Dependencies:** None (requiere `nightingale-api/tasks/P-20261216-01-practice-inventory-api/C04` aceptado)

**Files likely touched:**
- `docs/contracts/api-v1/` (copia completa oficial)
- `docs/contracts/README.md`
- `src-tauri/src/components/sync/tests/contract_tests.rs`
- `src-tauri/src/components/identity/`

**Estimated scope:** M

---

## T02: Crear migraciones SQLite y módulo Rust `inventory`

**Status:** Done

**Description:** Crear la migración SQLite local en `src-tauri/migrations/` y el componente hexagonal `src-tauri/src/components/inventory/` (`domain`, `application`, `adapters`) con reglas puras de semáforo, rotación FEFO y cálculo de sugerido de pedido, garantizando persistencia local con transacciones `IMMEDIATE` y soporte 100% offline. Propietario: `inventory`.

**Acceptance criteria:**
- [x] La migración SQLite se aplica en orden sobre base limpia y existente, modelando ubicaciones, proveedores, artículos, lotes, Kardex local y órdenes de reposición por cuenta.
- [x] Las operaciones locales actualizan SQLite y registran movimientos Kardex dentro de una sola transacción `IMMEDIATE` sin requerir red.
- [x] El dominio Rust valida `item_kind`, impide stock negativo silencioso y ordena lotes por fecha de caducidad FEFO excluyendo cuarentena/vencidos.

**Verification:**
- [x] Focused tests: `cargo test --workspace --locked inventory` (4/4 `ok`) y `cargo test --workspace --locked sqlite` (29/29 `ok`)
- [x] Build or broader check: `cargo clippy --workspace --all-targets --locked` (0 advertencias en `inventory`; 4 advertencias preexistentes en `clinical_records`/`devices`/`scheduling` impiden `-- -D warnings` global sin tocar código ajeno).
- [x] Manual check: Verificar que los casos de uso locales no invocan clientes HTTP directamente.

**Dependencies:** T01

**Files likely touched:**
- `src-tauri/migrations/0028_inventory.sql`
- `src-tauri/src/components/inventory/mod.rs`
- `src-tauri/src/components/inventory/domain.rs`
- `src-tauri/src/components/inventory/application.rs`
- `src-tauri/src/components/inventory/adapters/outbound.rs`

**Estimated scope:** M

---

## T03: Integrar `inventory` en `sync`, `sync_outbox` e IPC Tauri

**Status:** Done

**Description:** Conectar `inventory` con el coordinador `sync` (proyección de snapshot y deltas incrementales para la audiencia cerrada `inventory`, encolado idempotente en `sync_outbox`, detección de conflictos y preservación tras reinicio) y exponer los comandos Tauri tipados en `src-tauri/src/components/inventory/adapters/inbound.rs` y `src/shared/api/inventory.ts`. Propietarios: `inventory` y `sync`.

**Acceptance criteria:**
- [x] Los cambios de inventario guardados offline sobreviven a un reinicio de la app en `sync_outbox` y convergen tras sincronizar sin duplicados.
- [x] Un rechazo de servidor (por permiso revocado o conflicto de existencia) conserva la intención local en «Por revisar» sin borrarla silenciosamente.
- [x] `src/shared/api/inventory.ts` expone tipos TypeScript estrictos alineados con los DTO de Rust y el frontend compila con `pnpm build`.

**Verification:**
- [x] Focused tests: `cargo test --workspace --locked sync` (100/100 `ok`, 3 ignorados preexistentes) y `cargo test --workspace --locked account` (40/40 `ok`)
- [x] Build or broader check: `pnpm build` (`tsc && vite build`, `BUILD_EXIT=0`)
- [x] Manual check: Comprobar serialización camelCase entre Rust y TypeScript en todas las pantallas futuras.

**Dependencies:** T02

**Files likely touched:**
- `src-tauri/src/components/inventory/adapters/inbound.rs`
- `src-tauri/src/components/inventory/adapters/projector.rs`
- `src-tauri/src/components/sync/`
- `src-tauri/src/lib.rs`
- `src/shared/api/inventory.ts`

**Estimated scope:** M

---

## C01: Base nativa Rust, SQLite y contrato verificados

- [x] `T01`–`T03` Done; `contract_tests`, pruebas unitarias de `inventory`/`sync` y `pnpm build` pasan (migración `0030` incluida para `quarantine_reason` tras auditoría) *(Aceptado por el usuario el 2026-12-16)*
- [x] Persistencia offline y recuperación de `sync_outbox` tras reinicio probadas *(Aceptado por el usuario el 2026-12-16)*
- [x] Revisión y aceptación expresa del usuario *(Aceptado por el usuario el 2026-12-16)*

---

## T04: Navegación `Inventario` y Tablero de Estado Diario

**Status:** Done

**Description:** Añadir la ruta principal `Inventario` en la navegación (`src/app/navigation.ts`, visible según permiso de inventario) y construir `src/features/inventory/InventoryPage.tsx` como Tablero de Estado Diario: tarjetas superiores de alerta accionables (*Agotados*, *Bajo mínimo*, *Por vencer*), filtros instantáneos por categoría/ubicación/naturaleza y botones rápidos `-1` / `+1` en cada fila con guardado local inmediato. Propietario: `inventory` (UI).

**Acceptance criteria:**
- [x] El tablero muestra contadores exactos con `tabular-nums`, filtros instantáneos y estados con etiqueta e ícono Phosphor (nunca color como único indicador).
- [x] Los botones `-1` / `+1` actualizan la existencia local en 1 clic para usuarios con `inventory_use`, quedando bloqueados u ocultos para perfiles de solo lectura.
- [x] La vista cumple `DESIGN.md`, `DESIGN-RULES.md`, `laws-of-ux` y `pnpm test:ui` sin indicadores visibles de sincronización en segundo plano.

**Verification:**
- [x] Focused tests: `pnpm test:ui`
- [x] Build or broader check: `pnpm build`
- [ ] Manual check: Recorrer el tablero en modo claro verificando contraste, escaneo rápido, teclado y estados vacíos.

**Dependencies:** T03, C01

**Files likely touched:**
- `src/app/navigation.ts`
- `src/App.tsx`
- `src/features/inventory/InventoryPage.tsx`
- `src/features/inventory/inventory-helpers.ts`
- `src/features/inventory/presentation.ts`

**Estimated scope:** M

---

## T05: Editor de artículos por `item_kind` y Onboarding de Plantillas

**Status:** Done

**Description:** Implementar el editor modal/panel de creación y edición de artículos (`InventoryItemModal.tsx`) adaptado dinámicamente a `item_kind` (ocultando campos de caducidad en consumibles ordinarios y mostrando estado operativo en instrumental reutilizable), junto al asistente de arranque rápido para cargar plantillas iniciales por especialidad (`general`, `pediatrics`, `dentistry`) cuando el catálogo está vacío o bajo demanda. Propietario: `inventory` (UI).

**Acceptance criteria:**
- [x] Al cambiar `item_kind` entre consumible, caducable FEFO e instrumental reutilizable, el formulario muestra solo los campos relevantes sin fricción innecesaria.
- [x] El médico puede elegir una o más plantillas de especialidad, revisar los artículos propuestos y cargarlos en una sola acción idempotente.
- [x] Las validaciones de `min_stock <= par_level` y valores numéricos muestran mensajes claros en español antes de enviar.

**Verification:**
- [x] Focused tests: `pnpm test:ui`
- [x] Build or broader check: `pnpm build`
- [ ] Manual check: Probar alta de un insumo descartable (guantes), uno caducable (hojas de bisturí/anestesia) y un instrumental (mango de bisturí) más carga de plantilla.

**Dependencies:** T04

**Files likely touched:**
- `src/features/inventory/InventoryItemModal.tsx`
- `src/features/inventory/InventoryTemplatesModal.tsx`
- `src/features/inventory/InventoryPage.tsx`

**Estimated scope:** M

---

## T06: Detalle de artículo, Kardex, lotes FEFO y configuración de equipo

**Status:** Done

**Description:** Implementar la vista de detalle de artículo (`InventoryItemDetailPage.tsx`) con bitácora Kardex cronológica y gestión de lotes/cuarentena para `expirable_consumable`, la administración de ubicaciones y proveedores en `InventorySettingsModal.tsx` y los controles de permisos de inventario por asistente dentro de Ajustes de Equipo. Propietarios: `inventory` e `identity` (UI).

**Acceptance criteria:**
- [x] El detalle muestra historial Kardex inmutable con actor, fecha, motivo y delta, además de listar lotes ordenados por FEFO y permitir marcar/liberar cuarentena.
- [x] El propietario puede crear/editar/archivar ubicaciones (*Depósito*, *Consultorio*, *Nevera*) y proveedores habituales con contacto WhatsApp.
- [x] La configuración de equipo permite conceder o revocar permisos de inventario online sin afectar permisos clínicos ni de facturación.

**Verification:**
- [x] Focused tests: `pnpm test:ui`
- [x] Build or broader check: `pnpm build`
- [ ] Manual check: Verificar que un lote en cuarentena o vencido aparece destacado con etiqueta e ícono y no se descuenta al usar `-1`.

**Dependencies:** T05

**Files likely touched:**
- `src/features/inventory/InventoryItemDetailPage.tsx`
- `src/features/inventory/InventoryCatalogSettings.tsx`
- `src/features/settings/TeamClinicalSettingsPage.tsx` (o sección de permisos de equipo)

**Estimated scope:** M

---

## C02: Uso diario, UX y permisos verificados

- [x] `T04`–`T06` Done; `pnpm build` y `pnpm test:ui` pasan *(Aceptado por el usuario el 2026-12-16)*
- [x] Auditoría explícita contra `DESIGN.md`, `DESIGN-RULES.md`, `laws-of-ux` y Modern Web Guidance aprobada *(Aceptado por el usuario el 2026-12-16)*
- [x] Revisión y aceptación expresa del usuario *(Aceptado por el usuario el 2026-12-16)*

---

## T07: Modo «Conteo Rápido» por ubicación operable por teclado

**Status:** Done

**Description:** Implementar `InventoryCycleCountPage.tsx` para realizar conteos físicos semanales en 5 minutos por ubicación: lista enfocada de insumos de esa ubicación, captura numérica continua con avance por `Tab`/`Enter`, cálculo en vivo de discrepancias (`+`/`-`) y confirmación atómica en lote hacia `sync_outbox`. Propietario: `inventory` (UI).

**Acceptance criteria:**
- [x] El usuario recorre todos los ítems de una ubicación solo con teclado (`Tab`/`Enter`) y ve en tiempo real la diferencia entre sistema y conteo físico.
- [x] Guardar el conteo ajusta únicamente los artículos con diferencia y genera sus movimientos `cycle_count_adjustment` offline/online en una transacción.
- [x] Todas las columnas numéricas alinean correctamente con `tabular-nums` y los cambios se reflejan inmediatamente en el Tablero Diario.

**Verification:**
- [x] Focused tests: `pnpm test:ui`
- [x] Build or broader check: `pnpm build`
- [ ] Manual check: Simular conteo de una ubicación completa usando solo teclado sin ratón.

**Dependencies:** T06, C02

**Files likely touched:**
- `src/features/inventory/InventoryCycleCountPage.tsx`
- `src/features/inventory/InventoryPage.tsx`

**Estimated scope:** M

---

## T08: Lista de Reposición, copiar para WhatsApp y Recepción de Pedidos

**Status:** Done

**Description:** Implementar `InventoryRestockPage.tsx` agrupando automáticamente todo artículo con `current_qty <= min_stock` por proveedor habitual y cantidad sugerida (`par_level - current_qty`), con botón «Copiar para WhatsApp», vista limpia imprimible y flujo «Recibir pedido» en un paso (ajustando cantidades recibidas, vencimiento/lote para caducables y costo unitario opcional en `USD`/`VES`). Propietario: `inventory` (UI).

**Acceptance criteria:**
- [x] El botón «Copiar para WhatsApp» genera texto estructurado y legible por proveedor listo para pegar.
- [x] La acción «Recibir pedido» suma existencias, crea lotes FEFO cuando `item_kind == 'expirable_consumable'` y acepta dejar el costo unitario vacío o en decimal exacto.
- [x] La vista imprimible oculta controles de navegación y muestra claramente proveedor, artículo, unidad y cantidad pedida.

**Verification:**
- [x] Focused tests: `pnpm test:ui`
- [x] Build or broader check: `pnpm build`
- [ ] Manual check: Copiar un pedido al portapapeles, revisar formato para WhatsApp y completar la recepción verificando el incremento en el tablero y Kardex.

**Dependencies:** T06, C02

**Files likely touched:**
- `src/features/inventory/InventoryRestockPage.tsx`
- `src/features/inventory/restock-helpers.ts`
- `src/features/inventory/InventoryPage.tsx`

**Estimated scope:** M

---

## T09: Escenarios reales del consultorio, documentación técnica y quality gate

**Status:** Done

**Description:** Ejecutar pruebas integrales simulando escenarios reales (operación sin red + reinicio de app, conflicto de stock con revisión en `SyncReviewPage`, matriz de permisos por rol de asistente y pruebas negativas de aislamiento frente a `clinical_records` y `CommandPalette`), documentar el componente en `docs/technical/components/` y pasar la compuerta completa de calidad y compilación desktop. Propietario: `inventory` / `sync`.

**Acceptance criteria:**
- [x] Los escenarios offline, reinicio, conflicto en «Por revisar» y aislamiento clínico/búsqueda pasan con evidencia reproducible.
- [x] `docs/technical/components/inventory.md` y `docs/master-plan.md` reflejan el estado real implementado del componente.
- [x] `pnpm test:ui`, `pnpm build`, `cargo test --workspace --locked` y `pnpm build:desktop` completan con éxito (`cargo clippy`/`rustfmt` limpios en `inventory`; existen advertencias preexistentes en módulos previos no relacionados).

**Verification:**
- [x] Focused tests: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && pnpm quality'` *(OK: `pnpm build`, `pnpm test:ui` 211/211, `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test --workspace --locked`)*
- [x] Build or broader check: `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && pnpm build:desktop'` *(OK: `target/debug/nightingale.exe`)*
- [ ] Manual check: Revisión final `git diff --check` y recorrido completo del flujo diario en escritorio.

**Dependencies:** T07, T08

**Files likely touched:**
- `tests/ui/inventory.test.mjs`
- `src-tauri/src/components/inventory/tests.rs`
- `docs/technical/components/inventory.md`
- `docs/master-plan.md`

**Estimated scope:** M

---

## C03: Aceptación final del Módulo de Inventario en Escritorio

- [x] `T07`–`T09` Done; `pnpm test:ui`, `pnpm build`, `cargo test --workspace --locked` y `pnpm build:desktop` aprobados *(Aceptado por el usuario el 2026-12-16)*
- [x] Auditoría de diseño, accesibilidad, teclado y aislamiento clínico/búsqueda sin hallazgos *(Aceptado por el usuario el 2026-12-16)*
- [x] Revisión y aceptación expresa del usuario *(Aceptado por el usuario el 2026-12-16)*

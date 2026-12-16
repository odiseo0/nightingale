# P-20261216-01-practice-inventory-desktop: Módulo de Inventario Diario en Escritorio

**Status:** Done  
**Created:** 2026-12-16  
**Updated:** 2026-12-16  
**Task list:** [todo.md](todo.md)

## Overview

Consumir el contrato oficial exportado desde [P-20261216-01-practice-inventory-api](../../../nightingale-api/tasks/P-20261216-01-practice-inventory-api/plan.md) (`nightingale-api`) e implementar el **Módulo de Inventario de Consultorio** en el escritorio (`Rust` / `SQLite` / `React` / `TypeScript`) de acuerdo con [docs/practice-inventory.md](../../../nightingale-api/docs/practice-inventory.md), optimizado para uso diario sin fricción («un paseo en el parque»): Tablero de Estado Diario con `-1/+1` inmediato, Modo Conteo Rápido por ubicación operable por teclado, Lista de Reposición agrupada por proveedor (lista para WhatsApp e impresión) y plantillas iniciales por especialidad.

**Hard prerequisite:** `nightingale-api/tasks/P-20261216-01-practice-inventory-api` **`C04` accepted** y exportación oficial del paquete `api-v1` completada.

## Source of Truth

- [AGENTS.md](../../AGENTS.md), [Master Plan](../../docs/master-plan.md) y [tasks/README.md](../README.md) (comprobaciones de arquitectura §§94–111).
- [Especificación funcional de inventario](../../../nightingale-api/docs/practice-inventory.md) (`IN-D01`–`IN-D08` y decisiones cerradas `IN-O01`–`IN-O08`).
- [DESIGN.md](../../DESIGN.md), [DESIGN-RULES.md](../../DESIGN-RULES.md), [laws-of-ux/SKILL.md](../../.agents/laws-of-ux/SKILL.md) y **Modern Web Guidance** (obligatorio en todo cambio React/CSS/DOM).
- [docs/contracts/README.md](../../docs/contracts/README.md) y copia fija del contrato en `docs/contracts/api-v1/`.

## Architecture Checks (`tasks/README.md` §§94–111)

- **Component owners & public interfaces:**
  - `inventory` (`src-tauri/src/components/inventory/`): dominio puro (semáforo de stock, alertas FEFO, cálculo de sugerido de pedido, validación de `item_kind`), casos de uso Rust locales, repositorio SQLite propio y comandos Tauri tipados consumidos desde `src/shared/api/inventory.ts`.
  - `identity` (`src-tauri/src/components/identity/`): incorpora permisos `inventory_read` / `inventory_use` / `inventory_manage` (según cierre `IN-O01`) en el perfil local de membresía y gating de navegación/acciones.
  - `sync` (`src-tauri/src/components/sync/`): `sync::contract_tests`, projector de snapshot/delta para audiencia cerrada `inventory`, envío de operaciones en `sync_outbox` y reporte de conflictos en «Por revisar».
- **Local SQLite data, offline guarantees & online-only exceptions:**
  - Nuevas migraciones SQLite (`0028+`) persisten ubicaciones, proveedores, artículos, lotes, Kardex local, órdenes de reposición e intenciones pendientes por `account_id`/`user_id`/`device_id`.
  - **Funciona 100% sin red:** lectura del tablero, búsqueda y filtros, salidas/entradas rápidas `-1/+1`, alta/edición de artículos y lotes locales, Modo Conteo Rápido por ubicación, copia de pedido para WhatsApp y borradores de reposición. Toda mutación usa transacción `IMMEDIATE`, `sync_outbox` idempotente y sobrevive a reinicios o caídas.
  - **Excepción online obligatoria:** cambios de permisos de inventario sobre miembros (`SetMemberInventoryPermissions`) y resolución remota definitiva de conflictos de stock frente a la autoridad PostgreSQL en Nightingale API.
  - **Sin acceso SQL remoto:** el escritorio jamás recibe credenciales PostgreSQL; toda verdad compartida se confirma vía contratos HTTPS de Nightingale API.
- **Exclusiones críticas y aislamiento:**
  - Cero acoplamiento con `clinical_records` ni exposición en `CommandPalette` / búsqueda de pacientes (`patient-search.ts`).
  - Cero precios de pacientes (`billing`) mezclados con el stock; el costo unitario opcional al recibir pedidos es estrictamente informativo de compra.
- **UI & Design Governance:**
  - Tema claro único, Montserrat en encabezados y Mulish en UI/tablas con `tabular-nums` en todas las cifras, Phosphor Icons únicamente, escala tipográfica de 4 en 4 px (`12/16/20/24...`), sin colores puros `#fff`/`#ffffff`, sincronización normal invisible (sin insignias/contadores técnicos de sync), flujo por teclado completo en Conteo Rápido y **nunca** comunicar estado solo por color (`Óptimo` / `Bajo mínimo` / `Agotado` / `Por vencer` siempre llevan etiqueta e ícono).

## Dependency Order

```text
Phase 1 · Contrato, SQLite, Rust Core y Sync (T01–T03 → C01)
  T01 (Importar contrato oficial api-v1 + sync::contract_tests + permisos en identity)
    └──► T02 (Migraciones SQLite + src-tauri/src/components/inventory/ dominio y repositorio)
           └──► T03 (Projector sync, Outbox/conflictos e IPC Tauri + src/shared/api/inventory.ts)
                  └──► [C01 · Revisión de contrato, SQLite, Rust offline y sync]
                         │
Phase 2 · Tablero Diario, Editor, Plantillas y Detalle (T04–T06 → C02)
                         ▼
                        T04 (Navegación Inventario + Tablero de Estado Diario con alertas y -1/+1)
                         ├──► T05 (Editor adaptado por item_kind + Onboarding de Plantillas por especialidad)
                         └──► T06 (Detalle/Kardex, lotes FEFO/cuarentena, ubicaciones, proveedores y permisos en Settings)
                                └──► [C02 · Revisión de experiencia diaria, diseño y permisos]
                                       │
Phase 3 · Conteo Rápido, Reposición y Verificación Integral (T07–T09 → C03)
                                       ▼
                                      T07 (Modo Conteo Rápido por ubicación operable por teclado)
                                       ├──► T08 (Lista de Reposición, copiar WhatsApp, vista imprimible y Recibir pedido)
                                       └──► T09 (Escenarios offline/reinicio/conflictos/aislamiento, docs y quality gate)
                                              └──► [C03 · Aceptación final Escritorio]
```

## Task List

### Phase 1: Contrato oficial, núcleo Rust/SQLite y Sync (`T01`–`T03`)
- [x] T01: Importar el paquete oficial de contrato `api-v1` desde `nightingale-api`, actualizar `sync::contract_tests` y añadir permisos de inventario en `identity`
- [x] T02: Crear migraciones SQLite locales y módulo `src-tauri/src/components/inventory/` (dominio, repositorio y casos de uso locales `IMMEDIATE`)
- [x] T03: Integrar `inventory` en `sync` (snapshot, delta, `sync_outbox`, conflictos) y exponer comandos Tauri tipados en `src/shared/api/inventory.ts`

#### C01: Base nativa Rust, SQLite y contrato verificados
- [x] Contrato validado en Rust (`sync::contract_tests`), persistencia offline/reinicio en SQLite probada y comandos Tauri compilando sin advertencias. *(Aceptado por el usuario el 2026-12-16)*

### Phase 2: Tablero Diario, Alta sin Fricción y Detalle (`T04`–`T06`)
- [x] T04: Añadir ruta `Inventario` protegida por permiso y construir el Tablero de Estado Diario (`InventoryPage.tsx`) con tarjetas de alerta y botones `-1/+1`
- [x] T05: Construir Editor limpio adaptado por `item_kind` y flujo de Onboarding con Plantillas iniciales por especialidad (`general`, `pediatrics`, `dentistry`)
- [x] T06: Construir vista de Detalle con Kardex cronológico, gestión de lotes/cuarentena FEFO, CRUD de ubicaciones/proveedores y sección de permisos de inventario en `Settings`

#### C02: Uso diario, UX y permisos verificados
- [x] Auditoría explícita contra `DESIGN.md`, `DESIGN-RULES.md`, `laws-of-ux` y Modern Web Guidance aprobada; captura y acciones rápidas funcionan sin red. *(Aceptado por el usuario el 2026-12-16)*

### Phase 3: Conteo Rápido, Lista de Reposición y Verificación Final (`T07`–`T09`)
- [x] T07: Implementar Modo Conteo Rápido por ubicación operable 100% por teclado con vista previa de diferencias y ajuste atómico local
- [x] T08: Implementar Lista de Reposición agrupada por proveedor con botón «Copiar para WhatsApp», vista imprimible y flujo «Recibir pedido» en 1 paso
- [x] T09: Ejecutar escenarios integrales (offline, reinicio, conflicto de stock, permisos de asistente, aislamiento de búsqueda/clínica), actualizar `docs/technical/components/` y pasar compuerta de calidad + `pnpm build:desktop`

#### C03: Aceptación final del Módulo de Inventario en Escritorio
- [x] Escenarios reales del consultorio, matriz de pruebas UI/Rust/build y revisión visual aceptados por el usuario. *(Aceptado por el usuario el 2026-12-16)*

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Conflictos entre movimientos offline simultáneos de dos dispositivos sobre el mismo artículo | High | Usar acciones delta en `sync_outbox`, conservar la intención fallida en `SyncReviewPage` («Por revisar») sin perder datos y validar en `T09`. |
| Desgaste o abandono del usuario por exceso de campos al crear o descontar insumos | High | Adaptar dinámicamente el formulario a `item_kind` (ocultando lotes cuando no aplica), precargar plantillas en 1 clic y ofrecer `-1/+1` directo en la fila. |
| Pérdida de legibilidad o incumplimiento visual en tablas con cifras, unidades y semáforos | Medium | Usar `tabular-nums`, escala tipográfica estricta de `DESIGN.md`, íconos Phosphor + texto explícito junto al estado y verificación en `pnpm test:ui`. |
| Fuga accidental de artículos de inventario en búsqueda global de pacientes o vistas clínicas | High | Mantener `patient-search.ts` y `clinical_records` aislados, verificando con pruebas negativas en `T09`. |

## Open Questions

- Ninguna propia del escritorio: depende del cierre de `IN-O01`–`IN-O08` en `nightingale-api/tasks/P-20261216-01-practice-inventory-api` (`T01`/`C01`) y de la exportación oficial del contrato en `C04`.

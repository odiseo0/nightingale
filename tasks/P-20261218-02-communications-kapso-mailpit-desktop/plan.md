# P-20261218-02-communications-kapso-mailpit-desktop: Comunicaciones Transaccionales (Kapso + Mailpit/SMTP) en Escritorio

**Status:** Draft  
**Created:** 2026-12-18  
**Updated:** 2026-12-18  
**Task list:** [todo.md](todo.md)

## Overview

Consumir el contrato oficial `api-v1` exportado desde [P-20261218-02-communications-kapso-mailpit-api](../../../nightingale-api/tasks/P-20261218-02-communications-kapso-mailpit-api/plan.md) e implementar en el escritorio (`Rust` / `SQLite` / `React` / `TypeScript`) las capacidades de **Comunicaciones Transaccionales (`communications`)**: captura de `email` opcional y preferencias por canal en Paciente y Contacto Responsable, ampliación de `CommunicationsSettingsPage.tsx` y permisos `communications_read`/`communications_manage` en `Settings`, indicadores de estado de recordatorio/confirmación en Agenda, disparos explícitos online por WhatsApp/Correo para `ClinicalDocumentGrantsModal.tsx` (bloqueando estrictamente `CON` y `parent_guidance`) y `InventoryRestockPage.tsx` (conservando «Copiar para WhatsApp» offline), helper listo `sendBillingGrantCommunication` en `src/shared/api/communications.ts` (el escritorio aún no tiene módulo visual `src/features/billing/`), y bandeja de Alertas de Comunicación + seguimientos neutros `D43`.

**Hard prerequisite:** `nightingale-api/tasks/P-20261218-02-communications-kapso-mailpit-api` **`C05` accepted** y exportación oficial del paquete `contracts/api-v1/` completada. No interfiere con `P-20261218-01-authentik-native-login-desktop`.

## Source of Truth

- [AGENTS.md](../../AGENTS.md), [Master Plan](../../docs/master-plan.md), [SRS](../../docs/srs.md) (`RF-05`, `RF-07`) y [tasks/README.md](../README.md) (§§94–111).
- [Especificación funcional y técnica de comunicaciones](../../../nightingale-api/docs/communications.md) (`CM-D01`–`CM-D10` y cierres `CM-O01`–`CM-O06` de `T01`/`C01`).
- [Registro de decisiones API](../../../nightingale-api/docs/decisions.md) (`D35`, `D40`, `D43`, `D44`, `D46`).
- [DESIGN.md](../../DESIGN.md), [DESIGN-RULES.md](../../DESIGN-RULES.md), [laws-of-ux/SKILL.md](../../.agents/laws-of-ux/SKILL.md) y **Modern Web Guidance** (obligatorio en todo cambio React/CSS/DOM).
- [docs/contracts/README.md](../../docs/contracts/README.md) y copia fija en `docs/contracts/api-v1/`.

## Architecture Checks (`tasks/README.md` §§94–111)

- **Component owners & public interfaces:**
  - `communications` (`src-tauri/src/components/communications/`): dominio puro (validación de correo sintáctico, preferencias de canal, proyección de entregas/alertas, bloqueo explícito de `CON`/`parent_guidance`), repositorio SQLite propio y comandos Tauri tipados consumidos desde `src/shared/api/communications.ts` (incluyendo `sendBillingGrantCommunication` para consumo futuro cuando exista UI de `billing` en escritorio).
  - `patients` (`src-tauri/src/components/patients/`): añade `email` opcional normalizado en `AccountPatient` y `ContactPerson`.
  - `identity` (`src-tauri/src/components/identity/`): incorpora `communications_read` y `communications_manage` en el perfil local de membresía y gating de navegación/acciones.
  - `sync` (`src-tauri/src/components/sync/` y `src-tauri/src/components/projector.rs`): `sync::contract_tests`, projector de snapshot/delta para audiencia cerrada `communications` y `email` de pacientes, envío en `sync_outbox` y reporte de rechazos en «Por revisar».
- **Local SQLite data, offline guarantees & online-only exceptions:**
  - Migración SQLite secuencial en `src-tauri/migrations/` persiste `email` opcional en pacientes/contactos, configuración de comunicaciones de cuenta, preferencias por paciente y la última vista sincronizada de estado de recordatorios y alertas por `account_id`/`user_id`/`device_id`.
  - **Funciona 100% sin red:** editar `email` y preferencias de comunicación del paciente/contacto, editar configuración local de recordatorios (encolado en `sync_outbox`), consultar la última vista sincronizada de recordatorios/alertas y copiar el texto de reposición de inventario para WhatsApp. Toda mutación local usa transacción `IMMEDIATE`, `sync_outbox` idempotente y sobrevive a reinicios.
  - **Excepción online obligatoria:** el envío real por Kapso (WhatsApp) o SMTP (correo) de `PatientDocumentGrant` (emisión atómica + envío o `grantSecret` recién emitido sin relectura desde BD), `PatientBillingGrant`, `InventoryRestockOrder`, seguimientos neutros `D43`, reintentos manuales y cambios de permisos (`SetMemberCommunicationsPermissions`) exigen conexión y confirmación directa de Nightingale API (sin simular envíos offline).
  - **Sin credenciales SQL ni secretos externos:** el escritorio jamás recibe `KAPSO_API_KEY`, `KAPSO_WEBHOOK_SECRET`, credenciales SMTP ni acceso PostgreSQL.
- **Clinical isolation & UX governance:**
  - Tema claro único, Montserrat en encabezados, Mulish en UI/tablas con `tabular-nums` en fechas/horas/contadores, Phosphor Icons únicamente, sin colores puros `#fff`/`#ffffff`, sincronización normal silenciosa en la UI y **nunca** comunicar estados de entrega o confirmación solo por color (siempre ícono Phosphor + etiqueta explícita).
  - Cero datos clínicos en mensajes, notificaciones o búsqueda administrativa (`src/features/search/patient-search.ts`). Los documentos `informed_consent` (`CON`) y `parent_guidance` nunca muestran opción de envío por WhatsApp/correo.

## Dependency Order

```text
Phase 1 · Contrato, SQLite, Rust Core y Sync (T01–T03 → C01)
  T01 (Importar api-v1 + sync::contract_tests + permisos en identity; req: API C05)
    └──► T02 (Migración SQLite + src-tauri/src/components/communications/ + email en patients)
           └──► T03 (Projector sync audiencia communications, outbox e IPC Tauri + src/shared/api/communications.ts)
                  └──► [C01 · Revisión de contrato, SQLite, Rust offline y sync]
                         │
Phase 2 · Ficha de Paciente, Settings/Agenda y Disparos en Modales (T04–T06 → C02)
                         ▼
                        T04 (email opcional y preferencias opt-out en PatientEditorPage, PatientRecordPage e InlinePatientRegisterForm)
                         ├──► T05 (Ampliar CommunicationsSettingsPage + TeamCommunicationsPermissionsSection + badges en Agenda/Detalle)
                         └──► T06 (Botón online WhatsApp/Correo en ClinicalDocumentGrantsModal sin CON/guías e InventoryRestockPage)
                                └──► [C02 · Revisión de UX, diseño, offline y bloqueos clínicos]
                                       │
Phase 3 · Bandeja de Alertas, Auditoría Visual y Cierre Integral (T07–T09 → C03)
                                       ▼
                                      T07 (Vista de Alertas de Comunicación, reintentos y seguimientos neutros D43)
                                       └──► T08 (Auditoría DESIGN/laws-of-ux + tests/ui/communications.test.mjs y escenarios Rust)
                                              └──► T09 (docs/technical/components/, pnpm test:ui, pnpm build y cargo test)
                                                     └──► [C03 · Aceptación final Escritorio]
```

## Task List

### Phase 1: Contrato oficial, núcleo Rust/SQLite y Sync (`T01`–`T03`)
- [ ] T01: Importar el paquete oficial `contracts/api-v1/` desde `nightingale-api`, actualizar `sync::contract_tests` y añadir permisos `communications_read`/`communications_manage` en `identity`
- [ ] T02: Crear migración SQLite local (`email` en pacientes/contactos, tablas locales de comunicaciones) y módulo `src-tauri/src/components/communications/`
- [ ] T03: Integrar `communications` y `email` en `sync` (`projector.rs`, `snapshot.rs`, `download.rs`) y exponer comandos Tauri tipados en `src/shared/api/communications.ts`

### C01: Base nativa Rust, SQLite y contrato verificados
- [ ] Contrato validado en Rust (`sync::contract_tests`), persistencia offline/reinicio en SQLite probada y comandos Tauri compilando sin advertencias
- [ ] Revisión del usuario completada

### Phase 2: Ficha de paciente, Settings/Agenda y envíos explícitos (`T04`–`T06`)
- [ ] T04: Añadir `email` opcional y preferencias de comunicación (opt-out WhatsApp/Correo) en `PatientEditorPage.tsx`, `PatientRecordPage.tsx` e `InlinePatientRegisterForm.tsx` (operable offline)
- [ ] T05: Ampliar `CommunicationsSettingsPage.tsx`, añadir `TeamCommunicationsPermissionsSection.tsx` en `TeamClinicalSettingsPage.tsx` e indicadores con ícono + etiqueta de recordatorio/confirmación en `AgendaPage.tsx` y `AppointmentDetail.tsx`
- [ ] T06: Integrar acción online «Enviar por WhatsApp / Correo» en `ClinicalDocumentGrantsModal.tsx` (bloqueado para `CON` y `parent_guidance`) e `InventoryRestockPage.tsx` (conservando «Copiar para WhatsApp» offline)

### C02: Uso diario, UX y fronteras clínicas verificadas
- [ ] Envío explícito de grants documentales/órdenes funciona online con retroalimentación clara; documentos `CON` y `parent_guidance` carecen de opción de envío; `sendBillingGrantCommunication` listo en `src/shared/api/communications.ts`
- [ ] Ediciones de `email`/preferencias y copiado manual de inventario funcionan 100% sin red; revisión del usuario completada

### Phase 3: Alertas, auditoría visual y verificación integral (`T07`–`T09`)
- [ ] T07: Construir bandeja de Alertas de Comunicación (citas sin confirmar `RF-07`, entregas fallidas/`outcome_unknown` con reintento manual y disparo de seguimientos neutros `D43`)
- [ ] T08: Ejecutar auditoría visual/UX (`DESIGN.md`, `DESIGN-RULES.md`, `laws-of-ux`, Modern Web Guidance) y pruebas en `tests/ui/communications.test.mjs` + módulo Rust
- [ ] T09: Actualizar `docs/technical/components/` y pasar `pnpm test:ui`, `pnpm build` y suite Rust (`cargo test --workspace --locked`)

### C03: Aceptación final de Comunicaciones en Escritorio
- [ ] Escenarios integrales, `pnpm test:ui`, `pnpm build`, suite Rust y revisión visual aprobados por el usuario

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Usuario intenta enviar enlaces WhatsApp/correo o seguimientos sin conexión esperando que salgan solos | Medium | Marcar explícitamente esas acciones como online-only (deshabilitar o informar estado sin red con claridad) y mantener intacta la copia manual offline en Inventario. |
| Exposición accidental de `informed_consent` (`CON`), `parent_guidance` o texto clínico en botones de envío | High | Bloquear en Rust (`communications/domain`) y ocultar/inhabilitar en `ClinicalDocumentGrantsModal.tsx` y bandeja de seguimientos `D43`, verificado en `T06` y `T08`. |
| Intento de reenviar un `PatientDocumentGrant` ya existente sin tener su secreto en claro (solo hash en servidor) | High | Usar flujo atómico emitir-y-enviar o pasar el `grantSecret` recién emitido dentro de `ClinicalDocumentGrantsModal.tsx`, ocultando el botón de reenvío para grants antiguos cuyo secreto ya no existe. |
| Dependencia exclusiva de color en badges de estado de recordatorio (`enviado`, `entregado`, `confirmado`, `fallido`) | Medium | Exigir ícono Phosphor + etiqueta textual en `T05`/`T07`, verificado en `T08` y `pnpm test:ui`. |
| Confusión del usuario al ver el flujo normal de sincronización como estado técnico en pantalla | Low | Mantener sincronización normal invisible (`DESIGN-RULES.md`); mostrar únicamente estado del recordatorio hacia el paciente y rechazos en «Por revisar». |

## Open Questions

- Ninguna propia del escritorio: depende del cierre de `CM-O01`–`CM-O06` en `nightingale-api/tasks/P-20261218-02-communications-kapso-mailpit-api` (`T01`/`C01`) y de la exportación oficial del contrato en `C05`.

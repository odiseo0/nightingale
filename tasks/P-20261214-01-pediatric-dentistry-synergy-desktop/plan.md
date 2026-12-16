# P-20261214-01-pediatric-dentistry-synergy-desktop: Odontopediatría y Sinergia Agenda $\leftrightarrow$ Clínica en Escritorio (Fase 4)

**Status:** Completed
**Created:** 2026-12-14
**Updated:** 2026-12-15
**Task list:** [todo.md](todo.md)

## Overview

Consumir la exportación oficial de Fase 4 desde [P-20261214-01-pediatric-dentistry-synergy-api](file:///C:/Users/Pedro/Documents/GitHub/nightingale-api/tasks/P-20261214-01-pediatric-dentistry-synergy-api/plan.md) (`nightingale-api`) e implementar en el escritorio (`Rust` / `SQLite` / `React` / `TypeScript`) la **Fase 4 (Corte 4)** de [docs/specifications/specialty-clinical-modules.md](../../docs/specifications/specialty-clinical-modules.md) (§3.5, §4 y §5 Corte 4):

1. **`4A` · Composición Odontopediatría y Tope Ponderal AAPD de Anestésicos Locales:**
   - Habilitar la composición natural de Pediatría + Odontología en cuentas con `pediatric_dentistry` (o ambos módulos activos) sobre la misma ficha de paciente.
   - Evaluador local 100% offline en Rust y panel informativo no bloqueante en Odontología para calcular el tope ponderal ($\text{mg/kg}$, $\text{mg}$ totales con techo absoluto y cartuchos de $1.8\text{ ml}$) de anestésicos locales según el último peso válido en SQLite.
2. **`4B` · Protocolos Preventivos Odontopediátricos Tipados:**
   - Nueva migración SQLite (`0026`), comandos Tauri, proyección `sync`/Outbox y UI accesible para riesgo de caries, aplicaciones de barniz de flúor, sellantes FDI (`51–85`, `11–48`) y guías preventivas por edad.
3. **`4C` · Sinergia Agenda $\leftrightarrow$ Clínica (sugerencias editables con confirmación explícita):**
   - **Clínica $\rightarrow$ Agenda:** al guardar un control pediátrico, vacuna con próxima dosis, orden de laboratorio dental o provisional vencido, proponer un borrador editable en Agenda que exige confirmación explícita del usuario antes de encolar en Outbox (cero reservas automáticas).
   - **Agenda $\rightarrow$ Clínica:** abrir la ficha desde una cita contextualiza la vista inicial del módulo activo sin ocultar el historial permitido ni filtrar datos clínicos a `appointment_histories`.
4. **Cierre integral ("Prueba del Consultorio"):** ejecutar el Escenario 6 (niño de 7 años, dentición mixta, tope ponderal AAPD + sugerencia editable a Agenda) junto con la batería de los 6 escenarios, matriz offline/reinicio/permisos/desactivación y compuerta completa.

**Hard prerequisite:** `nightingale-api/tasks/P-20261214-01-pediatric-dentistry-synergy-api` **`C03` accepted** y exportación oficial del paquete `api-v1` completada.

## Source of Truth

- [AGENTS.md](../../AGENTS.md) y [tasks/README.md](../README.md) (comprobaciones de arquitectura §§94–111).
- [docs/specifications/specialty-clinical-modules.md](../../docs/specifications/specialty-clinical-modules.md) (§3.5 Odontopediatría y Sinergia, §4 Testing, §5 Corte 4).
- [DESIGN.md](../../DESIGN.md), [DESIGN-RULES.md](../../DESIGN-RULES.md), [laws-of-ux/SKILL.md](../../.agents/laws-of-ux/SKILL.md) y **Modern Web Guidance**.
- [docs/contracts/README.md](../../docs/contracts/README.md) y [contrato Nightingale API v1](../../docs/contracts/api-v1/nightingale-api.md).
- Planes precedentes cerrados: [P-20261211-01-desktop-specialty-foundation](../P-20261211-01-desktop-specialty-foundation/plan.md), [P-20261213-01-pediatrics-module-desktop](../P-20261213-01-pediatrics-module-desktop/plan.md) y [P-20261213-02-dentistry-module-desktop](../P-20261213-02-dentistry-module-desktop/plan.md).

## Architecture Checks (`tasks/README.md` §§94–111)

- **Component owners & public interfaces:**
  - `clinical_records` (`src-tauri/src/components/clinical_records/`): evaluador local AAPD `mg/kg`, protocolos preventivos odontopediátricos, evaluador local de sugerencias de seguimiento e IPC tipado en `src/shared/api/clinical.ts`.
  - `appointments` (`src-tauri/src/components/appointments/`) y `src/features/agenda/`: recepción de borradores editables de cita por estado de navegación/contexto sin acoplar tablas SQLite de `clinical_records` con `appointments`.
  - `sync` (`src-tauri/src/components/sync/`): snapshot/delta/Outbox para protocolos preventivos odontopediátricos.
- **Local SQLite data & offline guarantees:**
  - **100% funcional sin red:** cálculo de tope ponderal AAPD usando el último peso local en SQLite, registro/edición de protocolos preventivos en `sync_outbox` idempotente, y generación de sugerencias editables Clínica $\rightarrow$ Agenda con confirmación manual antes de encolar la cita.
  - Todo cambio de esquema y contrato mantiene recuperación intacta tras reinicio offline.
- **Exclusiones críticas:**
  - Cero reservas automáticas en Agenda; cero copia de contenido clínico hacia `appointment_histories`, búsqueda administrativa o Patient Hub; cero precios en clínica; cero acoplamiento con `vademecum`.
- **UI & Design Governance:**
  - Auditoría obligatoria de cada componente nuevo o editado contra `DESIGN.md` (paleta clara, sin `#fff`/`#ffffff`, escala `>= 12px` de 4 en 4 px, Montserrat + Mulish, Phosphor Icons, `tabular-nums`, sin depender solo del color), `DESIGN-RULES.md`, `.agents/laws-of-ux/SKILL.md` y **Modern Web Guidance**.

## Dependency Order

```text
T01 (Importar contrato oficial Fase 4 + sync::contract_tests)
  ├──► T02 (4A: composición pediatric_dentistry + evaluador local AAPD mg/kg en Rust/IPC/React)
  └──► T03 (4B: migración 0026 + protocolos preventivos odontopediátricos en Rust/SQLite/sync/React)
         └──► C01 (Revisión de contrato, 4A y 4B + auditoría UI/a11y)
                └──► T04 (4C: sugerencias editables Clínica -> Agenda + contexto Agenda -> Clínica)
                       └──► T05 (Escenario 6 + 6 escenarios E2E, matriz offline/permisos, docs y quality gate)
                              └──► C02 (Aceptación final Fase 4 Escritorio y cierre Especialidades)
```

## Task List

### Phase 1: Contrato, Odontopediatría (`4A`) y Protocolos Preventivos (`4B`)
- [x] T01: Importar el paquete oficial de contrato Fase 4 desde `nightingale-api` siguiendo `docs/contracts/README.md` y actualizar `sync::contract_tests`
- [x] T02: Implementar `4A` en Rust, IPC (`build.rs`/`capabilities/default.json`) y React (composición `pediatric_dentistry` en ficha clínica + panel informativo no bloqueante de tope ponderal AAPD `mg/kg` de anestésicos locales con último peso local)
- [x] T03: Implementar `4B` en Rust, SQLite (migración `0026`), `sync` y React (protocolos preventivos odontopediátricos tipados: riesgo de caries, barniz de flúor, sellantes FDI y guía preventiva por edad)

### C01: Revisión de contrato, `4A` (AAPD) y `4B` (Protocolos Preventivos)
- [x] Paridad AAPD `mg/kg`, persistencia offline/Outbox de preventivos y auditoría `DESIGN.md` / Laws of UX / Modern Web Guidance aprobadas por el usuario

### Phase 2: Sinergia Agenda $\leftrightarrow$ Clínica (`4C`) y Cierre Integral
- [x] T04: Implementar `4C` en Rust (`clinical_records` + `appointments` sin acoplamiento SQLite) y React (sugerencias editables Clínica $\rightarrow$ Agenda con confirmación explícita del usuario y contexto inicial Agenda $\rightarrow$ Clínica)
- [x] T05: Ejecutar Escenario 6 y batería completa de los 6 escenarios de «Prueba del Consultorio» (`specialty-clinical-modules.md` §4.4), matriz offline/reinicio/permisos/desactivación, actualizar `docs/technical/components/` y pasar compuerta completa (`pnpm quality`, `pnpm test:ui`, `pnpm build:desktop`, `git diff --check`)

### C02: Revisión final Fase 4 Escritorio y cierre de Especialidades (`Fases 1–4`)
- [x] Evidencia completa de Fase 4 y cierre de la hoja de ruta de módulos por especialidad aprobados por el usuario

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Creación accidental de citas sin confirmación del usuario | High | Exigir paso explícito por el formulario editable de Agenda antes de invocar la creación en `appointments`. |
| Fuga de contenido clínico al navegar desde Clínica hacia Agenda | High | Pasar solo tipo sugerido, fecha tentativa y vínculo de paciente sin copiar notas clínicas ni diagnósticos en `bookingReason` o `appointment_histories`. |
| Cálculo AAPD sin peso reciente en SQLite | Medium | Mostrar advertencia clara de peso ausente/antiguo y degradación explícita si falta permiso de lectura `measurements`. |

## Open Questions

- Ninguna propia del escritorio: depende del cierre de `D41`–`D43` en `nightingale-api/tasks/P-20261214-01-pediatric-dentistry-synergy-api` (`C01`) y de la exportación oficial del contrato en `C03`.

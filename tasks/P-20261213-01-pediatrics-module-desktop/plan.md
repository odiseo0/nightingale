# P-20261213-01-pediatrics-module-desktop: Módulo de Pediatría (2A–2D) en Escritorio (Fase 2)

**Status:** Completed (T01–T07 completadas; C01–C03 aceptados el 2026-12-13)
**Created:** 2026-12-13
**Updated:** 2026-12-13
**Task list:** [todo.md](todo.md)

## Overview

Consumir la exportación oficial de Fase 2 desde [P-20261213-01-pediatrics-module-api](file:///C:/Users/Pedro/Documents/GitHub/nightingale-api/tasks/P-20261213-01-pediatrics-module-api/plan.md) (`nightingale-api`) e implementar el **Módulo de Pediatría completo (`2A–2D`)** en el escritorio (`Rust` / `SQLite` / `React` / `TypeScript`) de acuerdo con [docs/specifications/specialty-clinical-modules.md](../../docs/specifications/specialty-clinical-modules.md) (§3.3, §4, §5), manteniendo la aplicación estrictamente modular por cuenta (`pediatrics` o `pediatric_dentistry` habilitados, y conservación en solo lectura si se desactiva).

**Hard prerequisite:** `nightingale-api/tasks/P-20261213-01-pediatrics-module-api` **`C03` accepted** y exportación oficial del paquete `api-v1` completada.

## Source of Truth

- [AGENTS.md](../../AGENTS.md) y [tasks/README.md](../README.md) (comprobaciones de arquitectura §§94–111).
- [docs/specifications/specialty-clinical-modules.md](../../docs/specifications/specialty-clinical-modules.md) (Fase 0, §3.3 Pediatría, §4 Testing, §5 Corte 2).
- [DESIGN.md](../../DESIGN.md), [DESIGN-RULES.md](../../DESIGN-RULES.md), [laws-of-ux/SKILL.md](../../.agents/laws-of-ux/SKILL.md) y **Modern Web Guidance** (obligatorio en todo cambio de HTML/CSS/React).
- [docs/contracts/README.md](../../docs/contracts/README.md) y [contrato Nightingale API v1](../../docs/contracts/api-v1/nightingale-api.md).
- Plan precedente cerrado: [P-20261211-01-desktop-specialty-foundation](../P-20261211-01-desktop-specialty-foundation/plan.md) (`Completed`).

## Architecture Checks (`tasks/README.md` §§94–111)

- **Component owners & public interfaces:**
  - `clinical_records` (`src-tauri/src/components/clinical_records/`): `who_lms.rs` + `analytics.rs` (velocidad de crecimiento, cruce de $\ge 2$ carriles, rangos FC/FR por edad y PA pediátrica AAP 2017 offline/online), `immunization_rules.rs` (evaluación pura *catch-up* / $28\text{ d}$ vivas / rotavirus), `pediatric_development.rs` (neurodesarrollo 4 esferas + banderas rojas + tamizajes puntuados), e IPC tipado hacia `src/shared/api/clinical.ts`.
  - `clinical_documents` (`src-tauri/src/components/clinical_documents/`): metadatos ponderales opcionales en borradores/emisión de récipes + entregables imprimibles para padres (*signos de alarma* y *guías anticipatorias*), sin importar `vademecum`.
  - `sync` (`src-tauri/src/components/sync/`): snapshot/delta/Outbox para inmunizaciones extendidas, neurodesarrollo y tamizajes.
  - `vademecum` (`src/features/vademecum/`): se mantiene 100% aislado, online-only y de solo lectura.
- **Local SQLite data & offline guarantees:**
  - Migraciones `0020_pediatric_immunizations_extended.sql` y `0021_pediatric_development_and_screenings.sql` almacenan vistas aceptadas e intenciones locales con ámbito `account_id`/`user_id`/`device_id`.
  - Funcionan 100% sin red: captura y evaluación offline de antropometría/velocidad/PA AAP 2017 (`SHA-256` verificado), reglas de inmunización (*CDC CDSi*), neurodesarrollo, tamizajes puntuados y calculadora aritmética ponderal en borradores.
  - Todas las mutaciones usan transacción `IMMEDIATE`, `sync_outbox` idempotente y recuperación sin duplicados al reconectar.
- **UI & Design Governance:**
  - Toda pantalla o componente React/CSS nuevo o modificado (`T02`, `T03`, `T05`, `T06`) debe aplicarse y auditarse explícitamente contra `DESIGN.md` (paleta clara, escala tipográfica de 4 en 4 px sin `11/13/14/15px`, sin `#fff`/`#ffffff`, Phosphor Icons, `tabular-nums`, sin comunicar significado clínico solo por color), `DESIGN-RULES.md`, `.agents/laws-of-ux/SKILL.md` y **Modern Web Guidance**.

## Dependency Order

```text
T01 (Importar contrato oficial Fase 2 + sync::contract_tests)
  ├──► T02 (2A: velocidad, carriles >=2, FC/FR y PA AAP 2017 en Rust + UI)
  └──► T03 (2B: migración 0020, inmunizaciones extendidas + motor CDSi Rust + UI)
         └──► C01 (Revisión 2A y 2B + auditoría UI)
                └──► T04 (2C: migración 0021, neurodesarrollo y tamizajes en Rust + sync)
                       └──► T05 (2C: flujo Niño Sano por edad, 4 esferas y tamizajes en React)
                              └──► C02 (Revisión 2C offline + sync + auditoría UI)
                                     └──► T06 (2D: calculadora ponderal 4 pasos en recetas + entregables padres)
                                            └──► T07 (Prueba del Consultorio, matriz offline/permisos, quality gate y docs)
                                                   └──► C03 (Aceptación final Fase 2 Escritorio)
```

## Task List

### Phase 1: Contrato, Antropometría Avanzada (`2A`) e Inmunizaciones (`2B`)
- [x] T01: Importar el paquete oficial de contrato Fase 2 desde `nightingale-api` siguiendo `docs/contracts/README.md`
- [x] T02: Implementar velocidad de crecimiento, cruce de $\ge 2$ carriles, rangos FC/FR y PA pediátrica AAP 2017 en Rust (`who_lms.rs`/`analytics.rs`) y UI (`ClinicalGrowthPanel.tsx`/`ClinicalPediatricVitalsPanel.tsx`)
- [x] T03: Añadir migración `0020`, campos extendidos de inmunizaciones (`sync` + IPC), evaluador offline `CDC CDSi` en Rust y UI en `ClinicalBackgroundSection.tsx` / `ClinicalImmunizationSchedulePanel.tsx`

### C01: Revisión de contrato, `2A` (velocidad/PA) y `2B` (inmunizaciones/CDSi)
- [x] Paridad offline/oráculo, aislamiento modular por cuenta y auditoría `DESIGN.md` / Laws of UX / Modern Web Guidance aprobadas por el usuario *(Aceptado el 2026-12-13.)*

### Phase 2: Neurodesarrollo y Tamizajes (`2C`)
- [x] T04: Añadir migración `0021_pediatric_development_and_screenings.sql`, dominio Rust, DAOs, Outbox y proyecciones `sync` para neurodesarrollo (4 esferas + banderas rojas) y tamizajes puntuados
- [x] T05: Implementar flujo contextual Niño Sano por edad, evaluación de 4 esferas y tamizajes puntuados (`M-CHAT-R/F`, `ASQ-3`, `PHQ-9A`, `EPDS`, neonatales/sensoriales) en React

### C02: Revisión de `2C` (Neurodesarrollo, banderas rojas y tamizajes)
- [x] Persistencia offline/Outbox, permisos por sección y auditoría UI/accesibilidad aprobadas por el usuario *(Aceptado el 2026-12-13.)*

### Phase 3: Dosificación Ponderal (`2D`), Entregables y Verificación Integral
- [x] T06: Implementar calculadora aritmética ponderal editable de 4 pasos (`mg/kg` $\rightarrow$ `ml`, techo adulto, redondeo `0.5 ml`, frascos, alertas por edad — sin vínculo automático a Vademecum), diseño fijo/condicional en `clinical_documents` y entregables imprimibles para padres
- [x] T07: Ejecutar matriz offline/reinicio/conflicto/permisos, 3 escenarios cronometrados «Prueba del Consultorio», actualizar `docs/technical/components/` y pasar compuerta completa (`pnpm quality`, `tests/ui/*.test.mjs`, `pnpm build:desktop`, `git diff --check`)

### C03: Revisión final Fase 2 Escritorio
- [x] Evidencia completa de Fase 2 aceptada por el usuario antes de iniciar Fase 3 (Odontología) *(Aceptado el 2026-12-13.)*

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Divergencia entre cálculo offline Rust (AAP 2017 / CDSi) y oráculo API | High | Usar exactamente las tablas verificadas SHA-256 exportadas/referenciadas y probar paridad ($\le 0.0001$) en pruebas Rust. |
| Fatiga de alertas o bloqueo del flujo clínico ante señales informativas | Medium | Toda señal (`>=2` carriles, regresión, intervalo vacunal) se muestra como aviso descriptivo no bloqueante siguiendo `DESIGN.md`. |
| Uso accidental de `vademecum` como auto-llenado de dosis | High | Mantener `src/features/vademecum/` aislado sin estado compartido ni callbacks hacia el calculador de `clinical_documents`. |
| Regresiones de diseño o accesibilidad en formularios/tablas pediátricas | Medium | Auditar cada componente React/CSS contra `DESIGN.md`, `DESIGN-RULES.md`, Laws of UX y Modern Web Guidance antes de cada checkpoint. |

## Open Questions

- Ninguna propia del escritorio: depende del cierre de `SC-O02`–`SC-O05` en `nightingale-api/tasks/P-20261213-01-pediatrics-module-api` (`C01`) y de la exportación oficial del contrato en `C03`.

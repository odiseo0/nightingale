# P-20261213-02-dentistry-module-desktop: Módulo de Odontología (3A–3D) en Escritorio (Fase 3)

**Status:** Completed
**Created:** 2026-12-13
**Updated:** 2026-12-14
**Task list:** [todo.md](todo.md)

## Overview

Consumir la exportación oficial de Fase 3 desde [P-20261213-02-dentistry-module-api](file:///C:/Users/Pedro/Documents/GitHub/nightingale-api/tasks/P-20261213-02-dentistry-module-api/plan.md) (`nightingale-api`) e implementar el **Módulo de Odontología completo (`3A–3D`)** en el escritorio (`Rust` / `SQLite` / `React` / `TypeScript`) de acuerdo con [docs/specifications/specialty-clinical-modules.md](../../docs/specifications/specialty-clinical-modules.md) (§3.4, §4 y §5 Corte 3), manteniendo la aplicación estrictamente modular por cuenta (`dentistry` o `pediatric_dentistry` habilitados, y conservación histórica en solo lectura si se desactiva).

**Hard prerequisite:** `nightingale-api/tasks/P-20261213-02-dentistry-module-api` **`C03` accepted** y exportación oficial del paquete `api-v1` completada.

## Source of Truth

- [AGENTS.md](../../AGENTS.md) y [tasks/README.md](../README.md) (comprobaciones de arquitectura §§94–111).
- [docs/specifications/specialty-clinical-modules.md](../../docs/specifications/specialty-clinical-modules.md) (Fase 0, §3.4 Odontología, §4 Testing, §5 Corte 3).
- [DESIGN.md](../../DESIGN.md), [DESIGN-RULES.md](../../DESIGN-RULES.md), [laws-of-ux/SKILL.md](../../.agents/laws-of-ux/SKILL.md) y **Modern Web Guidance** (obligatorio en todo cambio de HTML/CSS/React).
- [docs/contracts/README.md](../../docs/contracts/README.md) y [contrato Nightingale API v1](../../docs/contracts/api-v1/nightingale-api.md).
- Planes precedentes cerrados: [P-20261211-01-desktop-specialty-foundation](../P-20261211-01-desktop-specialty-foundation/plan.md) (`Completed`) y [P-20261213-01-pediatrics-module-desktop](../P-20261213-01-pediatrics-module-desktop/plan.md) (`Completed`).

## Architecture Checks (`tasks/README.md` §§94–111)

- **Component owners & public interfaces:**
  - `clinical_records` (`src-tauri/src/components/clinical_records/`): odontograma en 3 capas (`preexisting` inmutable + `active_finding` + `performed_treatment`) y dentición mixta simultánea; periodontograma de 6 puntos con cálculo local `NIC`/`BOP`; 5 fases biológicas + `Plan A/B/C` + provisionales sobre `care_plans`; evolución técnica por sesión y laboratorio dental; imagenología tipada sobre `diagnostic_results`; evaluador local de cruce sistémico dental e IPC tipado hacia `src/shared/api/clinical.ts`.
  - `clinical_documents` (`src-tauri/src/components/clinical_documents/`): consentimientos informados (`document_type="informed_consent"`, prefijo `CON`, piezas FDI y riesgos específicos) con PDF privado para firma manuscrita.
  - `sync` (`src-tauri/src/components/sync/`): snapshot/delta/Outbox para odontograma extendido, periodontograma, `care_plans`, sesión técnica, laboratorio dental, imagenología tipada y consentimientos `CON`.
- **Local SQLite data, offline guarantees & online-only exceptions:**
  - Nuevas migraciones SQLite locales almacenan vistas aceptadas e intenciones locales con ámbito `account_id`/`user_id`/`device_id`.
  - **Funciona 100% sin red:** captura rápida por teclado de odontograma en 3 capas y dentición mixta, captura por teclado con avance automático en periodontograma de 6 puntos (cálculo offline de `NIC` y `% BOP`), planes en 5 fases con `Plan A/B/C`, alerta de provisionales vencidos, nota técnica por sesión, órdenes a laboratorio dental y evaluación local del cruce sistémico usando alergias/condiciones ya descargadas.
  - **Excepción online obligatoria:** subida/descarga de bytes binarios de imagenología dental (`diagnostic_results` S3 privado con verificación SHA-256) y emisión oficial/descarga de PDF de consentimientos informados `CON` en `clinical_documents`.
  - Toda mutación local usa transacción `IMMEDIATE`, `sync_outbox` idempotente y recuperación sin duplicados tras reinicio o caída.
- **Exclusiones críticas:**
  - Jamás mezclar precios, presupuestos o cobros dentro de `Plan A/B/C` o del módulo dental (`billing` permanece fuera del alcance clínico).
  - Jamás copiar notas técnicas dentales ni alertas sistémicas a `appointment_histories`, búsqueda administrativa, WhatsApp o Patient Hub público.
- **UI & Design Governance:**
  - Toda pantalla o componente React/CSS nuevo o modificado (`T02`, `T03`, `T04`, `T05`, `T06`) debe auditarse explícitamente contra `DESIGN.md` (paleta clara, escala tipográfica de 4 en 4 px sin `11/13/14/15px`, sin `#fff`/`#ffffff`, Phosphor Icons, `tabular-nums`, sin comunicar significado clínico solo por color), `DESIGN-RULES.md`, `.agents/laws-of-ux/SKILL.md` y **Modern Web Guidance**, garantizando flujo 100% operable por teclado en odontograma y periodontograma.

## Dependency Order

```text
T01 (Importar contrato oficial Fase 3 + sync::contract_tests)
  ├──► T02 (3A: odontograma 3 capas, preexisting inmutable, dentición mixta en Rust/SQLite/sync/UI)
  └──► T03 (3B: periodontograma 6 puntos con cálculo NIC/BOP y avance por teclado en Rust/SQLite/sync/UI)
         └──► C01 (Revisión de contrato, 3A y 3B + auditoría UI/teclado)
                └──► T04 (3C: 5 fases biológicas, Plan A/B/C sin finanzas y provisionales en Rust/SQLite/sync/UI)
                       └──► T05 (3D parte 1: evolución técnica por sesión y laboratorio dental en Rust/SQLite/sync/UI)
                              └──► C02 (Revisión 3C y 3D sesión/laboratorio + auditoría UI/offline)
                                     └──► T06 (3D parte 2: imagenología tipada, consentimientos CON y cruce sistémico local)
                                            └──► T07 (Escenarios 4 y 5, matriz offline/permisos, teclado/a11y, docs y quality gate)
                                                   └──► C03 (Aceptación final Fase 3 Escritorio)
```

## Task List

### Phase 1: Contrato, Odontograma 3 Capas (`3A`) y Periodontograma 6 Puntos (`3B`)
- [x] T01: Importar el paquete oficial de contrato Fase 3 desde `nightingale-api` siguiendo `docs/contracts/README.md` y actualizar `sync::contract_tests`
- [x] T02: Implementar `3A` en Rust, SQLite, `sync` y React (`ClinicalDentalSection.tsx` con odontograma de 3 capas, `preexisting` inmutable, dentición mixta simultánea y atajos de teclado)
- [x] T03: Implementar `3B` en Rust, SQLite, `sync` y React (periodontograma de 6 puntos con cálculo offline `NIC = sondaje + recesión`, `% BOP`, avance automático por teclado y comparativa longitudinal)

### C01: Revisión de contrato, `3A` (Odontograma) y `3B` (Periodontograma)
- [x] Paridad `NIC`/`BOP`, inmutabilidad `preexisting`, ergonomía de teclado y auditoría `DESIGN.md` / Laws of UX / Modern Web Guidance aprobadas por el usuario *(Aceptado por el usuario el 2026-12-14).*

### Phase 2: Fases Biológicas (`3C`) y Evolución Técnica / Laboratorio (`3D` Parte 1)
- [x] T04: Implementar `3C` en Rust, SQLite, `sync` y React (`care_plans` en 5 fases biológicas, `Plan A/B/C` elegida vs. descartadas sin finanzas y alertas de provisionales vencidos)
- [x] T05: Implementar `3D` parte 1 en Rust, SQLite, `sync` y React (nota técnica por sesión dental por rama y control de laboratorio dental externo con etapas)

### C02: Revisión de `3C` y `3D` Parte 1 (Offline, Sync y Auditoría UI)
- [x] Persistencia offline/Outbox, separación estricta sin finanzas y auditoría UI/accesibilidad aprobadas por el usuario (2026-12-14)

### Phase 3: Imagenología, Consentimientos `CON`, Cruce Sistémico (`3D` Parte 2) y Verificación Integral
- [x] T06: Implementar `3D` parte 2 en Rust, SQLite y React (imagenología dental tipada por pieza FDI, consentimientos informados `CON` en `clinical_documents` y banner informativo no bloqueante de cruce sistémico local)
- [x] T07: Ejecutar Escenarios 4 y 5 de «Prueba del Consultorio» (`specialty-clinical-modules.md` §4.4), matriz offline/reinicio/permisos/desactivación, pruebas de teclado/a11y, actualizar `docs/technical/components/` y pasar compuerta completa (`pnpm quality`, `tests/ui/*.test.mjs`, `pnpm build:desktop`, `git diff --check`)

### C03: Revisión final Fase 3 Escritorio
- [x] Evidencia completa de Fase 3 aceptada por el usuario antes de iniciar Fase 4 (Odontopediatría y Sinergia Agenda $\leftrightarrow$ Clínica) (2026-12-14)

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Captura lenta de 192 sitios en periodontograma (32 dientes × 6 puntos) | High | Diseñar entrada numérica continua con avance automático por teclado (`Tab`/dígito), `tabular-nums` y prueba cronometrada en `T07`. |
| Ediciones locales sobre capa `preexisting` inmutable | High | Impedir edición en UI y validar en Rust/SQLite igual que en API, permitiendo solo anulación `entered-in-error`. |
| Mezcla de importes/presupuestos en `Plan A/B/C` | High | Mantener los modelos Rust/TS estrictamente clínicos sin campos monetarios (`billing` fuera de alcance). |
| Falsos negativos offline en cruce sistémico dental | Medium | Evaluar localmente sobre alergias, condiciones y medicación declarada en SQLite mostrando aviso claro si faltan datos por sincronizar. |

## Open Questions

- Ninguna propia del escritorio: depende del cierre de `D37`–`D40` en `nightingale-api/tasks/P-20261213-02-dentistry-module-api` (`C01`) y de la exportación oficial del contrato en `C03`.

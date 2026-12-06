# Evidence T34 · Acceso y contexto pediátrico

## Cambios realizados

- `src/features/clinical/pediatric-helpers.ts`: cálculo de elegibilidad del primer control (`ageDaysOn`, `isInfantEligibleForFirstPediatricVisit`), detección de controles pediátricos previos (`findPediatricEncounters`) para mantener la continuidad tras cumplir 1 año, y acceso directo a Plantillas clínicas.
- `src/features/clinical/record-helpers.ts`, `ClinicalOverviewPanel.tsx` y `ClinicalRecordPage.tsx`: sección `"pediatric"` (`Pediatría`) bajo permiso `encounters`, tarjeta de acceso rápido en el resumen clínico y entrada contextual en navegación.
- `src/features/clinical/ClinicalPediatricSection.tsx`: contexto pediátrico (edad en días/meses/años, acompañante del último control, enlaces a condiciones y alergias activas bajo sus permisos y tarjetas de último/próximo control y vacunas).

## Verificación

- `node --test tests/ui/*.test.mjs`: 151/151 pasaron (incluyendo `tests/ui/clinical-pediatrics.test.mjs`).
- `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked`: 500/500 lib + 5/5 `core_persistence` + 1/1 doc-test pasaron.
- `pnpm build` y `git diff --check`: exitosos.

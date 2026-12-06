# Evidence T36 · Cuatro vistas de crecimiento en línea

## Cambios realizados

- `src/shared/api/clinical.ts`: tipos de contrato `GrowthIndicator` (`weight_for_age`, `length_height_for_age`, `weight_for_length`, `bmi_for_age`), `GrowthPoint`, `GrowthResponse` y cliente tipado `getGrowth`.
- `src/features/clinical/pediatric-helpers.ts`: `GROWTH_INDICATORS` y `buildGrowthChartGeometry` (proyección SVG directa de puntos devueltos por API sin fabricar percentiles ni curvas OMS locales).
- `src/features/clinical/ClinicalGrowthPanel.tsx` y `src/App.css`: pestañas para los cuatro indicadores, gráfica SVG, leyenda de `referenceVersion`, tabla accesible con `zScore`/`limitExplanation`, enlace a la toma origen en `Mediciones` y manejo claro de fecha de nacimiento ausente, sin conexión o error remoto.

## Verificación

- `node --test tests/ui/*.test.mjs`: 151/151 pasaron.
- `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked`: 500/500 lib + 5/5 `core_persistence` pasaron.
- `pnpm build`: compilación exitosa (0 errores).

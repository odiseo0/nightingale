# Evidence T38–T39 · Servicios, ofertas, horarios y bloqueos

## Cambios realizados y verificados

- `src/features/services/ServicesPage.tsx` (T38) y `src/features/scheduling/ScheduleSettingsPage.tsx` (T39): conectados a comandos nativos de catálogo/ofertas (`services_*`) y reglas, excepciones y bloqueos (`scheduling_*`) en la zona horaria de la consulta.
- `src/features/settings/SettingsLayout.tsx`: enlaces directos `/configuracion/servicios` y `/configuracion/horarios`.

## Verificación

- `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked`: todos los tests de `services` y `scheduling` pasaron dentro de los 500/500 unit tests.
- `pnpm build` y `node --test tests/ui/*.test.mjs` (151/151): exitosos.

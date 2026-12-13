# Evidence T45 · Empaquetado de escritorio y cierre del mapeo

## Comprobaciones ejecutadas

- `pnpm build`: compilación `tsc && vite build` exitosa (`0` errores, `dist/assets/index-FmCRW-QA.js`, `dist/assets/index-C1xUvQPS.css`).
- `pnpm build:desktop` (`tauri build --debug --no-bundle`): compilación nativa exitosa, binario generado en `target/debug/nightingale.exe`.
- `node --test tests/ui/*.test.mjs`: **151/151** pruebas pasaron.
- `git diff --check`: código de salida **0**.

## Estado de dependencias de contrato y alcance abierto

- **T40 (Comunicaciones)**: la vista previa administrativa y la política `noShowGraceMinutes` funcionan con datos reales; la persistencia compartida de preferencias de recordatorio y enlace automático permanece pendiente de extensión en el contrato compartido de Nightingale API (`c01-contract-differences.md`).
- **T41 / T42 (Equipo y Dispositivos)**: la administración de permisos clínicos por sección (`setMemberClinicalPermissions`), comprobación de estado (`syncNow`) y cierre de sesión local (`logout`) funcionan con comandos reales; la gestión de invitaciones y la revocación remota de otros dispositivos permanecen acotadas a futuros comandos de identidad.
- **Plataformas**: compilación y pruebas verificadas en **Windows**; macOS y Linux quedan pendientes de ejecución en sus respectivos entornos.

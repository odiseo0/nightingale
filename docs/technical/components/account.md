# Cuenta

Responsabilidad: vista aceptada de la cuenta seleccionada, preferencias de este
dispositivo y cambios administrativos con conexión. También administra los permisos clínicos de miembros mediante la operación online contratada; no posee credenciales.

Datos: `account_view` y `account_preferences`, migraciones `0005_account`, `0015_account_communications_policy`, `0018_account_specialty_modules` y `0032_account_onboarding_preference`.
Cada fila tiene ámbito de cuenta, usuario y dispositivo. Solo el proyector escribe
la vista; las preferencias se guardan sin Outbox y no sustituyen la política central.
`enabled_specialty_modules` persiste los módulos clínicos habilitados por cuenta (`pediatrics`, `neonatology`, `adolescent_medicine`, `dentistry`, `orthodontics`, `endodontics`, `pediatric_dentistry`) mediante la operación online `UpdateAccountSpecialtyModules` (`account_update_specialty_modules` con `expectedVersion`). Desactivar un módulo oculta la captura activa en `ClinicalRecordPage.tsx` y mantiene legibles los registros históricos existentes.

API de C01: get_account_view, get_preferences, set_preference,
update_account_details, update_account_policy y set_account_status.
El puerto público AccountViewQuery devuelve solo la vista y política aceptadas.

`SetMemberClinicalPermissions` exige propietario, versión de membresía y UUID del usuario como `entityKey`. Refresca acceso, no usa Outbox y sincroniza después de aceptar. La lectura remota usa `GET /members/{user_id}/clinical-permissions`.

La implementación actual envía ocho secciones. El `ClinicalPermissionsPayload` del corte 2026-11-22 conserva doce campos con default remoto `read_write` para compatibilidad; el objetivo deberá cubrir las cuatro secciones nuevas sin inventar `clinicalAnalytics`. El cambio de permisos sigue siendo online, incrementa membresía/época, invalida capturas/cursores y exige captura nueva. La actualización de modelos queda pendiente del plan de consumo; no se modificó código. Las cuatro consultas de vademecum no cambian permisos ni pasan por Outbox: son lecturas online con cuenta, pertenencia y dispositivo activos.

Los cambios administrativos exigen propietario y acceso activo, refrescan `/access`
y envían una operación en memoria. La cuenta solo cambia al proyectar el estado
aceptado. Un reintento de transporte conserva ID y contenido; una repetición manual
tras un resultado desconocido crea otra operación y exige revisar el estado remoto.

Comandos IPC: account_get_view, account_get_preferences, account_set_preference,
account_update_details, account_update_policy y account_set_status. Cada uno tiene
permiso Tauri explícito. React usa solo src/shared/api/account.ts. El panel está en
src/features/settings y se monta desde la ruta `/desarrollo` del router (`src/app/`),
definido en `src/App.tsx`.

Preferencias: `theme` (`system`/`light`/`dark`), `servicesShowInactive` (`boolean`), `hourFormat` (`"24"`/`"12"`) y `onboardingState` (`{ schemaVersion: 1, welcomeStatus, bannerDismissed, tours }`), con lista cerrada de claves y valores. El componente guarda estas opciones de dispositivo en `account_preferences` sin escribir en `sync_outbox`; no impone política clínica ni cambia permisos. Las listas de zonas y países tienen origen, versión y hash en [datos de referencia](../reference-data.md).

Errores: códigos estables y mensajes seguros; sin SQL, tokens ni estado de transporte.
El envío conserva el ID durante dos intentos. duplicate usa su resultado original;
conflict/rejected permanecen visibles. Solo accepted dispara sync_now; si falla la
descarga, se mantiene accepted con refreshStatus=failed. Se comparte la puerta de
identity para evitar cambio de sesión durante el refresco de acceso y el envío.

DesktopProjector compone AccountProjector y ServicesProjector con la misma
transacción. identity/desktop.rs lo usa en el ciclo normal y al despertar por SSE.
El proyector solo escribe vistas; los cambios online-only no pasan por el Outbox.
La integración HTTP sintética reconstruye la cuenta mediante una captura nueva.
No se acredita API/OIDC real ni revisión manual del usuario.
El usuario decidió mantener los DTO sin expectedAccountId: la sesión Rust
al ejecutar fija el destino; un formulario previo no tiene una guardia atómica que
lo vincule con la cuenta que mostraba.

Pruebas: `cargo test --workspace --locked tests::components::account` (HTTP loopback para
los tres casos online, sin escritura local),
`cargo test --workspace --locked catalog_integration_tests`, pruebas del runner,
`pnpm quality` y `pnpm build:desktop`.
El contrato aprobado está en
[plan.md](../../../tasks/P-20261102-01-account-services-catalog/plan.md).

Fuentes: [transacciones rusqlite 0.40.2](https://docs.rs/rusqlite/0.40.2/rusqlite/struct.Transaction.html),
[UPSERT SQLite](https://www.sqlite.org/lang_upsert.html),
[comandos Tauri 2](https://v2.tauri.app/develop/calling-rust/#async-commands),
[permisos por comando](https://v2.tauri.app/security/permissions/#app-manifest),
[invoke JS](https://v2.tauri.app/reference/javascript/api/namespacecore/#invoke),
[cleanup de efectos React 19.3](https://react.dev/reference/react/useEffect#fetching-data-with-effects).
Versiones fijadas: Tauri/API JS 2.12.4, React 19.3.1, Serde 1.0.229 y
rusqlite 0.40.2 (SQLite incluida 3.53.2). No se añaden dependencias.

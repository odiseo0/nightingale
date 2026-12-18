# Identidad y acceso

Propietario de la autenticación nativa (credenciales y reto MFA TOTP contra `nightingale-api` respaldada por Authentik), la identidad seleccionada y el último acceso válido por cuenta/usuario/dispositivo. `IdentityAPI` consume `/v1/auth/login` y `/v1/auth/login/mfa`, `DeviceCredentials::save_issued` guarda la credencial opaca de instalación antes de validar `/v1/me` y `AccountActivation` activa la instalación sobre la credencial ya emitida. `repository.rs` posee `identity_context` e `identity_account_access`. Los tokens y contraseñas nunca entran a SQLite, Debug ni logs; las contraseñas nunca se persisten.

`desktop.rs` compone los comandos `identity_login_with_credentials`, `identity_complete_mfa`, cuentas, activación y logout con el coordinador. El perfil de la ventana es `desktop`; los tests usan perfiles propios. Logout cancela y espera el supervisor antes de retirar credenciales locales (incluidas entradas OIDC heredadas). No revoca el dispositivo remoto.

Offline: `cached_access` y `selected_access` permiten leer la última autorización tras reiniciar sin red. Un caso local debe usar `AccountAccess::allows_offline` y conservar el actor/época de la intención. No concede permisos por fecha local ni permite cambios administrativos offline. API vuelve a decidir al aceptar.

La implementación actual conserva los doce niveles de `ClinicalPermissions`, `ClinicalDocumentPermissions` e `InventoryPermissions` publicados en el contrato v1. La migración `0011_identity_clinical_access` deja instalaciones anteriores con alcance `NULL`: no leen ni escriben clínica hasta recibir una respuesta completa válida. `clinical_level` devuelve `none` en ausencia y no inventa defaults remotos. El vademecum no añade permiso clínico: exige usuario, pertenencia, cuenta y dispositivo activos para sus consultas online.

Puertos y adaptadores: `AccessStore` tiene implementación SQLite; `IdentityAPI` adapta los endpoints de identidad sobre `APITransport`; `SecretStore` (`NativeSecretStore`) protege las credenciales del dispositivo. No publica eventos de dominio propios. Los comandos IPC exponen solo resultado de autenticación (cuentas o reto MFA sin contraseña), identidad seleccionada, acceso y metadatos de sincronización.

Pruebas: `cargo test --workspace --locked tests::components::identity` (`activation_tests` y `native_login_tests`). Las pruebas contra API+Authentik vivos están ignoradas y documentadas en la [guía de desarrollo](../../operations/development.md). El [ADR aprobado](../../decisions/desktop-core-engine.md) fija estos límites.

# Identidad y acceso

Propietario de OIDC/PKCE, identidad seleccionada y último acceso válido por cuenta/usuario/dispositivo. `oidc.rs` valida el acceso del navegador externo; `AccountActivation` consulta API y activa la instalación. `repository.rs` posee `identity_context` e `identity_account_access`. Los tokens pertenecen al almacén seguro, nunca a SQLite.

`desktop.rs` compone los comandos de acceso/cancelación, cuentas, activación y logout con el coordinador. El perfil de la ventana es `desktop`; los tests usan perfiles propios. Logout cancela y espera el supervisor antes de retirar credenciales. No revoca el dispositivo remoto.

Offline: `cached_access` y `selected_access` permiten leer la última autorización. Un caso local debe usar `AccountAccess::allows_offline` y conservar el actor/época de la intención. No concede permisos por fecha local ni permite cambios administrativos offline. API vuelve a decidir al aceptar.

La implementación actual de `ClinicalPermissions` conserva ocho niveles por sección. La migración `0011_identity_clinical_access` deja instalaciones anteriores con alcance `NULL`: no leen ni escriben clínica hasta recibir una respuesta completa válida. `clinical_level` devuelve `none` en ausencia, pero no inventa defaults remotos.

El bundle del 2026-11-22 conserva los doce campos publicados desde el 2026-11-18: `declaredMedications`, `carePlans`, `diagnosticReports` y `specialtyTemplates` amplían los ocho actuales. Esos campos tienen default remoto `read_write` al omitirlos en payloads compatibles, pero Rust no los aplicará localmente: deberá consumir una respuesta efectiva completa y actualizar modelo, persistencia y pruebas en un plan aprobado. La migración y el alcance actual no cambiaron. No existe `clinicalAnalytics`; las consultas de series y crecimiento usan `measurements`. El vademecum no añade permiso clínico: exige usuario, pertenencia, cuenta y dispositivo activos para sus consultas online.

Puertos y adaptadores: `AccessStore` tiene implementación SQLite; `IdentityAPI`, `OidcProvider` y `SystemBrowser` adaptan API, OIDC y navegador; `SecretStore` protege las credenciales. No publica eventos de dominio propios. Los comandos IPC exponen solo identidad seleccionada, cuentas, acceso y metadatos de sincronización.

Pruebas: `cargo test --workspace --locked tests::components::identity`. Las pruebas de navegador/API reales están ignoradas y documentadas en la [guía de desarrollo](../../operations/development.md). El [ADR aprobado](../../decisions/desktop-core-engine.md) fija estos límites.

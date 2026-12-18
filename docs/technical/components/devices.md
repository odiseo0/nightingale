# Dispositivos

Propietario de `device_installation` y de la credencial opaca de instalación en el almacén seguro del SO. En el flujo nativo, `POST /v1/auth/login` y `POST /v1/auth/login/mfa` emiten la credencial de un solo uso y `DeviceCredentials::save_issued` la persiste bajo el guardia `ACTIVATING` (escribiendo primero el secreto `APIDevice` y después `CredentialState::Issued`, retirando el secreto previo si cambió el `device_id`) antes de intentar `GET /v1/me`. `DeviceCredentials::ensure` se conserva para el endpoint `/v1/auth/device-tokens` del contrato v1 y exige recuperación explícita (`RecoveryRequired`) si se pierde la respuesta de emisión.

La clave segura distingue entorno, perfil, identidad `(issuer, subject)`, clase de secreto y dispositivo. `forget` es una salida local explícita; no revoca en API ni cambia el alcance de operaciones guardadas con otro dispositivo. El registro de cuenta usa `RegisterAccountDevice` a través de `AccountActivation`.

La API pública es `DeviceCredentials::{ensure,save_issued,load_for_activation,load,forget}` y el resultado `DeviceCredential` para composición Rust. Usa los puertos `SecretStore` y `APITransport`, con adaptadores del almacén del SO e `IdentityAPI`; no publica eventos de dominio propios.

No añadas tokens ni contraseñas a DTO, Debug, SQLite, fixtures reales o logs. Pruebas de activación y login nativo: `cargo test --workspace --locked tests::components::identity`. Almacenes nativos: [desarrollo](../../operations/development.md); macOS/Linux todavía necesitan prueba real.

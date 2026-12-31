use super::{
    api::{
        AccountSummary, ActivityStatus, CreatePracticeRequest, IdentityAPI,
        InvitationAcceptanceResult, InvitationSummary, NativeLoginAuthenticated,
        NativeLoginOutcome, NativeLoginRequest, NativeMfaRequest, NativeRegisterRequest,
        has_control_chars, is_valid_registration_email, is_valid_registration_username,
    },
    application::{AccountActivation, ActivationFailure},
    domain::{AccessRole, AccessStatus, IdentityContext},
    repository::{AccessStore, SqliteAccessStore},
};
use crate::{
    components::{
        devices::activation::{CredentialFailure, DeviceCredential, DeviceCredentials},
        projector::DesktopProjector,
        sync::{
            coordinator::{
                CycleOutcome, CycleReport, CycleTrigger, SyncCoordinator, SyncEngine, SyncStatus,
            },
            events::{StreamOutcome, reconnect_delay},
        },
    },
    platform::{
        config::APIConfig,
        http::{APICode, APIFailure, APITransport},
        secrets::{CredentialKey, CredentialKind, NativeSecretStore, Secret, SecretStore},
    },
    shared_kernel::{
        NightingaleError, Result, SystemClock, UuidV7Generator,
        id::{AccountId, DeviceId, IdGenerator, InvitationId, OperationId, UserId},
    },
};
use rusqlite::Connection;
use serde::Serialize;
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use tauri::{AppHandle, Emitter, Manager};

const PROFILE: &str = "desktop";
const SYNC_UPDATED_EVENT: &str = "nightingale:sync-updated";
const OUTBOX_CHANGED_EVENT: &str = "nightingale:outbox-changed";
const ACCOUNT_CHANGED_EVENT: &str = "nightingale:account-changed";
const OUTBOX_DEBOUNCE_MS: u64 = 400;
const OUTBOX_MAX_WAIT_MS: u64 = 800;

pub(crate) struct PendingMfa {
    pub(crate) challenge_id: String,
}

type Stop = Arc<(Mutex<bool>, Condvar)>;

struct Watch {
    stop: Stop,
    task: Option<tauri::async_runtime::JoinHandle<()>>,
    outbox_task: Option<tauri::async_runtime::JoinHandle<()>>,
}

impl Drop for Watch {
    fn drop(&mut self) {
        if let Ok(mut stopped) = self.stop.0.lock() {
            *stopped = true;
            self.stop.1.notify_all();
        }

        if let Some(task) = &self.task {
            task.abort();
        }
        if let Some(task) = &self.outbox_task {
            task.abort();
        }
    }
}

#[derive(Default)]
pub struct DesktopSession {
    pub(crate) gate: tauri::async_runtime::RwLock<()>,
    pending_mfa: Mutex<Option<PendingMfa>>,
    pending_identity: Mutex<Option<(String, String)>>,
    watch: Mutex<Option<Watch>>,
    outbox_notify: Arc<tokio::sync::Notify>,
    outbox_event_notify: Arc<tokio::sync::Notify>,
    blob_drain_gate: tokio::sync::Mutex<()>,
    last: Mutex<Option<CycleReport>>,
    last_success: Mutex<Option<(crate::shared_kernel::id::OperationContext, u64)>>,
    http_pool: Mutex<Option<(String, Arc<APITransport>)>>,
}

/// Hooks `sync_outbox` commits to wake both the dedicated sync wakeup task and
/// a lock-free async event emitter (never invoking `app.emit` under the DB mutex).
pub fn install_outbox_listener(app: AppHandle) {
    let session = app.state::<DesktopSession>();
    let notify = session.outbox_notify.clone();
    let event_notify = session.outbox_event_notify.clone();
    let emitter_notify = event_notify.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            emitter_notify.notified().await;
            let _ = app.emit(OUTBOX_CHANGED_EVENT, ());
        }
    });
    crate::components::sync::adapters::outbound::set_outbox_listener(Some(Arc::new(move || {
        notify.notify_one();
        event_notify.notify_one();
    })));
}

impl DesktopSession {
    pub fn notify_outbox_changed(&self) {
        self.outbox_notify.notify_one();
        self.outbox_event_notify.notify_one();
    }

    fn transport(&self, config: &APIConfig) -> Result<Arc<APITransport>> {
        let key = config.base_url().as_str().to_owned();
        let mut pool = self.http_pool.lock().map_err(|_| locked())?;
        if let Some((cached_key, cached)) = pool.as_ref()
            && cached_key == &key
        {
            return Ok(cached.clone());
        }
        let client = Arc::new(APITransport::new(APIConfig::parse(&key)?).map_err(failed)?);
        *pool = Some((key, client.clone()));
        Ok(client)
    }
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum LoginCommandResult {
    #[serde(rename_all = "camelCase")]
    Authenticated {
        display_name: String,
        accounts: Vec<AccountSummary>,
    },
    #[serde(rename_all = "camelCase")]
    MfaRequired {
        methods: Vec<String>,
        expires_at: String,
    },
}

struct CachedCredential {
    base_url: String,
    issuer: String,
    subject: String,
    device_id: DeviceId,
    user_id: UserId,
    token: Secret,
}

static CREDENTIAL_CACHE: OnceLock<Mutex<Option<CachedCredential>>> = OnceLock::new();

fn credential_cache() -> &'static Mutex<Option<CachedCredential>> {
    CREDENTIAL_CACHE.get_or_init(|| Mutex::new(None))
}

pub(crate) fn invalidate_credential_cache() {
    if let Ok(mut guard) = credential_cache().lock() {
        *guard = None;
    }
}

fn cache_credential(
    base_url: &str,
    issuer: &str,
    subject: &str,
    value: &DeviceCredential,
) -> Result<()> {
    let token = Secret::new(value.token.expose().to_owned())?;

    if let Ok(mut guard) = credential_cache().lock() {
        *guard = Some(CachedCredential {
            base_url: base_url.to_owned(),
            issuer: issuer.to_owned(),
            subject: subject.to_owned(),
            device_id: value.device_id.clone(),
            user_id: value.user_id.clone(),
            token,
        });
    }

    Ok(())
}

fn cached_credential(
    base_url: &str,
    issuer: &str,
    subject: &str,
    user_id: &UserId,
) -> Result<Option<DeviceCredential>> {
    let Ok(guard) = credential_cache().lock() else {
        return Ok(None);
    };
    let Some(entry) = guard.as_ref() else {
        return Ok(None);
    };

    if entry.base_url == base_url
        && entry.issuer == issuer
        && entry.subject == subject
        && entry.user_id == *user_id
    {
        return Ok(Some(DeviceCredential::from_cached(
            entry.device_id.clone(),
            entry.user_id.clone(),
            Secret::new(entry.token.expose().to_owned())?,
        )));
    }

    Ok(None)
}

fn failed(_: impl std::fmt::Debug) -> NightingaleError {
    NightingaleError::temporary("acción no disponible; revise configuración, acceso o conexión")
}

fn locked() -> NightingaleError {
    NightingaleError::internal("estado local no disponible")
}

#[derive(Clone, Copy)]
enum AuthFailureKind {
    Login,
    Mfa,
    Register,
}

fn map_auth_failure(error: &APIFailure, kind: AuthFailureKind) -> NightingaleError {
    if error.status == Some(401) || error.code == APICode::AuthenticationRequired {
        return NightingaleError::validation(match kind {
            AuthFailureKind::Mfa => {
                "Código de verificación incorrecto o vencido. Inicia sesión de nuevo."
            }
            AuthFailureKind::Login | AuthFailureKind::Register => {
                "Credenciales incorrectas o usuario no autorizado."
            }
        });
    }
    if error.status == Some(403) || error.code == APICode::PermissionDenied {
        return NightingaleError::validation(match kind {
            AuthFailureKind::Register => {
                "No tienes permiso para registrar una cuenta en este servidor."
            }
            AuthFailureKind::Login | AuthFailureKind::Mfa => {
                "Tu cuenta no tiene permiso para iniciar sesión."
            }
        });
    }
    if error.status == Some(409) || error.code == APICode::AlreadyExists {
        return NightingaleError::validation(
            "Ya existe una cuenta registrada con ese correo o usuario.",
        );
    }
    if error.status == Some(422) || error.code == APICode::ValidationError {
        return NightingaleError::validation("Revisa los datos ingresados e inténtalo de nuevo.");
    }
    if error.status == Some(429) || error.code == APICode::ConnectionLimit {
        let message = match error.retry_after_seconds {
            Some(1) => "Demasiados intentos. Espera 1 segundo antes de volver a intentarlo.".into(),
            Some(seconds) => format!(
                "Demasiados intentos. Espera {seconds} segundos antes de volver a intentarlo."
            ),
            None => "Demasiados intentos. Espera un momento antes de volver a intentarlo.".into(),
        };
        return NightingaleError::temporary(message);
    }
    if error.status == Some(503)
        || matches!(
            error.code,
            APICode::DependencyUnavailable | APICode::ServiceUnavailable
        )
    {
        return NightingaleError::temporary(
            "El servicio de autenticación no está disponible en este momento. Inténtalo de nuevo más tarde.",
        );
    }
    if error.status.is_none() || error.code == APICode::TemporaryFailure {
        return NightingaleError::temporary(
            "Sin conexión con el servidor. Verifica tu red e inténtalo de nuevo.",
        );
    }
    failed(error)
}

fn map_invitation_failure(error: &APIFailure, is_accept: bool) -> NightingaleError {
    if error.status == Some(401) || error.code == APICode::AuthenticationRequired {
        return NightingaleError::validation("Tu sesión expiró. Inicia sesión nuevamente.");
    }
    if error.status == Some(403) || error.code == APICode::PermissionDenied {
        return NightingaleError::validation(if is_accept {
            "No tienes permiso para aceptar esta invitación o la consulta no está disponible."
        } else {
            "No tienes permiso para consultar tus invitaciones."
        });
    }
    if error.status == Some(404) || error.code == APICode::NotFound {
        return NightingaleError::validation("La invitación ya no existe o fue revocada.");
    }
    if error.status == Some(409)
        || matches!(
            error.code,
            APICode::AlreadyExists | APICode::InvalidStateTransition | APICode::VersionConflict
        )
    {
        return NightingaleError::validation(
            "Esta invitación ya fue utilizada, revocada o venció.",
        );
    }
    if error.status == Some(410) || error.code == APICode::ResultExpired {
        return NightingaleError::validation("Esta invitación ya venció.");
    }
    if error.status == Some(422) || error.code == APICode::ValidationError {
        return NightingaleError::validation(if is_accept {
            "La invitación seleccionada no es válida."
        } else {
            "No se pudieron consultar tus invitaciones."
        });
    }
    map_auth_failure(error, AuthFailureKind::Login)
}

fn map_activation_failure(error: &ActivationFailure) -> NightingaleError {
    match error {
        ActivationFailure::Remote(err)
        | ActivationFailure::Credential(CredentialFailure::Remote(err)) => {
            map_auth_failure(err, AuthFailureKind::Login)
        }
        ActivationFailure::Credential(CredentialFailure::RecoveryRequired) => {
            NightingaleError::validation("La sesión local requiere iniciar sesión de nuevo.")
        }
        ActivationFailure::AccountUnavailable => NightingaleError::validation(
            "La cuenta seleccionada no está disponible o está inactiva.",
        ),
        ActivationFailure::IdentityMismatch => NightingaleError::validation(
            "La identidad del servidor no coincide con la sesión local.",
        ),
        _ => failed(error),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopView {
    pub last_sync_at: Option<u64>,
    pub reviews: Vec<crate::components::sync::adapters::outbound::ReviewSummary>,
    pub configured: bool,
    pub signed_in: bool,
    pub user_id: Option<UserId>,
    pub account_id: Option<AccountId>,
    pub access: Option<AccessStatus>,
    pub sync: Option<SyncStatus>,
    pub outcome: Option<CycleOutcome>,
}

pub(crate) fn credential(config: &APIConfig, c: &Mutex<Connection>) -> Result<DeviceCredential> {
    let context = SqliteAccessStore
        .context(&*c.lock().map_err(|_| locked())?)?
        .ok_or_else(|| NightingaleError::validation("inicie sesión"))?;
    let base_url = config.base_url().as_str();

    if let Some(cached) = cached_credential(
        base_url,
        &context.issuer,
        &context.subject,
        &context.user_id,
    )? {
        return Ok(cached);
    }

    let value = DeviceCredentials {
        config,
        profile: PROFILE,
        identity: (&context.issuer, &context.subject),
        secrets: &NativeSecretStore,
    }
    .load()
    .map_err(failed)?
    .ok_or_else(|| NightingaleError::validation("credencial local no disponible; inicie sesión"))?;

    if value.user_id != context.user_id {
        return Err(NightingaleError::validation("identidad local no coincide"));
    }

    let _ = cache_credential(base_url, &context.issuer, &context.subject, &value);

    Ok(value)
}

#[tauri::command]
pub fn identity_get_status(app: AppHandle) -> Result<DesktopView> {
    let c = app.state::<Mutex<Connection>>();
    let session = app.state::<DesktopSession>();
    let (context, access) = {
        let c = c.lock().map_err(|_| locked())?;
        (
            SqliteAccessStore.context(&c)?,
            SqliteAccessStore.selected_access(&c)?,
        )
    };
    let last = session.last.lock().map_err(|_| locked())?;

    Ok(DesktopView {
        last_sync_at: session
            .last_success
            .lock()
            .map_err(|_| locked())?
            .as_ref()
            .filter(|(context, _)| access.as_ref().is_some_and(|a| a.context == *context))
            .map(|(_, time)| *time),
        reviews: match &access {
            Some(access) => crate::components::sync::adapters::outbound::SqliteOperationStore
                .reviews(&*c.lock().map_err(|_| locked())?, &access.context)?,
            None => vec![],
        },
        configured: APIConfig::from_environment().is_ok(),
        signed_in: context.is_some(),
        user_id: context.as_ref().map(|c| c.user_id.clone()),
        account_id: context.and_then(|c| c.selected_account_id),
        access: access.as_ref().map(|a| a.status.clone()),
        sync: access
            .as_ref()
            .map(|a| app.state::<SyncCoordinator>().status(&c, &a.context))
            .transpose()?,
        outcome: last
            .as_ref()
            .filter(|r| {
                access
                    .as_ref()
                    .is_some_and(|a| a.context == r.status.context)
            })
            .map(|r| r.outcome),
    })
}

pub(crate) struct LoginFlowContext<'a, S> {
    pub(crate) config: &'a APIConfig,
    pub(crate) profile: &'a str,
    pub(crate) http: &'a APITransport,
    pub(crate) secrets: &'a S,
    pub(crate) database: &'a Mutex<Connection>,
    pub(crate) pending_mfa: &'a Mutex<Option<PendingMfa>>,
    pub(crate) pending_identity: &'a Mutex<Option<(String, String)>>,
}

pub(crate) struct LoginFlowSuccess {
    pub(crate) result: LoginCommandResult,
    pub(crate) authenticated: Option<(DeviceCredential, (String, String))>,
}

async fn finalize_authenticated_login<S: SecretStore>(
    ctx: &LoginFlowContext<'_, S>,
    auth: NativeLoginAuthenticated,
    require_accounts: bool,
) -> Result<(LoginCommandResult, DeviceCredential, (String, String))> {
    let credentials = DeviceCredentials {
        config: ctx.config,
        profile: ctx.profile,
        identity: (&auth.oidc_issuer, &auth.oidc_subject),
        secrets: ctx.secrets,
    };
    let saved = credentials.save_issued(auth.credential).map_err(failed)?;
    *ctx.pending_identity.lock().map_err(|_| locked())? =
        Some((auth.oidc_issuer.clone(), auth.oidc_subject.clone()));

    let me = match IdentityAPI(ctx.http).me(&saved.token).await {
        Ok(response) => response.value,
        Err(error) => {
            if matches!(error.status, Some(401 | 403))
                || matches!(
                    error.code,
                    APICode::AuthenticationRequired | APICode::PermissionDenied
                )
            {
                drop(saved);
                let _ = credentials.forget();
                ctx.pending_identity.lock().map_err(|_| locked())?.take();
            }
            return Err(map_auth_failure(&error, AuthFailureKind::Login));
        }
    };

    if me.user_id != saved.user_id
        || me.oidc_issuer != auth.oidc_issuer
        || me.oidc_subject != auth.oidc_subject
        || !matches!(me.status, ActivityStatus::Active)
    {
        drop(saved);
        let _ = credentials.forget();
        ctx.pending_identity.lock().map_err(|_| locked())?.take();
        return Err(NightingaleError::validation(
            "Tu usuario no está autorizado para acceder.",
        ));
    }

    {
        let now_millis = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let mut conn = ctx.database.lock().map_err(|_| locked())?;
        let tx = conn.transaction().map_err(failed)?;
        SqliteAccessStore.deactivate_other_devices_cached_access(
            &tx,
            &saved.user_id,
            &saved.device_id,
            now_millis,
        )?;
        SqliteAccessStore.save_context(
            &tx,
            &IdentityContext {
                issuer: auth.oidc_issuer.clone(),
                subject: auth.oidc_subject.clone(),
                user_id: saved.user_id.clone(),
                selected_account_id: None,
            },
        )?;
        tx.commit().map_err(failed)?;
    }

    ctx.pending_identity.lock().map_err(|_| locked())?.take();
    let display_name = if me.display_name.trim().is_empty() {
        auth.display_name
    } else {
        me.display_name
    };
    let accounts = if require_accounts {
        accounts(ctx.http, &saved).await?
    } else {
        accounts(ctx.http, &saved).await.unwrap_or_default()
    };

    Ok((
        LoginCommandResult::Authenticated {
            display_name,
            accounts,
        },
        saved,
        (auth.oidc_issuer, auth.oidc_subject),
    ))
}

pub(crate) async fn login_with_credentials_flow<S: SecretStore>(
    ctx: &LoginFlowContext<'_, S>,
    identifier: String,
    password: String,
) -> Result<LoginFlowSuccess> {
    {
        let conn = ctx.database.lock().map_err(|_| locked())?;
        if SqliteAccessStore.context(&conn)?.is_some() {
            return Err(NightingaleError::validation("cierre la sesión anterior"));
        }
    }

    let clean_identifier = identifier.trim().to_owned();
    if clean_identifier.is_empty() || password.is_empty() {
        return Err(NightingaleError::validation(
            "Ingresa tu usuario y contraseña.",
        ));
    }

    ctx.pending_mfa.lock().map_err(|_| locked())?.take();
    let secret_password = Secret::new(password)?;
    let local_schema_version: i64 = ctx
        .database
        .lock()
        .map_err(|_| locked())?
        .pragma_query_value(None, "user_version", |r| r.get(0))
        .map_err(failed)?;

    let request = NativeLoginRequest {
        identifier: clean_identifier,
        password: secret_password,
        device_name: format!("Nightingale ({})", ctx.config.platform()),
        client_version: ctx.config.client_version().into(),
        local_schema_version,
    };

    let outcome = IdentityAPI(ctx.http)
        .login_with_credentials(&request)
        .await
        .map_err(|error| map_auth_failure(&error, AuthFailureKind::Login))?
        .value;

    match outcome {
        NativeLoginOutcome::MfaRequired {
            challenge_id,
            methods,
            expires_at,
        } => {
            *ctx.pending_mfa.lock().map_err(|_| locked())? = Some(PendingMfa { challenge_id });
            Ok(LoginFlowSuccess {
                result: LoginCommandResult::MfaRequired {
                    methods,
                    expires_at,
                },
                authenticated: None,
            })
        }
        NativeLoginOutcome::Authenticated {
            oidc_issuer,
            oidc_subject,
            display_name,
            credential,
        } => {
            let (result, saved, identity) = finalize_authenticated_login(
                ctx,
                NativeLoginAuthenticated {
                    oidc_issuer,
                    oidc_subject,
                    display_name,
                    credential,
                },
                true,
            )
            .await?;
            Ok(LoginFlowSuccess {
                result,
                authenticated: Some((saved, identity)),
            })
        }
    }
}

pub(crate) async fn complete_mfa_flow<S: SecretStore>(
    ctx: &LoginFlowContext<'_, S>,
    code: String,
) -> Result<LoginFlowSuccess> {
    {
        let conn = ctx.database.lock().map_err(|_| locked())?;
        if SqliteAccessStore.context(&conn)?.is_some() {
            return Err(NightingaleError::validation("cierre la sesión anterior"));
        }
    }

    let clean_code = code.trim().to_owned();
    if clean_code.is_empty() {
        return Err(NightingaleError::validation(
            "Ingresa el código de verificación.",
        ));
    }

    let pending = ctx
        .pending_mfa
        .lock()
        .map_err(|_| locked())?
        .take()
        .ok_or_else(|| {
            NightingaleError::validation(
                "No hay una verificación pendiente. Inicia sesión de nuevo.",
            )
        })?;

    let challenge_id = pending.challenge_id;
    let auth = match IdentityAPI(ctx.http)
        .complete_login_mfa(&NativeMfaRequest {
            challenge_id: challenge_id.clone(),
            code: clean_code,
        })
        .await
    {
        Ok(response) => response.value,
        Err(error) => {
            if error.status.is_none() {
                *ctx.pending_mfa.lock().map_err(|_| locked())? = Some(PendingMfa { challenge_id });
            }
            return Err(map_auth_failure(&error, AuthFailureKind::Mfa));
        }
    };

    let (result, saved, identity) = finalize_authenticated_login(ctx, auth, true).await?;

    Ok(LoginFlowSuccess {
        result,
        authenticated: Some((saved, identity)),
    })
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RegisterCredentialsInput {
    pub full_name: String,
    pub email: String,
    pub username: String,
    pub password: String,
}

pub(crate) async fn register_with_credentials_flow<S: SecretStore>(
    ctx: &LoginFlowContext<'_, S>,
    input: RegisterCredentialsInput,
) -> Result<LoginFlowSuccess> {
    {
        let conn = ctx.database.lock().map_err(|_| locked())?;
        if SqliteAccessStore.context(&conn)?.is_some() {
            return Err(NightingaleError::validation("cierre la sesión anterior"));
        }
    }

    ctx.pending_mfa.lock().map_err(|_| locked())?.take();

    let full_name = input.full_name.trim().to_owned();
    let full_name_len = full_name.chars().count();
    if !(1..=150).contains(&full_name_len) || has_control_chars(&full_name) {
        return Err(NightingaleError::validation(
            "Ingresa tu nombre completo (máximo 150 caracteres válidos).",
        ));
    }

    let email = input.email.trim().to_ascii_lowercase();
    if !is_valid_registration_email(&email) {
        return Err(NightingaleError::validation(
            "Ingresa un correo electrónico válido.",
        ));
    }

    let username = input.username.trim().to_ascii_lowercase();
    if !is_valid_registration_username(&username) {
        return Err(NightingaleError::validation(
            "El usuario debe tener entre 3 y 150 caracteres válidos (letras, números, . _ @ + -).",
        ));
    }

    let password_len = input.password.chars().count();
    if !(8..=1024).contains(&password_len)
        || input.password.trim().is_empty()
        || input.password.contains('\0')
    {
        return Err(NightingaleError::validation(
            "La contraseña debe tener al menos 8 caracteres válidos.",
        ));
    }

    let secret_password = Secret::new(input.password)?;
    let local_schema_version: i64 = ctx
        .database
        .lock()
        .map_err(|_| locked())?
        .pragma_query_value(None, "user_version", |r| r.get(0))
        .map_err(failed)?;

    let request = NativeRegisterRequest {
        full_name,
        email,
        username,
        password: secret_password,
        device_name: format!("Nightingale ({})", ctx.config.platform()),
        client_version: ctx.config.client_version().into(),
        local_schema_version,
    };

    let auth = IdentityAPI(ctx.http)
        .register_with_credentials(&request)
        .await
        .map_err(|error| map_auth_failure(&error, AuthFailureKind::Register))?
        .value;

    let (result, saved, identity) = finalize_authenticated_login(ctx, auth, false).await?;

    Ok(LoginFlowSuccess {
        result,
        authenticated: Some((saved, identity)),
    })
}

pub(crate) async fn list_own_invitations_flow(
    http: &APITransport,
    credential: &DeviceCredential,
) -> Result<Vec<InvitationSummary>> {
    let mut result = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut page = 1;

    loop {
        let response = IdentityAPI(http)
            .own_invitations(&credential.token, Some("pending"), page, 100)
            .await
            .map_err(|error| map_invitation_failure(&error, false))?
            .value;
        let count = response.items.len();

        for item in response.items {
            if !seen.insert(item.id.as_str().to_owned()) {
                return Err(NightingaleError::validation(
                    "página de invitaciones repetida",
                ));
            }
            result.push(item);
        }

        if result.len() as u64 >= response.total {
            return Ok(result);
        }

        if count == 0 {
            return Err(NightingaleError::validation(
                "página de invitaciones incompleta",
            ));
        }

        page += 1;
    }
}

pub(crate) async fn accept_invitation_flow(
    http: &APITransport,
    credential: &DeviceCredential,
    invitation_id: String,
    ids: &impl IdGenerator,
) -> Result<InvitationAcceptanceResult> {
    let invitation_id = InvitationId::try_from(invitation_id.trim().to_owned())
        .map_err(|_| NightingaleError::validation("La invitación seleccionada no es válida."))?;
    let operation_id = OperationId::try_from(ids.new_id().to_string())?;

    IdentityAPI(http)
        .accept_invitation(&credential.token, &invitation_id, &operation_id)
        .await
        .map_err(|error| map_invitation_failure(&error, true))
        .map(|response| response.value)
}

pub(crate) async fn redeem_invitation_flow(
    http: &APITransport,
    credential: &DeviceCredential,
    code: String,
    ids: &impl IdGenerator,
) -> Result<InvitationAcceptanceResult> {
    let trimmed = code.trim();
    let len = trimmed.chars().count();
    if len == 0 || len > 128 || super::api::has_control_chars(trimmed) {
        return Err(NightingaleError::validation(
            "Ingresa un código de invitación válido.",
        ));
    }
    let operation_id = OperationId::try_from(ids.new_id().to_string())?;

    IdentityAPI(http)
        .redeem_invitation(&credential.token, trimmed, &operation_id)
        .await
        .map_err(|error| map_invitation_failure(&error, true))
        .map(|response| response.value)
}

#[tauri::command]
pub async fn identity_login_with_credentials(
    app: AppHandle,
    identifier: String,
    password: String,
) -> Result<LoginCommandResult> {
    let state = app.state::<DesktopSession>();
    let _gate = state.gate.write().await;
    invalidate_credential_cache();
    let config = APIConfig::from_environment()?;
    let http = state.transport(&config)?;
    let c = app.state::<Mutex<Connection>>();
    let ctx = LoginFlowContext {
        config: &config,
        profile: PROFILE,
        http: &http,
        secrets: &NativeSecretStore,
        database: &c,
        pending_mfa: &state.pending_mfa,
        pending_identity: &state.pending_identity,
    };
    let had_context = c
        .lock()
        .ok()
        .and_then(|conn| SqliteAccessStore.context(&conn).ok().flatten())
        .is_some();
    let success = match login_with_credentials_flow(&ctx, identifier, password).await {
        Ok(success) => success,
        Err(error) => {
            if !had_context
                && c.lock()
                    .ok()
                    .and_then(|conn| SqliteAccessStore.context(&conn).ok().flatten())
                    .is_some()
            {
                let _ = app.emit(ACCOUNT_CHANGED_EVENT, ());
            }
            return Err(error);
        }
    };

    if let Some((saved, (issuer, subject))) = success.authenticated {
        let _ = cache_credential(config.base_url().as_str(), &issuer, &subject, &saved);
        let _ = app.emit(ACCOUNT_CHANGED_EVENT, ());
    }

    Ok(success.result)
}

#[tauri::command]
pub async fn identity_complete_mfa(app: AppHandle, code: String) -> Result<LoginCommandResult> {
    let state = app.state::<DesktopSession>();
    let _gate = state.gate.write().await;
    invalidate_credential_cache();
    let config = APIConfig::from_environment()?;
    let http = state.transport(&config)?;
    let c = app.state::<Mutex<Connection>>();
    let ctx = LoginFlowContext {
        config: &config,
        profile: PROFILE,
        http: &http,
        secrets: &NativeSecretStore,
        database: &c,
        pending_mfa: &state.pending_mfa,
        pending_identity: &state.pending_identity,
    };
    let had_context = c
        .lock()
        .ok()
        .and_then(|conn| SqliteAccessStore.context(&conn).ok().flatten())
        .is_some();
    let success = match complete_mfa_flow(&ctx, code).await {
        Ok(success) => success,
        Err(error) => {
            if !had_context
                && c.lock()
                    .ok()
                    .and_then(|conn| SqliteAccessStore.context(&conn).ok().flatten())
                    .is_some()
            {
                let _ = app.emit(ACCOUNT_CHANGED_EVENT, ());
            }
            return Err(error);
        }
    };

    if let Some((saved, (issuer, subject))) = success.authenticated {
        let _ = cache_credential(config.base_url().as_str(), &issuer, &subject, &saved);
        let _ = app.emit(ACCOUNT_CHANGED_EVENT, ());
    }

    Ok(success.result)
}

#[tauri::command]
pub async fn identity_register_with_credentials(
    app: AppHandle,
    request: RegisterCredentialsInput,
) -> Result<LoginCommandResult> {
    let state = app.state::<DesktopSession>();
    let _gate = state.gate.write().await;
    invalidate_credential_cache();
    let config = APIConfig::from_environment()?;
    let http = state.transport(&config)?;
    let c = app.state::<Mutex<Connection>>();
    let ctx = LoginFlowContext {
        config: &config,
        profile: PROFILE,
        http: &http,
        secrets: &NativeSecretStore,
        database: &c,
        pending_mfa: &state.pending_mfa,
        pending_identity: &state.pending_identity,
    };
    let success = register_with_credentials_flow(&ctx, request).await?;

    if let Some((saved, (issuer, subject))) = success.authenticated {
        let _ = cache_credential(config.base_url().as_str(), &issuer, &subject, &saved);
        let _ = app.emit(ACCOUNT_CHANGED_EVENT, ());
    }

    Ok(success.result)
}

#[tauri::command]
pub async fn identity_list_own_invitations(app: AppHandle) -> Result<Vec<InvitationSummary>> {
    let state = app.state::<DesktopSession>();
    let _gate = state.gate.read().await;
    let config = APIConfig::from_environment()?;
    let c = app.state::<Mutex<Connection>>();
    let cred = credential(&config, &c)?;

    let http = state.transport(&config)?;
    list_own_invitations_flow(&http, &cred).await
}

#[tauri::command]
pub async fn identity_accept_invitation(
    app: AppHandle,
    invitation_id: String,
) -> Result<InvitationAcceptanceResult> {
    let state = app.state::<DesktopSession>();
    let _gate = state.gate.write().await;
    let config = APIConfig::from_environment()?;
    let c = app.state::<Mutex<Connection>>();
    let cred = credential(&config, &c)?;

    let http = state.transport(&config)?;
    accept_invitation_flow(&http, &cred, invitation_id, &UuidV7Generator).await
}

#[tauri::command]
pub async fn identity_redeem_invitation(
    app: AppHandle,
    code: String,
) -> Result<InvitationAcceptanceResult> {
    let state = app.state::<DesktopSession>();
    let _gate = state.gate.write().await;
    let config = APIConfig::from_environment()?;
    let c = app.state::<Mutex<Connection>>();
    let cred = credential(&config, &c)?;

    let http = state.transport(&config)?;
    redeem_invitation_flow(&http, &cred, code, &UuidV7Generator).await
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnDevicesResult {
    pub current_device_id: DeviceId,
    pub items: Vec<super::api::OwnDeviceSummary>,
    pub total: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceRevokeResult {
    pub revoked_device_id: DeviceId,
    pub revoked_current_device: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceTokenRotatedResult {
    pub device_id: DeviceId,
    pub token_id: OperationId,
    pub issued_at: String,
}

#[tauri::command]
pub async fn identity_list_own_devices(app: AppHandle) -> Result<OwnDevicesResult> {
    let state = app.state::<DesktopSession>();
    let _gate = state.gate.read().await;
    let config = APIConfig::from_environment()?;
    let c = app.state::<Mutex<Connection>>();
    let cred = credential(&config, &c)?;
    let http = state.transport(&config)?;
    let api = IdentityAPI(&http);
    const MAX_PAGES: u64 = 100;
    let mut items = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut page = 1u64;
    let total = loop {
        let res = api
            .list_own_devices(&cred.token, page, 100)
            .await
            .map_err(failed)?
            .value;
        let count = res.items.len();
        let mut added = 0usize;
        for item in res.items {
            if seen.insert(item.id.as_str().to_owned()) {
                items.push(item);
                added += 1;
            }
        }
        if items.len() as u64 >= res.total
            || count == 0
            || added == 0
            || count < 100
            || page >= MAX_PAGES
        {
            break res.total;
        }
        page += 1;
    };
    Ok(OwnDevicesResult {
        current_device_id: cred.device_id,
        items,
        total,
    })
}

async fn clear_local_session_locked(app: &AppHandle, state: &DesktopSession) -> Result<()> {
    stop_watch_join(app).await?;
    invalidate_credential_cache();
    state.pending_mfa.lock().map_err(|_| locked())?.take();
    let c = app.state::<Mutex<Connection>>();
    let context = SqliteAccessStore.context(&*c.lock().map_err(|_| locked())?)?;
    let identity = context
        .as_ref()
        .map(|ctx| (ctx.issuer.clone(), ctx.subject.clone()))
        .or_else(|| state.pending_identity.lock().ok().and_then(|c| c.clone()));

    if let Some((issuer, subject)) = identity
        && let Ok(config) = APIConfig::from_environment()
    {
        let _ = DeviceCredentials {
            config: &config,
            profile: PROFILE,
            identity: (&issuer, &subject),
            secrets: &NativeSecretStore,
        }
        .forget();
        for kind in [CredentialKind::OidcAccess, CredentialKind::OidcRefresh] {
            if let Ok(key) =
                CredentialKey::new(&config, PROFILE, (&issuer, &subject), None, None, kind)
            {
                let _ = NativeSecretStore.delete(&key);
            }
        }
    }

    if let Some(ctx) = context.as_ref() {
        let now_millis = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let mut conn = c.lock().map_err(|_| locked())?;
        let tx = conn.transaction().map_err(failed)?;
        SqliteAccessStore.deactivate_user_cached_access(&tx, &ctx.user_id, now_millis)?;
        SqliteAccessStore.clear_context(&tx)?;
        tx.commit().map_err(failed)?;
        if let Ok(blobs_root) = crate::components::storage::blobs::app_blobs_dir(app) {
            let _ = crate::components::storage::blobs::purge_blobs_for_user(
                &mut conn,
                &blobs_root,
                ctx.user_id.as_str(),
            );
        }
    } else if let Ok(blobs_root) = crate::components::storage::blobs::app_blobs_dir(app) {
        crate::components::storage::blobs::purge_directory_tree(&blobs_root);
    }
    crate::components::clinical_documents::application::artifacts_grants::purge_ephemeral_pdf_temp_dir();
    crate::components::voice::stop_and_purge_ephemeral_audio_async(app).await;
    crate::components::ai_assistant::abort_and_cleanup_async(app).await;

    *state.last.lock().map_err(|_| locked())? = None;
    state.last_success.lock().map_err(|_| locked())?.take();
    state.pending_identity.lock().map_err(|_| locked())?.take();
    let _ = tokio::time::timeout(std::time::Duration::ZERO, state.outbox_notify.notified()).await;
    let _ = app.emit(ACCOUNT_CHANGED_EVENT, ());
    Ok(())
}

#[tauri::command]
pub async fn identity_revoke_own_device(
    app: AppHandle,
    device_id: String,
) -> Result<DeviceRevokeResult> {
    let target_id = DeviceId::try_from(device_id.trim().to_owned())
        .map_err(|_| NightingaleError::validation("Identificador de dispositivo inválido."))?;
    let state = app.state::<DesktopSession>();
    let _gate = state.gate.write().await;
    let config = APIConfig::from_environment()?;
    let c = app.state::<Mutex<Connection>>();
    let cred = credential(&config, &c)?;
    let http = state.transport(&config)?;
    IdentityAPI(&http)
        .revoke_own_device(&cred.token, &target_id)
        .await
        .map_err(failed)?;
    let revoked_current_device = target_id == cred.device_id;
    if revoked_current_device {
        clear_local_session_locked(&app, &state).await?;
    }
    Ok(DeviceRevokeResult {
        revoked_device_id: target_id,
        revoked_current_device,
    })
}

#[tauri::command]
pub async fn identity_rotate_own_device_token(
    app: AppHandle,
    device_id: String,
) -> Result<DeviceTokenRotatedResult> {
    let target_id = DeviceId::try_from(device_id.trim().to_owned())
        .map_err(|_| NightingaleError::validation("Identificador de dispositivo inválido."))?;
    let state = app.state::<DesktopSession>();
    let _gate = state.gate.write().await;
    let config = APIConfig::from_environment()?;
    let c = app.state::<Mutex<Connection>>();
    let cred = credential(&config, &c)?;
    if target_id != cred.device_id {
        return Err(NightingaleError::validation(
            "Solo puedes rotar la credencial del equipo actual.",
        ));
    }
    let context = SqliteAccessStore
        .context(&*c.lock().map_err(|_| locked())?)?
        .ok_or_else(|| NightingaleError::validation("Inicia sesión para continuar."))?;
    let http = state.transport(&config)?;
    let issued = IdentityAPI(&http)
        .rotate_own_device_token(&cred.token, &target_id)
        .await
        .map_err(failed)?
        .value;
    if issued.device_id != cred.device_id || issued.user_id != cred.user_id {
        return Err(NightingaleError::temporary(
            "La respuesta de rotación no coincide con el equipo actual.",
        ));
    }
    let token_id = issued.token_id.clone();
    let issued_at = issued.issued_at.clone();
    let rotated_device_id = issued.device_id.clone();
    let saved_cred = match (DeviceCredentials {
        config: &config,
        profile: PROFILE,
        identity: (&context.issuer, &context.subject),
        secrets: &NativeSecretStore,
    })
    .save_issued(issued)
    {
        Ok(saved) => saved,
        Err(err) => {
            invalidate_credential_cache();
            let _ = stop_watch_join(&app).await;
            return Err(failed(err));
        }
    };
    invalidate_credential_cache();
    let _ = cache_credential(
        config.base_url().as_str(),
        &context.issuer,
        &context.subject,
        &saved_cred,
    );
    drop(saved_cred);
    let _ = stop_watch_join(&app).await;
    let should_watch = c
        .lock()
        .ok()
        .and_then(|conn| SqliteAccessStore.selected_access(&conn).ok().flatten())
        .is_some_and(|current| current.status == AccessStatus::Active);
    if should_watch {
        let _ = start_watch(app.clone());
    }
    Ok(DeviceTokenRotatedResult {
        device_id: rotated_device_id,
        token_id,
        issued_at,
    })
}

async fn accounts(
    http: &APITransport,
    credential: &DeviceCredential,
) -> Result<Vec<AccountSummary>> {
    let mut result = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut page = 1;

    loop {
        let response = IdentityAPI(http)
            .accounts(&credential.token, page, 100)
            .await
            .map_err(failed)?
            .value;
        let count = response.items.len();

        for item in response.items {
            if !seen.insert(item.id.as_str().to_owned()) {
                return Err(NightingaleError::validation("página de cuentas repetida"));
            }

            result.push(item);
        }

        if result.len() as u64 >= response.total {
            return Ok(result);
        }

        if count == 0 {
            return Err(NightingaleError::validation("página de cuentas incompleta"));
        }

        page += 1;
    }
}

#[tauri::command]
pub async fn identity_list_accounts(app: AppHandle) -> Result<Vec<AccountSummary>> {
    let state = app.state::<DesktopSession>();
    let _gate = state.gate.read().await;
    let config = APIConfig::from_environment()?;
    let c = app.state::<Mutex<Connection>>();
    let credential = credential(&config, &c)?;

    let http = state.transport(&config)?;
    accounts(&http, &credential).await
}

fn map_create_practice_failure(error: &APIFailure) -> NightingaleError {
    if error.code == APICode::AlreadyExists || error.status == Some(409) {
        return NightingaleError::validation(
            "Este usuario ya tiene una consulta independiente registrada.",
        );
    }
    if error.code == APICode::ValidationError || error.status == Some(422) {
        return NightingaleError::validation("Revisa los datos de la consulta y la zona horaria.");
    }
    if error.code == APICode::AuthenticationRequired || error.status == Some(401) {
        return NightingaleError::validation("Tu sesión expiró. Inicia sesión nuevamente.");
    }
    if error.code == APICode::PermissionDenied || error.status == Some(403) {
        return NightingaleError::validation(
            "Tu usuario no está autorizado para crear una consulta.",
        );
    }
    NightingaleError::temporary(
        "No se pudo crear la consulta en el servidor. Comprueba tu conexión e inténtalo de nuevo.",
    )
}

#[tauri::command]
pub async fn identity_create_practice(
    app: AppHandle,
    request: CreatePracticeRequest,
) -> Result<AccountSummary> {
    let state = app.state::<DesktopSession>();
    let _gate = state.gate.write().await;

    let cleaned = CreatePracticeRequest {
        display_name: request.display_name.trim().to_owned(),
        professional_name: request.professional_name.trim().to_owned(),
        time_zone: request.time_zone.trim().to_owned(),
        location_name: request.location_name.trim().to_owned(),
        location_address: request.location_address.trim().to_owned(),
        location_country: request.location_country.trim().to_uppercase(),
        location_state: request.location_state.trim().to_owned(),
        location_city: request.location_city.trim().to_owned(),
        enabled_specialty_modules: request.enabled_specialty_modules,
    };
    if cleaned.display_name.is_empty()
        || cleaned.professional_name.is_empty()
        || cleaned.time_zone.is_empty()
        || cleaned.location_name.is_empty()
        || cleaned.location_address.is_empty()
        || cleaned.location_country.is_empty()
        || cleaned.location_state.is_empty()
        || cleaned.location_city.is_empty()
    {
        return Err(NightingaleError::validation(
            "Completa todos los datos obligatorios de la consulta.",
        ));
    }

    let state = app.state::<DesktopSession>();
    let config = APIConfig::from_environment()?;
    let c = app.state::<Mutex<Connection>>();
    let cred = credential(&config, &c)?;
    let http = state.transport(&config)?;
    let created = IdentityAPI(&http)
        .create_practice(&cred.token, &cleaned)
        .await
        .map_err(|error| map_create_practice_failure(&error))?
        .value;

    Ok(AccountSummary {
        id: created.id,
        display_name: created.display_name,
        status: created.status,
        role: AccessRole::Owner,
    })
}

#[tauri::command]
pub async fn identity_activate_account(app: AppHandle, account_id: AccountId) -> Result<()> {
    let state = app.state::<DesktopSession>();
    let _gate = state.gate.write().await;

    stop_watch_join(&app).await?;
    invalidate_credential_cache();

    let config = APIConfig::from_environment()?;
    let http = state.transport(&config)?;
    let c = app.state::<Mutex<Connection>>();
    let context = SqliteAccessStore
        .context(&*c.lock().map_err(|_| locked())?)?
        .ok_or_else(|| NightingaleError::validation("inicie sesión"))?;
    let activation = AccountActivation {
        config: &config,
        profile: PROFILE,
        http: &http,
        secrets: &NativeSecretStore,
        database: &c,
    };
    let activation_result = if context.selected_account_id.is_none() {
        activation
            .activate_verified(
                (&context.issuer, &context.subject),
                &account_id,
                &UuidV7Generator,
                &SystemClock,
            )
            .await
    } else {
        activation
            .activate(
                (&context.issuer, &context.subject),
                &account_id,
                &UuidV7Generator,
                &SystemClock,
            )
            .await
    };
    let access = match activation_result {
        Ok(access) => access,
        Err(error) => {
            let was_auth_denied = matches!(
                &error,
                ActivationFailure::Credential(CredentialFailure::RecoveryRequired)
            ) || matches!(
                &error,
                ActivationFailure::Remote(err)
                    | ActivationFailure::Credential(CredentialFailure::Remote(err))
                    if err.status == Some(401)
            );
            let was_denied = was_auth_denied
                || matches!(&error, ActivationFailure::AccountUnavailable)
                || matches!(
                    &error,
                    ActivationFailure::Remote(err)
                        | ActivationFailure::Credential(CredentialFailure::Remote(err))
                        if err.status == Some(403)
                );
            if was_denied {
                if let Ok(blobs_root) = crate::components::storage::blobs::app_blobs_dir(&app)
                    && let Ok(mut conn) = c.lock()
                {
                    if was_auth_denied {
                        let _ = crate::components::storage::blobs::purge_blobs_for_user(
                            &mut conn,
                            &blobs_root,
                            context.user_id.as_str(),
                        );
                    } else {
                        let _ = crate::components::storage::blobs::purge_blobs_for_account_user(
                            &mut conn,
                            &blobs_root,
                            account_id.as_str(),
                            context.user_id.as_str(),
                        );
                    }
                }
                crate::components::clinical_documents::application::artifacts_grants::purge_ephemeral_pdf_temp_dir();
                crate::components::voice::stop_and_purge_ephemeral_audio_async(&app).await;
                crate::components::ai_assistant::abort_and_cleanup_async(&app).await;
            }
            let still_active = c
                .lock()
                .ok()
                .and_then(|conn| SqliteAccessStore.selected_access(&conn).ok().flatten())
                .is_some_and(|current| current.status == AccessStatus::Active);
            if was_denied || !still_active {
                let _ = app.emit(ACCOUNT_CHANGED_EVENT, ());
            }
            if still_active && APIConfig::from_environment().is_ok() {
                let _ = start_watch(app.clone());
            }
            return Err(map_activation_failure(&error));
        }
    };

    *state.last.lock().map_err(|_| locked())? = None;
    *state.last_success.lock().map_err(|_| locked())? = None;

    if access.status != AccessStatus::Active {
        if let Ok(blobs_root) = crate::components::storage::blobs::app_blobs_dir(&app)
            && let Ok(mut conn) = c.lock()
        {
            let _ = crate::components::storage::blobs::purge_blobs_for_scope(
                &mut conn,
                &blobs_root,
                access.context.account_id.as_str(),
                access.context.user_id.as_str(),
                access.context.device_id.as_str(),
            );
        }
        crate::components::clinical_documents::application::artifacts_grants::purge_ephemeral_pdf_temp_dir();
        crate::components::voice::stop_and_purge_ephemeral_audio_async(&app).await;
        crate::components::ai_assistant::abort_and_cleanup_async(&app).await;
        let _ = app.emit(ACCOUNT_CHANGED_EVENT, ());
        return Err(NightingaleError::validation(
            "cuenta o instalación sin acceso",
        ));
    }

    invalidate_credential_cache();
    crate::components::clinical_documents::application::artifacts_grants::purge_ephemeral_pdf_temp_dir();
    crate::components::voice::stop_and_purge_ephemeral_audio_async(&app).await;
    crate::components::ai_assistant::abort_and_cleanup_async(&app).await;
    let _ = app.emit(ACCOUNT_CHANGED_EVENT, ());
    start_watch(app.clone())?;

    Ok(())
}

/// Resolves the active device ID without populating global `CREDENTIAL_CACHE`.
/// Callers must hold `state.gate` (read or write) to prevent logout/switch races.
fn active_device_id_no_cache(c: &Mutex<Connection>) -> Option<DeviceId> {
    let context = {
        let conn = c.lock().ok()?;
        let context = SqliteAccessStore.context(&conn).ok()??;
        if let Ok(config) = APIConfig::from_environment()
            && let Ok(Some(cached)) = cached_credential(
                config.base_url().as_str(),
                &context.issuer,
                &context.subject,
                &context.user_id,
            )
        {
            return Some(cached.device_id);
        }
        context
    };
    if let Ok(config) = APIConfig::from_environment() {
        let loaded = DeviceCredentials {
            config: &config,
            profile: PROFILE,
            identity: (&context.issuer, &context.subject),
            secrets: &NativeSecretStore,
        }
        .load()
        .ok()
        .flatten()?;
        if loaded.user_id != context.user_id {
            return None;
        }
        return Some(loaded.device_id);
    }
    let conn = c.lock().ok()?;
    SqliteAccessStore
        .selected_access(&conn)
        .ok()
        .flatten()
        .map(|access| access.context.device_id)
}

#[tauri::command]
pub async fn identity_list_local_accounts(
    app: AppHandle,
) -> Result<Vec<super::repository::LocalAccountSummary>> {
    let state = app.state::<DesktopSession>();
    let _gate = state.gate.read().await;
    let c = app.state::<Mutex<Connection>>();
    let Some(device) = active_device_id_no_cache(&c) else {
        return Ok(Vec::new());
    };
    let conn = c.lock().map_err(|_| locked())?;
    SqliteAccessStore.list_local_accounts_for_device(&conn, Some(&device))
}

#[tauri::command]
pub async fn identity_switch_account(
    app: AppHandle,
    account_id: AccountId,
) -> Result<super::repository::LocalAccountSummary> {
    crate::components::ai_assistant::abort_and_cleanup_async(&app).await;
    let state = app.state::<DesktopSession>();
    let _gate = state.gate.write().await;

    let c = app.state::<Mutex<Connection>>();
    let device = active_device_id_no_cache(&c).ok_or_else(|| {
        NightingaleError::validation("No se pudo confirmar el equipo activo en este momento.")
    })?;
    stop_watch_join(&app).await?;
    let switch_result = {
        let mut conn = c.lock().map_err(|_| locked())?;
        let tx = conn.transaction().map_err(failed)?;
        match SqliteAccessStore.switch_local_account_for_device(&tx, &account_id, Some(&device)) {
            Ok(summary) => {
                tx.commit().map_err(failed)?;
                Ok(summary)
            }
            Err(err) => Err(err),
        }
    };
    let selected = match switch_result {
        Ok(summary) => summary,
        Err(err) => {
            let still_active = c
                .lock()
                .ok()
                .and_then(|conn| SqliteAccessStore.selected_access(&conn).ok().flatten())
                .is_some_and(|current| current.status == AccessStatus::Active);
            if still_active && APIConfig::from_environment().is_ok() {
                let _ = start_watch(app.clone());
            }
            return Err(err);
        }
    };

    *state.last.lock().map_err(|_| locked())? = None;
    *state.last_success.lock().map_err(|_| locked())? = None;
    state.pending_mfa.lock().map_err(|_| locked())?.take();
    state.pending_identity.lock().map_err(|_| locked())?.take();
    let _ = tokio::time::timeout(std::time::Duration::ZERO, state.outbox_notify.notified()).await;
    invalidate_credential_cache();
    crate::components::clinical_documents::application::artifacts_grants::purge_ephemeral_pdf_temp_dir();
    crate::components::voice::stop_and_purge_ephemeral_audio_async(&app).await;
    crate::components::ai_assistant::abort_and_cleanup_async(&app).await;
    let _ = app.emit(ACCOUNT_CHANGED_EVENT, ());
    if APIConfig::from_environment().is_ok() {
        let _ = start_watch(app.clone());
    }

    Ok(selected)
}

#[tauri::command]
pub async fn identity_logout(app: AppHandle) -> Result<()> {
    crate::components::ai_assistant::abort_and_cleanup_async(&app).await;
    let state = app.state::<DesktopSession>();
    let _gate = state.gate.write().await;
    clear_local_session_locked(&app, &state).await
}

#[tauri::command]
pub async fn sync_now(app: AppHandle) -> Result<CycleReport> {
    let state = app.state::<DesktopSession>();
    let _gate = state.gate.read().await;
    let result = run_cycle(&app, CycleTrigger::Manual).await?;

    if result.outcome == CycleOutcome::Complete {
        start_watch(app.clone())?;
    } else if result.outcome == CycleOutcome::AccessDenied {
        stop_watch(&app);
    }

    Ok(result)
}

async fn run_cycle(app: &AppHandle, trigger: CycleTrigger) -> Result<CycleReport> {
    let config = APIConfig::from_environment()?;
    let c = app.state::<Mutex<Connection>>();
    let credential = credential(&config, &c)?;
    let context = {
        let c = c.lock().map_err(|_| locked())?;
        let account = SqliteAccessStore
            .context(&c)?
            .and_then(|c| c.selected_account_id)
            .ok_or_else(|| NightingaleError::validation("elija una cuenta"))?;
        SqliteAccessStore
            .access(&c, &account, &credential.user_id, &credential.device_id)?
            .ok_or_else(|| NightingaleError::validation("acceso local no disponible"))?
            .context
    };
    let http = app.state::<DesktopSession>().transport(&config)?;
    let coordinator = app.state::<SyncCoordinator>();
    let mut report = SyncEngine {
        coordinator: &coordinator,
        http: &http,
        database: &c,
    }
    .run(
        &credential,
        &context,
        trigger,
        &SystemClock,
        &UuidV7Generator,
        &DesktopProjector,
    )
    .await?;

    if report.outcome == CycleOutcome::Complete {
        let mut blob_access_revoked = false;
        let mut blob_auth_invalidated = false;
        if let Ok(blobs_root) = crate::components::storage::blobs::app_blobs_dir(app) {
            let session = app.state::<DesktopSession>();
            let _blob_guard = session.blob_drain_gate.lock().await;
            let blob_http = APITransport::for_large_transfer(config);
            let upload_http: &APITransport = blob_http.as_ref().unwrap_or(&http);
            let force_due = matches!(trigger, CycleTrigger::Manual);
            if let Ok(drain) =
                crate::components::storage::blobs::drain_pending_blob_uploads_scheduled(
                    &c,
                    &blobs_root,
                    upload_http,
                    &credential.token,
                    &report.status.context,
                    force_due,
                )
                .await
            {
                if drain.invalidations_enqueued > 0 {
                    session.notify_outbox_changed();
                }
                if drain.access_revoked {
                    blob_access_revoked = true;
                    blob_auth_invalidated = drain.auth_invalidated;
                }
            }
        }
        if blob_access_revoked {
            if let Ok(mut conn) = c.lock() {
                let _ = apply_blob_access_revocation(
                    &mut conn,
                    &mut report,
                    blob_auth_invalidated,
                );
            } else {
                if blob_auth_invalidated {
                    invalidate_credential_cache();
                }
                report.outcome = CycleOutcome::AccessDenied;
                report.remote_code = Some(if blob_auth_invalidated {
                    APICode::AuthenticationRequired
                } else {
                    APICode::PermissionDenied
                });
            }
            crate::components::clinical_documents::application::artifacts_grants::purge_ephemeral_pdf_temp_dir();
            crate::components::voice::stop_and_purge_ephemeral_audio_async(app).await;
            crate::components::ai_assistant::abort_and_cleanup_async(app).await;
            let _ = app.emit(ACCOUNT_CHANGED_EVENT, ());
        } else if let Some(time) = crate::platform::observability::timestamp() {
            *app.state::<DesktopSession>()
                .last_success
                .lock()
                .map_err(|_| locked())? = Some((report.status.context.clone(), time));
        }
    } else if report.outcome == CycleOutcome::AccessDenied {
        let auth_invalidated = report.remote_code == Some(APICode::AuthenticationRequired);
        if auth_invalidated {
            invalidate_credential_cache();
        }
        if let Ok(blobs_root) = crate::components::storage::blobs::app_blobs_dir(app)
            && let Ok(mut conn) = c.lock()
        {
            if auth_invalidated {
                let _ = crate::components::storage::blobs::purge_blobs_for_user(
                    &mut conn,
                    &blobs_root,
                    context.user_id.as_str(),
                );
            } else {
                let _ = crate::components::storage::blobs::purge_blobs_for_scope(
                    &mut conn,
                    &blobs_root,
                    context.account_id.as_str(),
                    context.user_id.as_str(),
                    context.device_id.as_str(),
                );
            }
        }
        crate::components::clinical_documents::application::artifacts_grants::purge_ephemeral_pdf_temp_dir();
        crate::components::voice::stop_and_purge_ephemeral_audio_async(app).await;
        crate::components::ai_assistant::abort_and_cleanup_async(app).await;
        let _ = app.emit(ACCOUNT_CHANGED_EVENT, ());
    }
    *app.state::<DesktopSession>()
        .last
        .lock()
        .map_err(|_| locked())? = Some(report.clone());
    let _ = app.emit(SYNC_UPDATED_EVENT, ());

    Ok(report)
}

fn apply_blob_access_revocation(
    conn: &mut Connection,
    report: &mut CycleReport,
    auth_invalidated: bool,
) -> Result<()> {
    let scope = &report.status.context;
    let tx = conn.transaction().map_err(failed)?;
    SqliteAccessStore.deny_cached_access(
        &tx,
        &scope.user_id,
        &scope.device_id,
        if auth_invalidated {
            None
        } else {
            Some(&scope.account_id)
        },
    )?;
    tx.commit().map_err(failed)?;
    if auth_invalidated {
        invalidate_credential_cache();
        report.remote_code = Some(APICode::AuthenticationRequired);
    } else {
        report.remote_code = Some(APICode::PermissionDenied);
    }
    report.outcome = CycleOutcome::AccessDenied;
    Ok(())
}

fn apply_stream_revocation(
    conn: &mut Connection,
    blobs_root: &std::path::Path,
    watched_context: &crate::shared_kernel::id::OperationContext,
    auth_invalidated: bool,
) -> Result<usize> {
    if auth_invalidated {
        invalidate_credential_cache();
    }
    crate::components::clinical_documents::application::artifacts_grants::purge_ephemeral_pdf_temp_dir();
    if auth_invalidated {
        crate::components::storage::blobs::purge_blobs_for_user(
            conn,
            blobs_root,
            watched_context.user_id.as_str(),
        )
    } else {
        crate::components::storage::blobs::purge_blobs_for_scope(
            conn,
            blobs_root,
            watched_context.account_id.as_str(),
            watched_context.user_id.as_str(),
            watched_context.device_id.as_str(),
        )
    }
}

fn same_scope_identity(
    a: &crate::shared_kernel::id::OperationContext,
    b: &crate::shared_kernel::id::OperationContext,
) -> bool {
    a.account_id == b.account_id && a.user_id == b.user_id && a.device_id == b.device_id
}

fn resolve_stream_revocation_context(
    conn: &Connection,
    watched_context: &crate::shared_kernel::id::OperationContext,
) -> crate::shared_kernel::id::OperationContext {
    SqliteAccessStore
        .access(
            conn,
            &watched_context.account_id,
            &watched_context.user_id,
            &watched_context.device_id,
        )
        .ok()
        .flatten()
        .map(|access| access.context)
        .unwrap_or_else(|| watched_context.clone())
}

fn record_stream_revocation_last(
    last: &Mutex<Option<CycleReport>>,
    watched_context: &crate::shared_kernel::id::OperationContext,
    status: Option<SyncStatus>,
    auth_invalidated: bool,
) {
    let Ok(mut guard) = last.lock() else {
        return;
    };
    let should_update = auth_invalidated
        || guard
            .as_ref()
            .is_none_or(|prev| same_scope_identity(&prev.status.context, watched_context));
    if !should_update {
        return;
    }
    *guard = status.map(|status| CycleReport {
        outcome: CycleOutcome::AccessDenied,
        status,
        remote_code: Some(if auth_invalidated {
            APICode::AuthenticationRequired
        } else {
            APICode::PermissionDenied
        }),
        local_code: None,
    });
}

pub fn stop_watch(app: &AppHandle) {
    if let Ok(mut watch) = app.state::<DesktopSession>().watch.lock() {
        watch.take();
    }
}

fn stop_watch_if(app: &AppHandle, stop: &Stop) {
    if let Ok(mut watch) = app.state::<DesktopSession>().watch.lock()
        && watch.as_ref().is_some_and(|w| Arc::ptr_eq(&w.stop, stop))
    {
        watch.take();
    }
}

async fn stop_watch_join(app: &AppHandle) -> Result<()> {
    let mut watch = app
        .state::<DesktopSession>()
        .watch
        .lock()
        .map_err(|_| locked())?
        .take();

    if let Some(mut watch) = watch.take() {
        let task = watch.task.take();
        let outbox_task = watch.outbox_task.take();
        drop(watch);

        if let Some(task) = task {
            task.abort();
            let _ = task.await;
        }
        if let Some(task) = outbox_task {
            task.abort();
            let _ = task.await;
        }
    }

    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum OutboxDispatchState {
    Ready,
    WaitUntil(i64),
    Idle,
}

pub(crate) fn compute_outbox_dispatch_state(
    conn: &Connection,
    s: &crate::shared_kernel::id::OperationContext,
    now_millis: i64,
) -> OutboxDispatchState {
    let has_due: bool = conn
        .query_row(
            "SELECT EXISTS(
                SELECT 1 FROM sync_outbox
                WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
                  AND permission_epoch = ?4
                  AND action != 'RegisterAccountDevice'
                  AND coalesce(last_error, '') NOT IN ('\"NOT_FOUND\"','\"RESULT_EXPIRED\"')
                  AND (
                      status = 'pending'
                      OR (status IN ('retryable', 'unknown') AND (next_attempt_at IS NULL OR next_attempt_at <= ?5))
                  )
            )",
            rusqlite::params![
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str(),
                s.permission_epoch,
                now_millis,
            ],
            |row| row.get(0),
        )
        .unwrap_or(false);
    if has_due {
        return OutboxDispatchState::Ready;
    }

    let mut min_wait: Option<i64> = None;
    if let Ok(pending_blobs) =
        crate::components::storage::blobs::list_pending_blobs_for_scope(conn, s)
    {
        for blob in &pending_blobs {
            match crate::components::storage::blobs::check_blob_dependency(conn, s, blob) {
                Ok(crate::components::storage::blobs::DependencyState::Failed) => {
                    return OutboxDispatchState::Ready;
                }
                Ok(crate::components::storage::blobs::DependencyState::Ready) => {
                    match blob.next_attempt_at_millis {
                        None => return OutboxDispatchState::Ready,
                        Some(ts) if ts <= now_millis => return OutboxDispatchState::Ready,
                        Some(ts) => {
                            min_wait = Some(min_wait.map_or(ts, |cur| cur.min(ts)));
                        }
                    }
                }
                Ok(crate::components::storage::blobs::DependencyState::Waiting) | Err(_) => {}
            }
        }
    }

    let next_outbox_retry: Option<i64> = conn
        .query_row(
            "SELECT MIN(next_attempt_at) FROM sync_outbox
             WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
               AND permission_epoch = ?4
               AND action != 'RegisterAccountDevice'
               AND coalesce(last_error, '') NOT IN ('\"NOT_FOUND\"','\"RESULT_EXPIRED\"')
               AND status IN ('retryable', 'unknown')
               AND next_attempt_at IS NOT NULL
               AND next_attempt_at > ?5",
            rusqlite::params![
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str(),
                s.permission_epoch,
                now_millis,
            ],
            |row| row.get(0),
        )
        .ok()
        .flatten();
    if let Some(ts) = next_outbox_retry {
        min_wait = Some(min_wait.map_or(ts, |cur| cur.min(ts)));
    }
    match min_wait {
        Some(ts) => OutboxDispatchState::WaitUntil(ts),
        None => OutboxDispatchState::Idle,
    }
}

fn outbox_dispatch_state(app: &AppHandle) -> OutboxDispatchState {
    let c = app.state::<Mutex<Connection>>();
    let Ok(conn) = c.lock() else {
        return OutboxDispatchState::Idle;
    };
    let Ok(Some(access)) = SqliteAccessStore.selected_access(&conn) else {
        return OutboxDispatchState::Idle;
    };
    if access.status != AccessStatus::Active {
        return OutboxDispatchState::Idle;
    }
    let now_millis = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    compute_outbox_dispatch_state(&conn, &access.context, now_millis)
}

pub fn start_watch(app: AppHandle) -> Result<()> {
    let state = app.state::<DesktopSession>();
    let mut current = state.watch.lock().map_err(|_| locked())?;

    if current.as_ref().is_some_and(|watch| {
        watch
            .task
            .as_ref()
            .is_some_and(|task| !task.inner().is_finished())
            && watch
                .outbox_task
                .as_ref()
                .is_some_and(|task| !task.inner().is_finished())
    }) {
        return Ok(());
    }

    current.take();

    let stop: Stop = Arc::new((Mutex::new(false), Condvar::new()));
    let signal = stop.clone();
    let outbox_signal = stop.clone();
    let outbox_notify = state.outbox_notify.clone();
    let task_outbox_notify = state.outbox_notify.clone();
    let outbox_app = app.clone();
    let app = app.clone();
    let outbox_task = tauri::async_runtime::spawn(async move {
        let debounce = std::time::Duration::from_millis(OUTBOX_DEBOUNCE_MS);
        let max_wait = std::time::Duration::from_millis(OUTBOX_MAX_WAIT_MS);
        let mut ready_retry_attempt: u32 = 0;

        loop {
            if *outbox_signal.0.lock().unwrap_or_else(|e| e.into_inner()) {
                break;
            }
            let mut should_debounce = true;
            match outbox_dispatch_state(&outbox_app) {
                OutboxDispatchState::WaitUntil(ts) => {
                    let now_millis = std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .map(|d| d.as_millis() as i64)
                        .unwrap_or(0);
                    let wait_ms = (ts - now_millis).clamp(200, 300_000) as u64;
                    if tokio::time::timeout(
                        std::time::Duration::from_millis(wait_ms),
                        outbox_notify.notified(),
                    )
                    .await
                    .is_err()
                    {
                        should_debounce = false;
                    }
                }
                OutboxDispatchState::Ready if ready_retry_attempt > 0 => {
                    let delay = reconnect_delay(
                        i64::from(ready_retry_attempt),
                        uuid::Uuid::now_v7().as_u128() as u64,
                    )
                    .min(60_000);
                    if tokio::time::timeout(
                        std::time::Duration::from_millis(delay),
                        outbox_notify.notified(),
                    )
                    .await
                    .is_err()
                    {
                        should_debounce = false;
                    }
                }
                OutboxDispatchState::Ready | OutboxDispatchState::Idle => {
                    ready_retry_attempt = 0;
                    outbox_notify.notified().await;
                }
            }

            if should_debounce {
                let deadline = tokio::time::Instant::now() + max_wait;
                loop {
                    let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
                    if remaining.is_zero() {
                        break;
                    }
                    let wait = debounce.min(remaining);
                    if tokio::time::timeout(wait, outbox_notify.notified())
                        .await
                        .is_err()
                    {
                        break;
                    }
                }
            }

            if *outbox_signal.0.lock().unwrap_or_else(|e| e.into_inner()) {
                break;
            }

            let state = outbox_app.state::<DesktopSession>();
            let _gate = state.gate.read().await;
            if *outbox_signal.0.lock().unwrap_or_else(|e| e.into_inner()) {
                break;
            }

            if !matches!(outbox_dispatch_state(&outbox_app), OutboxDispatchState::Ready) {
                ready_retry_attempt = 0;
                continue;
            }

            // Runs on SyncCoordinator's flight.gate without interrupting the live SSE stream.
            match run_cycle(&outbox_app, CycleTrigger::Outbox).await {
                Ok(report) if report.outcome == CycleOutcome::AccessDenied => {
                    if report.remote_code == Some(APICode::AuthenticationRequired) {
                        invalidate_credential_cache();
                    }
                    *outbox_signal.0.lock().unwrap_or_else(|e| e.into_inner()) = true;
                    outbox_signal.1.notify_all();
                    stop_watch_if(&outbox_app, &outbox_signal);
                    break;
                }
                Ok(report) if report.outcome == CycleOutcome::Complete => {
                    if matches!(outbox_dispatch_state(&outbox_app), OutboxDispatchState::Ready) {
                        ready_retry_attempt = ready_retry_attempt.saturating_add(1);
                    } else {
                        ready_retry_attempt = 0;
                    }
                }
                Ok(_) | Err(_) => {
                    ready_retry_attempt = ready_retry_attempt.saturating_add(1);
                }
            }
        }
    });
    let task = tauri::async_runtime::spawn(async move {
        let mut attempt = 0;

        loop {
            if *signal.0.lock().unwrap_or_else(|e| e.into_inner()) {
                break;
            }

            let result = {
                let session = app.state::<DesktopSession>();
                let _gate = session.gate.read().await;
                if *signal.0.lock().unwrap_or_else(|e| e.into_inner()) {
                    break;
                }
                run_cycle(
                    &app,
                    if attempt == 0 {
                        CycleTrigger::Startup
                    } else {
                        CycleTrigger::Reconnect
                    },
                )
                .await
            };

            if let Ok(report) = &result
                && report.outcome == CycleOutcome::AccessDenied
            {
                if report.remote_code == Some(APICode::AuthenticationRequired) {
                    invalidate_credential_cache();
                }
                *signal.0.lock().unwrap_or_else(|e| e.into_inner()) = true;
                signal.1.notify_all();
                task_outbox_notify.notify_one();
                stop_watch_if(&app, &signal);
                break;
            }

            if *signal.0.lock().unwrap_or_else(|e| e.into_inner()) {
                break;
            }

            let connection = async {
                let config = APIConfig::from_environment()?;
                let c = app.state::<Mutex<Connection>>();
                let cred = credential(&config, &c)?;
                let access = SqliteAccessStore
                    .selected_access(&*c.lock().map_err(|_| locked())?)?
                    .ok_or_else(|| NightingaleError::validation("sin cuenta activa"))?;
                if access.status != AccessStatus::Active {
                    return Err(NightingaleError::validation("cuenta sin acceso activo"));
                }
                let watched_context = access.context.clone();
                let http = app.state::<DesktopSession>().transport(&config)?;
                let coord = app.state::<SyncCoordinator>();
                let app_for_emit = app.clone();
                let outcome = SyncEngine {
                    coordinator: &coord,
                    http: &http,
                    database: &c,
                }
                .listen_once_with(&cred, &watched_context, &DesktopProjector, move || {
                    let _ = app_for_emit.emit(SYNC_UPDATED_EVENT, ());
                })
                .await?;
                Ok::<_, NightingaleError>((watched_context, outcome))
            }
            .await;

            if let Ok((watched_context, StreamOutcome::Revoked { auth_invalidated })) = connection {
                let effective_context = if let Ok(blobs_root) =
                    crate::components::storage::blobs::app_blobs_dir(&app)
                    && let Ok(mut conn) = app.state::<Mutex<Connection>>().lock()
                {
                    let _ = apply_stream_revocation(
                        &mut conn,
                        &blobs_root,
                        &watched_context,
                        auth_invalidated,
                    );
                    resolve_stream_revocation_context(&conn, &watched_context)
                } else {
                    if auth_invalidated {
                        invalidate_credential_cache();
                    }
                    crate::components::clinical_documents::application::artifacts_grants::purge_ephemeral_pdf_temp_dir();
                    app.state::<Mutex<Connection>>()
                        .lock()
                        .ok()
                        .map(|conn| resolve_stream_revocation_context(&conn, &watched_context))
                        .unwrap_or_else(|| watched_context.clone())
                };
                crate::components::voice::stop_and_purge_ephemeral_audio_async(&app).await;
                crate::components::ai_assistant::abort_and_cleanup_async(&app).await;
                let revoked_status = app
                    .state::<SyncCoordinator>()
                    .status(&app.state::<Mutex<Connection>>(), &effective_context)
                    .ok();
                record_stream_revocation_last(
                    &app.state::<DesktopSession>().last,
                    &effective_context,
                    revoked_status,
                    auth_invalidated,
                );
                *signal.0.lock().unwrap_or_else(|e| e.into_inner()) = true;
                signal.1.notify_all();
                task_outbox_notify.notify_one();
                stop_watch_if(&app, &signal);
                let _ = app.emit(ACCOUNT_CHANGED_EVENT, ());
                let _ = app.emit(SYNC_UPDATED_EVENT, ());
                break;
            }

            attempt += 1;
            let delay = reconnect_delay(attempt, uuid::Uuid::now_v7().as_u128() as u64);
            let signal = signal.clone();
            let stopped = tauri::async_runtime::spawn_blocking(move || {
                let lock = signal.0.lock().unwrap_or_else(|e| e.into_inner());
                let (lock, _) = signal
                    .1
                    .wait_timeout_while(
                        lock,
                        std::time::Duration::from_millis(delay),
                        |cancelled| !*cancelled,
                    )
                    .unwrap_or_else(|e| e.into_inner());
                *lock
            })
            .await
            .unwrap_or(true);

            if stopped {
                break;
            }
        }
    });

    *current = Some(Watch {
        stop,
        task: Some(task),
        outbox_task: Some(outbox_task),
    });

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        components::{
            identity::domain::{AccessRole, AccountAccess, IdentityContext},
            sync::{
                adapters::outbound::SqliteOperationStore, application::record_operation,
                domain::NewOperation,
            },
        },
        platform::sqlite::open,
        shared_kernel::id::OperationContext,
    };
    use serde_json::json;

    #[test]
    fn cached_selection_and_review_dto_preserve_scope_without_payload_or_remote_state() {
        let path = std::env::temp_dir().join(format!(
            "nightingale-desktop-{}.sqlite",
            uuid::Uuid::now_v7()
        ));
        let mut c = open(&path).unwrap();
        let scope:OperationContext=serde_json::from_value(json!({"accountId":"019a1234-0000-7000-8000-000000000001","userId":"019a1234-0000-7000-8000-000000000002","deviceId":"019a1234-0000-7000-8000-000000000003","permissionEpoch":1})).unwrap();
        let tx = c.transaction().unwrap();
        SqliteAccessStore
            .save_context(
                &tx,
                &IdentityContext {
                    issuer: "https://issuer.example".into(),
                    subject: "subject".into(),
                    user_id: scope.user_id.clone(),
                    selected_account_id: Some(scope.account_id.clone()),
                },
            )
            .unwrap();
        SqliteAccessStore
            .save_access(
                &tx,
                &AccountAccess {
                    context: scope.clone(),
                    role: AccessRole::Owner,
                    status: AccessStatus::Active,
                    allowed_actions: vec!["RegisterPatient".into()],
                    clinical_permissions: None,
                    clinical_document_permissions: None,
                    inventory_permissions: None,
                    billing_permissions: None,
                    checked_at_millis: 1,
                },
            )
            .unwrap();
        record_operation(
            &tx,
            &SqliteOperationStore,
            &UuidV7Generator,
            &SystemClock,
            NewOperation {
                context: scope.clone(),
                depends_on: vec![],
                action: "RegisterPatient".into(),
                entity_type: "patient_profile".into(),
                entity_key: json!("019a1234-0000-7000-8000-000000000010"),
                expected_version: 0,
                payload: json!({"fullName":"DO_NOT_EXPOSE"}),
                occurred_at_local: None,
            },
        )
        .unwrap();
        tx.commit().unwrap();
        c.execute("UPDATE sync_outbox SET status='conflict',last_error='\"VERSION_CONFLICT\"',result='DO_NOT_EXPOSE'",[]).unwrap();
        assert_eq!(
            SqliteAccessStore
                .selected_access(&c)
                .unwrap()
                .unwrap()
                .context,
            scope
        );
        let reviews = SqliteOperationStore.reviews(&c, &scope).unwrap();
        assert_eq!(reviews.len(), 1);
        let view = DesktopView {
            last_sync_at: None,
            reviews,
            configured: false,
            signed_in: true,
            user_id: Some(scope.user_id.clone()),
            account_id: Some(scope.account_id.clone()),
            access: Some(AccessStatus::Active),
            sync: None,
            outcome: None,
        };
        let value = serde_json::to_value(view).unwrap();
        assert!(value.get("signedIn").unwrap().as_bool().unwrap());
        assert_eq!(value["userId"], scope.user_id.as_str());
        assert_eq!(value["reviews"][0]["action"], "RegisterPatient");
        assert_eq!(value["reviews"][0]["entityType"], "patient_profile");
        assert_eq!(
            value["reviews"][0]["entityKey"],
            "019a1234-0000-7000-8000-000000000010"
        );
        assert!(value["reviews"][0]["createdAtMillis"].is_i64());
        let output = value.to_string();
        for word in ["DO_NOT_EXPOSE", "fullName", "payload", "result"] {
            assert!(!output.contains(word));
        }
        assert!(
            !serde_json::to_string(&failed("secret-token SQL private path"))
                .unwrap()
                .contains("secret-token")
        );
        let mut other = scope;
        other.permission_epoch = 2;
        other.account_id =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000099")).unwrap();
        assert!(SqliteOperationStore.reviews(&c, &other).unwrap().is_empty());
        drop(c);
        std::fs::remove_file(path).unwrap();
    }

    static CREDENTIAL_CACHE_TEST_LOCK: Mutex<()> = Mutex::new(());

    #[test]
    fn credential_cache_hits_and_invalidates() {
        let _guard = CREDENTIAL_CACHE_TEST_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let user_id: UserId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000002")).unwrap();
        let device_id: DeviceId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000003")).unwrap();
        invalidate_credential_cache();

        let original = DeviceCredential::from_cached(
            device_id.clone(),
            user_id.clone(),
            Secret::new("tok_cached".into()).unwrap(),
        );
        cache_credential(
            "https://api.example",
            "https://iss.example",
            "sub-1",
            &original,
        )
        .unwrap();

        let hit = cached_credential(
            "https://api.example",
            "https://iss.example",
            "sub-1",
            &user_id,
        )
        .unwrap()
        .expect("cache should hit");
        assert_eq!(hit.device_id, device_id);
        assert_eq!(hit.user_id, user_id);
        assert_eq!(hit.token.expose(), "tok_cached");

        assert!(
            cached_credential(
                "https://other.example",
                "https://iss.example",
                "sub-1",
                &user_id
            )
            .unwrap()
            .is_none()
        );

        invalidate_credential_cache();
        assert!(
            cached_credential(
                "https://api.example",
                "https://iss.example",
                "sub-1",
                &user_id
            )
            .unwrap()
            .is_none()
        );
    }

    #[test]
    fn blob_access_revocation_denies_sqlite_access_and_sets_remote_code() {
        let _guard = CREDENTIAL_CACHE_TEST_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let path = std::env::temp_dir().join(format!(
            "nightingale-blob-revocation-{}.sqlite",
            uuid::Uuid::now_v7()
        ));
        let mut conn = crate::platform::sqlite::open(&path).unwrap();
        let account_a: AccountId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000011")).unwrap();
        let account_b: AccountId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000012")).unwrap();
        let user_id: UserId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000021")).unwrap();
        let device_id: DeviceId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000031")).unwrap();

        let make_access = |account_id: AccountId| AccountAccess {
            context: OperationContext {
                account_id,
                user_id: user_id.clone(),
                device_id: device_id.clone(),
                permission_epoch: 3,
            },
            role: AccessRole::Owner,
            status: AccessStatus::Active,
            allowed_actions: vec!["CreateDiagnosticReport".into()],
            clinical_permissions: None,
            clinical_document_permissions: None,
            inventory_permissions: None,
            billing_permissions: None,
            checked_at_millis: 1000,
        };

        let tx = conn.transaction().unwrap();
        SqliteAccessStore
            .save_access(&tx, &make_access(account_a.clone()))
            .unwrap();
        SqliteAccessStore
            .save_access(&tx, &make_access(account_b.clone()))
            .unwrap();
        tx.commit().unwrap();

        let coord = SyncCoordinator::default();
        let db = Mutex::new(conn);
        let scope_a = OperationContext {
            account_id: account_a.clone(),
            user_id: user_id.clone(),
            device_id: device_id.clone(),
            permission_epoch: 3,
        };
        let status_a = coord.status(&db, &scope_a).unwrap();
        let mut conn = db.into_inner().unwrap();

        // (1) Account-scoped 403 denies only account_a and preserves account_b as Active.
        let mut report_403 = CycleReport {
            outcome: CycleOutcome::Complete,
            status: status_a.clone(),
            remote_code: None,
            local_code: None,
        };
        apply_blob_access_revocation(&mut conn, &mut report_403, false).unwrap();
        assert_eq!(report_403.outcome, CycleOutcome::AccessDenied);
        assert_eq!(report_403.remote_code, Some(APICode::PermissionDenied));
        let acc_a_after_403 = SqliteAccessStore
            .access(&conn, &account_a, &user_id, &device_id)
            .unwrap()
            .unwrap();
        assert_eq!(acc_a_after_403.status, AccessStatus::Inactive);
        assert!(acc_a_after_403.allowed_actions.is_empty());
        assert_eq!(
            SqliteAccessStore
                .access(&conn, &account_b, &user_id, &device_id)
                .unwrap()
                .unwrap()
                .status,
            AccessStatus::Active
        );

        // (2) User-wide 401 denies remaining account_b, clears credential cache, and sets AuthenticationRequired.
        let cred = DeviceCredential::from_cached(
            device_id.clone(),
            user_id.clone(),
            Secret::new("tok_blob_401".into()).unwrap(),
        );
        cache_credential("https://api.example", "https://iss.example", "sub-401", &cred).unwrap();
        let mut report_401 = CycleReport {
            outcome: CycleOutcome::Complete,
            status: status_a,
            remote_code: None,
            local_code: None,
        };
        apply_blob_access_revocation(&mut conn, &mut report_401, true).unwrap();
        assert_eq!(report_401.outcome, CycleOutcome::AccessDenied);
        assert_eq!(
            report_401.remote_code,
            Some(APICode::AuthenticationRequired)
        );
        let acc_b_after_401 = SqliteAccessStore
            .access(&conn, &account_b, &user_id, &device_id)
            .unwrap()
            .unwrap();
        assert_eq!(acc_b_after_401.status, AccessStatus::Inactive);
        assert!(acc_b_after_401.allowed_actions.is_empty());
        assert!(
            cached_credential("https://api.example", "https://iss.example", "sub-401", &user_id)
                .unwrap()
                .is_none()
        );

        drop(conn);
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn stream_revocation_isolates_account_blobs_and_invalidates_only_on_401() {
        use crate::components::storage::blobs::{
            EnqueueBlobInput, enqueue_blob_upload, get_pending_blob,
        };
        use sha2::{Digest, Sha256};

        let _guard = CREDENTIAL_CACHE_TEST_LOCK
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        invalidate_credential_cache();

        let id = uuid::Uuid::now_v7();
        let db_path = std::env::temp_dir().join(format!("nightingale-stream-rev-{id}.sqlite"));
        let blobs_root = std::env::temp_dir().join(format!("nightingale-stream-blobs-{id}"));
        std::fs::create_dir_all(&blobs_root).unwrap();
        let mut conn = crate::platform::sqlite::open(&db_path).unwrap();

        let account_a: AccountId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000101")).unwrap();
        let account_b: AccountId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000102")).unwrap();
        let account_other_user: AccountId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000103")).unwrap();
        let user_1: UserId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000201")).unwrap();
        let user_2: UserId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000202")).unwrap();
        let device_id: DeviceId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000301")).unwrap();

        let scope_a = OperationContext {
            account_id: account_a.clone(),
            user_id: user_1.clone(),
            device_id: device_id.clone(),
            permission_epoch: 1,
        };
        let scope_b = OperationContext {
            account_id: account_b.clone(),
            user_id: user_1.clone(),
            device_id: device_id.clone(),
            permission_epoch: 1,
        };
        let scope_other_user = OperationContext {
            account_id: account_other_user.clone(),
            user_id: user_2.clone(),
            device_id: device_id.clone(),
            permission_epoch: 1,
        };

        let patient_id = "019a1234-0000-7000-8000-000000000401";
        let report_id = "019a1234-0000-7000-8000-000000000501";
        let att_a = "019a1234-0000-7000-8000-000000000601";
        let att_b = "019a1234-0000-7000-8000-000000000602";
        let att_other = "019a1234-0000-7000-8000-000000000603";
        let bytes_a = b"%PDF-1.4 account A phi payload";
        let bytes_b = b"%PDF-1.4 account B phi payload";
        let bytes_other = b"%PDF-1.4 other user phi payload";
        let sha_a = format!("{:x}", Sha256::digest(bytes_a));
        let sha_b = format!("{:x}", Sha256::digest(bytes_b));
        let sha_other = format!("{:x}", Sha256::digest(bytes_other));

        enqueue_blob_upload(
            &mut conn,
            &blobs_root,
            &scope_a,
            EnqueueBlobInput {
                attachment_id: att_a,
                patient_id,
                report_id: Some(report_id),
                file_name: "a.pdf",
                content_type: "application/pdf",
                sha256: &sha_a,
                depends_on_operation_id: None,
                bytes: bytes_a,
                now_millis: 1000,
            },
        )
        .unwrap();
        enqueue_blob_upload(
            &mut conn,
            &blobs_root,
            &scope_b,
            EnqueueBlobInput {
                attachment_id: att_b,
                patient_id,
                report_id: Some(report_id),
                file_name: "b.pdf",
                content_type: "application/pdf",
                sha256: &sha_b,
                depends_on_operation_id: None,
                bytes: bytes_b,
                now_millis: 1000,
            },
        )
        .unwrap();
        enqueue_blob_upload(
            &mut conn,
            &blobs_root,
            &scope_other_user,
            EnqueueBlobInput {
                attachment_id: att_other,
                patient_id,
                report_id: Some(report_id),
                file_name: "other.pdf",
                content_type: "application/pdf",
                sha256: &sha_other,
                depends_on_operation_id: None,
                bytes: bytes_other,
                now_millis: 1000,
            },
        )
        .unwrap();

        let file_a = blobs_root
            .join(account_a.as_str())
            .join(format!("{att_a}.bin"));
        let file_b = blobs_root
            .join(account_b.as_str())
            .join(format!("{att_b}.bin"));
        let file_other = blobs_root
            .join(account_other_user.as_str())
            .join(format!("{att_other}.bin"));
        let orphan_tmp_b = blobs_root.join(account_b.as_str()).join("crash.tmp");
        std::fs::write(&orphan_tmp_b, b"stale partial phi").unwrap();
        assert!(file_a.exists());
        assert!(file_b.exists());
        assert!(orphan_tmp_b.exists());
        assert!(file_other.exists());

        let cred = DeviceCredential::from_cached(
            device_id.clone(),
            user_1.clone(),
            Secret::new("tok_sse_multi".into()).unwrap(),
        );
        cache_credential("https://api.example", "https://iss.example", "sub-sse", &cred).unwrap();

        // (1) Account-scoped revocation (403 / Notice::Revoked): purges only account_a,
        // preserves account_b, other user's blobs, and valid CREDENTIAL_CACHE.
        let purged_scoped =
            apply_stream_revocation(&mut conn, &blobs_root, &scope_a, false).unwrap();
        assert_eq!(purged_scoped, 1);
        assert!(get_pending_blob(&conn, &scope_a, att_a).unwrap().is_none());
        assert!(!file_a.exists());
        assert!(get_pending_blob(&conn, &scope_b, att_b).unwrap().is_some());
        assert!(file_b.exists());
        assert!(orphan_tmp_b.exists());
        assert_eq!(std::fs::read(&file_b).unwrap(), bytes_b);
        assert!(
            get_pending_blob(&conn, &scope_other_user, att_other)
                .unwrap()
                .is_some()
        );
        assert!(file_other.exists());
        assert!(
            cached_credential("https://api.example", "https://iss.example", "sub-sse", &user_1)
                .unwrap()
                .is_some(),
            "account-scoped SSE revocation must not invalidate valid device credentials"
        );

        // (2) Auth invalidation (401): purges all remaining blobs and residual .tmp files for
        // user_1 across accounts and invalidates CREDENTIAL_CACHE, while preserving user_2's blobs.
        let purged_auth =
            apply_stream_revocation(&mut conn, &blobs_root, &scope_a, true).unwrap();
        assert_eq!(purged_auth, 1);
        assert!(get_pending_blob(&conn, &scope_b, att_b).unwrap().is_none());
        assert!(!file_b.exists());
        assert!(
            !orphan_tmp_b.exists(),
            "401 purge must sweep residual temp files in user_1's emptied account directory even when user_2 has blobs"
        );
        assert!(
            cached_credential("https://api.example", "https://iss.example", "sub-sse", &user_1)
                .unwrap()
                .is_none(),
            "401 auth invalidation must clear CREDENTIAL_CACHE"
        );
        assert!(
            get_pending_blob(&conn, &scope_other_user, att_other)
                .unwrap()
                .is_some()
        );
        assert!(file_other.exists());

        // (3) DesktopSession.last updates stale Complete -> AccessDenied on SSE revocation
        // without clobbering another active account's report during account-scoped revocation.
        let coord = SyncCoordinator::default();
        let db = Mutex::new(conn);
        let status_a = coord.status(&db, &scope_a).unwrap();
        let status_b = coord.status(&db, &scope_b).unwrap();
        let last = Mutex::new(Some(CycleReport {
            outcome: CycleOutcome::Complete,
            status: status_a.clone(),
            remote_code: None,
            local_code: None,
        }));
        record_stream_revocation_last(&last, &scope_a, Some(status_a.clone()), false);
        let after_a = last.lock().unwrap().clone().unwrap();
        assert_eq!(after_a.outcome, CycleOutcome::AccessDenied);
        assert_eq!(after_a.remote_code, Some(APICode::PermissionDenied));

        *last.lock().unwrap() = Some(CycleReport {
            outcome: CycleOutcome::Complete,
            status: status_b.clone(),
            remote_code: None,
            local_code: None,
        });
        record_stream_revocation_last(&last, &scope_a, Some(status_a.clone()), false);
        assert_eq!(
            last.lock().unwrap().as_ref().unwrap().outcome,
            CycleOutcome::Complete,
            "account_a scoped revocation must not overwrite account_b's cycle report"
        );
        record_stream_revocation_last(&last, &scope_a, Some(status_a), true);
        let after_401 = last.lock().unwrap().clone().unwrap();
        assert_eq!(after_401.outcome, CycleOutcome::AccessDenied);
        assert_eq!(after_401.remote_code, Some(APICode::AuthenticationRequired));

        drop(db);
        let _ = std::fs::remove_file(&db_path);
        let _ = std::fs::remove_dir_all(&blobs_root);
    }

    #[test]
    fn stream_revocation_reloads_drifted_permission_epoch_and_updates_last() {
        let id = uuid::Uuid::now_v7();
        let db_path = std::env::temp_dir().join(format!("nightingale-stream-epoch-{id}.sqlite"));
        let mut conn = crate::platform::sqlite::open(&db_path).unwrap();

        let account_a: AccountId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000701")).unwrap();
        let account_b: AccountId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000702")).unwrap();
        let account_missing: AccountId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000703")).unwrap();
        let user_id: UserId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000801")).unwrap();
        let device_id: DeviceId =
            serde_json::from_value(json!("019a1234-0000-7000-8000-000000000901")).unwrap();

        let watched_epoch_1 = OperationContext {
            account_id: account_a.clone(),
            user_id: user_id.clone(),
            device_id: device_id.clone(),
            permission_epoch: 1,
        };
        let sqlite_epoch_2 = OperationContext {
            account_id: account_a.clone(),
            user_id: user_id.clone(),
            device_id: device_id.clone(),
            permission_epoch: 2,
        };
        let scope_b = OperationContext {
            account_id: account_b.clone(),
            user_id: user_id.clone(),
            device_id: device_id.clone(),
            permission_epoch: 1,
        };
        let missing_context = OperationContext {
            account_id: account_missing,
            user_id: user_id.clone(),
            device_id: device_id.clone(),
            permission_epoch: 1,
        };

        let tx = conn.transaction().unwrap();
        SqliteAccessStore
            .save_access(
                &tx,
                &AccountAccess {
                    context: sqlite_epoch_2.clone(),
                    role: AccessRole::Owner,
                    status: AccessStatus::Active,
                    allowed_actions: vec!["UploadReportAttachment".into()],
                    clinical_permissions: None,
                    clinical_document_permissions: None,
                    inventory_permissions: None,
                    billing_permissions: None,
                    checked_at_millis: 2000,
                },
            )
            .unwrap();
        SqliteAccessStore
            .deny_cached_access(&tx, &user_id, &device_id, Some(&account_a))
            .unwrap();
        tx.commit().unwrap();

        // Reloading from SQLite picks up permission_epoch 2 even though SSE opened on epoch 1.
        let effective_context = resolve_stream_revocation_context(&conn, &watched_epoch_1);
        assert_eq!(effective_context, sqlite_epoch_2);
        assert_eq!(
            resolve_stream_revocation_context(&conn, &missing_context),
            missing_context,
            "missing SQLite access row must fall back to watched_context"
        );

        let coord = SyncCoordinator::default();
        let db = Mutex::new(conn);
        let status_epoch_1 = coord.status(&db, &watched_epoch_1).unwrap();
        let status_epoch_2 = coord.status(&db, &effective_context).unwrap();
        let status_b = coord.status(&db, &scope_b).unwrap();

        // (1) DesktopSession.last held epoch 1; effective_context drifted to epoch 2.
        let last = Mutex::new(Some(CycleReport {
            outcome: CycleOutcome::Complete,
            status: status_epoch_1,
            remote_code: None,
            local_code: None,
        }));
        record_stream_revocation_last(&last, &effective_context, Some(status_epoch_2.clone()), false);
        let updated = last.lock().unwrap().clone().unwrap();
        assert_eq!(updated.outcome, CycleOutcome::AccessDenied);
        assert_eq!(updated.remote_code, Some(APICode::PermissionDenied));
        assert_eq!(
            updated.status.context, sqlite_epoch_2,
            "revoked CycleReport must carry the current SQLite permission_epoch for DesktopView"
        );

        // (2) DesktopSession.last held epoch 2; caller still passes watched_epoch_1.
        *last.lock().unwrap() = Some(CycleReport {
            outcome: CycleOutcome::Complete,
            status: status_epoch_2.clone(),
            remote_code: None,
            local_code: None,
        });
        record_stream_revocation_last(&last, &watched_epoch_1, Some(status_epoch_2.clone()), false);
        let updated_reverse = last.lock().unwrap().clone().unwrap();
        assert_eq!(updated_reverse.outcome, CycleOutcome::AccessDenied);
        assert_eq!(updated_reverse.remote_code, Some(APICode::PermissionDenied));
        assert_eq!(updated_reverse.status.context, sqlite_epoch_2);

        // (3) Different account in DesktopSession.last is still untouched on account-scoped revocation.
        *last.lock().unwrap() = Some(CycleReport {
            outcome: CycleOutcome::Complete,
            status: status_b,
            remote_code: None,
            local_code: None,
        });
        record_stream_revocation_last(&last, &effective_context, Some(status_epoch_2), false);
        assert_eq!(
            last.lock().unwrap().as_ref().unwrap().outcome,
            CycleOutcome::Complete
        );

        drop(db);
        let _ = std::fs::remove_file(&db_path);
    }
}

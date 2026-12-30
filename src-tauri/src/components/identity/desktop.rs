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
            let was_denied = matches!(
                &error,
                ActivationFailure::AccountUnavailable
                    | ActivationFailure::Credential(CredentialFailure::RecoveryRequired)
            ) || matches!(
                &error,
                ActivationFailure::Remote(err)
                    | ActivationFailure::Credential(CredentialFailure::Remote(err))
                    if matches!(err.status, Some(401 | 403))
            );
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
        let _ = app.emit(ACCOUNT_CHANGED_EVENT, ());
        return Err(NightingaleError::validation(
            "cuenta o instalación sin acceso",
        ));
    }

    invalidate_credential_cache();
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
    let _ = app.emit(ACCOUNT_CHANGED_EVENT, ());
    if APIConfig::from_environment().is_ok() {
        let _ = start_watch(app.clone());
    }

    Ok(selected)
}

#[tauri::command]
pub async fn identity_logout(app: AppHandle) -> Result<()> {
    let state = app.state::<DesktopSession>();
    let _gate = state.gate.write().await;
    stop_watch_join(&app).await?;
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
    }

    *state.last.lock().map_err(|_| locked())? = None;
    state.last_success.lock().map_err(|_| locked())?.take();
    state.pending_identity.lock().map_err(|_| locked())?.take();
    let _ = tokio::time::timeout(std::time::Duration::ZERO, state.outbox_notify.notified()).await;
    let _ = app.emit(ACCOUNT_CHANGED_EVENT, ());

    Ok(())
}

#[tauri::command]
pub async fn sync_now(app: AppHandle) -> Result<CycleReport> {
    let state = app.state::<DesktopSession>();
    let _gate = state.gate.read().await;
    let result = run_cycle(&app, CycleTrigger::Manual).await?;

    if result.outcome == CycleOutcome::Complete {
        start_watch(app.clone())?;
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
    let report = SyncEngine {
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
    *app.state::<DesktopSession>()
        .last
        .lock()
        .map_err(|_| locked())? = Some(report.clone());

    if report.outcome == CycleOutcome::Complete
        && let Some(time) = crate::platform::observability::timestamp()
    {
        *app.state::<DesktopSession>()
            .last_success
            .lock()
            .map_err(|_| locked())? = Some((report.status.context.clone(), time));
    }
    if report.outcome == CycleOutcome::AccessDenied {
        let _ = app.emit(ACCOUNT_CHANGED_EVENT, ());
    }
    let _ = app.emit(SYNC_UPDATED_EVENT, ());

    Ok(report)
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

enum OutboxDispatchState {
    Ready,
    WaitUntil(i64),
    Idle,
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
    let s = &access.context;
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
    let next_retry: Option<i64> = conn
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
    match next_retry {
        Some(ts) => OutboxDispatchState::WaitUntil(ts),
        None => OutboxDispatchState::Idle,
    }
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
                    invalidate_credential_cache();
                    *outbox_signal.0.lock().unwrap_or_else(|e| e.into_inner()) = true;
                    outbox_signal.1.notify_all();
                    stop_watch_if(&outbox_app, &outbox_signal);
                    break;
                }
                Ok(report) if report.outcome == CycleOutcome::Complete => {
                    ready_retry_attempt = 0;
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

            if matches!(
                result.as_ref().map(|r| r.outcome),
                Ok(CycleOutcome::AccessDenied)
            ) {
                invalidate_credential_cache();
                *signal.0.lock().unwrap_or_else(|e| e.into_inner()) = true;
                signal.1.notify_all();
                task_outbox_notify.notify_one();
                break;
            }

            let connection = async {
                let config = APIConfig::from_environment()?;
                let c = app.state::<Mutex<Connection>>();
                let cred = credential(&config, &c)?;
                let access = SqliteAccessStore
                    .selected_access(&*c.lock().map_err(|_| locked())?)?
                    .ok_or_else(|| NightingaleError::validation("sin cuenta activa"))?;
                let http = app.state::<DesktopSession>().transport(&config)?;
                let coord = app.state::<SyncCoordinator>();
                let app_for_emit = app.clone();
                SyncEngine {
                    coordinator: &coord,
                    http: &http,
                    database: &c,
                }
                .listen_once_with(&cred, &access.context, &DesktopProjector, move || {
                    let _ = app_for_emit.emit(SYNC_UPDATED_EVENT, ());
                })
                .await
            }
            .await;

            if matches!(connection, Ok(StreamOutcome::Revoked)) {
                invalidate_credential_cache();
                *signal.0.lock().unwrap_or_else(|e| e.into_inner()) = true;
                signal.1.notify_all();
                task_outbox_notify.notify_one();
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

    #[test]
    fn credential_cache_hits_and_invalidates() {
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
}

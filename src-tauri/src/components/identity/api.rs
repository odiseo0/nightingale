use super::domain::{
    AccessRole, AccessStatus, BillingPermissions, ClinicalDocumentPermissions, ClinicalPermissions,
    InventoryPermissions,
};
use crate::platform::http::{APICode, APIFailure, APIResponse, APIResult, APITransport};
use crate::platform::secrets::Secret;
use crate::shared_kernel::id::{AccountId, DeviceId, InvitationId, OperationId, UserId};
use reqwest::Method;
use serde::{Deserialize, Serialize};

#[derive(Default, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AuthorizationFlow {
    #[default]
    AuthorizationCode,
}

#[derive(Default, Deserialize)]
pub enum PkceMethod {
    #[default]
    S256,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthConfig {
    pub issuer: String,
    pub public_client_id: String,
    pub audience: String,
    #[serde(default)]
    pub authorization_flow: AuthorizationFlow,
    #[serde(default)]
    pub pkce_method: PkceMethod,
    #[serde(default)]
    pub authentication_mode: Option<String>,
    #[serde(default)]
    pub mfa_supported: bool,
    #[serde(default)]
    pub registration_supported: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceRegistration {
    pub device_name: String,
    pub client_version: String,
    pub local_schema_version: i64,
}

pub struct NativeLoginRequest {
    pub identifier: String,
    pub password: Secret,
    pub device_name: String,
    pub client_version: String,
    pub local_schema_version: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeLoginWire<'a> {
    identifier: &'a str,
    password: &'a str,
    device_name: &'a str,
    client_version: &'a str,
    local_schema_version: i64,
}

pub struct NativeRegisterRequest {
    pub full_name: String,
    pub email: String,
    pub username: String,
    pub password: Secret,
    pub device_name: String,
    pub client_version: String,
    pub local_schema_version: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeRegisterWire<'a> {
    full_name: &'a str,
    email: &'a str,
    username: &'a str,
    password: &'a str,
    device_name: &'a str,
    client_version: &'a str,
    local_schema_version: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InvitationStatus {
    Pending,
    Accepted,
    Revoked,
    Expired,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InvitationSummary {
    pub id: InvitationId,
    pub account_id: AccountId,
    #[serde(default)]
    pub account_display_name: Option<String>,
    #[serde(default)]
    pub invitee_user_id: Option<UserId>,
    #[serde(default)]
    pub has_redeem_code: bool,
    pub created_by_user_id: UserId,
    pub status: InvitationStatus,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
    pub expires_at: String,
    #[serde(default)]
    pub accepted_at: Option<String>,
    pub version: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InvitationAcceptWire<'a> {
    operation_id: &'a OperationId,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InvitationRedeemWire<'a> {
    operation_id: &'a OperationId,
    code: &'a str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InvitationAcceptanceStatus {
    Accepted,
    Duplicate,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InvitationAcceptanceResult {
    pub operation_id: OperationId,
    pub status: InvitationAcceptanceStatus,
    pub invitation_id: InvitationId,
    pub account_id: AccountId,
    pub membership_version: i64,
}

pub(crate) fn has_control_chars(value: &str) -> bool {
    value
        .chars()
        .any(|ch| (ch as u32) < 32 || (ch as u32) == 127)
}

pub(crate) fn is_valid_registration_email(normalized: &str) -> bool {
    let len = normalized.chars().count();
    if !(3..=254).contains(&len)
        || normalized
            .chars()
            .any(|ch| ch.is_whitespace() || (ch as u32) < 32 || (ch as u32) == 127)
    {
        return false;
    }

    let Some((local, domain)) = normalized.split_once('@') else {
        return false;
    };
    if domain.contains('@')
        || local.is_empty()
        || domain.is_empty()
        || local.len() > 64
        || domain.len() > 253
        || local.starts_with('.')
        || local.ends_with('.')
        || local.contains("..")
    {
        return false;
    }
    if !local.bytes().all(|b| {
        b.is_ascii_lowercase() || b.is_ascii_digit() || b".!#$%&'*+/=?^_`{|}~-".contains(&b)
    }) {
        return false;
    }

    let labels: Vec<&str> = domain.split('.').collect();
    if labels.len() < 2 {
        return false;
    }
    for label in &labels {
        let bytes = label.as_bytes();
        if bytes.is_empty()
            || bytes.len() > 63
            || !(bytes[0].is_ascii_lowercase() || bytes[0].is_ascii_digit())
            || !(bytes[bytes.len() - 1].is_ascii_lowercase()
                || bytes[bytes.len() - 1].is_ascii_digit())
            || !bytes
                .iter()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
        {
            return false;
        }
    }
    let tld = labels[labels.len() - 1];
    tld.len() >= 2 && !tld.bytes().all(|b| b.is_ascii_digit())
}

pub(crate) fn is_valid_registration_username(username: &str) -> bool {
    let trimmed = username.trim();
    let len = trimmed.chars().count();
    (3..=150).contains(&len)
        && trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._@+-".contains(&b))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMfaRequest {
    pub challenge_id: String,
    pub code: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeLoginAuthenticated {
    pub oidc_issuer: String,
    pub oidc_subject: String,
    pub display_name: String,
    pub credential: DeviceTokenIssued,
}

#[derive(Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum NativeLoginOutcome {
    #[serde(rename_all = "camelCase")]
    Authenticated {
        oidc_issuer: String,
        oidc_subject: String,
        display_name: String,
        credential: DeviceTokenIssued,
    },
    #[serde(rename_all = "camelCase")]
    MfaRequired {
        challenge_id: String,
        methods: Vec<String>,
        expires_at: String,
    },
}

#[derive(Default, Deserialize)]
pub enum TokenType {
    #[default]
    Bearer,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceTokenIssued {
    pub access_token: Secret,
    pub token_id: OperationId,
    pub device_id: DeviceId,
    pub user_id: UserId,
    pub issued_at: String,
    #[serde(default)]
    pub token_type: TokenType,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ActivityStatus {
    Active,
    Inactive,
}

#[derive(Deserialize)]
pub struct Page<T> {
    pub items: Vec<T>,
    pub total: u64,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountSummary {
    pub id: AccountId,
    pub display_name: String,
    pub status: ActivityStatus,
    pub role: AccessRole,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatePracticeRequest {
    pub display_name: String,
    pub professional_name: String,
    pub time_zone: String,
    pub location_name: String,
    pub location_address: String,
    pub location_country: String,
    pub location_state: String,
    pub location_city: String,
    #[serde(default)]
    pub enabled_specialty_modules: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedPractice {
    pub id: AccountId,
    pub display_name: String,
    pub status: ActivityStatus,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Me {
    pub user_id: UserId,
    pub display_name: String,
    pub status: ActivityStatus,
    pub oidc_issuer: String,
    pub oidc_subject: String,
    pub accounts: Page<AccountSummary>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountAccessResponse {
    pub account_id: AccountId,
    pub user_id: UserId,
    pub device_id: DeviceId,
    pub role: AccessRole,
    pub status: AccessStatus,
    pub permission_epoch: i64,
    pub allowed_actions: Vec<String>,
    pub clinical_permissions: ClinicalPermissions,
    #[serde(default)]
    pub clinical_document_permissions: Option<ClinicalDocumentPermissions>,
    #[serde(default)]
    pub inventory_permissions: Option<InventoryPermissions>,
    #[serde(default)]
    pub billing_permissions: Option<BillingPermissions>,
}

pub struct IdentityAPI<'a>(pub &'a APITransport);

impl IdentityAPI<'_> {
    pub async fn auth_config(&self) -> APIResult<APIResponse<AuthConfig>> {
        self.0
            .request(Method::GET, "v1/auth/config", None, None)
            .await
    }

    pub async fn issue_device_token(
        &self,
        oidc_access: &Secret,
        registration: &DeviceRegistration,
    ) -> APIResult<APIResponse<DeviceTokenIssued>> {
        if registration.device_name.is_empty()
            || registration.client_version.is_empty()
            || registration.local_schema_version < 1
        {
            return Err(APIFailure::local(APICode::ValidationError));
        }

        let body = serde_json::to_vec(registration)
            .map_err(|_| APIFailure::local(APICode::ValidationError))?;

        self.0
            .request(
                Method::POST,
                "v1/auth/device-tokens",
                Some(oidc_access),
                Some(body),
            )
            .await
    }

    pub async fn login_with_credentials(
        &self,
        request: &NativeLoginRequest,
    ) -> APIResult<APIResponse<NativeLoginOutcome>> {
        if request.identifier.trim().is_empty()
            || request.password.expose().is_empty()
            || request.device_name.trim().is_empty()
            || request.client_version.trim().is_empty()
            || request.local_schema_version < 1
        {
            return Err(APIFailure::local(APICode::ValidationError));
        }

        let wire = NativeLoginWire {
            identifier: &request.identifier,
            password: request.password.expose(),
            device_name: &request.device_name,
            client_version: &request.client_version,
            local_schema_version: request.local_schema_version,
        };
        let body =
            serde_json::to_vec(&wire).map_err(|_| APIFailure::local(APICode::ValidationError))?;

        self.0
            .request(Method::POST, "v1/auth/login", None, Some(body))
            .await
    }

    pub async fn complete_login_mfa(
        &self,
        request: &NativeMfaRequest,
    ) -> APIResult<APIResponse<NativeLoginAuthenticated>> {
        if request.challenge_id.trim().is_empty() || request.code.trim().is_empty() {
            return Err(APIFailure::local(APICode::ValidationError));
        }

        let body =
            serde_json::to_vec(request).map_err(|_| APIFailure::local(APICode::ValidationError))?;

        self.0
            .request(Method::POST, "v1/auth/login/mfa", None, Some(body))
            .await
    }

    pub async fn register_with_credentials(
        &self,
        request: &NativeRegisterRequest,
    ) -> APIResult<APIResponse<NativeLoginAuthenticated>> {
        let full_name = request.full_name.trim();
        let email = request.email.trim().to_ascii_lowercase();
        let username = request.username.trim().to_ascii_lowercase();
        let password = request.password.expose();
        let device_name = request.device_name.trim();
        let client_version = request.client_version.trim();

        let full_name_len = full_name.chars().count();
        let password_len = password.chars().count();
        let device_name_len = device_name.chars().count();
        let client_version_len = client_version.chars().count();

        if !(1..=150).contains(&full_name_len)
            || has_control_chars(full_name)
            || !is_valid_registration_email(&email)
            || !is_valid_registration_username(&username)
            || !(8..=1024).contains(&password_len)
            || password.trim().is_empty()
            || password.contains('\0')
            || !(1..=150).contains(&device_name_len)
            || has_control_chars(device_name)
            || !(1..=64).contains(&client_version_len)
            || has_control_chars(client_version)
            || !(1..=i32::MAX as i64).contains(&request.local_schema_version)
        {
            return Err(APIFailure::local(APICode::ValidationError));
        }

        let wire = NativeRegisterWire {
            full_name,
            email: &email,
            username: &username,
            password,
            device_name,
            client_version,
            local_schema_version: request.local_schema_version,
        };
        let body =
            serde_json::to_vec(&wire).map_err(|_| APIFailure::local(APICode::ValidationError))?;

        self.0
            .request(Method::POST, "v1/auth/register", None, Some(body))
            .await
    }

    pub async fn own_invitations(
        &self,
        token: &Secret,
        status: Option<&str>,
        page: u64,
        shows: u16,
    ) -> APIResult<APIResponse<Page<InvitationSummary>>> {
        if page == 0 || !(1..=500).contains(&shows) {
            return Err(APIFailure::local(APICode::ValidationError));
        }
        if let Some(status) = status
            && !matches!(status, "pending" | "accepted" | "revoked" | "expired")
        {
            return Err(APIFailure::local(APICode::ValidationError));
        }

        let page_str = page.to_string();
        let shows_str = shows.to_string();
        let mut query = vec![("page", page_str.as_str()), ("shows", shows_str.as_str())];
        if let Some(status) = status {
            query.push(("status", status));
        }

        self.0
            .request_with_query(Method::GET, "v1/me/invitations", Some(token), None, &query)
            .await
    }

    pub async fn accept_invitation(
        &self,
        token: &Secret,
        invitation_id: &InvitationId,
        operation_id: &OperationId,
    ) -> APIResult<APIResponse<InvitationAcceptanceResult>> {
        let body = serde_json::to_vec(&InvitationAcceptWire { operation_id })
            .map_err(|_| APIFailure::local(APICode::ValidationError))?;

        self.0
            .request(
                Method::POST,
                &format!("v1/me/invitations/{}/accept", invitation_id.as_str()),
                Some(token),
                Some(body),
            )
            .await
    }

    pub async fn redeem_invitation(
        &self,
        token: &Secret,
        code: &str,
        operation_id: &OperationId,
    ) -> APIResult<APIResponse<InvitationAcceptanceResult>> {
        let trimmed = code.trim();
        let len = trimmed.chars().count();
        if len == 0 || len > 128 || has_control_chars(trimmed) {
            return Err(APIFailure::local(APICode::ValidationError));
        }
        let body = serde_json::to_vec(&InvitationRedeemWire {
            operation_id,
            code: trimmed,
        })
        .map_err(|_| APIFailure::local(APICode::ValidationError))?;

        self.0
            .request(
                Method::POST,
                "v1/me/invitations/redeem",
                Some(token),
                Some(body),
            )
            .await
    }

    pub async fn me(&self, token: &Secret) -> APIResult<APIResponse<Me>> {
        self.0
            .request(Method::GET, "v1/me", Some(token), None)
            .await
    }

    pub async fn accounts(
        &self,
        token: &Secret,
        page: u64,
        shows: u16,
    ) -> APIResult<APIResponse<Page<AccountSummary>>> {
        if page == 0 || !(1..=500).contains(&shows) {
            return Err(APIFailure::local(APICode::ValidationError));
        }

        self.0
            .request(
                Method::GET,
                &format!("v1/accounts?page={page}&shows={shows}"),
                Some(token),
                None,
            )
            .await
    }

    pub async fn access(
        &self,
        token: &Secret,
        account: &AccountId,
    ) -> APIResult<APIResponse<AccountAccessResponse>> {
        self.0
            .request(
                Method::GET,
                &format!("v1/accounts/{}/access", account.as_str()),
                Some(token),
                None,
            )
            .await
    }

    pub async fn create_practice(
        &self,
        token: &Secret,
        request: &CreatePracticeRequest,
    ) -> APIResult<APIResponse<CreatedPractice>> {
        if request.display_name.trim().is_empty()
            || request.professional_name.trim().is_empty()
            || request.time_zone.trim().is_empty()
            || request.location_name.trim().is_empty()
            || request.location_address.trim().is_empty()
            || request.location_country.trim().is_empty()
            || request.location_state.trim().is_empty()
            || request.location_city.trim().is_empty()
        {
            return Err(APIFailure::local(APICode::ValidationError));
        }

        let body =
            serde_json::to_vec(request).map_err(|_| APIFailure::local(APICode::ValidationError))?;

        self.0
            .request(Method::POST, "v1/accounts", Some(token), Some(body))
            .await
    }

    pub async fn list_own_devices(
        &self,
        token: &Secret,
        page: u64,
        shows: u16,
    ) -> APIResult<APIResponse<Page<OwnDeviceSummary>>> {
        if page == 0 || !(1..=500).contains(&shows) {
            return Err(APIFailure::local(APICode::ValidationError));
        }
        let page_s = page.to_string();
        let shows_s = shows.to_string();
        self.0
            .request_with_query(
                Method::GET,
                "v1/me/devices",
                Some(token),
                None,
                &[("page", page_s.as_str()), ("shows", shows_s.as_str())],
            )
            .await
    }

    pub async fn revoke_own_device(
        &self,
        token: &Secret,
        device_id: &DeviceId,
    ) -> APIResult<Option<OperationId>> {
        self.0
            .request_empty(
                Method::POST,
                &format!("v1/me/devices/{}/revoke", device_id.as_str()),
                Some(token),
                None,
            )
            .await
    }

    pub async fn rotate_own_device_token(
        &self,
        token: &Secret,
        device_id: &DeviceId,
    ) -> APIResult<APIResponse<DeviceTokenIssued>> {
        self.0
            .request(
                Method::POST,
                &format!("v1/me/devices/{}/rotate-token", device_id.as_str()),
                Some(token),
                Some(b"{}".to_vec()),
            )
            .await
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnDeviceSummary {
    pub id: DeviceId,
    pub user_id: UserId,
    pub display_name: String,
    pub status: String,
    pub client_version: String,
    pub local_schema_version: i64,
    #[serde(default)]
    pub last_seen_at: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
    pub version: i64,
}

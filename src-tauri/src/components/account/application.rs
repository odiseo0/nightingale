//! Native account use cases and accepted-data queries.
use super::domain::{
    AccountDetailsPatch, AccountPolicy, AccountPolicyPatch, AccountStatus, AccountView, Preference,
    Preferences, SpecialtyModulesPatch,
};
use crate::components::identity::domain::{
    AccessRole, AccessStatus, AccountAccess, BillingPermissions, ClinicalDocumentPermissions,
    ClinicalPermissions, InventoryPermissions,
};
use crate::components::sync::domain::{CONTRACT_VERSION, OperationEnvelope};
use crate::shared_kernel::{
    IdGenerator, NightingaleError,
    id::{DeviceId, OperationContext, OperationId, UserId},
};
use serde::{Deserialize, Serialize};

pub type Result<T> = std::result::Result<T, AccountError>;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountError {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub operation_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub correlation_id: Option<String>,
}

impl AccountError {
    pub fn new(code: &str, message: &str) -> Self {
        Self {
            code: code.to_owned(),
            message: message.to_owned(),
            operation_id: None,
            correlation_id: None,
        }
    }
}

impl From<NightingaleError> for AccountError {
    fn from(error: NightingaleError) -> Self {
        let code = match error.code {
            crate::shared_kernel::error::ErrorCode::ValidationError => "VALIDATION_ERROR",
            crate::shared_kernel::error::ErrorCode::NotFound => "NOT_FOUND",
            crate::shared_kernel::error::ErrorCode::VersionConflict => "VERSION_CONFLICT",
            crate::shared_kernel::error::ErrorCode::IdempotencyConflict => "IDEMPOTENCY_CONFLICT",
            crate::shared_kernel::error::ErrorCode::TemporaryFailure => "TEMPORARY_FAILURE",
            crate::shared_kernel::error::ErrorCode::InternalError => "INTERNAL_ERROR",
        };
        Self::new(code, &error.message)
    }
}

/// Accepted values only. Consumers cannot read preferences or provisional data here.
pub trait AccountViewQuery {
    fn account_view(&self, scope: &OperationContext) -> Result<Option<AccountView>>;
    fn account_policy(&self, scope: &OperationContext) -> Result<Option<AccountPolicy>>;
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfessionalProfileView {
    pub professional_id: String,
    pub user_id: String,
    pub public_name: String,
    pub license_mpps: Option<String>,
    pub medical_board_number: Option<String>,
    pub specialty_title: Option<String>,
    pub professional_subtitle: Option<String>,
    pub status: String,
    pub version: i64,
    pub has_pending_change: bool,
}

pub trait AccountReadRepository: AccountViewQuery {
    fn preferences(&self, scope: &OperationContext) -> Result<Preferences>;

    fn professional_profile(
        &self,
        _access: &AccountAccess,
    ) -> Result<Option<ProfessionalProfileView>> {
        Ok(None)
    }

    /// The adapter commits one local transaction and never writes an Outbox item.
    fn set_preference(
        &mut self,
        scope: &OperationContext,
        preference: Preference,
    ) -> Result<Preferences>;
}

pub struct AccountScreen {
    pub viewer_role: AccessRole,
    pub account: Option<AccountView>,
    pub professional: Option<ProfessionalProfileView>,
    pub preferences: Preferences,
    pub can_manage: bool,
}

pub fn require_access(access: &AccountAccess) -> Result<()> {
    if access.status != AccessStatus::Active {
        return Err(AccountError::new(
            "PERMISSION_DENIED",
            "la cuenta no tiene acceso activo",
        ));
    }

    Ok(())
}

pub fn get_account_view(
    repository: &impl AccountReadRepository,
    access: &AccountAccess,
) -> Result<AccountScreen> {
    require_access(access)?;

    Ok(AccountScreen {
        viewer_role: access.role.clone(),
        account: repository.account_view(&access.context)?,
        professional: repository.professional_profile(access)?,
        preferences: repository.preferences(&access.context)?,
        can_manage: access.role == AccessRole::Owner
            && [
                "UpdateAccountDetails",
                "UpdateAccountPolicy",
                "SetAccountStatus",
            ]
            .iter()
            .all(|action| {
                access
                    .allowed_actions
                    .iter()
                    .any(|allowed| allowed == action)
            }),
    })
}

pub fn get_preferences(
    repository: &impl AccountReadRepository,
    access: &AccountAccess,
) -> Result<Preferences> {
    require_access(access)?;

    repository.preferences(&access.context)
}

pub fn set_preference(
    repository: &mut impl AccountReadRepository,
    access: &AccountAccess,
    preference: Preference,
) -> Result<Preferences> {
    require_access(access)?;

    repository.set_preference(&access.context, preference)
}

pub enum AccountChange {
    Details(AccountDetailsPatch),
    Policy(AccountPolicy),
    PolicyPatch(AccountPolicyPatch),
    SpecialtyModules(SpecialtyModulesPatch),
    Status(AccountStatus),
    MemberClinicalPermissions {
        user_id: UserId,
        permissions: ClinicalPermissions,
    },
    MemberClinicalDocumentPermissions {
        user_id: UserId,
        permissions: ClinicalDocumentPermissions,
    },
    MemberInventoryPermissions {
        user_id: UserId,
        permissions: InventoryPermissions,
    },
    MemberBillingPermissions {
        user_id: UserId,
        permissions: BillingPermissions,
    },
    MemberPermissionsBundle {
        user_id: UserId,
        patch: MemberPermissionsBundlePatch,
    },
    CreateInvitation {
        invitation_id: OperationId,
        invitee_user_id: UserId,
    },
    RevokeInvitation {
        invitation_id: OperationId,
    },
    SetMembershipStatus {
        user_id: UserId,
        status: AccountStatus,
    },
    RevokeAccountDevice {
        device_id: DeviceId,
    },
    RestoreAccountDevice {
        device_id: DeviceId,
    },
}

impl AccountChange {
    pub fn action(&self) -> &'static str {
        match self {
            Self::Details(_) => "UpdateAccountDetails",
            Self::Policy(_) | Self::PolicyPatch(_) => "UpdateAccountPolicy",
            Self::SpecialtyModules(_) => "UpdateAccountSpecialtyModules",
            Self::Status(_) => "SetAccountStatus",
            Self::MemberClinicalPermissions { .. } => "SetMemberClinicalPermissions",
            Self::MemberClinicalDocumentPermissions { .. } => {
                "SetMemberClinicalDocumentPermissions"
            }
            Self::MemberInventoryPermissions { .. } => "SetMemberInventoryPermissions",
            Self::MemberBillingPermissions { .. } => "SetMemberBillingPermissions",
            Self::MemberPermissionsBundle { .. } => "SetMemberPermissions",
            Self::CreateInvitation { .. } => "CreateInvitation",
            Self::RevokeInvitation { .. } => "RevokeInvitation",
            Self::SetMembershipStatus { .. } => "SetMembershipStatus",
            Self::RevokeAccountDevice { .. } => "RevokeAccountDevice",
            Self::RestoreAccountDevice { .. } => "RestoreAccountDevice",
        }
    }

    fn payload(&self) -> serde_json::Value {
        match self {
            Self::Details(patch) => serde_json::json!(patch.fields()),
            Self::Policy(policy) => {
                serde_json::json!({"noShowGraceMinutes": policy.no_show_grace_minutes()})
            }
            Self::PolicyPatch(patch) => patch.to_payload(),
            Self::SpecialtyModules(patch) => patch.to_payload(),
            Self::Status(status) => serde_json::json!({"status": status.as_str()}),
            Self::MemberClinicalPermissions { permissions, .. } => {
                serde_json::json!({"clinicalPermissions": permissions})
            }
            Self::MemberClinicalDocumentPermissions { permissions, .. } => {
                serde_json::json!({"clinicalDocumentPermissions": permissions})
            }
            Self::MemberInventoryPermissions { permissions, .. } => {
                serde_json::json!({"inventoryPermissions": permissions})
            }
            Self::MemberBillingPermissions { permissions, .. } => {
                serde_json::json!({"billingPermissions": permissions})
            }
            Self::MemberPermissionsBundle { patch, .. } => {
                serde_json::to_value(patch).unwrap_or_else(|_| serde_json::json!({}))
            }
            Self::CreateInvitation {
                invitee_user_id, ..
            } => serde_json::json!({"inviteeUserId": invitee_user_id}),
            Self::RevokeInvitation { .. }
            | Self::RevokeAccountDevice { .. }
            | Self::RestoreAccountDevice { .. } => serde_json::json!({}),
            Self::SetMembershipStatus { status, .. } => {
                serde_json::json!({"status": status.as_str()})
            }
        }
    }

    fn entity_key(&self, account: &crate::shared_kernel::id::AccountId) -> serde_json::Value {
        match self {
            Self::MemberClinicalPermissions { user_id, .. }
            | Self::MemberClinicalDocumentPermissions { user_id, .. }
            | Self::MemberInventoryPermissions { user_id, .. }
            | Self::MemberBillingPermissions { user_id, .. }
            | Self::MemberPermissionsBundle { user_id, .. }
            | Self::SetMembershipStatus { user_id, .. } => serde_json::json!(user_id),
            Self::CreateInvitation { invitation_id, .. }
            | Self::RevokeInvitation { invitation_id } => serde_json::json!(invitation_id),
            Self::RevokeAccountDevice { device_id } | Self::RestoreAccountDevice { device_id } => {
                serde_json::json!(device_id)
            }
            _ => serde_json::json!(account),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountMemberView {
    pub user_id: String,
    pub display_name: String,
    pub role: String,
    pub status: String,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberClinicalPermissionsView {
    pub user_id: String,
    pub clinical_permissions: ClinicalPermissions,
    pub membership_version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberInventoryPermissionsView {
    pub user_id: String,
    pub inventory_permissions: InventoryPermissions,
    pub membership_version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberBillingPermissionsView {
    pub user_id: String,
    pub billing_permissions: BillingPermissions,
    pub membership_version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberPermissionsBundleView {
    pub user_id: String,
    pub clinical_permissions: ClinicalPermissions,
    pub clinical_document_permissions: ClinicalDocumentPermissions,
    pub inventory_permissions: InventoryPermissions,
    pub billing_permissions: BillingPermissions,
    pub membership_version: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MemberPermissionsBundlePatch {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clinical_permissions: Option<ClinicalPermissions>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clinical_document_permissions: Option<ClinicalDocumentPermissions>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inventory_permissions: Option<InventoryPermissions>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub billing_permissions: Option<BillingPermissions>,
}

impl MemberPermissionsBundlePatch {
    pub fn is_empty(&self) -> bool {
        self.clinical_permissions.is_none()
            && self.clinical_document_permissions.is_none()
            && self.inventory_permissions.is_none()
            && self.billing_permissions.is_none()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InvitationCodeIssuedView {
    pub invitation: AccountInvitationView,
    #[serde(default)]
    pub redeem_code: Option<String>,
    #[serde(default)]
    pub duplicate: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountInvitationView {
    pub id: String,
    pub account_id: String,
    #[serde(default)]
    pub invitee_user_id: Option<String>,
    #[serde(default)]
    pub has_redeem_code: bool,
    pub created_by_user_id: String,
    pub status: String,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub expires_at: String,
    pub accepted_at: Option<String>,
    pub version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountDeviceView {
    pub device_id: String,
    pub display_name: String,
    pub status: String,
    pub client_version: String,
    pub local_schema_version: i64,
    pub last_seen_at: Option<String>,
    pub version: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountDevicesPage {
    pub items: Vec<AccountDeviceView>,
    pub total: u64,
    pub current_device_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountPage<T> {
    pub items: Vec<T>,
    pub total: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditEventView {
    pub id: String,
    pub account_id: Option<String>,
    pub actor_kind: String,
    pub actor_user_id: Option<String>,
    pub actor_device_id: Option<String>,
    pub operator_ref: Option<String>,
    pub action: String,
    pub object_type: String,
    pub object_key: serde_json::Value,
    pub outcome: String,
    pub operation_id: Option<String>,
    pub correlation_id: String,
    pub occurred_at: String,
}

#[derive(Debug, Clone)]
pub struct AuditEventsQuery {
    pub page: u64,
    pub shows: u16,
    pub from: Option<String>,
    pub until: Option<String>,
    pub action: Option<String>,
    pub object_type: Option<String>,
    pub object_id: Option<String>,
}

impl AuditEventsQuery {
    pub fn validate(&self) -> Result<()> {
        if !(1..=100_000).contains(&self.page) || !(1..=500).contains(&self.shows) {
            return Err(AccountError::new(
                "VALIDATION_ERROR",
                "parámetros de paginación inválidos",
            ));
        }

        let parsed_from = match self.from.as_deref() {
            Some(value) => Some(chrono::DateTime::parse_from_rfc3339(value).map_err(|_| {
                AccountError::new("VALIDATION_ERROR", "la fecha inicial no es válida")
            })?),
            None => None,
        };
        let parsed_until = match self.until.as_deref() {
            Some(value) => Some(chrono::DateTime::parse_from_rfc3339(value).map_err(|_| {
                AccountError::new("VALIDATION_ERROR", "la fecha final no es válida")
            })?),
            None => None,
        };
        if let (Some(from), Some(until)) = (parsed_from, parsed_until)
            && from >= until
        {
            return Err(AccountError::new(
                "VALIDATION_ERROR",
                "la fecha inicial debe ser anterior a la fecha final",
            ));
        }

        if let Some(action) = self.action.as_deref()
            && action.trim().is_empty()
        {
            return Err(AccountError::new(
                "VALIDATION_ERROR",
                "el filtro de acción no puede estar vacío",
            ));
        }
        if let Some(object_type) = self.object_type.as_deref()
            && object_type.trim().is_empty()
        {
            return Err(AccountError::new(
                "VALIDATION_ERROR",
                "el filtro de tipo de objeto no puede estar vacío",
            ));
        }
        if let Some(object_id) = self.object_id.as_deref() {
            crate::shared_kernel::id::canonical_uuid_v7(object_id).map_err(|_| {
                AccountError::new(
                    "VALIDATION_ERROR",
                    "el identificador de objeto no es válido",
                )
            })?;
        }

        Ok(())
    }
}

pub fn require_owner_read(access: &AccountAccess) -> Result<()> {
    require_access(access)?;
    if access.role != AccessRole::Owner {
        return Err(AccountError::new(
            "PERMISSION_DENIED",
            "la acción requiere permiso de propietario",
        ));
    }

    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MutationStatus {
    Accepted,
    Conflict,
    Rejected,
    RetryableFailure,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RefreshStatus {
    Requested,
    Failed,
    NotRequested,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountMutationResult {
    pub operation_id: OperationId,
    pub status: MutationStatus,
    pub entity_version: Option<i64>,
    pub code: Option<String>,
    pub refresh_status: RefreshStatus,
}

pub trait AccountOnlinePort {
    fn refresh_access(&self) -> impl std::future::Future<Output = Result<AccountAccess>> + Send;
    fn send(
        &self,
        operation: &OperationEnvelope,
    ) -> impl std::future::Future<Output = Result<AccountMutationResult>> + Send;
}

fn require_owner(access: &AccountAccess, action: &str) -> Result<()> {
    require_access(access)?;
    if access.role != AccessRole::Owner
        || !access
            .allowed_actions
            .iter()
            .any(|allowed| allowed == action)
    {
        return Err(AccountError::new(
            "PERMISSION_DENIED",
            "la acción requiere permiso de propietario",
        ));
    }

    Ok(())
}

async fn change_account(
    remote: &impl AccountOnlinePort,
    access: &AccountAccess,
    expected_version: i64,
    change: AccountChange,
    ids: &impl IdGenerator,
) -> Result<AccountMutationResult> {
    require_owner(access, change.action())?;
    if matches!(change, AccountChange::CreateInvitation { .. }) {
        if expected_version != 0 {
            return Err(AccountError::new(
                "VALIDATION_ERROR",
                "una invitación nueva requiere versión esperada 0",
            ));
        }
    } else if expected_version < 1 {
        return Err(AccountError::new(
            "VALIDATION_ERROR",
            "se requiere la versión aceptada de la cuenta",
        ));
    }

    let fresh = remote.refresh_access().await?;
    require_owner(&fresh, change.action())?;

    if fresh.context.account_id != access.context.account_id
        || fresh.context.user_id != access.context.user_id
        || fresh.context.device_id != access.context.device_id
    {
        return Err(AccountError::new(
            "PERMISSION_DENIED",
            "el acceso remoto no coincide con la sesión",
        ));
    }

    let operation = OperationEnvelope {
        operation_id: OperationId::try_from(ids.new_id().to_string())?,
        contract_version: CONTRACT_VERSION,
        action: change.action().to_owned(),
        entity_key: change.entity_key(&access.context.account_id),
        expected_version,
        payload: change.payload(),
        depends_on: vec![],
        occurred_at_local: None,
    };

    operation.canonical_json()?;

    // Each transport attempt uses the same in-memory envelope. This use case has
    // no storage port and cannot queue an online-only operation.
    for attempt in 0..2 {
        match remote.send(&operation).await {
            Ok(result) => return Ok(result),
            Err(mut error) => {
                error.operation_id = Some(operation.operation_id.as_str().to_owned());

                if attempt == 1
                    || !matches!(
                        error.code.as_str(),
                        "TEMPORARY_FAILURE" | "SERVICE_UNAVAILABLE" | "INVALID_RESPONSE"
                    )
                {
                    return Err(error);
                }
            }
        }
    }

    unreachable!("the second attempt always returns")
}

pub async fn update_account_details(
    remote: &impl AccountOnlinePort,
    access: &AccountAccess,
    expected_version: i64,
    patch: AccountDetailsPatch,
    ids: &impl IdGenerator,
) -> Result<AccountMutationResult> {
    change_account(
        remote,
        access,
        expected_version,
        AccountChange::Details(patch),
        ids,
    )
    .await
}

pub async fn update_account_policy(
    remote: &impl AccountOnlinePort,
    access: &AccountAccess,
    expected_version: i64,
    policy: AccountPolicy,
    ids: &impl IdGenerator,
) -> Result<AccountMutationResult> {
    change_account(
        remote,
        access,
        expected_version,
        AccountChange::Policy(policy),
        ids,
    )
    .await
}

pub async fn update_account_policy_patch(
    remote: &impl AccountOnlinePort,
    access: &AccountAccess,
    expected_version: i64,
    patch: AccountPolicyPatch,
    ids: &impl IdGenerator,
) -> Result<AccountMutationResult> {
    change_account(
        remote,
        access,
        expected_version,
        AccountChange::PolicyPatch(patch),
        ids,
    )
    .await
}

pub async fn update_account_specialty_modules(
    remote: &impl AccountOnlinePort,
    access: &AccountAccess,
    expected_version: i64,
    patch: SpecialtyModulesPatch,
    ids: &impl IdGenerator,
) -> Result<AccountMutationResult> {
    change_account(
        remote,
        access,
        expected_version,
        AccountChange::SpecialtyModules(patch),
        ids,
    )
    .await
}

pub async fn create_invitation(
    remote: &impl AccountOnlinePort,
    access: &AccountAccess,
    invitee_user_id: UserId,
    ids: &impl IdGenerator,
) -> Result<AccountMutationResult> {
    let invitation_id = OperationId::try_from(ids.new_id().to_string())?;
    change_account(
        remote,
        access,
        0,
        AccountChange::CreateInvitation {
            invitation_id,
            invitee_user_id,
        },
        ids,
    )
    .await
}

pub async fn revoke_invitation(
    remote: &impl AccountOnlinePort,
    access: &AccountAccess,
    invitation_id: OperationId,
    expected_version: i64,
    ids: &impl IdGenerator,
) -> Result<AccountMutationResult> {
    change_account(
        remote,
        access,
        expected_version,
        AccountChange::RevokeInvitation { invitation_id },
        ids,
    )
    .await
}

pub async fn set_membership_status(
    remote: &impl AccountOnlinePort,
    access: &AccountAccess,
    user_id: UserId,
    expected_version: i64,
    status: AccountStatus,
    ids: &impl IdGenerator,
) -> Result<AccountMutationResult> {
    change_account(
        remote,
        access,
        expected_version,
        AccountChange::SetMembershipStatus { user_id, status },
        ids,
    )
    .await
}

pub async fn revoke_account_device(
    remote: &impl AccountOnlinePort,
    access: &AccountAccess,
    device_id: DeviceId,
    expected_version: i64,
    ids: &impl IdGenerator,
) -> Result<AccountMutationResult> {
    change_account(
        remote,
        access,
        expected_version,
        AccountChange::RevokeAccountDevice { device_id },
        ids,
    )
    .await
}

pub async fn restore_account_device(
    remote: &impl AccountOnlinePort,
    access: &AccountAccess,
    device_id: DeviceId,
    expected_version: i64,
    ids: &impl IdGenerator,
) -> Result<AccountMutationResult> {
    change_account(
        remote,
        access,
        expected_version,
        AccountChange::RestoreAccountDevice { device_id },
        ids,
    )
    .await
}

pub async fn set_account_status(
    remote: &impl AccountOnlinePort,
    access: &AccountAccess,
    expected_version: i64,
    status: AccountStatus,
    ids: &impl IdGenerator,
) -> Result<AccountMutationResult> {
    change_account(
        remote,
        access,
        expected_version,
        AccountChange::Status(status),
        ids,
    )
    .await
}

pub async fn set_member_clinical_document_permissions(
    remote: &impl AccountOnlinePort,
    access: &AccountAccess,
    user_id: UserId,
    expected_membership_version: i64,
    permissions: ClinicalDocumentPermissions,
    ids: &impl IdGenerator,
) -> Result<AccountMutationResult> {
    change_account(
        remote,
        access,
        expected_membership_version,
        AccountChange::MemberClinicalDocumentPermissions {
            user_id,
            permissions,
        },
        ids,
    )
    .await
}

pub async fn set_member_inventory_permissions(
    remote: &impl AccountOnlinePort,
    access: &AccountAccess,
    user_id: UserId,
    expected_membership_version: i64,
    permissions: InventoryPermissions,
    ids: &impl IdGenerator,
) -> Result<AccountMutationResult> {
    change_account(
        remote,
        access,
        expected_membership_version,
        AccountChange::MemberInventoryPermissions {
            user_id,
            permissions,
        },
        ids,
    )
    .await
}

pub async fn set_member_billing_permissions(
    remote: &impl AccountOnlinePort,
    access: &AccountAccess,
    user_id: UserId,
    expected_membership_version: i64,
    permissions: BillingPermissions,
    ids: &impl IdGenerator,
) -> Result<AccountMutationResult> {
    change_account(
        remote,
        access,
        expected_membership_version,
        AccountChange::MemberBillingPermissions {
            user_id,
            permissions,
        },
        ids,
    )
    .await
}

pub async fn set_member_clinical_permissions(
    remote: &impl AccountOnlinePort,
    access: &AccountAccess,
    user_id: crate::shared_kernel::id::UserId,
    expected_membership_version: i64,
    permissions: ClinicalPermissions,
    ids: &impl IdGenerator,
) -> Result<AccountMutationResult> {
    change_account(
        remote,
        access,
        expected_membership_version,
        AccountChange::MemberClinicalPermissions {
            user_id,
            permissions,
        },
        ids,
    )
    .await
}

pub async fn set_member_permissions_bundle(
    remote: &impl AccountOnlinePort,
    access: &AccountAccess,
    user_id: UserId,
    expected_membership_version: i64,
    patch: MemberPermissionsBundlePatch,
    ids: &impl IdGenerator,
) -> Result<AccountMutationResult> {
    if patch.is_empty() {
        return Err(AccountError::new(
            "VALIDATION_ERROR",
            "seleccione al menos un grupo de permisos para actualizar",
        ));
    }
    change_account(
        remote,
        access,
        expected_membership_version,
        AccountChange::MemberPermissionsBundle { user_id, patch },
        ids,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::components::account::domain::{
        OnboardingState, OnboardingToursCompleted, OnboardingWelcomeStatus, Theme,
    };

    #[derive(Default)]
    struct Fake {
        preferences: Preferences,
        writes: usize,
    }

    impl AccountViewQuery for Fake {
        fn account_view(&self, _: &OperationContext) -> Result<Option<AccountView>> {
            Ok(None)
        }

        fn account_policy(&self, _: &OperationContext) -> Result<Option<AccountPolicy>> {
            Ok(None)
        }
    }

    impl AccountReadRepository for Fake {
        fn preferences(&self, _: &OperationContext) -> Result<Preferences> {
            Ok(self.preferences)
        }
        fn set_preference(
            &mut self,
            _: &OperationContext,
            preference: Preference,
        ) -> Result<Preferences> {
            self.writes += 1;
            self.preferences.apply(preference);
            Ok(self.preferences)
        }
    }

    pub(super) fn access() -> AccountAccess {
        AccountAccess {
            context: OperationContext {
                account_id: "019a1234-0000-7000-8000-000000000001"
                    .to_owned()
                    .try_into()
                    .unwrap(),
                user_id: "019a1234-0000-7000-8000-000000000002"
                    .to_owned()
                    .try_into()
                    .unwrap(),
                device_id: "019a1234-0000-7000-8000-000000000003"
                    .to_owned()
                    .try_into()
                    .unwrap(),
                permission_epoch: 1,
            },
            role: AccessRole::Assistant,
            status: AccessStatus::Active,
            allowed_actions: vec![],
            clinical_permissions: None,
            clinical_document_permissions: None,
            inventory_permissions: None,
            billing_permissions: None,
            checked_at_millis: 1,
        }
    }

    #[test]
    fn local_use_cases_need_no_network_and_allow_assistant_preferences() {
        let mut repository = Fake::default();
        let access = access();
        let view = get_account_view(&repository, &access).unwrap();
        assert!(view.account.is_none());
        assert!(!view.can_manage);
        assert_eq!(
            get_preferences(&repository, &access).unwrap(),
            Preferences::default()
        );
        assert_eq!(
            set_preference(&mut repository, &access, Preference::Theme(Theme::Dark))
                .unwrap()
                .theme,
            Theme::Dark
        );
        let custom_onboarding = OnboardingState {
            welcome_status: OnboardingWelcomeStatus::Completed,
            banner_dismissed: true,
            tours: OnboardingToursCompleted {
                agenda: true,
                ..Default::default()
            },
            ..Default::default()
        };
        let after_onboarding = set_preference(
            &mut repository,
            &access,
            Preference::OnboardingState(custom_onboarding),
        )
        .unwrap();
        assert_eq!(after_onboarding.onboarding_state, custom_onboarding);
        assert_eq!(repository.writes, 2);
    }

    #[test]
    fn revoked_access_cannot_read_or_write_local_account_data() {
        let mut repository = Fake::default();
        let mut access = access();
        access.status = AccessStatus::Revoked;
        assert_eq!(
            get_preferences(&repository, &access).unwrap_err().code,
            "PERMISSION_DENIED"
        );
        assert!(get_account_view(&repository, &access).is_err());
        assert!(set_preference(&mut repository, &access, Preference::Theme(Theme::Dark)).is_err());
        assert!(
            set_preference(
                &mut repository,
                &access,
                Preference::OnboardingState(OnboardingState::default())
            )
            .is_err()
        );
        assert_eq!(repository.writes, 0);
    }
}

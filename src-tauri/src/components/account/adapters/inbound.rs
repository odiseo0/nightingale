//! Specific account commands. IPC never accepts a cloud scope or envelope.
use super::super::{
    application::{
        self, AccountChange, AccountDevicesPage, AccountError, AccountInvitationView,
        AccountMemberView, AccountMutationResult, AccountPage, AuditEventView, AuditEventsQuery,
        InvitationCodeIssuedView, MemberBillingPermissionsView, MemberClinicalPermissionsView,
        MemberInventoryPermissionsView, MemberPermissionsBundlePatch, MemberPermissionsBundleView,
        Result,
    },
    domain::{
        AccountDetailsPatch, AccountPolicyPatch, AccountStatus, AccountView, HourFormat,
        OnboardingState, Preference, PreferenceKey, Preferences, SpecialtyModule,
        SpecialtyModulesPatch, Theme,
    },
};
use super::{desktop, outbound::SqliteAccountRepository};
use crate::{
    components::identity::{
        domain::{
            AccessRole, AccountAccess, BillingPermissions, ClinicalDocumentPermissions,
            ClinicalPermissions, InventoryPermissions,
        },
        repository::SqliteAccessStore,
    },
    shared_kernel::{
        SystemClock, UuidV7Generator,
        id::{DeviceId, InvitationId, OperationId, UserId},
    },
};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, sync::Mutex};
use tauri::{AppHandle, State};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreferencesDto {
    pub theme: String,
    pub services_show_inactive: bool,
    pub hour_format: String,
    pub onboarding_state: OnboardingState,
}

impl From<Preferences> for PreferencesDto {
    fn from(value: Preferences) -> Self {
        Self {
            theme: value.theme.as_str().to_owned(),
            services_show_inactive: value.services_show_inactive,
            hour_format: value.hour_format.as_str().to_owned(),
            onboarding_state: value.onboarding_state,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountPolicyDto {
    pub no_show_grace_minutes: i64,
    pub reminders_enabled: bool,
    pub reminder_include_appointment_link: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountViewDto {
    pub account_id: String,
    pub display_name: String,
    pub time_zone: String,
    pub location_name: String,
    pub location_address: String,
    pub location_city: String,
    pub location_state: String,
    pub location_country: String,
    pub policy: AccountPolicyDto,
    pub status: String,
    pub enabled_specialty_modules: Vec<String>,
    pub version: i64,
    pub updated_at: Option<String>,
}

impl From<AccountView> for AccountViewDto {
    fn from(view: AccountView) -> Self {
        Self {
            account_id: view.account_id.as_str().to_owned(),
            display_name: view.display_name,
            time_zone: view.time_zone,
            location_name: view.location_name,
            location_address: view.location_address,
            location_city: view.location_city,
            location_state: view.location_state,
            location_country: view.location_country,
            policy: AccountPolicyDto {
                no_show_grace_minutes: view.policy.no_show_grace_minutes(),
                reminders_enabled: view.policy.reminders_enabled(),
                reminder_include_appointment_link: view.policy.reminder_include_appointment_link(),
            },
            status: view.status.as_str().to_owned(),
            enabled_specialty_modules: view
                .enabled_specialty_modules
                .into_iter()
                .map(|m| m.as_str().to_owned())
                .collect(),
            version: view.version,
            updated_at: view.updated_at,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountScreenDto {
    pub viewer_role: AccessRole,
    pub account: Option<AccountViewDto>,
    pub professional: Option<application::ProfessionalProfileView>,
    pub preferences: PreferencesDto,
    pub can_manage: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PreferenceRequest {
    pub key: String,
    pub value: serde_json::Value,
}

impl PreferenceRequest {
    fn preference(self) -> Result<Preference> {
        match PreferenceKey::try_from(self.key.as_str())? {
            PreferenceKey::Theme => Ok(Preference::Theme(Theme::try_from(
                self.value.as_str().ok_or_else(|| {
                    AccountError::new("VALIDATION_ERROR", "el tema debe ser texto")
                })?,
            )?)),
            PreferenceKey::ServicesShowInactive => Ok(Preference::ServicesShowInactive(
                self.value.as_bool().ok_or_else(|| {
                    AccountError::new("VALIDATION_ERROR", "la preferencia debe ser booleana")
                })?,
            )),
            PreferenceKey::HourFormat => Ok(Preference::HourFormat(HourFormat::try_from(
                self.value.as_str().ok_or_else(|| {
                    AccountError::new("VALIDATION_ERROR", "el formato de hora debe ser texto")
                })?,
            )?)),
            PreferenceKey::OnboardingState => {
                let state: OnboardingState = serde_json::from_value(self.value).map_err(|_| {
                    AccountError::new("VALIDATION_ERROR", "estado de onboarding inválido")
                })?;
                Ok(Preference::OnboardingState(state.validate()?))
            }
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DetailsRequest {
    pub expected_version: i64,
    pub patch: BTreeMap<String, String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PolicyRequest {
    pub expected_version: i64,
    #[serde(default)]
    pub no_show_grace_minutes: Option<i64>,
    #[serde(default)]
    pub reminders_enabled: Option<bool>,
    #[serde(default)]
    pub reminder_include_appointment_link: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StatusRequest {
    pub expected_version: i64,
    pub status: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SpecialtyModulesRequest {
    pub expected_version: i64,
    pub enabled_specialty_modules: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MemberClinicalPermissionsRequest {
    pub user_id: UserId,
    pub expected_membership_version: i64,
    pub clinical_permissions: ClinicalPermissions,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MemberClinicalDocumentPermissionsRequest {
    pub user_id: UserId,
    pub expected_membership_version: i64,
    pub clinical_document_permissions: ClinicalDocumentPermissions,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MemberInventoryPermissionsRequest {
    pub user_id: UserId,
    pub expected_membership_version: i64,
    pub inventory_permissions: InventoryPermissions,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MemberBillingPermissionsRequest {
    pub user_id: UserId,
    pub expected_membership_version: i64,
    pub billing_permissions: BillingPermissions,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MemberPermissionsBundleRequest {
    pub user_id: UserId,
    pub expected_membership_version: i64,
    #[serde(default)]
    pub clinical_permissions: Option<ClinicalPermissions>,
    #[serde(default)]
    pub clinical_document_permissions: Option<ClinicalDocumentPermissions>,
    #[serde(default)]
    pub inventory_permissions: Option<InventoryPermissions>,
    #[serde(default)]
    pub billing_permissions: Option<BillingPermissions>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateInvitationCodeRequest {
    #[serde(default)]
    pub invitation_id: Option<InvitationId>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PageRequest {
    #[serde(default = "default_page")]
    pub page: u64,
    #[serde(default = "default_shows")]
    pub shows: u16,
}

fn default_page() -> u64 {
    1
}

fn default_shows() -> u16 {
    100
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InvitationPageRequest {
    #[serde(default = "default_page")]
    pub page: u64,
    #[serde(default = "default_shows")]
    pub shows: u16,
    #[serde(default)]
    pub status: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UserIdRequest {
    pub user_id: UserId,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateInvitationRequest {
    pub invitee_user_id: UserId,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RevokeInvitationRequest {
    pub invitation_id: OperationId,
    pub expected_version: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MembershipStatusRequest {
    pub user_id: UserId,
    pub expected_version: i64,
    pub status: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeviceVersionRequest {
    pub device_id: DeviceId,
    pub expected_version: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OperationIdRequest {
    pub operation_id: OperationId,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AuditEventsRequest {
    #[serde(default = "default_page")]
    pub page: u64,
    #[serde(default = "default_audit_shows_req")]
    pub shows: u16,
    #[serde(default)]
    pub from: Option<String>,
    #[serde(default)]
    pub until: Option<String>,
    #[serde(default)]
    pub action: Option<String>,
    #[serde(default)]
    pub object_type: Option<String>,
    #[serde(default)]
    pub object_id: Option<String>,
}

impl Default for AuditEventsRequest {
    fn default() -> Self {
        Self {
            page: default_page(),
            shows: default_audit_shows_req(),
            from: None,
            until: None,
            action: None,
            object_type: None,
            object_id: None,
        }
    }
}

fn default_audit_shows_req() -> u16 {
    50
}

fn selected_access(connection: &Connection) -> Result<AccountAccess> {
    SqliteAccessStore
        .selected_access(connection)?
        .ok_or_else(|| {
            AccountError::new(
                "AUTHENTICATION_REQUIRED",
                "inicie sesión y elija una cuenta",
            )
        })
}

fn locked() -> AccountError {
    AccountError::new("INTERNAL_ERROR", "base local no disponible")
}

fn read_view(connection: &mut Connection) -> Result<AccountScreenDto> {
    let access = selected_access(connection)?;
    let repository = SqliteAccountRepository {
        connection,
        clock: &SystemClock,
    };
    let screen = application::get_account_view(&repository, &access)?;

    Ok(AccountScreenDto {
        viewer_role: screen.viewer_role,
        account: screen.account.map(Into::into),
        professional: screen.professional,
        preferences: screen.preferences.into(),
        can_manage: screen.can_manage,
    })
}

#[tauri::command]
pub fn account_get_view(connection: State<Mutex<Connection>>) -> Result<AccountScreenDto> {
    read_view(&mut *connection.lock().map_err(|_| locked())?)
}

#[tauri::command]
pub fn account_get_preferences(connection: State<Mutex<Connection>>) -> Result<PreferencesDto> {
    let mut connection = connection.lock().map_err(|_| locked())?;
    let access = selected_access(&connection)?;
    let repository = SqliteAccountRepository {
        connection: &mut connection,
        clock: &SystemClock,
    };

    Ok(application::get_preferences(&repository, &access)?.into())
}

#[tauri::command]
pub fn account_set_preference(
    connection: State<Mutex<Connection>>,
    request: PreferenceRequest,
) -> Result<PreferencesDto> {
    let preference = request.preference()?;
    let mut connection = connection.lock().map_err(|_| locked())?;
    let access = selected_access(&connection)?;
    let mut repository = SqliteAccountRepository {
        connection: &mut connection,
        clock: &SystemClock,
    };

    Ok(application::set_preference(&mut repository, &access, preference)?.into())
}

#[tauri::command]
pub async fn account_update_details(
    app: AppHandle,
    request: DetailsRequest,
) -> Result<AccountMutationResult> {
    desktop::execute(
        app,
        request.expected_version,
        AccountChange::Details(AccountDetailsPatch::new(request.patch)?),
    )
    .await
}

#[tauri::command]
pub async fn account_update_policy(
    app: AppHandle,
    request: PolicyRequest,
) -> Result<AccountMutationResult> {
    desktop::execute(
        app,
        request.expected_version,
        AccountChange::PolicyPatch(AccountPolicyPatch::new(
            request.no_show_grace_minutes,
            request.reminders_enabled,
            request.reminder_include_appointment_link,
        )?),
    )
    .await
}

#[tauri::command]
pub async fn account_set_status(
    app: AppHandle,
    request: StatusRequest,
) -> Result<AccountMutationResult> {
    desktop::execute(
        app,
        request.expected_version,
        AccountChange::Status(AccountStatus::try_from(request.status.as_str())?),
    )
    .await
}

#[tauri::command]
pub async fn account_update_specialty_modules(
    app: AppHandle,
    request: SpecialtyModulesRequest,
) -> Result<AccountMutationResult> {
    let modules = request
        .enabled_specialty_modules
        .iter()
        .map(|item| SpecialtyModule::try_from(item.as_str()))
        .collect::<crate::shared_kernel::Result<Vec<_>>>()?;
    desktop::execute(
        app,
        request.expected_version,
        AccountChange::SpecialtyModules(SpecialtyModulesPatch::new(modules)?),
    )
    .await
}

#[tauri::command]
pub async fn account_set_member_clinical_permissions(
    app: AppHandle,
    request: MemberClinicalPermissionsRequest,
) -> Result<AccountMutationResult> {
    desktop::execute(
        app,
        request.expected_membership_version,
        AccountChange::MemberClinicalPermissions {
            user_id: request.user_id,
            permissions: request.clinical_permissions,
        },
    )
    .await
}

#[tauri::command]
pub async fn account_set_member_clinical_document_permissions(
    app: AppHandle,
    request: MemberClinicalDocumentPermissionsRequest,
) -> Result<AccountMutationResult> {
    desktop::execute(
        app,
        request.expected_membership_version,
        AccountChange::MemberClinicalDocumentPermissions {
            user_id: request.user_id,
            permissions: request.clinical_document_permissions,
        },
    )
    .await
}

#[tauri::command]
pub async fn account_set_member_inventory_permissions(
    app: AppHandle,
    request: MemberInventoryPermissionsRequest,
) -> Result<AccountMutationResult> {
    desktop::execute(
        app,
        request.expected_membership_version,
        AccountChange::MemberInventoryPermissions {
            user_id: request.user_id,
            permissions: request.inventory_permissions,
        },
    )
    .await
}

#[tauri::command]
pub async fn account_set_member_billing_permissions(
    app: AppHandle,
    request: MemberBillingPermissionsRequest,
) -> Result<AccountMutationResult> {
    desktop::execute(
        app,
        request.expected_membership_version,
        AccountChange::MemberBillingPermissions {
            user_id: request.user_id,
            permissions: request.billing_permissions,
        },
    )
    .await
}

#[tauri::command]
pub async fn account_update_member_permissions_bundle(
    app: AppHandle,
    request: MemberPermissionsBundleRequest,
) -> Result<AccountMutationResult> {
    let patch = MemberPermissionsBundlePatch {
        clinical_permissions: request.clinical_permissions,
        clinical_document_permissions: request.clinical_document_permissions,
        inventory_permissions: request.inventory_permissions,
        billing_permissions: request.billing_permissions,
    };
    if patch.is_empty() {
        return Err(AccountError::new(
            "VALIDATION_ERROR",
            "seleccione al menos un grupo de permisos para actualizar",
        ));
    }
    desktop::execute(
        app,
        request.expected_membership_version,
        AccountChange::MemberPermissionsBundle {
            user_id: request.user_id,
            patch,
        },
    )
    .await
}

#[tauri::command]
pub async fn account_list_members(
    app: AppHandle,
    request: Option<PageRequest>,
) -> Result<AccountPage<AccountMemberView>> {
    let page = request.as_ref().map_or(1, |r| r.page);
    let shows = request.as_ref().map_or(100, |r| r.shows);
    match desktop::query_owner(app, desktop::AccountQuery::ListMembers { page, shows }).await? {
        desktop::AccountQueryOutput::Members(result) => Ok(result),
        _ => Err(AccountError::new("INTERNAL_ERROR", "respuesta inesperada")),
    }
}

#[tauri::command]
pub async fn account_get_member_clinical_permissions(
    app: AppHandle,
    request: UserIdRequest,
) -> Result<MemberClinicalPermissionsView> {
    match desktop::query_owner(
        app,
        desktop::AccountQuery::MemberClinicalPermissions {
            user_id: request.user_id,
        },
    )
    .await?
    {
        desktop::AccountQueryOutput::MemberClinicalPermissions(result) => Ok(result),
        _ => Err(AccountError::new("INTERNAL_ERROR", "respuesta inesperada")),
    }
}

#[tauri::command]
pub async fn account_get_member_inventory_permissions(
    app: AppHandle,
    request: UserIdRequest,
) -> Result<MemberInventoryPermissionsView> {
    match desktop::query_owner(
        app,
        desktop::AccountQuery::MemberInventoryPermissions {
            user_id: request.user_id,
        },
    )
    .await?
    {
        desktop::AccountQueryOutput::MemberInventoryPermissions(result) => Ok(result),
        _ => Err(AccountError::new("INTERNAL_ERROR", "respuesta inesperada")),
    }
}

#[tauri::command]
pub async fn account_get_member_billing_permissions(
    app: AppHandle,
    request: UserIdRequest,
) -> Result<MemberBillingPermissionsView> {
    match desktop::query_owner(
        app,
        desktop::AccountQuery::MemberBillingPermissions {
            user_id: request.user_id,
        },
    )
    .await?
    {
        desktop::AccountQueryOutput::MemberBillingPermissions(result) => Ok(result),
        _ => Err(AccountError::new("INTERNAL_ERROR", "respuesta inesperada")),
    }
}

#[tauri::command]
pub async fn account_get_member_permissions(
    app: AppHandle,
    request: UserIdRequest,
) -> Result<MemberPermissionsBundleView> {
    match desktop::query_owner(
        app,
        desktop::AccountQuery::MemberPermissions {
            user_id: request.user_id,
        },
    )
    .await?
    {
        desktop::AccountQueryOutput::MemberPermissions(result) => Ok(result),
        _ => Err(AccountError::new("INTERNAL_ERROR", "respuesta inesperada")),
    }
}

#[tauri::command]
pub async fn account_create_invitation_code(
    app: AppHandle,
    request: Option<CreateInvitationCodeRequest>,
) -> Result<InvitationCodeIssuedView> {
    use crate::shared_kernel::IdGenerator;

    let invitation_id = match request.and_then(|r| r.invitation_id) {
        Some(id) => id,
        None => InvitationId::try_from(UuidV7Generator.new_id().to_string())?,
    };
    match desktop::query_owner(
        app,
        desktop::AccountQuery::CreateInvitationCode { invitation_id },
    )
    .await?
    {
        desktop::AccountQueryOutput::InvitationCodeIssued(result) => Ok(*result),
        _ => Err(AccountError::new("INTERNAL_ERROR", "respuesta inesperada")),
    }
}

#[tauri::command]
pub async fn account_list_invitations(
    app: AppHandle,
    request: Option<InvitationPageRequest>,
) -> Result<AccountPage<AccountInvitationView>> {
    let page = request.as_ref().map_or(1, |r| r.page);
    let shows = request.as_ref().map_or(100, |r| r.shows);
    let status = request.and_then(|r| r.status);
    match desktop::query_owner(
        app,
        desktop::AccountQuery::ListInvitations {
            page,
            shows,
            status,
        },
    )
    .await?
    {
        desktop::AccountQueryOutput::Invitations(result) => Ok(result),
        _ => Err(AccountError::new("INTERNAL_ERROR", "respuesta inesperada")),
    }
}

#[tauri::command]
pub async fn account_create_invitation(
    app: AppHandle,
    request: CreateInvitationRequest,
) -> Result<AccountMutationResult> {
    desktop::execute(
        app,
        0,
        AccountChange::CreateInvitation {
            invitation_id: OperationId::try_from(
                "019a1234-0000-7000-8000-000000000000".to_owned(),
            )?,
            invitee_user_id: request.invitee_user_id,
        },
    )
    .await
}

#[tauri::command]
pub async fn account_revoke_invitation(
    app: AppHandle,
    request: RevokeInvitationRequest,
) -> Result<AccountMutationResult> {
    desktop::execute(
        app,
        request.expected_version,
        AccountChange::RevokeInvitation {
            invitation_id: request.invitation_id,
        },
    )
    .await
}

#[tauri::command]
pub async fn account_set_membership_status(
    app: AppHandle,
    request: MembershipStatusRequest,
) -> Result<AccountMutationResult> {
    desktop::execute(
        app,
        request.expected_version,
        AccountChange::SetMembershipStatus {
            user_id: request.user_id,
            status: AccountStatus::try_from(request.status.as_str())?,
        },
    )
    .await
}

#[tauri::command]
pub async fn account_list_devices(
    app: AppHandle,
    request: Option<PageRequest>,
) -> Result<AccountDevicesPage> {
    let page = request.as_ref().map_or(1, |r| r.page);
    let shows = request.as_ref().map_or(100, |r| r.shows);
    match desktop::query_owner(app, desktop::AccountQuery::ListDevices { page, shows }).await? {
        desktop::AccountQueryOutput::Devices(result) => Ok(result),
        _ => Err(AccountError::new("INTERNAL_ERROR", "respuesta inesperada")),
    }
}

#[tauri::command]
pub async fn account_revoke_device(
    app: AppHandle,
    request: DeviceVersionRequest,
) -> Result<AccountMutationResult> {
    desktop::execute(
        app,
        request.expected_version,
        AccountChange::RevokeAccountDevice {
            device_id: request.device_id,
        },
    )
    .await
}

#[tauri::command]
pub async fn account_restore_device(
    app: AppHandle,
    request: DeviceVersionRequest,
) -> Result<AccountMutationResult> {
    desktop::execute(
        app,
        request.expected_version,
        AccountChange::RestoreAccountDevice {
            device_id: request.device_id,
        },
    )
    .await
}

#[tauri::command]
pub async fn account_check_operation_result(
    app: AppHandle,
    request: OperationIdRequest,
) -> Result<AccountMutationResult> {
    desktop::check_operation_result(app, request.operation_id).await
}

#[tauri::command]
pub async fn account_list_audit_events(
    app: AppHandle,
    request: Option<AuditEventsRequest>,
) -> Result<AccountPage<AuditEventView>> {
    let req = request.unwrap_or_default();
    let query = AuditEventsQuery {
        page: req.page,
        shows: req.shows,
        from: req.from,
        until: req.until,
        action: req.action,
        object_type: req.object_type,
        object_id: req.object_id,
    };
    query.validate()?;
    match desktop::query_owner(app, desktop::AccountQuery::ListAuditEvents(query)).await? {
        desktop::AccountQueryOutput::AuditEvents(result) => Ok(result),
        _ => Err(AccountError::new("INTERNAL_ERROR", "respuesta inesperada")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn cached_account_screen_keeps_role_separate_from_manage_and_serializes_scope() {
        use crate::components::{
            account::application::AccountReadRepository,
            identity::{
                domain::{AccessStatus, IdentityContext},
                repository::AccessStore,
            },
        };
        use crate::shared_kernel::id::OperationContext;

        let actions: Vec<String> = [
            "UpdateAccountDetails",
            "UpdateAccountPolicy",
            "SetAccountStatus",
        ]
        .into_iter()
        .map(String::from)
        .collect();

        for (role, allowed_actions, can_manage, label) in [
            (AccessRole::Owner, vec![], false, "owner"),
            (AccessRole::Owner, actions.clone(), true, "owner"),
            (AccessRole::Assistant, actions, false, "assistant"),
        ] {
            let mut connection =
                crate::platform::sqlite::open(std::path::Path::new(":memory:")).unwrap();
            let scope: OperationContext = serde_json::from_value(json!({
                "accountId":"019a1234-0000-7000-8000-000000000001",
                "userId":"019a1234-0000-7000-8000-000000000002",
                "deviceId":"019a1234-0000-7000-8000-000000000003", "permissionEpoch":1
            }))
            .unwrap();
            let mut access = AccountAccess {
                context: scope.clone(),
                role,
                status: AccessStatus::Active,
                allowed_actions,
                clinical_permissions: None,
                clinical_document_permissions: None,
                inventory_permissions: None,
                billing_permissions: None,
                checked_at_millis: 10,
            };
            let tx = connection.transaction().unwrap();
            SqliteAccessStore
                .save_context(
                    &tx,
                    &IdentityContext {
                        issuer: "https://issuer.example".into(),
                        subject: "synthetic".into(),
                        user_id: scope.user_id.clone(),
                        selected_account_id: Some(scope.account_id.clone()),
                    },
                )
                .unwrap();
            SqliteAccessStore.save_access(&tx, &access).unwrap();
            tx.commit().unwrap();
            SqliteAccountRepository {
                connection: &mut connection,
                clock: &SystemClock,
            }
            .set_preference(&scope, Preference::Theme(Theme::Light))
            .unwrap();

            for field in ["accountId", "userId", "deviceId"] {
                let mut value = serde_json::to_value(&scope).unwrap();
                value[field] = json!("019a1234-0000-7000-8000-000000000099");
                let foreign: OperationContext = serde_json::from_value(value).unwrap();
                let tx = connection.transaction().unwrap();
                SqliteAccessStore
                    .save_access(
                        &tx,
                        &AccountAccess {
                            context: foreign.clone(),
                            role: AccessRole::Assistant,
                            status: AccessStatus::Active,
                            allowed_actions: vec![],
                            clinical_permissions: None,
                            clinical_document_permissions: None,
                            inventory_permissions: None,
                            billing_permissions: None,
                            checked_at_millis: 1,
                        },
                    )
                    .unwrap();
                tx.commit().unwrap();
                SqliteAccountRepository {
                    connection: &mut connection,
                    clock: &SystemClock,
                }
                .set_preference(&foreign, Preference::Theme(Theme::Dark))
                .unwrap();
            }
            let before = connection.total_changes();
            let value = serde_json::to_value(read_view(&mut connection).unwrap()).unwrap();
            assert_eq!(value["viewerRole"], label);
            assert_eq!(value["canManage"], can_manage);
            assert_eq!(value["preferences"]["theme"], "light");
            assert_eq!(connection.total_changes(), before);

            for status in [
                AccessStatus::Revoked,
                AccessStatus::Inactive,
                AccessStatus::RegistrationRequired,
            ] {
                access.status = status;
                let tx = connection.transaction().unwrap();
                SqliteAccessStore.save_access(&tx, &access).unwrap();
                tx.commit().unwrap();
                assert_eq!(
                    read_view(&mut connection).unwrap_err().code,
                    "PERMISSION_DENIED"
                );
            }
        }
    }

    #[test]
    fn requests_reject_scope_injection_fractional_policy_and_bad_preferences() {
        assert!(
            serde_json::from_value::<PolicyRequest>(
                json!({"expectedVersion":1,"noShowGraceMinutes":1.5})
            )
            .is_err()
        );
        assert!(
            serde_json::from_value::<PolicyRequest>(
                json!({"expectedVersion":1,"noShowGraceMinutes":15,"accountId":"other"})
            )
            .is_err()
        );
        assert!(
            serde_json::from_value::<DetailsRequest>(
                json!({"expectedVersion":1,"patch":{"displayName":null}})
            )
            .is_err()
        );
        for (key, value) in [
            ("timeZone", json!("UTC")),
            ("theme", json!(true)),
            ("servicesShowInactive", json!("true")),
        ] {
            assert!(
                PreferenceRequest {
                    key: key.into(),
                    value
                }
                .preference()
                .is_err()
            );
        }
        assert!(
            serde_json::from_value::<MemberClinicalDocumentPermissionsRequest>(json!({
                "userId": "019a1234-0000-7000-8000-000000000002",
                "expectedMembershipVersion": 1,
                "clinicalDocumentPermissions": {
                    "clinicalDocumentsRead": "granted",
                    "clinicalDocumentsDraft": "none"
                },
                "unexpected": true
            }))
            .is_err()
        );
        let valid: MemberClinicalDocumentPermissionsRequest = serde_json::from_value(json!({
            "userId": "019a1234-0000-7000-8000-000000000002",
            "expectedMembershipVersion": 2,
            "clinicalDocumentPermissions": {
                "clinicalDocumentsRead": "granted",
                "clinicalDocumentsDraft": "granted"
            }
        }))
        .unwrap();
        let change = AccountChange::MemberClinicalDocumentPermissions {
            user_id: valid.user_id,
            permissions: valid.clinical_document_permissions,
        };
        assert_eq!(change.action(), "SetMemberClinicalDocumentPermissions");

        assert!(
            serde_json::from_value::<SpecialtyModulesRequest>(json!({
                "expectedVersion": 1,
                "enabledSpecialtyModules": ["pediatrics"],
                "accountId": "other"
            }))
            .is_err()
        );
        let mods: SpecialtyModulesRequest = serde_json::from_value(json!({
            "expectedVersion": 3,
            "enabledSpecialtyModules": ["pediatrics", "dentistry"]
        }))
        .unwrap();
        assert_eq!(mods.enabled_specialty_modules.len(), 2);
    }

    #[test]
    fn account_commands_have_specific_permissions_and_registration() {
        let build = include_str!("../../../../build.rs");
        let lib = include_str!("../../../lib.rs");
        let capabilities: serde_json::Value =
            serde_json::from_str(include_str!("../../../../capabilities/default.json")).unwrap();
        let permissions = capabilities["permissions"].as_array().unwrap();
        for command in [
            "account_get_view",
            "account_get_preferences",
            "account_set_preference",
            "account_update_details",
            "account_update_policy",
            "account_update_specialty_modules",
            "account_set_status",
            "account_set_member_clinical_permissions",
            "account_set_member_clinical_document_permissions",
            "account_set_member_inventory_permissions",
            "account_get_member_billing_permissions",
            "account_set_member_billing_permissions",
            "account_get_member_permissions",
            "account_update_member_permissions_bundle",
            "account_create_invitation_code",
            "account_list_members",
            "account_get_member_clinical_permissions",
            "account_list_invitations",
            "account_create_invitation",
            "account_revoke_invitation",
            "account_set_membership_status",
            "account_list_devices",
            "account_revoke_device",
            "account_restore_device",
            "account_check_operation_result",
            "account_list_audit_events",
        ] {
            assert!(build.contains(&format!("\"{command}\"")));
            assert!(lib.contains(&format!(
                "components::account::adapters::inbound::{command}"
            )));
            assert!(permissions.contains(&json!(format!("allow-{}", command.replace('_', "-")))));
        }
    }

    #[test]
    fn signed_out_read_returns_no_account_and_error_has_no_transport_state() {
        let mut connection =
            crate::platform::sqlite::open(std::path::Path::new(":memory:")).unwrap();
        let error = read_view(&mut connection).unwrap_err();
        let value = serde_json::to_value(error).unwrap();
        assert_eq!(
            value,
            json!({"code":"AUTHENTICATION_REQUIRED","message":"inicie sesión y elija una cuenta"})
        );
        let preferences =
            serde_json::to_value(PreferencesDto::from(Preferences::default())).unwrap();
        assert_eq!(
            preferences,
            json!({
                "theme":"system",
                "servicesShowInactive":true,
                "hourFormat":"24",
                "onboardingState":{
                    "schemaVersion":1,
                    "welcomeStatus":"pending",
                    "bannerDismissed":false,
                    "tours":{
                        "agenda":false,
                        "patients":false,
                        "clinical":false,
                        "inventory":false,
                        "vademecum":false,
                        "settings":false
                    }
                }
            })
        );
    }

    #[test]
    fn onboarding_state_persists_scoped_offline_and_validates_payload() {
        use crate::components::{
            account::application,
            identity::{
                domain::{AccessRole, AccessStatus, AccountAccess, IdentityContext},
                repository::{AccessStore, SqliteAccessStore},
            },
        };
        use crate::shared_kernel::{SystemClock, id::OperationContext};

        let mut connection =
            crate::platform::sqlite::open(std::path::Path::new(":memory:")).unwrap();
        let scope_a: OperationContext = serde_json::from_value(json!({
            "accountId": "019a1234-0000-7000-8000-000000000001",
            "userId": "019a1234-0000-7000-8000-000000000002",
            "deviceId": "019a1234-0000-7000-8000-000000000003",
            "permissionEpoch": 1
        }))
        .unwrap();
        let scope_b: OperationContext = serde_json::from_value(json!({
            "accountId": "019a1234-0000-7000-8000-000000000099",
            "userId": "019a1234-0000-7000-8000-000000000002",
            "deviceId": "019a1234-0000-7000-8000-000000000003",
            "permissionEpoch": 1
        }))
        .unwrap();

        let access_a = AccountAccess {
            context: scope_a.clone(),
            role: AccessRole::Assistant,
            status: AccessStatus::Active,
            allowed_actions: vec![],
            clinical_permissions: None,
            clinical_document_permissions: None,
            inventory_permissions: None,
            billing_permissions: None,
            checked_at_millis: 10,
        };
        let access_b = AccountAccess {
            context: scope_b.clone(),
            ..access_a.clone()
        };

        let req = PreferenceRequest {
            key: "onboardingState".into(),
            value: json!({
                "schemaVersion": 1,
                "welcomeStatus": "completed",
                "bannerDismissed": true,
                "tours": {
                    "agenda": true,
                    "patients": false,
                    "clinical": false,
                    "inventory": false,
                    "vademecum": false,
                    "settings": false
                }
            }),
        };
        let parsed = req.preference().unwrap();

        let mut repo = SqliteAccountRepository {
            connection: &mut connection,
            clock: &SystemClock,
        };
        let saved = application::set_preference(&mut repo, &access_a, parsed).unwrap();
        assert!(saved.onboarding_state.banner_dismissed);
        assert!(saved.onboarding_state.tours.agenda);
        assert_eq!(
            application::get_preferences(&repo, &access_b)
                .unwrap()
                .onboarding_state,
            OnboardingState::default()
        );
        assert_eq!(
            connection
                .query_row("SELECT count(*) FROM sync_outbox", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            0
        );

        let bad_version = PreferenceRequest {
            key: "onboardingState".into(),
            value: json!({
                "schemaVersion": 2,
                "welcomeStatus": "pending",
                "bannerDismissed": false,
                "tours": {
                    "agenda": false,
                    "patients": false,
                    "clinical": false,
                    "inventory": false,
                    "vademecum": false,
                    "settings": false
                }
            }),
        };
        assert_eq!(
            bad_version.preference().unwrap_err().code,
            "VALIDATION_ERROR"
        );

        let tx = connection.transaction().unwrap();
        SqliteAccessStore
            .save_context(
                &tx,
                &IdentityContext {
                    issuer: "https://issuer.example".into(),
                    subject: "synthetic".into(),
                    user_id: scope_a.user_id.clone(),
                    selected_account_id: Some(scope_a.account_id.clone()),
                },
            )
            .unwrap();
        let mut revoked = access_a;
        revoked.status = AccessStatus::Revoked;
        SqliteAccessStore.save_access(&tx, &revoked).unwrap();
        tx.commit().unwrap();
        assert_eq!(
            read_view(&mut connection).unwrap_err().code,
            "PERMISSION_DENIED"
        );
    }
}

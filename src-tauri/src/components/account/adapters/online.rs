use super::super::application::{
    AccountDeviceView, AccountDevicesPage, AccountError, AccountInvitationView, AccountMemberView,
    AccountMutationResult, AccountOnlinePort, AccountPage, AuditEventView, AuditEventsQuery,
    InvitationCodeIssuedView, MemberBillingPermissionsView, MemberClinicalPermissionsView,
    MemberInventoryPermissionsView, MemberPermissionsBundleView, MutationStatus, RefreshStatus,
    Result,
};
use crate::{
    components::{
        identity::{api::IdentityAPI, domain::AccountAccess},
        sync::{
            adapters::api::{OriginalStatus, SyncAPI},
            domain::OperationEnvelope,
        },
    },
    platform::{
        http::{APIFailure, APITransport},
        secrets::Secret,
    },
    shared_kernel::id::{InvitationId, OperationContext, OperationId, UserId},
};
use reqwest::Method;

pub struct OnlineAccount<'a> {
    pub http: &'a APITransport,
    pub token: &'a Secret,
    pub scope: &'a OperationContext,
}

pub fn remote_error(error: APIFailure) -> AccountError {
    let code = serde_json::to_value(error.code)
        .ok()
        .and_then(|value| value.as_str().map(str::to_owned))
        .unwrap_or_else(|| "TEMPORARY_FAILURE".to_owned());
    let mut result = AccountError::new(
        &code,
        "no se pudo completar la acción; revise acceso y conexión",
    );
    result.correlation_id = error.correlation_id.map(|id| id.as_str().to_owned());

    result
}

impl AccountOnlinePort for OnlineAccount<'_> {
    async fn refresh_access(&self) -> Result<AccountAccess> {
        let access = IdentityAPI(self.http)
            .access(self.token, &self.scope.account_id)
            .await
            .map_err(remote_error)?
            .value;

        Ok(AccountAccess {
            context: OperationContext {
                account_id: access.account_id,
                user_id: access.user_id,
                device_id: access.device_id,
                permission_epoch: access.permission_epoch,
            },
            role: access.role,
            status: access.status,
            allowed_actions: access.allowed_actions,
            clinical_permissions: Some(access.clinical_permissions),
            clinical_document_permissions: access.clinical_document_permissions,
            inventory_permissions: access.inventory_permissions,
            billing_permissions: access.billing_permissions,
            checked_at_millis: 0,
        })
    }

    async fn send(&self, operation: &OperationEnvelope) -> Result<AccountMutationResult> {
        let response = SyncAPI(self.http)
            .send_operations(
                self.token,
                &self.scope.account_id,
                std::slice::from_ref(operation),
            )
            .await
            .map_err(remote_error)?;
        let result = response
            .value
            .results
            .into_iter()
            .next()
            .ok_or_else(|| {
                AccountError::new("INVALID_RESPONSE", "falta el resultado de la operación")
            })?
            .original()
            .map_err(remote_error)?;

        Ok(AccountMutationResult {
            operation_id: result.operation_id,
            status: map_original_status(result.status),
            entity_version: result.entity_version,
            code: result.error.map(|error| {
                serde_json::to_value(error.code)
                    .ok()
                    .and_then(|value| value.as_str().map(str::to_owned))
                    .unwrap_or_else(|| "UNKNOWN".to_owned())
            }),
            refresh_status: RefreshStatus::NotRequested,
        })
    }
}

fn map_original_status(status: OriginalStatus) -> MutationStatus {
    match status {
        OriginalStatus::Accepted => MutationStatus::Accepted,
        OriginalStatus::Conflict => MutationStatus::Conflict,
        OriginalStatus::Rejected => MutationStatus::Rejected,
        OriginalStatus::RetryableFailure => MutationStatus::RetryableFailure,
    }
}

fn validate_page(page: u64, shows: u16) -> Result<()> {
    if page == 0 || !(1..=500).contains(&shows) {
        return Err(AccountError::new(
            "VALIDATION_ERROR",
            "parámetros de paginación inválidos",
        ));
    }

    Ok(())
}

impl OnlineAccount<'_> {
    pub async fn list_members(
        &self,
        page: u64,
        shows: u16,
    ) -> Result<AccountPage<AccountMemberView>> {
        validate_page(page, shows)?;
        let page_str = page.to_string();
        let shows_str = shows.to_string();
        let response = self
            .http
            .request_with_query::<AccountPage<AccountMemberView>>(
                Method::GET,
                &format!("v1/accounts/{}/members", self.scope.account_id.as_str()),
                Some(self.token),
                None,
                &[("page", &page_str), ("shows", &shows_str)],
            )
            .await
            .map_err(remote_error)?;

        Ok(response.value)
    }

    pub async fn get_member_clinical_permissions(
        &self,
        user_id: &UserId,
    ) -> Result<MemberClinicalPermissionsView> {
        let response = self
            .http
            .request::<MemberClinicalPermissionsView>(
                Method::GET,
                &format!(
                    "v1/accounts/{}/members/{}/clinical-permissions",
                    self.scope.account_id.as_str(),
                    user_id.as_str()
                ),
                Some(self.token),
                None,
            )
            .await
            .map_err(remote_error)?;

        Ok(response.value)
    }

    pub async fn get_member_inventory_permissions(
        &self,
        user_id: &UserId,
    ) -> Result<MemberInventoryPermissionsView> {
        let response = self
            .http
            .request::<MemberInventoryPermissionsView>(
                Method::GET,
                &format!(
                    "v1/accounts/{}/members/{}/inventory-permissions",
                    self.scope.account_id.as_str(),
                    user_id.as_str()
                ),
                Some(self.token),
                None,
            )
            .await
            .map_err(remote_error)?;

        Ok(response.value)
    }

    pub async fn get_member_billing_permissions(
        &self,
        user_id: &UserId,
    ) -> Result<MemberBillingPermissionsView> {
        let response = self
            .http
            .request::<MemberBillingPermissionsView>(
                Method::GET,
                &format!(
                    "v1/accounts/{}/members/{}/billing-permissions",
                    self.scope.account_id.as_str(),
                    user_id.as_str()
                ),
                Some(self.token),
                None,
            )
            .await
            .map_err(remote_error)?;

        Ok(response.value)
    }

    pub async fn get_member_permissions(
        &self,
        user_id: &UserId,
    ) -> Result<MemberPermissionsBundleView> {
        let response = self
            .http
            .request::<MemberPermissionsBundleView>(
                Method::GET,
                &format!(
                    "v1/accounts/{}/members/{}/permissions",
                    self.scope.account_id.as_str(),
                    user_id.as_str()
                ),
                Some(self.token),
                None,
            )
            .await
            .map_err(remote_error)?;

        Ok(response.value)
    }

    pub async fn create_invitation_code(
        &self,
        invitation_id: &InvitationId,
    ) -> Result<InvitationCodeIssuedView> {
        let body = serde_json::to_vec(&serde_json::json!({
            "invitationId": invitation_id.as_str()
        }))
        .map_err(|_| AccountError::new("VALIDATION_ERROR", "solicitud de código inválida"))?;
        let response = self
            .http
            .request::<InvitationCodeIssuedView>(
                Method::POST,
                &format!(
                    "v1/accounts/{}/invitations/code",
                    self.scope.account_id.as_str()
                ),
                Some(self.token),
                Some(body),
            )
            .await
            .map_err(remote_error)?;

        Ok(response.value)
    }

    pub async fn list_invitations(
        &self,
        page: u64,
        shows: u16,
        status: Option<&str>,
    ) -> Result<AccountPage<AccountInvitationView>> {
        validate_page(page, shows)?;
        if let Some(status) = status
            && !matches!(status, "pending" | "accepted" | "revoked" | "expired")
        {
            return Err(AccountError::new(
                "VALIDATION_ERROR",
                "estado de invitación inválido",
            ));
        }

        let page_str = page.to_string();
        let shows_str = shows.to_string();
        let mut query = vec![("page", page_str.as_str()), ("shows", shows_str.as_str())];
        if let Some(status) = status {
            query.push(("status", status));
        }
        let response = self
            .http
            .request_with_query::<AccountPage<AccountInvitationView>>(
                Method::GET,
                &format!("v1/accounts/{}/invitations", self.scope.account_id.as_str()),
                Some(self.token),
                None,
                &query,
            )
            .await
            .map_err(remote_error)?;

        Ok(response.value)
    }

    pub async fn list_devices(&self, page: u64, shows: u16) -> Result<AccountDevicesPage> {
        validate_page(page, shows)?;
        let page_str = page.to_string();
        let shows_str = shows.to_string();
        let response = self
            .http
            .request_with_query::<AccountPage<AccountDeviceView>>(
                Method::GET,
                &format!("v1/accounts/{}/devices", self.scope.account_id.as_str()),
                Some(self.token),
                None,
                &[("page", &page_str), ("shows", &shows_str)],
            )
            .await
            .map_err(remote_error)?;

        Ok(AccountDevicesPage {
            items: response.value.items,
            total: response.value.total,
            current_device_id: self.scope.device_id.as_str().to_owned(),
        })
    }

    pub async fn list_audit_events(
        &self,
        query: &AuditEventsQuery,
    ) -> Result<AccountPage<AuditEventView>> {
        query.validate()?;
        let page_str = query.page.to_string();
        let shows_str = query.shows.to_string();
        let mut params = vec![("page", page_str.as_str()), ("shows", shows_str.as_str())];
        if let Some(from) = query.from.as_deref() {
            params.push(("from", from));
        }
        if let Some(until) = query.until.as_deref() {
            params.push(("until", until));
        }
        if let Some(action) = query.action.as_deref() {
            params.push(("action", action));
        }
        if let Some(object_type) = query.object_type.as_deref() {
            params.push(("objectType", object_type));
        }
        if let Some(object_id) = query.object_id.as_deref() {
            params.push(("objectId", object_id));
        }
        let response = self
            .http
            .request_with_query::<AccountPage<AuditEventView>>(
                Method::GET,
                &format!(
                    "v1/accounts/{}/audit-events",
                    self.scope.account_id.as_str()
                ),
                Some(self.token),
                None,
                &params,
            )
            .await
            .map_err(remote_error)?;

        Ok(response.value)
    }

    pub async fn check_operation_result(
        &self,
        operation_id: &OperationId,
    ) -> Result<AccountMutationResult> {
        let record = SyncAPI(self.http)
            .operation_result(self.token, &self.scope.account_id, operation_id)
            .await
            .map_err(remote_error)?
            .value;

        Ok(AccountMutationResult {
            operation_id: record.operation_id,
            status: map_original_status(record.status),
            entity_version: record.entity_version,
            code: record.error.map(|error| {
                serde_json::to_value(error.code)
                    .ok()
                    .and_then(|value| value.as_str().map(str::to_owned))
                    .unwrap_or_else(|| "UNKNOWN".to_owned())
            }),
            refresh_status: RefreshStatus::NotRequested,
        })
    }
}

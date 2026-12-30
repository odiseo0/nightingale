use super::{
    super::application::{
        self, AccountChange, AccountError, AccountMutationResult, MutationStatus, RefreshStatus,
        Result,
    },
    online::{OnlineAccount, remote_error},
};
use crate::{
    components::identity::{
        desktop::{DesktopSession, credential, sync_now},
        domain::AccountAccess,
        repository::{AccessStore, SqliteAccessStore},
    },
    platform::{config::APIConfig, http::APITransport},
    shared_kernel::{UuidV7Generator, id::OperationId},
};
use rusqlite::Connection;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

pub async fn execute(
    app: AppHandle,
    expected_version: i64,
    change: AccountChange,
) -> Result<AccountMutationResult> {
    let mut result = {
        // Use the identity gate to keep logout/account selection from changing
        // scope between the access refresh and the direct submission.
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let database = app.state::<Mutex<Connection>>();
        let config = APIConfig::from_environment().map_err(|_| {
            AccountError::new(
                "SERVICE_UNAVAILABLE",
                "configure la conexión de Nightingale API",
            )
        })?;
        let credential = credential(&config, &database).map_err(|_| {
            AccountError::new(
                "AUTHENTICATION_REQUIRED",
                "inicie sesión con un dispositivo autorizado",
            )
        })?;
        let access = {
            let connection = database
                .lock()
                .map_err(|_| AccountError::new("INTERNAL_ERROR", "base local no disponible"))?;
            let account = SqliteAccessStore
                .context(&connection)?
                .and_then(|context| context.selected_account_id)
                .ok_or_else(|| AccountError::new("AUTHENTICATION_REQUIRED", "elija una cuenta"))?;
            SqliteAccessStore
                .access(
                    &connection,
                    &account,
                    &credential.user_id,
                    &credential.device_id,
                )?
                .ok_or_else(|| {
                    AccountError::new("PERMISSION_DENIED", "acceso local no disponible")
                })?
        };
        let http = APITransport::new(config).map_err(remote_error)?;
        let remote = OnlineAccount {
            http: &http,
            token: &credential.token,
            scope: &access.context,
        };

        match change {
            AccountChange::Details(patch) => {
                application::update_account_details(
                    &remote,
                    &access,
                    expected_version,
                    patch,
                    &UuidV7Generator,
                )
                .await?
            }
            AccountChange::Policy(policy) => {
                application::update_account_policy(
                    &remote,
                    &access,
                    expected_version,
                    policy,
                    &UuidV7Generator,
                )
                .await?
            }
            AccountChange::PolicyPatch(patch) => {
                application::update_account_policy_patch(
                    &remote,
                    &access,
                    expected_version,
                    patch,
                    &UuidV7Generator,
                )
                .await?
            }
            AccountChange::SpecialtyModules(patch) => {
                application::update_account_specialty_modules(
                    &remote,
                    &access,
                    expected_version,
                    patch,
                    &UuidV7Generator,
                )
                .await?
            }
            AccountChange::Status(status) => {
                application::set_account_status(
                    &remote,
                    &access,
                    expected_version,
                    status,
                    &UuidV7Generator,
                )
                .await?
            }
            AccountChange::MemberClinicalPermissions {
                user_id,
                permissions,
            } => {
                application::set_member_clinical_permissions(
                    &remote,
                    &access,
                    user_id,
                    expected_version,
                    permissions,
                    &UuidV7Generator,
                )
                .await?
            }
            AccountChange::MemberClinicalDocumentPermissions {
                user_id,
                permissions,
            } => {
                application::set_member_clinical_document_permissions(
                    &remote,
                    &access,
                    user_id,
                    expected_version,
                    permissions,
                    &UuidV7Generator,
                )
                .await?
            }
            AccountChange::MemberInventoryPermissions {
                user_id,
                permissions,
            } => {
                application::set_member_inventory_permissions(
                    &remote,
                    &access,
                    user_id,
                    expected_version,
                    permissions,
                    &UuidV7Generator,
                )
                .await?
            }
            AccountChange::MemberBillingPermissions {
                user_id,
                permissions,
            } => {
                application::set_member_billing_permissions(
                    &remote,
                    &access,
                    user_id,
                    expected_version,
                    permissions,
                    &UuidV7Generator,
                )
                .await?
            }
            AccountChange::MemberPermissionsBundle { user_id, patch } => {
                application::set_member_permissions_bundle(
                    &remote,
                    &access,
                    user_id,
                    expected_version,
                    patch,
                    &UuidV7Generator,
                )
                .await?
            }
            AccountChange::CreateInvitation {
                invitee_user_id, ..
            } => {
                application::create_invitation(&remote, &access, invitee_user_id, &UuidV7Generator)
                    .await?
            }
            AccountChange::RevokeInvitation { invitation_id } => {
                application::revoke_invitation(
                    &remote,
                    &access,
                    invitation_id,
                    expected_version,
                    &UuidV7Generator,
                )
                .await?
            }
            AccountChange::SetMembershipStatus { user_id, status } => {
                application::set_membership_status(
                    &remote,
                    &access,
                    user_id,
                    expected_version,
                    status,
                    &UuidV7Generator,
                )
                .await?
            }
            AccountChange::RevokeAccountDevice { device_id } => {
                application::revoke_account_device(
                    &remote,
                    &access,
                    device_id,
                    expected_version,
                    &UuidV7Generator,
                )
                .await?
            }
            AccountChange::RestoreAccountDevice { device_id } => {
                application::restore_account_device(
                    &remote,
                    &access,
                    device_id,
                    expected_version,
                    &UuidV7Generator,
                )
                .await?
            }
        }
    };

    // Release the gate before sync_now takes it. A failed refresh does not undo
    // acceptance and must not cause a new operation to be submitted.
    if result.status == MutationStatus::Accepted {
        result.refresh_status = match sync_now(app).await {
            Ok(report)
                if report.outcome
                    == crate::components::sync::coordinator::CycleOutcome::Complete =>
            {
                RefreshStatus::Requested
            }
            _ => RefreshStatus::Failed,
        };
    }

    Ok(result)
}

fn load_online_context(
    app: &AppHandle,
) -> Result<(
    APITransport,
    crate::components::devices::activation::DeviceCredential,
    AccountAccess,
)> {
    let database = app.state::<Mutex<Connection>>();
    let config = APIConfig::from_environment().map_err(|_| {
        AccountError::new(
            "SERVICE_UNAVAILABLE",
            "configure la conexión de Nightingale API",
        )
    })?;
    let credential = credential(&config, &database).map_err(|_| {
        AccountError::new(
            "AUTHENTICATION_REQUIRED",
            "inicie sesión con un dispositivo autorizado",
        )
    })?;
    let access = {
        let connection = database
            .lock()
            .map_err(|_| AccountError::new("INTERNAL_ERROR", "base local no disponible"))?;
        let account = SqliteAccessStore
            .context(&connection)?
            .and_then(|context| context.selected_account_id)
            .ok_or_else(|| AccountError::new("AUTHENTICATION_REQUIRED", "elija una cuenta"))?;
        SqliteAccessStore
            .access(
                &connection,
                &account,
                &credential.user_id,
                &credential.device_id,
            )?
            .ok_or_else(|| AccountError::new("PERMISSION_DENIED", "acceso local no disponible"))?
    };
    let http = APITransport::new(config).map_err(remote_error)?;

    Ok((http, credential, access))
}

pub enum AccountQuery {
    ListMembers {
        page: u64,
        shows: u16,
    },
    MemberClinicalPermissions {
        user_id: crate::shared_kernel::id::UserId,
    },
    MemberInventoryPermissions {
        user_id: crate::shared_kernel::id::UserId,
    },
    MemberBillingPermissions {
        user_id: crate::shared_kernel::id::UserId,
    },
    MemberPermissions {
        user_id: crate::shared_kernel::id::UserId,
    },
    CreateInvitationCode {
        invitation_id: crate::shared_kernel::id::InvitationId,
    },
    ListInvitations {
        page: u64,
        shows: u16,
        status: Option<String>,
    },
    ListDevices {
        page: u64,
        shows: u16,
    },
    ListAuditEvents(application::AuditEventsQuery),
}

pub enum AccountQueryOutput {
    Members(application::AccountPage<application::AccountMemberView>),
    MemberClinicalPermissions(application::MemberClinicalPermissionsView),
    MemberInventoryPermissions(application::MemberInventoryPermissionsView),
    MemberBillingPermissions(application::MemberBillingPermissionsView),
    MemberPermissions(application::MemberPermissionsBundleView),
    InvitationCodeIssued(Box<application::InvitationCodeIssuedView>),
    Invitations(application::AccountPage<application::AccountInvitationView>),
    Devices(application::AccountDevicesPage),
    AuditEvents(application::AccountPage<application::AuditEventView>),
}

pub async fn query_owner(app: AppHandle, query: AccountQuery) -> Result<AccountQueryOutput> {
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let (http, credential, access) = load_online_context(&app)?;
    application::require_owner_read(&access)?;
    let remote = OnlineAccount {
        http: &http,
        token: &credential.token,
        scope: &access.context,
    };

    match query {
        AccountQuery::ListMembers { page, shows } => Ok(AccountQueryOutput::Members(
            remote.list_members(page, shows).await?,
        )),
        AccountQuery::MemberClinicalPermissions { user_id } => {
            Ok(AccountQueryOutput::MemberClinicalPermissions(
                remote.get_member_clinical_permissions(&user_id).await?,
            ))
        }
        AccountQuery::MemberInventoryPermissions { user_id } => {
            Ok(AccountQueryOutput::MemberInventoryPermissions(
                remote.get_member_inventory_permissions(&user_id).await?,
            ))
        }
        AccountQuery::MemberBillingPermissions { user_id } => {
            Ok(AccountQueryOutput::MemberBillingPermissions(
                remote.get_member_billing_permissions(&user_id).await?,
            ))
        }
        AccountQuery::MemberPermissions { user_id } => Ok(AccountQueryOutput::MemberPermissions(
            remote.get_member_permissions(&user_id).await?,
        )),
        AccountQuery::CreateInvitationCode { invitation_id } => {
            Ok(AccountQueryOutput::InvitationCodeIssued(Box::new(
                remote.create_invitation_code(&invitation_id).await?,
            )))
        }
        AccountQuery::ListInvitations {
            page,
            shows,
            status,
        } => Ok(AccountQueryOutput::Invitations(
            remote
                .list_invitations(page, shows, status.as_deref())
                .await?,
        )),
        AccountQuery::ListDevices { page, shows } => Ok(AccountQueryOutput::Devices(
            remote.list_devices(page, shows).await?,
        )),
        AccountQuery::ListAuditEvents(query) => Ok(AccountQueryOutput::AuditEvents(
            remote.list_audit_events(&query).await?,
        )),
    }
}

pub async fn check_operation_result(
    app: AppHandle,
    operation_id: OperationId,
) -> Result<AccountMutationResult> {
    let mut result = {
        let session = app.state::<DesktopSession>();
        let _gate = session.gate.read().await;
        let (http, credential, access) = load_online_context(&app)?;
        application::require_owner_read(&access)?;
        let remote = OnlineAccount {
            http: &http,
            token: &credential.token,
            scope: &access.context,
        };
        remote.check_operation_result(&operation_id).await?
    };

    if result.status == MutationStatus::Accepted {
        result.refresh_status = match sync_now(app).await {
            Ok(report)
                if report.outcome
                    == crate::components::sync::coordinator::CycleOutcome::Complete =>
            {
                RefreshStatus::Requested
            }
            _ => RefreshStatus::Failed,
        };
    }

    Ok(result)
}

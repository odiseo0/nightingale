//! Typed online reads of the four vademecum routes. Reads are stateless:
//! nothing is persisted, cached or projected, and no base URL is accepted
//! from callers. Detail identifiers travel as one encoded path segment.
use super::super::application::RemoteVademecumPort;
use super::super::domain::{
    MonographId, MonographPage, MonographQuery, MonographResponse, ProductPage, ProductQuery,
    ProductResponse, Result, VademecumError,
};
use crate::components::identity::api::IdentityAPI;
use crate::components::identity::domain::AccountAccess;
use crate::platform::http::{
    APIFailure, APIResponse, APIResult, APITransport, encode_path_segment,
};
use crate::platform::secrets::Secret;
use crate::shared_kernel::id::{AccountId, OperationContext};
use reqwest::Method;

pub(crate) fn remote_error(error: APIFailure) -> VademecumError {
    let code = serde_json::to_value(error.code)
        .ok()
        .and_then(|value| value.as_str().map(str::to_owned))
        .unwrap_or_else(|| "TEMPORARY_FAILURE".to_owned());
    VademecumError::new(
        &code,
        "la consulta remota del vademecum no se completó; no hay contenido local",
    )
}

fn account(access: &AccountAccess) -> Result<AccountId> {
    AccountId::try_from(access.context.account_id.as_str().to_owned())
        .map_err(|_| VademecumError::validation("cuenta inválida"))
}

/// Session-bound port: the token comes from OS secure storage through the
/// identity/device ports and never reaches IPC, SQLite or logs.
pub struct OnlineVademecum<'a> {
    pub http: &'a APITransport,
    pub token: &'a Secret,
    pub scope: &'a OperationContext,
}

impl RemoteVademecumPort for OnlineVademecum<'_> {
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

    async fn products(&self, access: &AccountAccess, query: &ProductQuery) -> Result<ProductPage> {
        Ok(VademecumAPI(self.http)
            .products(self.token, &account(access)?, query)
            .await
            .map_err(remote_error)?
            .value)
    }

    async fn product(&self, access: &AccountAccess, registration: &str) -> Result<ProductResponse> {
        Ok(VademecumAPI(self.http)
            .product(self.token, &account(access)?, registration)
            .await
            .map_err(remote_error)?
            .value)
    }

    async fn monographs(
        &self,
        access: &AccountAccess,
        query: &MonographQuery,
    ) -> Result<MonographPage> {
        Ok(VademecumAPI(self.http)
            .monographs(self.token, &account(access)?, query)
            .await
            .map_err(remote_error)?
            .value)
    }

    async fn monograph(
        &self,
        access: &AccountAccess,
        monograph: &MonographId,
    ) -> Result<MonographResponse> {
        Ok(VademecumAPI(self.http)
            .monograph(self.token, &account(access)?, monograph)
            .await
            .map_err(remote_error)?
            .value)
    }
}

pub struct VademecumAPI<'a>(pub &'a APITransport);

impl VademecumAPI<'_> {
    pub async fn products(
        &self,
        token: &Secret,
        account: &AccountId,
        query: &ProductQuery,
    ) -> APIResult<APIResponse<ProductPage>> {
        let page = query.page.page.to_string();
        let shows = query.page.shows.to_string();
        let mut params = vec![("page", page.as_str()), ("shows", shows.as_str())];

        if let Some(q) = &query.q {
            params.push(("q", q.as_str()));
        }

        if let Some(monograph) = &query.monograph_id {
            params.push(("monographId", monograph.as_str()));
        }

        self.0
            .request_with_query(
                Method::GET,
                &format!("v1/accounts/{}/vademecum/products", account.as_str()),
                Some(token),
                None,
                &params,
            )
            .await
    }

    pub async fn product(
        &self,
        token: &Secret,
        account: &AccountId,
        registration: &str,
    ) -> APIResult<APIResponse<ProductResponse>> {
        self.0
            .request(
                Method::GET,
                &format!(
                    "v1/accounts/{}/vademecum/products/{}",
                    account.as_str(),
                    encode_path_segment(registration)?
                ),
                Some(token),
                None,
            )
            .await
    }

    pub async fn monographs(
        &self,
        token: &Secret,
        account: &AccountId,
        query: &MonographQuery,
    ) -> APIResult<APIResponse<MonographPage>> {
        let page = query.page.page.to_string();
        let shows = query.page.shows.to_string();
        let mut params = vec![("page", page.as_str()), ("shows", shows.as_str())];

        if let Some(q) = &query.q {
            params.push(("q", q.as_str()));
        }

        self.0
            .request_with_query(
                Method::GET,
                &format!("v1/accounts/{}/vademecum/monographs", account.as_str()),
                Some(token),
                None,
                &params,
            )
            .await
    }

    pub async fn monograph(
        &self,
        token: &Secret,
        account: &AccountId,
        monograph: &MonographId,
    ) -> APIResult<APIResponse<MonographResponse>> {
        self.0
            .request(
                Method::GET,
                &format!(
                    "v1/accounts/{}/vademecum/monographs/{}",
                    account.as_str(),
                    encode_path_segment(monograph.as_str())?
                ),
                Some(token),
                None,
            )
            .await
    }
}

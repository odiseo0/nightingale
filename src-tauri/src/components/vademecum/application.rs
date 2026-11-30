//! Online read use cases. Every read refreshes `GET A/access`, requires an
//! active membership and confirms the refreshed context matches the selected
//! session. Owner and assistant share the same access: no role or clinical
//! permission is consulted, and the API stays the authority on each request.
pub use super::domain::Result;
use super::domain::{
    MonographId, MonographPage, MonographQuery, MonographResponse, ProductPage, ProductQuery,
    ProductResponse, VademecumError,
};
use crate::components::identity::domain::{AccessStatus, AccountAccess};

/// Online port implemented by the API adapter. Callers must not hold a SQLite
/// transaction or mutex across these calls.
pub trait RemoteVademecumPort {
    fn refresh_access(&self) -> impl std::future::Future<Output = Result<AccountAccess>> + Send;

    fn products(
        &self,
        access: &AccountAccess,
        query: &ProductQuery,
    ) -> impl std::future::Future<Output = Result<ProductPage>> + Send;

    fn product(
        &self,
        access: &AccountAccess,
        registration: &str,
    ) -> impl std::future::Future<Output = Result<ProductResponse>> + Send;

    fn monographs(
        &self,
        access: &AccountAccess,
        query: &MonographQuery,
    ) -> impl std::future::Future<Output = Result<MonographPage>> + Send;

    fn monograph(
        &self,
        access: &AccountAccess,
        monograph: &MonographId,
    ) -> impl std::future::Future<Output = Result<MonographResponse>> + Send;
}

/// Successful online read plus the fresh access that authorized it, so the
/// desktop layer can persist the effective response through the access store.
#[derive(Debug)]
pub struct QueryOutcome<T> {
    pub access: AccountAccess,
    pub value: T,
}

fn require_active(access: &AccountAccess) -> Result<()> {
    if access.status != AccessStatus::Active {
        return Err(VademecumError::new(
            "PERMISSION_DENIED",
            "el acceso a la cuenta no está activo",
        ));
    }

    Ok(())
}

async fn authorized(
    remote: &impl RemoteVademecumPort,
    access: &AccountAccess,
) -> Result<AccountAccess> {
    require_active(access)?;

    let fresh = remote.refresh_access().await?;
    require_active(&fresh)?;

    if fresh.context != access.context {
        return Err(VademecumError::new(
            "PERMISSION_DENIED",
            "el acceso remoto no coincide con la sesión",
        ));
    }

    Ok(fresh)
}

pub async fn list_products(
    remote: &impl RemoteVademecumPort,
    access: &AccountAccess,
    query: &ProductQuery,
) -> Result<QueryOutcome<ProductPage>> {
    let fresh = authorized(remote, access).await?;

    Ok(QueryOutcome {
        value: remote.products(&fresh, query).await?,
        access: fresh,
    })
}

pub async fn get_product(
    remote: &impl RemoteVademecumPort,
    access: &AccountAccess,
    registration: &str,
) -> Result<QueryOutcome<ProductResponse>> {
    let fresh = authorized(remote, access).await?;

    Ok(QueryOutcome {
        value: remote.product(&fresh, registration).await?,
        access: fresh,
    })
}

pub async fn list_monographs(
    remote: &impl RemoteVademecumPort,
    access: &AccountAccess,
    query: &MonographQuery,
) -> Result<QueryOutcome<MonographPage>> {
    let fresh = authorized(remote, access).await?;

    Ok(QueryOutcome {
        value: remote.monographs(&fresh, query).await?,
        access: fresh,
    })
}

pub async fn get_monograph(
    remote: &impl RemoteVademecumPort,
    access: &AccountAccess,
    monograph: &MonographId,
) -> Result<QueryOutcome<MonographResponse>> {
    let fresh = authorized(remote, access).await?;

    Ok(QueryOutcome {
        value: remote.monograph(&fresh, monograph).await?,
        access: fresh,
    })
}

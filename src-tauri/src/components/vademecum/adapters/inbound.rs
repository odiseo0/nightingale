//! Vademecum IPC commands. Each command derives account, actor and device
//! from the Rust session only, holds the identity session gate across the
//! online read, and returns the complete typed DTO. There is no generic
//! command, no patient input, no source opener and no response cache.
use super::super::application::{self, QueryOutcome, Result};
use super::super::domain::{
    MonographId, MonographPage, MonographQuery, MonographResponse, PageQuery, ProductPage,
    ProductQuery, ProductResponse, VademecumError,
};
use super::desktop;
use super::online::{OnlineVademecum, remote_error};
use crate::components::identity::desktop::{DesktopSession, credential};
use crate::components::identity::domain::AccountAccess;
use crate::components::identity::repository::SqliteAccessStore;
use crate::platform::config::APIConfig;
use crate::platform::http::APITransport;
use rusqlite::Connection;
use serde::Deserialize;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProductListRequest {
    pub q: Option<String>,
    pub monograph_id: Option<String>,
    pub page: Option<u32>,
    pub shows: Option<u32>,
}

impl TryFrom<ProductListRequest> for ProductQuery {
    type Error = VademecumError;

    fn try_from(value: ProductListRequest) -> Result<Self> {
        Ok(ProductQuery {
            q: value.q,
            monograph_id: value
                .monograph_id
                .map(|id| MonographId::try_from(id.as_str()).map_err(|_| invalid_input()))
                .transpose()?,
            page: page(value.page, value.shows)?,
        })
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProductDetailRequest {
    pub registration_number: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MonographListRequest {
    pub q: Option<String>,
    pub page: Option<u32>,
    pub shows: Option<u32>,
}

impl TryFrom<MonographListRequest> for MonographQuery {
    type Error = VademecumError;

    fn try_from(value: MonographListRequest) -> Result<Self> {
        Ok(MonographQuery {
            q: value.q,
            page: page(value.page, value.shows)?,
        })
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MonographDetailRequest {
    pub monograph_id: String,
}

fn invalid_input() -> VademecumError {
    VademecumError::validation("parámetros de consulta inválidos")
}

fn page(page: Option<u32>, shows: Option<u32>) -> Result<PageQuery> {
    PageQuery::new(page.unwrap_or(1), shows.unwrap_or(100)).map_err(|_| invalid_input())
}

type Work<'a, T> =
    std::pin::Pin<Box<dyn std::future::Future<Output = Result<QueryOutcome<T>>> + Send + 'a>>;

async fn run<T>(
    app: AppHandle,
    work: impl for<'a> FnOnce(&'a OnlineVademecum<'a>, &'a AccountAccess) -> Work<'a, T>,
) -> Result<T> {
    // The identity gate keeps logout/account selection from changing scope
    // between the access refresh and the catalog request.
    let session = app.state::<DesktopSession>();
    let _gate = session.gate.read().await;
    let database = app.state::<Mutex<Connection>>();
    let config = APIConfig::from_environment().map_err(|_| {
        VademecumError::new(
            "SERVICE_UNAVAILABLE",
            "configure la conexión de Nightingale API",
        )
    })?;
    let credential = credential(&config, &database).map_err(|_| {
        VademecumError::new(
            "AUTHENTICATION_REQUIRED",
            "inicie sesión con un dispositivo autorizado",
        )
    })?;
    let access = {
        let connection = database
            .lock()
            .map_err(|_| VademecumError::internal("base local no disponible"))?;
        SqliteAccessStore
            .selected_access(&connection)
            .map_err(|_| VademecumError::internal("base local no disponible"))?
            .ok_or_else(|| {
                VademecumError::new(
                    "AUTHENTICATION_REQUIRED",
                    "inicie sesión y elija una cuenta",
                )
            })?
    };
    let http = APITransport::new(config).map_err(remote_error)?;
    let remote = OnlineVademecum {
        http: &http,
        token: &credential.token,
        scope: &access.context,
    };

    desktop::execute(&database, &access, work(&remote, &access)).await
}

#[tauri::command]
pub async fn vademecum_list_products(
    app: AppHandle,
    request: ProductListRequest,
) -> Result<ProductPage> {
    let query = ProductQuery::try_from(request)?;

    run(app, move |remote, access| {
        Box::pin(async move { application::list_products(remote, access, &query).await })
    })
    .await
}

#[tauri::command]
pub async fn vademecum_get_product(
    app: AppHandle,
    request: ProductDetailRequest,
) -> Result<ProductResponse> {
    run(app, move |remote, access| {
        Box::pin(async move {
            application::get_product(remote, access, &request.registration_number).await
        })
    })
    .await
}

#[tauri::command]
pub async fn vademecum_list_monographs(
    app: AppHandle,
    request: MonographListRequest,
) -> Result<MonographPage> {
    let query = MonographQuery::try_from(request)?;

    run(app, move |remote, access| {
        Box::pin(async move { application::list_monographs(remote, access, &query).await })
    })
    .await
}

#[tauri::command]
pub async fn vademecum_get_monograph(
    app: AppHandle,
    request: MonographDetailRequest,
) -> Result<MonographResponse> {
    let monograph =
        MonographId::try_from(request.monograph_id.as_str()).map_err(|_| invalid_input())?;

    run(app, move |remote, access| {
        Box::pin(async move { application::get_monograph(remote, access, &monograph).await })
    })
    .await
}

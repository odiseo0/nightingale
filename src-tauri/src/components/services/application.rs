//! Native catalog use cases and accepted-data ports.
use super::domain::{
    Currency, DurationMinutes, OfferKey, ProfessionalId, ServiceId, ServiceOfferPatch,
    ServicePatch, ServicePriceAmount, Status, validate_name,
};
use crate::{
    components::identity::domain::{AccessRole, AccessStatus, AccountAccess},
    shared_kernel::{Clock, IdGenerator, NightingaleError, id::OperationContext},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Serialize)]
pub struct ServicesError {
    pub code: String,
    pub message: String,
}

pub type Result<T> = std::result::Result<T, ServicesError>;

impl ServicesError {
    pub fn new(code: &str, message: &str) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
        }
    }
}

impl From<NightingaleError> for ServicesError {
    fn from(error: NightingaleError) -> Self {
        let code = serde_json::to_value(error.code)
            .ok()
            .and_then(|v| v.as_str().map(str::to_owned))
            .unwrap_or_else(|| "INTERNAL_ERROR".into());

        if code == "INTERNAL_ERROR" {
            Self::new(&code, "datos locales de catálogo no disponibles")
        } else {
            Self::new(&code, &error.message)
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceView {
    pub service_id: String,
    pub professional_id: String,
    pub name: String,
    pub default_duration_minutes: i64,
    pub status: String,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServicePriceView {
    pub service_id: String,
    pub professional_id: String,
    pub amount: String,
    pub currency: String,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceOfferPriceView {
    pub professional_id: String,
    pub service_id: String,
    pub amount: String,
    pub currency: String,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceOfferView {
    pub professional_id: String,
    pub service_id: String,
    pub name: String,
    pub default_duration_minutes: i64,
    pub duration_minutes_override: Option<i64>,
    pub effective_duration_minutes: i64,
    pub service_status: String,
    pub status: String,
    pub version: i64,
    pub service_version: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfessionalView {
    pub professional_id: String,
    pub user_id: String,
    pub public_name: String,
    #[serde(default)]
    pub license_mpps: Option<String>,
    #[serde(default)]
    pub medical_board_number: Option<String>,
    #[serde(default)]
    pub specialty_title: Option<String>,
    #[serde(default)]
    pub professional_subtitle: Option<String>,
    pub status: String,
    pub version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceDraft {
    pub service_id: String,
    pub professional_id: String,
    pub name: String,
    pub default_duration_minutes: i64,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServicePriceDraft {
    pub service_id: String,
    pub professional_id: String,
    pub amount: String,
    pub currency: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceOfferPriceDraft {
    pub professional_id: String,
    pub service_id: String,
    pub amount: Option<String>,
    pub currency: Option<String>,
    pub removed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceOfferDraft {
    pub professional_id: String,
    pub service_id: String,
    pub duration_minutes_override: Option<i64>,
    pub status: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfessionalCredentials {
    #[serde(default)]
    pub license_mpps: Option<Option<String>>,
    #[serde(default)]
    pub medical_board_number: Option<Option<String>>,
    #[serde(default)]
    pub specialty_title: Option<Option<String>>,
    #[serde(default)]
    pub professional_subtitle: Option<Option<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnProfessionalProfile {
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfessionalDraft {
    pub professional_id: String,
    pub public_name: String,
    #[serde(default)]
    pub license_mpps: Option<String>,
    #[serde(default)]
    pub medical_board_number: Option<String>,
    #[serde(default)]
    pub specialty_title: Option<String>,
    #[serde(default)]
    pub professional_subtitle: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalChange {
    pub operation_id: String,
    pub action: String,
    pub expected_version: i64,
    pub sync_status: String,
    pub code: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogRow<T, D> {
    pub accepted: Option<T>,
    pub provisional: Option<D>,
    pub is_provisional: bool,
    pub local_changes: Vec<LocalChange>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogScreen {
    pub services: Vec<CatalogRow<ServiceView, ServiceDraft>>,
    pub prices: Vec<CatalogRow<ServicePriceView, ServicePriceDraft>>,
    pub offer_prices: Vec<CatalogRow<ServiceOfferPriceView, ServiceOfferPriceDraft>>,
    pub offers: Vec<CatalogRow<ServiceOfferView, ServiceOfferDraft>>,
    pub professionals: Vec<CatalogRow<ProfessionalView, ProfessionalDraft>>,
    pub can_manage: bool,
    pub can_manage_prices: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMutationResult {
    pub operation_id: String,
    pub entity_type: String,
    pub entity_key: Value,
    pub sync_status: String,
}

/// Future consumers see accepted values only; implementations own their storage.
pub trait CatalogQuery {
    fn list_services(&self, scope: &OperationContext) -> Result<Vec<ServiceView>>;

    fn service(&self, scope: &OperationContext, service: &ServiceId)
    -> Result<Option<ServiceView>>;

    fn list_offers(&self, scope: &OperationContext) -> Result<Vec<ServiceOfferView>>;

    fn offer(
        &self,
        scope: &OperationContext,
        professional: &ProfessionalId,
        service: &ServiceId,
    ) -> Result<Option<ServiceOfferView>>;

    fn list_professionals(&self, scope: &OperationContext) -> Result<Vec<ProfessionalView>>;

    fn professional(
        &self,
        scope: &OperationContext,
        professional: &ProfessionalId,
    ) -> Result<Option<ProfessionalView>>;
}

/// How a booking offer is anchored: an accepted offer keeps both the offer
/// version and the catalog `serviceVersion`; a provisional one keeps the
/// pending operation a new appointment can declare as dependency.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CatalogReference {
    Accepted { version: i64, service_version: i64 },
    Provisional { operation_id: String },
}

/// Booking view of one offered service: professional, effective reference
/// duration for snapshots and both versions. Rows whose local changes are
/// rejected or in conflict are excluded: they cannot be chained.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookingOffer {
    pub professional_id: String,
    pub service_id: String,
    pub service_name: String,
    pub professional_name: String,
    pub effective_duration_minutes: i64,
    pub status: String,
    pub service_status: String,
    pub reference: CatalogReference,
}

/// Public booking read owned by services. Implementations reuse the merged
/// accepted/provisional catalog screen and expose no storage details.
pub trait CatalogBookingQuery {
    fn booking_offer(
        &mut self,
        access: &AccountAccess,
        professional: &ProfessionalId,
        service: &ServiceId,
    ) -> Result<Option<BookingOffer>>;
}

pub enum CatalogMutation {
    CreateService {
        professional: ProfessionalId,
        name: String,
        duration: DurationMinutes,
    },
    UpdateService {
        service: ServiceId,
        version: i64,
        patch: ServicePatch,
    },
    SetServiceStatus {
        service: ServiceId,
        version: i64,
        status: Status,
    },
    SetServicePrice {
        service: ServiceId,
        version: i64,
        amount: ServicePriceAmount,
        currency: Currency,
    },
    SetServiceOfferPrice {
        key: OfferKey,
        version: i64,
        amount: ServicePriceAmount,
        currency: Currency,
    },
    RemoveServiceOfferPrice {
        key: OfferKey,
        version: i64,
    },
    OfferService {
        key: OfferKey,
        adjustment: Option<DurationMinutes>,
    },
    UpdateServiceOffer {
        key: OfferKey,
        version: i64,
        patch: ServiceOfferPatch,
    },
    SetServiceOfferStatus {
        key: OfferKey,
        version: i64,
        status: Status,
    },
    UpdateProfessionalProfile {
        professional: ProfessionalId,
        version: i64,
        public_name: String,
        credentials: Option<ProfessionalCredentials>,
    },
}
impl CatalogMutation {
    pub fn action(&self) -> &'static str {
        match self {
            Self::CreateService { .. } => "CreateService",
            Self::UpdateService { .. } => "UpdateService",
            Self::SetServiceStatus { .. } => "SetServiceStatus",
            Self::SetServicePrice { .. } => "SetServicePrice",
            Self::SetServiceOfferPrice { .. } => "SetServiceOfferPrice",
            Self::RemoveServiceOfferPrice { .. } => "RemoveServiceOfferPrice",
            Self::OfferService { .. } => "OfferService",
            Self::UpdateServiceOffer { .. } => "UpdateServiceOffer",
            Self::SetServiceOfferStatus { .. } => "SetServiceOfferStatus",
            Self::UpdateProfessionalProfile { .. } => "UpdateProfessionalProfile",
        }
    }

    pub fn version(&self) -> i64 {
        match self {
            Self::CreateService { .. } | Self::OfferService { .. } => 0,
            Self::UpdateService { version, .. }
            | Self::SetServiceStatus { version, .. }
            | Self::SetServicePrice { version, .. }
            | Self::SetServiceOfferPrice { version, .. }
            | Self::RemoveServiceOfferPrice { version, .. }
            | Self::UpdateServiceOffer { version, .. }
            | Self::SetServiceOfferStatus { version, .. }
            | Self::UpdateProfessionalProfile { version, .. } => *version,
        }
    }

    pub fn validate(&self) -> Result<()> {
        if !matches!(
            self,
            Self::CreateService { .. }
                | Self::OfferService { .. }
                | Self::SetServicePrice { .. }
                | Self::SetServiceOfferPrice { .. }
        ) && self.version() < 1
        {
            return Err(ServicesError::new(
                "VALIDATION_ERROR",
                "se requiere una versión aceptada positiva",
            ));
        }
        if let Self::SetServicePrice { version, .. } | Self::SetServiceOfferPrice { version, .. } =
            self
            && *version < 0
        {
            return Err(ServicesError::new(
                "VALIDATION_ERROR",
                "la versión del precio no puede ser negativa",
            ));
        }

        match self {
            Self::CreateService { name, .. } => validate_name(name)?,
            Self::UpdateProfessionalProfile { public_name, .. } => validate_name(public_name)?,
            Self::UpdateService { patch, .. } => {
                ServicePatch::new(
                    patch.name.clone(),
                    patch.default_duration_minutes.map(DurationMinutes::get),
                )?;
            }
            _ => {}
        }

        Ok(())
    }
}

pub fn require_read(access: &AccountAccess) -> Result<()> {
    if access.status != AccessStatus::Active {
        return Err(ServicesError::new(
            "PERMISSION_DENIED",
            "la cuenta no tiene acceso activo",
        ));
    }

    Ok(())
}
pub fn require_write(access: &AccountAccess, action: &str) -> Result<()> {
    if access.role != AccessRole::Owner || !access.allows_offline(action) {
        return Err(ServicesError::new(
            "PERMISSION_DENIED",
            "la acción requiere permiso de propietario",
        ));
    }

    Ok(())
}

pub trait CatalogRepository: CatalogQuery {
    fn catalog(&mut self, access: &AccountAccess) -> Result<CatalogScreen>;

    /// Persist local intent and Outbox in the same transaction, after ownership checks.
    fn persist(
        &mut self,
        access: &AccountAccess,
        mutation: CatalogMutation,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<LocalMutationResult>;
}

pub struct CatalogUseCases<'a, R, I, C> {
    pub repository: &'a mut R,
    pub access: &'a AccountAccess,
    pub ids: &'a I,
    pub clock: &'a C,
}
impl<R: CatalogRepository, I: IdGenerator, C: Clock> CatalogUseCases<'_, R, I, C> {
    pub fn list_catalog(&mut self) -> Result<CatalogScreen> {
        require_read(self.access)?;
        self.repository.catalog(self.access)
    }

    fn write(&mut self, mutation: CatalogMutation) -> Result<LocalMutationResult> {
        require_write(self.access, mutation.action())?;
        mutation.validate()?;
        self.repository
            .persist(self.access, mutation, self.ids, self.clock)
    }

    pub fn create_service(
        &mut self,
        professional: ProfessionalId,
        name: String,
        duration: DurationMinutes,
    ) -> Result<LocalMutationResult> {
        self.write(CatalogMutation::CreateService {
            professional,
            name,
            duration,
        })
    }

    pub fn update_service(
        &mut self,
        service: ServiceId,
        version: i64,
        patch: ServicePatch,
    ) -> Result<LocalMutationResult> {
        self.write(CatalogMutation::UpdateService {
            service,
            version,
            patch,
        })
    }

    pub fn set_service_status(
        &mut self,
        service: ServiceId,
        version: i64,
        status: Status,
    ) -> Result<LocalMutationResult> {
        self.write(CatalogMutation::SetServiceStatus {
            service,
            version,
            status,
        })
    }

    pub fn set_service_price(
        &mut self,
        service: ServiceId,
        version: i64,
        amount: ServicePriceAmount,
        currency: Currency,
    ) -> Result<LocalMutationResult> {
        self.write(CatalogMutation::SetServicePrice {
            service,
            version,
            amount,
            currency,
        })
    }

    pub fn set_service_offer_price(
        &mut self,
        key: OfferKey,
        version: i64,
        amount: ServicePriceAmount,
        currency: Currency,
    ) -> Result<LocalMutationResult> {
        self.write(CatalogMutation::SetServiceOfferPrice {
            key,
            version,
            amount,
            currency,
        })
    }

    pub fn remove_service_offer_price(
        &mut self,
        key: OfferKey,
        version: i64,
    ) -> Result<LocalMutationResult> {
        self.write(CatalogMutation::RemoveServiceOfferPrice { key, version })
    }

    pub fn offer_service(
        &mut self,
        key: OfferKey,
        adjustment: Option<DurationMinutes>,
    ) -> Result<LocalMutationResult> {
        self.write(CatalogMutation::OfferService { key, adjustment })
    }

    pub fn update_service_offer(
        &mut self,
        key: OfferKey,
        version: i64,
        patch: ServiceOfferPatch,
    ) -> Result<LocalMutationResult> {
        self.write(CatalogMutation::UpdateServiceOffer {
            key,
            version,
            patch,
        })
    }

    pub fn set_service_offer_status(
        &mut self,
        key: OfferKey,
        version: i64,
        status: Status,
    ) -> Result<LocalMutationResult> {
        self.write(CatalogMutation::SetServiceOfferStatus {
            key,
            version,
            status,
        })
    }

    pub fn update_professional_profile(
        &mut self,
        professional: ProfessionalId,
        version: i64,
        public_name: String,
    ) -> Result<LocalMutationResult> {
        self.update_professional_profile_with_credentials(
            professional,
            version,
            public_name,
            None,
        )
    }

    pub fn update_professional_profile_with_credentials(
        &mut self,
        professional: ProfessionalId,
        version: i64,
        public_name: String,
        credentials: Option<ProfessionalCredentials>,
    ) -> Result<LocalMutationResult> {
        let trimmed_name = public_name.trim().to_owned();
        if trimmed_name.is_empty() || trimmed_name.chars().count() > 200 {
            return Err(ServicesError::new(
                "VALIDATION_ERROR",
                "nombre público inválido (1 a 200 caracteres)",
            ));
        }
        let normalized_credentials = credentials
            .map(|c| -> Result<ProfessionalCredentials> {
                fn clean(
                    field: Option<Option<String>>,
                    max_len: usize,
                    label: &str,
                ) -> Result<Option<Option<String>>> {
                    match field {
                        None => Ok(None),
                        Some(None) => Ok(Some(None)),
                        Some(Some(raw)) => {
                            let trimmed = raw.trim();
                            if trimmed.is_empty() || trimmed.chars().count() > max_len {
                                return Err(ServicesError::new(
                                    "VALIDATION_ERROR",
                                    &format!("{label} inválido (máximo {max_len} caracteres)"),
                                ));
                            }
                            Ok(Some(Some(trimmed.to_owned())))
                        }
                    }
                }
                Ok(ProfessionalCredentials {
                    license_mpps: clean(c.license_mpps, 80, "licencia MPPS")?,
                    medical_board_number: clean(
                        c.medical_board_number,
                        80,
                        "número de colegio médico",
                    )?,
                    specialty_title: clean(c.specialty_title, 160, "título de especialidad")?,
                    professional_subtitle: clean(
                        c.professional_subtitle,
                        200,
                        "subtítulo profesional",
                    )?,
                })
            })
            .transpose()?;
        self.write(CatalogMutation::UpdateProfessionalProfile {
            professional,
            version,
            public_name: trimmed_name,
            credentials: normalized_credentials,
        })
    }
}

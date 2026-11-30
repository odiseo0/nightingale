//! Exact response models of the vademecum contract (`api-v1.3`, cut
//! 2026-11-22) and the typed list inputs. Every field is required; nullable
//! fields use `required_nullable` so a missing field fails instead of
//! silently becoming null. Unknown enum values fail deserialization and map
//! to `InvalidResponse`; they are never collapsed into a normal state.
use crate::components::sync::adapters::api::required_nullable;
use crate::platform::http::{APICode, APIFailure, APIResult};
use serde::{Deserialize, Serialize};

fn invalid() -> APIFailure {
    APIFailure::local(APICode::ValidationError)
}

/// Stable local error: a contract code plus a safe local message. Remote
/// messages, response bodies, search text and source URLs never enter it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VademecumError {
    pub code: String,
    pub message: String,
}

pub type Result<T> = std::result::Result<T, VademecumError>;

impl VademecumError {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
        }
    }

    pub fn validation(message: impl Into<String>) -> Self {
        Self::new("VALIDATION_ERROR", message)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new("INTERNAL_ERROR", message)
    }
}

/// Lowercase slug `^[a-z0-9]+(?:-[a-z0-9]+)*$` used by monograph IDs,
/// ingredient IDs and the product list filter.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MonographId(String);

impl MonographId {
    pub fn try_from(value: &str) -> APIResult<Self> {
        let valid = !value.is_empty()
            && value.split('-').all(|part| {
                !part.is_empty()
                    && part
                        .bytes()
                        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
            });

        if !valid {
            return Err(invalid());
        }

        Ok(Self(value.to_owned()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl std::fmt::Display for MonographId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

/// Page bounds of the contract: `page` starts at 1; `shows` is 1..=500 with
/// server default 100.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PageQuery {
    pub page: u32,
    pub shows: u32,
}

impl PageQuery {
    pub fn new(page: u32, shows: u32) -> APIResult<Self> {
        if page < 1 || !(1..=500).contains(&shows) {
            return Err(invalid());
        }

        Ok(Self { page, shows })
    }
}

impl Default for PageQuery {
    fn default() -> Self {
        Self {
            page: 1,
            shows: 100,
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct ProductQuery {
    pub q: Option<String>,
    pub monograph_id: Option<MonographId>,
    pub page: PageQuery,
}

#[derive(Debug, Clone, Default)]
pub struct MonographQuery {
    pub q: Option<String>,
    pub page: PageQuery,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IngredientLinkStatus {
    Complete,
    Unlinked,
    MissingIngredient,
    HistoricalComplete,
    ProductReference,
    InferredComplete,
    CombinationOnly,
    HistoricalPartial,
    InferredPartial,
    Partial,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IngredientResolution {
    SourceText,
    HistoricalProductMatch,
    Unresolved,
    ProductNameInference,
    ProductReference,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReviewStatus {
    PendingLocalReview,
    Reviewed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AlertSeverity {
    Informational,
    Important,
    Critical,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IndicationType {
    Primary,
    Secondary,
    OffLabel,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AdverseFrequency {
    VeryCommon,
    Common,
    Uncommon,
    Rare,
    VeryRare,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AdverseEffectType {
    Systemic,
    Localized,
    Unspecified,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InteractionType {
    Drug,
    Food,
    Laboratory,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PopulationStatus {
    Contraindicated,
    NotRecommended,
    AssessRiskBenefit,
    DoseAdjustmentRequired,
    NoAdjustment,
    NoData,
    ReviewRequired,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Trimester {
    #[serde(rename = "1T")]
    First,
    #[serde(rename = "2T")]
    Second,
    #[serde(rename = "3T")]
    Third,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExtractionMethod {
    Manual,
    SourceSection,
    SourceSummary,
    AutomatedTableExtraction,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CatalogContext {
    pub schema_version: String,
    pub registry_cutoff_date: String,
    pub medical_notice: String,
    pub source_sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReferenceSource {
    pub title: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProductReference {
    pub match_note: String,
    pub monograph_ids: Vec<String>,
    pub scope: String,
    pub sources: Vec<ReferenceSource>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Product {
    pub registration_number: String,
    pub name: String,
    pub active_ingredient_text: String,
    pub approved_at: String,
    pub valid_until: String,
    pub representative: String,
    #[serde(deserialize_with = "required_nullable")]
    pub manufacturer: Option<String>,
    pub monograph_ids: Vec<String>,
    pub combination_monograph_ids: Vec<String>,
    pub canonical_ingredient_ids: Vec<String>,
    pub ingredient_link_status: IngredientLinkStatus,
    pub ingredient_resolution: IngredientResolution,
    #[serde(deserialize_with = "required_nullable")]
    pub product_reference: Option<ProductReference>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProductPage {
    pub catalog: CatalogContext,
    pub items: Vec<Product>,
    pub total: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProductResponse {
    pub catalog: CatalogContext,
    pub product: Product,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Atc {
    pub code: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Review {
    pub status: ReviewStatus,
    #[serde(deserialize_with = "required_nullable")]
    pub date: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub reviewer: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MonographSummary {
    pub id: String,
    pub name: String,
    pub sismed_aliases: Vec<String>,
    pub atc: Atc,
    pub review: Review,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MonographPage {
    pub catalog: CatalogContext,
    pub items: Vec<MonographSummary>,
    pub total: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MonographSource {
    pub id: String,
    pub title: String,
    pub url: String,
    pub consulted_on: String,
    #[serde(deserialize_with = "required_nullable")]
    pub revised_on: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub updated_on: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Provenance {
    pub source_id: String,
    #[serde(deserialize_with = "required_nullable")]
    pub source_section: Option<String>,
    pub path: String,
    pub extraction_method: ExtractionMethod,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReferenceSpecialty {
    pub name: String,
    pub pharmaceutical_form: String,
    pub concentration: String,
    pub country: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TherapeuticGroup {
    pub atc_code: String,
    pub associations: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PharmacologicalSection {
    pub summary: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PharmacologicalProfile {
    pub administration_and_food: PharmacologicalSection,
    pub metabolism_and_activation: PharmacologicalSection,
    pub duration_and_half_life: PharmacologicalSection,
    pub elimination_and_excretion: PharmacologicalSection,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Form {
    pub substance: String,
    pub pharmaceutical_form: String,
    pub concentration: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Indication {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: IndicationType,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Alert {
    pub name: String,
    pub description: String,
    pub severity: AlertSeverity,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Posology {
    pub population: String,
    pub indication: String,
    #[serde(deserialize_with = "required_nullable")]
    pub specific_indication: Option<String>,
    pub pharmaceutical_form: String,
    pub route: String,
    pub usual_dose: String,
    #[serde(deserialize_with = "required_nullable")]
    pub maximum_frequency: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub common_adjustments: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub monitoring: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Contraindication {
    pub category: String,
    pub title: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Interaction {
    #[serde(rename = "type")]
    pub kind: InteractionType,
    pub agent: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AdverseEffect {
    pub name: String,
    pub system: String,
    pub frequency: AdverseFrequency,
    #[serde(rename = "type")]
    pub kind: AdverseEffectType,
    #[serde(deserialize_with = "required_nullable")]
    pub action: Option<String>,
    #[serde(deserialize_with = "required_nullable")]
    pub critical: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Safety {
    pub contraindications: Vec<Contraindication>,
    pub precautions: Vec<String>,
    pub interactions: Vec<Interaction>,
    pub adverse_effects: Vec<AdverseEffect>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Population {
    pub label: String,
    pub status: PopulationStatus,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PregnancyPopulation {
    pub label: String,
    pub status: PopulationStatus,
    pub trimesters: Vec<Trimester>,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SpecialPopulations {
    pub pregnancy: PregnancyPopulation,
    pub breastfeeding: Population,
    pub pediatrics: Population,
    pub older_adults: Population,
    pub renal_impairment: Population,
    pub hepatic_impairment: Population,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Monograph {
    pub schema_version: String,
    pub id: String,
    pub name: String,
    pub sismed_aliases: Vec<String>,
    pub atc: Atc,
    pub therapeutic_group: TherapeuticGroup,
    pub therapeutic_overview: String,
    pub mechanism_of_action: String,
    pub indications: Vec<Indication>,
    pub alerts: Vec<Alert>,
    pub posology: Vec<Posology>,
    pub forms: Vec<Form>,
    pub reference_specialties: Vec<ReferenceSpecialty>,
    pub special_populations: SpecialPopulations,
    pub safety: Safety,
    pub pharmacological_profile: PharmacologicalProfile,
    pub sources: Vec<MonographSource>,
    pub provenance: Vec<Provenance>,
    pub review: Review,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MonographResponse {
    pub catalog: CatalogContext,
    pub monograph: Monograph,
}

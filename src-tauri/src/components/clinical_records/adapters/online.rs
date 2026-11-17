use super::super::application::Section;
use crate::components::identity::domain::{AccessStatus, AccountAccess, ClinicalLevel};
use crate::components::sync::adapters::remote_models::MemberClinicalPermissionsResponse;
use crate::platform::http::{APICode, APIFailure, APIResult, APITransport};
use crate::platform::secrets::Secret;
use crate::shared_kernel::id::{AccountId, UserId, canonical_uuid_v7};
use reqwest::Method;
use serde_json::Value;

pub struct ClinicalOnline<'a> {
    pub http: &'a APITransport,
    pub token: &'a Secret,
    pub access: &'a AccountAccess,
}

impl ClinicalOnline<'_> {
    fn authorize(&self, section: Section) -> APIResult<()> {
        if self.access.status == AccessStatus::Active
            && self.access.clinical_level(match section {
                Section::Profile => {
                    crate::components::identity::domain::ClinicalSection::ClinicalProfile
                }
                Section::Conditions => {
                    crate::components::identity::domain::ClinicalSection::Conditions
                }
                Section::Allergies => {
                    crate::components::identity::domain::ClinicalSection::Allergies
                }
                Section::Encounters => {
                    crate::components::identity::domain::ClinicalSection::Encounters
                }
                Section::Notes => crate::components::identity::domain::ClinicalSection::Notes,
                Section::Measurements => {
                    crate::components::identity::domain::ClinicalSection::Measurements
                }
                Section::Immunizations => {
                    crate::components::identity::domain::ClinicalSection::Immunizations
                }
                Section::Antecedents => {
                    crate::components::identity::domain::ClinicalSection::Antecedents
                }
            }) != ClinicalLevel::None
        {
            Ok(())
        } else {
            Err(APIFailure::local(APICode::PermissionDenied))
        }
    }

    fn id(value: &str) -> APIResult<&str> {
        canonical_uuid_v7(value)
            .map(|_| value)
            .map_err(|_| APIFailure::local(APICode::ValidationError))
    }

    async fn get(&self, section: Section, path: String) -> APIResult<Value> {
        self.authorize(section)?;

        Ok(self
            .http
            .request(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{path}",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
            )
            .await?
            .value)
    }

    pub async fn detail(
        &self,
        section: Section,
        patient: &str,
        id: Option<&str>,
    ) -> APIResult<Value> {
        let patient = Self::id(patient)?;
        let resource = match (section, id) {
            (Section::Profile, None) => "clinical-profile".into(),
            (Section::Conditions, None) => "conditions".into(),
            (Section::Allergies, None) => "allergy-intolerances".into(),
            (Section::Encounters, None) => "encounters".into(),
            (Section::Notes, None) => "notes".into(),
            (Section::Measurements, None) => "measurements".into(),
            (Section::Immunizations, None) => "immunizations".into(),
            (Section::Antecedents, None) => "antecedents".into(),
            (Section::Conditions, Some(id)) => format!("conditions/{}", Self::id(id)?),
            (Section::Allergies, Some(id)) => format!("allergy-intolerances/{}", Self::id(id)?),
            (Section::Encounters, Some(id)) => format!("encounters/{}", Self::id(id)?),
            (Section::Notes, Some(id)) => format!("notes/{}", Self::id(id)?),
            (Section::Measurements, Some(id)) => format!("measurements/{}", Self::id(id)?),
            (Section::Immunizations, Some(id)) => format!("immunizations/{}", Self::id(id)?),
            (Section::Antecedents, Some(id)) => format!("antecedents/{}", Self::id(id)?),
            (Section::Profile, Some(_)) => return Err(APIFailure::local(APICode::ValidationError)),
        };
        self.get(section, format!("{patient}/{resource}")).await
    }

    pub async fn history(&self, section: Section, patient: &str, id: &str) -> APIResult<Value> {
        self.authorize(section)?;
        let patient = Self::id(patient)?;
        let id = Self::id(id)?;
        let prefix = match section {
            Section::Profile => "clinical-profile",
            Section::Conditions => "conditions",
            Section::Allergies => "allergy-intolerances",
            Section::Encounters => "encounters",
            Section::Notes => "notes",
            Section::Measurements => "measurements",
            Section::Immunizations => "immunizations",
            Section::Antecedents => "antecedents",
        };
        let path = if section == Section::Profile {
            format!("{patient}/{prefix}/history")
        } else {
            format!("{patient}/{prefix}/{id}/history")
        };

        self.get(section, path).await
    }

    pub async fn review_history(&self, section: Section, patient: &str) -> APIResult<Value> {
        let key = match section {
            Section::Conditions => "conditions",
            Section::Allergies => "allergies",
            _ => return Err(APIFailure::local(APICode::ValidationError)),
        };

        self.get(
            section,
            format!("{}/clinical-sections/{key}/history", Self::id(patient)?),
        )
        .await
    }

    pub async fn birth_date_changes(&self, patient: &str) -> APIResult<Value> {
        self.get(
            Section::Profile,
            format!("{}/birth-date-changes", Self::id(patient)?),
        )
        .await
    }

    pub async fn last_visit(&self, patient: &str) -> APIResult<Value> {
        self.get(
            Section::Encounters,
            format!("{}/last-visit", Self::id(patient)?),
        )
        .await
    }

    pub async fn measurement_summary(&self, patient: &str) -> APIResult<Value> {
        self.get(
            Section::Measurements,
            format!("{}/measurements/summary", Self::id(patient)?),
        )
        .await
    }

    pub async fn clinical_history(&self, patient: &str) -> APIResult<Value> {
        let Some(permissions) = &self.access.clinical_permissions else {
            return Err(APIFailure::local(APICode::PermissionDenied));
        };

        if self.access.status != AccessStatus::Active
            || [
                &permissions.clinical_profile,
                &permissions.conditions,
                &permissions.allergies,
                &permissions.encounters,
                &permissions.notes,
                &permissions.measurements,
                &permissions.immunizations,
                &permissions.antecedents,
            ]
            .into_iter()
            .all(|level| *level == ClinicalLevel::None)
        {
            return Err(APIFailure::local(APICode::PermissionDenied));
        }

        Ok(self
            .http
            .request(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{}/clinical-history",
                    self.access.context.account_id.as_str(),
                    Self::id(patient)?
                ),
                Some(self.token),
                None,
            )
            .await?
            .value)
    }
}

pub async fn member_permissions(
    http: &APITransport,
    token: &Secret,
    account: &AccountId,
    user: &UserId,
) -> APIResult<MemberClinicalPermissionsResponse> {
    Ok(http
        .request(
            Method::GET,
            &format!(
                "v1/accounts/{}/members/{}/clinical-permissions",
                account.as_str(),
                user.as_str()
            ),
            Some(token),
            None,
        )
        .await?
        .value)
}

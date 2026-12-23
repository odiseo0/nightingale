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

impl super::super::analytics::MeasurementKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Weight => "weight",
            Self::Temperature => "temperature",
            Self::OxygenSaturation => "oxygen_saturation",
            Self::HeartRate => "heart_rate",
            Self::BloodPressure => "blood_pressure",
            Self::Length => "length",
            Self::Height => "height",
            Self::HeadCircumference => "head_circumference",
            Self::RespiratoryRate => "respiratory_rate",
            Self::MidUpperArmCircumference => "mid_upper_arm_circumference",
            Self::AbdominalCircumference => "abdominal_circumference",
            Self::ThoracicCircumference => "thoracic_circumference",
            Self::AnteriorFontanelle => "anterior_fontanelle",
        }
    }
}

impl super::super::analytics::GrowthIndicator {
    fn as_str(self) -> &'static str {
        match self {
            Self::WeightForAge => "weight_for_age",
            Self::LengthHeightForAge => "length_height_for_age",
            Self::WeightForLength => "weight_for_length",
            Self::BmiForAge => "bmi_for_age",
            Self::HeadCircumferenceForAge => "head_circumference_for_age",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CareChildKind {
    Goal,
    Action,
    Review,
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
                Section::CarePlans => {
                    crate::components::identity::domain::ClinicalSection::CarePlans
                }
                Section::DeclaredMedications => {
                    crate::components::identity::domain::ClinicalSection::DeclaredMedications
                }
                Section::DiagnosticReports => {
                    crate::components::identity::domain::ClinicalSection::DiagnosticReports
                }
                Section::SpecialtyTemplates => {
                    crate::components::identity::domain::ClinicalSection::SpecialtyTemplates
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
            (Section::CarePlans, None) => "care-plans".into(),
            (Section::DeclaredMedications, None) => "declared-medications".into(),
            (Section::DiagnosticReports, None) => "diagnostic-reports".into(),
            (Section::CarePlans, Some(id)) => format!("care-plans/{}", Self::id(id)?),
            (Section::DeclaredMedications, Some(id)) => {
                format!("declared-medications/{}", Self::id(id)?)
            }
            (Section::DiagnosticReports, Some(id)) => {
                format!("diagnostic-reports/{}", Self::id(id)?)
            }
            // Templates are account-scoped and dentistry/records use their own
            // online routes; the generic patient detail path does not apply.
            (Section::SpecialtyTemplates, _) => {
                return Err(APIFailure::local(APICode::ValidationError));
            }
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
            Section::CarePlans => "care-plans",
            Section::DeclaredMedications => "declared-medications",
            Section::DiagnosticReports => "diagnostic-reports",
            Section::SpecialtyTemplates => return Err(APIFailure::local(APICode::ValidationError)),
        };
        let path = if section == Section::Profile {
            format!("{patient}/{prefix}/history")
        } else {
            format!("{patient}/{prefix}/{id}/history")
        };

        self.get(section, path).await
    }

    /// Online declared-medication list with the documented filters and
    /// pagination. History stays on its own `/history` route (see `history`).
    pub async fn declared_medication_list(
        &self,
        patient: &str,
        record_status: Option<serde_json::Value>,
        review_status: Option<serde_json::Value>,
        source_type: Option<serde_json::Value>,
        page: i64,
        shows: i64,
    ) -> APIResult<Value> {
        self.authorize(Section::DeclaredMedications)?;
        let patient = Self::id(patient)?;
        if page < 1 || !(1..=500).contains(&shows) {
            return Err(APIFailure::local(APICode::ValidationError));
        }

        let mut query = vec![("page", page.to_string()), ("shows", shows.to_string())];
        for (name, value) in [
            ("recordStatus", record_status),
            ("reviewStatus", review_status),
            ("sourceType", source_type),
        ] {
            if let Some(value) = value {
                query.push((
                    name,
                    value
                        .as_str()
                        .ok_or_else(|| APIFailure::local(APICode::ValidationError))?
                        .to_owned(),
                ));
            }
        }

        Ok(self
            .http
            .request_with_query(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/declared-medications",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
                &query
                    .iter()
                    .map(|(name, value)| (*name, value.as_str()))
                    .collect::<Vec<_>>(),
            )
            .await?
            .value)
    }

    /// Care child resource: goals, actions, or reviews under one plan.
    fn care_path(child: CareChildKind) -> &'static str {
        match child {
            CareChildKind::Goal => "goals",
            CareChildKind::Action => "actions",
            CareChildKind::Review => "reviews",
        }
    }

    fn validate_page(page: i64, shows: i64) -> APIResult<()> {
        if page < 1 || !(1..=500).contains(&shows) {
            return Err(APIFailure::local(APICode::ValidationError));
        }

        Ok(())
    }

    /// All twelve care GET routes: plan list/detail/history and the nested
    /// goal/action/review list/detail/history routes.
    pub async fn care_plan_list(&self, patient: &str, page: i64, shows: i64) -> APIResult<Value> {
        self.authorize(Section::CarePlans)?;
        let patient = Self::id(patient)?;
        Self::validate_page(page, shows)?;

        Ok(self
            .http
            .request_with_query(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/care-plans",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
                &[
                    ("page", page.to_string().as_str()),
                    ("shows", shows.to_string().as_str()),
                ],
            )
            .await?
            .value)
    }

    pub async fn care_plan_detail(&self, patient: &str, plan: &str) -> APIResult<Value> {
        self.authorize(Section::CarePlans)?;
        let patient = Self::id(patient)?;
        let plan = Self::id(plan)?;

        Ok(self
            .http
            .request(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/care-plans/{plan}",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
            )
            .await?
            .value)
    }

    async fn care_child_get(
        &self,
        patient: &str,
        plan: &str,
        child: CareChildKind,
        suffix: &str,
    ) -> APIResult<Value> {
        self.authorize(Section::CarePlans)?;
        let patient = Self::id(patient)?;
        let plan = Self::id(plan)?;

        Ok(self
            .http
            .request(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/care-plans/{plan}/{}{suffix}",
                    self.access.context.account_id.as_str(),
                    Self::care_path(child),
                ),
                Some(self.token),
                None,
            )
            .await?
            .value)
    }

    pub async fn care_plan_history(&self, patient: &str, plan: &str) -> APIResult<Value> {
        self.authorize(Section::CarePlans)?;
        let patient = Self::id(patient)?;
        let plan = Self::id(plan)?;

        Ok(self
            .http
            .request(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/care-plans/{plan}/history",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
            )
            .await?
            .value)
    }

    pub async fn care_child_list(
        &self,
        patient: &str,
        plan: &str,
        child: CareChildKind,
        page: i64,
        shows: i64,
    ) -> APIResult<Value> {
        self.authorize(Section::CarePlans)?;
        let patient = Self::id(patient)?;
        let plan = Self::id(plan)?;
        Self::validate_page(page, shows)?;

        Ok(self
            .http
            .request_with_query(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/care-plans/{plan}/{}",
                    self.access.context.account_id.as_str(),
                    Self::care_path(child),
                ),
                Some(self.token),
                None,
                &[
                    ("page", page.to_string().as_str()),
                    ("shows", shows.to_string().as_str()),
                ],
            )
            .await?
            .value)
    }

    pub async fn care_child_detail(
        &self,
        patient: &str,
        plan: &str,
        child: CareChildKind,
        id: &str,
    ) -> APIResult<Value> {
        let id = Self::id(id)?;
        self.care_child_get(patient, plan, child, &format!("/{id}"))
            .await
    }

    pub async fn care_child_history(
        &self,
        patient: &str,
        plan: &str,
        child: CareChildKind,
        id: &str,
    ) -> APIResult<Value> {
        let id = Self::id(id)?;
        self.care_child_get(patient, plan, child, &format!("/{id}/history"))
            .await
    }

    /// Report metadata routes. Content bytes use the bounded explicit path in
    /// `download_attachment_content`, never the JSON pipeline.
    pub async fn diagnostic_report_list(
        &self,
        patient: &str,
        page: i64,
        shows: i64,
    ) -> APIResult<Value> {
        self.authorize(Section::DiagnosticReports)?;
        let patient = Self::id(patient)?;
        Self::validate_page(page, shows)?;

        Ok(self
            .http
            .request_with_query(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/diagnostic-reports",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
                &[
                    ("page", page.to_string().as_str()),
                    ("shows", shows.to_string().as_str()),
                ],
            )
            .await?
            .value)
    }

    pub async fn report_results(
        &self,
        patient: &str,
        report: &str,
        page: i64,
        shows: i64,
    ) -> APIResult<Value> {
        self.authorize(Section::DiagnosticReports)?;
        let patient = Self::id(patient)?;
        let report = Self::id(report)?;
        Self::validate_page(page, shows)?;

        Ok(self
            .http
            .request_with_query(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/diagnostic-reports/{report}/results",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
                &[
                    ("page", page.to_string().as_str()),
                    ("shows", shows.to_string().as_str()),
                ],
            )
            .await?
            .value)
    }

    pub async fn attachment_metadata(&self, patient: &str, attachment: &str) -> APIResult<Value> {
        self.authorize(Section::DiagnosticReports)?;
        let patient = Self::id(patient)?;
        let attachment = Self::id(attachment)?;

        Ok(self
            .http
            .request(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/report-attachments/{attachment}",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
            )
            .await?
            .value)
    }

    /// Bounded, reauthorized attachment download. The caller verifies length
    /// and hash against accepted metadata; redirects are never followed.
    pub async fn download_attachment_content(
        &self,
        patient: &str,
        attachment: &str,
    ) -> APIResult<crate::platform::http::AttachmentContent> {
        self.authorize(Section::DiagnosticReports)?;
        let patient = Self::id(patient)?;
        let attachment = Self::id(attachment)?;

        Ok(self
            .http
            .attachment_content(
                &format!(
                    "v1/accounts/{}/patients/{patient}/report-attachments/{attachment}/content",
                    self.access.context.account_id.as_str()
                ),
                self.token,
            )
            .await?
            .value)
    }

    /// Account-scoped specialty template routes (no patient segment) plus the
    /// patient-scoped record routes; all six contract paths reauthorize the
    /// `specialtyTemplates` section on every call.
    pub async fn specialty_template_list(
        &self,
        page: i64,
        shows: i64,
        template_status: Option<Value>,
    ) -> APIResult<Value> {
        self.authorize(Section::SpecialtyTemplates)?;
        Self::validate_page(page, shows)?;
        let mut query = vec![("page", page.to_string()), ("shows", shows.to_string())];
        if let Some(status) = template_status {
            query.push((
                "templateStatus",
                status
                    .as_str()
                    .ok_or_else(|| APIFailure::local(APICode::ValidationError))?
                    .to_owned(),
            ));
        }

        Ok(self
            .http
            .request_with_query(
                Method::GET,
                &format!(
                    "v1/accounts/{}/specialty-templates",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
                &query
                    .iter()
                    .map(|(name, value)| (*name, value.as_str()))
                    .collect::<Vec<_>>(),
            )
            .await?
            .value)
    }

    pub async fn specialty_template_detail(&self, template: &str) -> APIResult<Value> {
        self.authorize(Section::SpecialtyTemplates)?;
        let template = Self::id(template)?;

        Ok(self
            .http
            .request(
                Method::GET,
                &format!(
                    "v1/accounts/{}/specialty-templates/{template}",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
            )
            .await?
            .value)
    }

    pub async fn specialty_template_history(&self, template: &str) -> APIResult<Value> {
        self.authorize(Section::SpecialtyTemplates)?;
        let template = Self::id(template)?;

        Ok(self
            .http
            .request(
                Method::GET,
                &format!(
                    "v1/accounts/{}/specialty-templates/{template}/history",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
            )
            .await?
            .value)
    }

    pub async fn specialty_record_list(
        &self,
        patient: &str,
        page: i64,
        shows: i64,
        template_id: Option<&str>,
    ) -> APIResult<Value> {
        self.authorize(Section::SpecialtyTemplates)?;
        let patient = Self::id(patient)?;
        Self::validate_page(page, shows)?;
        let mut query = vec![("page", page.to_string()), ("shows", shows.to_string())];
        if let Some(template) = template_id {
            query.push(("templateId", Self::id(template)?.to_owned()));
        }

        Ok(self
            .http
            .request_with_query(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/specialty-records",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
                &query
                    .iter()
                    .map(|(name, value)| (*name, value.as_str()))
                    .collect::<Vec<_>>(),
            )
            .await?
            .value)
    }

    pub async fn specialty_record_detail(&self, patient: &str, record: &str) -> APIResult<Value> {
        self.authorize(Section::SpecialtyTemplates)?;
        let patient = Self::id(patient)?;
        let record = Self::id(record)?;

        Ok(self
            .http
            .request(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/specialty-records/{record}",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
            )
            .await?
            .value)
    }

    pub async fn specialty_record_history(&self, patient: &str, record: &str) -> APIResult<Value> {
        self.authorize(Section::SpecialtyTemplates)?;
        let patient = Self::id(patient)?;
        let record = Self::id(record)?;

        Ok(self
            .http
            .request(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/specialty-records/{record}/history",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
            )
            .await?
            .value)
    }

    /// Dental finding routes: documented filters, nested treatment lists, and
    /// treatment detail/history on their own paths. All six contract routes
    /// reauthorize the `specialtyTemplates` section on every call.
    #[allow(clippy::too_many_arguments)]
    pub async fn dental_finding_list(
        &self,
        patient: &str,
        page: i64,
        shows: i64,
        tooth_fdi: Option<i64>,
        finding_kind: Option<Value>,
        finding_status: Option<Value>,
        record_status: Option<Value>,
    ) -> APIResult<Value> {
        self.authorize(Section::SpecialtyTemplates)?;
        let patient = Self::id(patient)?;
        Self::validate_page(page, shows)?;
        let mut query = vec![("page", page.to_string()), ("shows", shows.to_string())];
        if let Some(tooth) = tooth_fdi {
            if !crate::components::clinical_records::dentistry::valid_tooth_fdi(tooth) {
                return Err(APIFailure::local(APICode::ValidationError));
            }
            query.push(("toothFdi", tooth.to_string()));
        }
        for (name, value) in [
            ("findingKind", finding_kind),
            ("findingStatus", finding_status),
            ("recordStatus", record_status),
        ] {
            if let Some(value) = value {
                query.push((
                    name,
                    value
                        .as_str()
                        .ok_or_else(|| APIFailure::local(APICode::ValidationError))?
                        .to_owned(),
                ));
            }
        }

        Ok(self
            .http
            .request_with_query(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/dental-findings",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
                &query
                    .iter()
                    .map(|(name, value)| (*name, value.as_str()))
                    .collect::<Vec<_>>(),
            )
            .await?
            .value)
    }

    pub async fn dental_finding_detail(&self, patient: &str, finding: &str) -> APIResult<Value> {
        self.authorize(Section::SpecialtyTemplates)?;
        let patient = Self::id(patient)?;
        let finding = Self::id(finding)?;

        Ok(self
            .http
            .request(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/dental-findings/{finding}",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
            )
            .await?
            .value)
    }

    pub async fn dental_finding_history(&self, patient: &str, finding: &str) -> APIResult<Value> {
        self.authorize(Section::SpecialtyTemplates)?;
        let patient = Self::id(patient)?;
        let finding = Self::id(finding)?;

        Ok(self
            .http
            .request(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/dental-findings/{finding}/history",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
            )
            .await?
            .value)
    }

    pub async fn dental_treatment_list(
        &self,
        patient: &str,
        finding: &str,
        page: i64,
        shows: i64,
    ) -> APIResult<Value> {
        self.authorize(Section::SpecialtyTemplates)?;
        let patient = Self::id(patient)?;
        let finding = Self::id(finding)?;
        Self::validate_page(page, shows)?;

        Ok(self
            .http
            .request_with_query(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/dental-findings/{finding}/treatments",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
                &[
                    ("page", page.to_string().as_str()),
                    ("shows", shows.to_string().as_str()),
                ],
            )
            .await?
            .value)
    }

    pub async fn dental_treatment_detail(
        &self,
        patient: &str,
        treatment: &str,
    ) -> APIResult<Value> {
        self.authorize(Section::SpecialtyTemplates)?;
        let patient = Self::id(patient)?;
        let treatment = Self::id(treatment)?;

        Ok(self
            .http
            .request(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/dental-treatments/{treatment}",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
            )
            .await?
            .value)
    }

    pub async fn dental_treatment_history(
        &self,
        patient: &str,
        treatment: &str,
    ) -> APIResult<Value> {
        self.authorize(Section::SpecialtyTemplates)?;
        let patient = Self::id(patient)?;
        let treatment = Self::id(treatment)?;

        Ok(self
            .http
            .request(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/dental-treatments/{treatment}/history",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
            )
            .await?
            .value)
    }

    /// Online-only individual measurement series. `points` and `total` are
    /// independent (a page holds fewer points than the total); corrected
    /// points replace their predecessors server-side and arrive in returned
    /// order. Never synthesized locally.
    pub async fn measurement_series(
        &self,
        patient: &str,
        kind: super::super::analytics::MeasurementKind,
        page: i64,
        shows: i64,
    ) -> APIResult<Value> {
        self.authorize(Section::Measurements)?;
        let patient = Self::id(patient)?;
        Self::validate_page(page, shows)?;

        Ok(self
            .http
            .request_with_query(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/analytics/series",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
                &[
                    ("kind", kind.as_str()),
                    ("page", page.to_string().as_str()),
                    ("shows", shows.to_string().as_str()),
                ],
            )
            .await?
            .value)
    }

    /// Online-only individual growth. Reference data is optional per point and
    /// per response; the desktop never derives percentiles, bands, or WHO
    /// coverage from it.
    pub async fn growth(
        &self,
        patient: &str,
        indicator: super::super::analytics::GrowthIndicator,
        include_reference_bands: bool,
        reference_code: Option<&str>,
    ) -> APIResult<Value> {
        self.authorize(Section::Measurements)?;
        let patient = Self::id(patient)?;
        let mut query: Vec<(&str, &str)> = vec![("indicator", indicator.as_str())];
        if include_reference_bands {
            query.push(("includeReferenceBands", "true"));
        }
        if let Some(code) = reference_code.filter(|s| !s.trim().is_empty()) {
            query.push(("referenceCode", code));
        }

        Ok(self
            .http
            .request_with_query(
                Method::GET,
                &format!(
                    "v1/accounts/{}/patients/{patient}/analytics/growth",
                    self.access.context.account_id.as_str()
                ),
                Some(self.token),
                None,
                &query,
            )
            .await?
            .value)
    }

    pub async fn pediatric_vitals(&self, patient: &str) -> APIResult<Value> {
        self.get(
            Section::Measurements,
            format!("{}/analytics/pediatric-vitals", Self::id(patient)?),
        )
        .await
    }

    pub async fn immunization_schedule_evaluation(
        &self,
        patient: &str,
        schedule_profile: Option<&str>,
    ) -> APIResult<Value> {
        self.authorize(Section::Immunizations)?;
        let patient = Self::id(patient)?;
        let path = format!(
            "v1/accounts/{}/patients/{patient}/immunizations/schedule-evaluation",
            self.access.context.account_id.as_str()
        );
        if let Some(raw) = schedule_profile.map(str::trim).filter(|s| !s.is_empty()) {
            let profile = super::super::immunization_rules::parse_schedule_profile(
                Some(raw),
                super::super::immunization_rules::ScheduleProfile::VePaiSvpp,
            )
            .map_err(|_| APIFailure::local(APICode::ValidationError))?;
            let query = [("scheduleProfile", profile.as_str())];
            return Ok(self
                .http
                .request_with_query(
                    Method::GET,
                    &path,
                    Some(self.token),
                    None,
                    &query,
                )
                .await?
                .value);
        }
        self.get(
            Section::Immunizations,
            format!("{patient}/immunizations/schedule-evaluation"),
        )
        .await
    }

    pub async fn pediatric_development_history(
        &self,
        patient: &str,
        assessment_id: &str,
    ) -> APIResult<Value> {
        self.get(
            Section::Encounters,
            format!(
                "{}/pediatric-development/{}/history",
                Self::id(patient)?,
                Self::id(assessment_id)?
            ),
        )
        .await
    }

    pub async fn pediatric_screening_history(
        &self,
        patient: &str,
        screening_id: &str,
    ) -> APIResult<Value> {
        self.get(
            Section::Encounters,
            format!(
                "{}/pediatric-screenings/{}/history",
                Self::id(patient)?,
                Self::id(screening_id)?
            ),
        )
        .await
    }

    pub async fn pediatric_physical_exam_history(
        &self,
        patient: &str,
        exam_id: &str,
    ) -> APIResult<Value> {
        self.get(
            Section::Encounters,
            format!(
                "{}/pediatric-physical-exams/{}/history",
                Self::id(patient)?,
                Self::id(exam_id)?
            ),
        )
        .await
    }

    pub async fn pediatric_adolescent_history(
        &self,
        patient: &str,
        assessment_id: &str,
    ) -> APIResult<Value> {
        self.get(
            Section::Encounters,
            format!(
                "{}/pediatric-adolescent/{}/history",
                Self::id(patient)?,
                Self::id(assessment_id)?
            ),
        )
        .await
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
                &permissions.declared_medications,
                &permissions.care_plans,
                &permissions.diagnostic_reports,
                &permissions.specialty_templates,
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

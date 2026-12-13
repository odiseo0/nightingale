use super::application::{
    ClinicalRecords, EditBase, Mutation, MutationOutcome, Section, apply_patch, entity_type,
    next_version, read_entity, read_review, storage_error,
};
use super::domain::*;
use crate::shared_kernel::{Clock, IdGenerator};
use chrono::{DateTime, NaiveDate, Utc};
use rusqlite::{OptionalExtension, params};
use serde::Deserialize as _;
use serde_json::{Value, json};

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SexAtBirthInput {
    pub patient_id: String,
    pub sex: Option<SexAtBirth>,
    pub source: Option<SourceType>,
    pub as_of: NaiveDate,
}

/// Keeps "field absent" (unchanged) apart from "field null" (cleared), as the API does.
fn present<'de, D, T>(deserializer: D) -> std::result::Result<Option<Option<T>>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: serde::Deserialize<'de>,
{
    Option::<T>::deserialize(deserializer).map(Some)
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PerinatalProfileInput {
    pub patient_id: String,
    #[serde(default, deserialize_with = "present")]
    pub gestational_age_weeks: Option<Option<u8>>,
    #[serde(default, deserialize_with = "present")]
    pub gestational_age_days: Option<Option<u8>>,
    #[serde(default, deserialize_with = "present")]
    pub birth_weight_g: Option<Option<u16>>,
    pub source: Option<SourceType>,
    pub as_of: NaiveDate,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReviewInput {
    pub patient_id: String,
    pub section: ReviewSection,
    pub status: InformationStatus,
    pub source: Option<SourceType>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewCondition {
    pub patient_id: String,
    pub name: String,
    pub clinical_status: ConditionClinicalStatus,
    pub verification_status: ConditionVerificationStatus,
    pub source_type: SourceType,
    pub onset_date: Option<ClinicalDate>,
    pub abatement_date: Option<ClinicalDate>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewAllergy {
    pub patient_id: String,
    pub substance: String,
    pub kind: AllergyType,
    pub reaction_description: Option<String>,
    pub clinical_status: AllergyClinicalStatus,
    pub verification_status: AllergyVerificationStatus,
    pub source_type: SourceType,
    pub onset_date: Option<ClinicalDate>,
    pub last_occurrence_date: Option<ClinicalDate>,
}

impl ClinicalRecords<'_> {
    pub fn profile(&self, patient_id: &str, as_of: NaiveDate) -> Result<ClinicalProfile> {
        self.authorize(
            Section::Profile,
            crate::components::identity::domain::ClinicalLevel::Read,
        )?;
        let (birth_date, patient_version) = self.patient_reference(patient_id)?;
        let view = read_entity(
            self.connection,
            &self.access.context,
            Section::Profile,
            patient_id,
        )?;
        let mut profile = view
            .visible()
            .map(|state| {
                serde_json::from_value(state.clone()).map_err(|_| ClinicalError::validation())
            })
            .transpose()?
            .unwrap_or_else(|| {
                ClinicalProfile::absent(patient_id.into(), patient_version, as_of.to_string())
            });
        profile.birth_date = birth_date.clone();
        profile.patient_version = patient_version;
        profile.age_as_of = as_of.to_string();
        profile.age_years = age_on(birth_date.as_deref(), as_of)?;

        Ok(profile)
    }

    pub fn set_sex_at_birth(
        &mut self,
        input: SexAtBirthInput,
        base: Option<EditBase>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let SexAtBirthInput {
            patient_id,
            sex,
            source,
            as_of,
        } = input;
        let current = self.profile(&patient_id, as_of)?;
        let version = next_version(current.version, &base)?;

        // The contract defaults a missing source to `unknown`: the payload
        // never serializes sourceType:null and never infers a source from
        // other data. Clearing the sex is a valid write with or without source.
        let source = source.unwrap_or(SourceType::Unknown);

        if current.sex_at_birth == sex && current.source_type == Some(source) {
            return Ok(MutationOutcome::NoChanges);
        }

        let draft = ClinicalProfile {
            sex_at_birth: sex,
            source_type: Some(source),
            version,
            ..current
        };
        let payload = json!({"sexAtBirth":sex, "sourceType":source});

        self.mutate(
            Mutation {
                section: Section::Profile,
                action: "SetPatientSexAtBirth".into(),
                entity_type: "patient_clinical_profile".into(),
                entity_id: patient_id.clone(),
                patient_id: Some(patient_id),
                review: None,
                depends_on: vec![],
                base,
                payload,
                draft: serde_json::to_value(draft).map_err(|_| ClinicalError::validation())?,
            },
            ids,
            clock,
        )
    }

    pub fn set_perinatal_profile(
        &mut self,
        input: PerinatalProfileInput,
        base: Option<EditBase>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let PerinatalProfileInput {
            patient_id,
            gestational_age_weeks,
            gestational_age_days,
            birth_weight_g,
            source,
            as_of,
        } = input;

        if gestational_age_weeks.is_none()
            && gestational_age_days.is_none()
            && birth_weight_g.is_none()
        {
            return Err(ClinicalError::validation());
        }

        let current = self.profile(&patient_id, as_of)?;
        let version = next_version(current.version, &base)?;
        let source = source.unwrap_or(SourceType::Unknown);

        let next_weeks = match gestational_age_weeks {
            Some(v) => v,
            None => current.gestational_age_weeks,
        };
        let next_days = match gestational_age_days {
            Some(v) => v,
            None => current.gestational_age_days,
        };
        let next_birth_weight = match birth_weight_g {
            Some(v) => v,
            None => current.birth_weight_g,
        };

        if let Some(w) = next_weeks
            && !(22..=44).contains(&w)
        {
            return Err(ClinicalError::validation());
        }
        if let Some(d) = next_days
            && !(0..=6).contains(&d)
        {
            return Err(ClinicalError::validation());
        }
        if let Some(g) = next_birth_weight
            && !(200..=7000).contains(&g)
        {
            return Err(ClinicalError::validation());
        }
        if next_days.is_some() && next_weeks.is_none() {
            return Err(ClinicalError::validation());
        }

        if current.version == 0 {
            if next_weeks.is_none() && next_days.is_none() && next_birth_weight.is_none() {
                return Ok(MutationOutcome::NoChanges);
            }
        } else if current.gestational_age_weeks == next_weeks
            && current.gestational_age_days == next_days
            && current.birth_weight_g == next_birth_weight
            && current.source_type == Some(source)
        {
            return Ok(MutationOutcome::NoChanges);
        }

        let mut payload_map = serde_json::Map::new();
        if let Some(v) = gestational_age_weeks {
            payload_map.insert("gestationalAgeWeeks".into(), json!(v));
        }
        if let Some(v) = gestational_age_days {
            payload_map.insert("gestationalAgeDays".into(), json!(v));
        }
        if let Some(v) = birth_weight_g {
            payload_map.insert("birthWeightG".into(), json!(v));
        }
        payload_map.insert("sourceType".into(), json!(source));

        let draft = ClinicalProfile {
            source_type: Some(source),
            gestational_age_weeks: next_weeks,
            gestational_age_days: next_days,
            birth_weight_g: next_birth_weight,
            version,
            ..current
        };

        self.mutate(
            Mutation {
                section: Section::Profile,
                action: "SetPatientPerinatalProfile".into(),
                entity_type: "patient_clinical_profile".into(),
                entity_id: patient_id.clone(),
                patient_id: Some(patient_id),
                review: None,
                depends_on: vec![],
                base,
                payload: Value::Object(payload_map),
                draft: serde_json::to_value(draft).map_err(|_| ClinicalError::validation())?,
            },
            ids,
            clock,
        )
    }

    pub fn create_condition(
        &mut self,
        input: NewCondition,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        validate_present_text(Some(&input.name))?;
        let id = ids.new_id().to_string();
        let condition = Condition {
            condition_id: id.clone(),
            patient_id: input.patient_id,
            name: input.name,
            clinical_status: input.clinical_status,
            verification_status: input.verification_status,
            source_type: input.source_type,
            onset_date: input.onset_date,
            abatement_date: input.abatement_date,
            correction_reason: None,
            version: 1,
        };
        let payload = condition_payload(&condition)?;

        self.mutate(
            Mutation {
                section: Section::Conditions,
                action: "CreatePatientCondition".into(),
                entity_type: entity_type(Section::Conditions).into(),
                entity_id: id,
                patient_id: Some(condition.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: None,
                payload,
                draft: serde_json::to_value(condition).map_err(|_| ClinicalError::validation())?,
            },
            ids,
            clock,
        )
    }

    pub fn update_condition(
        &mut self,
        id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut condition: Condition = self.visible(Section::Conditions, id)?;
        ensure_condition_editable(condition.verification_status)?;
        let mut state =
            serde_json::to_value(&condition).map_err(|_| ClinicalError::validation())?;
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "name",
                "clinicalStatus",
                "verificationStatus",
                "sourceType",
                "onsetDate",
                "abatementDate",
                "correctionReason",
            ],
            &["name", "clinicalStatus", "verificationStatus", "sourceType"],
        )?;

        if state == serde_json::to_value(&condition).map_err(|_| ClinicalError::validation())? {
            return Ok(MutationOutcome::NoChanges);
        }

        condition = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        validate_present_text(Some(&condition.name))?;
        condition.version = next_version(condition.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::Conditions,
                action: "UpdatePatientCondition".into(),
                entity_type: entity_type(Section::Conditions).into(),
                entity_id: id.into(),
                patient_id: Some(condition.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: serde_json::to_value(condition).map_err(|_| ClinicalError::validation())?,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_condition(
        &mut self,
        id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut condition: Condition = self.visible(Section::Conditions, id)?;
        ensure_condition_editable(condition.verification_status)?;
        validate_present_text(reason.as_deref())?;
        condition.verification_status = ConditionVerificationStatus::EnteredInError;
        condition.correction_reason = reason.clone();
        condition.version = next_version(condition.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::Conditions,
                action: "InvalidatePatientCondition".into(),
                entity_type: entity_type(Section::Conditions).into(),
                entity_id: id.into(),
                patient_id: Some(condition.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({"correctionReason":reason}),
                draft: serde_json::to_value(condition).map_err(|_| ClinicalError::validation())?,
            },
            ids,
            clock,
        )
    }

    pub fn create_allergy(
        &mut self,
        input: NewAllergy,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        validate_present_text(Some(&input.substance))?;
        validate_present_text(input.reaction_description.as_deref())?;
        let id = ids.new_id().to_string();
        let allergy = Allergy {
            allergy_id: id.clone(),
            patient_id: input.patient_id,
            substance: input.substance,
            kind: input.kind,
            reaction_description: input.reaction_description,
            clinical_status: input.clinical_status,
            verification_status: input.verification_status,
            source_type: input.source_type,
            onset_date: input.onset_date,
            last_occurrence_date: input.last_occurrence_date,
            correction_reason: None,
            version: 1,
        };
        let payload = allergy_payload(&allergy)?;

        self.mutate(
            Mutation {
                section: Section::Allergies,
                action: "CreatePatientAllergyIntolerance".into(),
                entity_type: entity_type(Section::Allergies).into(),
                entity_id: id,
                patient_id: Some(allergy.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: None,
                payload,
                draft: serde_json::to_value(allergy).map_err(|_| ClinicalError::validation())?,
            },
            ids,
            clock,
        )
    }

    pub fn update_allergy(
        &mut self,
        id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut allergy: Allergy = self.visible(Section::Allergies, id)?;
        ensure_allergy_editable(allergy.verification_status)?;
        let mut state = serde_json::to_value(&allergy).map_err(|_| ClinicalError::validation())?;
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "substance",
                "type",
                "reactionDescription",
                "clinicalStatus",
                "verificationStatus",
                "sourceType",
                "onsetDate",
                "lastOccurrenceDate",
                "correctionReason",
            ],
            &[
                "substance",
                "type",
                "clinicalStatus",
                "verificationStatus",
                "sourceType",
            ],
        )?;

        if state == serde_json::to_value(&allergy).map_err(|_| ClinicalError::validation())? {
            return Ok(MutationOutcome::NoChanges);
        }

        allergy = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        validate_present_text(Some(&allergy.substance))?;
        validate_present_text(allergy.reaction_description.as_deref())?;
        allergy.version = next_version(allergy.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::Allergies,
                action: "UpdatePatientAllergyIntolerance".into(),
                entity_type: entity_type(Section::Allergies).into(),
                entity_id: id.into(),
                patient_id: Some(allergy.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: serde_json::to_value(allergy).map_err(|_| ClinicalError::validation())?,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_allergy(
        &mut self,
        id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut allergy: Allergy = self.visible(Section::Allergies, id)?;
        ensure_allergy_editable(allergy.verification_status)?;
        validate_present_text(reason.as_deref())?;
        allergy.verification_status = AllergyVerificationStatus::EnteredInError;
        allergy.correction_reason = reason.clone();
        allergy.version = next_version(allergy.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::Allergies,
                action: "InvalidatePatientAllergyIntolerance".into(),
                entity_type: entity_type(Section::Allergies).into(),
                entity_id: id.into(),
                patient_id: Some(allergy.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({"correctionReason":reason}),
                draft: serde_json::to_value(allergy).map_err(|_| ClinicalError::validation())?,
            },
            ids,
            clock,
        )
    }

    pub fn review(&self, patient_id: &str, section: ReviewSection) -> Result<SectionReview> {
        let local_section = local_section(section);
        self.authorize(
            local_section,
            crate::components::identity::domain::ClinicalLevel::Read,
        )?;
        let view = read_review(self.connection, &self.access.context, patient_id, section)?;
        let mut review = view
            .visible()
            .map(|state| {
                serde_json::from_value::<SectionReview>(state.clone())
                    .map_err(|_| ClinicalError::validation())
            })
            .transpose()?
            .map(|review| {
                // A stored state must belong to the authorized section; refuse
                // to present or edit a state recovered under another key.
                if review.section != section {
                    Err(ClinicalError::validation())
                } else {
                    Ok(review)
                }
            })
            .transpose()?
            .unwrap_or(SectionReview {
                patient_id: patient_id.into(),
                section,
                information_status: InformationStatus::NotRecorded,
                source_type: None,
                reviewed_by_user_id: None,
                reviewed_at: None,
                active_count: 0,
                version: 0,
            });
        let active_count = self
            .list(local_section, patient_id)?
            .into_iter()
            .filter(|entry| {
                entry.visible().is_some_and(|state| match section {
                    ReviewSection::Conditions => state["verificationStatus"] != "entered-in-error",
                    ReviewSection::Allergies => state["verificationStatus"] != "entered-in-error",
                })
            })
            .count() as u64;
        let had_entries = !super::adapters::outbound::list_ids(
            self.connection,
            &self.access.context,
            local_section.table(),
            entity_type(local_section),
            patient_id,
        )?
        .is_empty();
        review.active_count = active_count;

        if active_count > 0 {
            review.information_status = InformationStatus::HasEntries;
        } else if had_entries
            && matches!(
                review.information_status,
                InformationStatus::HasEntries | InformationStatus::NotRecorded
            )
        {
            review.information_status = InformationStatus::Unknown;
        }

        Ok(review)
    }

    pub fn set_review(
        &mut self,
        input: ReviewInput,
        base: Option<EditBase>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let ReviewInput {
            patient_id,
            section,
            status,
            source,
        } = input;

        if status == InformationStatus::NotRecorded {
            return Err(ClinicalError::validation());
        }

        // Same contract default as every other clinical write: a missing
        // source becomes `unknown`, never a JSON null in the payload.
        let source = source.unwrap_or(SourceType::Unknown);
        let current = self.review(&patient_id, section)?;

        if current.information_status == status && current.source_type == Some(source) {
            return Ok(MutationOutcome::NoChanges);
        }

        let version = next_version(current.version, &base)?;
        let review = SectionReview {
            information_status: status,
            source_type: Some(source),
            reviewed_by_user_id: Some(self.access.context.user_id.as_str().into()),
            reviewed_at: Some(DateTime::<Utc>::from(clock.now()).to_rfc3339()),
            version,
            ..current
        };
        let local_section = local_section(section);

        self.mutate(
            Mutation {
                section: local_section,
                action: "SetPatientClinicalSectionReview".into(),
                entity_type: "patient_clinical_section_review".into(),
                entity_id: patient_id.clone(),
                patient_id: Some(patient_id),
                review: Some(section),
                depends_on: vec![],
                base,
                payload: json!({"section":section,"informationStatus":status,"sourceType":source}),
                draft: serde_json::to_value(review).map_err(|_| ClinicalError::validation())?,
            },
            ids,
            clock,
        )
    }

    pub(super) fn patient_reference(&self, patient_id: &str) -> Result<(Option<String>, i64)> {
        self.connection.query_row(
            "SELECT birth_date,version FROM patient_profile_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND patient_id=?4",
            params![self.access.context.account_id.as_str(),self.access.context.user_id.as_str(),self.access.context.device_id.as_str(),patient_id],
            |row| Ok((row.get(0)?,row.get(1)?)),
        ).optional().map_err(storage_error)?.ok_or_else(|| ClinicalError::new("NOT_FOUND", "paciente no disponible"))
    }
}

fn local_section(section: ReviewSection) -> Section {
    match section {
        ReviewSection::Conditions => Section::Conditions,
        ReviewSection::Allergies => Section::Allergies,
    }
}

fn condition_payload(condition: &Condition) -> Result<Value> {
    Ok(
        json!({"patientId":condition.patient_id,"name":condition.name,"clinicalStatus":condition.clinical_status,"verificationStatus":condition.verification_status,"sourceType":condition.source_type,"onsetDate":condition.onset_date,"abatementDate":condition.abatement_date,"correctionReason":condition.correction_reason}),
    )
}

fn allergy_payload(allergy: &Allergy) -> Result<Value> {
    Ok(
        json!({"patientId":allergy.patient_id,"substance":allergy.substance,"type":allergy.kind,"reactionDescription":allergy.reaction_description,"clinicalStatus":allergy.clinical_status,"verificationStatus":allergy.verification_status,"sourceType":allergy.source_type,"onsetDate":allergy.onset_date,"lastOccurrenceDate":allergy.last_occurrence_date,"correctionReason":allergy.correction_reason}),
    )
}

// entered-in-error is terminal: updates, new invalidations and verification
// patches are rejected before anything reaches the Outbox. `refuted` remains
// editable and distinct from an annulment.
fn ensure_condition_editable(status: ConditionVerificationStatus) -> Result<()> {
    if status == ConditionVerificationStatus::EnteredInError {
        return Err(ClinicalError::new(
            "INVALID_STATE_TRANSITION",
            "el registro clínico ya está anulado",
        ));
    }

    Ok(())
}

fn ensure_allergy_editable(status: AllergyVerificationStatus) -> Result<()> {
    if status == AllergyVerificationStatus::EnteredInError {
        return Err(ClinicalError::new(
            "INVALID_STATE_TRANSITION",
            "el registro clínico ya está anulado",
        ));
    }

    Ok(())
}

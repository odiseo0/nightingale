//! Pure offline Clinic -> Agenda follow-up suggestion evaluator (`4C` / `D43`).
//! Mirrors `nightingale-api/src/api/specialties/domain/synergy.py` without touching
//! `appointments` SQLite views or `sync_outbox`. Every emitted booking label is strictly
//! neutral so clinical diagnoses/notes never leak into administrative scheduling.

use super::application::{ClinicalRecords, Section};
use super::care::{CarePlan, CarePlanState, ClinicalLifecycleStatus};
use super::dental_sessions::{DentalLabOrder, LabOrderStatus};
use super::domain::{ClinicalError, Encounter, RecordStatus, Result, age_on};
use super::immunization_rules::evaluate_local_immunization_schedule;
use super::pediatric_preventive::PediatricDentalPreventiveRecord;
use crate::components::identity::domain::{AccessStatus, ClinicalLevel};
use crate::shared_kernel::Clock;
use chrono::{DateTime, Duration, NaiveDate, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FollowUpSourceKind {
    PediatricControl,
    ImmunizationNextDose,
    DentalLabOrder,
    DentalProvisional,
    FluorideVarnish,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FollowUpUrgency {
    Overdue,
    Upcoming,
    Routine,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum NeutralBookingLabel {
    #[serde(rename = "Control pediátrico sugerido")]
    PediatricControl,
    #[serde(rename = "Refuerzo de vacunación")]
    ImmunizationNextDose,
    #[serde(rename = "Prueba o cementado dental")]
    DentalLabOrder,
    #[serde(rename = "Control de provisional dental")]
    DentalProvisional,
    #[serde(rename = "Control preventivo odontopediátrico")]
    FluorideVarnish,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ClinicalFollowUpSuggestion {
    pub suggestion_key: String,
    pub source_kind: FollowUpSourceKind,
    pub source_entity_id: Option<String>,
    pub suggested_date: String,
    pub urgency: FollowUpUrgency,
    pub neutral_booking_label: NeutralBookingLabel,
    pub suggested_duration_minutes: Option<i64>,
    pub clinical_rationale: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ClinicalFollowUpSuggestionsResponse {
    pub patient_id: String,
    pub evaluated_at: String,
    pub missing_read_sections: Vec<String>,
    pub suggestions: Vec<ClinicalFollowUpSuggestion>,
}

fn parse_clinical_date(raw: Option<&str>) -> Option<NaiveDate> {
    let value = raw?.trim();
    if value.is_empty() {
        return None;
    }
    let parts: Vec<&str> = value.split('-').collect();
    match parts.as_slice() {
        [y, m, d] => NaiveDate::from_ymd_opt(y.parse().ok()?, m.parse().ok()?, d.parse().ok()?),
        [y, m] => {
            let year: i32 = y.parse().ok()?;
            let month: u32 = m.parse().ok()?;
            let (ny, nm) = if month == 12 {
                (year + 1, 1)
            } else {
                (year, month + 1)
            };
            NaiveDate::from_ymd_opt(ny, nm, 1)?.pred_opt()
        }
        [y] if y.len() == 4 => NaiveDate::from_ymd_opt(y.parse().ok()?, 12, 31),
        _ => None,
    }
}

fn parse_instant_date(raw: &str) -> Option<NaiveDate> {
    if let Ok(dt) = DateTime::parse_from_rfc3339(raw.trim()) {
        return Some(dt.with_timezone(&Utc).date_naive());
    }
    raw.get(..10)
        .and_then(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").ok())
}

fn urgency_for(suggested: NaiveDate, today: NaiveDate, upcoming_days: i64) -> FollowUpUrgency {
    if suggested < today {
        FollowUpUrgency::Overdue
    } else if suggested <= today + Duration::days(upcoming_days) {
        FollowUpUrgency::Upcoming
    } else {
        FollowUpUrgency::Routine
    }
}

fn snake_enum_string<T: Serialize>(value: &T) -> String {
    serde_json::to_value(value)
        .ok()
        .and_then(|v| v.as_str().map(str::to_owned))
        .unwrap_or_default()
}

impl ClinicalRecords<'_> {
    pub fn evaluate_local_follow_up_suggestions(
        &self,
        patient_id: &str,
        clock: &dyn Clock,
    ) -> Result<ClinicalFollowUpSuggestionsResponse> {
        if self.access.status != AccessStatus::Active {
            return Err(ClinicalError::new(
                "PERMISSION_DENIED",
                "no tiene permiso para consultar sugerencias clínicas",
            ));
        }

        let any_clinical_read = [
            Section::Profile,
            Section::Conditions,
            Section::Allergies,
            Section::Encounters,
            Section::Notes,
            Section::Measurements,
            Section::Immunizations,
            Section::Antecedents,
            Section::CarePlans,
            Section::DeclaredMedications,
            Section::DiagnosticReports,
            Section::SpecialtyTemplates,
        ]
        .into_iter()
        .any(|section| self.authorize(section, ClinicalLevel::Read).is_ok());

        if !any_clinical_read {
            return Err(ClinicalError::new(
                "PERMISSION_DENIED",
                "no tiene permiso para consultar sugerencias clínicas",
            ));
        }

        let can_encounters = self
            .authorize(Section::Encounters, ClinicalLevel::Read)
            .is_ok();
        let can_immunizations = self
            .authorize(Section::Immunizations, ClinicalLevel::Read)
            .is_ok();
        let can_care_plans = self
            .authorize(Section::CarePlans, ClinicalLevel::Read)
            .is_ok();
        let can_specialty = self
            .authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)
            .is_ok();

        let mut missing_read_sections = Vec::new();
        if !can_encounters {
            missing_read_sections.push("encounters".to_owned());
        }
        if !can_immunizations {
            missing_read_sections.push("immunizations".to_owned());
        }
        if !can_care_plans {
            missing_read_sections.push("care_plans".to_owned());
        }
        if !can_specialty {
            missing_read_sections.push("specialty_templates".to_owned());
        }

        let tz = super::adapters::outbound::read_account_time_zone(
            self.connection,
            &self.access.context,
        )
        .ok()
        .flatten();
        let evaluated_at: DateTime<Utc> = clock.now().into();
        let today = jiff::Timestamp::from_second(evaluated_at.timestamp())
            .map(|ts| crate::shared_kernel::clock::civil_date_in_tz(ts, tz.as_deref()))
            .unwrap_or_else(|_| evaluated_at.date_naive());

        let birth_date_str = match self.patient_reference(patient_id) {
            Ok((b, _)) => b,
            Err(err) if err.code == "NOT_FOUND" => None,
            Err(err) => return Err(err),
        };
        let age_years = age_on(birth_date_str.as_deref(), today).unwrap_or(None);

        let enabled_modules = super::adapters::outbound::read_account_specialty_modules(
            self.connection,
            &self.access.context,
        )?;
        let pediatrics_or_ped_dentistry = enabled_modules
            .iter()
            .any(|m| m == "pediatrics" || m == "pediatric_dentistry");

        let mut suggestions = Vec::new();

        // 1. Pediatric well-child / preventive periodic control
        if can_encounters
            && let Some(age) = age_years
            && age < 18
            && pediatrics_or_ped_dentistry
        {
            let last_encounter_date = self
                .list(Section::Encounters, patient_id)?
                .into_iter()
                .filter_map(|view| view.visible().cloned())
                .filter_map(|val| serde_json::from_value::<Encounter>(val).ok())
                .filter(|enc| enc.record_status == RecordStatus::Valid)
                .filter_map(|enc| parse_instant_date(&enc.occurred_at))
                .max();

            let interval_days: i64 = if age < 1 {
                60
            } else if age <= 2 {
                90
            } else if age <= 5 {
                180
            } else {
                365
            };
            let suggested = last_encounter_date
                .map(|d| d + Duration::days(interval_days))
                .unwrap_or(today);

            suggestions.push(ClinicalFollowUpSuggestion {
                suggestion_key: "pediatric_control".to_owned(),
                source_kind: FollowUpSourceKind::PediatricControl,
                source_entity_id: None,
                suggested_date: suggested.to_string(),
                urgency: urgency_for(suggested, today, 30),
                neutral_booking_label: NeutralBookingLabel::PediatricControl,
                suggested_duration_minutes: Some(30),
                clinical_rationale: format!(
                    "Control periódico sugerido cada {interval_days} días según edad ({age} años)."
                ),
            });
        }

        // 2. Next immunization doses (CDC CDSi offline evaluator, pediatric <18 with pediatric module active)
        if can_immunizations
            && birth_date_str.is_some()
            && age_years.is_some_and(|a| a < 18)
            && pediatrics_or_ped_dentistry
        {
            let eval = evaluate_local_immunization_schedule(self, patient_id, today, None)?;
            for series in eval.series {
                if series.status == "due_now" || series.status == "catch_up_due" {
                    suggestions.push(ClinicalFollowUpSuggestion {
                        suggestion_key: format!("immunization:{}", series.antigen),
                        source_kind: FollowUpSourceKind::ImmunizationNextDose,
                        source_entity_id: None,
                        suggested_date: today.to_string(),
                        urgency: if series.status == "catch_up_due" {
                            FollowUpUrgency::Overdue
                        } else {
                            FollowUpUrgency::Upcoming
                        },
                        neutral_booking_label: NeutralBookingLabel::ImmunizationNextDose,
                        suggested_duration_minutes: Some(20),
                        clinical_rationale: format!("{}: {}", series.label, series.note),
                    });
                }
            }
        }

        // 3. Dental lab orders with promised date
        if can_specialty {
            let orders = self.list_dental_lab_orders(patient_id, None, None, None)?;
            for view in orders {
                let Some(val) = view.visible().cloned() else {
                    continue;
                };
                let Ok(order) = serde_json::from_value::<DentalLabOrder>(val) else {
                    continue;
                };
                if order.record_status != RecordStatus::Valid
                    || !matches!(
                        order.order_status,
                        LabOrderStatus::Ordered
                            | LabOrderStatus::SentToLab
                            | LabOrderStatus::ReceivedFromLab
                    )
                {
                    continue;
                }
                let Some(promised_str) = order.promised_date.as_ref().map(|d| d.as_str()) else {
                    continue;
                };
                let Some(promised) = parse_clinical_date(Some(promised_str)) else {
                    continue;
                };
                let stage_code = snake_enum_string(&order.clinical_stage);
                suggestions.push(ClinicalFollowUpSuggestion {
                    suggestion_key: format!("dental_lab:{}", order.order_id),
                    source_kind: FollowUpSourceKind::DentalLabOrder,
                    source_entity_id: Some(order.order_id),
                    suggested_date: promised.to_string(),
                    urgency: urgency_for(promised, today, 14),
                    neutral_booking_label: NeutralBookingLabel::DentalLabOrder,
                    suggested_duration_minutes: Some(45),
                    clinical_rationale: format!(
                        "Orden de laboratorio dental ({stage_code}) con fecha prometida {promised_str}."
                    ),
                });
            }
        }

        // 4. Dental provisional care plans
        if can_care_plans {
            let plans = self.list(Section::CarePlans, patient_id)?;
            for view in plans {
                let Some(val) = view.visible().cloned() else {
                    continue;
                };
                let Ok(plan) = serde_json::from_value::<CarePlan>(val) else {
                    continue;
                };
                if plan.record_status != RecordStatus::Valid
                    || plan.plan_status != CarePlanState::Active
                    || plan.clinical_lifecycle_status
                        != Some(ClinicalLifecycleStatus::InProgressProvisional)
                {
                    continue;
                }
                let Some(due_str) = plan.provisional_due_date.as_ref().map(|d| d.as_str()) else {
                    continue;
                };
                let Some(due) = parse_clinical_date(Some(due_str)) else {
                    continue;
                };
                suggestions.push(ClinicalFollowUpSuggestion {
                    suggestion_key: format!("dental_provisional:{}", plan.plan_id),
                    source_kind: FollowUpSourceKind::DentalProvisional,
                    source_entity_id: Some(plan.plan_id),
                    suggested_date: due.to_string(),
                    urgency: urgency_for(due, today, 14),
                    neutral_booking_label: NeutralBookingLabel::DentalProvisional,
                    suggested_duration_minutes: Some(30),
                    clinical_rationale: format!(
                        "Seguimiento de tratamiento provisional ({}) previsto para {due_str}.",
                        plan.title
                    ),
                });
            }
        }

        // 5. Pediatric dental fluoride varnish reinforcement (latest preventive record with due date)
        if can_specialty {
            let preventive_views = self.list_pediatric_dental_preventive(
                patient_id,
                None,
                None,
                Some(RecordStatus::Valid),
            )?;
            let mut preventive_records: Vec<PediatricDentalPreventiveRecord> = preventive_views
                .into_iter()
                .filter_map(|view| view.visible().cloned())
                .filter_map(|val| serde_json::from_value(val).ok())
                .collect();
            preventive_records.sort_by(|a, b| {
                let ta = DateTime::parse_from_rfc3339(a.recorded_at.trim())
                    .ok()
                    .map(|dt| dt.with_timezone(&Utc));
                let tb = DateTime::parse_from_rfc3339(b.recorded_at.trim())
                    .ok()
                    .map(|dt| dt.with_timezone(&Utc));
                tb.cmp(&ta)
                    .then_with(|| b.recorded_at.cmp(&a.recorded_at))
                    .then_with(|| b.record_id.cmp(&a.record_id))
            });
            if let Some(record) = preventive_records.first()
                && let Some(due_str) = record.fluoride_next_due_date.as_ref().map(|d| d.as_str())
                && let Some(due) = parse_clinical_date(Some(due_str))
            {
                let risk_code = snake_enum_string(&record.caries_risk_level);
                suggestions.push(ClinicalFollowUpSuggestion {
                    suggestion_key: format!("fluoride_varnish:{}", record.record_id),
                    source_kind: FollowUpSourceKind::FluorideVarnish,
                    source_entity_id: Some(record.record_id.clone()),
                    suggested_date: due.to_string(),
                    urgency: urgency_for(due, today, 30),
                    neutral_booking_label: NeutralBookingLabel::FluorideVarnish,
                    suggested_duration_minutes: Some(30),
                    clinical_rationale: format!(
                        "Refuerzo preventivo de flúor (riesgo {risk_code}) previsto para {due_str}."
                    ),
                });
            }
        }

        suggestions.sort_by(|a, b| {
            a.urgency
                .cmp(&b.urgency)
                .then(a.suggested_date.cmp(&b.suggested_date))
                .then(a.suggestion_key.cmp(&b.suggestion_key))
        });

        Ok(ClinicalFollowUpSuggestionsResponse {
            patient_id: patient_id.to_owned(),
            evaluated_at: evaluated_at.to_rfc3339(),
            missing_read_sections,
            suggestions,
        })
    }
}

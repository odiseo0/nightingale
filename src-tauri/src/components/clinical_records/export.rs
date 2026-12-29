//! Exportación offline estructurada de los registros clínicos de un paciente
//! (`owner`-only) en paridad con `PatientClinicalExportResponse` de API.
use super::application::{ClinicalRecords, EntityView, Section, read_review};
use super::domain::{ClinicalError, Result, ReviewSection};
use super::encounter_addendum::cmp_rfc3339_then_id;
use crate::components::identity::domain::{AccessRole, AccessStatus};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

pub struct ExportClinicalBundle {
    pub clinical_profile: Value,
    pub section_reviews: Vec<Value>,
    pub conditions: Vec<Value>,
    pub allergies: Vec<Value>,
    pub antecedents: Vec<Value>,
    pub encounters: Vec<Value>,
    pub encounter_diagnoses: Vec<Value>,
    pub encounter_addenda: Vec<Value>,
    pub notes: Vec<Value>,
    pub measurements: Vec<Value>,
    pub immunizations: Vec<Value>,
    pub general_physical_exams: Vec<Value>,
    pub pediatric_physical_exams: Vec<Value>,
    pub pediatric_development_assessments: Vec<Value>,
    pub pediatric_screenings: Vec<Value>,
    pub pediatric_adolescent_assessments: Vec<Value>,
    pub declared_medications: Vec<Value>,
    pub care_plans: Vec<Value>,
    pub care_plan_goals: Vec<Value>,
    pub care_plan_actions: Vec<Value>,
    pub care_plan_reviews: Vec<Value>,
    pub diagnostic_reports: Vec<Value>,
    pub diagnostic_report_results: Vec<Value>,
    pub report_attachments: Vec<Value>,
    pub specialty_templates: Vec<Value>,
    pub specialty_records: Vec<Value>,
    pub dental_findings: Vec<Value>,
    pub dental_treatments: Vec<Value>,
    pub dental_periodontal_charts: Vec<Value>,
    pub dental_session_notes: Vec<Value>,
    pub dental_lab_orders: Vec<Value>,
    pub pediatric_dental_preventive_records: Vec<Value>,
}

const GENERAL_EXAM_STATUS_FIELDS: &[(&str, &str)] = &[
    ("generalAppearanceStatus", "not_examined"),
    ("headEntStatus", "not_examined"),
    ("neckThyroidStatus", "not_examined"),
    ("cardiopulmonaryStatus", "not_examined"),
    ("abdomenStatus", "not_examined"),
    ("genitourinaryStatus", "not_examined"),
    ("musculoskeletalExtremitiesStatus", "not_examined"),
    ("neurologicalSkinStatus", "not_examined"),
];

const PEDIATRIC_EXAM_STATUS_FIELDS: &[(&str, &str)] = &[
    ("generalAppearanceStatus", "not_examined"),
    ("headEntStatus", "not_examined"),
    ("cardiopulmonaryStatus", "not_examined"),
    ("abdomenStatus", "not_examined"),
    ("genitourinaryStatus", "not_examined"),
    ("musculoskeletalStatus", "not_examined"),
    ("neurologicalStatus", "not_examined"),
    ("skinStatus", "not_examined"),
    ("anteriorFontanelleStatus", "not_examined"),
    ("meningealSignsStatus", "not_examined"),
    ("ortolaniBarlowStatus", "not_examined"),
    ("reflexMoroStatus", "not_examined"),
    ("reflexPalmarGraspStatus", "not_examined"),
    ("reflexRootingStatus", "not_examined"),
    ("reflexSuckingStatus", "not_examined"),
];

fn is_valid_record(state: &Value) -> bool {
    state
        .get("recordStatus")
        .and_then(Value::as_str)
        .unwrap_or("valid")
        == "valid"
}

fn is_valid_verification(state: &Value) -> bool {
    state
        .get("verificationStatus")
        .and_then(Value::as_str)
        .unwrap_or("unconfirmed")
        != "entered-in-error"
}

fn visible_values(views: Vec<EntityView>) -> Vec<Value> {
    views
        .into_iter()
        .filter_map(|view| view.visible().cloned())
        .collect()
}

fn first_non_empty_str<'a>(
    obj: &'a serde_json::Map<String, Value>,
    keys: &[&str],
) -> Option<&'a str> {
    for key in keys {
        if let Some(val) = obj.get(*key).and_then(Value::as_str)
            && !val.trim().is_empty()
        {
            return Some(val);
        }
    }
    None
}

fn normalize_export_timestamps(
    records: &mut [Value],
    domain_ts_keys: &[&str],
    fallback_ts: &str,
    ensure_correction_reason: bool,
) {
    for value in records {
        let Some(obj) = value.as_object_mut() else {
            continue;
        };
        let created = first_non_empty_str(obj, &["createdAt"])
            .or_else(|| first_non_empty_str(obj, domain_ts_keys))
            .unwrap_or(fallback_ts)
            .to_owned();
        let updated = first_non_empty_str(obj, &["updatedAt"])
            .unwrap_or(created.as_str())
            .to_owned();
        if obj
            .get("createdAt")
            .and_then(Value::as_str)
            .is_none_or(|s| s.trim().is_empty())
        {
            obj.insert("createdAt".to_owned(), Value::String(created));
        }
        if obj
            .get("updatedAt")
            .and_then(Value::as_str)
            .is_none_or(|s| s.trim().is_empty())
        {
            obj.insert("updatedAt".to_owned(), Value::String(updated));
        }
        if ensure_correction_reason && !obj.contains_key("correctionReason") {
            obj.insert("correctionReason".to_owned(), Value::Null);
        }
    }
}

fn strip_null_fields(records: &mut [Value], keys: &[&str]) {
    for value in records {
        let Some(obj) = value.as_object_mut() else {
            continue;
        };
        for key in keys {
            if obj.get(*key) == Some(&Value::Null) {
                obj.remove(*key);
            }
        }
    }
}

fn fill_default_str_fields(records: &mut [Value], defaults: &[(&str, &str)]) {
    for value in records {
        let Some(obj) = value.as_object_mut() else {
            continue;
        };
        for (key, default_val) in defaults {
            if obj.get(*key).and_then(Value::as_str).is_none() {
                obj.insert((*key).to_owned(), Value::String((*default_val).to_owned()));
            }
        }
    }
}

fn fill_default_bool_fields(records: &mut [Value], defaults: &[(&str, bool)]) {
    for value in records {
        let Some(obj) = value.as_object_mut() else {
            continue;
        };
        for (key, default_val) in defaults {
            if obj.get(*key).and_then(Value::as_bool).is_none() {
                obj.insert((*key).to_owned(), Value::Bool(*default_val));
            }
        }
    }
}

fn fill_default_array_fields(records: &mut [Value], keys: &[&str]) {
    for value in records {
        let Some(obj) = value.as_object_mut() else {
            continue;
        };
        for key in keys {
            if obj.get(*key).and_then(Value::as_array).is_none() {
                obj.insert((*key).to_owned(), json!([]));
            }
        }
    }
}

fn filter_by_parent_id(
    records: Vec<Value>,
    parent_key: &str,
    allowed_ids: &BTreeSet<String>,
    include_entered_in_error: bool,
    allow_null_parent: bool,
) -> Vec<Value> {
    if include_entered_in_error {
        return records;
    }
    records
        .into_iter()
        .filter(|item| match item.get(parent_key).and_then(Value::as_str) {
            None => allow_null_parent,
            Some(pid) => allowed_ids.contains(pid),
        })
        .collect()
}

fn read_stage_three_patient_values(
    records: &ClinicalRecords<'_>,
    entity_type: &str,
    patient_id: &str,
    include_entered_in_error: bool,
) -> Result<Vec<Value>> {
    let Some(view) = super::adapters::outbound::stage_three_view(entity_type) else {
        return Ok(vec![]);
    };
    let ids = super::adapters::outbound::list_stage_three_ids(
        records.connection,
        &records.access.context,
        view,
        Some(patient_id),
        None,
    )?;
    let mut out = Vec::new();
    for id in ids {
        let entity_view = super::application::read_entity_kind(
            records.connection,
            &records.access.context,
            view.table,
            view.entity_type,
            &id,
        )?;
        let Some(state) = entity_view.visible() else {
            continue;
        };
        if state.get("patientId").and_then(Value::as_str) != Some(patient_id) {
            continue;
        }
        if include_entered_in_error || is_valid_record(state) {
            out.push(state.clone());
        }
    }
    Ok(out)
}

fn export_stage_three(
    records: &ClinicalRecords<'_>,
    entity_type: &str,
    patient_id: &str,
    include_entered_in_error: bool,
    domain_ts_keys: &[&str],
    exported_at: &str,
    ensure_correction_reason: bool,
) -> Result<Vec<Value>> {
    let mut items = read_stage_three_patient_values(
        records,
        entity_type,
        patient_id,
        include_entered_in_error,
    )?;
    normalize_export_timestamps(
        &mut items,
        domain_ts_keys,
        exported_at,
        ensure_correction_reason,
    );
    Ok(items)
}

fn export_section_values(
    records: &ClinicalRecords<'_>,
    section: Section,
    patient_id: &str,
    include_entered_in_error: bool,
    domain_ts_keys: &[&str],
    exported_at: &str,
    ensure_correction_reason: bool,
) -> Result<Vec<Value>> {
    let use_verification_status = matches!(section, Section::Conditions | Section::Allergies);
    let mut items: Vec<Value> = visible_values(records.list_for_owner_export(section, patient_id)?)
        .into_iter()
        .filter(|s| {
            include_entered_in_error
                || if use_verification_status {
                    is_valid_verification(s)
                } else {
                    is_valid_record(s)
                }
        })
        .collect();
    normalize_export_timestamps(
        &mut items,
        domain_ts_keys,
        exported_at,
        ensure_correction_reason,
    );
    Ok(items)
}

fn collect_ids(items: &[Value], key: &str) -> BTreeSet<String> {
    items
        .iter()
        .filter_map(|item| item.get(key).and_then(Value::as_str).map(str::to_owned))
        .collect()
}

impl ClinicalRecords<'_> {
    pub fn export_patient_clinical(
        &self,
        patient_id: &str,
        include_entered_in_error: bool,
        exported_at: &str,
    ) -> Result<ExportClinicalBundle> {
        if self.access.status != AccessStatus::Active || self.access.role != AccessRole::Owner {
            return Err(ClinicalError::new(
                "PERMISSION_DENIED",
                "solo el propietario de la cuenta puede exportar el expediente clínico completo",
            ));
        }
        super::encounter_diagnosis::validate_canonical_uuid_v7(patient_id, "el paciente")?;

        let clinical_profile = self
            .read_for_owner_export(Section::Profile, patient_id)
            .ok()
            .and_then(|v| v.visible().cloned())
            .unwrap_or(Value::Null);

        let mut section_reviews = Vec::new();
        for sec in [ReviewSection::Conditions, ReviewSection::Allergies] {
            if let Ok(view) = read_review(self.connection, &self.access.context, patient_id, sec)
                && let Some(state) = view.visible()
            {
                section_reviews.push(state.clone());
            }
        }

        let mut conditions = export_section_values(
            self,
            Section::Conditions,
            patient_id,
            include_entered_in_error,
            &[],
            exported_at,
            false,
        )?;
        fill_default_str_fields(
            &mut conditions,
            &[
                ("clinicalStatus", "active"),
                ("sourceType", "unknown"),
                ("verificationStatus", "unconfirmed"),
            ],
        );

        let mut allergies = export_section_values(
            self,
            Section::Allergies,
            patient_id,
            include_entered_in_error,
            &[],
            exported_at,
            false,
        )?;
        fill_default_str_fields(
            &mut allergies,
            &[
                ("clinicalStatus", "active"),
                ("sourceType", "unknown"),
                ("type", "unknown"),
                ("verificationStatus", "unconfirmed"),
            ],
        );

        let mut antecedents = export_section_values(
            self,
            Section::Antecedents,
            patient_id,
            include_entered_in_error,
            &["capturedAtLocal"],
            exported_at,
            true,
        )?;
        strip_null_fields(&mut antecedents, &["capturedAtLocal"]);
        fill_default_str_fields(&mut antecedents, &[("sourceType", "unknown")]);

        let mut notes = export_section_values(
            self,
            Section::Notes,
            patient_id,
            include_entered_in_error,
            &["capturedAtLocal"],
            exported_at,
            true,
        )?;
        fill_default_bool_fields(&mut notes, &[("isAdolescentConfidential", false)]);

        let measurements = export_section_values(
            self,
            Section::Measurements,
            patient_id,
            include_entered_in_error,
            &["capturedAtLocal", "measuredAt"],
            exported_at,
            true,
        )?;

        let mut immunizations = export_section_values(
            self,
            Section::Immunizations,
            patient_id,
            include_entered_in_error,
            &["capturedAtLocal"],
            exported_at,
            true,
        )?;
        strip_null_fields(&mut immunizations, &["capturedAtLocal"]);
        fill_default_str_fields(
            &mut immunizations,
            &[
                ("fundingSource", "unknown"),
                ("recordKind", "unknown"),
                ("sourceType", "unknown"),
            ],
        );

        let mut encounters = export_section_values(
            self,
            Section::Encounters,
            patient_id,
            include_entered_in_error,
            &["capturedAtLocal", "occurredAt"],
            exported_at,
            true,
        )?;
        encounters.sort_by(|a, b| {
            cmp_rfc3339_then_id(
                a.get("occurredAt").and_then(Value::as_str).unwrap_or(""),
                a.get("encounterId").and_then(Value::as_str).unwrap_or(""),
                b.get("occurredAt").and_then(Value::as_str).unwrap_or(""),
                b.get("encounterId").and_then(Value::as_str).unwrap_or(""),
            )
        });
        strip_null_fields(&mut encounters, &["closedAt"]);
        fill_default_str_fields(
            &mut encounters,
            &[
                ("encounterKind", "general"),
                ("clinicalLockStatus", "open"),
                ("reasonSourceType", "unknown"),
            ],
        );
        fill_default_bool_fields(&mut encounters, &[("isAdolescentConfidential", false)]);
        let valid_encounter_ids = collect_ids(&encounters, "encounterId");

        let mut encounter_diagnoses = filter_by_parent_id(
            export_stage_three(
                self,
                "encounter_diagnosis",
                patient_id,
                include_entered_in_error,
                &[],
                exported_at,
                false,
            )?,
            "encounterId",
            &valid_encounter_ids,
            include_entered_in_error,
            false,
        );
        fill_default_str_fields(&mut encounter_diagnoses, &[("diagnosisRole", "primary")]);
        fill_default_bool_fields(
            &mut encounter_diagnoses,
            &[("isAdolescentConfidential", false)],
        );

        let mut encounter_addenda = filter_by_parent_id(
            read_stage_three_patient_values(self, "clinical_encounter_addendum", patient_id, true)?,
            "encounterId",
            &valid_encounter_ids,
            include_entered_in_error,
            false,
        );
        encounter_addenda.sort_by(|a, b| {
            cmp_rfc3339_then_id(
                a.get("createdAt").and_then(Value::as_str).unwrap_or(""),
                a.get("addendumId").and_then(Value::as_str).unwrap_or(""),
                b.get("createdAt").and_then(Value::as_str).unwrap_or(""),
                b.get("addendumId").and_then(Value::as_str).unwrap_or(""),
            )
        });
        strip_null_fields(&mut encounter_addenda, &["capturedAtLocal"]);
        fill_default_bool_fields(
            &mut encounter_addenda,
            &[("isAdolescentConfidential", false)],
        );

        let mut general_physical_exams = filter_by_parent_id(
            export_stage_three(
                self,
                "general_physical_exam",
                patient_id,
                include_entered_in_error,
                &["capturedAtLocal", "examinedAt"],
                exported_at,
                true,
            )?,
            "encounterId",
            &valid_encounter_ids,
            include_entered_in_error,
            true,
        );
        fill_default_str_fields(&mut general_physical_exams, GENERAL_EXAM_STATUS_FIELDS);

        let mut pediatric_physical_exams = export_stage_three(
            self,
            "pediatric_physical_exam",
            patient_id,
            include_entered_in_error,
            &["capturedAtLocal", "examinedAt"],
            exported_at,
            true,
        )?;
        fill_default_str_fields(&mut pediatric_physical_exams, PEDIATRIC_EXAM_STATUS_FIELDS);

        let mut pediatric_development_assessments = export_stage_three(
            self,
            "pediatric_development_assessment",
            patient_id,
            include_entered_in_error,
            &["assessedAt"],
            exported_at,
            true,
        )?;
        fill_default_array_fields(
            &mut pediatric_development_assessments,
            &["milestonesAchievedCodes", "milestonesPendingCodes"],
        );
        fill_default_bool_fields(
            &mut pediatric_development_assessments,
            &[("regressionDetected", false)],
        );

        let pediatric_screenings = export_stage_three(
            self,
            "pediatric_screening",
            patient_id,
            include_entered_in_error,
            &["screenedAt"],
            exported_at,
            true,
        )?;

        let mut pediatric_adolescent_assessments = export_stage_three(
            self,
            "pediatric_adolescent_assessment",
            patient_id,
            include_entered_in_error,
            &["capturedAtLocal", "assessedAt"],
            exported_at,
            true,
        )?;
        fill_default_bool_fields(
            &mut pediatric_adolescent_assessments,
            &[("isConfidential", true)],
        );

        let mut declared_medications = export_stage_three(
            self,
            "declared_medication",
            patient_id,
            include_entered_in_error,
            &["capturedAtLocal"],
            exported_at,
            true,
        )?;
        strip_null_fields(&mut declared_medications, &["capturedAtLocal"]);

        let mut care_plans = export_stage_three(
            self,
            "care_plan",
            patient_id,
            include_entered_in_error,
            &[],
            exported_at,
            true,
        )?;
        fill_default_bool_fields(&mut care_plans, &[("isProvisionalOverdue", false)]);
        let plan_ids = collect_ids(&care_plans, "planId");

        let care_plan_goals = filter_by_parent_id(
            export_stage_three(
                self,
                "care_plan_goal",
                patient_id,
                include_entered_in_error,
                &[],
                exported_at,
                true,
            )?,
            "planId",
            &plan_ids,
            include_entered_in_error,
            false,
        );
        let care_plan_actions = filter_by_parent_id(
            export_stage_three(
                self,
                "care_plan_action",
                patient_id,
                include_entered_in_error,
                &[],
                exported_at,
                true,
            )?,
            "planId",
            &plan_ids,
            include_entered_in_error,
            false,
        );
        let care_plan_reviews = filter_by_parent_id(
            export_stage_three(
                self,
                "care_plan_review",
                patient_id,
                include_entered_in_error,
                &["reviewedAt"],
                exported_at,
                true,
            )?,
            "planId",
            &plan_ids,
            include_entered_in_error,
            false,
        );

        let mut diagnostic_reports = export_stage_three(
            self,
            "diagnostic_report",
            patient_id,
            include_entered_in_error,
            &[],
            exported_at,
            true,
        )?;
        fill_default_str_fields(&mut diagnostic_reports, &[("sourceType", "unknown")]);
        let report_ids = collect_ids(&diagnostic_reports, "reportId");

        let diagnostic_report_results = filter_by_parent_id(
            export_stage_three(
                self,
                "diagnostic_report_result",
                patient_id,
                include_entered_in_error,
                &[],
                exported_at,
                true,
            )?,
            "reportId",
            &report_ids,
            include_entered_in_error,
            false,
        );

        let mut raw_attachments = export_stage_three(
            self,
            "report_attachment",
            patient_id,
            include_entered_in_error,
            &["uploadedAt"],
            exported_at,
            true,
        )?;
        for attachment in &mut raw_attachments {
            let Some(obj) = attachment.as_object_mut() else {
                continue;
            };
            if obj
                .get("uploadedAt")
                .and_then(Value::as_str)
                .is_none_or(|s| s.trim().is_empty())
            {
                let fallback = obj
                    .get("createdAt")
                    .and_then(Value::as_str)
                    .unwrap_or(exported_at)
                    .to_owned();
                obj.insert("uploadedAt".to_owned(), Value::String(fallback));
            }
            if !include_entered_in_error
                && obj
                    .get("reportId")
                    .and_then(Value::as_str)
                    .is_some_and(|rid| !report_ids.contains(rid))
            {
                obj.insert("reportId".to_owned(), Value::Null);
            }
        }
        let account_id = self.access.context.account_id.as_str();
        let report_attachments = raw_attachments
            .into_iter()
            .map(|attachment| {
                let att_id = attachment
                    .get("attachmentId")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                json!({
                    "attachment": attachment,
                    "downloadPath": format!(
                        "/v1/accounts/{account_id}/patients/{patient_id}/report-attachments/{att_id}/content"
                    )
                })
            })
            .collect();

        let specialty_records = export_stage_three(
            self,
            "specialty_record",
            patient_id,
            include_entered_in_error,
            &["capturedAtLocal", "recordedAt"],
            exported_at,
            true,
        )?;
        let mut required_templates: BTreeSet<(String, i64)> = BTreeSet::new();
        for rec in &specialty_records {
            if let (Some(tid), Some(ver)) = (
                rec.get("templateId").and_then(Value::as_str),
                rec.get("templateVersion").and_then(Value::as_i64),
            ) {
                required_templates.insert((tid.to_owned(), ver));
            }
        }
        let mut specialty_templates_map: BTreeMap<(String, i64), Value> = BTreeMap::new();
        for (tid, ver) in required_templates {
            if let Ok(Some(acc)) = super::adapters::outbound::accepted_template(
                self.connection,
                &self.access.context,
                &tid,
                ver,
            ) {
                specialty_templates_map.insert((tid, ver), acc.state);
                continue;
            }
            if let Ok(intents) = super::adapters::outbound::intents(
                self.connection,
                &self.access.context,
                "specialty_template",
                &tid,
            ) && let Some(matched) = intents
                .into_iter()
                .rev()
                .find(|intent| intent.draft.get("version").and_then(Value::as_i64) == Some(ver))
            {
                specialty_templates_map.insert((tid, ver), matched.draft);
            }
        }
        let mut specialty_templates: Vec<Value> = specialty_templates_map.into_values().collect();
        normalize_export_timestamps(&mut specialty_templates, &[], exported_at, false);

        let mut dental_findings = export_stage_three(
            self,
            "dental_finding",
            patient_id,
            include_entered_in_error,
            &[],
            exported_at,
            true,
        )?;
        fill_default_str_fields(&mut dental_findings, &[("layer", "active_finding")]);

        let dental_treatments = export_stage_three(
            self,
            "dental_treatment",
            patient_id,
            include_entered_in_error,
            &[],
            exported_at,
            true,
        )?;

        let dental_periodontal_charts = export_stage_three(
            self,
            "dental_periodontal_chart",
            patient_id,
            include_entered_in_error,
            &["chartedAt"],
            exported_at,
            true,
        )?;

        let mut dental_session_notes = export_stage_three(
            self,
            "dental_session_note",
            patient_id,
            include_entered_in_error,
            &["sessionAt"],
            exported_at,
            true,
        )?;
        fill_default_bool_fields(
            &mut dental_session_notes,
            &[
                ("postOpBitePrecaution", false),
                ("postOpExtractionCare", false),
                ("postOpWhiteDiet", false),
            ],
        );

        let mut dental_lab_orders = export_stage_three(
            self,
            "dental_lab_order",
            patient_id,
            include_entered_in_error,
            &[],
            exported_at,
            true,
        )?;
        fill_default_str_fields(
            &mut dental_lab_orders,
            &[
                ("clinicalStage", "structure_try_in"),
                ("orderStatus", "ordered"),
            ],
        );

        let mut pediatric_dental_preventive_records = export_stage_three(
            self,
            "pediatric_dental_preventive_record",
            patient_id,
            include_entered_in_error,
            &["recordedAt"],
            exported_at,
            false,
        )?;
        fill_default_bool_fields(
            &mut pediatric_dental_preventive_records,
            &[
                ("dietCounselingGiven", false),
                ("fluorideVarnishApplied", false),
                ("hygieneGuidanceGiven", false),
            ],
        );
        fill_default_array_fields(
            &mut pediatric_dental_preventive_records,
            &["eruptingTeethFdi", "exfoliatingTeethFdi", "sealantTeethFdi"],
        );

        Ok(ExportClinicalBundle {
            clinical_profile,
            section_reviews,
            conditions,
            allergies,
            antecedents,
            encounters,
            encounter_diagnoses,
            encounter_addenda,
            notes,
            measurements,
            immunizations,
            general_physical_exams,
            pediatric_physical_exams,
            pediatric_development_assessments,
            pediatric_screenings,
            pediatric_adolescent_assessments,
            declared_medications,
            care_plans,
            care_plan_goals,
            care_plan_actions,
            care_plan_reviews,
            diagnostic_reports,
            diagnostic_report_results,
            report_attachments,
            specialty_templates,
            specialty_records,
            dental_findings,
            dental_treatments,
            dental_periodontal_charts,
            dental_session_notes,
            dental_lab_orders,
            pediatric_dental_preventive_records,
        })
    }
}

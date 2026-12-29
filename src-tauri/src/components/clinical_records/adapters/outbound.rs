use super::super::application::{Accepted, Mutation, storage_error};
use crate::shared_kernel::id::OperationContext;
use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde_json::Value;

#[derive(Clone)]
pub struct LocalIntent {
    pub operation_id: String,
    pub expected_version: i64,
    pub depends_on: Vec<String>,
    pub draft: Value,
}

pub fn accepted(
    connection: &Connection,
    scope: &OperationContext,
    table: &str,
    entity_id: &str,
) -> super::super::domain::Result<Option<Accepted>> {
    let sql = format!(
        "SELECT state,version FROM {table} WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND entity_id=?4"
    );
    connection
        .query_row(
            &sql,
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                entity_id
            ],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?)),
        )
        .optional()
        .map_err(storage_error)?
        .map(|(state, version)| {
            Ok(Accepted {
                state: serde_json::from_str(&state)
                    .map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?,
                version,
            })
        })
        .transpose()
}

/// Reviews are stored per {patient, section}; the accepted key is composite,
/// unlike every other view that is keyed by entity_id.
pub fn accepted_review(
    connection: &Connection,
    scope: &OperationContext,
    patient_id: &str,
    section: &str,
) -> super::super::domain::Result<Option<Accepted>> {
    connection
        .query_row(
            "SELECT state,version FROM clinical_section_review_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND patient_id=?4 AND section=?5",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                patient_id,
                section
            ],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?)),
        )
        .optional()
        .map_err(storage_error)?
        .map(|(state, version)| {
            Ok(Accepted {
                state: serde_json::from_str(&state)
                    .map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?,
                version,
            })
        })
        .transpose()
}

pub fn list_ids(
    connection: &Connection,
    scope: &OperationContext,
    table: &str,
    entity_type: &str,
    patient_id: &str,
) -> super::super::domain::Result<Vec<String>> {
    let accepted_sql = format!(
        "SELECT entity_id FROM {table} WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND patient_id=?4"
    );
    let mut statement = connection.prepare(&accepted_sql).map_err(storage_error)?;
    let accepted = statement
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                patient_id
            ],
            |row| row.get::<_, String>(0),
        )
        .map_err(storage_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(storage_error)?;

    let local = connection
        .prepare("SELECT DISTINCT entity_id FROM clinical_local WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND patient_id=?4 AND entity_type=?5")
        .map_err(storage_error)?
        .query_map(
            params![scope.account_id.as_str(), scope.user_id.as_str(), scope.device_id.as_str(), patient_id, entity_type],
            |row| row.get::<_, String>(0),
        )
        .map_err(storage_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(storage_error)?;

    let mut ids = accepted;
    ids.extend(local);
    ids.sort();
    ids.dedup();

    Ok(ids)
}

fn collect_intents(
    statement: &mut rusqlite::Statement,
    params: &[&dyn rusqlite::ToSql],
) -> super::super::domain::Result<Vec<LocalIntent>> {
    statement
        .query_map(params, |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
            ))
        })
        .map_err(storage_error)?
        .map(|row| {
            let (operation_id, expected_version, depends_on, draft) = row.map_err(storage_error)?;
            Ok(LocalIntent {
                operation_id,
                expected_version,
                depends_on: serde_json::from_str(&depends_on)
                    .map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?,
                draft: serde_json::from_str(&draft)
                    .map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?,
            })
        })
        .collect()
}

pub fn provisional_patient_operation(
    connection: &Connection,
    scope: &OperationContext,
    patient_id: &str,
) -> super::super::domain::Result<Option<String>> {
    connection
        .query_row(
            "SELECT operation_id FROM patient_local
             WHERE account_id=?1 AND user_id=?2 AND device_id=?3
               AND entity_type='patient_profile' AND patient_id=?4 AND action='RegisterPatient'
               AND NOT EXISTS (
                   SELECT 1 FROM patient_profile_view v
                   WHERE v.account_id=?1 AND v.user_id=?2 AND v.device_id=?3 AND v.patient_id=?4
               )
             ORDER BY created_at DESC, operation_id DESC
             LIMIT 1",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                patient_id
            ],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(storage_error)
}

pub fn provisional_appointment_operation(
    connection: &Connection,
    scope: &OperationContext,
    appointment_id: &str,
) -> super::super::domain::Result<Option<String>> {
    connection
        .query_row(
            "SELECT operation_id FROM appointment_local
             WHERE account_id=?1 AND user_id=?2 AND device_id=?3
               AND appointment_id=?4 AND action='CreateAppointment'
               AND NOT EXISTS (
                   SELECT 1 FROM appointment_view v
                   WHERE v.account_id=?1 AND v.user_id=?2 AND v.device_id=?3 AND v.appointment_id=?4
               )
             ORDER BY created_at DESC, operation_id DESC
             LIMIT 1",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                appointment_id
            ],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(storage_error)
}

pub fn intents(
    connection: &Connection,
    scope: &OperationContext,
    entity_type: &str,
    entity_id: &str,
) -> super::super::domain::Result<Vec<LocalIntent>> {
    let mut statement = connection
        .prepare(
            "SELECT operation_id,expected_version,depends_on,draft FROM clinical_local
         WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND entity_type=?4 AND entity_id=?5
         ORDER BY created_at,operation_id",
        )
        .map_err(storage_error)?;
    collect_intents(
        &mut statement,
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            entity_type,
            entity_id
        ],
    )
}

/// Local review intentions are isolated by the section kept in `draft.section`;
/// there is no `section` column in `clinical_local` and none is required.
pub fn review_intents(
    connection: &Connection,
    scope: &OperationContext,
    patient_id: &str,
    section: &str,
) -> super::super::domain::Result<Vec<LocalIntent>> {
    let mut statement = connection
        .prepare(
            "SELECT operation_id,expected_version,depends_on,draft FROM clinical_local
         WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND entity_type='patient_clinical_section_review'
           AND patient_id=?4 AND json_extract(draft,'$.section')=?5
         ORDER BY created_at,operation_id",
        )
        .map_err(storage_error)?;
    collect_intents(
        &mut statement,
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            patient_id,
            section
        ],
    )
}

#[allow(clippy::too_many_arguments)]
pub fn insert_intent(
    tx: &Transaction,
    scope: &OperationContext,
    mutation: &Mutation,
    operation_id: &str,
    expected_version: i64,
    base_operation_id: Option<String>,
    depends_on: &[crate::shared_kernel::id::OperationId],
    created_at: i64,
) -> super::super::domain::Result<()> {
    tx.execute(
        "INSERT INTO clinical_local (account_id,user_id,device_id,operation_id,entity_type,entity_id,patient_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
        params![
            scope.account_id.as_str(), scope.user_id.as_str(), scope.device_id.as_str(), operation_id,
            mutation.entity_type, mutation.entity_id, mutation.patient_id, mutation.action,
            expected_version, base_operation_id,
            serde_json::to_string(depends_on).map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?,
            serde_json::to_string(&mutation.payload).map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?,
            serde_json::to_string(&mutation.draft).map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?, created_at
        ],
    ).map_err(storage_error)?;

    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub fn upsert_accepted(
    tx: &Transaction,
    scope: &OperationContext,
    table: &str,
    entity_id: &str,
    patient_id: &str,
    section: Option<&str>,
    state: &Value,
    version: i64,
) -> super::super::domain::Result<()> {
    let sql = format!(
        "INSERT INTO {table} (account_id,user_id,device_id,entity_id,patient_id,section,state,version)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8)
         ON CONFLICT DO UPDATE SET state=excluded.state,version=excluded.version
         WHERE excluded.version > {table}.version"
    );
    tx.execute(
        &sql,
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            entity_id,
            patient_id,
            section,
            serde_json::to_string(state)
                .map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?,
            version
        ],
    )
    .map_err(storage_error)?;

    Ok(())
}

/// A Stage 3 accepted view. `table` and `parents` are Rust constants chosen by
/// entity type; user input can never select them, so the formatted SQL below
/// stays a fixed statement per view.
#[derive(Clone, Copy)]
pub struct StageThreeView {
    pub table: &'static str,
    pub entity_type: &'static str,
    /// Stored parent columns and the camelCase payload path used to match
    /// local intentions against the same parent.
    pub parents: &'static [(&'static str, &'static str)],
}

/// Account-scoped templates have no patient and a composite identity; every
/// other Stage 3 view is patient-owned and keyed by `entity_id`.
#[derive(Clone, Copy)]
pub enum StageThreeIdentity<'a> {
    PatientOwned {
        entity_id: &'a str,
        patient_id: &'a str,
    },
    Template {
        template_id: &'a str,
        template_version: i64,
    },
}

pub fn stage_three_view(entity_type: &str) -> Option<StageThreeView> {
    let view = match entity_type {
        "declared_medication" => StageThreeView {
            table: "clinical_declared_medication_view",
            entity_type: "declared_medication",
            parents: &[],
        },
        "care_plan" => StageThreeView {
            table: "clinical_care_plan_view",
            entity_type: "care_plan",
            parents: &[],
        },
        "care_plan_goal" => StageThreeView {
            table: "clinical_care_plan_goal_view",
            entity_type: "care_plan_goal",
            parents: &[("plan_id", "planId")],
        },
        "care_plan_action" => StageThreeView {
            table: "clinical_care_plan_action_view",
            entity_type: "care_plan_action",
            parents: &[("plan_id", "planId")],
        },
        "care_plan_review" => StageThreeView {
            table: "clinical_care_plan_review_view",
            entity_type: "care_plan_review",
            parents: &[("plan_id", "planId")],
        },
        "diagnostic_report" => StageThreeView {
            table: "clinical_diagnostic_report_view",
            entity_type: "diagnostic_report",
            parents: &[],
        },
        "diagnostic_report_result" => StageThreeView {
            table: "clinical_diagnostic_report_result_view",
            entity_type: "diagnostic_report_result",
            parents: &[("report_id", "reportId")],
        },
        "report_attachment" => StageThreeView {
            table: "clinical_report_attachment_view",
            entity_type: "report_attachment",
            parents: &[("report_id", "reportId")],
        },
        "specialty_template" => StageThreeView {
            table: "clinical_specialty_template_view",
            entity_type: "specialty_template",
            parents: &[],
        },
        "specialty_record" => StageThreeView {
            table: "clinical_specialty_record_view",
            entity_type: "specialty_record",
            parents: &[
                ("template_id", "templateId"),
                ("template_version", "templateVersion"),
            ],
        },
        "dental_finding" => StageThreeView {
            table: "clinical_dental_finding_view",
            entity_type: "dental_finding",
            parents: &[],
        },
        "dental_treatment" => StageThreeView {
            table: "clinical_dental_treatment_view",
            entity_type: "dental_treatment",
            parents: &[("finding_id", "findingId")],
        },
        "dental_periodontal_chart" => StageThreeView {
            table: "clinical_dental_periodontal_chart_view",
            entity_type: "dental_periodontal_chart",
            parents: &[],
        },
        "dental_session_note" => StageThreeView {
            table: "clinical_dental_session_note_view",
            entity_type: "dental_session_note",
            parents: &[],
        },
        "dental_lab_order" => StageThreeView {
            table: "clinical_dental_lab_order_view",
            entity_type: "dental_lab_order",
            parents: &[],
        },
        "pediatric_dental_preventive_record" => StageThreeView {
            table: "clinical_pediatric_dental_preventive_view",
            entity_type: "pediatric_dental_preventive_record",
            parents: &[],
        },
        "pediatric_development_assessment" => StageThreeView {
            table: "clinical_pediatric_development_view",
            entity_type: "pediatric_development_assessment",
            parents: &[],
        },
        "pediatric_screening" => StageThreeView {
            table: "clinical_pediatric_screening_view",
            entity_type: "pediatric_screening",
            parents: &[],
        },
        "pediatric_physical_exam" => StageThreeView {
            table: "clinical_pediatric_physical_exam_view",
            entity_type: "pediatric_physical_exam",
            parents: &[],
        },
        "general_physical_exam" => StageThreeView {
            table: "clinical_general_physical_exam_view",
            entity_type: "general_physical_exam",
            parents: &[],
        },
        "encounter_diagnosis" => StageThreeView {
            table: "clinical_encounter_diagnosis_view",
            entity_type: "encounter_diagnosis",
            parents: &[],
        },
        "clinical_encounter_addendum" => StageThreeView {
            table: "clinical_encounter_addendum_view",
            entity_type: "clinical_encounter_addendum",
            parents: &[("encounter_id", "encounterId")],
        },
        "pediatric_adolescent_assessment" => StageThreeView {
            table: "clinical_pediatric_adolescent_view",
            entity_type: "pediatric_adolescent_assessment",
            parents: &[],
        },
        _ => return None,
    };

    Some(view)
}

#[allow(clippy::too_many_arguments)]
pub fn upsert_stage_three(
    tx: &Transaction,
    scope: &OperationContext,
    view: StageThreeView,
    identity: StageThreeIdentity,
    parent_values: &[(&'static str, String)],
    state: &Value,
    version: i64,
) -> super::super::domain::Result<()> {
    for (column, _) in parent_values {
        if !view.parents.iter().any(|(allowed, _)| allowed == column) {
            return Err(storage_error(rusqlite::Error::InvalidQuery));
        }
    }

    let (key_columns, key_values): (&str, Vec<Box<dyn rusqlite::ToSql>>) = match identity {
        StageThreeIdentity::PatientOwned {
            entity_id,
            patient_id,
        } => (
            "entity_id, patient_id",
            vec![
                Box::new(entity_id.to_owned()),
                Box::new(patient_id.to_owned()),
            ],
        ),
        StageThreeIdentity::Template {
            template_id,
            template_version,
        } => (
            "template_id, template_version",
            vec![Box::new(template_id.to_owned()), Box::new(template_version)],
        ),
    };

    let parent_columns = parent_values
        .iter()
        .map(|(column, _)| *column)
        .collect::<Vec<_>>()
        .join(", ");
    let parent_placeholders = (0..parent_values.len())
        .map(|index| format!("?{}", index + 6))
        .collect::<Vec<_>>()
        .join(", ");
    let parent_clause = if parent_columns.is_empty() {
        String::new()
    } else {
        format!(", {parent_columns}")
    };
    let parent_values_clause = if parent_placeholders.is_empty() {
        String::new()
    } else {
        format!(", {parent_placeholders}")
    };
    let state_placeholder = parent_values.len() + 6;
    let version_placeholder = parent_values.len() + 7;

    let sql = format!(
        "INSERT INTO {table} (account_id,user_id,device_id,{key_columns}{parent_clause},state,version)
         VALUES (?1,?2,?3,?4,?5{parent_values_clause},?{state_placeholder},?{version_placeholder})
         ON CONFLICT DO UPDATE SET state=excluded.state,version=excluded.version
         WHERE excluded.version > {table}.version",
        table = view.table,
    );

    let mut bound: Vec<Box<dyn rusqlite::ToSql>> = vec![
        Box::new(scope.account_id.as_str().to_owned()),
        Box::new(scope.user_id.as_str().to_owned()),
        Box::new(scope.device_id.as_str().to_owned()),
    ];
    bound.extend(key_values);
    bound.extend(
        parent_values
            .iter()
            .map(|(_, value)| Box::new(value.to_string()) as Box<dyn rusqlite::ToSql>),
    );
    bound.push(Box::new(
        serde_json::to_string(state).map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?,
    ));
    bound.push(Box::new(version));
    let bound: Vec<&dyn rusqlite::ToSql> = bound.iter().map(Box::as_ref).collect();

    tx.execute(&sql, bound.as_slice()).map_err(storage_error)?;

    Ok(())
}

fn decode_accepted(
    row: Option<(String, i64)>,
) -> super::super::domain::Result<Option<super::super::application::Accepted>> {
    row.map(|(state, version)| {
        Ok(super::super::application::Accepted {
            state: serde_json::from_str(&state)
                .map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?,
            version,
        })
    })
    .transpose()
}

/// Account-scoped template read: composite `{templateId, version}` identity.
pub fn accepted_template(
    connection: &Connection,
    scope: &OperationContext,
    template_id: &str,
    template_version: i64,
) -> super::super::domain::Result<Option<super::super::application::Accepted>> {
    let row = connection
        .query_row(
            "SELECT state,version FROM clinical_specialty_template_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND template_id=?4 AND template_version=?5",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                template_id,
                template_version
            ],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?)),
        )
        .optional()
        .map_err(storage_error)?;

    decode_accepted(row)
}

/// Newest accepted version of one template, retired versions included.
pub fn latest_template(
    connection: &Connection,
    scope: &OperationContext,
    template_id: &str,
) -> super::super::domain::Result<Option<super::super::application::Accepted>> {
    let row = connection
        .query_row(
            "SELECT state,version FROM clinical_specialty_template_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND template_id=?4 ORDER BY template_version DESC LIMIT 1",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                template_id
            ],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?)),
        )
        .optional()
        .map_err(storage_error)?;

    decode_accepted(row)
}

/// Lists merged accepted + provisional IDs for a Stage 3 view. Every query
/// filters by account/user/device first, then by patient and/or parent, so a
/// caller can never reach another patient, account, or dynamic table.
/// `parent` carries the camelCase payload path and the parent value.
pub fn list_stage_three_ids(
    connection: &Connection,
    scope: &OperationContext,
    view: StageThreeView,
    patient_id: Option<&str>,
    parent: Option<(&str, &str)>,
) -> super::super::domain::Result<Vec<String>> {
    let parent_column = match parent {
        Some((payload_path, value)) => {
            let (column, path) = view
                .parents
                .iter()
                .find(|(_, allowed)| *allowed == payload_path)
                .map(|(column, path)| (*column, *path))
                .ok_or_else(|| storage_error(rusqlite::Error::InvalidQuery))?;
            Some((column, path, value))
        }
        None => None,
    };

    let mut accepted_sql = format!(
        "SELECT entity_id FROM {table} WHERE account_id=?1 AND user_id=?2 AND device_id=?3",
        table = view.table
    );
    let account = scope.account_id.as_str();
    let user = scope.user_id.as_str();
    let device = scope.device_id.as_str();
    let mut bound: Vec<&dyn rusqlite::ToSql> = vec![&account, &user, &device];
    let patient_param;

    if let Some(patient_id) = patient_id {
        patient_param = patient_id;
        accepted_sql.push_str(&format!(" AND patient_id=?{}", bound.len() + 1));
        bound.push(&patient_param);
    }

    let parent_param;

    if let Some((column, _, value)) = parent_column {
        parent_param = value;
        accepted_sql.push_str(&format!(" AND {column}=?{}", bound.len() + 1));
        bound.push(&parent_param);
    }

    let mut statement = connection.prepare(&accepted_sql).map_err(storage_error)?;
    let mut ids = statement
        .query_map(bound.as_slice(), |row| row.get::<_, String>(0))
        .map_err(storage_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(storage_error)?;
    drop(statement);

    let mut local_sql = String::from(
        "SELECT DISTINCT entity_id FROM clinical_local WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND entity_type=?4",
    );
    let mut local_bound: Vec<&dyn rusqlite::ToSql> =
        vec![&account, &user, &device, &view.entity_type];
    let local_patient_param;

    if let Some(patient_id) = patient_id {
        local_patient_param = patient_id;
        local_sql.push_str(&format!(" AND patient_id=?{}", local_bound.len() + 1));
        local_bound.push(&local_patient_param);
    }

    let local_parent_param;

    if let Some((_, payload_path, value)) = parent_column {
        local_parent_param = value;
        local_sql.push_str(&format!(
            " AND json_extract(payload,'$.{payload_path}')=?{}",
            local_bound.len() + 1
        ));
        local_bound.push(&local_parent_param);
    }

    let mut statement = connection.prepare(&local_sql).map_err(storage_error)?;

    ids.extend(
        statement
            .query_map(local_bound.as_slice(), |row| row.get::<_, String>(0))
            .map_err(storage_error)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(storage_error)?,
    );
    drop(statement);

    ids.sort();
    ids.dedup();

    Ok(ids)
}

/// Distinct local intention IDs for one entity type in this scope. Used for
/// account-scoped template listing, where accepted rows key by `template_id`
/// instead of `entity_id` and `list_stage_three_ids` does not apply.
pub fn intent_ids(
    connection: &Connection,
    scope: &OperationContext,
    entity_type: &str,
) -> super::super::domain::Result<Vec<String>> {
    let mut statement = connection
        .prepare(
            "SELECT DISTINCT entity_id FROM clinical_local WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND entity_type=?4",
        )
        .map_err(storage_error)?;

    let mut ids = statement
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                entity_type
            ],
            |row| row.get::<_, String>(0),
        )
        .map_err(storage_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(storage_error)?;
    drop(statement);

    ids.sort();
    ids.dedup();

    Ok(ids)
}

/// Account-scoped template listing, including retired versions: accepted rows
/// only; provisional template intentions are listed separately by the caller.
pub fn list_templates(
    connection: &Connection,
    scope: &OperationContext,
) -> super::super::domain::Result<Vec<(String, i64)>> {
    let mut statement = connection
        .prepare(
            "SELECT template_id, template_version FROM clinical_specialty_template_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 ORDER BY template_id, template_version",
        )
        .map_err(storage_error)?;

    statement
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str()
            ],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?)),
        )
        .map_err(storage_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(storage_error)
}

/// Removes a Stage 3 accepted row. Patient-owned views key by entity_id;
/// templates use their composite identity. Intention rows are never touched.
pub fn remove_stage_three(
    tx: &Transaction,
    scope: &OperationContext,
    view: StageThreeView,
    identity: StageThreeIdentity,
) -> super::super::domain::Result<()> {
    match identity {
        StageThreeIdentity::PatientOwned { entity_id, .. } => {
            tx.execute(
                &format!(
                    "DELETE FROM {table} WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND entity_id=?4",
                    table = view.table
                ),
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    entity_id
                ],
            )
            .map_err(storage_error)?;
        }
        StageThreeIdentity::Template {
            template_id,
            template_version,
        } => {
            tx.execute(
                "DELETE FROM clinical_specialty_template_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND template_id=?4 AND template_version=?5",
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    template_id,
                    template_version
                ],
            )
            .map_err(storage_error)?;
        }
    }

    Ok(())
}

/// AUD-04 (LOPNNA): purge local intention rows for a single entity that was removed
/// remotely (e.g. confidentialized by the account owner). Scoped strictly by
/// `(account_id, user_id, device_id, entity_type, entity_id)`.
pub fn purge_clinical_local_entity(
    tx: &Transaction,
    scope: &OperationContext,
    entity_type: &str,
    entity_id: &str,
) -> super::super::domain::Result<()> {
    tx.execute(
        "DELETE FROM clinical_local WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND entity_type=?4 AND entity_id=?5",
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            entity_type,
            entity_id
        ],
    )
    .map_err(storage_error)?;
    Ok(())
}

/// AUD-04 (LOPNNA): on snapshot reset, purge already-accepted `clinical_local` rows
/// for confidentializable entity types so absent (confidentialized) records cannot
/// resurrect as unresolved provisional drafts. Unconfirmed offline intentions stay intact.
pub fn purge_confirmed_clinical_local(
    tx: &Transaction,
    scope: &OperationContext,
) -> super::super::domain::Result<()> {
    let rows: Vec<(String, i64)> = {
        let mut stmt = tx
            .prepare(
                "SELECT operation_id, expected_version FROM clinical_local
                 WHERE account_id=?1 AND user_id=?2 AND device_id=?3
                   AND entity_type IN ('clinical_encounter','patient_note','pediatric_adolescent_assessment','encounter_diagnosis','clinical_encounter_addendum')",
            )
            .map_err(storage_error)?;
        stmt.query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str()
            ],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?)),
        )
        .map_err(storage_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(storage_error)?
    };
    for (op_id_str, expected_version) in rows {
        // Query sync_outbox without permission_epoch filtering so Rejected/PermissionDenied
        // receipts from prior epochs still purge confidential local drafts (AUD-63 / D58).
        let outbox_row: Option<(String, Option<String>, Option<String>)> = tx
            .query_row(
                "SELECT status, result, last_error FROM sync_outbox
                 WHERE operation_id=?1 AND account_id=?2 AND user_id=?3 AND device_id=?4",
                params![
                    op_id_str,
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str()
                ],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()
            .map_err(storage_error)?;
        let Some((status_str, result_json_opt, last_error_opt)) = outbox_row else {
            continue;
        };
        let parsed_result = result_json_opt
            .as_deref()
            .and_then(|s| serde_json::from_str::<Value>(s).ok());
        let decoded_err = last_error_opt
            .as_deref()
            .and_then(|s| serde_json::from_str::<crate::platform::http::APICode>(s).ok());
        let confirmed = status_str == "accepted"
            && !matches!(
                decoded_err,
                Some(
                    crate::platform::http::APICode::NotFound
                        | crate::platform::http::APICode::ResultExpired
                )
            )
            && parsed_result
                .as_ref()
                .and_then(|value| value.get("entityVersion"))
                .and_then(Value::as_i64)
                .is_some_and(|version| version > expected_version);
        let denied_or_gone = status_str == "rejected"
            && (matches!(
                decoded_err,
                Some(
                    crate::platform::http::APICode::PermissionDenied
                        | crate::platform::http::APICode::NotFound
                )
            ) || matches!(
                last_error_opt.as_deref(),
                Some("\"PERMISSION_DENIED\"" | "\"ACCESS_DENIED\"" | "\"NOT_FOUND\"")
            ) || matches!(
                parsed_result
                    .as_ref()
                    .and_then(|v| v.pointer("/error/code"))
                    .and_then(Value::as_str),
                Some("PERMISSION_DENIED" | "ACCESS_DENIED" | "NOT_FOUND")
            ));
        let unknown_gone = status_str == "unknown"
            && (matches!(
                decoded_err,
                Some(
                    crate::platform::http::APICode::NotFound
                        | crate::platform::http::APICode::ResultExpired
                )
            ) || matches!(
                last_error_opt.as_deref(),
                Some("\"NOT_FOUND\"" | "\"RESULT_EXPIRED\"")
            ));
        if confirmed || denied_or_gone || unknown_gone {
            tx.execute(
                "DELETE FROM clinical_local WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND operation_id=?4",
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    op_id_str
                ],
            )
            .map_err(storage_error)?;
        }
    }
    Ok(())
}

/// Inspect SQLite directly (bypassing section read-permission checks) to find active
/// non-confidential child records linked to `encounter_id` before allowing `false -> true`
/// escalation under D58 / O5.
pub fn linked_non_confidential_child_types(
    connection: &Connection,
    scope: &OperationContext,
    encounter_id: &str,
) -> super::super::domain::Result<Vec<&'static str>> {
    let mut found = Vec::new();
    let view_checks: &[(&str, &str)] = &[
        (
            "patient_notes",
            "SELECT 1 FROM clinical_note_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' AND coalesce(json_extract(state,'$.isAdolescentConfidential'),0)!=1 LIMIT 1",
        ),
        (
            "pediatric_adolescent_assessments",
            "SELECT 1 FROM clinical_pediatric_adolescent_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' AND coalesce(json_extract(state,'$.isConfidential'),0)!=1 LIMIT 1",
        ),
        (
            "pediatric_physical_exams",
            "SELECT 1 FROM clinical_pediatric_physical_exam_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' LIMIT 1",
        ),
        (
            "general_physical_exams",
            "SELECT 1 FROM clinical_general_physical_exam_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' LIMIT 1",
        ),
        (
            "encounter_diagnoses",
            "SELECT 1 FROM clinical_encounter_diagnosis_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' AND coalesce(json_extract(state,'$.isAdolescentConfidential'),0)!=1 LIMIT 1",
        ),
        (
            "clinical_encounter_addenda",
            "SELECT 1 FROM clinical_encounter_addendum_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND encounter_id=?4 AND coalesce(json_extract(state,'$.isAdolescentConfidential'),0)!=1 LIMIT 1",
        ),
        (
            "pediatric_development_assessments",
            "SELECT 1 FROM clinical_pediatric_development_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' LIMIT 1",
        ),
        (
            "pediatric_screenings",
            "SELECT 1 FROM clinical_pediatric_screening_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' LIMIT 1",
        ),
        (
            "patient_measurements",
            "SELECT 1 FROM clinical_measurement_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' LIMIT 1",
        ),
        (
            "patient_antecedents",
            "SELECT 1 FROM clinical_antecedent_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' LIMIT 1",
        ),
        (
            "patient_immunizations",
            "SELECT 1 FROM clinical_immunization_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' LIMIT 1",
        ),
        (
            "declared_medications",
            "SELECT 1 FROM clinical_declared_medication_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' LIMIT 1",
        ),
        (
            "care_plans",
            "SELECT 1 FROM clinical_care_plan_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' LIMIT 1",
        ),
        (
            "diagnostic_reports",
            "SELECT 1 FROM clinical_diagnostic_report_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' LIMIT 1",
        ),
        (
            "specialty_records",
            "SELECT 1 FROM clinical_specialty_record_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' LIMIT 1",
        ),
        (
            "dental_findings",
            "SELECT 1 FROM clinical_dental_finding_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' LIMIT 1",
        ),
        (
            "dental_periodontal_charts",
            "SELECT 1 FROM clinical_dental_periodontal_chart_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' LIMIT 1",
        ),
        (
            "dental_session_notes",
            "SELECT 1 FROM clinical_dental_session_note_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' LIMIT 1",
        ),
        (
            "dental_lab_orders",
            "SELECT 1 FROM clinical_dental_lab_order_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' LIMIT 1",
        ),
        (
            "pediatric_dental_preventive_records",
            "SELECT 1 FROM clinical_pediatric_dental_preventive_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND coalesce(json_extract(state,'$.recordStatus'),'valid')!='entered-in-error' LIMIT 1",
        ),
        (
            "clinical_documents",
            "SELECT 1 FROM clinical_document_accepted WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(state,'$.encounterId')=?4 AND status!='voided' LIMIT 1",
        ),
        (
            "clinical_documents",
            "SELECT 1 FROM clinical_document_local WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND json_extract(draft_state,'$.encounterId')=?4 AND coalesce(json_extract(draft_state,'$.status'),'draft')!='voided' LIMIT 1",
        ),
    ];
    for &(label, sql) in view_checks {
        if found.contains(&label) {
            continue;
        }
        let hit: Option<i64> = connection
            .query_row(
                sql,
                params![
                    scope.account_id.as_str(),
                    scope.user_id.as_str(),
                    scope.device_id.as_str(),
                    encounter_id
                ],
                |row| row.get(0),
            )
            .optional()
            .map_err(storage_error)?;
        if hit.is_some() {
            found.push(label);
        }
    }

    // Also inspect pending local clinical drafts in clinical_local.
    let mut local_stmt = connection
        .prepare(
            "SELECT DISTINCT entity_type FROM clinical_local
             WHERE account_id=?1 AND user_id=?2 AND device_id=?3
               AND entity_type != 'clinical_encounter'
               AND json_extract(draft,'$.encounterId')=?4
               AND coalesce(json_extract(draft,'$.recordStatus'),'valid')!='entered-in-error'
               AND NOT (entity_type='patient_note' AND coalesce(json_extract(draft,'$.isAdolescentConfidential'),0)=1)
               AND NOT (entity_type='encounter_diagnosis' AND coalesce(json_extract(draft,'$.isAdolescentConfidential'),0)=1)
               AND NOT (entity_type='clinical_encounter_addendum' AND coalesce(json_extract(draft,'$.isAdolescentConfidential'),0)=1)
               AND NOT (entity_type='pediatric_adolescent_assessment' AND coalesce(json_extract(draft,'$.isConfidential'),0)=1)",
        )
        .map_err(storage_error)?;
    let local_types: Vec<String> = local_stmt
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                encounter_id
            ],
            |row| row.get(0),
        )
        .map_err(storage_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(storage_error)?;
    for entity_type in local_types {
        let label = match entity_type.as_str() {
            "patient_note" => "patient_notes",
            "pediatric_adolescent_assessment" => "pediatric_adolescent_assessments",
            "pediatric_physical_exam" => "pediatric_physical_exams",
            "general_physical_exam" => "general_physical_exams",
            "encounter_diagnosis" => "encounter_diagnoses",
            "clinical_encounter_addendum" => "clinical_encounter_addenda",
            "pediatric_development_assessment" => "pediatric_development_assessments",
            "pediatric_screening" => "pediatric_screenings",
            "patient_measurement" => "patient_measurements",
            "patient_antecedent" => "patient_antecedents",
            "patient_immunization" => "patient_immunizations",
            "declared_medication" => "declared_medications",
            "care_plan" => "care_plans",
            "diagnostic_report" => "diagnostic_reports",
            "specialty_record" => "specialty_records",
            "dental_finding" => "dental_findings",
            "dental_periodontal_chart" => "dental_periodontal_charts",
            "dental_session_note" => "dental_session_notes",
            "dental_lab_order" => "dental_lab_orders",
            "pediatric_dental_preventive_record" => "pediatric_dental_preventive_records",
            _ => continue,
        };
        if !found.contains(&label) {
            found.push(label);
        }
    }

    // Check billing_charges_view / billing_charges_local if present in SQLite (D58/O5).
    for (tbl, sql) in [
        (
            "billing_charges_view",
            "SELECT 1 FROM billing_charges_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND encounter_id=?4 AND status!='cancelled' LIMIT 1",
        ),
        (
            "billing_charges_local",
            "SELECT 1 FROM billing_charges_local WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND encounter_id=?4 LIMIT 1",
        ),
    ] {
        if found.contains(&"patient_charges") {
            break;
        }
        let exists: Option<i64> = connection
            .query_row(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1 LIMIT 1",
                params![tbl],
                |row| row.get(0),
            )
            .optional()
            .map_err(storage_error)?;
        if exists.is_some() {
            let hit: Option<i64> = connection
                .query_row(
                    sql,
                    params![
                        scope.account_id.as_str(),
                        scope.user_id.as_str(),
                        scope.device_id.as_str(),
                        encounter_id
                    ],
                    |row| row.get(0),
                )
                .optional()
                .map_err(storage_error)?;
            if hit.is_some() {
                found.push("patient_charges");
            }
        }
    }

    Ok(found)
}

pub fn read_account_specialty_modules(
    connection: &Connection,
    scope: &OperationContext,
) -> super::super::domain::Result<Vec<String>> {
    let raw: Option<String> = connection
        .query_row(
            "SELECT enabled_specialty_modules FROM account_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str()
            ],
            |row| row.get(0),
        )
        .optional()
        .map_err(storage_error)?;
    match raw {
        Some(json) => serde_json::from_str::<Vec<String>>(&json)
            .map_err(|_| super::super::domain::ClinicalError::validation()),
        None => Ok(Vec::new()),
    }
}

pub fn read_account_time_zone(
    connection: &Connection,
    scope: &OperationContext,
) -> super::super::domain::Result<Option<String>> {
    connection
        .query_row(
            "SELECT time_zone FROM account_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str()
            ],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(storage_error)
}

pub fn read_account_location_country(
    connection: &Connection,
    scope: &OperationContext,
) -> super::super::domain::Result<Option<String>> {
    connection
        .query_row(
            "SELECT location_country FROM account_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str()
            ],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(storage_error)
}

#[cfg(test)]
mod second_pass_tests {
    use super::*;
    use crate::components::identity::domain::{AccessRole, AccessStatus, AccountAccess};
    use serde_json::json;

    fn test_conn() -> Connection {
        crate::platform::sqlite::open(std::path::Path::new(":memory:")).unwrap()
    }

    fn test_scope(epoch: i64) -> OperationContext {
        serde_json::from_value(json!({
            "accountId": "019a0000-0000-7000-8000-000000000001",
            "userId": "019a0000-0000-7000-8000-000000000002",
            "deviceId": "019a0000-0000-7000-8000-000000000003",
            "permissionEpoch": epoch
        }))
        .unwrap()
    }

    #[test]
    fn purge_deletes_rejected_confidential_local_draft_after_epoch_bump() {
        let mut conn = test_conn();
        let scope_v1 = test_scope(1);
        let scope_v2 = test_scope(2);
        let op_id = "019a0000-0000-7000-8000-0000000000aa";
        let enc_id = "019a0000-0000-7000-8000-0000000000bb";
        let pat_id = "019a0000-0000-7000-8000-0000000000cc";
        let payload = json!({ "patientId": pat_id, "body": "secret" }).to_string();

        conn.execute(
            "INSERT INTO sync_outbox (operation_id, account_id, user_id, device_id, permission_epoch, contract_version, action, entity_type, entity_key, expected_version, payload, depends_on, status, result, last_error, created_at)
             VALUES (?1,?2,?3,?4,?5,1,'CreatePatientNote','patient_note',?6,0,?7,'[]','rejected',?8,'\"PERMISSION_DENIED\"',1000)",
            params![
                op_id,
                scope_v1.account_id.as_str(),
                scope_v1.user_id.as_str(),
                scope_v1.device_id.as_str(),
                scope_v1.permission_epoch,
                enc_id,
                payload,
                json!({"error":{"code":"PERMISSION_DENIED"}}).to_string()
            ],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO clinical_local (account_id, user_id, device_id, operation_id, entity_type, entity_id, patient_id, action, expected_version, depends_on, payload, draft, created_at)
             VALUES (?1,?2,?3,?4,'patient_note',?5,?6,'CreatePatientNote',0,'[]',?7,?7,1000)",
            params![
                scope_v1.account_id.as_str(),
                scope_v1.user_id.as_str(),
                scope_v1.device_id.as_str(),
                op_id,
                enc_id,
                pat_id,
                payload
            ],
        )
        .unwrap();

        let tx = conn.transaction().unwrap();
        purge_confirmed_clinical_local(&tx, &scope_v2).unwrap();
        tx.commit().unwrap();

        let remaining: i64 = conn
            .query_row("SELECT count(*) FROM clinical_local", [], |r| r.get(0))
            .unwrap();
        assert_eq!(remaining, 0);
    }

    #[test]
    fn linked_non_confidential_children_detects_meds_care_plans_and_documents() {
        let conn = test_conn();
        let scope = test_scope(1);
        let _unused = (AccessRole::Owner, AccessStatus::Active, None::<AccountAccess>);
        let enc_id = "01900000-0000-7000-8000-0000000000e1";
        let pat_id = "01900000-0000-7000-8000-0000000000p1";
        assert!(linked_non_confidential_child_types(&conn, &scope, enc_id).unwrap().is_empty());

        conn.execute(
            "INSERT INTO clinical_declared_medication_view (account_id, user_id, device_id, entity_id, patient_id, state, version)
             VALUES (?1,?2,?3,'01900000-0000-7000-8000-0000000000m1',?4,?5,1)",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                pat_id,
                json!({"encounterId": enc_id, "recordStatus": "valid"}).to_string()
            ],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO clinical_care_plan_view (account_id, user_id, device_id, entity_id, patient_id, state, version)
             VALUES (?1,?2,?3,'01900000-0000-7000-8000-0000000000c1',?4,?5,1)",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                pat_id,
                json!({"encounterId": enc_id, "recordStatus": "valid"}).to_string()
            ],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO clinical_document_accepted (account_id, user_id, device_id, document_id, patient_id, document_type, status, state, version)
             VALUES (?1,?2,?3,'01900000-0000-7000-8000-0000000000d1',?4,'prescription','draft',?5,1)",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                pat_id,
                json!({"encounterId": enc_id}).to_string()
            ],
        )
        .unwrap();

        let found = linked_non_confidential_child_types(&conn, &scope, enc_id).unwrap();
        assert!(found.contains(&"declared_medications"));
        assert!(found.contains(&"care_plans"));
        assert!(found.contains(&"clinical_documents"));
    }
}

//! Single-query SQLite directory read with server-parity filters (q, status,
//! completionStatus, upcomingOnly, ageStage) and read-side enrichment.
//! Keeps clinical fields (`booking_reason`) strictly excluded.
use super::*;
use jiff::civil::Date;
use jiff::tz::TimeZone;
use std::str::FromStr;

#[derive(Debug, Clone, PartialEq, Eq)]
struct AgeBounds {
    require_unknown: bool,
    min_inclusive: Option<String>,
    min_exclusive: Option<String>,
    max_inclusive: Option<String>,
}

impl AgeBounds {
    fn none() -> Self {
        Self {
            require_unknown: false,
            min_inclusive: None,
            min_exclusive: None,
            max_inclusive: None,
        }
    }
}

fn year_cutoff(today: Date, years: i16) -> String {
    format!("{:04}-{:02}-{:02}", today.year() - years, today.month(), today.day())
}

fn age_bounds(stage: Option<&str>, today: Date) -> app::Result<AgeBounds> {
    let Some(raw) = stage.map(str::trim).filter(|s| !s.is_empty() && *s != "all") else {
        return Ok(AgeBounds::none());
    };
    let today_s = today.to_string();
    let minus_27d = today
        .checked_sub(jiff::Span::new().days(27))
        .map_err(|_| app::PatientsError::new("VALIDATION_ERROR", "fecha de corte inválida"))?
        .to_string();
    let minus_28d = today
        .checked_sub(jiff::Span::new().days(28))
        .map_err(|_| app::PatientsError::new("VALIDATION_ERROR", "fecha de corte inválida"))?
        .to_string();

    Ok(match raw {
        "neonate" => AgeBounds {
            require_unknown: false,
            min_inclusive: Some(minus_27d),
            min_exclusive: None,
            max_inclusive: Some(today_s),
        },
        "infant" => AgeBounds {
            require_unknown: false,
            min_inclusive: None,
            min_exclusive: Some(year_cutoff(today, 1)),
            max_inclusive: Some(minus_28d),
        },
        "toddler" => AgeBounds {
            require_unknown: false,
            min_inclusive: None,
            min_exclusive: Some(year_cutoff(today, 2)),
            max_inclusive: Some(year_cutoff(today, 1)),
        },
        "preschool" => AgeBounds {
            require_unknown: false,
            min_inclusive: None,
            min_exclusive: Some(year_cutoff(today, 6)),
            max_inclusive: Some(year_cutoff(today, 2)),
        },
        "school" => AgeBounds {
            require_unknown: false,
            min_inclusive: None,
            min_exclusive: Some(year_cutoff(today, 12)),
            max_inclusive: Some(year_cutoff(today, 6)),
        },
        "adolescent" => AgeBounds {
            require_unknown: false,
            min_inclusive: None,
            min_exclusive: Some(year_cutoff(today, 18)),
            max_inclusive: Some(year_cutoff(today, 12)),
        },
        "adult" => AgeBounds {
            require_unknown: false,
            min_inclusive: None,
            min_exclusive: None,
            max_inclusive: Some(year_cutoff(today, 18)),
        },
        "unknown" => AgeBounds {
            require_unknown: true,
            min_inclusive: None,
            min_exclusive: None,
            max_inclusive: None,
        },
        _ => {
            return Err(app::PatientsError::new(
                "VALIDATION_ERROR",
                "etapa etaria inválida",
            ));
        }
    })
}

fn today_start_utc(today: Date, time_zone: &str) -> app::Result<String> {
    let tz = TimeZone::get(time_zone.trim()).map_err(|_| {
        app::PatientsError::new("VALIDATION_ERROR", "zona horaria inválida")
    })?;
    tz.to_ambiguous_zoned(today.at(0, 0, 0, 0))
        .compatible()
        .map(|zdt| zdt.timestamp().to_string())
        .map_err(|_| app::PatientsError::new("VALIDATION_ERROR", "zona horaria inválida"))
}

fn next_day_start_utc(today: Date, time_zone: &str) -> app::Result<String> {
    let tomorrow = today.tomorrow().map_err(|_| {
        app::PatientsError::new("VALIDATION_ERROR", "fecha de corte inválida")
    })?;
    today_start_utc(tomorrow, time_zone)
}

const DIRECTORY_CTES: &str = "
WITH
profile_ids AS (
    SELECT patient_id FROM patient_profile_view
    WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
    UNION
    SELECT patient_id FROM patient_local
    WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
      AND entity_type = 'patient_profile' AND patient_id IS NOT NULL
),
latest_profile_local AS (
    SELECT l.patient_id, l.operation_id, l.expected_version, l.draft,
           ROW_NUMBER() OVER (
               PARTITION BY l.patient_id
               ORDER BY l.expected_version DESC, l.operation_id DESC
           ) AS rn
    FROM patient_local l
    LEFT JOIN patient_profile_view a
      ON a.account_id = l.account_id AND a.user_id = l.user_id
     AND a.device_id = l.device_id AND a.patient_id = l.patient_id
    WHERE l.account_id = ?1 AND l.user_id = ?2 AND l.device_id = ?3
      AND l.entity_type = 'patient_profile'
      AND NOT EXISTS (
          SELECT 1 FROM sync_outbox o
          WHERE o.account_id = l.account_id AND o.user_id = l.user_id
            AND o.device_id = l.device_id AND o.operation_id = l.operation_id
            AND o.status = 'accepted'
            AND coalesce(o.last_error, '') NOT IN ('\"NOT_FOUND\"','\"RESULT_EXPIRED\"')
            AND json_extract(o.result, '$.entityVersion') IS NOT NULL
            AND CAST(json_extract(o.result, '$.entityVersion') AS INTEGER) >= l.expected_version + 1
            AND a.version IS NOT NULL
            AND a.version >= CAST(json_extract(o.result, '$.entityVersion') AS INTEGER)
      )
),
effective_profiles AS (
    SELECT
        ids.patient_id AS patient_id,
        a.version AS acc_version,
        a.full_name AS acc_full_name,
        a.birth_date AS acc_birth_date,
        a.phone_code AS acc_phone_code,
        a.phone AS acc_phone,
        a.home_address AS acc_home_address,
        a.medical_record_number AS acc_mrn,
        a.identification_basis AS acc_id_basis,
        a.completion_status AS acc_completion,
        a.status AS acc_status,
        lp.operation_id AS prov_op_id,
        lp.expected_version AS prov_expected_version,
        lp.draft AS prov_draft,
        CASE WHEN lp.operation_id IS NOT NULL THEN json_extract(lp.draft, '$.fullName') ELSE a.full_name END AS full_name,
        CASE WHEN lp.operation_id IS NOT NULL THEN json_extract(lp.draft, '$.birthDate') ELSE a.birth_date END AS birth_date,
        CASE WHEN lp.operation_id IS NOT NULL THEN json_extract(lp.draft, '$.phoneCode') ELSE a.phone_code END AS phone_code,
        CASE WHEN lp.operation_id IS NOT NULL THEN json_extract(lp.draft, '$.phone') ELSE a.phone END AS phone,
        CASE WHEN lp.operation_id IS NOT NULL THEN json_extract(lp.draft, '$.homeAddress') ELSE a.home_address END AS home_address,
        COALESCE(CASE WHEN lp.operation_id IS NOT NULL THEN json_extract(lp.draft, '$.medicalRecordNumber') END, a.medical_record_number) AS medical_record_number,
        CASE WHEN lp.operation_id IS NOT NULL THEN json_extract(lp.draft, '$.identificationBasis') ELSE a.identification_basis END AS identification_basis,
        CASE WHEN lp.operation_id IS NOT NULL THEN json_extract(lp.draft, '$.completionStatus') ELSE a.completion_status END AS completion_status,
        CASE WHEN lp.operation_id IS NOT NULL THEN json_extract(lp.draft, '$.status') ELSE a.status END AS status
    FROM profile_ids ids
    LEFT JOIN patient_profile_view a
      ON a.account_id = ?1 AND a.user_id = ?2 AND a.device_id = ?3 AND a.patient_id = ids.patient_id
    LEFT JOIN latest_profile_local lp
      ON lp.patient_id = ids.patient_id AND lp.rn = 1
),
effective_identifiers AS (
    SELECT patient_id, document_number
    FROM patient_identifier_view
    WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
    UNION ALL
    SELECT l.patient_id, json_extract(l.draft, '$.documentNumber') AS document_number
    FROM patient_local l
    LEFT JOIN patient_identifier_view a
      ON a.account_id = l.account_id AND a.user_id = l.user_id
     AND a.device_id = l.device_id AND a.identifier_id = l.identifier_id
    WHERE l.account_id = ?1 AND l.user_id = ?2 AND l.device_id = ?3
      AND l.entity_type = 'patient_identifier'
      AND json_extract(l.draft, '$.documentNumber') IS NOT NULL
      AND NOT EXISTS (
          SELECT 1 FROM sync_outbox o
          WHERE o.account_id = l.account_id AND o.user_id = l.user_id
            AND o.device_id = l.device_id AND o.operation_id = l.operation_id
            AND o.status = 'accepted'
            AND coalesce(o.last_error, '') NOT IN ('\"NOT_FOUND\"','\"RESULT_EXPIRED\"')
            AND json_extract(o.result, '$.entityVersion') IS NOT NULL
            AND CAST(json_extract(o.result, '$.entityVersion') AS INTEGER) >= l.expected_version + 1
            AND a.version IS NOT NULL
            AND a.version >= CAST(json_extract(o.result, '$.entityVersion') AS INTEGER)
      )
    UNION ALL
    SELECT l.patient_id, json_extract(j.value, '$.documentNumber') AS document_number
    FROM patient_local l
    LEFT JOIN patient_profile_view pacc
      ON pacc.account_id = l.account_id AND pacc.user_id = l.user_id
     AND pacc.device_id = l.device_id AND pacc.patient_id = l.patient_id
    JOIN json_each(l.payload, '$.identifiers') j
    WHERE l.account_id = ?1 AND l.user_id = ?2 AND l.device_id = ?3
      AND l.entity_type = 'patient_profile'
      AND l.action = 'RegisterPatient'
      AND json_extract(j.value, '$.documentNumber') IS NOT NULL
      AND NOT EXISTS (
          SELECT 1 FROM sync_outbox o
          WHERE o.account_id = l.account_id AND o.user_id = l.user_id
            AND o.device_id = l.device_id AND o.operation_id = l.operation_id
            AND o.status = 'accepted'
            AND coalesce(o.last_error, '') NOT IN ('\"NOT_FOUND\"','\"RESULT_EXPIRED\"')
            AND json_extract(o.result, '$.entityVersion') IS NOT NULL
            AND CAST(json_extract(o.result, '$.entityVersion') AS INTEGER) >= l.expected_version + 1
            AND pacc.version IS NOT NULL
            AND pacc.version >= CAST(json_extract(o.result, '$.entityVersion') AS INTEGER)
      )
),
contact_ids AS (
    SELECT contact_person_id FROM contact_person_view
    WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
    UNION
    SELECT contact_person_id FROM patient_local
    WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
      AND entity_type = 'contact_person' AND contact_person_id IS NOT NULL
),
latest_contact_local AS (
    SELECT l.contact_person_id, l.draft,
           ROW_NUMBER() OVER (
               PARTITION BY l.contact_person_id
               ORDER BY l.expected_version DESC, l.operation_id DESC
           ) AS rn
    FROM patient_local l
    LEFT JOIN contact_person_view a
      ON a.account_id = l.account_id AND a.user_id = l.user_id
     AND a.device_id = l.device_id AND a.contact_person_id = l.contact_person_id
    WHERE l.account_id = ?1 AND l.user_id = ?2 AND l.device_id = ?3
      AND l.entity_type = 'contact_person'
      AND NOT EXISTS (
          SELECT 1 FROM sync_outbox o
          WHERE o.account_id = l.account_id AND o.user_id = l.user_id
            AND o.device_id = l.device_id AND o.operation_id = l.operation_id
            AND o.status = 'accepted'
            AND coalesce(o.last_error, '') NOT IN ('\"NOT_FOUND\"','\"RESULT_EXPIRED\"')
            AND json_extract(o.result, '$.entityVersion') IS NOT NULL
            AND CAST(json_extract(o.result, '$.entityVersion') AS INTEGER) >= l.expected_version + 1
            AND a.version IS NOT NULL
            AND a.version >= CAST(json_extract(o.result, '$.entityVersion') AS INTEGER)
      )
),
effective_contacts AS (
    SELECT
        cid.contact_person_id,
        CASE WHEN lc.draft IS NOT NULL THEN json_extract(lc.draft, '$.fullName') ELSE a.full_name END AS full_name,
        CASE WHEN lc.draft IS NOT NULL THEN json_extract(lc.draft, '$.phoneCode') ELSE a.phone_code END AS phone_code,
        CASE WHEN lc.draft IS NOT NULL THEN json_extract(lc.draft, '$.phone') ELSE a.phone END AS phone,
        CASE WHEN lc.draft IS NOT NULL THEN json_extract(lc.draft, '$.status') ELSE a.status END AS status
    FROM contact_ids cid
    LEFT JOIN contact_person_view a
      ON a.account_id = ?1 AND a.user_id = ?2 AND a.device_id = ?3
     AND a.contact_person_id = cid.contact_person_id
    LEFT JOIN latest_contact_local lc
      ON lc.contact_person_id = cid.contact_person_id AND lc.rn = 1
),
rel_keys AS (
    SELECT patient_id, contact_person_id FROM patient_contact_view
    WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
    UNION
    SELECT patient_id, contact_person_id FROM patient_local
    WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
      AND entity_type = 'patient_contact'
      AND patient_id IS NOT NULL AND contact_person_id IS NOT NULL
),
latest_rel_local AS (
    SELECT l.patient_id, l.contact_person_id, l.draft,
           ROW_NUMBER() OVER (
               PARTITION BY l.patient_id, l.contact_person_id
               ORDER BY l.expected_version DESC, l.operation_id DESC
           ) AS rn
    FROM patient_local l
    LEFT JOIN patient_contact_view a
      ON a.account_id = l.account_id AND a.user_id = l.user_id
     AND a.device_id = l.device_id AND a.patient_id = l.patient_id
     AND a.contact_person_id = l.contact_person_id
    WHERE l.account_id = ?1 AND l.user_id = ?2 AND l.device_id = ?3
      AND l.entity_type = 'patient_contact'
      AND NOT EXISTS (
          SELECT 1 FROM sync_outbox o
          WHERE o.account_id = l.account_id AND o.user_id = l.user_id
            AND o.device_id = l.device_id AND o.operation_id = l.operation_id
            AND o.status = 'accepted'
            AND coalesce(o.last_error, '') NOT IN ('\"NOT_FOUND\"','\"RESULT_EXPIRED\"')
            AND json_extract(o.result, '$.entityVersion') IS NOT NULL
            AND CAST(json_extract(o.result, '$.entityVersion') AS INTEGER) >= l.expected_version + 1
            AND a.version IS NOT NULL
            AND a.version >= CAST(json_extract(o.result, '$.entityVersion') AS INTEGER)
      )
),
effective_responsible AS (
    SELECT
        rk.patient_id,
        rk.contact_person_id,
        ec.full_name,
        ec.phone_code,
        ec.phone,
        CASE WHEN lr.draft IS NOT NULL THEN json_extract(lr.draft, '$.relationshipKind') ELSE a.relationship_kind END AS relationship_kind,
        ROW_NUMBER() OVER (
            PARTITION BY rk.patient_id
            ORDER BY rk.contact_person_id ASC
        ) AS rn
    FROM rel_keys rk
    LEFT JOIN patient_contact_view a
      ON a.account_id = ?1 AND a.user_id = ?2 AND a.device_id = ?3
     AND a.patient_id = rk.patient_id AND a.contact_person_id = rk.contact_person_id
    LEFT JOIN latest_rel_local lr
      ON lr.patient_id = rk.patient_id AND lr.contact_person_id = rk.contact_person_id AND lr.rn = 1
    INNER JOIN effective_contacts ec
      ON ec.contact_person_id = rk.contact_person_id
    WHERE (CASE WHEN lr.draft IS NOT NULL THEN json_extract(lr.draft, '$.status') ELSE a.status END) = 'active'
      AND ec.status = 'active'
      AND (CASE WHEN lr.draft IS NOT NULL THEN COALESCE(json_extract(lr.draft, '$.isResponsibleContact'), 0) ELSE a.is_responsible_contact END) = 1
      AND unixepoch(CASE WHEN lr.draft IS NOT NULL THEN json_extract(lr.draft, '$.validFrom') ELSE a.valid_from END, 'subsec') < unixepoch(?14, 'subsec')
      AND (
          (CASE WHEN lr.draft IS NOT NULL THEN json_extract(lr.draft, '$.validUntil') ELSE a.valid_until END) IS NULL
          OR unixepoch(CASE WHEN lr.draft IS NOT NULL THEN json_extract(lr.draft, '$.validUntil') ELSE a.valid_until END, 'subsec') > unixepoch(?4, 'subsec')
      )
),
appt_ids AS (
    SELECT appointment_id FROM appointment_view
    WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
    UNION
    SELECT appointment_id FROM appointment_local
    WHERE account_id = ?1 AND user_id = ?2 AND device_id = ?3
),
latest_appt_local AS (
    SELECT l.appointment_id, l.draft,
           ROW_NUMBER() OVER (
               PARTITION BY l.appointment_id
               ORDER BY l.expected_version DESC, l.operation_id DESC
           ) AS rn
    FROM appointment_local l
    LEFT JOIN appointment_view a
      ON a.account_id = l.account_id AND a.user_id = l.user_id
     AND a.device_id = l.device_id AND a.appointment_id = l.appointment_id
    WHERE l.account_id = ?1 AND l.user_id = ?2 AND l.device_id = ?3
      AND NOT EXISTS (
          SELECT 1 FROM sync_outbox o
          WHERE o.account_id = l.account_id AND o.user_id = l.user_id
            AND o.device_id = l.device_id AND o.operation_id = l.operation_id
            AND o.status = 'accepted'
            AND coalesce(o.last_error, '') NOT IN ('\"NOT_FOUND\"','\"RESULT_EXPIRED\"')
            AND json_extract(o.result, '$.entityVersion') IS NOT NULL
            AND CAST(json_extract(o.result, '$.entityVersion') AS INTEGER) >= l.expected_version + 1
            AND a.version IS NOT NULL
            AND a.version >= CAST(json_extract(o.result, '$.entityVersion') AS INTEGER)
            AND COALESCE((
                SELECT MAX(h.version) FROM appointment_history_view h
                WHERE h.account_id = l.account_id AND h.user_id = l.user_id
                  AND h.device_id = l.device_id AND h.appointment_id = l.appointment_id
            ), 0) >= CAST(json_extract(o.result, '$.entityVersion') AS INTEGER)
      )
),
effective_appointments AS (
    SELECT
        ai.appointment_id,
        CASE WHEN la.draft IS NOT NULL THEN json_extract(la.draft, '$.patientId') ELSE a.patient_id END AS patient_id,
        CASE WHEN la.draft IS NOT NULL THEN json_extract(la.draft, '$.startsAt') ELSE a.starts_at END AS starts_at,
        CASE WHEN la.draft IS NOT NULL THEN json_extract(la.draft, '$.endsAt') ELSE a.ends_at END AS ends_at,
        CASE WHEN la.draft IS NOT NULL THEN json_extract(la.draft, '$.status') ELSE a.status END AS status,
        CASE WHEN la.draft IS NOT NULL THEN json_extract(la.draft, '$.serviceName') ELSE a.service_name_snapshot END AS service_name,
        CASE WHEN la.draft IS NOT NULL THEN json_extract(la.draft, '$.professionalName') ELSE a.professional_name_snapshot END AS professional_name,
        CASE WHEN la.draft IS NOT NULL THEN COALESCE(json_extract(la.draft, '$.arrivalStatus'), 'not_arrived') ELSE a.arrival_status END AS arrival_status,
        CASE WHEN la.draft IS NOT NULL THEN json_extract(la.draft, '$.timeZone') ELSE a.time_zone_snapshot END AS time_zone
    FROM appt_ids ai
    LEFT JOIN appointment_view a
      ON a.account_id = ?1 AND a.user_id = ?2 AND a.device_id = ?3 AND a.appointment_id = ai.appointment_id
    LEFT JOIN latest_appt_local la
      ON la.appointment_id = ai.appointment_id AND la.rn = 1
),
next_upcoming AS (
    SELECT
        patient_id, appointment_id, starts_at, ends_at, status,
        service_name, professional_name, arrival_status, time_zone,
        ROW_NUMBER() OVER (
            PARTITION BY patient_id
            ORDER BY unixepoch(starts_at) ASC, appointment_id ASC
        ) AS rn
    FROM effective_appointments
    WHERE status NOT IN ('cancelled', 'completed', 'no_show')
      AND unixepoch(starts_at) >= unixepoch(?4)
),
latest_completed AS (
    SELECT
        patient_id, appointment_id, starts_at, ends_at, status,
        service_name, professional_name, arrival_status, time_zone,
        ROW_NUMBER() OVER (
            PARTITION BY patient_id
            ORDER BY unixepoch(starts_at) DESC, appointment_id DESC
        ) AS rn
    FROM effective_appointments
    WHERE status = 'completed'
),
filtered AS (
    SELECT
        p.patient_id, p.acc_version,
        p.acc_full_name, p.acc_birth_date, p.acc_phone_code, p.acc_phone,
        p.acc_home_address, p.acc_mrn, p.acc_id_basis, p.acc_completion, p.acc_status,
        p.prov_op_id, p.prov_expected_version, p.prov_draft,
        er.contact_person_id AS resp_id,
        er.full_name AS resp_name,
        er.relationship_kind AS resp_kind,
        er.phone_code AS resp_phone_code,
        er.phone AS resp_phone,
        nu.appointment_id AS nu_id,
        nu.starts_at AS nu_starts_at,
        nu.ends_at AS nu_ends_at,
        nu.status AS nu_status,
        nu.service_name AS nu_service_name,
        nu.professional_name AS nu_professional_name,
        nu.arrival_status AS nu_arrival_status,
        nu.time_zone AS nu_time_zone,
        lc.appointment_id AS lc_id,
        lc.starts_at AS lc_starts_at,
        lc.ends_at AS lc_ends_at,
        lc.status AS lc_status,
        lc.service_name AS lc_service_name,
        lc.professional_name AS lc_professional_name,
        lc.arrival_status AS lc_arrival_status,
        lc.time_zone AS lc_time_zone
    FROM effective_profiles p
    LEFT JOIN effective_responsible er ON er.patient_id = p.patient_id AND er.rn = 1
    LEFT JOIN next_upcoming nu ON nu.patient_id = p.patient_id AND nu.rn = 1
    LEFT JOIN latest_completed lc ON lc.patient_id = p.patient_id AND lc.rn = 1
    WHERE (?5 IS NULL OR p.status = ?5)
      AND (?6 IS NULL OR p.completion_status = ?6)
      AND (?7 = 0 OR nu.appointment_id IS NOT NULL)
      AND (
          ?8 = ''
          OR instr(ng_fold(coalesce(p.full_name, '')), ?8) > 0
          OR instr(ng_fold(coalesce(p.phone_code, '')), ?8) > 0
          OR instr(ng_fold(coalesce(p.phone, '')), ?8) > 0
          OR instr(ng_fold(coalesce(p.medical_record_number, '')), ?8) > 0
          OR EXISTS (
              SELECT 1 FROM effective_identifiers ei
              WHERE ei.patient_id = p.patient_id
                AND instr(ng_fold(ei.document_number), ?8) > 0
          )
      )
      AND (
          (?9 = 0 AND ?10 IS NULL AND ?11 IS NULL AND ?12 IS NULL)
          OR (
              ?9 = 1 AND (
                  p.birth_date IS NULL
                  OR p.birth_date = ''
                  OR length(p.birth_date) != 10
                  OR p.birth_date NOT GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
                  OR date(p.birth_date) IS NOT p.birth_date
                  OR p.birth_date > ?13
              )
          )
          OR (
              ?9 = 0
              AND p.birth_date IS NOT NULL
              AND length(p.birth_date) = 10
              AND p.birth_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
              AND date(p.birth_date) = p.birth_date
              AND p.birth_date <= ?13
              AND (?10 IS NULL OR p.birth_date >= ?10)
              AND (?11 IS NULL OR p.birth_date > ?11)
              AND (?12 IS NULL OR p.birth_date <= ?12)
          )
      )
)
";

const DIRECTORY_SELECT: &str = "
SELECT
    patient_id, acc_version,
    acc_full_name, acc_birth_date, acc_phone_code, acc_phone,
    acc_home_address, acc_mrn, acc_id_basis, acc_completion, acc_status,
    prov_op_id, prov_expected_version, prov_draft,
    resp_id, resp_name, resp_kind, resp_phone_code, resp_phone,
    nu_id, nu_starts_at, nu_ends_at, nu_status, nu_service_name, nu_professional_name, nu_arrival_status, nu_time_zone,
    lc_id, lc_starts_at, lc_ends_at, lc_status, lc_service_name, lc_professional_name, lc_arrival_status, lc_time_zone,
    COUNT(*) OVER() AS total_count
FROM filtered
ORDER BY patient_id
LIMIT ?15 OFFSET ?16
";

fn batch_provisional_operations(
    c: &Connection,
    s: &OperationContext,
    patient_ids: &[String],
) -> app::Result<std::collections::HashMap<String, Vec<app::OperationView>>> {
    let mut map: std::collections::HashMap<String, Vec<app::OperationView>> =
        std::collections::HashMap::new();
    if patient_ids.is_empty() {
        return Ok(map);
    }
    let placeholders = std::iter::repeat_n("?", patient_ids.len())
        .collect::<Vec<_>>()
        .join(",");
    let sql = format!(
        "SELECT l.patient_id, l.operation_id, l.depends_on, o.status, o.last_error, o.result
         FROM patient_local l
         LEFT JOIN sync_outbox o
           ON o.account_id = l.account_id AND o.user_id = l.user_id
          AND o.device_id = l.device_id AND o.operation_id = l.operation_id
          AND (o.permission_epoch = ? OR o.status = 'accepted')
         WHERE l.account_id = ? AND l.user_id = ? AND l.device_id = ?
           AND l.entity_type = 'patient_profile'
           AND l.patient_id IN ({placeholders})
         ORDER BY l.expected_version, l.operation_id"
    );
    let mut values: Vec<rusqlite::types::Value> = vec![
        s.permission_epoch.into(),
        s.account_id.as_str().to_owned().into(),
        s.user_id.as_str().to_owned().into(),
        s.device_id.as_str().to_owned().into(),
    ];
    for pid in patient_ids {
        values.push(pid.clone().into());
    }
    let mut stmt = c.prepare(&sql).map_err(storage_error)?;
    let rows = stmt
        .query_map(rusqlite::params_from_iter(values), |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, Option<String>>(4)?,
                r.get::<_, Option<String>>(5)?,
            ))
        })
        .map_err(storage_error)?;
    for row in rows {
        let (pid, op_id, depends_raw, o_status, o_last_error, o_result) =
            row.map_err(storage_error)?;
        let depends_on = serde_json::from_str(&depends_raw)
            .map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?;
        let is_review = matches!(
            o_last_error.as_deref(),
            Some("\"NOT_FOUND\"" | "\"RESULT_EXPIRED\"")
        );
        let status = match o_status.as_deref() {
            Some(_) if is_review => "review_required".to_owned(),
            Some(st) => st.to_owned(),
            None => "review_required".to_owned(),
        };
        let error = o_result
            .as_deref()
            .and_then(|raw| serde_json::from_str::<Value>(raw).ok())
            .and_then(|v| v.get("error").and_then(|e| e.get("code")).and_then(Value::as_str).map(str::to_owned));
        map.entry(pid).or_default().push(app::OperationView {
            operation_id: op_id,
            depends_on,
            status,
            error,
        });
    }
    Ok(map)
}

pub(super) fn query_directory(
    c: &Connection,
    s: &OperationContext,
    filter: &app::PatientDirectoryFilter,
) -> app::Result<app::PatientDirectoryPage> {
    if filter.shows == 0 || filter.shows > 100 {
        return Err(app::PatientsError::new(
            "VALIDATION_ERROR",
            "shows debe estar entre 1 y 100",
        ));
    }
    let today = Date::from_str(filter.today_civil.trim()).map_err(|_| {
        app::PatientsError::new("VALIDATION_ERROR", "todayCivil debe ser YYYY-MM-DD")
    })?;
    let bounds = age_bounds(filter.age_stage.as_deref(), today)?;
    let start_utc = today_start_utc(today, &filter.time_zone)?;
    let next_start_utc = next_day_start_utc(today, &filter.time_zone)?;
    let q_folded = crate::platform::sqlite::fold_search_text(filter.q.as_deref().unwrap_or("").trim());
    let offset = filter
        .page
        .checked_sub(1)
        .and_then(|p| p.checked_mul(filter.shows))
        .ok_or_else(|| app::PatientsError::new("VALIDATION_ERROR", "página inválida"))?;
    let shows_i64 = i64::try_from(filter.shows)
        .map_err(|_| app::PatientsError::new("VALIDATION_ERROR", "shows inválido"))?;
    let offset_i64 = i64::try_from(offset)
        .map_err(|_| app::PatientsError::new("VALIDATION_ERROR", "página inválida"))?;
    let status_param = filter.status.map(|v| v.as_str());
    let completion_param = filter.completion_status.map(|v| v.as_str());
    let today_s = today.to_string();

    let page_sql = format!("{DIRECTORY_CTES}{DIRECTORY_SELECT}");
    let mut stmt = c.prepare(&page_sql).map_err(storage_error)?;
    let mut rows = stmt
        .query(params![
            s.account_id.as_str(),
            s.user_id.as_str(),
            s.device_id.as_str(),
            start_utc,
            status_param,
            completion_param,
            if filter.upcoming_only { 1i64 } else { 0i64 },
            q_folded,
            if bounds.require_unknown { 1i64 } else { 0i64 },
            bounds.min_inclusive,
            bounds.min_exclusive,
            bounds.max_inclusive,
            today_s,
            next_start_utc,
            shows_i64,
            offset_i64,
        ])
        .map_err(storage_error)?;

    let mut total: usize = 0;
    let mut items = Vec::new();
    while let Some(r) = rows.next().map_err(storage_error)? {
        let patient_id: String = r.get(0).map_err(storage_error)?;
        let acc_version: Option<i64> = r.get(1).map_err(storage_error)?;
        let accepted = match acc_version {
            Some(version) => Some(app::Accepted {
                version,
                state: app::ProfileState {
                    patient_id: patient_id.clone(),
                    full_name: r.get(2).map_err(storage_error)?,
                    birth_date: r.get(3).map_err(storage_error)?,
                    phone_code: r.get(4).map_err(storage_error)?,
                    phone: r.get(5).map_err(storage_error)?,
                    home_address: r.get(6).map_err(storage_error)?,
                    medical_record_number: r.get(7).map_err(storage_error)?,
                    identification_basis: r.get(8).map_err(storage_error)?,
                    completion_status: r.get(9).map_err(storage_error)?,
                    status: r.get(10).map_err(storage_error)?,
                },
            }),
            None => None,
        };
        let prov_op_id: Option<String> = r.get(11).map_err(storage_error)?;
        let prov_expected_version: Option<i64> = r.get(12).map_err(storage_error)?;
        let prov_draft: Option<String> = r.get(13).map_err(storage_error)?;
        let provisional = match (prov_op_id, prov_expected_version, prov_draft) {
            (Some(operation_id), Some(expected_version), Some(draft_json)) => {
                let mut state: app::ProfileState = serde_json::from_str(&draft_json)
                    .map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?;
                if state.medical_record_number.is_none()
                    && let Some(mrn) = accepted
                        .as_ref()
                        .and_then(|a| a.state.medical_record_number.clone())
                {
                    state.medical_record_number = Some(mrn);
                }
                Some(app::Provisional {
                    state,
                    operation_id,
                    expected_version,
                })
            }
            _ => None,
        };
        let resp_id: Option<String> = r.get(14).map_err(storage_error)?;
        let responsible = match resp_id {
            Some(contact_person_id) => Some(app::DirectoryResponsibleSummary {
                contact_person_id,
                full_name: r.get(15).map_err(storage_error)?,
                relationship_kind: r.get(16).map_err(storage_error)?,
                phone_code: r.get(17).map_err(storage_error)?,
                phone: r.get(18).map_err(storage_error)?,
            }),
            None => None,
        };
        let nu_id: Option<String> = r.get(19).map_err(storage_error)?;
        let next_upcoming = match nu_id {
            Some(appointment_id) => Some(app::DirectoryAppointmentSummary {
                appointment_id,
                starts_at: r.get(20).map_err(storage_error)?,
                ends_at: r.get(21).map_err(storage_error)?,
                status: r.get(22).map_err(storage_error)?,
                service_name: r.get(23).map_err(storage_error)?,
                professional_name: r.get(24).map_err(storage_error)?,
                arrival_status: r.get(25).map_err(storage_error)?,
                time_zone: r.get(26).map_err(storage_error)?,
            }),
            None => None,
        };
        let lc_id: Option<String> = r.get(27).map_err(storage_error)?;
        let latest_completed = match lc_id {
            Some(appointment_id) => Some(app::DirectoryAppointmentSummary {
                appointment_id,
                starts_at: r.get(28).map_err(storage_error)?,
                ends_at: r.get(29).map_err(storage_error)?,
                status: r.get(30).map_err(storage_error)?,
                service_name: r.get(31).map_err(storage_error)?,
                professional_name: r.get(32).map_err(storage_error)?,
                arrival_status: r.get(33).map_err(storage_error)?,
                time_zone: r.get(34).map_err(storage_error)?,
            }),
            None => None,
        };
        total = r.get::<_, i64>(35).map_err(storage_error)? as usize;

        items.push(app::PatientDirectoryItem {
            row: app::EntityRow {
                accepted,
                provisional,
                operations: Vec::new(),
            },
            responsible,
            next_upcoming,
            latest_completed,
        });
    }

    let page_patient_ids: Vec<String> = items
        .iter()
        .filter_map(|item| {
            item.row
                .provisional
                .as_ref()
                .map(|p| p.state.patient_id.clone())
                .or_else(|| item.row.accepted.as_ref().map(|a| a.state.patient_id.clone()))
        })
        .collect();
    if !page_patient_ids.is_empty() {
        let mut ops_by_patient = batch_provisional_operations(c, s, &page_patient_ids)?;
        for item in &mut items {
            let pid = item
                .row
                .provisional
                .as_ref()
                .map(|p| p.state.patient_id.as_str())
                .or_else(|| item.row.accepted.as_ref().map(|a| a.state.patient_id.as_str()));
            if let Some(id) = pid
                && let Some(ops) = ops_by_patient.remove(id)
            {
                item.row.operations = ops;
            }
        }
    }

    // If the caller requested a page beyond the end while matching rows exist,
    // fetch the exact total count using the shared CTE constant.
    if items.is_empty() && offset > 0 {
        let count_sql = format!("{DIRECTORY_CTES}\nSELECT COUNT(*) FROM filtered");
        total = c
            .query_row(
                &count_sql,
                params![
                    s.account_id.as_str(),
                    s.user_id.as_str(),
                    s.device_id.as_str(),
                    start_utc,
                    status_param,
                    completion_param,
                    if filter.upcoming_only { 1i64 } else { 0i64 },
                    q_folded,
                    if bounds.require_unknown { 1i64 } else { 0i64 },
                    bounds.min_inclusive,
                    bounds.min_exclusive,
                    bounds.max_inclusive,
                    today_s,
                    next_start_utc,
                ],
                |r| r.get::<_, i64>(0),
            )
            .map_err(storage_error)? as usize;
    }

    Ok(app::PatientDirectoryPage { items, total })
}

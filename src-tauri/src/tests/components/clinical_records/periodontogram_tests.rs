use super::test_support::{Database, access};
use crate::components::clinical_records::{
    application::{ClinicalRecords, EditBase},
    periodontogram::{
        DentalPeriodontalChart, NewDentalPeriodontalChart, PeriodontalSiteCode, compute_nic_mm,
    },
};
use crate::components::identity::domain::{AccountAccess, ClinicalLevel};
use crate::components::sync::remote::{
    ChangeGroup, ChangeKind, EntityType, SyncChange, apply_groups,
};
use crate::shared_kernel::{SystemClock, UuidV7Generator, id::OperationId};
use rusqlite::params;
use serde_json::{Value, json};

fn with_records<T>(
    access: &AccountAccess,
    db: &Database,
    work: impl FnOnce(&mut ClinicalRecords<'_>) -> T,
) -> T {
    let mut connection = db.open();
    let mut records = ClinicalRecords {
        connection: &mut connection,
        access,
    };
    work(&mut records)
}

fn local_id(db: &Database, entity_type: &str) -> String {
    db.open()
        .query_row(
            "SELECT entity_id FROM clinical_local WHERE entity_type=?1 ORDER BY created_at DESC LIMIT 1",
            [entity_type],
            |row| row.get(0),
        )
        .unwrap()
}

fn provisional_base(db: &Database, entity_id: &str) -> EditBase {
    let operation_id: String = db
        .open()
        .query_row(
            "SELECT operation_id FROM clinical_local WHERE entity_type='dental_periodontal_chart' AND entity_id=?1 ORDER BY created_at DESC LIMIT 1",
            params![entity_id],
            |row| row.get(0),
        )
        .unwrap();
    EditBase::LocalOperation(OperationId::try_from(operation_id).unwrap())
}

fn six_sites(probing: i64, margin: i64, bop_first: bool) -> Value {
    json!([
        {"siteCode": "MB", "probingDepthMm": probing, "gingivalMarginMm": margin, "bleedingOnProbing": bop_first, "suppuration": false, "plaque": true},
        {"siteCode": "B",  "probingDepthMm": 2, "gingivalMarginMm": 0, "bleedingOnProbing": false, "suppuration": false, "plaque": false},
        {"siteCode": "DB", "probingDepthMm": 3, "gingivalMarginMm": 1, "bleedingOnProbing": false, "suppuration": false, "plaque": false},
        {"siteCode": "ML", "probingDepthMm": 2, "gingivalMarginMm": 0, "bleedingOnProbing": false, "suppuration": false, "plaque": false},
        {"siteCode": "L",  "probingDepthMm": 2, "gingivalMarginMm": 0, "bleedingOnProbing": false, "suppuration": false, "plaque": false},
        {"siteCode": "DL", "probingDepthMm": 2, "gingivalMarginMm": 0, "bleedingOnProbing": false, "suppuration": false, "plaque": false},
    ])
}

#[test]
fn nic_oracle_handles_negative_coronal_overgrowth_and_bop_summary() {
    assert_eq!(compute_nic_mm(4, 2), 6);
    assert_eq!(compute_nic_mm(4, -2), 2);
    assert_eq!(compute_nic_mm(2, -3), -1);

    let db = Database::new();
    let acc = access();
    let patient = "019a1234-0000-7000-8000-000000000010";

    let input = serde_json::from_value::<NewDentalPeriodontalChart>(json!({
        "patientId": patient,
        "encounterId": null,
        "chartedAt": "2026-12-14T10:00:00Z",
        "notes": "Evaluación periodontal inicial",
        "capturedAtLocal": "2026-12-14T10:00:00-04:00",
        "teeth": [
            {
                "toothFdi": 16,
                "isMissing": false,
                "isImplant": false,
                "mobilityGrade": 1,
                "furcationGrade": 1,
                "sites": six_sites(4, -2, true)
            },
            {
                "toothFdi": 18,
                "isMissing": true,
                "isImplant": false,
                "sites": []
            }
        ]
    }))
    .unwrap();

    with_records(&acc, &db, |records| {
        records
            .record_dental_periodontal_chart(input, &UuidV7Generator, &SystemClock)
            .unwrap();
    });
    let chart_id = local_id(&db, "dental_periodontal_chart");

    let view = with_records(&acc, &db, |records| {
        records.dental_periodontal_chart_view(&chart_id).unwrap()
    });
    let chart: DentalPeriodontalChart =
        serde_json::from_value(view.visible().unwrap().clone()).unwrap();

    assert_eq!(chart.summary.charted_teeth_count, 2);
    assert_eq!(chart.summary.missing_teeth_count, 1);
    assert_eq!(chart.summary.total_sites, 6);
    assert_eq!(chart.summary.bop_sites_count, 1);
    // 1 / 6 = 16.6666... -> 16.67
    assert_eq!(chart.summary.bop_percent, "16.67");
    assert_eq!(chart.summary.pockets_ge_4mm_count, 1);
    // NIC on MB: 4 + (-2) = 2; DB: 3 + 1 = 4 -> max NIC = 4
    let tooth_16 = chart.teeth.iter().find(|t| t.tooth_fdi == 16).unwrap();
    let mb = tooth_16
        .sites
        .iter()
        .find(|s| s.site_code == PeriodontalSiteCode::Mb)
        .unwrap();
    assert_eq!(mb.nic_mm, 2);
    assert!(mb.is_active_pocket);
    assert_eq!(chart.summary.max_nic_mm, Some(4));
}

#[test]
fn rejects_incomplete_sites_and_missing_tooth_with_sites() {
    let db = Database::new();
    let acc = access();
    let patient = "019a1234-0000-7000-8000-000000000010";

    // Present tooth with only 1 site -> rejected.
    let incomplete = serde_json::from_value::<NewDentalPeriodontalChart>(json!({
        "patientId": patient,
        "encounterId": null,
        "chartedAt": "2026-12-14T10:00:00Z",
        "notes": null,
        "capturedAtLocal": null,
        "teeth": [{
            "toothFdi": 11,
            "isMissing": false,
            "sites": [{"siteCode": "MB", "probingDepthMm": 2, "gingivalMarginMm": 0}]
        }]
    }))
    .unwrap();
    let err = with_records(&acc, &db, |records| {
        records
            .record_dental_periodontal_chart(incomplete, &UuidV7Generator, &SystemClock)
            .unwrap_err()
    });
    assert_eq!(err.code, "VALIDATION_ERROR");

    // Missing tooth with implant=true -> rejected.
    let bad_missing = serde_json::from_value::<NewDentalPeriodontalChart>(json!({
        "patientId": patient,
        "encounterId": null,
        "chartedAt": "2026-12-14T10:00:00Z",
        "notes": null,
        "capturedAtLocal": null,
        "teeth": [{
            "toothFdi": 18,
            "isMissing": true,
            "isImplant": true,
            "sites": []
        }]
    }))
    .unwrap();
    let err2 = with_records(&acc, &db, |records| {
        records
            .record_dental_periodontal_chart(bad_missing, &UuidV7Generator, &SystemClock)
            .unwrap_err()
    });
    assert_eq!(err2.code, "VALIDATION_ERROR");
}

#[test]
fn longitudinal_comparison_and_sync_projection_work_offline() {
    let db = Database::new();
    let acc = access();
    let patient = "019a1234-0000-7000-8000-000000000010";

    let c1_input = serde_json::from_value::<NewDentalPeriodontalChart>(json!({
        "patientId": patient,
        "encounterId": null,
        "chartedAt": "2026-11-01T09:00:00Z",
        "notes": "Baseline",
        "capturedAtLocal": null,
        "teeth": [{"toothFdi": 11, "isMissing": false, "sites": six_sites(5, 1, true)}]
    }))
    .unwrap();
    with_records(&acc, &db, |records| {
        records
            .record_dental_periodontal_chart(c1_input, &UuidV7Generator, &SystemClock)
            .unwrap();
    });
    let c1_id = local_id(&db, "dental_periodontal_chart");

    let c2_input = serde_json::from_value::<NewDentalPeriodontalChart>(json!({
        "patientId": patient,
        "encounterId": null,
        "chartedAt": "2026-12-14T09:00:00Z",
        "notes": "Reevaluación",
        "capturedAtLocal": null,
        "teeth": [{"toothFdi": 11, "isMissing": false, "sites": six_sites(3, 0, false)}]
    }))
    .unwrap();
    with_records(&acc, &db, |records| {
        records
            .record_dental_periodontal_chart(c2_input, &UuidV7Generator, &SystemClock)
            .unwrap();
    });
    let c2_id = local_id(&db, "dental_periodontal_chart");

    let cmp = with_records(&acc, &db, |records| {
        records
            .compare_dental_periodontal_charts(patient, &c1_id, &c2_id)
            .unwrap()
    });
    assert_eq!(cmp.bop_percent_delta, "-16.67");
    assert_eq!(cmp.pockets_ge_4mm_delta, -1);
    assert_eq!(cmp.teeth[0].site_deltas[0].probing_depth_delta_mm, -2);
    assert_eq!(cmp.teeth[0].site_deltas[0].nic_delta_mm, -3);

    // Update & invalidate c1 locally.
    let base1 = provisional_base(&db, &c1_id);
    with_records(&acc, &db, |records| {
        records
            .update_dental_periodontal_chart(
                &c1_id,
                base1,
                json!({"notes": "Baseline corregido"}),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
    });
    let base2 = provisional_base(&db, &c1_id);
    with_records(&acc, &db, |records| {
        records
            .invalidate_dental_periodontal_chart(
                &c1_id,
                base2,
                Some("Sesión duplicada".into()),
                &UuidV7Generator,
                &SystemClock,
            )
            .unwrap()
    });

    // Comparing with an invalidated chart is rejected.
    let cmp_err = with_records(&acc, &db, |records| {
        records
            .compare_dental_periodontal_charts(patient, &c1_id, &c2_id)
            .unwrap_err()
    });
    assert_eq!(cmp_err.code, "VALIDATION_ERROR");

    // Remote sync projection inserts into clinical_dental_periodontal_chart_view.
    let remote_id = "019a1234-0000-7000-8000-0000000000aa";
    let scope = acc.context.clone();
    let mut conn = db.open();
    apply_groups(
        &mut conn,
        &scope,
        &[ChangeGroup {
            group_id: OperationId::try_from("019a1234-0000-7000-8000-0000000000ab".to_owned()).unwrap(),
            operation_id: OperationId::try_from("019a1234-0000-7000-8000-0000000000ac".to_owned()).unwrap(),
            accepted_at: "2026-12-14T10:05:00Z".into(),
            changes: vec![SyncChange {
                entity_type: EntityType::DentalPeriodontalChart,
                entity_key: json!(remote_id),
                entity_version: 1,
                change_kind: ChangeKind::Upsert,
                state: json!({
                    "chartId": remote_id,
                    "patientId": patient,
                    "encounterId": null,
                    "chartedAt": "2026-12-14T10:00:00Z",
                    "notes": null,
                    "capturedAtLocal": null,
                    "teeth": [{
                        "toothFdi": 11,
                        "isMissing": false,
                        "isImplant": false,
                        "mobilityGrade": null,
                        "furcationGrade": null,
                        "note": null,
                        "sites": [
                            {"siteCode": "MB", "probingDepthMm": 2, "gingivalMarginMm": 0, "bleedingOnProbing": false, "suppuration": false, "plaque": false, "nicMm": 2, "isActivePocket": false},
                            {"siteCode": "B",  "probingDepthMm": 2, "gingivalMarginMm": 0, "bleedingOnProbing": false, "suppuration": false, "plaque": false, "nicMm": 2, "isActivePocket": false},
                            {"siteCode": "DB", "probingDepthMm": 2, "gingivalMarginMm": 0, "bleedingOnProbing": false, "suppuration": false, "plaque": false, "nicMm": 2, "isActivePocket": false},
                            {"siteCode": "ML", "probingDepthMm": 2, "gingivalMarginMm": 0, "bleedingOnProbing": false, "suppuration": false, "plaque": false, "nicMm": 2, "isActivePocket": false},
                            {"siteCode": "L",  "probingDepthMm": 2, "gingivalMarginMm": 0, "bleedingOnProbing": false, "suppuration": false, "plaque": false, "nicMm": 2, "isActivePocket": false},
                            {"siteCode": "DL", "probingDepthMm": 2, "gingivalMarginMm": 0, "bleedingOnProbing": false, "suppuration": false, "plaque": false, "nicMm": 2, "isActivePocket": false}
                        ]
                    }],
                    "summary": {
                        "chartedTeethCount": 1,
                        "missingTeethCount": 0,
                        "totalSites": 6,
                        "bopSitesCount": 0,
                        "bopPercent": "0.00",
                        "suppurationSitesCount": 0,
                        "plaqueSitesCount": 0,
                        "pocketsGe4MmCount": 0,
                        "maxProbingDepthMm": 2,
                        "meanProbingDepthMm": "2.00",
                        "maxNicMm": 2,
                        "meanNicMm": "2.00"
                    },
                    "recordStatus": "valid",
                    "correctionReason": null,
                    "createdAt": "2026-12-14T10:05:00Z",
                    "updatedAt": "2026-12-14T10:05:00Z",
                    "version": 1
                }),
            }],
        }],
        &crate::components::clinical_records::adapters::projector::ClinicalProjector,
    )
    .unwrap();

    let records = ClinicalRecords {
        connection: &mut conn,
        access: &acc,
    };
    assert!(
        records
            .dental_periodontal_chart_view(remote_id)
            .unwrap()
            .visible()
            .is_some()
    );

    // Permission check: none denies read & write.
    let mut denied = acc.clone();
    denied
        .clinical_permissions
        .as_mut()
        .unwrap()
        .specialty_templates = ClinicalLevel::None;
    assert_eq!(
        with_records(&denied, &db, |r| r
            .list_dental_periodontal_charts(patient, None)
            .unwrap_err())
        .code,
        "PERMISSION_DENIED"
    );
}

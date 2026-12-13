use crate::components::clinical_records::domain::*;
use chrono::NaiveDate;
use serde_json::json;

#[test]
fn partial_dates_keep_precision_and_reject_invented_components() {
    for (value, precision) in [
        ("2026", DatePrecision::Year),
        ("2026-02", DatePrecision::Month),
        ("2024-02-29", DatePrecision::Day),
    ] {
        let date = ClinicalDate::parse(value).unwrap();
        assert_eq!(date.as_str(), value);
        assert_eq!(date.precision(), precision);
    }
    for value in ["2026-2", "2026-02-30", "2026-00", "2026-01-01T00:00:00Z"] {
        assert!(ClinicalDate::parse(value).is_err(), "{value}");
    }
}

#[test]
fn statuses_validity_and_review_states_remain_distinct() {
    assert_ne!(
        ConditionVerificationStatus::Refuted,
        ConditionVerificationStatus::EnteredInError
    );
    assert_ne!(
        AllergyVerificationStatus::Refuted,
        AllergyVerificationStatus::EnteredInError
    );
    assert_ne!(InformationStatus::NoneKnown, InformationStatus::NotRecorded);
    assert_eq!(
        serde_json::to_value(RecordStatus::EnteredInError).unwrap(),
        json!("entered-in-error")
    );
}

#[test]
fn age_uses_fact_date_and_measurement_units_and_ranges_are_fixed() {
    assert_eq!(
        age_on(
            Some("2000-02-29"),
            NaiveDate::from_ymd_opt(2026, 2, 28).unwrap()
        )
        .unwrap(),
        Some(25)
    );
    assert_eq!(
        age_on(
            Some("2000-02-29"),
            NaiveDate::from_ymd_opt(2026, 3, 1).unwrap()
        )
        .unwrap(),
        Some(26)
    );
    assert_eq!(
        age_on(None, NaiveDate::from_ymd_opt(2026, 3, 1).unwrap()).unwrap(),
        None
    );
    assert!(validate_measurement(MeasurementKind::Weight, Some(70.0), None, None, "kg").is_ok());
    assert!(
        validate_measurement(
            MeasurementKind::BloodPressure,
            None,
            Some(120.0),
            None,
            "mm[Hg]"
        )
        .is_ok()
    );
    assert!(
        validate_measurement(MeasurementKind::BloodPressure, None, None, None, "mm[Hg]").is_err()
    );
    assert!(validate_measurement(MeasurementKind::Weight, Some(70.0), None, None, "g").is_err());
    assert!(
        validate_measurement(
            MeasurementKind::Temperature,
            Some(f64::NAN),
            None,
            None,
            "Cel"
        )
        .is_err()
    );
    assert!(validate_measurement(MeasurementKind::Length, Some(50.2), None, None, "cm").is_ok());
    assert!(validate_measurement(MeasurementKind::Length, Some(15.0), None, None, "cm").is_err());
    assert!(validate_measurement(MeasurementKind::Height, Some(120.0), None, None, "cm").is_ok());
    assert!(validate_measurement(MeasurementKind::Height, Some(40.0), None, None, "cm").is_err());
    assert!(
        validate_measurement(
            MeasurementKind::HeadCircumference,
            Some(34.5),
            None,
            None,
            "cm"
        )
        .is_ok()
    );
    assert!(
        validate_measurement(
            MeasurementKind::RespiratoryRate,
            Some(40.0),
            None,
            None,
            "/min"
        )
        .is_ok()
    );
    assert!(
        validate_measurement(
            MeasurementKind::RespiratoryRate,
            Some(121.0),
            None,
            None,
            "/min"
        )
        .is_err()
    );
}

#[test]
fn clinical_date_deserialization_applies_the_same_validation_as_parse() {
    for value in [
        "2026-02-30",
        "2026-2",
        "2026-13",
        "2026-01-32",
        "not-a-date",
    ] {
        let result: std::result::Result<ClinicalDate, _> = serde_json::from_value(json!(value));
        assert!(result.is_err(), "{value}");
    }
    for value in ["2026", "2026-02", "2026-02-28"] {
        let date: ClinicalDate = serde_json::from_value(json!(value)).unwrap();
        assert_eq!(date.as_str(), value);
    }
    // No patch can introduce an invalid date through a stored state either.
    let condition = json!({
        "conditionId":"019a1234-0000-7000-8000-000000000010",
        "patientId":"019a1234-0000-7000-8000-000000000011",
        "name":"Synthetic",
        "clinicalStatus":"active",
        "verificationStatus":"unconfirmed",
        "sourceType":"patient",
        "onsetDate":"2026-02-30",
        "abatementDate":null,
        "correctionReason":null,
        "version":1
    });
    assert!(serde_json::from_value::<Condition>(condition).is_err());
}

#[test]
fn present_text_may_not_be_blank_but_content_is_never_modified() {
    assert!(validate_present_text(None).is_ok());
    assert!(validate_present_text(Some("  ")).is_err());
    assert!(validate_present_text(Some("")).is_err());
    assert!(validate_present_text(Some(" kept as-is ")).is_ok());
}

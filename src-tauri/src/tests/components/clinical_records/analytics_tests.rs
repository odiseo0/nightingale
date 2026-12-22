//! Online-only analytics scenarios (T31–T32, F16): measurement series and
//! growth. Typed DTOs, loopback routes, zero/missing values, blood-pressure
//! components, corrected-point ordering, and malformed-response rejection.
//! Nothing is persisted and nothing is synthesized offline.
use super::test_support::*;
use crate::components::clinical_records::adapters::online::ClinicalOnline;
use crate::components::clinical_records::analytics::{
    GrowthIndicator, MeasurementKind, growth_from_value, series_from_value,
};
use crate::platform::{config::APIConfig, http::APITransport, secrets::Secret, test_api::TestApi};
use serde_json::json;

#[test]
fn measurement_series_cover_all_kinds_pagination_and_typed_values() {
    tauri::async_runtime::block_on(async {
        let patient = "019a1234-0000-7000-8000-000000000010";
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let seen_clone = seen.clone();
        // Corrected-point replacement happens server-side: the desktop
        // preserves returned order and never re-sorts or re-completes a page.
        let api = TestApi::new(9, move |request| {
            let line = request.lines().next().unwrap();
            seen_clone
                .lock()
                .unwrap()
                .push(line.trim_start_matches("GET ").to_owned());
            let kind = line
                .split("kind=")
                .nth(1)
                .unwrap()
                .split(['&', ' '])
                .next()
                .unwrap()
                .to_owned();
            let body = if kind == "blood_pressure" {
                json!({
                    "patientId": patient,
                    "measurementKind": kind,
                    "points": [{
                        "measurementKind": "blood_pressure",
                        "measuredAt": "2026-11-02T09:00:00Z",
                        "unit": "mm[Hg]",
                        "value": null,
                        "systolicValue": "120",
                        "diastolicValue": "80",
                        "sourceMeasurementId": "019a1234-0000-7000-8000-0000000000e1",
                        "sourceVersion": 2
                    }],
                    "total": 3
                })
            } else {
                json!({
                    "patientId": patient,
                    "measurementKind": kind,
                    "points": [{
                        "measurementKind": "weight",
                        "measuredAt": "2026-11-01T08:00:00Z",
                        "unit": "kg",
                        "value": "0",
                        "systolicValue": null,
                        "diastolicValue": null,
                        "sourceMeasurementId": "019a1234-0000-7000-8000-0000000000e2",
                        "sourceVersion": 2
                    }],
                    "total": 5
                })
            };
            (200, body)
        });
        let http = APITransport::new(APIConfig::parse(&api.url).unwrap()).unwrap();
        let secret = Secret::new("synthetic".into()).unwrap();
        let online = ClinicalOnline {
            http: &http,
            token: &secret,
            access: &access(),
        };

        let kinds = [
            ("weight", MeasurementKind::Weight),
            ("temperature", MeasurementKind::Temperature),
            ("oxygen_saturation", MeasurementKind::OxygenSaturation),
            ("heart_rate", MeasurementKind::HeartRate),
            ("blood_pressure", MeasurementKind::BloodPressure),
            ("length", MeasurementKind::Length),
            ("height", MeasurementKind::Height),
            ("head_circumference", MeasurementKind::HeadCircumference),
            ("respiratory_rate", MeasurementKind::RespiratoryRate),
        ];
        for (query, kind) in kinds {
            let series = series_from_value(
                online
                    .measurement_series(patient, kind, 2, 50)
                    .await
                    .unwrap(),
            )
            .unwrap();
            assert_eq!(series.measurement_kind, kind);
            // Zero stays a decimal string; total is independent of the page.
            if kind != MeasurementKind::BloodPressure {
                assert_eq!(series.points[0].value.as_deref(), Some("0"));
                assert_eq!(series.total, 5);
            } else {
                let point = &series.points[0];
                assert_eq!(point.value, None);
                assert_eq!(point.systolic_value.as_deref(), Some("120"));
                assert_eq!(point.diastolic_value.as_deref(), Some("80"));
                assert_eq!(series.total, 3);
            }
            let _ = query;
        }
        api.finish();

        let seen = seen.lock().unwrap().clone();
        assert_eq!(seen.len(), 9);
        for (line, (query, _)) in seen.iter().zip(kinds.iter()) {
            assert!(
                line.contains(&format!("kind={query}")),
                "query kind must be exact: {line}"
            );
            assert!(line.contains("page=2"), "pagination must be forwarded");
            assert!(line.contains("shows=50"), "shows must be forwarded");
        }

        // Malformed responses are rejected: unknown fields, missing required
        // keys, and a negative total never cross the DTO boundary.
        for body in [
            json!({"patientId": patient, "measurementKind": "weight", "points": [], "total": 0, "extra": true}),
            json!({"patientId": patient, "measurementKind": "weight", "total": 0}),
            json!({"patientId": patient, "measurementKind": "weight", "points": [], "total": -1}),
            json!({"patientId": patient, "measurementKind": "weight", "points": [{"measurementKind":"weight"}], "total": 1}),
        ] {
            assert!(
                series_from_value(body).is_err(),
                "malformed series rejected"
            );
        }

        // Pagination bounds, invalid IDs, and revoked access fail locally.
        let api = TestApi::new(0, |_| unreachable!("no request expected"));
        let http = APITransport::new(APIConfig::parse(&api.url).unwrap()).unwrap();
        let secret = Secret::new("synthetic".into()).unwrap();
        let online = ClinicalOnline {
            http: &http,
            token: &secret,
            access: &access(),
        };
        assert!(
            online
                .measurement_series(patient, MeasurementKind::Weight, 0, 100)
                .await
                .is_err()
        );
        assert!(
            online
                .measurement_series(patient, MeasurementKind::Weight, 1, 501)
                .await
                .is_err()
        );
        assert!(
            online
                .measurement_series("not-a-uuid", MeasurementKind::Weight, 1, 100)
                .await
                .is_err()
        );
        let mut denied = access();
        {
            let permissions = denied.clinical_permissions.as_mut().unwrap();
            permissions.measurements = serde_json::from_value(json!("none")).unwrap();
        }
        let online = ClinicalOnline {
            http: &http,
            token: &secret,
            access: &denied,
        };
        assert!(
            online
                .measurement_series(patient, MeasurementKind::Weight, 1, 100)
                .await
                .is_err()
        );
        api.finish();
    });
}

#[test]
fn growth_supports_all_indicators_and_optional_references() {
    tauri::async_runtime::block_on(async {
        let patient = "019a1234-0000-7000-8000-000000000010";
        let api = TestApi::new(5, move |request| {
            let line = request.lines().next().unwrap();
            let indicator = line
                .split("indicator=")
                .nth(1)
                .unwrap()
                .split(['&', ' '])
                .next()
                .unwrap()
                .to_owned();
            let point = if indicator == "weight_for_age" {
                json!({
                    "measuredAt": "2026-11-01",
                    "value": "0",
                    "ageDays": 0,
                    "correctedAgeDays": null,
                    "xValue": "0",
                    "xUnit": "days",
                    "zScore": "-1.25",
                    "percentile": "10.56",
                    "lengthHeightAdjustmentCm": null,
                    "limitExplanation": null,
                    "sourceMeasurementId": "019a1234-0000-7000-8000-0000000000e1",
                    "sourceVersion": 3
                })
            } else {
                json!({
                    "measuredAt": "2026-11-01",
                    "value": "72.5",
                    "ageDays": 7300,
                    "correctedAgeDays": null,
                    "xValue": "7300",
                    "xUnit": "days",
                    "zScore": null,
                    "percentile": null,
                    "lengthHeightAdjustmentCm": null,
                    "limitExplanation": "Synthetic coverage limit",
                    "sourceMeasurementId": "019a1234-0000-7000-8000-0000000000e1",
                    "sourceVersion": 3
                })
            };
            (
                200,
                json!({
                    "patientId": patient,
                    "indicator": indicator,
                    "referenceCode": "who2006",
                    "referenceVersion": "WHO-2006",
                    "referenceSha256": "abc",
                    "usesCorrectedAge": false,
                    "points": [point]
                }),
            )
        });
        let http = APITransport::new(APIConfig::parse(&api.url).unwrap()).unwrap();
        let secret = Secret::new("synthetic".into()).unwrap();
        let online = ClinicalOnline {
            http: &http,
            token: &secret,
            access: &access(),
        };

        let indicators = [
            ("weight_for_age", GrowthIndicator::WeightForAge),
            ("length_height_for_age", GrowthIndicator::LengthHeightForAge),
            ("weight_for_length", GrowthIndicator::WeightForLength),
            ("bmi_for_age", GrowthIndicator::BmiForAge),
            (
                "head_circumference_for_age",
                GrowthIndicator::HeadCircumferenceForAge,
            ),
        ];
        for (query, indicator) in indicators {
            let growth =
                growth_from_value(online.growth(patient, indicator, false, None).await.unwrap()).unwrap();
            assert_eq!(growth.indicator, indicator);
            assert_eq!(growth.patient_id, patient);
            assert_eq!(growth.points.len(), 1);
            assert_eq!(growth.reference_version.as_deref(), Some("WHO-2006"));
            let _ = query;
        }
        api.finish();

        // References are optional per point and per response; zero values and
        // decimal strings stay exact; nothing is derived locally.
        let api = TestApi::new(1, move |_| {
            (
                200,
                json!({
                    "patientId": patient,
                    "indicator": "bmi_for_age",
                    "referenceCode": null,
                    "referenceVersion": null,
                    "referenceSha256": null,
                    "usesCorrectedAge": false,
                    "points": [{
                        "measuredAt": "2026-11-01",
                        "value": "0",
                        "ageDays": 0,
                        "correctedAgeDays": null,
                        "xValue": "0",
                        "xUnit": "days",
                        "zScore": null,
                        "percentile": null,
                        "lengthHeightAdjustmentCm": null,
                        "limitExplanation": "Synthetic coverage limit",
                        "sourceMeasurementId": "019a1234-0000-7000-8000-0000000000e1",
                        "sourceVersion": 3
                    }]
                }),
            )
        });
        let http = APITransport::new(APIConfig::parse(&api.url).unwrap()).unwrap();
        let secret = Secret::new("synthetic".into()).unwrap();
        let online = ClinicalOnline {
            http: &http,
            token: &secret,
            access: &access(),
        };
        let growth = growth_from_value(
            online
                .growth(patient, GrowthIndicator::BmiForAge, false, None)
                .await
                .unwrap(),
        )
        .unwrap();
        api.finish();
        assert_eq!(growth.reference_version, None);
        assert_eq!(growth.points[0].value, "0");
        assert_eq!(growth.points[0].z_score, None);
        assert_eq!(
            growth.points[0].limit_explanation.as_deref(),
            Some("Synthetic coverage limit")
        );

        // Malformed growth responses are rejected.
        for body in [
            json!({"patientId": patient, "indicator": "bmi_for_age", "points": [], "referenceVersion": "x", "extra": 1}),
            json!({"patientId": patient, "indicator": "bmi_for_age", "referenceVersion": null}),
            json!({"patientId": patient, "indicator": "bmi_for_age", "points": [{"measuredAt":"2026-11-01"}], "referenceVersion": null}),
        ] {
            assert!(
                growth_from_value(body).is_err(),
                "malformed growth rejected"
            );
        }

        let api = TestApi::new(0, |_| unreachable!("no request expected"));
        let http = APITransport::new(APIConfig::parse(&api.url).unwrap()).unwrap();
        let secret = Secret::new("synthetic".into()).unwrap();
        let mut denied = access();
        {
            let permissions = denied.clinical_permissions.as_mut().unwrap();
            permissions.measurements = serde_json::from_value(json!("none")).unwrap();
        }
        let online = ClinicalOnline {
            http: &http,
            token: &secret,
            access: &denied,
        };
        assert!(
            online
                .growth(patient, GrowthIndicator::WeightForAge, false, None)
                .await
                .is_err()
        );
        assert!(
            online
                .growth("not-a-uuid", GrowthIndicator::WeightForAge, false, None)
                .await
                .is_err()
        );
        api.finish();
    });
}

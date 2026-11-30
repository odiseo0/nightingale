use crate::components::vademecum::adapters::online::VademecumAPI;
use crate::components::vademecum::domain::{
    AlertSeverity, ExtractionMethod, IndicationType, IngredientLinkStatus, IngredientResolution,
    InteractionType, MonographId, MonographQuery, PageQuery, PopulationStatus, ProductQuery,
    ReviewStatus, Trimester,
};
use crate::platform::config::APIConfig;
use crate::platform::http::testing::Server;
use crate::platform::http::{APICode, APITransport};
use crate::platform::secrets::Secret;
use crate::shared_kernel::id::AccountId;
use serde_json::{Value, json};

const ACCOUNT: &str = "019a1234-0000-7000-8000-000000000001";
const TOKEN: &str = "synthetic-device";

fn transport(server: &Server) -> APITransport {
    APITransport::new(APIConfig::parse(server.config.base_url().as_str()).unwrap()).unwrap()
}

fn token() -> Secret {
    Secret::new(TOKEN.into()).unwrap()
}

fn account() -> AccountId {
    AccountId::try_from(ACCOUNT.to_owned()).unwrap()
}

pub(crate) fn catalog() -> Value {
    json!({
        "schemaVersion": "1.0.0",
        "registryCutoffDate": "2026-11-22",
        "medicalNotice": "Contenido de referencia sintético; no es indicación médica.",
        "sourceSha256": "a".repeat(64),
    })
}

pub(crate) fn product(registration: &str) -> Value {
    json!({
        "registrationNumber": registration,
        "name": "Producto Sintético",
        "activeIngredientText": "sustancia sintética",
        "approvedAt": "2020-01-15T00:00:00Z",
        "validUntil": "2030-01-15T00:00:00Z",
        "representative": "Representante Sintético",
        "manufacturer": null,
        "monographIds": ["sustancia-sintetica"],
        "combinationMonographIds": [],
        "canonicalIngredientIds": ["sustancia-sintetica"],
        "ingredientLinkStatus": "inferred_partial",
        "ingredientResolution": "product_name_inference",
        "productReference": {
            "matchNote": "referencia extranjera sintética",
            "monographIds": ["sustancia-sintetica"],
            "scope": "foreign_reference",
            "sources": [{"title": "Fuente Sintética", "url": "https://source.example/synthetic"}],
        },
    })
}

pub(crate) fn population(label: &str) -> Value {
    json!({"label": label, "status": "assess_risk_benefit", "detail": "detalle sintético"})
}

pub(crate) fn monograph_document() -> Value {
    json!({
        "schemaVersion": "1.0.0",
        "id": "sustancia-sintetica",
        "name": "Sustancia Sintética",
        "sismedAliases": ["alias sintético"],
        "atc": {"code": "N00X", "description": "grupo sintético"},
        "therapeuticGroup": {"atcCode": "N00X", "associations": ["asociación sintética"]},
        "therapeuticOverview": "resumen terapéutico sintético",
        "mechanismOfAction": "mecanismo sintético",
        "indications": [{"name": "indicación sintética", "type": "off_label"}],
        "alerts": [{"name": "alerta sintética", "description": "descripción", "severity": "critical"}],
        "posology": [{
            "population": "adultos",
            "indication": "indicación sintética",
            "specificIndication": null,
            "pharmaceuticalForm": "tableta",
            "route": "oral",
            "usualDose": "texto de referencia sintético",
            "maximumFrequency": null,
            "commonAdjustments": null,
            "monitoring": null,
        }],
        "forms": [{"substance": "sustancia", "pharmaceuticalForm": "tableta", "concentration": "500 mg"}],
        "referenceSpecialties": [{
            "name": "especialidad sintética",
            "pharmaceuticalForm": "tableta",
            "concentration": "500 mg",
            "country": "CO",
        }],
        "specialPopulations": {
            "pregnancy": {
                "label": "embarazo",
                "status": "not_recommended",
                "trimesters": ["1T", "3T"],
                "detail": "detalle sintético",
            },
            "breastfeeding": population("lactancia"),
            "pediatrics": population("pediatría"),
            "olderAdults": population("adultos mayores"),
            "renalImpairment": population("insuficiencia renal"),
            "hepaticImpairment": population("insuficiencia hepática"),
        },
        "safety": {
            "contraindications": [{"category": "categoría", "title": "título", "description": "descripción"}],
            "precautions": ["precaución sintética"],
            "interactions": [{"type": "food", "agent": "agente sintético", "description": "descripción"}],
            "adverseEffects": [{
                "name": "efecto sintético",
                "system": "sistema",
                "frequency": "very_rare",
                "type": "localized",
                "action": null,
                "critical": null,
            }],
        },
        "pharmacologicalProfile": {
            "administrationAndFood": {"summary": "resumen", "detail": "detalle"},
            "metabolismAndActivation": {"summary": "resumen", "detail": "detalle"},
            "durationAndHalfLife": {"summary": "resumen", "detail": "detalle"},
            "eliminationAndExcretion": {"summary": "resumen", "detail": "detalle"},
        },
        "sources": [{
            "id": "fuente-1",
            "title": "Fuente Sintética",
            "url": "https://source.example/monografia",
            "consultedOn": "2026-11-01",
            "revisedOn": null,
            "updatedOn": null,
        }],
        "provenance": [{
            "sourceId": "fuente-1",
            "sourceSection": null,
            "path": "seccion.sintetica",
            "extractionMethod": "automated_table_extraction",
        }],
        "review": {"status": "pending_local_review", "date": null, "reviewer": null},
    })
}

#[test]
fn product_list_sends_filters_and_preserves_server_order() {
    tauri::async_runtime::block_on(async {
        let server = Server::new(
            200,
            json!({"catalog": catalog(), "items": [product("REG-2/B"), product("REG-1")], "total": 42}).to_string(),
            "",
        );
        let client = transport(&server);
        let query = ProductQuery {
            q: Some("sustancia ñ".into()),
            monograph_id: Some(MonographId::try_from("sustancia-sintetica").unwrap()),
            page: PageQuery::new(2, 50).unwrap(),
        };
        let response = VademecumAPI(&client)
            .products(&token(), &account(), &query)
            .await
            .unwrap();

        assert_eq!(response.value.total, 42);
        assert_eq!(response.value.items.len(), 2);
        assert_eq!(response.value.items[0].registration_number, "REG-2/B");
        assert_eq!(response.value.items[1].registration_number, "REG-1");
        let first = &response.value.items[0];
        assert_eq!(
            first.ingredient_link_status,
            IngredientLinkStatus::InferredPartial
        );
        assert_eq!(
            first.ingredient_resolution,
            IngredientResolution::ProductNameInference
        );
        assert_eq!(first.manufacturer, None);
        let reference = first.product_reference.as_ref().unwrap();
        assert_eq!(reference.scope, "foreign_reference");
        assert_eq!(reference.sources[0].url, "https://source.example/synthetic");
        assert_eq!(response.value.catalog.source_sha256, "a".repeat(64));

        let request = server.finish();
        assert!(request.starts_with(&format!(
            "GET /v1/accounts/{ACCOUNT}/vademecum/products?page=2&shows=50&q=sustancia+%C3%B1&monographId=sustancia-sintetica "
        )));
        assert!(
            request
                .to_ascii_lowercase()
                .contains(&format!("authorization: bearer {TOKEN}"))
        );
    });
}

#[test]
fn product_detail_encodes_registration_and_parses_the_full_model() {
    tauri::async_runtime::block_on(async {
        let server = Server::new(
            200,
            json!({"catalog": catalog(), "product": product("A/B 100%?#+ñ")}).to_string(),
            "",
        );
        let client = transport(&server);
        let response = VademecumAPI(&client)
            .product(&token(), &account(), "A/B 100%?#+ñ")
            .await
            .unwrap();
        assert_eq!(response.value.product.registration_number, "A/B 100%?#+ñ");

        let request = server.finish();
        assert!(request.starts_with(&format!(
            "GET /v1/accounts/{ACCOUNT}/vademecum/products/A%2FB%20100%25%3F%23+%C3%B1 "
        )));
    });
}

#[test]
fn monograph_list_and_detail_parse_the_complete_document() {
    tauri::async_runtime::block_on(async {
        let server = Server::new(
            200,
            json!({
                "catalog": catalog(),
                "items": [{
                    "id": "sustancia-sintetica",
                    "name": "Sustancia Sintética",
                    "sismedAliases": ["alias"],
                    "atc": {"code": "N00X", "description": "grupo"},
                    "review": {"status": "reviewed", "date": "2026-10-01", "reviewer": "revisor"},
                }],
                "total": 1,
            })
            .to_string(),
            "",
        );
        let client = transport(&server);
        let page = VademecumAPI(&client)
            .monographs(
                &token(),
                &account(),
                &MonographQuery {
                    q: Some("sustancia".into()),
                    page: PageQuery::default(),
                },
            )
            .await
            .unwrap();
        assert_eq!(page.value.items[0].review.status, ReviewStatus::Reviewed);
        let request = server.finish();
        assert!(request.starts_with(&format!(
            "GET /v1/accounts/{ACCOUNT}/vademecum/monographs?page=1&shows=100&q=sustancia "
        )));

        let server = Server::new(
            200,
            json!({"catalog": catalog(), "monograph": monograph_document()}).to_string(),
            "",
        );
        let client = transport(&server);
        let response = VademecumAPI(&client)
            .monograph(
                &token(),
                &account(),
                &MonographId::try_from("sustancia-sintetica").unwrap(),
            )
            .await
            .unwrap();
        let document = &response.value.monograph;
        assert_eq!(document.schema_version, "1.0.0");
        assert_eq!(document.indications[0].kind, IndicationType::OffLabel);
        assert_eq!(document.alerts[0].severity, AlertSeverity::Critical);
        assert_eq!(document.posology[0].specific_indication, None);
        assert_eq!(
            document.special_populations.pregnancy.status,
            PopulationStatus::NotRecommended
        );
        assert_eq!(
            document.special_populations.pregnancy.trimesters,
            vec![Trimester::First, Trimester::Third]
        );
        assert_eq!(document.safety.interactions[0].kind, InteractionType::Food);
        assert_eq!(document.safety.adverse_effects[0].critical, None);
        assert_eq!(
            document.provenance[0].extraction_method,
            ExtractionMethod::AutomatedTableExtraction
        );
        assert_eq!(document.provenance[0].source_section, None);
        assert_eq!(document.review.status, ReviewStatus::PendingLocalReview);
        assert_eq!(document.sources[0].revised_on, None);
        assert_eq!(document.sources[0].consulted_on, "2026-11-01");

        let request = server.finish();
        assert!(request.starts_with(&format!(
            "GET /v1/accounts/{ACCOUNT}/vademecum/monographs/sustancia-sintetica "
        )));
    });
}

#[test]
fn invalid_inputs_fail_locally_without_any_http_call() {
    for value in ["", "A", "a_b", "-a", "a-", "a--b", "Á", "a b", "a/b"] {
        let error = MonographId::try_from(value).unwrap_err();
        assert_eq!(error.code, APICode::ValidationError, "{value:?}");
    }
    assert!(MonographId::try_from("a").is_ok());
    assert!(MonographId::try_from("a1-b2-c3").is_ok());

    for (page, shows) in [(0, 100), (1, 0), (1, 501)] {
        let error = PageQuery::new(page, shows).unwrap_err();
        assert_eq!(error.code, APICode::ValidationError, "{page}/{shows}");
    }
    assert!(PageQuery::new(1, 1).is_ok());
    assert!(PageQuery::new(u32::MAX, 500).is_ok());
}

#[test]
fn unknown_enums_missing_fields_and_unknown_fields_are_invalid_responses() {
    tauri::async_runtime::block_on(async {
        let mut unknown_enum = monograph_document();
        unknown_enum["review"]["status"] = json!("approved");
        let mut missing_nullable = product("REG-1");
        missing_nullable
            .as_object_mut()
            .unwrap()
            .remove("manufacturer");
        let mut unknown_field = product("REG-1");
        unknown_field["extra"] = json!(true);

        for (envelope, key) in [
            (
                json!({"catalog": catalog(), "monograph": unknown_enum}),
                "monographs/sustancia-sintetica",
            ),
            (
                json!({"catalog": catalog(), "product": missing_nullable}),
                "products/REG-1",
            ),
            (
                json!({"catalog": catalog(), "product": unknown_field}),
                "products/REG-1",
            ),
        ] {
            let server = Server::new(200, envelope.to_string(), "");
            let client = transport(&server);
            let error = if key.starts_with("monographs") {
                VademecumAPI(&client)
                    .monograph(
                        &token(),
                        &account(),
                        &MonographId::try_from("sustancia-sintetica").unwrap(),
                    )
                    .await
                    .err()
                    .unwrap()
            } else {
                VademecumAPI(&client)
                    .product(&token(), &account(), "REG-1")
                    .await
                    .err()
                    .unwrap()
            };
            assert_eq!(error.code, APICode::InvalidResponse, "{key}");
            server.finish();
        }
    });
}

#[test]
fn http_outcomes_map_to_distinct_stable_codes() {
    tauri::async_runtime::block_on(async {
        for (status, code, expected) in [
            (
                401,
                "AUTHENTICATION_REQUIRED",
                APICode::AuthenticationRequired,
            ),
            (403, "PERMISSION_DENIED", APICode::PermissionDenied),
            (404, "NOT_FOUND", APICode::NotFound),
            (422, "VALIDATION_ERROR", APICode::ValidationError),
            (503, "SERVICE_UNAVAILABLE", APICode::ServiceUnavailable),
        ] {
            let server = Server::new(
                status,
                json!({
                    "code": code,
                    "message": "synthetic-secret búsqueda sensible",
                    "correlationId": "019a1234-0000-7000-8000-000000000009",
                    "details": [],
                })
                .to_string(),
                "",
            );
            let client = transport(&server);
            let error = VademecumAPI(&client)
                .monographs(&token(), &account(), &MonographQuery::default())
                .await
                .err()
                .unwrap();
            assert_eq!(error.status, Some(status));
            assert_eq!(error.code, expected);
            assert!(!format!("{error:?}").contains("synthetic-secret"));
            server.finish();
        }
    });
}

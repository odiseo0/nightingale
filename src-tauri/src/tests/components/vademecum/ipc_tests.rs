use crate::components::vademecum::adapters::inbound::{
    MonographDetailRequest, MonographListRequest, ProductDetailRequest, ProductListRequest,
};
use crate::components::vademecum::domain::{
    MonographPage, MonographQuery, MonographResponse, ProductPage, ProductQuery, ProductResponse,
};
use crate::tests::components::vademecum::online_tests::{catalog, monograph_document, product};
use serde::Deserialize;
use serde_json::{Value, json};

const COMMANDS: [&str; 4] = [
    "vademecum_list_products",
    "vademecum_get_product",
    "vademecum_list_monographs",
    "vademecum_get_monograph",
];

#[test]
fn each_command_has_explicit_permission_manifest_and_handler() {
    let manifest = include_str!("../../../../build.rs");
    let handlers = include_str!("../../../lib.rs");
    let capabilities: Value =
        serde_json::from_str(include_str!("../../../../capabilities/default.json")).unwrap();
    for command in COMMANDS {
        assert!(
            manifest.contains(&format!("\"{command}\"")),
            "manifest {command}"
        );
        assert!(
            handlers.contains(&format!(
                "components::vademecum::adapters::inbound::{command}"
            )),
            "handler {command}"
        );
        let permission = format!("allow-{}", command.replace('_', "-"));
        assert!(
            capabilities["permissions"]
                .as_array()
                .unwrap()
                .iter()
                .any(|entry| entry == &json!(permission)),
            "permission {permission}"
        );
    }
}

fn parse<T: for<'de> Deserialize<'de>>(value: Value) -> Result<T, serde_json::Error> {
    serde_json::from_value(value)
}

#[test]
fn requests_are_camel_case_closed_and_defaulted() {
    let request: ProductListRequest = parse(json!({
        "q": "sustancia",
        "monographId": "sustancia-sintetica",
        "page": 2,
        "shows": 50,
    }))
    .unwrap();
    let query = ProductQuery::try_from(request).unwrap();
    assert_eq!(query.page.page, 2);
    assert_eq!(query.page.shows, 50);
    assert_eq!(query.monograph_id.unwrap().as_str(), "sustancia-sintetica");

    let request: MonographListRequest = parse(json!({})).unwrap();
    let query = MonographQuery::try_from(request).unwrap();
    assert_eq!((query.page.page, query.page.shows, query.q), (1, 100, None));

    let request: ProductDetailRequest =
        parse(json!({"registrationNumber": "A/B 100%?#+ñ"})).unwrap();
    assert_eq!(request.registration_number, "A/B 100%?#+ñ");

    let request: MonographDetailRequest =
        parse(json!({"monographId": "sustancia-sintetica"})).unwrap();
    assert_eq!(request.monograph_id, "sustancia-sintetica");

    // Unknown fields, snake_case keys and out-of-range values are rejected.
    assert!(parse::<ProductListRequest>(json!({"q": "x", "extra": 1})).is_err());
    assert!(parse::<ProductListRequest>(json!({"monograph_id": "x"})).is_err());
    assert!(parse::<MonographListRequest>(json!({"shows": "100"})).is_err());

    for request in [
        json!({"page": 0}),
        json!({"shows": 0}),
        json!({"shows": 501}),
        json!({"monographId": "NOT_A_SLUG"}),
    ] {
        let request: ProductListRequest = parse(request).unwrap();
        assert_eq!(
            ProductQuery::try_from(request).unwrap_err().code,
            "VALIDATION_ERROR"
        );
    }
    let request: MonographDetailRequest = parse(json!({"monographId": ""})).unwrap();
    assert!(
        crate::components::vademecum::domain::MonographId::try_from(request.monograph_id.as_str())
            .is_err()
    );
}

#[test]
fn dto_round_trips_preserve_every_contract_field() {
    // The domain models are the IPC DTOs: deserializing the contract shape and
    // serializing it back must reproduce the exact JSON, including nulls,
    // enums and nested content required by the later presentation plan.
    let page = json!({
        "catalog": catalog(),
        "items": [product("REG-2/B"), product("REG-1")],
        "total": 42,
    });
    let model: ProductPage = serde_json::from_value(page.clone()).unwrap();
    assert_eq!(serde_json::to_value(&model).unwrap(), page);

    let detail = json!({"catalog": catalog(), "product": product("A/B 100%?#+ñ")});
    let model: ProductResponse = serde_json::from_value(detail.clone()).unwrap();
    assert_eq!(serde_json::to_value(&model).unwrap(), detail);

    let document = json!({"catalog": catalog(), "monograph": monograph_document()});
    let model: MonographResponse = serde_json::from_value(document.clone()).unwrap();
    assert_eq!(serde_json::to_value(&model).unwrap(), document);

    let summaries = json!({
        "catalog": catalog(),
        "items": [{
            "id": "sustancia-sintetica",
            "name": "Sustancia Sintética",
            "sismedAliases": ["alias"],
            "atc": {"code": "N00X", "description": "grupo"},
            "review": {"status": "pending_local_review", "date": null, "reviewer": null},
        }],
        "total": 1,
    });
    let model: MonographPage = serde_json::from_value(summaries.clone()).unwrap();
    assert_eq!(serde_json::to_value(&model).unwrap(), summaries);
}

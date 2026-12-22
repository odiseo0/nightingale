use serde_json::Value;
use std::collections::BTreeSet;

const SLUG_PATTERN: &str = "^[a-z0-9]+(?:-[a-z0-9]+)*$";
const BASE: &str = "/v1/accounts/{account_id}/vademecum";

const MODELS: [&str; 29] = [
    "Monograph",
    "MonographAdverseEffect",
    "MonographAlert",
    "MonographAtc",
    "MonographContraindication",
    "MonographForm",
    "MonographIndication",
    "MonographInteraction",
    "MonographPharmacologicalProfile",
    "MonographPharmacologicalSection",
    "MonographPopulation",
    "MonographPosology",
    "MonographPregnancyPopulation",
    "MonographProvenance",
    "MonographReferenceSpecialty",
    "MonographReview",
    "MonographSafety",
    "MonographSource",
    "MonographSpecialPopulations",
    "MonographTherapeuticGroup",
    "VademecumCatalogContext",
    "VademecumMonographPage",
    "VademecumMonographResponse",
    "VademecumMonographSummary",
    "VademecumProduct",
    "VademecumProductPage",
    "VademecumProductReference",
    "VademecumProductResponse",
    "VademecumReferenceSource",
];

fn openapi() -> Value {
    serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/openapi.json"
    ))
    .unwrap()
}

fn models() -> Value {
    serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/public-models.schema.json"
    ))
    .unwrap()
}

fn parameter<'a>(operation: &'a Value, name: &str) -> &'a Value {
    operation["parameters"]
        .as_array()
        .unwrap()
        .iter()
        .find(|parameter| parameter["name"] == name)
        .unwrap_or_else(|| panic!("missing parameter {name}"))
}

fn parameter_names(operation: &Value) -> Vec<&str> {
    operation["parameters"]
        .as_array()
        .unwrap()
        .iter()
        .map(|parameter| parameter["name"].as_str().unwrap())
        .collect()
}

#[test]
fn vademecum_exposes_exactly_four_get_routes_with_contract_parameters() {
    let contract = openapi();
    let paths = contract["paths"].as_object().unwrap();
    let routes: Vec<&String> = paths
        .keys()
        .filter(|path| path.contains("vademecum"))
        .collect();

    assert_eq!(
        routes,
        [
            &format!("{BASE}/monographs"),
            &format!("{BASE}/monographs/{{monograph_id}}"),
            &format!("{BASE}/products"),
            &format!("{BASE}/products/{{registration_number}}"),
        ]
    );

    for path in &routes {
        let item = paths[*path].as_object().unwrap();
        assert_eq!(item.keys().collect::<Vec<_>>(), ["get"], "{path}");

        let responses = item["get"]["responses"].as_object().unwrap();
        let mut codes: Vec<&String> = responses.keys().collect();
        codes.sort();
        assert_eq!(codes, ["200", "401", "403", "404", "422", "503"], "{path}");
    }

    let products = &paths[&format!("{BASE}/products")]["get"];
    assert_eq!(
        parameter_names(products),
        ["account_id", "page", "shows", "q", "monographId"]
    );
    assert_eq!(parameter(products, "page")["schema"]["default"], 1);
    assert_eq!(parameter(products, "page")["schema"]["minimum"], 1);
    assert_eq!(parameter(products, "shows")["schema"]["default"], 100);
    assert_eq!(parameter(products, "shows")["schema"]["minimum"], 1);
    assert_eq!(parameter(products, "shows")["schema"]["maximum"], 500);
    assert_eq!(
        parameter(products, "monographId")["schema"]["anyOf"][0]["pattern"],
        SLUG_PATTERN
    );

    let monographs = &paths[&format!("{BASE}/monographs")]["get"];
    assert_eq!(
        parameter_names(monographs),
        ["account_id", "page", "shows", "q"]
    );

    for (path, id) in [
        (
            format!("{BASE}/products/{{registration_number}}"),
            "registration_number",
        ),
        (
            format!("{BASE}/monographs/{{monograph_id}}"),
            "monograph_id",
        ),
    ] {
        let detail = &paths[&path]["get"];
        assert_eq!(parameter_names(detail), ["account_id", id]);
        assert_eq!(parameter(detail, id)["in"], "path");
        assert_eq!(parameter(detail, id)["required"], true);
    }
}

#[test]
fn vademecum_responses_reference_the_expected_envelopes() {
    let contract = openapi();
    let paths = contract["paths"].as_object().unwrap();

    for (path, envelope) in [
        (format!("{BASE}/products"), "VademecumProductPage"),
        (
            format!("{BASE}/products/{{registration_number}}"),
            "VademecumProductResponse",
        ),
        (format!("{BASE}/monographs"), "VademecumMonographPage"),
        (
            format!("{BASE}/monographs/{{monograph_id}}"),
            "VademecumMonographResponse",
        ),
    ] {
        let reference = &paths[&path]["get"]["responses"]["200"]["content"]["application/json"]["schema"]
            ["$ref"];
        assert_eq!(
            reference.as_str().unwrap(),
            format!("#/components/schemas/{envelope}"),
            "{path}"
        );
    }
}

#[test]
fn vademecum_models_are_closed_complete_and_reachable() {
    let schema = models();
    let defs = schema["$defs"].as_object().unwrap();
    let expected: BTreeSet<String> = MODELS.iter().map(|name| name.to_string()).collect();
    let present: BTreeSet<String> = defs
        .keys()
        .filter(|name| name.starts_with("Vademecum") || name.starts_with("Monograph"))
        .cloned()
        .collect();
    assert_eq!(present, expected);

    for name in &MODELS {
        let model = &defs[*name];
        assert_eq!(model["additionalProperties"], false, "{name}");

        // Every field is required; optionality is expressed as nullable types.
        let required: BTreeSet<&str> = model["required"]
            .as_array()
            .unwrap()
            .iter()
            .map(|field| field.as_str().unwrap())
            .collect();
        let properties: BTreeSet<&str> = model["properties"]
            .as_object()
            .unwrap()
            .keys()
            .map(|field| field.as_str())
            .collect();
        assert_eq!(required, properties, "{name}");
    }

    // Reachability: the four envelopes must close over exactly the 29 models,
    // so no contracted model is missing and none is orphaned.
    let mut seen = BTreeSet::new();
    let mut stack: Vec<String> = vec![
        "VademecumProductPage".to_owned(),
        "VademecumProductResponse".to_owned(),
        "VademecumMonographPage".to_owned(),
        "VademecumMonographResponse".to_owned(),
    ];
    while let Some(name) = stack.pop() {
        if !seen.insert(name.clone()) {
            continue;
        }

        fn collect(value: &Value, refs: &mut Vec<String>) {
            match value {
                Value::Object(map) => {
                    for (key, item) in map {
                        if key == "$ref" {
                            refs.push(
                                item.as_str()
                                    .unwrap()
                                    .rsplit('/')
                                    .next()
                                    .unwrap()
                                    .to_owned(),
                            );
                        } else {
                            collect(item, refs);
                        }
                    }
                }
                Value::Array(items) => {
                    for item in items {
                        collect(item, refs);
                    }
                }
                _ => {}
            }
        }

        let mut refs = Vec::new();
        collect(&defs[name.as_str()], &mut refs);
        stack.extend(
            refs.into_iter().filter(|target| {
                target.starts_with("Vademecum") || target.starts_with("Monograph")
            }),
        );
    }
    assert_eq!(seen, expected);
}

#[test]
fn vademecum_catalog_context_and_document_versions_are_fixed() {
    let schema = models();
    let defs = &schema["$defs"];

    let context = &defs["VademecumCatalogContext"];
    assert_eq!(
        context["required"],
        serde_json::json!([
            "schemaVersion",
            "registryCutoffDate",
            "medicalNotice",
            "sourceSha256"
        ])
    );
    assert_eq!(
        context["properties"]["sourceSha256"]["pattern"],
        "^[0-9a-f]{64}$"
    );

    assert_eq!(
        defs["Monograph"]["properties"]["schemaVersion"]["const"],
        "1.0.0"
    );

    for (model, field) in [("Monograph", "id"), ("VademecumMonographSummary", "id")] {
        assert_eq!(
            defs[model]["properties"][field]["pattern"], SLUG_PATTERN,
            "{model}.{field}"
        );
    }
}

#[test]
fn vademecum_enums_match_the_contract_exactly() {
    fn enums_of(value: &Value, found: &mut Vec<Vec<String>>) {
        match value {
            Value::Object(map) => {
                for (key, item) in map {
                    if key == "enum" {
                        found.push(
                            item.as_array()
                                .unwrap()
                                .iter()
                                .map(|entry| entry.as_str().unwrap().to_owned())
                                .collect(),
                        );
                    } else {
                        enums_of(item, found);
                    }
                }
            }
            Value::Array(items) => {
                for item in items {
                    enums_of(item, found);
                }
            }
            _ => {}
        }
    }

    let expected: &[(&str, &[&[&str]])] = &[
        (
            "MonographAdverseEffect",
            &[
                &[
                    "very_common",
                    "common",
                    "uncommon",
                    "rare",
                    "very_rare",
                    "unknown",
                ],
                &["systemic", "localized", "unspecified"],
            ],
        ),
        (
            "MonographAlert",
            &[&["informational", "important", "critical"]],
        ),
        (
            "MonographIndication",
            &[&["primary", "secondary", "off_label"]],
        ),
        (
            "MonographInteraction",
            &[&["drug", "food", "laboratory", "other"]],
        ),
        (
            "MonographPopulation",
            &[&[
                "contraindicated",
                "not_recommended",
                "assess_risk_benefit",
                "dose_adjustment_required",
                "no_adjustment",
                "no_data",
                "review_required",
            ]],
        ),
        (
            "MonographPregnancyPopulation",
            &[
                &[
                    "contraindicated",
                    "not_recommended",
                    "assess_risk_benefit",
                    "dose_adjustment_required",
                    "no_adjustment",
                    "no_data",
                    "review_required",
                ],
                &["1T", "2T", "3T"],
            ],
        ),
        (
            "MonographProvenance",
            &[&[
                "manual",
                "source_section",
                "source_summary",
                "automated_table_extraction",
            ]],
        ),
        ("MonographReview", &[&["pending_local_review", "reviewed"]]),
        (
            "VademecumProduct",
            &[
                &[
                    "complete",
                    "unlinked",
                    "missing_ingredient",
                    "historical_complete",
                    "product_reference",
                    "inferred_complete",
                    "combination_only",
                    "historical_partial",
                    "inferred_partial",
                    "partial",
                ],
                &[
                    "source_text",
                    "historical_product_match",
                    "unresolved",
                    "product_name_inference",
                    "product_reference",
                ],
            ],
        ),
    ];

    let schema = models();
    let defs = &schema["$defs"];
    for &(model, expected_sets) in expected {
        let mut found = Vec::new();
        enums_of(&defs[model], &mut found);
        assert_eq!(
            found,
            expected_sets
                .iter()
                .map(|set| set
                    .iter()
                    .map(|entry| entry.to_string())
                    .collect::<Vec<_>>())
                .collect::<Vec<_>>(),
            "{model}"
        );
    }

    // No other vademecum model may carry an enumeration.
    for name in MODELS {
        if expected.iter().any(|(model, _)| *model == name) {
            continue;
        }

        let mut found = Vec::new();
        enums_of(&defs[name], &mut found);
        assert!(found.is_empty(), "{name}: {found:?}");
    }
}

#[test]
fn vademecum_has_fixed_provenance_and_no_sync_or_batch_presence() {
    let manifest: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/manifest.json"
    ))
    .unwrap();
    let capabilities: Value = serde_json::from_str(include_str!(
        "../../../../../docs/contracts/api-v1/capabilities.json"
    ))
    .unwrap();

    assert_eq!(manifest["modelRevision"], "api-v1.3");
    assert_eq!(
        manifest["sourceHead"],
        "fc86241bb2ad19cabef063a71bb613fd155b25c1"
    );
    assert_eq!(
        manifest["sourceSha256"],
        "8a2e85060f393fd6a25e260dca1c320bec656f03e9b5e31c952eb365140a65c6"
    );

    // Vademecum is an online read: no batch action, sync projection or
    // capability entry may reference it.
    let capabilities = capabilities.to_string().to_lowercase();
    assert!(!capabilities.contains("vademecum"));
    assert!(!capabilities.contains("monograph"));
}

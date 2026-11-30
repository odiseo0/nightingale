//! Exhaustive IPC content fixtures: every enum literal, every product field,
//! every monograph section, empty arrays, long text, explicit nulls and exact
//! source dates/URLs. URLs are compared as data; nothing opens them.
use crate::components::vademecum::domain::*;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

fn round_trip<T: DeserializeOwned + serde::Serialize>(literal: &str) {
    let value: T = serde_json::from_value(json!(literal)).unwrap();
    assert_eq!(serde_json::to_value(&value).unwrap(), json!(literal));
}

#[test]
fn every_contract_enum_value_round_trips_through_ipc() {
    for literal in [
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
    ] {
        round_trip::<IngredientLinkStatus>(literal);
    }
    for literal in [
        "source_text",
        "historical_product_match",
        "unresolved",
        "product_name_inference",
        "product_reference",
    ] {
        round_trip::<IngredientResolution>(literal);
    }
    for literal in ["pending_local_review", "reviewed"] {
        round_trip::<ReviewStatus>(literal);
    }
    for literal in ["informational", "important", "critical"] {
        round_trip::<AlertSeverity>(literal);
    }
    for literal in ["primary", "secondary", "off_label"] {
        round_trip::<IndicationType>(literal);
    }
    for literal in [
        "very_common",
        "common",
        "uncommon",
        "rare",
        "very_rare",
        "unknown",
    ] {
        round_trip::<AdverseFrequency>(literal);
    }
    for literal in ["systemic", "localized", "unspecified"] {
        round_trip::<AdverseEffectType>(literal);
    }
    for literal in ["drug", "food", "laboratory", "other"] {
        round_trip::<InteractionType>(literal);
    }
    for literal in [
        "contraindicated",
        "not_recommended",
        "assess_risk_benefit",
        "dose_adjustment_required",
        "no_adjustment",
        "no_data",
        "review_required",
    ] {
        round_trip::<PopulationStatus>(literal);
    }
    for literal in ["1T", "2T", "3T"] {
        round_trip::<Trimester>(literal);
    }
    for literal in [
        "manual",
        "source_section",
        "source_summary",
        "automated_table_extraction",
    ] {
        round_trip::<ExtractionMethod>(literal);
    }

    // An unknown literal is a controlled failure, never a silent default.
    assert!(serde_json::from_value::<ReviewStatus>(json!("approved")).is_err());
    assert!(serde_json::from_value::<PopulationStatus>(json!("safe")).is_err());
}

fn rich_product() -> Value {
    json!({
        "registrationNumber": "MPRS-2026/A-0001",
        "name": format!("Producto Sintético {}", "de nombre extremadamente largo ".repeat(20)),
        "activeIngredientText": "sustancia sintética 500 mg",
        "approvedAt": "2020-01-15T00:00:00Z",
        "validUntil": "2030-01-15T00:00:00Z",
        "representative": "Representante Sintético C.A.",
        "manufacturer": "Fabricante Sintético S.A.",
        "monographIds": ["sustancia-sintetica", "sustancia-b"],
        "combinationMonographIds": ["combinacion-a"],
        "canonicalIngredientIds": ["sustancia-sintetica", "sustancia-b"],
        "ingredientLinkStatus": "historical_partial",
        "ingredientResolution": "historical_product_match",
        "productReference": {
            "matchNote": "coincidencia histórica sintética",
            "monographIds": ["sustancia-b"],
            "scope": "foreign_reference",
            "sources": [
                {"title": "Fuente Uno", "url": "https://source.example/uno?a=b#c"},
                {"title": "Fuente Dos", "url": "https://source.example/dos"},
            ],
        },
    })
}

#[test]
fn product_dto_exposes_every_field() {
    let fixture = rich_product();
    let product: Product = serde_json::from_value(fixture.clone()).unwrap();

    assert_eq!(product.registration_number, "MPRS-2026/A-0001");
    assert!(product.name.starts_with("Producto Sintético"));
    assert_eq!(product.active_ingredient_text, "sustancia sintética 500 mg");
    assert_eq!(product.approved_at, "2020-01-15T00:00:00Z");
    assert_eq!(product.valid_until, "2030-01-15T00:00:00Z");
    assert_eq!(product.representative, "Representante Sintético C.A.");
    assert_eq!(
        product.manufacturer.as_deref(),
        Some("Fabricante Sintético S.A.")
    );
    assert_eq!(
        product.monograph_ids,
        ["sustancia-sintetica", "sustancia-b"]
    );
    assert_eq!(product.combination_monograph_ids, ["combinacion-a"]);
    assert_eq!(
        product.canonical_ingredient_ids,
        ["sustancia-sintetica", "sustancia-b"]
    );
    assert_eq!(
        product.ingredient_link_status,
        IngredientLinkStatus::HistoricalPartial
    );
    assert_eq!(
        product.ingredient_resolution,
        IngredientResolution::HistoricalProductMatch
    );
    let reference = product.product_reference.as_ref().unwrap();
    assert_eq!(reference.match_note, "coincidencia histórica sintética");
    assert_eq!(reference.monograph_ids, ["sustancia-b"]);
    assert_eq!(reference.scope, "foreign_reference");
    assert_eq!(reference.sources.len(), 2);
    assert_eq!(reference.sources[0].title, "Fuente Uno");
    assert_eq!(reference.sources[0].url, "https://source.example/uno?a=b#c");
    assert_eq!(reference.sources[1].url, "https://source.example/dos");

    assert_eq!(serde_json::to_value(&product).unwrap(), fixture);
}

fn rich_monograph() -> Value {
    json!({
        "schemaVersion": "1.0.0",
        "id": "sustancia-sintetica",
        "name": "Sustancia Sintética",
        "sismedAliases": ["alias uno", "alias dos"],
        "atc": {"code": "N00X01", "description": "grupo anatómico sintético"},
        "therapeuticGroup": {"atcCode": "N00X01", "associations": ["asociación uno", "asociación dos"]},
        "therapeuticOverview": format!("resumen terapéutico {}", "extenso ".repeat(50)),
        "mechanismOfAction": "mecanismo sintético de acción",
        "indications": [
            {"name": "indicación primaria", "type": "primary"},
            {"name": "indicación secundaria", "type": "secondary"},
            {"name": "uso fuera de ficha", "type": "off_label"},
        ],
        "alerts": [
            {"name": "informativa", "description": "d", "severity": "informational"},
            {"name": "importante", "description": "d", "severity": "important"},
            {"name": "crítica", "description": "d", "severity": "critical"},
        ],
        "posology": [
            {
                "population": "adultos",
                "indication": "indicación primaria",
                "specificIndication": "indicación específica",
                "pharmaceuticalForm": "tableta",
                "route": "oral",
                "usualDose": "texto de referencia sintético",
                "maximumFrequency": "cada 8 horas",
                "commonAdjustments": "ajuste sintético",
                "monitoring": "monitoreo sintético",
            },
            {
                "population": "pediatría",
                "indication": "indicación secundaria",
                "specificIndication": null,
                "pharmaceuticalForm": "jarabe",
                "route": "oral",
                "usualDose": "texto de referencia sintético",
                "maximumFrequency": null,
                "commonAdjustments": null,
                "monitoring": null,
            },
        ],
        "forms": [{"substance": "sustancia", "pharmaceuticalForm": "tableta", "concentration": "500 mg"}],
        "referenceSpecialties": [{
            "name": "especialidad de referencia",
            "pharmaceuticalForm": "tableta",
            "concentration": "500 mg",
            "country": "CO",
        }],
        "specialPopulations": {
            "pregnancy": {
                "label": "embarazo",
                "status": "contraindicated",
                "trimesters": ["1T", "2T", "3T"],
                "detail": "detalle de embarazo",
            },
            "breastfeeding": {"label": "lactancia", "status": "no_data", "detail": "d"},
            "pediatrics": {"label": "pediatría", "status": "dose_adjustment_required", "detail": "d"},
            "olderAdults": {"label": "adultos mayores", "status": "no_adjustment", "detail": "d"},
            "renalImpairment": {"label": "renal", "status": "review_required", "detail": "d"},
            "hepaticImpairment": {"label": "hepática", "status": "not_recommended", "detail": "d"},
        },
        "safety": {
            "contraindications": [{"category": "categoría", "title": "título", "description": "descripción"}],
            "precautions": ["precaución uno", "precaución dos"],
            "interactions": [
                {"type": "drug", "agent": "fármaco", "description": "d"},
                {"type": "laboratory", "agent": "prueba", "description": "d"},
                {"type": "other", "agent": "otro", "description": "d"},
            ],
            "adverseEffects": [{
                "name": "efecto",
                "system": "sistema",
                "frequency": "common",
                "type": "systemic",
                "action": "acción sintética",
                "critical": true,
            }],
        },
        "pharmacologicalProfile": {
            "administrationAndFood": {"summary": "s1", "detail": "d1"},
            "metabolismAndActivation": {"summary": "s2", "detail": "d2"},
            "durationAndHalfLife": {"summary": "s3", "detail": "d3"},
            "eliminationAndExcretion": {"summary": "s4", "detail": "d4"},
        },
        "sources": [
            {
                "id": "fuente-1",
                "title": "Fuente Principal",
                "url": "https://source.example/principal",
                "consultedOn": "2026-11-01",
                "revisedOn": "2026-11-10",
                "updatedOn": "2026-11-15",
            },
            {
                "id": "fuente-2",
                "title": "Fuente Secundaria",
                "url": "https://source.example/secundaria",
                "consultedOn": "2026-10-20",
                "revisedOn": null,
                "updatedOn": null,
            },
        ],
        "provenance": [
            {"sourceId": "fuente-1", "sourceSection": "sección 4.2", "path": "safety.interactions", "extractionMethod": "source_section"},
            {"sourceId": "fuente-2", "sourceSection": null, "path": "posology", "extractionMethod": "manual"},
        ],
        "review": {"status": "reviewed", "date": "2026-11-20", "reviewer": "revisor sintético"},
    })
}

#[test]
fn monograph_dto_exposes_every_section_and_nested_field() {
    let fixture = rich_monograph();
    let document: Monograph = serde_json::from_value(fixture.clone()).unwrap();

    assert_eq!(document.schema_version, "1.0.0");
    assert_eq!(document.id, "sustancia-sintetica");
    assert_eq!(document.name, "Sustancia Sintética");
    assert_eq!(document.sismed_aliases, ["alias uno", "alias dos"]);
    assert_eq!(document.atc.code, "N00X01");
    assert_eq!(document.atc.description, "grupo anatómico sintético");
    assert_eq!(document.therapeutic_group.atc_code, "N00X01");
    assert_eq!(document.therapeutic_group.associations.len(), 2);
    assert!(document.therapeutic_overview.len() > 300);
    assert_eq!(
        document.mechanism_of_action,
        "mecanismo sintético de acción"
    );

    assert_eq!(document.indications.len(), 3);
    assert_eq!(document.indications[0].kind, IndicationType::Primary);
    assert_eq!(document.indications[2].kind, IndicationType::OffLabel);
    assert_eq!(document.alerts.len(), 3);
    assert_eq!(document.alerts[0].severity, AlertSeverity::Informational);
    assert_eq!(document.alerts[2].severity, AlertSeverity::Critical);

    assert_eq!(document.posology.len(), 2);
    let full = &document.posology[0];
    assert_eq!(
        full.specific_indication.as_deref(),
        Some("indicación específica")
    );
    assert_eq!(full.maximum_frequency.as_deref(), Some("cada 8 horas"));
    assert_eq!(full.common_adjustments.as_deref(), Some("ajuste sintético"));
    assert_eq!(full.monitoring.as_deref(), Some("monitoreo sintético"));
    let sparse = &document.posology[1];
    assert_eq!(sparse.specific_indication, None);
    assert_eq!(sparse.maximum_frequency, None);

    assert_eq!(document.forms[0].concentration, "500 mg");
    assert_eq!(document.reference_specialties[0].country, "CO");

    let populations = &document.special_populations;
    assert_eq!(
        populations.pregnancy.status,
        PopulationStatus::Contraindicated
    );
    assert_eq!(
        populations.pregnancy.trimesters,
        [Trimester::First, Trimester::Second, Trimester::Third]
    );
    assert_eq!(populations.breastfeeding.status, PopulationStatus::NoData);
    assert_eq!(
        populations.pediatrics.status,
        PopulationStatus::DoseAdjustmentRequired
    );
    assert_eq!(
        populations.older_adults.status,
        PopulationStatus::NoAdjustment
    );
    assert_eq!(
        populations.renal_impairment.status,
        PopulationStatus::ReviewRequired
    );
    assert_eq!(
        populations.hepatic_impairment.status,
        PopulationStatus::NotRecommended
    );

    let safety = &document.safety;
    assert_eq!(safety.contraindications[0].category, "categoría");
    assert_eq!(safety.precautions, ["precaución uno", "precaución dos"]);
    assert_eq!(safety.interactions[0].kind, InteractionType::Drug);
    assert_eq!(safety.interactions[1].kind, InteractionType::Laboratory);
    assert_eq!(safety.interactions[2].kind, InteractionType::Other);
    let effect = &safety.adverse_effects[0];
    assert_eq!(effect.frequency, AdverseFrequency::Common);
    assert_eq!(effect.kind, AdverseEffectType::Systemic);
    assert_eq!(effect.action.as_deref(), Some("acción sintética"));
    assert_eq!(effect.critical, Some(true));

    let profile = &document.pharmacological_profile;
    assert_eq!(profile.administration_and_food.summary, "s1");
    assert_eq!(profile.metabolism_and_activation.detail, "d2");
    assert_eq!(profile.duration_and_half_life.summary, "s3");
    assert_eq!(profile.elimination_and_excretion.detail, "d4");

    assert_eq!(document.sources.len(), 2);
    let source = &document.sources[0];
    assert_eq!(source.id, "fuente-1");
    assert_eq!(source.consulted_on, "2026-11-01");
    assert_eq!(source.revised_on.as_deref(), Some("2026-11-10"));
    assert_eq!(source.updated_on.as_deref(), Some("2026-11-15"));
    assert_eq!(source.url, "https://source.example/principal");
    assert_eq!(document.sources[1].revised_on, None);

    assert_eq!(document.provenance.len(), 2);
    assert_eq!(
        document.provenance[0].source_section.as_deref(),
        Some("sección 4.2")
    );
    assert_eq!(
        document.provenance[0].extraction_method,
        ExtractionMethod::SourceSection
    );
    assert_eq!(
        document.provenance[1].extraction_method,
        ExtractionMethod::Manual
    );

    assert_eq!(document.review.status, ReviewStatus::Reviewed);
    assert_eq!(document.review.date.as_deref(), Some("2026-11-20"));
    assert_eq!(
        document.review.reviewer.as_deref(),
        Some("revisor sintético")
    );

    assert_eq!(serde_json::to_value(&document).unwrap(), fixture);
}

#[test]
fn empty_sections_and_catalog_context_round_trip_exactly() {
    let catalog = json!({
        "schemaVersion": "1.0.0",
        "registryCutoffDate": "2026-11-22",
        "medicalNotice": format!("aviso médico {}", "largo ".repeat(40)),
        "sourceSha256": "b".repeat(64),
    });
    let mut empty = rich_monograph();
    empty["indications"] = json!([]);
    empty["alerts"] = json!([]);
    empty["posology"] = json!([]);
    empty["forms"] = json!([]);
    empty["referenceSpecialties"] = json!([]);
    empty["sismedAliases"] = json!([]);
    empty["sources"] = json!([]);
    empty["provenance"] = json!([]);
    empty["safety"] = json!({
        "contraindications": [],
        "precautions": [],
        "interactions": [],
        "adverseEffects": [],
    });
    let envelope = json!({"catalog": catalog, "monograph": empty});

    let model: MonographResponse = serde_json::from_value(envelope.clone()).unwrap();
    assert!(model.monograph.indications.is_empty());
    assert!(model.monograph.sources.is_empty());
    assert!(model.monograph.safety.adverse_effects.is_empty());
    assert!(model.catalog.medical_notice.len() > 200);
    assert_eq!(model.catalog.source_sha256, "b".repeat(64));
    assert_eq!(model.catalog.registry_cutoff_date, "2026-11-22");

    assert_eq!(serde_json::to_value(&model).unwrap(), envelope);
}

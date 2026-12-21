use crate::components::identity::{
    domain::IdentityContext,
    repository::{AccessStore, SqliteAccessStore},
};
use crate::components::patients::adapters::inbound_profiles::run as ipc_run;
use crate::components::patients::adapters::inbound_profiles::*;
use crate::components::patients::{
    application::{EditBase, Result},
    domain::{CompletionStatus, Document, DocumentType, ProfilePatch},
};
use crate::tests::components::patients::test_support::{access, database};
use rusqlite::Connection;
use serde_json::json;

fn select(c: &mut Connection) {
    let access = access();
    let tx = c.transaction().unwrap();
    SqliteAccessStore
        .save_context(
            &tx,
            &IdentityContext {
                issuer: "https://synthetic.example".into(),
                subject: "synthetic".into(),
                user_id: access.context.user_id,
                selected_account_id: Some(access.context.account_id),
            },
        )
        .unwrap();
    tx.commit().unwrap();
}

#[test]
fn dto_rejects_unknown_fields_scope_injection_and_ambiguous_bases() {
    assert!(
        serde_json::from_value::<RegisterPatientRequest>(json!({
            "fullName":"Synthetic","accountId":"other"
        }))
        .is_err()
    );
    assert!(
        serde_json::from_value::<RegisterPatientRequest>(json!({
            "fullName":"Synthetic","sql":"DROP TABLE"
        }))
        .is_err()
    );
    // Present null is a clear, absence is a keep, and both must be expressible.
    let patch: PatientPatchRequest =
        serde_json::from_value(json!({"fullName":null,"birthDate":"1990-05-05"})).unwrap();
    assert!(patch.full_name.is_some() && patch.full_name.clone().flatten().is_none());
    assert!(patch.birth_date.clone().flatten().is_some());
    assert!(patch.phone_code.is_none());
    assert!(serde_json::from_value::<PatientPatchRequest>(json!({"birthDate":1.5})).is_err());

    for base in [
        json!({}),
        json!({"acceptedVersion":1,"operationId":"019a1234-0000-7000-8000-000000000001"}),
        json!({"acceptedVersion":0}),
    ] {
        let request = json!({"patientId":"019a1234-0000-7000-8000-000000000001","base":base,"patch":{"fullName":"X"}});
        let parsed: UpdatePatientProfileRequest =
            serde_json::from_value(request.clone()).unwrap_or_else(|_| panic!("{base}"));
        assert!(
            TryInto::<EditBase>::try_into(parsed.base).is_err(),
            "{base}"
        );
    }

    assert!(
        serde_json::from_value::<IdentifierInputRequest>(json!({
            "documentType":"national_id","documentNumber":"V-1"
        }))
        .is_err(),
        "identifiers require their id"
    );
}

#[test]
fn desktop_entry_requires_selection_and_writes_hide_internal_envelope() {
    let mut c = database();
    let request = RegisterPatientRequest {
        full_name: Some(Some("Paciente sintético".into())),
        birth_date: None,
        phone_code: Some(Some("+58".into())),
        phone: Some(Some("4140000000".into())),
        home_address: None,
        identification_basis: None,
        identifiers: Some(vec![IdentifierInputRequest {
            id: "019a1234-0000-7000-8000-000000000050".into(),
            issuing_country: None,
            document_type: "national_id".into(),
            document_number: "V-00.012-3".into(),
        }]),
    };
    assert_eq!(
        ipc_run(&mut c, |cases| {
            cases.register_patient_with_identifiers(
                data(&request).unwrap(),
                request
                    .identifiers
                    .clone()
                    .unwrap()
                    .into_iter()
                    .map(TryInto::try_into)
                    .collect::<Result<_>>()
                    .unwrap(),
            )
        })
        .unwrap_err()
        .code,
        "AUTHENTICATION_REQUIRED"
    );
    select(&mut c);

    let registered = ipc_run(&mut c, |cases| {
        cases.register_patient_with_identifiers(
            data(&request).unwrap(),
            request
                .identifiers
                .unwrap()
                .into_iter()
                .map(TryInto::try_into)
                .collect::<Result<_>>()
                .unwrap(),
        )
    })
    .unwrap();
    let value = serde_json::to_value(&registered).unwrap();
    assert_eq!(value["operationId"], registered.operation_id);
    assert_eq!(value["provisional"]["status"], "active");
    for field in [
        "payload",
        "permissionEpoch",
        "contractVersion",
        "semanticFingerprint",
        "deviceId",
        "accountId",
    ] {
        assert!(value.get(field).is_none(), "{field}");
    }
    let patient = registered.entity_key.as_str().unwrap().to_owned();

    let page = ipc_run(&mut c, |cases| {
        cases.list_patients(&patient_filter(ListPatientsRequest {
            q: Some("sintético".into()),
            status: None,
            completion_status: None,
            page: None,
            shows: None,
        })?)
    })
    .unwrap();
    assert_eq!(page.total, 1);
    assert!(page.items[0].accepted.is_none());

    let identifiers = ipc_run(&mut c, |cases| {
        cases.list_patient_identifiers(&patient.clone().try_into().unwrap())
    })
    .unwrap();
    assert_eq!(identifiers.len(), 1);
    assert_eq!(
        identifiers[0].visible().unwrap().document_number,
        "V-00.012-3"
    );

    // A present null clears the phone pair; an absent field keeps it.
    let patch: ProfilePatch = PatientPatchRequest {
        full_name: None,
        birth_date: Some(Some("1990-05-05".into())),
        phone_code: Some(None),
        phone: Some(None),
        home_address: None,
        identification_basis: None,
    }
    .try_into()
    .unwrap();
    let updated = ipc_run(&mut c, |cases| {
        cases.update_patient_profile(
            patient.clone().try_into().unwrap(),
            EditBase::LocalOperation {
                operation_id: registered.operation_id.clone().try_into().unwrap(),
            },
            patch,
        )
    })
    .unwrap();
    let state = updated.provisional["fullName"].clone();
    assert_eq!(updated.provisional["phone"], json!(null));
    let row = ipc_run(&mut c, |cases| {
        cases.get_patient(&patient.clone().try_into().unwrap())
    })
    .unwrap();
    assert_eq!(
        row.visible().unwrap().full_name.as_deref(),
        Some("Paciente sintético")
    );
    assert!(row.visible().unwrap().phone.is_none());
    let _ = state;

    // Completion from an accepted base is rejected for a purely local profile.
    assert_eq!(
        ipc_run(&mut c, |cases| {
            cases.set_patient_completion(
                patient.clone().try_into().unwrap(),
                EditBase::Accepted { version: 1 },
                CompletionStatus::Complete,
            )
        })
        .unwrap_err()
        .code,
        "VERSION_CONFLICT"
    );

    let added = ipc_run(&mut c, |cases| {
        cases.add_patient_identifier(
            patient.clone().try_into().unwrap(),
            Document::new("VE".into(), DocumentType::Passport, "P-9".into()).unwrap(),
        )
    })
    .unwrap();
    assert_eq!(added.entity_type, "patient_identifier");
}

#[test]
fn ve_legal_fields_school_id_birth_certificate_mrn_and_contact_restriction() {
    use crate::components::patients::adapters::{
        outbound::{ProfileRecord, save_profiles},
        projector::PatientsProjector,
    };
    use crate::components::sync::remote::{ChangeGroup, ChangeKind, EntityType, SyncChange, apply_groups};

    let mut c = database();
    select(&mut c);

    // Client cannot supply server-assigned medicalRecordNumber.
    assert!(
        serde_json::from_value::<RegisterPatientRequest>(json!({
            "fullName": "Menor VE",
            "medicalRecordNumber": "HC-999999"
        }))
        .is_err()
    );
    assert!(
        serde_json::from_value::<PatientPatchRequest>(json!({
            "medicalRecordNumber": "HC-999999"
        }))
        .is_err()
    );

    // Home address rejects blank and >500 chars.
    let too_long = "a".repeat(501);
    for invalid_addr in ["   ", too_long.as_str()] {
        let req = RegisterPatientRequest {
            full_name: Some(Some("Menor VE".into())),
            birth_date: Some(Some("2018-05-10".into())),
            phone_code: None,
            phone: None,
            home_address: Some(Some(invalid_addr.into())),
            identification_basis: Some(Some("own_document".into())),
            identifiers: None,
        };
        assert_eq!(
            ipc_run(&mut c, |cases| cases.register_patient(data(&req).unwrap()))
                .unwrap_err()
                .code,
            "VALIDATION_ERROR"
        );
    }

    // Contacts strictly allow only national_id and passport.
    assert!(
        Document::optional(
            Some("VE".into()),
            Some(DocumentType::SchoolId),
            Some("11800123456".into()),
        )
        .is_err()
    );
    assert!(
        Document::optional(
            Some("VE".into()),
            Some(DocumentType::BirthCertificate),
            Some("EV-25-0001".into()),
        )
        .is_err()
    );

    // Register offline with school_id, birth_certificate, and homeAddress; MRN starts null.
    let req: RegisterPatientRequest = serde_json::from_value(json!({
        "fullName": "Niña VE Sintética",
        "birthDate": "2017-03-15",
        "homeAddress": "Av. Bolívar, Valencia",
        "identificationBasis": "own_document",
        "identifiers": [
            {
                "id": "019a1234-0000-7000-8000-000000000061",
                "documentType": "school_id",
                "documentNumber": "11700123456"
            },
            {
                "id": "019a1234-0000-7000-8000-000000000062",
                "documentType": "birth_certificate",
                "documentNumber": "EV-25-0042"
            }
        ]
    }))
    .unwrap();
    let registered = ipc_run(&mut c, |cases| {
        cases.register_patient_with_identifiers(
            data(&req).unwrap(),
            req.identifiers
                .clone()
                .unwrap()
                .into_iter()
                .map(TryInto::try_into)
                .collect::<Result<_>>()
                .unwrap(),
        )
    })
    .unwrap();
    let patient_id = registered.entity_key.as_str().unwrap().to_owned();
    assert_eq!(registered.provisional["homeAddress"], "Av. Bolívar, Valencia");
    assert_eq!(registered.provisional["medicalRecordNumber"], json!(null));

    let local_row = ipc_run(&mut c, |cases| {
        cases.get_patient(&patient_id.clone().try_into().unwrap())
    })
    .unwrap();
    let dto = serde_json::to_value(&local_row).unwrap();
    assert_eq!(dto["provisional"]["state"]["homeAddress"], "Av. Bolívar, Valencia");
    assert_eq!(dto["provisional"]["state"]["medicalRecordNumber"], json!(null));

    let docs = ipc_run(&mut c, |cases| {
        cases.list_patient_identifiers(&patient_id.clone().try_into().unwrap())
    })
    .unwrap();
    let doc_types: Vec<&str> = docs
        .iter()
        .map(|d| d.visible().unwrap().document_type.as_str())
        .collect();
    assert!(doc_types.contains(&"school_id"));
    assert!(doc_types.contains(&"birth_certificate"));

    // Accept via sync projection with server-assigned HC-000001 and school_id identifier.
    let s = access().context;
    apply_groups(
        &mut c,
        &s,
        &[ChangeGroup {
            group_id: uuid::Uuid::now_v7().to_string().try_into().unwrap(),
            operation_id: uuid::Uuid::now_v7().to_string().try_into().unwrap(),
            accepted_at: "2026-12-21T12:00:00Z".into(),
            changes: vec![
                SyncChange {
                    entity_type: EntityType::PatientProfile,
                    entity_key: json!(patient_id),
                    entity_version: 1,
                    change_kind: ChangeKind::Upsert,
                    state: json!({
                        "accountId": s.account_id,
                        "patientId": patient_id,
                        "fullName": "Niña VE Sintética",
                        "birthDate": "2017-03-15",
                        "phoneCode": null,
                        "phone": null,
                        "homeAddress": "Av. Bolívar, Valencia",
                        "medicalRecordNumber": "HC-000001",
                        "identificationBasis": "own_document",
                        "completionStatus": "draft",
                        "status": "active",
                        "createdAt": "2026-12-21T12:00:00Z",
                        "updatedAt": "2026-12-21T12:00:00Z",
                        "version": 1
                    }),
                },
                SyncChange {
                    entity_type: EntityType::PatientIdentifier,
                    entity_key: json!("019a1234-0000-7000-8000-000000000063"),
                    entity_version: 1,
                    change_kind: ChangeKind::Upsert,
                    state: json!({
                        "id": "019a1234-0000-7000-8000-000000000063",
                        "patientId": patient_id,
                        "issuingCountry": "VE",
                        "documentType": "school_id",
                        "documentNumber": "11700999888",
                        "verificationStatus": "declared",
                        "createdAt": "2026-12-21T12:00:00Z",
                        "updatedAt": "2026-12-21T12:00:00Z",
                        "version": 1
                    }),
                },
            ],
        }],
        &PatientsProjector,
    )
    .unwrap();

    let accepted = ipc_run(&mut c, |cases| {
        cases.get_patient(&patient_id.clone().try_into().unwrap())
    })
    .unwrap();
    assert_eq!(
        accepted.accepted.as_ref().unwrap().state.medical_record_number.as_deref(),
        Some("HC-000001")
    );

    // Searchable by medical_record_number.
    let found = ipc_run(&mut c, |cases| {
        cases.list_patients(&patient_filter(ListPatientsRequest {
            q: Some("hc-000001".into()),
            status: None,
            completion_status: None,
            page: None,
            shows: None,
        })?)
    })
    .unwrap();
    assert_eq!(found.total, 1);

    // Mark the offline registration receipt accepted with server version 1.
    c.execute(
        "UPDATE sync_outbox SET status='accepted', result=?1 WHERE operation_id=?2",
        rusqlite::params![
            json!({"operationId":registered.operation_id,"status":"accepted","entityVersion":1,"state":null,"error":null}).to_string(),
            registered.operation_id
        ],
    )
    .unwrap();

    // Local edit preserves accepted medical_record_number and updates/clears homeAddress.
    let updated = ipc_run(&mut c, |cases| {
        cases.update_patient_profile(
            patient_id.clone().try_into().unwrap(),
            EditBase::Accepted { version: 1 },
            PatientPatchRequest {
                full_name: None,
                birth_date: None,
                phone_code: None,
                phone: None,
                home_address: Some(None),
                identification_basis: None,
            }
            .try_into()
            .unwrap(),
        )
    })
    .unwrap();
    assert_eq!(updated.provisional["homeAddress"], json!(null));
    let merged = ipc_run(&mut c, |cases| {
        cases.get_patient(&patient_id.clone().try_into().unwrap())
    })
    .unwrap();
    assert_eq!(
        merged.visible().unwrap().medical_record_number.as_deref(),
        Some("HC-000001")
    );
    assert!(merged.visible().unwrap().home_address.is_none());

    // Sanity check: save_profiles with direct ProfileRecord round-trips both columns.
    let tx = c.transaction().unwrap();
    save_profiles(
        &tx,
        &s,
        &ProfileRecord {
            patient_id: patient_id.clone(),
            full_name: Some("Niña VE Sintética".into()),
            birth_date: Some("2017-03-15".into()),
            phone_code: None,
            phone: None,
            home_address: Some("Calle Nueva 10".into()),
            medical_record_number: Some("HC-000001".into()),
            identification_basis: Some("own_document".into()),
            completion_status: "draft".into(),
            status: "active".into(),
            created_at: Some("2026-12-21T12:00:00Z".into()),
            updated_at: Some("2026-12-21T13:00:00Z".into()),
            version: 2,
        },
    )
    .unwrap();
    tx.commit().unwrap();
    let refreshed = ipc_run(&mut c, |cases| {
        cases.get_patient(&patient_id.try_into().unwrap())
    })
    .unwrap();
    assert_eq!(
        refreshed.accepted.unwrap().state.home_address.as_deref(),
        Some("Calle Nueva 10")
    );
}

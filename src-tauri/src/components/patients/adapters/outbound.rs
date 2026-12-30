//! Scoped storage only. Use cases own permission checks and the write transaction.
//! Reads bind all three scope fields. Writes use the caller's transaction.
//! Sources: https://docs.rs/rusqlite/0.40.2/rusqlite/struct.Statement.html#method.query_map
//! https://www.sqlite.org/lang_upsert.html (version guards keep newer rows).
use super::super::{
    application as app,
    domain::{PatientId, ProfileData},
};
use crate::shared_kernel::id::OperationContext;
use crate::{
    components::{
        identity::{
            domain::AccountAccess,
            repository::{AccessStore, SqliteAccessStore},
        },
        sync::{
            adapters::outbound::SqliteOperationStore, application::record_operation,
            domain::NewOperation,
        },
    },
    shared_kernel::{
        Clock, IdGenerator,
        id::{OperationId, canonical_uuid_v7},
    },
};
use rusqlite::{Connection, Transaction, params};
use serde_json::{Value, json};
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProfileRecord {
    pub patient_id: String,
    pub full_name: Option<String>,
    pub birth_date: Option<String>,
    pub phone_code: Option<String>,
    pub phone: Option<String>,
    pub home_address: Option<String>,
    pub medical_record_number: Option<String>,
    pub identification_basis: Option<String>,
    pub completion_status: String,
    pub status: String,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub version: i64,
}

fn profile_record_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<ProfileRecord> {
    Ok(ProfileRecord {
        patient_id: row.get(0)?,
        full_name: row.get(1)?,
        birth_date: row.get(2)?,
        phone_code: row.get(3)?,
        phone: row.get(4)?,
        home_address: row.get(5)?,
        medical_record_number: row.get(6)?,
        identification_basis: row.get(7)?,
        completion_status: row.get(8)?,
        status: row.get(9)?,
        created_at: row.get(10)?,
        updated_at: row.get(11)?,
        version: row.get(12)?,
    })
}

pub fn read_profiles(
    connection: &Connection,
    scope: &OperationContext,
) -> rusqlite::Result<Vec<ProfileRecord>> {
    let mut query = connection.prepare("SELECT patient_id,full_name,birth_date,phone_code,phone,home_address,medical_record_number,identification_basis,completion_status,status,created_at,updated_at,version FROM patient_profile_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 ORDER BY patient_id")?;
    query
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str()
            ],
            profile_record_from_row,
        )?
        .collect()
}

pub fn read_profile_by_id(
    connection: &Connection,
    scope: &OperationContext,
    patient_id: &str,
) -> rusqlite::Result<Option<ProfileRecord>> {
    use rusqlite::OptionalExtension as _;

    connection
        .query_row(
            "SELECT patient_id,full_name,birth_date,phone_code,phone,home_address,medical_record_number,identification_basis,completion_status,status,created_at,updated_at,version FROM patient_profile_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND patient_id=?4",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                patient_id
            ],
            profile_record_from_row,
        )
        .optional()
}

pub fn save_profiles(
    transaction: &Transaction<'_>,
    scope: &OperationContext,
    record: &ProfileRecord,
) -> rusqlite::Result<()> {
    transaction.execute("INSERT INTO patient_profile_view (account_id,user_id,device_id,patient_id,full_name,birth_date,phone_code,phone,home_address,medical_record_number,identification_basis,completion_status,status,created_at,updated_at,version) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16) ON CONFLICT(account_id,user_id,device_id,patient_id) DO UPDATE SET full_name=excluded.full_name,birth_date=excluded.birth_date,phone_code=excluded.phone_code,phone=excluded.phone,home_address=excluded.home_address,medical_record_number=excluded.medical_record_number,identification_basis=excluded.identification_basis,completion_status=excluded.completion_status,status=excluded.status,created_at=excluded.created_at,updated_at=excluded.updated_at,version=excluded.version WHERE excluded.version > patient_profile_view.version",
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            record.patient_id,
            record.full_name,
            record.birth_date,
            record.phone_code,
            record.phone,
            record.home_address,
            record.medical_record_number,
            record.identification_basis,
            record.completion_status,
            record.status,
            record.created_at,
            record.updated_at,
            record.version
        ])?;

    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IdentifierRecord {
    pub identifier_id: String,
    pub patient_id: String,
    pub issuing_country: String,
    pub document_type: String,
    pub document_number: String,
    pub verification_status: String,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub version: i64,
}

pub fn read_identifiers(
    connection: &Connection,
    scope: &OperationContext,
) -> rusqlite::Result<Vec<IdentifierRecord>> {
    let mut query = connection.prepare("SELECT identifier_id,patient_id,issuing_country,document_type,document_number,verification_status,created_at,updated_at,version FROM patient_identifier_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 ORDER BY identifier_id")?;
    query
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str()
            ],
            |row| {
                Ok(IdentifierRecord {
                    identifier_id: row.get(0)?,
                    patient_id: row.get(1)?,
                    issuing_country: row.get(2)?,
                    document_type: row.get(3)?,
                    document_number: row.get(4)?,
                    verification_status: row.get(5)?,
                    created_at: row.get(6)?,
                    updated_at: row.get(7)?,
                    version: row.get(8)?,
                })
            },
        )?
        .collect()
}

pub fn save_identifiers(
    transaction: &Transaction<'_>,
    scope: &OperationContext,
    record: &IdentifierRecord,
) -> rusqlite::Result<()> {
    transaction.execute("INSERT INTO patient_identifier_view (account_id,user_id,device_id,identifier_id,patient_id,issuing_country,document_type,document_number,verification_status,created_at,updated_at,version) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12) ON CONFLICT(account_id,user_id,device_id,identifier_id) DO UPDATE SET patient_id=excluded.patient_id,issuing_country=excluded.issuing_country,document_type=excluded.document_type,document_number=excluded.document_number,verification_status=excluded.verification_status,created_at=excluded.created_at,updated_at=excluded.updated_at,version=excluded.version WHERE excluded.version > patient_identifier_view.version",
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            record.identifier_id,
            record.patient_id,
            record.issuing_country,
            record.document_type,
            record.document_number,
            record.verification_status,
            record.created_at,
            record.updated_at,
            record.version
        ])?;

    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ContactRecord {
    pub contact_person_id: String,
    pub full_name: String,
    pub phone_code: Option<String>,
    pub phone: Option<String>,
    pub issuing_country: Option<String>,
    pub document_type: Option<String>,
    pub document_number: Option<String>,
    pub status: String,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub version: i64,
}

pub fn read_contacts(
    connection: &Connection,
    scope: &OperationContext,
) -> rusqlite::Result<Vec<ContactRecord>> {
    let mut query = connection.prepare("SELECT contact_person_id,full_name,phone_code,phone,issuing_country,document_type,document_number,status,created_at,updated_at,version FROM contact_person_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 ORDER BY contact_person_id")?;
    query
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str()
            ],
            |row| {
                Ok(ContactRecord {
                    contact_person_id: row.get(0)?,
                    full_name: row.get(1)?,
                    phone_code: row.get(2)?,
                    phone: row.get(3)?,
                    issuing_country: row.get(4)?,
                    document_type: row.get(5)?,
                    document_number: row.get(6)?,
                    status: row.get(7)?,
                    created_at: row.get(8)?,
                    updated_at: row.get(9)?,
                    version: row.get(10)?,
                })
            },
        )?
        .collect()
}

pub fn save_contacts(
    transaction: &Transaction<'_>,
    scope: &OperationContext,
    record: &ContactRecord,
) -> rusqlite::Result<()> {
    transaction.execute("INSERT INTO contact_person_view (account_id,user_id,device_id,contact_person_id,full_name,phone_code,phone,issuing_country,document_type,document_number,status,created_at,updated_at,version) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14) ON CONFLICT(account_id,user_id,device_id,contact_person_id) DO UPDATE SET full_name=excluded.full_name,phone_code=excluded.phone_code,phone=excluded.phone,issuing_country=excluded.issuing_country,document_type=excluded.document_type,document_number=excluded.document_number,status=excluded.status,created_at=excluded.created_at,updated_at=excluded.updated_at,version=excluded.version WHERE excluded.version > contact_person_view.version",
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            record.contact_person_id,
            record.full_name,
            record.phone_code,
            record.phone,
            record.issuing_country,
            record.document_type,
            record.document_number,
            record.status,
            record.created_at,
            record.updated_at,
            record.version
        ])?;

    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RelationshipRecord {
    pub patient_id: String,
    pub contact_person_id: String,
    pub relationship_kind: String,
    pub is_responsible_contact: bool,
    pub representation_status: String,
    pub verified_at: Option<String>,
    pub verified_by_user_id: Option<String>,
    pub valid_from: String,
    pub valid_until: Option<String>,
    pub status: String,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub version: i64,
}

pub fn read_relationships(
    connection: &Connection,
    scope: &OperationContext,
) -> rusqlite::Result<Vec<RelationshipRecord>> {
    let mut query = connection.prepare("SELECT patient_id,contact_person_id,relationship_kind,is_responsible_contact,representation_status,verified_at,verified_by_user_id,valid_from,valid_until,status,created_at,updated_at,version FROM patient_contact_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 ORDER BY patient_id,contact_person_id")?;
    query
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str()
            ],
            |row| {
                Ok(RelationshipRecord {
                    patient_id: row.get(0)?,
                    contact_person_id: row.get(1)?,
                    relationship_kind: row.get(2)?,
                    is_responsible_contact: row.get(3)?,
                    representation_status: row.get(4)?,
                    verified_at: row.get(5)?,
                    verified_by_user_id: row.get(6)?,
                    valid_from: row.get(7)?,
                    valid_until: row.get(8)?,
                    status: row.get(9)?,
                    created_at: row.get(10)?,
                    updated_at: row.get(11)?,
                    version: row.get(12)?,
                })
            },
        )?
        .collect()
}

pub fn save_relationships(
    transaction: &Transaction<'_>,
    scope: &OperationContext,
    record: &RelationshipRecord,
) -> rusqlite::Result<()> {
    transaction.execute("INSERT INTO patient_contact_view (account_id,user_id,device_id,patient_id,contact_person_id,relationship_kind,is_responsible_contact,representation_status,verified_at,verified_by_user_id,valid_from,valid_until,status,created_at,updated_at,version) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16) ON CONFLICT(account_id,user_id,device_id,patient_id,contact_person_id) DO UPDATE SET relationship_kind=excluded.relationship_kind,is_responsible_contact=excluded.is_responsible_contact,representation_status=excluded.representation_status,verified_at=excluded.verified_at,verified_by_user_id=excluded.verified_by_user_id,valid_from=excluded.valid_from,valid_until=excluded.valid_until,status=excluded.status,created_at=excluded.created_at,updated_at=excluded.updated_at,version=excluded.version WHERE excluded.version > patient_contact_view.version",
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            record.patient_id,
            record.contact_person_id,
            record.relationship_kind,
            record.is_responsible_contact,
            record.representation_status,
            record.verified_at,
            record.verified_by_user_id,
            record.valid_from,
            record.valid_until,
            record.status,
            record.created_at,
            record.updated_at,
            record.version
        ])?;

    Ok(())
}

/// JSON strings hold the exact payload, dependencies, and local state.
/// Operation receipts and permission epochs belong to sync, not this record.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalChange {
    pub operation_id: String,
    pub entity_type: String,
    pub patient_id: Option<String>,
    pub identifier_id: Option<String>,
    pub contact_person_id: Option<String>,
    pub action: String,
    pub expected_version: i64,
    pub base_operation_id: Option<String>,
    pub depends_on: String,
    pub payload: String,
    pub draft: String,
    pub created_at: i64,
}

pub fn read_identifiers_for_patient(
    connection: &Connection,
    scope: &OperationContext,
    patient_id: &str,
) -> rusqlite::Result<Vec<IdentifierRecord>> {
    let mut query = connection.prepare("SELECT identifier_id,patient_id,issuing_country,document_type,document_number,verification_status,created_at,updated_at,version FROM patient_identifier_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND patient_id=?4 ORDER BY identifier_id")?;
    query
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                patient_id
            ],
            |row| {
                Ok(IdentifierRecord {
                    identifier_id: row.get(0)?,
                    patient_id: row.get(1)?,
                    issuing_country: row.get(2)?,
                    document_type: row.get(3)?,
                    document_number: row.get(4)?,
                    verification_status: row.get(5)?,
                    created_at: row.get(6)?,
                    updated_at: row.get(7)?,
                    version: row.get(8)?,
                })
            },
        )?
        .collect()
}

pub fn read_contact_by_id(
    connection: &Connection,
    scope: &OperationContext,
    contact_person_id: &str,
) -> rusqlite::Result<Option<ContactRecord>> {
    use rusqlite::OptionalExtension as _;

    connection
        .query_row(
            "SELECT contact_person_id,full_name,phone_code,phone,issuing_country,document_type,document_number,status,created_at,updated_at,version FROM contact_person_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND contact_person_id=?4",
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                contact_person_id
            ],
            |row| {
                Ok(ContactRecord {
                    contact_person_id: row.get(0)?,
                    full_name: row.get(1)?,
                    phone_code: row.get(2)?,
                    phone: row.get(3)?,
                    issuing_country: row.get(4)?,
                    document_type: row.get(5)?,
                    document_number: row.get(6)?,
                    status: row.get(7)?,
                    created_at: row.get(8)?,
                    updated_at: row.get(9)?,
                    version: row.get(10)?,
                })
            },
        )
        .optional()
}

fn relationship_record_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<RelationshipRecord> {
    Ok(RelationshipRecord {
        patient_id: row.get(0)?,
        contact_person_id: row.get(1)?,
        relationship_kind: row.get(2)?,
        is_responsible_contact: row.get(3)?,
        representation_status: row.get(4)?,
        verified_at: row.get(5)?,
        verified_by_user_id: row.get(6)?,
        valid_from: row.get(7)?,
        valid_until: row.get(8)?,
        status: row.get(9)?,
        created_at: row.get(10)?,
        updated_at: row.get(11)?,
        version: row.get(12)?,
    })
}

pub fn read_relationships_for_patient(
    connection: &Connection,
    scope: &OperationContext,
    patient_id: &str,
) -> rusqlite::Result<Vec<RelationshipRecord>> {
    let mut query = connection.prepare("SELECT patient_id,contact_person_id,relationship_kind,is_responsible_contact,representation_status,verified_at,verified_by_user_id,valid_from,valid_until,status,created_at,updated_at,version FROM patient_contact_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND patient_id=?4 ORDER BY contact_person_id")?;
    query
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                patient_id
            ],
            relationship_record_from_row,
        )?
        .collect()
}

pub fn read_relationships_for_contact(
    connection: &Connection,
    scope: &OperationContext,
    contact_person_id: &str,
) -> rusqlite::Result<Vec<RelationshipRecord>> {
    let mut query = connection.prepare("SELECT patient_id,contact_person_id,relationship_kind,is_responsible_contact,representation_status,verified_at,verified_by_user_id,valid_from,valid_until,status,created_at,updated_at,version FROM patient_contact_view WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND contact_person_id=?4 ORDER BY patient_id")?;
    query
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str(),
                contact_person_id
            ],
            relationship_record_from_row,
        )?
        .collect()
}

fn local_change_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<LocalChange> {
    Ok(LocalChange {
        operation_id: row.get(0)?,
        entity_type: row.get(1)?,
        patient_id: row.get(2)?,
        identifier_id: row.get(3)?,
        contact_person_id: row.get(4)?,
        action: row.get(5)?,
        expected_version: row.get(6)?,
        base_operation_id: row.get(7)?,
        depends_on: row.get(8)?,
        payload: row.get(9)?,
        draft: row.get(10)?,
        created_at: row.get(11)?,
    })
}

pub(super) fn read_local_changes_for_patient_entity(
    c: &Connection,
    s: &OperationContext,
    patient_id: &str,
    entity_type: &str,
) -> app::Result<Vec<LocalChange>> {
    let mut query = c
        .prepare("SELECT operation_id,entity_type,patient_id,identifier_id,contact_person_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at FROM patient_local WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND entity_type=?4 AND patient_id=?5 ORDER BY expected_version,operation_id")
        .map_err(storage_error)?;
    query
        .query_map(
            params![
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str(),
                entity_type,
                patient_id
            ],
            local_change_from_row,
        )
        .map_err(storage_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(storage_error)
}

pub(super) fn read_local_changes_for_contact_entity(
    c: &Connection,
    s: &OperationContext,
    contact_person_id: &str,
    entity_type: &str,
) -> app::Result<Vec<LocalChange>> {
    let mut query = c
        .prepare("SELECT operation_id,entity_type,patient_id,identifier_id,contact_person_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at FROM patient_local WHERE account_id=?1 AND user_id=?2 AND device_id=?3 AND entity_type=?4 AND contact_person_id=?5 ORDER BY expected_version,operation_id")
        .map_err(storage_error)?;
    query
        .query_map(
            params![
                s.account_id.as_str(),
                s.user_id.as_str(),
                s.device_id.as_str(),
                entity_type,
                contact_person_id
            ],
            local_change_from_row,
        )
        .map_err(storage_error)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(storage_error)
}

pub fn read_local_changes(
    connection: &Connection,
    scope: &OperationContext,
) -> rusqlite::Result<Vec<LocalChange>> {
    let mut query = connection.prepare("SELECT operation_id,entity_type,patient_id,identifier_id,contact_person_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at FROM patient_local WHERE account_id=?1 AND user_id=?2 AND device_id=?3 ORDER BY created_at,operation_id")?;
    query
        .query_map(
            params![
                scope.account_id.as_str(),
                scope.user_id.as_str(),
                scope.device_id.as_str()
            ],
            |row| {
                Ok(LocalChange {
                    operation_id: row.get(0)?,
                    entity_type: row.get(1)?,
                    patient_id: row.get(2)?,
                    identifier_id: row.get(3)?,
                    contact_person_id: row.get(4)?,
                    action: row.get(5)?,
                    expected_version: row.get(6)?,
                    base_operation_id: row.get(7)?,
                    depends_on: row.get(8)?,
                    payload: row.get(9)?,
                    draft: row.get(10)?,
                    created_at: row.get(11)?,
                })
            },
        )?
        .collect()
}

/// Append inside the use case's transaction, alongside record_operation.
/// Source: https://docs.rs/rusqlite/0.40.2/rusqlite/struct.Transaction.html
pub fn insert_local_change(
    transaction: &Transaction<'_>,
    scope: &OperationContext,
    record: &LocalChange,
) -> rusqlite::Result<()> {
    transaction.execute("INSERT INTO patient_local (account_id,user_id,device_id,operation_id,entity_type,patient_id,identifier_id,contact_person_id,action,expected_version,base_operation_id,depends_on,payload,draft,created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)",
        params![
            scope.account_id.as_str(),
            scope.user_id.as_str(),
            scope.device_id.as_str(),
            record.operation_id,
            record.entity_type,
            record.patient_id,
            record.identifier_id,
            record.contact_person_id,
            record.action,
            record.expected_version,
            record.base_operation_id,
            record.depends_on,
            record.payload,
            record.draft,
            record.created_at
        ])?;

    Ok(())
}

pub struct SqlitePatientRepository<'a> {
    pub connection: &'a mut Connection,
}

fn storage_error(_: rusqlite::Error) -> app::PatientsError {
    app::PatientsError::new(
        "INTERNAL_ERROR",
        "datos locales de pacientes no disponibles",
    )
}

fn missing() -> app::PatientsError {
    app::PatientsError::new("NOT_FOUND", "paciente no disponible en este ámbito")
}

fn current_access(c: &Connection, access: &AccountAccess, action: Option<&str>) -> app::Result<()> {
    let s = &access.context;
    let current = SqliteAccessStore
        .access(c, &s.account_id, &s.user_id, &s.device_id)?
        .ok_or_else(|| app::PatientsError::new("PERMISSION_DENIED", "no hay permiso local"))?;
    app::require_read(&current)?;

    if current.context.permission_epoch != s.permission_epoch {
        return Err(app::PatientsError::new(
            "PERMISSION_DENIED",
            "los permisos locales cambiaron",
        ));
    }

    if let Some(action) = action {
        app::require_write(&current, action)?;
    }

    Ok(())
}

fn new_profile(patient_id: String, data: &ProfileData) -> app::ProfileState {
    app::ProfileState {
        patient_id,
        full_name: data.full_name.clone(),
        birth_date: data.birth_date.clone(),
        phone_code: data.phone.as_ref().map(|p| p.code().into()),
        phone: data.phone.as_ref().map(|p| p.number().into()),
        home_address: data.home_address.clone(),
        medical_record_number: None,
        identification_basis: data.identification_basis.map(|v| v.as_str().into()),
        completion_status: "draft".into(),
        status: "active".into(),
    }
}

fn profile_state(record: ProfileRecord) -> app::ProfileState {
    app::ProfileState {
        patient_id: record.patient_id,
        full_name: record.full_name,
        birth_date: record.birth_date,
        phone_code: record.phone_code,
        phone: record.phone,
        home_address: record.home_address,
        medical_record_number: record.medical_record_number,
        identification_basis: record.identification_basis,
        completion_status: record.completion_status,
        status: record.status,
    }
}

fn operation_view(
    c: &Connection,
    s: &OperationContext,
    local: &LocalChange,
) -> app::Result<app::OperationView> {
    let result = SqliteOperationStore.operation_result(
        c,
        s,
        &OperationId::try_from(local.operation_id.clone())?,
    )?;
    let mut view = app::OperationView {
        operation_id: local.operation_id.clone(),
        depends_on: serde_json::from_str(&local.depends_on)
            .map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?,
        status: "review_required".into(),
        error: None,
    };

    if let Some(result) = result {
        view.status = if result.review_code.is_some() {
            "review_required"
        } else {
            result.status.as_str()
        }
        .into();

        view.error = result
            .result
            .as_ref()
            .and_then(|v| v.get("error"))
            .and_then(|e| e.get("code"))
            .and_then(Value::as_str)
            .map(str::to_owned);
    }

    Ok(view)
}

fn profile_rows(
    c: &Connection,
    s: &OperationContext,
) -> app::Result<Vec<app::EntityRow<app::ProfileState>>> {
    let mut rows = BTreeMap::new();

    for record in read_profiles(c, s).map_err(storage_error)? {
        let version = record.version;
        let state = profile_state(record);
        rows.insert(
            state.patient_id.clone(),
            app::EntityRow {
                accepted: Some(app::Accepted { state, version }),
                provisional: None,
                operations: vec![],
            },
        );
    }

    for local in intents::profile_changes(c, s)? {
        let mut state: app::ProfileState = serde_json::from_str(&local.draft)
            .map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?;
        let accepted_version = rows
            .get(&state.patient_id)
            .and_then(|r| r.accepted.as_ref().map(|a| a.version));
        let row = rows
            .entry(state.patient_id.clone())
            .or_insert_with(|| app::EntityRow {
                accepted: None,
                provisional: None,
                operations: vec![],
            });
        if state.medical_record_number.is_none()
            && let Some(mrn) = row
                .accepted
                .as_ref()
                .and_then(|a| a.state.medical_record_number.clone())
        {
            state.medical_record_number = Some(mrn);
        }
        row.operations.push(operation_view(c, s, &local)?);
        if !intents::confirmed(c, s, accepted_version, &local)? {
            row.provisional = Some(app::Provisional {
                state,
                operation_id: local.operation_id,
                expected_version: local.expected_version,
            });
        }
    }

    Ok(rows.into_values().collect())
}

pub(super) fn profile_row_by_id(
    c: &Connection,
    s: &OperationContext,
    patient_id: &str,
) -> app::Result<Option<app::EntityRow<app::ProfileState>>> {
    let accepted = read_profile_by_id(c, s, patient_id)
        .map_err(storage_error)?
        .map(|record| {
            let version = record.version;
            app::Accepted {
                state: profile_state(record),
                version,
            }
        });
    let accepted_version = accepted.as_ref().map(|a| a.version);
    let locals = read_local_changes_for_patient_entity(c, s, patient_id, "patient_profile")?;
    if accepted.is_none() && locals.is_empty() {
        return Ok(None);
    }

    let mut row = app::EntityRow {
        accepted,
        provisional: None,
        operations: vec![],
    };
    for local in locals {
        let mut state: app::ProfileState = serde_json::from_str(&local.draft)
            .map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?;
        if state.medical_record_number.is_none()
            && let Some(mrn) = row
                .accepted
                .as_ref()
                .and_then(|a| a.state.medical_record_number.clone())
        {
            state.medical_record_number = Some(mrn);
        }
        row.operations.push(operation_view(c, s, &local)?);
        if !intents::confirmed(c, s, accepted_version, &local)? {
            row.provisional = Some(app::Provisional {
                state,
                operation_id: local.operation_id,
                expected_version: local.expected_version,
            });
        }
    }

    Ok(Some(row))
}

#[path = "directory.rs"]
mod directory;

#[path = "intents.rs"]
mod intents;

#[path = "documents.rs"]
mod documents;

#[path = "outbound_contacts.rs"]
mod contacts;

#[path = "outbound_relationships.rs"]
mod relationships;

struct PreparedChange {
    entity_type: &'static str,
    patient_id: Option<String>,
    identifier_id: Option<String>,
    contact_person_id: Option<String>,
    key: Value,
    draft: Value,
    payload: Value,
    base: intents::EditContext,
}

impl PreparedChange {
    fn profile(
        state: app::ProfileState,
        payload: Value,
        base: intents::EditContext,
    ) -> app::Result<Self> {
        Ok(Self {
            entity_type: "patient_profile",
            patient_id: Some(state.patient_id.clone()),
            identifier_id: None,
            contact_person_id: None,
            key: json!(state.patient_id),
            draft: serde_json::to_value(state)
                .map_err(|_| storage_error(rusqlite::Error::InvalidQuery))?,
            payload,
            base,
        })
    }
}

fn profile_data(state: &app::ProfileState) -> app::Result<ProfileData> {
    Ok(ProfileData {
        full_name: state.full_name.clone(),
        birth_date: state.birth_date.clone(),
        phone: super::super::domain::Phone::optional(
            state.phone_code.clone(),
            state.phone.clone(),
        )?,
        home_address: state.home_address.clone(),
        identification_basis: state
            .identification_basis
            .as_deref()
            .map(TryInto::try_into)
            .transpose()?,
    })
}

fn patch_payload(patch: &super::super::domain::ProfilePatch) -> Value {
    use super::super::domain::FieldChange;
    let mut fields = serde_json::Map::new();

    for (name, change) in [
        ("fullName", &patch.full_name),
        ("birthDate", &patch.birth_date),
        ("phoneCode", &patch.phone_code),
        ("phone", &patch.phone),
        ("homeAddress", &patch.home_address),
    ] {
        match change {
            FieldChange::Keep => {}
            FieldChange::Clear => {
                fields.insert(name.into(), Value::Null);
            }
            FieldChange::Set(value) => {
                fields.insert(name.into(), json!(value));
            }
        }
    }

    match patch.identification_basis {
        FieldChange::Keep => {}
        FieldChange::Clear => {
            fields.insert("identificationBasis".into(), Value::Null);
        }
        FieldChange::Set(value) => {
            fields.insert("identificationBasis".into(), json!(value.as_str()));
        }
    }

    Value::Object(fields)
}

fn prepare_change(
    c: &Connection,
    s: &OperationContext,
    mutation: app::PatientMutation,
    ids: &impl IdGenerator,
    now: i64,
) -> app::Result<PreparedChange> {
    if matches!(
        mutation,
        app::PatientMutation::CreateContact { .. }
            | app::PatientMutation::UpdateContact { .. }
            | app::PatientMutation::SetContactStatus { .. }
    ) {
        return contacts::prepare(c, s, mutation, ids, now);
    }

    if matches!(
        mutation,
        app::PatientMutation::CreateRelationship { .. }
            | app::PatientMutation::UpdateRelationship { .. }
            | app::PatientMutation::SetRelationshipStatus { .. }
    ) {
        return relationships::prepare(c, s, mutation, now);
    }

    let (patient, base) = match &mutation {
        app::PatientMutation::Register {
            profile,
            identifiers,
        } => {
            let id = ids.new_id().to_string();
            canonical_uuid_v7(&id)?;
            let state = new_profile(id.clone(), profile);
            let mut payload = json!({"fullName":state.full_name,"birthDate":state.birth_date,"phoneCode":state.phone_code,"phone":state.phone,"identificationBasis":state.identification_basis});
            if let Some(address) = &state.home_address {
                payload["homeAddress"] = json!(address);
            }

            if !identifiers.is_empty() {
                let documents: Vec<_>=identifiers.iter().map(|d| { let id=ids.new_id().to_string(); canonical_uuid_v7(&id)?; Ok(json!({"id":id,"issuingCountry":d.issuing_country(),"documentType":d.document_type().as_str(),"documentNumber":d.number()})) }).collect::<app::Result<_>>()?;
                payload["identifiers"] = json!(documents);
            }

            return PreparedChange::profile(
                state,
                payload,
                intents::EditContext {
                    version: 0,
                    operation_id: None,
                    depends_on: vec![],
                },
            );
        }
        app::PatientMutation::AddIdentifier { patient, document } => {
            return documents::prepare_add(c, s, patient, document, ids);
        }
        app::PatientMutation::Update { patient, base, .. }
        | app::PatientMutation::SetStatus { patient, base, .. }
        | app::PatientMutation::SetCompletion { patient, base, .. } => (patient, base),
        _ => unreachable!(),
    };
    let row = profile_rows(c, s)?
        .into_iter()
        .find(|r| {
            r.visible()
                .is_some_and(|v| v.patient_id == patient.as_str())
        })
        .ok_or_else(missing)?;
    let mut base = intents::edit_base(&row, base)?;
    let original = row.visible().ok_or_else(missing)?;
    let mut state = original.clone();
    let explicit_completion = matches!(&mutation, app::PatientMutation::SetCompletion { .. });
    let payload = match mutation {
        app::PatientMutation::Update { patch, .. } => {
            let data = patch.apply(&profile_data(original)?)?;
            let profile = new_profile(original.patient_id.clone(), &data);
            state.full_name = profile.full_name;
            state.birth_date = profile.birth_date;
            state.phone_code = profile.phone_code;
            state.phone = profile.phone;
            state.home_address = profile.home_address;
            state.identification_basis = profile.identification_basis;
            patch_payload(&patch)
        }
        app::PatientMutation::SetStatus { status, .. } => {
            state.status = status.as_str().into();
            json!({"status":status.as_str()})
        }
        app::PatientMutation::SetCompletion { completion, .. } => {
            state.completion_status = completion.as_str().into();
            json!({"completionStatus":completion.as_str()})
        }
        app::PatientMutation::Register { .. }
        | app::PatientMutation::AddIdentifier { .. }
        | app::PatientMutation::CreateContact { .. }
        | app::PatientMutation::UpdateContact { .. }
        | app::PatientMutation::SetContactStatus { .. }
        | app::PatientMutation::CreateRelationship { .. }
        | app::PatientMutation::UpdateRelationship { .. }
        | app::PatientMutation::SetRelationshipStatus { .. } => unreachable!(),
    };

    if &state == original {
        return Err(app::PatientsError::new(
            "NO_CHANGES",
            "la ficha no tiene cambios",
        ));
    }

    if state.completion_status == "complete" {
        let (valid, dependencies) = documents::completion_support(c, s, &state, now)?;

        if !valid {
            let code = if explicit_completion {
                "VALIDATION_ERROR"
            } else {
                "COMPLETENESS_CONFLICT"
            };
            let mut error = app::PatientsError::new(
                code,
                "faltan requisitos de la ficha completa; use draft para retirarlos",
            );
            error.affected_patient_ids.push(state.patient_id.clone());

            return Err(error);
        }

        for id in dependencies {
            if !base.depends_on.contains(&id) {
                base.depends_on.push(id);
            }
        }

        if base.depends_on.len() > 8 {
            return Err(app::PatientsError::new(
                "VALIDATION_ERROR",
                "la operación excede ocho dependencias",
            ));
        }
    }

    PreparedChange::profile(state, payload, base)
}

impl app::PatientRepository for SqlitePatientRepository<'_> {
    fn identifiers(
        &mut self,
        access: &AccountAccess,
        patient: &PatientId,
    ) -> app::Result<Vec<app::EntityRow<app::IdentifierState>>> {
        let tx = self.connection.transaction().map_err(storage_error)?;
        current_access(&tx, access, None)?;

        if profile_row_by_id(&tx, &access.context, patient.as_str())?.is_none() {
            return Err(missing());
        }

        let rows = documents::rows_for_patient(&tx, &access.context, patient.as_str())?;
        tx.commit().map_err(storage_error)?;

        Ok(rows)
    }

    fn directory(
        &mut self,
        access: &AccountAccess,
        filter: &app::PatientDirectoryFilter,
    ) -> app::Result<app::PatientDirectoryPage> {
        let tx = self.connection.transaction().map_err(storage_error)?;
        current_access(&tx, access, None)?;
        let page = directory::query_directory(&tx, &access.context, filter)?;
        tx.commit().map_err(storage_error)?;
        Ok(page)
    }

    fn profiles(
        &mut self,
        access: &AccountAccess,
        filter: &app::PatientFilter,
    ) -> app::Result<app::PatientPage> {
        let tx = self.connection.transaction().map_err(storage_error)?;
        current_access(&tx, access, None)?;
        // Merge the scope before paging so local drafts take part in search.
        // Large scopes will need indexed search over accepted and local data.
        let rows = profile_rows(&tx, &access.context)?;
        let identifiers = documents::rows(&tx, &access.context)?;
        let q = filter.q.as_deref().unwrap_or("").to_lowercase();
        let rows: Vec<_> = rows
            .into_iter()
            .filter(|row| {
                row.visible().is_some_and(|state| {
                    filter.status.is_none_or(|v| state.status == v.as_str())
                        && filter
                            .completion_status
                            .is_none_or(|v| state.completion_status == v.as_str())
                        && (q.is_empty()
                            || [
                                &state.full_name,
                                &state.phone_code,
                                &state.phone,
                                &state.medical_record_number,
                            ]
                                .into_iter()
                                .flatten()
                                .any(|v| v.to_lowercase().contains(&q))
                            || identifiers.iter().any(|r| {
                                r.visible().is_some_and(|d| {
                                    d.patient_id == state.patient_id
                                        && d.document_number.to_lowercase().contains(&q)
                                })
                            }))
                })
            })
            .collect();
        let total = rows.len();
        let offset = filter
            .page
            .checked_sub(1)
            .and_then(|p| p.checked_mul(filter.shows))
            .ok_or_else(|| app::PatientsError::new("VALIDATION_ERROR", "página inválida"))?;
        let items = rows.into_iter().skip(offset).take(filter.shows).collect();
        tx.commit().map_err(storage_error)?;

        Ok(app::PatientPage { items, total })
    }

    fn contacts(
        &mut self,
        access: &AccountAccess,
        filter: &app::ContactFilter,
    ) -> app::Result<app::ContactPage> {
        let tx = self.connection.transaction().map_err(storage_error)?;
        current_access(&tx, access, None)?;
        let rows = contacts::rows(&tx, &access.context)?;
        let q = filter.q.as_deref().unwrap_or("").to_lowercase();
        let rows: Vec<_> = rows
            .into_iter()
            .filter(|row| {
                row.visible().is_some_and(|state| {
                    filter.status.is_none_or(|v| state.status == v.as_str())
                        && (q.is_empty()
                            || state.full_name.to_lowercase().contains(&q)
                            || [&state.phone_code, &state.phone, &state.document_number]
                                .into_iter()
                                .flatten()
                                .any(|v| v.to_lowercase().contains(&q)))
                })
            })
            .collect();
        let total = rows.len();
        let offset = filter
            .page
            .checked_sub(1)
            .and_then(|p| p.checked_mul(filter.shows))
            .ok_or_else(|| app::PatientsError::new("VALIDATION_ERROR", "página inválida"))?;
        let items = rows.into_iter().skip(offset).take(filter.shows).collect();
        tx.commit().map_err(storage_error)?;

        Ok(app::ContactPage { items, total })
    }

    fn contact(
        &mut self,
        access: &AccountAccess,
        contact: &super::super::domain::ContactPersonId,
    ) -> app::Result<app::EntityRow<app::ContactState>> {
        let tx = self.connection.transaction().map_err(storage_error)?;
        current_access(&tx, access, None)?;
        let row = contacts::row_by_id(&tx, &access.context, contact.as_str())?.ok_or_else(|| {
            app::PatientsError::new("NOT_FOUND", "contacto no disponible en este ámbito")
        })?;
        tx.commit().map_err(storage_error)?;

        Ok(row)
    }

    fn patient_contacts(
        &mut self,
        access: &AccountAccess,
        patient: &PatientId,
        status: Option<super::super::domain::Status>,
    ) -> app::Result<Vec<app::EntityRow<app::RelationshipView>>> {
        let tx = self.connection.transaction().map_err(storage_error)?;
        current_access(&tx, access, None)?;
        let views = relationships::views_for_patient(&tx, &access.context, patient.as_str(), status)?;
        tx.commit().map_err(storage_error)?;

        Ok(views)
    }

    fn contact_patients(
        &mut self,
        access: &AccountAccess,
        contact: &super::super::domain::ContactPersonId,
        status: Option<super::super::domain::Status>,
    ) -> app::Result<Vec<app::EntityRow<app::RelationshipView>>> {
        let tx = self.connection.transaction().map_err(storage_error)?;
        current_access(&tx, access, None)?;
        let views = relationships::views_for_contact(&tx, &access.context, contact.as_str(), status)?;
        tx.commit().map_err(storage_error)?;

        Ok(views)
    }

    fn profile(
        &mut self,
        access: &AccountAccess,
        patient: &PatientId,
    ) -> app::Result<app::EntityRow<app::ProfileState>> {
        let tx = self.connection.transaction().map_err(storage_error)?;
        current_access(&tx, access, None)?;
        let row = profile_row_by_id(&tx, &access.context, patient.as_str())?.ok_or_else(missing)?;
        tx.commit().map_err(storage_error)?;

        Ok(row)
    }

    fn persist(
        &mut self,
        access: &AccountAccess,
        mutation: app::PatientMutation,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> app::Result<app::LocalMutationResult> {
        app::require_write(access, mutation.action())?;
        mutation.validate()?;
        // Reserve the write lock before checking permissions and preparing the change.
        // https://docs.rs/rusqlite/0.40.2/rusqlite/struct.Connection.html#method.transaction_with_behavior
        let tx = self
            .connection
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(storage_error)?;
        current_access(&tx, access, Some(mutation.action()))?;
        let action = mutation.action();
        let now = clock
            .now()
            .duration_since(std::time::UNIX_EPOCH)
            .ok()
            .and_then(|v| i64::try_from(v.as_millis()).ok())
            .ok_or_else(|| app::PatientsError::new("INTERNAL_ERROR", "reloj local inválido"))?;
        let PreparedChange {
            entity_type,
            patient_id,
            identifier_id,
            contact_person_id,
            key,
            draft,
            payload,
            base,
        } = prepare_change(&tx, &access.context, mutation, ids, now)?;
        let dependencies: Vec<String> = base
            .depends_on
            .iter()
            .map(|id| id.as_str().into())
            .collect();
        let operation_id = record_operation(
            &tx,
            &SqliteOperationStore,
            ids,
            clock,
            NewOperation {
                context: access.context.clone(),
                depends_on: base.depends_on.clone(),
                action: action.into(),
                entity_type: entity_type.into(),
                entity_key: key.clone(),
                expected_version: base.version,
                payload: payload.clone(),
                occurred_at_local: None,
            },
        )?
        .to_string();
        insert_local_change(
            &tx,
            &access.context,
            &LocalChange {
                operation_id: operation_id.clone(),
                entity_type: entity_type.into(),
                patient_id,
                identifier_id,
                contact_person_id,
                action: action.into(),
                expected_version: base.version,
                base_operation_id: base.operation_id,
                depends_on: json!(dependencies).to_string(),
                payload: payload.to_string(),
                draft: draft.to_string(),
                created_at: now,
            },
        )
        .map_err(storage_error)?;
        tx.commit().map_err(storage_error)?;

        Ok(app::LocalMutationResult {
            operation_id,
            entity_type: entity_type.into(),
            entity_key: key.clone(),
            expected_version: base.version,
            depends_on: dependencies,
            provisional: draft,
        })
    }
}

impl app::PatientQuery for SqlitePatientRepository<'_> {
    fn accepted_patient(
        &mut self,
        access: &AccountAccess,
        patient: &PatientId,
    ) -> app::Result<Option<app::Accepted<app::ProfileState>>> {
        let tx = self.connection.transaction().map_err(storage_error)?;
        current_access(&tx, access, None)?;
        let accepted = read_profiles(&tx, &access.context)
            .map_err(storage_error)?
            .into_iter()
            .find(|p| p.patient_id == patient.as_str())
            .map(|p| {
                let version = p.version;
                app::Accepted {
                    state: profile_state(p),
                    version,
                }
            });
        tx.commit().map_err(storage_error)?;
        Ok(accepted)
    }

    fn accepted_identifiers(
        &mut self,
        access: &AccountAccess,
        patient: &PatientId,
    ) -> app::Result<Vec<app::Accepted<app::IdentifierState>>> {
        let tx = self.connection.transaction().map_err(storage_error)?;
        current_access(&tx, access, None)?;
        let accepted = read_identifiers(&tx, &access.context)
            .map_err(storage_error)?
            .into_iter()
            .filter(|d| d.patient_id == patient.as_str())
            .map(|p| {
                let version = p.version;
                app::Accepted {
                    state: documents::accepted_state(p),
                    version,
                }
            })
            .collect();
        tx.commit().map_err(storage_error)?;

        Ok(accepted)
    }
}

/// A row is chainable when every recorded operation is still acceptable:
/// rejected or conflicting results cannot anchor new dependencies.
fn chainable<T>(row: &app::EntityRow<T>) -> bool {
    row.operations
        .iter()
        .all(|op| op.status != "conflict" && op.status != "rejected")
}

impl app::PatientBookingQuery for SqlitePatientRepository<'_> {
    fn booking_patient(
        &mut self,
        access: &AccountAccess,
        patient: &PatientId,
    ) -> app::Result<Option<app::BookingPatient>> {
        let profile = match self.profile(access, patient) {
            Ok(profile) => profile,
            Err(error) if error.code == "NOT_FOUND" => return Ok(None),
            Err(error) => return Err(error),
        };

        if profile.visible().is_none() || !chainable(&profile) {
            return Ok(None);
        }

        let reference = match &profile.provisional {
            Some(provisional) => app::BookingReference::Provisional {
                operation_id: provisional.operation_id.clone(),
                expected_version: provisional.expected_version,
            },
            None => app::BookingReference::Accepted {
                version: profile
                    .accepted
                    .as_ref()
                    .map(|accepted| accepted.version)
                    .unwrap_or(0),
            },
        };

        let identifiers = self
            .identifiers(access, patient)?
            .into_iter()
            .filter(|row| row.visible().is_some() && chainable(row))
            .collect();
        let responsible_contacts = self
            .patient_contacts(access, patient, Some(super::super::domain::Status::Active))?
            .into_iter()
            .filter(|row| {
                let Some(view) = row.visible() else {
                    return false;
                };
                if !chainable(row) || !view.relationship.is_responsible_contact {
                    return false;
                }
                let Ok(contact_id) = super::super::domain::ContactPersonId::try_from(
                    view.relationship.contact_person_id.clone(),
                ) else {
                    return false;
                };
                self.contact(access, &contact_id).is_ok_and(|contact_row| {
                    chainable(&contact_row)
                        && contact_row.visible().is_some_and(|c| c.status == "active")
                })
            })
            .collect();

        Ok(Some(app::BookingPatient {
            profile,
            reference,
            identifiers,
            responsible_contacts,
        }))
    }
}

// Trait methods used by the booking composition above.
use app::PatientRepository as _;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExportPatientCsvIdentifier {
    pub document_type: String,
    pub issuing_country: String,
    pub document_number: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExportPatientCsvRow {
    pub patient_id: String,
    pub medical_record_number: Option<String>,
    pub full_name: Option<String>,
    pub birth_date: Option<String>,
    pub phone_code: Option<String>,
    pub phone: Option<String>,
    pub home_address: Option<String>,
    pub status: String,
    pub completion_status: String,
    pub identification_basis: Option<String>,
    pub identifiers: Vec<ExportPatientCsvIdentifier>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ExportPatientAdminBundle {
    pub patient: Value,
    pub identifiers: Vec<Value>,
    pub contacts: Vec<Value>,
    pub contact_relationships: Vec<Value>,
}

/// Exporta todos los perfiles de paciente de la cuenta activa fusionando vista aceptada
/// y cambios provisionales locales (nunca mezcla cuentas, usuarios ni dispositivos).
pub fn export_all_patient_rows(
    c: &Connection,
    s: &OperationContext,
) -> app::Result<Vec<ExportPatientCsvRow>> {
    let accepted_profiles: BTreeMap<String, ProfileRecord> = read_profiles(c, s)
        .map_err(storage_error)?
        .into_iter()
        .map(|row| (row.patient_id.clone(), row))
        .collect();
    let merged_profiles = profile_rows(c, s)?;

    let mut identifiers_by_patient: BTreeMap<String, Vec<ExportPatientCsvIdentifier>> =
        BTreeMap::new();
    for id_row in documents::rows(c, s)? {
        let Some(id_state) = id_row.visible() else {
            continue;
        };
        identifiers_by_patient
            .entry(id_state.patient_id.clone())
            .or_default()
            .push(ExportPatientCsvIdentifier {
                document_type: id_state.document_type.clone(),
                issuing_country: id_state.issuing_country.clone(),
                document_number: id_state.document_number.clone(),
            });
    }

    let mut out = Vec::new();
    for row in merged_profiles {
        let Some(state) = row.visible() else {
            continue;
        };
        let accepted = accepted_profiles.get(&state.patient_id);
        out.push(ExportPatientCsvRow {
            patient_id: state.patient_id.clone(),
            medical_record_number: state
                .medical_record_number
                .clone()
                .or_else(|| accepted.and_then(|a| a.medical_record_number.clone())),
            full_name: state.full_name.clone(),
            birth_date: state.birth_date.clone(),
            phone_code: state.phone_code.clone(),
            phone: state.phone.clone(),
            home_address: state.home_address.clone(),
            status: state.status.clone(),
            completion_status: state.completion_status.clone(),
            identification_basis: state.identification_basis.clone(),
            identifiers: identifiers_by_patient
                .remove(&state.patient_id)
                .unwrap_or_default(),
            created_at: accepted.and_then(|a| a.created_at.clone()),
            updated_at: accepted.and_then(|a| a.updated_at.clone()),
        });
    }
    Ok(out)
}

/// Exporta los datos administrativos de un único paciente en paridad 1:1 con
/// `PatientProfileResponse`, `PatientIdentifierResponse`, `ContactResponse` y `RelationshipResponse`.
pub fn export_patient_admin(
    c: &Connection,
    s: &OperationContext,
    patient_id: &str,
) -> app::Result<Option<ExportPatientAdminBundle>> {
    let _ = PatientId::try_from(patient_id.to_owned())?;
    let merged_profiles = profile_rows(c, s)?;
    let Some(profile_row) = merged_profiles
        .into_iter()
        .find(|row| row.visible().is_some_and(|st| st.patient_id == patient_id))
    else {
        return Ok(None);
    };
    let Some(state) = profile_row.visible() else {
        return Ok(None);
    };
    let accepted_profile = read_profiles(c, s)
        .map_err(storage_error)?
        .into_iter()
        .find(|rec| rec.patient_id == patient_id);
    let version = profile_row
        .accepted
        .as_ref()
        .map(|a| a.version)
        .unwrap_or(1)
        .max(1);
    let patient_json = json!({
        "accountId": s.account_id.as_str(),
        "patientId": state.patient_id,
        "medicalRecordNumber": state.medical_record_number,
        "fullName": state.full_name,
        "birthDate": state.birth_date,
        "phoneCode": state.phone_code,
        "phone": state.phone,
        "homeAddress": state.home_address,
        "identificationBasis": state.identification_basis,
        "completionStatus": state.completion_status,
        "status": state.status,
        "createdAt": accepted_profile.as_ref().and_then(|r| r.created_at.clone()),
        "updatedAt": accepted_profile.as_ref().and_then(|r| r.updated_at.clone()),
        "version": version,
    });

    let accepted_identifiers: BTreeMap<String, IdentifierRecord> = read_identifiers(c, s)
        .map_err(storage_error)?
        .into_iter()
        .filter(|rec| rec.patient_id == patient_id)
        .map(|rec| (rec.identifier_id.clone(), rec))
        .collect();
    let mut identifiers = Vec::new();
    for id_row in documents::rows(c, s)? {
        let Some(id_state) = id_row.visible() else {
            continue;
        };
        if id_state.patient_id != patient_id {
            continue;
        }
        let acc = accepted_identifiers.get(&id_state.id);
        let ver = id_row
            .accepted
            .as_ref()
            .map(|a| a.version)
            .unwrap_or(1)
            .max(1);
        identifiers.push(json!({
            "id": id_state.id,
            "patientId": id_state.patient_id,
            "issuingCountry": id_state.issuing_country,
            "documentType": id_state.document_type,
            "documentNumber": id_state.document_number,
            "verificationStatus": id_state.verification_status,
            "createdAt": acc.and_then(|r| r.created_at.clone()),
            "updatedAt": acc.and_then(|r| r.updated_at.clone()),
            "version": ver,
        }));
    }

    let accepted_relationships: BTreeMap<String, RelationshipRecord> = read_relationships(c, s)
        .map_err(storage_error)?
        .into_iter()
        .filter(|rec| rec.patient_id == patient_id)
        .map(|rec| (rec.contact_person_id.clone(), rec))
        .collect();
    let mut contact_relationships = Vec::new();
    let mut contact_ids = std::collections::BTreeSet::new();
    for rel_row in relationships::rows(c, s)? {
        let Some(rel_state) = rel_row.visible() else {
            continue;
        };
        if rel_state.patient_id != patient_id {
            continue;
        }
        let acc = accepted_relationships.get(&rel_state.contact_person_id);
        let ver = rel_row
            .accepted
            .as_ref()
            .map(|a| a.version)
            .unwrap_or(1)
            .max(1);
        contact_ids.insert(rel_state.contact_person_id.clone());
        contact_relationships.push(json!({
            "accountId": s.account_id.as_str(),
            "patientId": rel_state.patient_id,
            "contactPersonId": rel_state.contact_person_id,
            "relationshipKind": rel_state.relationship_kind,
            "isResponsibleContact": rel_state.is_responsible_contact,
            "representationStatus": rel_state.representation_status,
            "verifiedAt": acc.and_then(|r| r.verified_at.clone()),
            "verifiedByUserId": acc.and_then(|r| r.verified_by_user_id.clone()),
            "validFrom": rel_state.valid_from,
            "validUntil": rel_state.valid_until,
            "status": rel_state.status,
            "createdAt": acc.and_then(|r| r.created_at.clone()),
            "updatedAt": acc.and_then(|r| r.updated_at.clone()),
            "version": ver,
        }));
    }

    let accepted_contacts: BTreeMap<String, ContactRecord> = read_contacts(c, s)
        .map_err(storage_error)?
        .into_iter()
        .map(|rec| (rec.contact_person_id.clone(), rec))
        .collect();
    let merged_contacts = contacts::rows(c, s)?;
    let mut contacts_out = Vec::new();
    for c_row in merged_contacts {
        let Some(c_state) = c_row.visible() else {
            continue;
        };
        if !contact_ids.contains(&c_state.contact_person_id) {
            continue;
        }
        let acc = accepted_contacts.get(&c_state.contact_person_id);
        let ver = c_row
            .accepted
            .as_ref()
            .map(|a| a.version)
            .unwrap_or(1)
            .max(1);
        contacts_out.push(json!({
            "id": c_state.contact_person_id,
            "accountId": s.account_id.as_str(),
            "fullName": c_state.full_name,
            "phoneCode": c_state.phone_code,
            "phone": c_state.phone,
            "issuingCountry": c_state.issuing_country,
            "documentType": c_state.document_type,
            "documentNumber": c_state.document_number,
            "status": c_state.status,
            "createdAt": acc.and_then(|r| r.created_at.clone()),
            "updatedAt": acc.and_then(|r| r.updated_at.clone()),
            "version": ver,
        }));
    }

    Ok(Some(ExportPatientAdminBundle {
        patient: patient_json,
        identifiers,
        contacts: contacts_out,
        contact_relationships,
    }))
}

/// True when the patient exists locally only as an unsynced provisional offline record.
pub fn has_local_only_provisional_patient(
    c: &Connection,
    s: &OperationContext,
    patient_id: &str,
) -> app::Result<bool> {
    let _ = PatientId::try_from(patient_id.to_owned())?;
    let merged_profiles = profile_rows(c, s)?;
    Ok(merged_profiles.into_iter().any(|row| {
        row.accepted.is_none()
            && row
                .provisional
                .as_ref()
                .is_some_and(|p| p.state.patient_id == patient_id)
    }))
}

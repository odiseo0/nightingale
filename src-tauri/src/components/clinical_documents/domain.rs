use crate::shared_kernel::id::canonical_uuid_v7;
use serde::{Deserialize, Deserializer, Serialize};

fn double_option<'de, T, D>(deserializer: D) -> std::result::Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: Deserializer<'de>,
{
    Deserialize::deserialize(deserializer).map(Some)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DocumentType {
    Prescription,
    DiagnosticOrder,
}

impl DocumentType {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Prescription => "prescription",
            Self::DiagnosticOrder => "diagnostic_order",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DocumentStatus {
    Draft,
    Issued,
    Superseded,
    Voided,
}

impl DocumentStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Draft => "draft",
            Self::Issued => "issued",
            Self::Superseded => "superseded",
            Self::Voided => "voided",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CopyKind {
    Pharmacy,
    Patient,
    DiagnosticOrder,
}

impl CopyKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pharmacy => "pharmacy",
            Self::Patient => "patient",
            Self::DiagnosticOrder => "diagnostic_order",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArtifactStatus {
    Pending,
    Ready,
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DocumentEventKind {
    Created,
    Updated,
    Issued,
    Superseded,
    Voided,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DocumentGrantAction {
    ReadDocument,
    DownloadPdf,
}

impl DocumentGrantAction {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::ReadDocument => "read_document",
            Self::DownloadPdf => "download_pdf",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountHeaderSnapshot {
    pub account_id: String,
    pub display_name: String,
    pub location_name: String,
    pub location_address: String,
    pub location_city: String,
    pub location_state: String,
    pub location_country: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfessionalSnapshot {
    pub professional_id: String,
    pub user_id: String,
    pub public_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatientSnapshot {
    pub patient_id: String,
    pub full_name: String,
    pub birth_date: Option<String>,
    pub sex_at_birth: Option<String>,
    pub document_label: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PrescriptionItemInput {
    pub medication_name: String,
    pub dosage_instructions: String,
    #[serde(default)]
    pub strength: Option<String>,
    #[serde(default)]
    pub dosage_form: Option<String>,
    #[serde(default)]
    pub route: Option<String>,
    #[serde(default)]
    pub frequency: Option<String>,
    #[serde(default)]
    pub duration: Option<String>,
    #[serde(default)]
    pub quantity: Option<String>,
    #[serde(default)]
    pub item_notes: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrescriptionItemResponse {
    pub id: String,
    pub position: i64,
    pub medication_name: String,
    pub strength: Option<String>,
    pub dosage_form: Option<String>,
    pub dosage_instructions: String,
    pub route: Option<String>,
    pub frequency: Option<String>,
    pub duration: Option<String>,
    pub quantity: Option<String>,
    pub item_notes: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DiagnosticOrderItemInput {
    pub exam_name: String,
    #[serde(default)]
    pub item_notes: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticOrderItemResponse {
    pub id: String,
    pub position: i64,
    pub exam_name: String,
    pub item_notes: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClinicalDocumentArtifact {
    pub id: String,
    pub copy_kind: CopyKind,
    pub template_version: String,
    pub status: ArtifactStatus,
    pub content_type: Option<String>,
    pub byte_size: Option<i64>,
    pub last_error_code: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClinicalDocumentState {
    pub id: String,
    pub account_id: String,
    pub patient_id: String,
    pub document_type: DocumentType,
    pub status: DocumentStatus,
    pub appointment_id: Option<String>,
    pub encounter_id: Option<String>,
    pub professional_id: Option<String>,
    pub draft_author_user_id: String,
    pub issued_by_user_id: Option<String>,
    pub document_number: Option<String>,
    pub issued_at: Option<String>,
    pub issued_date: Option<String>,
    pub issued_time_zone: Option<String>,
    pub general_instructions: Option<String>,
    pub clinical_reason: Option<String>,
    pub header_snapshot: Option<AccountHeaderSnapshot>,
    pub professional_snapshot: Option<ProfessionalSnapshot>,
    pub patient_snapshot: Option<PatientSnapshot>,
    pub template_version: String,
    pub supersedes_document_id: Option<String>,
    pub superseded_by_document_id: Option<String>,
    pub voided_at: Option<String>,
    pub void_reason: Option<String>,
    #[serde(default)]
    pub prescription_items: Vec<PrescriptionItemResponse>,
    #[serde(default)]
    pub diagnostic_order_items: Vec<DiagnosticOrderItemResponse>,
    #[serde(default)]
    pub artifacts: Vec<ClinicalDocumentArtifact>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreatePrescriptionDraftInput {
    pub patient_id: String,
    #[serde(default)]
    pub appointment_id: Option<String>,
    #[serde(default)]
    pub encounter_id: Option<String>,
    pub items: Vec<PrescriptionItemInput>,
    #[serde(default)]
    pub general_instructions: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdatePrescriptionDraftInput {
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub appointment_id: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub encounter_id: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub items: Option<Vec<PrescriptionItemInput>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub general_instructions: Option<Option<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateDiagnosticOrderDraftInput {
    pub patient_id: String,
    #[serde(default)]
    pub appointment_id: Option<String>,
    #[serde(default)]
    pub encounter_id: Option<String>,
    pub clinical_reason: String,
    pub items: Vec<DiagnosticOrderItemInput>,
    #[serde(default)]
    pub general_instructions: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateDiagnosticOrderDraftInput {
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub appointment_id: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub encounter_id: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clinical_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub items: Option<Vec<DiagnosticOrderItemInput>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub general_instructions: Option<Option<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClinicalDocumentError {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub operation_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub correlation_id: Option<String>,
}

impl ClinicalDocumentError {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            operation_id: None,
            correlation_id: None,
        }
    }

    pub fn validation(message: impl Into<String>) -> Self {
        Self::new("VALIDATION_ERROR", message)
    }

    pub fn permission_denied(message: impl Into<String>) -> Self {
        Self::new("PERMISSION_DENIED", message)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new("INTERNAL_ERROR", message)
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new("NOT_FOUND", message)
    }

    pub fn version_conflict(message: impl Into<String>) -> Self {
        Self::new("VERSION_CONFLICT", message)
    }

    pub fn dependency_failed(message: impl Into<String>) -> Self {
        Self::new("DEPENDENCY_FAILED", message)
    }

    pub fn invalid_state(message: impl Into<String>) -> Self {
        Self::new("INVALID_STATE_TRANSITION", message)
    }

    pub fn service_unavailable(message: impl Into<String>) -> Self {
        Self::new("SERVICE_UNAVAILABLE", message)
    }

    pub fn authentication_required(message: impl Into<String>) -> Self {
        Self::new("AUTHENTICATION_REQUIRED", message)
    }
}

pub fn validate_uuid_v7(value: &str, label: &str) -> Result<String> {
    canonical_uuid_v7(value).map_err(|_| {
        ClinicalDocumentError::validation(format!("{label} debe ser un identificador válido"))
    })?;
    Ok(value.to_owned())
}

fn validate_optional_uuid_v7(value: &Option<String>, label: &str) -> Result<Option<String>> {
    match value {
        None => Ok(None),
        Some(raw) => Ok(Some(validate_uuid_v7(raw, label)?)),
    }
}

fn validate_double_uuid_v7(
    value: &Option<Option<String>>,
    label: &str,
) -> Result<Option<Option<String>>> {
    match value {
        None => Ok(None),
        Some(None) => Ok(Some(None)),
        Some(Some(raw)) => Ok(Some(Some(validate_uuid_v7(raw, label)?))),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentOperationView {
    pub operation_id: String,
    pub action: String,
    pub status: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProvisionalDocumentView {
    pub state: ClinicalDocumentState,
    pub operation_id: String,
    pub expected_version: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClinicalDocumentView {
    pub document_id: String,
    pub accepted: Option<ClinicalDocumentState>,
    pub provisional: Option<ProvisionalDocumentView>,
    pub visible: ClinicalDocumentState,
    pub operations: Vec<DocumentOperationView>,
    pub has_pending_changes: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentDraftSaved {
    pub document_id: String,
    pub operation_id: String,
    pub view: ClinicalDocumentView,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DocumentListFilter {
    #[serde(default)]
    pub patient_id: Option<String>,
    #[serde(default)]
    pub appointment_id: Option<String>,
    #[serde(default)]
    pub document_type: Option<DocumentType>,
    #[serde(default)]
    pub status: Option<DocumentStatus>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EmitClinicalDocumentInput {
    #[serde(default)]
    pub selected_patient_identifier_id: Option<String>,
}

impl EmitClinicalDocumentInput {
    pub fn validate(&self) -> Result<Self> {
        Ok(Self {
            selected_patient_identifier_id: validate_optional_uuid_v7(
                &self.selected_patient_identifier_id,
                "El identificador del paciente",
            )?,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SupersedeClinicalDocumentInput {
    pub replacement_document_id: String,
    pub reason: String,
}

impl SupersedeClinicalDocumentInput {
    pub fn validate(&self) -> Result<Self> {
        Ok(Self {
            replacement_document_id: validate_uuid_v7(
                &self.replacement_document_id,
                "El documento de reemplazo",
            )?,
            reason: nonblank_required(&self.reason, 500, "El motivo de sustitución")?,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VoidClinicalDocumentInput {
    pub reason: String,
}

impl VoidClinicalDocumentInput {
    pub fn validate(&self) -> Result<Self> {
        Ok(Self {
            reason: nonblank_required(&self.reason, 500, "El motivo de anulación")?,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClinicalDocumentHistoryEntry {
    pub id: String,
    pub document_id: String,
    pub version: i64,
    pub event_kind: DocumentEventKind,
    pub actor_user_id: String,
    pub occurred_at: String,
    pub operation_id: Option<String>,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DocumentGrantStatus {
    Active,
    Revoked,
    Expired,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentGrant {
    pub grant_id: String,
    pub patient_id: String,
    pub document_id: String,
    pub appointment_id: Option<String>,
    pub actions: Vec<DocumentGrantAction>,
    pub expires_at: String,
    pub revoked_at: Option<String>,
    pub status: DocumentGrantStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentGrantIssued {
    pub grant_id: String,
    pub actions: Vec<DocumentGrantAction>,
    pub expires_at: String,
    pub secret: Option<String>,
    #[serde(default)]
    pub duplicate: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClinicalDocumentPage<T> {
    pub items: Vec<T>,
    pub total: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DocumentMutationStatus {
    Accepted,
    Conflict,
    Rejected,
    RetryableFailure,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DocumentRefreshStatus {
    Requested,
    Failed,
    NotRequested,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnlineDocumentMutationResult {
    pub operation_id: String,
    pub status: DocumentMutationStatus,
    pub entity_version: Option<i64>,
    pub code: Option<String>,
    pub refresh_status: DocumentRefreshStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadedDocumentArtifact {
    pub bytes: Vec<u8>,
    pub content_type: String,
    pub file_name: String,
    pub byte_size: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedDocumentArtifact {
    pub opened: bool,
    pub file_name: String,
}

pub type Result<T> = std::result::Result<T, ClinicalDocumentError>;

fn nonblank_required(value: &str, max_len: usize, label: &str) -> Result<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.chars().count() > max_len {
        return Err(ClinicalDocumentError::validation(format!(
            "{label} debe tener entre 1 y {max_len} caracteres"
        )));
    }
    Ok(trimmed.to_owned())
}

fn nonblank_optional(
    value: &Option<String>,
    max_len: usize,
    label: &str,
) -> Result<Option<String>> {
    match value {
        None => Ok(None),
        Some(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() || trimmed.chars().count() > max_len {
                return Err(ClinicalDocumentError::validation(format!(
                    "{label} debe tener entre 1 y {max_len} caracteres cuando se indica"
                )));
            }
            Ok(Some(trimmed.to_owned()))
        }
    }
}

impl PrescriptionItemInput {
    pub fn validate(&self) -> Result<Self> {
        Ok(Self {
            medication_name: nonblank_required(&self.medication_name, 240, "El medicamento")?,
            dosage_instructions: nonblank_required(
                &self.dosage_instructions,
                500,
                "Las indicaciones de posología",
            )?,
            strength: nonblank_optional(&self.strength, 120, "La concentración")?,
            dosage_form: nonblank_optional(&self.dosage_form, 120, "La forma farmacéutica")?,
            route: nonblank_optional(&self.route, 120, "La vía")?,
            frequency: nonblank_optional(&self.frequency, 120, "La frecuencia")?,
            duration: nonblank_optional(&self.duration, 120, "La duración")?,
            quantity: nonblank_optional(&self.quantity, 120, "La cantidad")?,
            item_notes: nonblank_optional(&self.item_notes, 500, "Las notas del medicamento")?,
        })
    }
}

impl DiagnosticOrderItemInput {
    pub fn validate(&self) -> Result<Self> {
        Ok(Self {
            exam_name: nonblank_required(&self.exam_name, 240, "El nombre del examen")?,
            item_notes: nonblank_optional(&self.item_notes, 500, "Las notas del examen")?,
        })
    }
}

impl CreatePrescriptionDraftInput {
    pub fn validate(&self) -> Result<Self> {
        let patient_id = validate_uuid_v7(&self.patient_id, "El paciente")?;
        let appointment_id = validate_optional_uuid_v7(&self.appointment_id, "La cita")?;
        let encounter_id = validate_optional_uuid_v7(&self.encounter_id, "El encuentro")?;
        if self.items.is_empty() {
            return Err(ClinicalDocumentError::validation(
                "El récipe requiere al menos un medicamento",
            ));
        }
        let items = self
            .items
            .iter()
            .map(PrescriptionItemInput::validate)
            .collect::<Result<Vec<_>>>()?;
        Ok(Self {
            patient_id,
            appointment_id,
            encounter_id,
            items,
            general_instructions: nonblank_optional(
                &self.general_instructions,
                1000,
                "Las indicaciones generales",
            )?,
        })
    }
}

impl UpdatePrescriptionDraftInput {
    pub fn validate(&self) -> Result<Self> {
        if self.appointment_id.is_none()
            && self.encounter_id.is_none()
            && self.items.is_none()
            && self.general_instructions.is_none()
        {
            return Err(ClinicalDocumentError::validation(
                "La actualización del borrador requiere al menos un campo",
            ));
        }
        let appointment_id = validate_double_uuid_v7(&self.appointment_id, "La cita")?;
        let encounter_id = validate_double_uuid_v7(&self.encounter_id, "El encuentro")?;
        let items = match &self.items {
            None => None,
            Some(list) if list.is_empty() => {
                return Err(ClinicalDocumentError::validation(
                    "El récipe requiere al menos un medicamento",
                ));
            }
            Some(list) => Some(
                list.iter()
                    .map(PrescriptionItemInput::validate)
                    .collect::<Result<Vec<_>>>()?,
            ),
        };
        let general_instructions = match &self.general_instructions {
            None => None,
            Some(inner) => Some(nonblank_optional(
                inner,
                1000,
                "Las indicaciones generales",
            )?),
        };
        Ok(Self {
            appointment_id,
            encounter_id,
            items,
            general_instructions,
        })
    }
}

impl CreateDiagnosticOrderDraftInput {
    pub fn validate(&self) -> Result<Self> {
        let patient_id = validate_uuid_v7(&self.patient_id, "El paciente")?;
        let appointment_id = validate_optional_uuid_v7(&self.appointment_id, "La cita")?;
        let encounter_id = validate_optional_uuid_v7(&self.encounter_id, "El encuentro")?;
        if self.items.is_empty() {
            return Err(ClinicalDocumentError::validation(
                "La orden de diagnóstico requiere al menos un examen",
            ));
        }
        let items = self
            .items
            .iter()
            .map(DiagnosticOrderItemInput::validate)
            .collect::<Result<Vec<_>>>()?;
        Ok(Self {
            patient_id,
            appointment_id,
            encounter_id,
            clinical_reason: nonblank_required(&self.clinical_reason, 500, "El motivo clínico")?,
            items,
            general_instructions: nonblank_optional(
                &self.general_instructions,
                1000,
                "Las indicaciones generales",
            )?,
        })
    }
}

impl UpdateDiagnosticOrderDraftInput {
    pub fn validate(&self) -> Result<Self> {
        if self.appointment_id.is_none()
            && self.encounter_id.is_none()
            && self.clinical_reason.is_none()
            && self.items.is_none()
            && self.general_instructions.is_none()
        {
            return Err(ClinicalDocumentError::validation(
                "La actualización del borrador requiere al menos un campo",
            ));
        }
        let appointment_id = validate_double_uuid_v7(&self.appointment_id, "La cita")?;
        let encounter_id = validate_double_uuid_v7(&self.encounter_id, "El encuentro")?;
        let clinical_reason = match &self.clinical_reason {
            None => None,
            Some(reason) => Some(nonblank_required(reason, 500, "El motivo clínico")?),
        };
        let items = match &self.items {
            None => None,
            Some(list) if list.is_empty() => {
                return Err(ClinicalDocumentError::validation(
                    "La orden de diagnóstico requiere al menos un examen",
                ));
            }
            Some(list) => Some(
                list.iter()
                    .map(DiagnosticOrderItemInput::validate)
                    .collect::<Result<Vec<_>>>()?,
            ),
        };
        let general_instructions = match &self.general_instructions {
            None => None,
            Some(inner) => Some(nonblank_optional(
                inner,
                1000,
                "Las indicaciones generales",
            )?),
        };
        Ok(Self {
            appointment_id,
            encounter_id,
            clinical_reason,
            items,
            general_instructions,
        })
    }
}

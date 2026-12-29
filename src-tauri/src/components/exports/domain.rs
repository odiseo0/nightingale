use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportError {
    pub code: String,
    pub message: String,
}

pub type Result<T> = std::result::Result<T, ExportError>;

impl ExportError {
    pub fn new(code: &str, message: &str) -> Self {
        Self {
            code: code.to_owned(),
            message: message.to_owned(),
        }
    }

    pub fn permission_denied() -> Self {
        Self::new(
            "PERMISSION_DENIED",
            "solo el propietario de la cuenta puede exportar datos",
        )
    }

    pub fn validation(message: &str) -> Self {
        Self::new("VALIDATION_ERROR", message)
    }

    pub fn internal(message: &str) -> Self {
        Self::new("INTERNAL_ERROR", message)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExportOrigin {
    Remote,
    LocalOffline,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportPatientsCsvOutput {
    pub filename: String,
    pub content: String,
    pub origin: ExportOrigin,
    pub row_count: usize,
    pub exported_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportPatientClinicalCounts {
    pub encounters: usize,
    pub diagnoses: usize,
    pub addenda: usize,
    pub documents: usize,
    pub attachments: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportPatientClinicalJsonOutput {
    pub filename: String,
    pub content: String,
    pub origin: ExportOrigin,
    pub exported_at: String,
    pub counts: ExportPatientClinicalCounts,
}

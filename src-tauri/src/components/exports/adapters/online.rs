use super::super::{
    application::counts_from_export_json,
    csv::count_csv_data_rows,
    domain::{ExportError, ExportOrigin, ExportPatientClinicalJsonOutput, ExportPatientsCsvOutput},
};
use crate::{
    platform::{
        http::{APICode, APIFailure, APITransport},
        secrets::Secret,
    },
    shared_kernel::id::{OperationContext, canonical_uuid_v7},
};
use reqwest::Method;

pub const EXPORT_RESPONSE_LIMIT_BYTES: usize = 32 * 1024 * 1024;

pub fn is_offline_fallback(error: &APIFailure) -> bool {
    matches!(
        error.code,
        APICode::TemporaryFailure | APICode::ServiceUnavailable
    )
}

pub fn remote_error(error: APIFailure) -> ExportError {
    let code = serde_json::to_value(error.code)
        .ok()
        .and_then(|value| value.as_str().map(str::to_owned))
        .unwrap_or_else(|| "TEMPORARY_FAILURE".to_owned());
    ExportError::new(
        &code,
        "no se pudo exportar desde el servidor; revise acceso y conexión",
    )
}

pub struct OnlineExports<'a> {
    pub http: &'a APITransport,
    pub token: &'a Secret,
    pub scope: &'a OperationContext,
}

impl OnlineExports<'_> {
    pub async fn export_patients_csv(
        &self,
        exported_at: String,
    ) -> std::result::Result<ExportPatientsCsvOutput, APIFailure> {
        let path = format!(
            "v1/accounts/{}/exports/patients.csv",
            self.scope.account_id.as_str()
        );
        let response = self
            .http
            .request_text_with_query(Method::GET, &path, Some(self.token), &[], "text/csv")
            .await?;
        let row_count = count_csv_data_rows(&response.value);
        Ok(ExportPatientsCsvOutput {
            filename: format!("patients-{}.csv", self.scope.account_id.as_str()),
            content: response.value,
            origin: ExportOrigin::Remote,
            row_count,
            exported_at,
        })
    }

    pub async fn export_patient_clinical_json(
        &self,
        patient_id: &str,
        include_entered_in_error: bool,
        exported_at: String,
    ) -> std::result::Result<ExportPatientClinicalJsonOutput, APIFailure> {
        canonical_uuid_v7(patient_id).map_err(|_| APIFailure::local(APICode::ValidationError))?;
        let path = format!(
            "v1/accounts/{}/exports/patients/{patient_id}",
            self.scope.account_id.as_str()
        );
        let flag = if include_entered_in_error {
            "true"
        } else {
            "false"
        };
        let response = self
            .http
            .request_text_with_query(
                Method::GET,
                &path,
                Some(self.token),
                &[("includeEnteredInError", flag)],
                "application/json",
            )
            .await?;
        let parsed: serde_json::Value = serde_json::from_str(&response.value)
            .map_err(|_| APIFailure::local(APICode::InvalidResponse))?;
        if !parsed.is_object() {
            return Err(APIFailure::local(APICode::InvalidResponse));
        }
        let counts = counts_from_export_json(&parsed);
        let server_exported_at = parsed
            .get("exportedAt")
            .and_then(serde_json::Value::as_str)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .unwrap_or(exported_at);
        Ok(ExportPatientClinicalJsonOutput {
            filename: format!("patient-{patient_id}.json"),
            content: response.value,
            origin: ExportOrigin::Remote,
            exported_at: server_exported_at,
            counts,
        })
    }
}

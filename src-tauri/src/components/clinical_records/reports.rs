//! Diagnostic reports, structured results, atomic corrections, and private
//! attachments (Clinical Stage 3). Attachments are metadata + explicit bytes
//! only: no public URLs, no storage keys, no bytes in snapshots or logs.
use super::application::{
    ClinicalRecords, EditBase, Mutation, MutationOutcome, Section, apply_patch, next_version,
};
use super::domain::{ClinicalDate, ClinicalError, RecordStatus, Result, validate_present_text};
use crate::shared_kernel::{Clock, IdGenerator};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub use crate::components::sync::adapters::remote_models::{
    ClinicalSourceType as ReportSource, DentalImagingModality, DiagnosticReportKind as ReportKind,
    DiagnosticReportStatus as ReportStatus, DiagnosticResultKind as ResultKind,
};

/// Fixed contract ceiling for one encoded operation; larger attachment
/// operations are rejected before anything is persisted.
const MAX_OPERATION_BYTES: usize = 64 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DiagnosticReport {
    pub report_id: String,
    pub patient_id: String,
    pub source_name: String,
    pub source_type: Option<ReportSource>,
    pub attachment_id: Option<String>,
    pub report_kind: ReportKind,
    pub report_status: ReportStatus,
    #[serde(default)]
    pub imaging_modality: Option<DentalImagingModality>,
    #[serde(default)]
    pub teeth_fdi: Option<Vec<i64>>,
    pub encounter_id: Option<String>,
    pub sample_date: Option<ClinicalDate>,
    pub issued_date: Option<ClinicalDate>,
    pub clinical_summary: Option<String>,
    pub captured_at_local: Option<String>,
    pub record_status: RecordStatus,
    pub correction_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DiagnosticResult {
    pub result_id: String,
    pub report_id: String,
    pub patient_id: String,
    pub analyte_name: String,
    pub result_kind: ResultKind,
    /// Decimal string exactly as returned or entered; zero stays "0".
    pub value: Option<String>,
    pub unit: Option<String>,
    pub reference_low: Option<String>,
    pub reference_high: Option<String>,
    pub reference_text: Option<String>,
    pub text_value: Option<String>,
    pub record_status: RecordStatus,
    pub correction_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub version: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CorrectionResult {
    pub result_id: String,
    pub analyte_name: String,
    pub result_kind: ResultKind,
    pub value: Option<Value>,
    pub unit: Option<String>,
    pub reference_low: Option<Value>,
    pub reference_high: Option<Value>,
    pub reference_text: Option<String>,
    pub text_value: Option<String>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewDiagnosticReport {
    pub patient_id: String,
    pub source_name: String,
    pub source_type: Option<ReportSource>,
    pub report_kind: ReportKind,
    pub report_status: ReportStatus,
    #[serde(default)]
    pub imaging_modality: Option<DentalImagingModality>,
    #[serde(default)]
    pub teeth_fdi: Option<Vec<i64>>,
    pub encounter_id: Option<String>,
    pub sample_date: Option<ClinicalDate>,
    pub issued_date: Option<ClinicalDate>,
    pub clinical_summary: Option<String>,
    pub captured_at_local: Option<String>,
}

fn validate_imaging_fields(
    report_kind: ReportKind,
    imaging_modality: Option<DentalImagingModality>,
    teeth_fdi: Option<&[i64]>,
) -> Result<()> {
    if (imaging_modality.is_some() || teeth_fdi.is_some()) && report_kind != ReportKind::Imaging {
        return Err(ClinicalError::new(
            "VALIDATION_ERROR",
            "la modalidad y piezas FDI solo aplican a informes de tipo imagen",
        ));
    }

    if let Some(teeth) = teeth_fdi {
        if teeth.is_empty() {
            return Err(ClinicalError::new(
                "VALIDATION_ERROR",
                "la lista de piezas FDI no puede estar vacía",
            ));
        }
        let mut seen = std::collections::BTreeSet::new();
        for &tooth in teeth {
            if !super::dentistry::valid_tooth_fdi(tooth) || !seen.insert(tooth) {
                return Err(ClinicalError::new(
                    "VALIDATION_ERROR",
                    "todas las piezas FDI deben ser válidas y únicas",
                ));
            }
        }
    }

    Ok(())
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewDiagnosticResult {
    pub report_id: String,
    pub patient_id: String,
    pub analyte_name: String,
    pub result_kind: ResultKind,
    pub value: Option<Value>,
    pub unit: Option<String>,
    pub reference_low: Option<Value>,
    pub reference_high: Option<Value>,
    pub reference_text: Option<String>,
    pub text_value: Option<String>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CorrectionInput {
    pub correction_reason: String,
    pub results: Vec<CorrectionResult>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewReportAttachment {
    pub patient_id: String,
    pub report_id: Option<String>,
    pub file_name: String,
    pub content_type: String,
    pub byte_size: i64,
    /// Lowercase hex SHA-256, verified against the decoded bytes.
    pub sha256: String,
    pub content_base64: String,
}

fn draft<T: Serialize>(value: &T) -> Result<Value> {
    serde_json::to_value(value).map_err(|_| ClinicalError::validation())
}

fn ensure_report_editable(report: &DiagnosticReport) -> Result<()> {
    if report.record_status == RecordStatus::EnteredInError {
        return Err(ClinicalError::new(
            "INVALID_STATE_TRANSITION",
            "el informe ya está anulado",
        ));
    }

    Ok(())
}

fn ensure_result_editable(result: &DiagnosticResult) -> Result<()> {
    if result.record_status == RecordStatus::EnteredInError {
        return Err(ClinicalError::new(
            "INVALID_STATE_TRANSITION",
            "el resultado ya está anulado",
        ));
    }

    Ok(())
}

fn decimal_string(value: &Option<Value>) -> Result<Option<String>> {
    value
        .as_ref()
        .map(|value| match value {
            Value::Number(number) => Ok(number.to_string()),
            Value::String(text) => {
                if text.trim().is_empty() {
                    Err(ClinicalError::validation())
                } else {
                    Ok(text.clone())
                }
            }
            _ => Err(ClinicalError::validation()),
        })
        .transpose()
}

/// Numeric results require value + unit; text results require text. No
/// default normality or extraction is inferred.
fn validate_typed_result(
    kind: ResultKind,
    value: &Option<Value>,
    unit: &Option<String>,
    text_value: &Option<String>,
) -> Result<()> {
    match kind {
        ResultKind::Numeric => {
            if value.is_none() || unit.as_deref().is_none_or(|unit| unit.trim().is_empty()) {
                return Err(ClinicalError::validation());
            }
        }
        ResultKind::Text => {
            if text_value
                .as_deref()
                .is_none_or(|text| text.trim().is_empty())
            {
                return Err(ClinicalError::validation());
            }
        }
    }

    Ok(())
}

fn report_payload(report: &DiagnosticReport) -> Value {
    json!({
        "patientId": report.patient_id,
        "sourceName": report.source_name,
        "sourceType": report.source_type,
        "reportKind": report.report_kind,
        "reportStatus": report.report_status,
        "imagingModality": report.imaging_modality,
        "teethFdi": report.teeth_fdi,
        "encounterId": report.encounter_id,
        "sampleDate": report.sample_date,
        "issuedDate": report.issued_date,
        "clinicalSummary": report.clinical_summary,
        "capturedAtLocal": report.captured_at_local,
    })
}

fn result_payload(result: &DiagnosticResult) -> Value {
    json!({
        "reportId": result.report_id,
        "patientId": result.patient_id,
        "analyteName": result.analyte_name,
        "resultKind": result.result_kind,
        "value": result.value,
        "unit": result.unit,
        "referenceLow": result.reference_low,
        "referenceHigh": result.reference_high,
        "referenceText": result.reference_text,
        "textValue": result.text_value,
    })
}

fn too_large() -> ClinicalError {
    ClinicalError::new(
        "PAYLOAD_TOO_LARGE",
        "el adjunto supera el límite de operación",
    )
}

impl ClinicalRecords<'_> {
    fn visible_report(&self, id: &str) -> Result<DiagnosticReport> {
        self.visible(Section::DiagnosticReports, id)
    }

    fn visible_result(&self, id: &str) -> Result<DiagnosticResult> {
        self.authorize(
            Section::DiagnosticReports,
            crate::components::identity::domain::ClinicalLevel::Read,
        )?;
        super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            "clinical_diagnostic_report_result_view",
            "diagnostic_report_result",
            id,
        )?
        .visible()
        .cloned()
        .map(|state| serde_json::from_value(state).map_err(|_| ClinicalError::validation()))
        .transpose()?
        .ok_or_else(|| ClinicalError::new("NOT_FOUND", "resultado no disponible"))
    }

    /// The report must exist, be valid, and belong to the patient.
    fn ensure_report_parent(&self, report_id: &str, patient_id: &str) -> Result<DiagnosticReport> {
        let report = self.visible_report(report_id)?;

        if report.patient_id != patient_id {
            return Err(ClinicalError::validation());
        }

        ensure_report_editable(&report)?;

        Ok(report)
    }

    pub fn create_diagnostic_report(
        &mut self,
        input: NewDiagnosticReport,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        validate_present_text(Some(&input.source_name))?;
        validate_imaging_fields(
            input.report_kind,
            input.imaging_modality,
            input.teeth_fdi.as_deref(),
        )?;
        let id = ids.new_id().to_string();
        let report = DiagnosticReport {
            report_id: id.clone(),
            patient_id: input.patient_id,
            source_name: input.source_name,
            source_type: input.source_type,
            attachment_id: None,
            report_kind: input.report_kind,
            report_status: input.report_status,
            imaging_modality: input.imaging_modality,
            teeth_fdi: input.teeth_fdi,
            encounter_id: input.encounter_id,
            sample_date: input.sample_date,
            issued_date: input.issued_date,
            clinical_summary: input.clinical_summary,
            captured_at_local: input.captured_at_local,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: None,
            updated_at: None,
            version: 1,
        };

        let depends_on: Vec<_> = self
            .provisional_dependency_for_section(
                Section::Encounters,
                report.encounter_id.as_deref(),
            )?
            .into_iter()
            .collect();

        self.mutate(
            Mutation {
                section: Section::DiagnosticReports,
                action: "CreateDiagnosticReport".into(),
                entity_type: "diagnostic_report".into(),
                entity_id: id,
                patient_id: Some(report.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload: report_payload(&report),
                draft: draft(&report)?,
            },
            ids,
            clock,
        )
    }

    /// Edits report metadata only; corrections go through `correct_diagnostic_report`.
    pub fn update_diagnostic_report(
        &mut self,
        id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut report = self.visible_report(id)?;
        ensure_report_editable(&report)?;
        let mut state = serde_json::to_value(&report).map_err(|_| ClinicalError::validation())?;
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "sourceName",
                "sourceType",
                "reportKind",
                "reportStatus",
                "imagingModality",
                "teethFdi",
                "sampleDate",
                "issuedDate",
                "clinicalSummary",
                "capturedAtLocal",
                "correctionReason",
            ],
            &["sourceName"],
        )?;

        if state == serde_json::to_value(&report).map_err(|_| ClinicalError::validation())? {
            return Ok(MutationOutcome::NoChanges);
        }

        report = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        validate_present_text(Some(&report.source_name))?;
        validate_imaging_fields(
            report.report_kind,
            report.imaging_modality,
            report.teeth_fdi.as_deref(),
        )?;
        report.version = next_version(report.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::DiagnosticReports,
                action: "UpdateDiagnosticReport".into(),
                entity_type: "diagnostic_report".into(),
                entity_id: id.into(),
                patient_id: Some(report.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: draft(&report)?,
            },
            ids,
            clock,
        )
    }

    /// Atomic correction: a non-empty reason plus the complete current result
    /// set with unique IDs. API retains unchanged results, versions edited
    /// ones, creates new IDs, and invalidates omitted current results.
    pub fn correct_diagnostic_report(
        &mut self,
        id: &str,
        base: EditBase,
        correction: CorrectionInput,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let report = self.visible_report(id)?;
        ensure_report_editable(&report)?;
        validate_present_text(Some(&correction.correction_reason))?;

        if correction.results.is_empty() {
            return Err(ClinicalError::validation());
        }

        let mut seen = std::collections::BTreeSet::new();

        for result in &correction.results {
            if !seen.insert(result.result_id.clone()) {
                return Err(ClinicalError::validation());
            }
            crate::shared_kernel::id::canonical_uuid_v7(&result.result_id)
                .map_err(|_| ClinicalError::validation())?;

            validate_present_text(Some(&result.analyte_name))?;
            validate_typed_result(
                result.result_kind,
                &result.value,
                &result.unit,
                &result.text_value,
            )?;
        }

        // The report versions together with its results even when its own
        // fields are unchanged, so the draft carries the next version.
        let mut draft = report.clone();
        draft.version = next_version(draft.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::DiagnosticReports,
                action: "CorrectDiagnosticReport".into(),
                entity_type: "diagnostic_report".into(),
                entity_id: id.into(),
                patient_id: Some(report.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: serde_json::to_value(&correction)
                    .map_err(|_| ClinicalError::validation())?,
                draft: serde_json::to_value(&draft).map_err(|_| ClinicalError::validation())?,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_diagnostic_report(
        &mut self,
        id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut report = self.visible_report(id)?;
        ensure_report_editable(&report)?;
        validate_present_text(reason.as_deref())?;
        report.record_status = RecordStatus::EnteredInError;
        report.correction_reason = reason.clone();
        report.version = next_version(report.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::DiagnosticReports,
                action: "InvalidateDiagnosticReport".into(),
                entity_type: "diagnostic_report".into(),
                entity_id: id.into(),
                patient_id: Some(report.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({"correctionReason": reason}),
                draft: draft(&report)?,
            },
            ids,
            clock,
        )
    }

    pub fn add_diagnostic_result(
        &mut self,
        input: NewDiagnosticResult,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        validate_present_text(Some(&input.analyte_name))?;
        validate_present_text(input.reference_text.as_deref())?;
        validate_typed_result(
            input.result_kind,
            &input.value,
            &input.unit,
            &input.text_value,
        )?;
        let report = self.ensure_report_parent(&input.report_id, &input.patient_id)?;
        let id = ids.new_id().to_string();
        let result = DiagnosticResult {
            result_id: id.clone(),
            report_id: report.report_id.clone(),
            patient_id: input.patient_id,
            analyte_name: input.analyte_name,
            result_kind: input.result_kind,
            value: decimal_string(&input.value)?,
            unit: input.unit,
            reference_low: decimal_string(&input.reference_low)?,
            reference_high: decimal_string(&input.reference_high)?,
            reference_text: input.reference_text,
            text_value: input.text_value,
            record_status: RecordStatus::Valid,
            correction_reason: None,
            created_at: None,
            updated_at: None,
            version: 1,
        };

        let depends_on: Vec<_> = self
            .provisional_dependency_for_section(
                Section::DiagnosticReports,
                Some(&result.report_id),
            )?
            .into_iter()
            .collect();

        self.mutate(
            Mutation {
                section: Section::DiagnosticReports,
                action: "AddDiagnosticReportResult".into(),
                entity_type: "diagnostic_report_result".into(),
                entity_id: id,
                patient_id: Some(result.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload: result_payload(&result),
                draft: draft(&result)?,
            },
            ids,
            clock,
        )
    }

    pub fn update_diagnostic_result(
        &mut self,
        id: &str,
        base: EditBase,
        patch: Value,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut result = self.visible_result(id)?;
        ensure_result_editable(&result)?;
        let mut state = serde_json::to_value(&result).map_err(|_| ClinicalError::validation())?;
        let payload = apply_patch(
            &mut state,
            &patch,
            &[
                "analyteName",
                "resultKind",
                "value",
                "unit",
                "referenceLow",
                "referenceHigh",
                "referenceText",
                "textValue",
                "correctionReason",
            ],
            &["analyteName", "resultKind"],
        )?;

        if state == serde_json::to_value(&result).map_err(|_| ClinicalError::validation())? {
            return Ok(MutationOutcome::NoChanges);
        }

        result = serde_json::from_value(state).map_err(|_| ClinicalError::validation())?;
        validate_present_text(Some(&result.analyte_name))?;
        validate_typed_result(
            result.result_kind,
            &result.value.clone().map(Value::String),
            &result.unit,
            &result.text_value,
        )?;
        result.version = next_version(result.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::DiagnosticReports,
                action: "UpdateDiagnosticReportResult".into(),
                entity_type: "diagnostic_report_result".into(),
                entity_id: id.into(),
                patient_id: Some(result.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload,
                draft: draft(&result)?,
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_diagnostic_result(
        &mut self,
        id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        let mut result = self.visible_result(id)?;
        ensure_result_editable(&result)?;
        validate_present_text(reason.as_deref())?;
        result.record_status = RecordStatus::EnteredInError;
        result.correction_reason = reason.clone();
        result.version = next_version(result.version, &Some(base.clone()))?;

        self.mutate(
            Mutation {
                section: Section::DiagnosticReports,
                action: "InvalidateDiagnosticReportResult".into(),
                entity_type: "diagnostic_report_result".into(),
                entity_id: id.into(),
                patient_id: Some(result.patient_id.clone()),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({"correctionReason": reason}),
                draft: draft(&result)?,
            },
            ids,
            clock,
        )
    }

    /// Durable attachment upload: metadata + bytes + hash persist in one
    /// transaction. Size and hash violations return controlled errors before
    /// any intention is written. Fictional bytes only; never logged.
    pub fn upload_report_attachment(
        &mut self,
        input: NewReportAttachment,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        validate_present_text(Some(&input.file_name))?;
        validate_present_text(Some(&input.content_type))?;

        if input.byte_size < 1
            || input.sha256.len() != 64
            || !input.sha256.chars().all(|c| c.is_ascii_hexdigit())
            || !input.sha256.chars().all(|c| !c.is_ascii_uppercase())
        {
            return Err(ClinicalError::validation());
        }

        if input.content_base64.len() > MAX_OPERATION_BYTES
            || input.byte_size > MAX_OPERATION_BYTES as i64
        {
            return Err(too_large());
        }

        let bytes = base64_decode(&input.content_base64)?;

        if bytes.len() as i64 != input.byte_size {
            return Err(ClinicalError::new(
                "VALIDATION_ERROR",
                "el tamaño no coincide con el contenido",
            ));
        }

        use sha2::{Digest, Sha256};

        let digest = format!("{:x}", Sha256::digest(&bytes));

        if digest != input.sha256 {
            return Err(ClinicalError::new(
                "VALIDATION_ERROR",
                "la huella no coincide con el contenido",
            ));
        }

        if let Some(report_id) = &input.report_id {
            self.ensure_report_parent(report_id, &input.patient_id)?;
        }

        let depends_on: Vec<_> = self
            .provisional_dependency_for_section(
                Section::DiagnosticReports,
                input.report_id.as_deref(),
            )?
            .into_iter()
            .collect();

        // Encoded-operation ceiling before persistence including real dependsOn.
        let envelope = json!({
            "operationId": "00000000-0000-7000-8000-000000000000",
            "contractVersion": 1,
            "action": "UploadReportAttachment",
            "entityKey": "00000000-0000-7000-8000-000000000000",
            "expectedVersion": 0,
            "payload": {
                "patientId": input.patient_id,
                "reportId": input.report_id,
                "fileName": input.file_name,
                "contentType": input.content_type,
                "byteSize": input.byte_size,
                "sha256": input.sha256,
                "contentBase64": input.content_base64,
            },
            "dependsOn": depends_on,
        });

        if serde_json::to_string(&envelope)
            .map_err(|_| ClinicalError::validation())?
            .len()
            > MAX_OPERATION_BYTES
        {
            return Err(too_large());
        }
        let attachment_id = ids.new_id().to_string();
        let now = super::domain::now_rfc3339(clock);

        self.mutate(
            Mutation {
                section: Section::DiagnosticReports,
                action: "UploadReportAttachment".into(),
                entity_type: "report_attachment".into(),
                entity_id: attachment_id.clone(),
                patient_id: Some(input.patient_id.clone()),
                review: None,
                depends_on,
                base: None,
                payload: json!({
                    "patientId": input.patient_id,
                    "reportId": input.report_id,
                    "fileName": input.file_name,
                    "contentType": input.content_type,
                    "byteSize": input.byte_size,
                    "sha256": input.sha256,
                    "contentBase64": input.content_base64,
                }),
                draft: json!({
                    "attachmentId": attachment_id,
                    "patientId": input.patient_id,
                    "reportId": input.report_id,
                    "fileName": input.file_name,
                    "contentType": input.content_type,
                    "byteSize": input.byte_size,
                    "sha256": input.sha256,
                    "uploadedAt": now,
                    "recordStatus": "valid",
                    "correctionReason": Value::Null,
                    "createdAt": now,
                    "updatedAt": now,
                    "version": 1,
                }),
            },
            ids,
            clock,
        )
    }

    pub fn invalidate_report_attachment(
        &mut self,
        id: &str,
        base: EditBase,
        reason: Option<String>,
        ids: &impl IdGenerator,
        clock: &impl Clock,
    ) -> Result<MutationOutcome> {
        self.authorize(
            Section::DiagnosticReports,
            crate::components::identity::domain::ClinicalLevel::ReadWrite,
        )?;
        validate_present_text(reason.as_deref())?;
        let view = super::adapters::outbound::stage_three_view("report_attachment")
            .ok_or_else(ClinicalError::validation)?;
        let current = super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            view.table,
            view.entity_type,
            id,
        )?;
        let mut state = current
            .visible()
            .cloned()
            .ok_or_else(|| ClinicalError::new("NOT_FOUND", "adjunto no disponible"))?;
        state["recordStatus"] = json!("entered-in-error");
        state["correctionReason"] = json!(reason);

        self.mutate(
            Mutation {
                section: Section::DiagnosticReports,
                action: "InvalidateReportAttachment".into(),
                entity_type: "report_attachment".into(),
                entity_id: id.into(),
                patient_id: Some(
                    state["patientId"]
                        .as_str()
                        .ok_or_else(ClinicalError::validation)?
                        .to_owned(),
                ),
                review: None,
                depends_on: vec![],
                base: Some(base),
                payload: json!({"correctionReason": reason}),
                draft: state,
            },
            ids,
            clock,
        )
    }

    /// Lists results for one report with merged provisional rows.
    pub fn list_diagnostic_results(
        &self,
        patient_id: &str,
        report_id: &str,
    ) -> Result<Vec<super::application::EntityView>> {
        self.authorize(
            Section::DiagnosticReports,
            crate::components::identity::domain::ClinicalLevel::Read,
        )?;
        let view = super::adapters::outbound::stage_three_view("diagnostic_report_result")
            .ok_or_else(ClinicalError::validation)?;
        let ids = super::adapters::outbound::list_stage_three_ids(
            self.connection,
            &self.access.context,
            view,
            Some(patient_id),
            Some(("reportId", report_id)),
        )?;
        ids.into_iter()
            .map(|id| {
                super::application::read_entity_kind(
                    self.connection,
                    &self.access.context,
                    view.table,
                    view.entity_type,
                    &id,
                )
            })
            .collect()
    }

    /// Attachment metadata detail (never bytes).
    pub fn report_attachment_view(&self, id: &str) -> Result<super::application::EntityView> {
        self.authorize(
            Section::DiagnosticReports,
            crate::components::identity::domain::ClinicalLevel::Read,
        )?;
        let view = super::adapters::outbound::stage_three_view("report_attachment")
            .ok_or_else(ClinicalError::validation)?;

        super::application::read_entity_kind(
            self.connection,
            &self.access.context,
            view.table,
            view.entity_type,
            id,
        )
    }

    /// Lists attachment metadata (never bytes) for one report with merged provisional rows.
    pub fn list_report_attachments(
        &self,
        patient_id: &str,
        report_id: &str,
    ) -> Result<Vec<super::application::EntityView>> {
        self.authorize(
            Section::DiagnosticReports,
            crate::components::identity::domain::ClinicalLevel::Read,
        )?;
        let view = super::adapters::outbound::stage_three_view("report_attachment")
            .ok_or_else(ClinicalError::validation)?;
        let ids = super::adapters::outbound::list_stage_three_ids(
            self.connection,
            &self.access.context,
            view,
            Some(patient_id),
            Some(("reportId", report_id)),
        )?;
        ids.into_iter()
            .map(|id| {
                super::application::read_entity_kind(
                    self.connection,
                    &self.access.context,
                    view.table,
                    view.entity_type,
                    &id,
                )
            })
            .collect()
    }
}

/// Strict base64 (RFC 4648, standard alphabet, required padding) decode.
/// Returns a controlled validation error for whitespace, foreign alphabets,
/// or malformed input; no data-dependent panics.
fn base64_decode(value: &str) -> Result<Vec<u8>> {
    if !value.len().is_multiple_of(4) {
        return Err(ClinicalError::validation());
    }

    let bytes = value.as_bytes();
    let mut output = Vec::with_capacity(value.len() / 4 * 3);

    for (index, chunk) in bytes.chunks(4).enumerate() {
        let last = index == bytes.len() / 4 - 1;
        let mut accumulator: u32 = 0;
        let mut padding = 0;

        for (position, &character) in chunk.iter().enumerate() {
            let digit = match character {
                b'A'..=b'Z' => u32::from(character - b'A'),
                b'a'..=b'z' => u32::from(character - b'a') + 26,
                b'0'..=b'9' => u32::from(character - b'0') + 52,
                b'+' => 62,
                b'/' => 63,
                b'=' if position >= 2 => {
                    padding += 1;
                    0
                }
                _ => return Err(ClinicalError::validation()),
            };

            if padding > 0 && character != b'=' {
                return Err(ClinicalError::validation());
            }

            if padding > 0 && !last {
                return Err(ClinicalError::validation());
            }

            accumulator = (accumulator << 6) | digit;
        }

        output.push((accumulator >> 16) as u8);
        output.push((accumulator >> 8) as u8);
        output.push(accumulator as u8);

        for _ in 0..padding {
            output.pop();
        }
    }

    Ok(output)
}

//! Pure local, non-blocking dental systemic cross-check (`SC-O03` / `D40`).
//! Evaluates local active/valid allergies, declared medications, conditions,
//! and antecedents without persisting alerts, creating diagnoses, or blocking
//! any dental action.

use super::application::{ClinicalRecords, Section};
use super::domain::{
    Allergy, AllergyClinicalStatus, AllergyVerificationStatus, Antecedent, Condition,
    ConditionClinicalStatus, ConditionVerificationStatus, RecordStatus, Result,
};
use super::medication::DeclaredMedication;
use crate::components::identity::domain::ClinicalLevel;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SystemicAlertCode {
    AnticoagulantBleedingRisk,
    BisphosphonateOnjRisk,
    PenicillinAllergy,
    LatexAllergy,
    AnestheticAllergy,
    PregnancyPrecaution,
    HypertensionVasoconstrictorPrecaution,
    DiabetesHealingInfectionPrecaution,
    KetorolacDurationCeiling,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SystemicAlertSeverity {
    Info,
    Warning,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DentalSystemicAlert {
    pub code: SystemicAlertCode,
    pub severity: SystemicAlertSeverity,
    pub source_section: String,
    pub matched_terms: Vec<String>,
    pub message: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DentalSystemicCrossCheckQuery {
    #[serde(default)]
    pub planned_procedure: Option<String>,
    #[serde(default)]
    pub planned_analgesic: Option<String>,
    #[serde(default)]
    pub planned_duration_days: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DentalSystemicCrossCheckResult {
    pub patient_id: String,
    pub evaluated_locally: bool,
    pub non_blocking: bool,
    pub missing_read_sections: Vec<String>,
    pub alerts: Vec<DentalSystemicAlert>,
}

const ANTICOAGULANT_TERMS: &[&str] = &[
    "warfarina",
    "warfarin",
    "acenocumarol",
    "rivaroxaban",
    "apixaban",
    "dabigatran",
    "edoxaban",
    "heparina",
    "enoxaparina",
    "clopidogrel",
    "aspirina",
    "acido acetilsalicilico",
    "anticoagulante",
];

const BISPHOSPHONATE_TERMS: &[&str] = &[
    "alendronato",
    "risedronato",
    "ibandronato",
    "zoledronato",
    "acido zoledronico",
    "pamidronato",
    "bifosfonato",
    "denosumab",
];

const PENICILLIN_TERMS: &[&str] = &["penicilina", "amoxicilina", "ampicilina", "betalactamico"];

const LATEX_TERMS: &[&str] = &["latex", "guante"];

const ANESTHETIC_TERMS: &[&str] = &[
    "lidocaina",
    "articaina",
    "mepivacaina",
    "bupivacaina",
    "prilocaina",
    "anestesico",
    "anestesia",
];

const PREGNANCY_TERMS: &[&str] = &["embarazo", "gestacion", "gestante", "prenatal"];
const HTN_TERMS: &[&str] = &["hipertension", "hta", "presion arterial alta"];
const DIABETES_TERMS: &[&str] = &["diabetes", "dm1", "dm2", "hiperglucemia"];

fn fold_spanish_ascii(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.trim().chars() {
        let lower = ch.to_lowercase().next().unwrap_or(ch);
        let mapped = match lower {
            'á' | 'à' | 'ä' | 'â' => 'a',
            'é' | 'è' | 'ë' | 'ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' => 'o',
            'ú' | 'ù' | 'ü' | 'û' => 'u',
            'ñ' => 'n',
            other => other,
        };
        out.push(mapped);
    }
    out
}

fn matching_terms(texts: &[String], keywords: &[&str]) -> Vec<String> {
    let mut matches = Vec::new();
    for raw in texts {
        let norm = fold_spanish_ascii(raw);
        if norm.is_empty() {
            continue;
        }
        if keywords.iter().any(|kw| norm.contains(kw)) && !matches.contains(raw) {
            matches.push(raw.clone());
        }
    }
    matches
}

pub fn evaluate_pure_systemic_crosscheck(
    patient_id: &str,
    allergy_texts: &[String],
    medication_texts: &[String],
    condition_texts: &[String],
    antecedent_texts: &[String],
    missing_read_sections: Vec<String>,
    query: &DentalSystemicCrossCheckQuery,
) -> DentalSystemicCrossCheckResult {
    let mut alerts = Vec::new();
    let mut clinical_context = Vec::with_capacity(condition_texts.len() + antecedent_texts.len());
    clinical_context.extend_from_slice(condition_texts);
    clinical_context.extend_from_slice(antecedent_texts);

    let matched = matching_terms(medication_texts, ANTICOAGULANT_TERMS);
    if !matched.is_empty() {
        alerts.push(DentalSystemicAlert {
            code: SystemicAlertCode::AnticoagulantBleedingRisk,
            severity: SystemicAlertSeverity::Warning,
            source_section: "declared_medications".into(),
            matched_terms: matched,
            message: "Antecedente de anticoagulación/antiagregación: evaluar riesgo hemorrágico y hemostasia local.".into(),
        });
    }

    let matched = matching_terms(medication_texts, BISPHOSPHONATE_TERMS);
    if !matched.is_empty() {
        alerts.push(DentalSystemicAlert {
            code: SystemicAlertCode::BisphosphonateOnjRisk,
            severity: SystemicAlertSeverity::Warning,
            source_section: "declared_medications".into(),
            matched_terms: matched,
            message: "Exposición a bifosfonatos/antirresortivos: riesgo de osteonecrosis maxilar en procedimientos invasivos.".into(),
        });
    }

    let matched = matching_terms(allergy_texts, PENICILLIN_TERMS);
    if !matched.is_empty() {
        alerts.push(DentalSystemicAlert {
            code: SystemicAlertCode::PenicillinAllergy,
            severity: SystemicAlertSeverity::Warning,
            source_section: "allergies".into(),
            matched_terms: matched,
            message: "Alergia a penicilinas registrada: considerar alternativas (clindamicina o azitromicina) según criterio clínico.".into(),
        });
    }

    let matched = matching_terms(allergy_texts, LATEX_TERMS);
    if !matched.is_empty() {
        alerts.push(DentalSystemicAlert {
            code: SystemicAlertCode::LatexAllergy,
            severity: SystemicAlertSeverity::Warning,
            source_section: "allergies".into(),
            matched_terms: matched,
            message: "Alergia al látex registrada: usar guantes y dique de goma libres de látex."
                .into(),
        });
    }

    let matched = matching_terms(allergy_texts, ANESTHETIC_TERMS);
    if !matched.is_empty() {
        alerts.push(DentalSystemicAlert {
            code: SystemicAlertCode::AnestheticAllergy,
            severity: SystemicAlertSeverity::Warning,
            source_section: "allergies".into(),
            matched_terms: matched,
            message: "Alergia/intolerancia a anestésicos locales registrada: verificar fármaco y excipientes antes de infiltrar.".into(),
        });
    }

    let matched = matching_terms(&clinical_context, PREGNANCY_TERMS);
    if !matched.is_empty() {
        let source_section = if matching_terms(condition_texts, PREGNANCY_TERMS).is_empty() {
            "antecedents"
        } else {
            "conditions"
        };
        alerts.push(DentalSystemicAlert {
            code: SystemicAlertCode::PregnancyPrecaution,
            severity: SystemicAlertSeverity::Warning,
            source_section: source_section.into(),
            matched_terms: matched,
            message: "Embarazo registrado: ajustar fármacos, radioprotección y momento de procedimientos electivos.".into(),
        });
    }

    let matched = matching_terms(&clinical_context, HTN_TERMS);
    if !matched.is_empty() {
        let source_section = if matching_terms(condition_texts, HTN_TERMS).is_empty() {
            "antecedents"
        } else {
            "conditions"
        };
        alerts.push(DentalSystemicAlert {
            code: SystemicAlertCode::HypertensionVasoconstrictorPrecaution,
            severity: SystemicAlertSeverity::Warning,
            source_section: source_section.into(),
            matched_terms: matched,
            message: "Hipertensión arterial registrada: controlar presión previa y dosificar vasoconstrictor según estado clínico.".into(),
        });
    }

    let matched = matching_terms(&clinical_context, DIABETES_TERMS);
    if !matched.is_empty() {
        let source_section = if matching_terms(condition_texts, DIABETES_TERMS).is_empty() {
            "antecedents"
        } else {
            "conditions"
        };
        alerts.push(DentalSystemicAlert {
            code: SystemicAlertCode::DiabetesHealingInfectionPrecaution,
            severity: SystemicAlertSeverity::Warning,
            source_section: source_section.into(),
            matched_terms: matched,
            message:
                "Diabetes registrada: vigilar control glucémico, cicatrización y riesgo infeccioso."
                    .into(),
        });
    }

    if let Some(analgesic) = query.planned_analgesic.as_deref() {
        let norm = fold_spanish_ascii(analgesic);
        if (norm.contains("ketorolaco") || norm.contains("ketorolac"))
            && query.planned_duration_days.is_none_or(|days| days > 5)
        {
            alerts.push(DentalSystemicAlert {
                code: SystemicAlertCode::KetorolacDurationCeiling,
                severity: SystemicAlertSeverity::Warning,
                source_section: "prescription_plan".into(),
                matched_terms: vec![analgesic.to_owned()],
                message: "Ketorolaco: respetar tope máximo de 3–5 días por riesgo gastrointestinal y renal.".into(),
            });
        }
    }

    DentalSystemicCrossCheckResult {
        patient_id: patient_id.to_owned(),
        evaluated_locally: true,
        non_blocking: true,
        missing_read_sections,
        alerts,
    }
}

impl ClinicalRecords<'_> {
    pub fn evaluate_local_dental_systemic_crosscheck(
        &self,
        patient_id: &str,
        query: &DentalSystemicCrossCheckQuery,
    ) -> Result<DentalSystemicCrossCheckResult> {
        self.authorize(Section::SpecialtyTemplates, ClinicalLevel::Read)?;

        let mut missing_read_sections = Vec::new();
        let mut allergy_texts = Vec::new();
        let mut medication_texts = Vec::new();
        let mut condition_texts = Vec::new();
        let mut antecedent_texts = Vec::new();

        match self.list(Section::Allergies, patient_id) {
            Ok(rows) => {
                for row in rows {
                    if let Some(val) = row.visible()
                        && let Ok(item) = serde_json::from_value::<Allergy>(val.clone())
                        && matches!(item.clinical_status, AllergyClinicalStatus::Active)
                        && !matches!(
                            item.verification_status,
                            AllergyVerificationStatus::Refuted
                                | AllergyVerificationStatus::EnteredInError
                        )
                    {
                        allergy_texts.push(item.substance);
                        if let Some(rx) = item.reaction_description {
                            allergy_texts.push(rx);
                        }
                    }
                }
            }
            Err(err) if err.code == "PERMISSION_DENIED" => {
                missing_read_sections.push("allergies".into());
            }
            Err(err) => return Err(err),
        }

        match self.list(Section::DeclaredMedications, patient_id) {
            Ok(rows) => {
                for row in rows {
                    if let Some(val) = row.visible()
                        && let Ok(item) = serde_json::from_value::<DeclaredMedication>(val.clone())
                        && item.record_status != RecordStatus::EnteredInError
                    {
                        medication_texts.push(item.medication_name);
                        if let Some(dose) = item.dose_description {
                            medication_texts.push(dose);
                        }
                    }
                }
            }
            Err(err) if err.code == "PERMISSION_DENIED" => {
                missing_read_sections.push("declared_medications".into());
            }
            Err(err) => return Err(err),
        }

        match self.list(Section::Conditions, patient_id) {
            Ok(rows) => {
                for row in rows {
                    if let Some(val) = row.visible()
                        && let Ok(item) = serde_json::from_value::<Condition>(val.clone())
                        && !matches!(
                            item.clinical_status,
                            ConditionClinicalStatus::Resolved
                                | ConditionClinicalStatus::Inactive
                                | ConditionClinicalStatus::Remission
                        )
                        && !matches!(
                            item.verification_status,
                            ConditionVerificationStatus::Refuted
                                | ConditionVerificationStatus::EnteredInError
                        )
                    {
                        condition_texts.push(item.name);
                    }
                }
            }
            Err(err) if err.code == "PERMISSION_DENIED" => {
                missing_read_sections.push("conditions".into());
            }
            Err(err) => return Err(err),
        }

        match self.list(Section::Antecedents, patient_id) {
            Ok(rows) => {
                for row in rows {
                    if let Some(val) = row.visible()
                        && let Ok(item) = serde_json::from_value::<Antecedent>(val.clone())
                        && item.record_status != RecordStatus::EnteredInError
                    {
                        antecedent_texts.push(item.content);
                    }
                }
            }
            Err(err) if err.code == "PERMISSION_DENIED" => {
                missing_read_sections.push("antecedents".into());
            }
            Err(err) => return Err(err),
        }

        Ok(evaluate_pure_systemic_crosscheck(
            patient_id,
            &allergy_texts,
            &medication_texts,
            &condition_texts,
            &antecedent_texts,
            missing_read_sections,
            query,
        ))
    }
}

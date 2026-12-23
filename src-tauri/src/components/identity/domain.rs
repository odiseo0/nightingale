use crate::shared_kernel::id::{AccountId, OperationContext, UserId};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AccessRole {
    Owner,
    Assistant,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AccessStatus {
    Active,
    RegistrationRequired,
    Revoked,
    Inactive,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ClinicalLevel {
    None,
    Read,
    ReadWrite,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClinicalSection {
    ClinicalProfile,
    Conditions,
    Allergies,
    Encounters,
    Notes,
    Measurements,
    Immunizations,
    Antecedents,
    CarePlans,
    DeclaredMedications,
    DiagnosticReports,
    SpecialtyTemplates,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ClinicalPermissions {
    pub clinical_profile: ClinicalLevel,
    pub conditions: ClinicalLevel,
    pub allergies: ClinicalLevel,
    pub encounters: ClinicalLevel,
    pub notes: ClinicalLevel,
    pub measurements: ClinicalLevel,
    pub immunizations: ClinicalLevel,
    pub antecedents: ClinicalLevel,
    pub care_plans: ClinicalLevel,
    pub declared_medications: ClinicalLevel,
    pub diagnostic_reports: ClinicalLevel,
    pub specialty_templates: ClinicalLevel,
}

impl ClinicalPermissions {
    pub fn level(&self, section: ClinicalSection) -> ClinicalLevel {
        match section {
            ClinicalSection::ClinicalProfile => self.clinical_profile,
            ClinicalSection::Conditions => self.conditions,
            ClinicalSection::Allergies => self.allergies,
            ClinicalSection::Encounters => self.encounters,
            ClinicalSection::Notes => self.notes,
            ClinicalSection::Measurements => self.measurements,
            ClinicalSection::Immunizations => self.immunizations,
            ClinicalSection::Antecedents => self.antecedents,
            ClinicalSection::CarePlans => self.care_plans,
            ClinicalSection::DeclaredMedications => self.declared_medications,
            ClinicalSection::DiagnosticReports => self.diagnostic_reports,
            ClinicalSection::SpecialtyTemplates => self.specialty_templates,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ClinicalDocumentAccess {
    #[default]
    None,
    Granted,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ClinicalDocumentPermissions {
    pub clinical_documents_read: ClinicalDocumentAccess,
    pub clinical_documents_draft: ClinicalDocumentAccess,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InventoryAccess {
    #[default]
    None,
    Granted,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InventoryPermissions {
    pub inventory_read: InventoryAccess,
    pub inventory_use: InventoryAccess,
    pub inventory_manage: InventoryAccess,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BillingAccess {
    #[default]
    None,
    Granted,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BillingPermissions {
    pub billing_read: BillingAccess,
    pub billing_charges: BillingAccess,
    pub billing_review: BillingAccess,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AccountAccess {
    pub context: OperationContext,
    pub role: AccessRole,
    pub status: AccessStatus,
    pub allowed_actions: Vec<String>,
    pub clinical_permissions: Option<ClinicalPermissions>,
    pub clinical_document_permissions: Option<ClinicalDocumentPermissions>,
    pub inventory_permissions: Option<InventoryPermissions>,
    pub billing_permissions: Option<BillingPermissions>,
    pub checked_at_millis: i64,
}

impl AccountAccess {
    pub fn clinical_level(&self, section: ClinicalSection) -> ClinicalLevel {
        self.clinical_permissions
            .as_ref()
            .map_or(ClinicalLevel::None, |permissions| {
                permissions.level(section)
            })
    }

    pub fn clinical_document_read(&self) -> ClinicalDocumentAccess {
        self.clinical_document_permissions
            .map_or(ClinicalDocumentAccess::None, |permissions| {
                permissions.clinical_documents_read
            })
    }

    pub fn clinical_document_draft(&self) -> ClinicalDocumentAccess {
        self.clinical_document_permissions
            .map_or(ClinicalDocumentAccess::None, |permissions| {
                permissions.clinical_documents_draft
            })
    }

    pub fn can_read_clinical_documents(&self) -> bool {
        self.status == AccessStatus::Active
            && self.clinical_document_read() == ClinicalDocumentAccess::Granted
    }

    pub fn can_draft_clinical_documents(&self) -> bool {
        self.status == AccessStatus::Active
            && self.clinical_document_draft() == ClinicalDocumentAccess::Granted
    }

    pub fn inventory_read(&self) -> InventoryAccess {
        if self.role == AccessRole::Owner {
            return InventoryAccess::Granted;
        }
        self.inventory_permissions
            .map_or(InventoryAccess::None, |permissions| {
                if permissions.inventory_read == InventoryAccess::Granted
                    || permissions.inventory_use == InventoryAccess::Granted
                    || permissions.inventory_manage == InventoryAccess::Granted
                {
                    InventoryAccess::Granted
                } else {
                    InventoryAccess::None
                }
            })
    }

    pub fn inventory_use(&self) -> InventoryAccess {
        if self.role == AccessRole::Owner {
            return InventoryAccess::Granted;
        }
        self.inventory_permissions
            .map_or(InventoryAccess::None, |permissions| {
                if permissions.inventory_use == InventoryAccess::Granted
                    || permissions.inventory_manage == InventoryAccess::Granted
                {
                    InventoryAccess::Granted
                } else {
                    InventoryAccess::None
                }
            })
    }

    pub fn inventory_manage(&self) -> InventoryAccess {
        if self.role == AccessRole::Owner {
            return InventoryAccess::Granted;
        }
        self.inventory_permissions
            .map_or(InventoryAccess::None, |permissions| {
                permissions.inventory_manage
            })
    }

    pub fn can_read_inventory(&self) -> bool {
        self.status == AccessStatus::Active && self.inventory_read() == InventoryAccess::Granted
    }

    pub fn can_use_inventory(&self) -> bool {
        self.status == AccessStatus::Active && self.inventory_use() == InventoryAccess::Granted
    }

    pub fn can_manage_inventory(&self) -> bool {
        self.status == AccessStatus::Active && self.inventory_manage() == InventoryAccess::Granted
    }

    pub fn billing_read(&self) -> BillingAccess {
        if self.role == AccessRole::Owner {
            return BillingAccess::Granted;
        }
        self.billing_permissions
            .map_or(BillingAccess::None, |permissions| permissions.billing_read)
    }

    pub fn billing_charges(&self) -> BillingAccess {
        if self.role == AccessRole::Owner {
            return BillingAccess::Granted;
        }
        self.billing_permissions
            .map_or(BillingAccess::None, |permissions| permissions.billing_charges)
    }

    pub fn billing_review(&self) -> BillingAccess {
        if self.role == AccessRole::Owner {
            return BillingAccess::Granted;
        }
        self.billing_permissions
            .map_or(BillingAccess::None, |permissions| permissions.billing_review)
    }

    pub fn can_read_billing(&self) -> bool {
        self.status == AccessStatus::Active && self.billing_read() == BillingAccess::Granted
    }

    pub fn can_manage_billing_charges(&self) -> bool {
        self.status == AccessStatus::Active && self.billing_charges() == BillingAccess::Granted
    }

    pub fn can_review_billing(&self) -> bool {
        self.status == AccessStatus::Active && self.billing_review() == BillingAccess::Granted
    }

    pub fn allows_offline(&self, action: &str) -> bool {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Capabilities {
            online_only_actions: Vec<String>,
            operation_catalog: Vec<String>,
        }

        static CAPABILITIES: std::sync::LazyLock<Option<Capabilities>> =
            std::sync::LazyLock::new(|| {
                serde_json::from_str(include_str!(
                    "../../../../docs/contracts/api-v1/capabilities.json"
                ))
                .ok()
            });

        self.status == AccessStatus::Active
            && self.allowed_actions.iter().any(|allowed| allowed == action)
            && CAPABILITIES.as_ref().is_some_and(|caps| {
                caps.operation_catalog.iter().any(|known| known == action)
                    && !caps
                        .online_only_actions
                        .iter()
                        .any(|online| online == action)
            })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IdentityContext {
    pub issuer: String,
    pub subject: String,
    pub user_id: UserId,
    pub selected_account_id: Option<AccountId>,
}

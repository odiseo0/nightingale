import { invoke } from "@tauri-apps/api/core";

// Typed client of the four vademecum IPC commands. Online, read-only,
// authenticated staff reference data: no cache, no patient association and no
// clinical effect. URLs are data only; nothing here opens them.

export type IngredientLinkStatus =
  | "complete" | "unlinked" | "missing_ingredient" | "historical_complete"
  | "product_reference" | "inferred_complete" | "combination_only"
  | "historical_partial" | "inferred_partial" | "partial";
export type IngredientResolution =
  | "source_text" | "historical_product_match" | "unresolved"
  | "product_name_inference" | "product_reference";
export type ReviewStatus = "pending_local_review" | "reviewed";
export type AlertSeverity = "informational" | "important" | "critical";
export type IndicationType = "primary" | "secondary" | "off_label";
export type AdverseFrequency =
  | "very_common" | "common" | "uncommon" | "rare" | "very_rare" | "unknown";
export type AdverseEffectType = "systemic" | "localized" | "unspecified";
export type InteractionType = "drug" | "food" | "laboratory" | "other";
export type PopulationStatus =
  | "contraindicated" | "not_recommended" | "assess_risk_benefit"
  | "dose_adjustment_required" | "no_adjustment" | "no_data" | "review_required";
export type Trimester = "1T" | "2T" | "3T";
export type ExtractionMethod =
  | "manual" | "source_section" | "source_summary" | "automated_table_extraction";

export interface CatalogContext {
  schemaVersion: string;
  registryCutoffDate: string;
  medicalNotice: string;
  sourceSha256: string;
}
export interface ReferenceSource { title: string; url: string }
export interface ProductReference {
  matchNote: string;
  monographIds: string[];
  scope: string;
  sources: ReferenceSource[];
}
export interface Product {
  registrationNumber: string;
  name: string;
  activeIngredientText: string;
  approvedAt: string;
  validUntil: string;
  representative: string;
  manufacturer: string | null;
  monographIds: string[];
  combinationMonographIds: string[];
  canonicalIngredientIds: string[];
  ingredientLinkStatus: IngredientLinkStatus;
  ingredientResolution: IngredientResolution;
  productReference: ProductReference | null;
}
export interface ProductPage { catalog: CatalogContext; items: Product[]; total: number }
export interface ProductResponse { catalog: CatalogContext; product: Product }

export interface Atc { code: string; description: string }
export interface Review { status: ReviewStatus; date: string | null; reviewer: string | null }
export interface MonographSummary {
  id: string;
  name: string;
  sismedAliases: string[];
  atc: Atc;
  review: Review;
}
export interface MonographPage { catalog: CatalogContext; items: MonographSummary[]; total: number }
export interface MonographSource {
  id: string;
  title: string;
  url: string;
  consultedOn: string;
  revisedOn: string | null;
  updatedOn: string | null;
}
export interface Provenance {
  sourceId: string;
  sourceSection: string | null;
  path: string;
  extractionMethod: ExtractionMethod;
}
export interface ReferenceSpecialty {
  name: string;
  pharmaceuticalForm: string;
  concentration: string;
  country: string;
}
export interface TherapeuticGroup { atcCode: string; associations: string[] }
export interface PharmacologicalSection { summary: string; detail: string }
export interface PharmacologicalProfile {
  administrationAndFood: PharmacologicalSection;
  metabolismAndActivation: PharmacologicalSection;
  durationAndHalfLife: PharmacologicalSection;
  eliminationAndExcretion: PharmacologicalSection;
}
export interface Form { substance: string; pharmaceuticalForm: string; concentration: string }
export interface Indication { name: string; type: IndicationType }
export interface Alert { name: string; description: string; severity: AlertSeverity }
export interface Posology {
  population: string;
  indication: string;
  specificIndication: string | null;
  pharmaceuticalForm: string;
  route: string;
  usualDose: string;
  maximumFrequency: string | null;
  commonAdjustments: string | null;
  monitoring: string | null;
}
export interface Contraindication { category: string; title: string; description: string }
export interface Interaction { type: InteractionType; agent: string; description: string }
export interface AdverseEffect {
  name: string;
  system: string;
  frequency: AdverseFrequency;
  type: AdverseEffectType;
  action: string | null;
  critical: boolean | null;
}
export interface Safety {
  contraindications: Contraindication[];
  precautions: string[];
  interactions: Interaction[];
  adverseEffects: AdverseEffect[];
}
export interface Population { label: string; status: PopulationStatus; detail: string }
export interface PregnancyPopulation {
  label: string;
  status: PopulationStatus;
  trimesters: Trimester[];
  detail: string;
}
export interface SpecialPopulations {
  pregnancy: PregnancyPopulation;
  breastfeeding: Population;
  pediatrics: Population;
  olderAdults: Population;
  renalImpairment: Population;
  hepaticImpairment: Population;
}
export interface Monograph {
  schemaVersion: string;
  id: string;
  name: string;
  sismedAliases: string[];
  atc: Atc;
  therapeuticGroup: TherapeuticGroup;
  therapeuticOverview: string;
  mechanismOfAction: string;
  indications: Indication[];
  alerts: Alert[];
  posology: Posology[];
  forms: Form[];
  referenceSpecialties: ReferenceSpecialty[];
  specialPopulations: SpecialPopulations;
  safety: Safety;
  pharmacologicalProfile: PharmacologicalProfile;
  sources: MonographSource[];
  provenance: Provenance[];
  review: Review;
}
export interface MonographResponse { catalog: CatalogContext; monograph: Monograph }

export interface VademecumCommandError { code: string; message: string }

export const listVademecumProducts = (request: {
  q?: string;
  monographId?: string;
  page?: number;
  shows?: number;
}) => invoke<ProductPage>("vademecum_list_products", { request });
export const getVademecumProduct = (request: { registrationNumber: string }) =>
  invoke<ProductResponse>("vademecum_get_product", { request });
export const listVademecumMonographs = (request: {
  q?: string;
  page?: number;
  shows?: number;
}) => invoke<MonographPage>("vademecum_list_monographs", { request });
export const getVademecumMonograph = (request: { monographId: string }) =>
  invoke<MonographResponse>("vademecum_get_monograph", { request });

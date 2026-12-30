import { invoke } from "@tauri-apps/api/core";

export type AccountStatus = "active" | "inactive";
export type SpecialtyModule =
  | "pediatrics"
  | "dentistry"
  | "neonatology"
  | "adolescent_medicine"
  | "orthodontics"
  | "endodontics"
  | "pediatric_dentistry";
export type Theme = "system" | "light" | "dark";
export type HourFormat = "24" | "12";
export type OnboardingWelcomeStatus = "pending" | "completed" | "dismissed";
export type OnboardingTourId =
  | "agenda"
  | "patients"
  | "clinical"
  | "inventory"
  | "vademecum"
  | "settings";
export interface OnboardingToursCompleted {
  agenda: boolean;
  patients: boolean;
  clinical: boolean;
  inventory: boolean;
  vademecum: boolean;
  settings: boolean;
}
export interface OnboardingState {
  schemaVersion: 1;
  welcomeStatus: OnboardingWelcomeStatus;
  bannerDismissed: boolean;
  tours: OnboardingToursCompleted;
}
export interface Preferences {
  theme: Theme;
  servicesShowInactive: boolean;
  hourFormat: HourFormat;
  onboardingState: OnboardingState;
}
export interface AccountView {
  accountId: string;
  displayName: string;
  timeZone: string;
  locationName: string;
  locationAddress: string;
  locationCity: string;
  locationState: string;
  locationCountry: string;
  policy: {
    noShowGraceMinutes: number;
    remindersEnabled: boolean;
    reminderIncludeAppointmentLink: boolean;
  };
  status: AccountStatus;
  enabledSpecialtyModules?: SpecialtyModule[];
  version: number;
  updatedAt: string | null;
}
export interface ProfessionalProfileView {
  professionalId: string;
  userId: string;
  publicName: string;
  licenseMpps: string | null;
  medicalBoardNumber: string | null;
  specialtyTitle: string | null;
  professionalSubtitle: string | null;
  status: AccountStatus;
  version: number;
  hasPendingChange?: boolean;
}
export interface AccountScreen {
  viewerRole: "owner" | "assistant";
  account: AccountView | null;
  professional?: ProfessionalProfileView | null;
  preferences: Preferences;
  canManage: boolean;
}
export type AccountDetailsPatch = Partial<Pick<AccountView,
  "displayName" | "timeZone" | "locationName" | "locationAddress" | "locationCity" | "locationState" | "locationCountry"
>>;
export interface AccountMutationResult {
  operationId: string;
  status: "accepted" | "conflict" | "rejected" | "retryable_failure";
  entityVersion: number | null;
  code: string | null;
  refreshStatus: "requested" | "failed" | "not_requested";
}
export interface AccountCommandError { code: string; message: string; operationId?: string; correlationId?: string }

export const getAccountView = () => invoke<AccountScreen>("account_get_view");
export const updateProfessionalProfile = (request: {
  professionalId: string;
  expectedVersion: number;
  publicName: string;
  licenseMpps?: string | null;
  medicalBoardNumber?: string | null;
  specialtyTitle?: string | null;
  professionalSubtitle?: string | null;
}) =>
  invoke<{
    operationId: string;
    entityType: string;
    entityKey: string;
    syncStatus: "pending";
  }>("update_professional_profile", { request });
export const getPreferences = () => invoke<Preferences>("account_get_preferences");
export const setPreference = (
  request:
    | { key: "theme"; value: Theme }
    | { key: "servicesShowInactive"; value: boolean }
    | { key: "hourFormat"; value: HourFormat }
    | { key: "onboardingState"; value: OnboardingState },
) => invoke<Preferences>("account_set_preference", { request });
export const updateAccountDetails = (request: { expectedVersion: number; patch: AccountDetailsPatch }) =>
  invoke<AccountMutationResult>("account_update_details", { request });
export const updateAccountPolicy = (request: {
  expectedVersion: number;
  noShowGraceMinutes?: number;
  remindersEnabled?: boolean;
  reminderIncludeAppointmentLink?: boolean;
}) => invoke<AccountMutationResult>("account_update_policy", { request });
export const setAccountStatus = (request: { expectedVersion: number; status: AccountStatus }) =>
  invoke<AccountMutationResult>("account_set_status", { request });
export const updateAccountSpecialtyModules = (request: {
  expectedVersion: number;
  enabledSpecialtyModules: SpecialtyModule[];
}) => invoke<AccountMutationResult>("account_update_specialty_modules", { request });

export type ClinicalDocumentAccess = "none" | "granted";
export interface ClinicalDocumentPermissions {
  clinicalDocumentsRead: ClinicalDocumentAccess;
  clinicalDocumentsDraft: ClinicalDocumentAccess;
}
export type InventoryAccess = "none" | "granted";
export interface InventoryPermissions {
  inventoryRead: InventoryAccess;
  inventoryUse: InventoryAccess;
  inventoryManage: InventoryAccess;
}
export type ClinicalPermissions = Record<"clinicalProfile"|"conditions"|"allergies"|"encounters"|"notes"|"measurements"|"immunizations"|"antecedents"|"carePlans"|"declaredMedications"|"diagnosticReports"|"specialtyTemplates","none"|"read"|"read_write">;
export const setMemberClinicalPermissions = (request: { userId: string; expectedMembershipVersion: number; clinicalPermissions: ClinicalPermissions }) => invoke<AccountMutationResult>("account_set_member_clinical_permissions", { request });
export const setMemberClinicalDocumentPermissions = (request: {
  userId: string;
  expectedMembershipVersion: number;
  clinicalDocumentPermissions: ClinicalDocumentPermissions;
}) => invoke<AccountMutationResult>("account_set_member_clinical_document_permissions", { request });
export type BillingAccess = "none" | "granted";
export interface BillingPermissions {
  billingRead: BillingAccess;
  billingCharges: BillingAccess;
  billingReview: BillingAccess;
}

export const setMemberInventoryPermissions = (request: {
  userId: string;
  expectedMembershipVersion: number;
  inventoryPermissions: InventoryPermissions;
}) => invoke<AccountMutationResult>("account_set_member_inventory_permissions", { request });
export const setMemberBillingPermissions = (request: {
  userId: string;
  expectedMembershipVersion: number;
  billingPermissions: BillingPermissions;
}) => invoke<AccountMutationResult>("account_set_member_billing_permissions", { request });

export interface AccountMember {
  userId: string;
  displayName: string;
  role: "owner" | "assistant";
  status: AccountStatus;
  createdAt: string | null;
  updatedAt: string | null;
  version: number;
}

export interface MemberClinicalPermissionsView {
  userId: string;
  clinicalPermissions: ClinicalPermissions;
  membershipVersion: number;
}

export interface MemberInventoryPermissionsView {
  userId: string;
  inventoryPermissions: InventoryPermissions;
  membershipVersion: number;
}

export interface MemberBillingPermissionsView {
  userId: string;
  billingPermissions: BillingPermissions;
  membershipVersion: number;
}

export interface MemberPermissionsBundleView {
  userId: string;
  clinicalPermissions: ClinicalPermissions;
  clinicalDocumentPermissions: ClinicalDocumentPermissions;
  inventoryPermissions: InventoryPermissions;
  billingPermissions: BillingPermissions;
  membershipVersion: number;
}

export interface MemberPermissionsBundlePatch {
  clinicalPermissions?: ClinicalPermissions;
  clinicalDocumentPermissions?: ClinicalDocumentPermissions;
  inventoryPermissions?: InventoryPermissions;
  billingPermissions?: BillingPermissions;
}

export interface InvitationCodeIssuedView {
  invitation: AccountInvitation;
  redeemCode: string | null;
  duplicate: boolean;
}

export interface AccountInvitation {
  id: string;
  accountId: string;
  inviteeUserId: string | null;
  hasRedeemCode?: boolean;
  createdByUserId: string;
  status: "pending" | "accepted" | "revoked" | "expired";
  createdAt: string | null;
  updatedAt: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  version: number;
}

export interface AccountDevice {
  deviceId: string;
  displayName: string;
  status: "active" | "revoked";
  clientVersion: string;
  localSchemaVersion: number;
  lastSeenAt: string | null;
  version: number;
}

export interface AccountDevicesPage {
  items: AccountDevice[];
  total: number;
  currentDeviceId: string;
}

export interface AccountPage<T> {
  items: T[];
  total: number;
}

export const listAccountMembers = (request?: { page?: number; shows?: number }) =>
  invoke<AccountPage<AccountMember>>("account_list_members", { request: request ?? null });

export const getMemberClinicalPermissions = (userId: string) =>
  invoke<MemberClinicalPermissionsView>("account_get_member_clinical_permissions", {
    request: { userId },
  });

export const getMemberInventoryPermissions = (userId: string) =>
  invoke<MemberInventoryPermissionsView>("account_get_member_inventory_permissions", {
    request: { userId },
  });

export const getMemberBillingPermissions = (userId: string) =>
  invoke<MemberBillingPermissionsView>("account_get_member_billing_permissions", {
    request: { userId },
  });

export const getMemberPermissions = (userId: string) =>
  invoke<MemberPermissionsBundleView>("account_get_member_permissions", {
    request: { userId },
  });

export const updateMemberPermissionsBundle = (
  request: {
    userId: string;
    expectedMembershipVersion: number;
  } & MemberPermissionsBundlePatch,
) =>
  invoke<AccountMutationResult>("account_update_member_permissions_bundle", {
    request,
  });

export const createInvitationCode = (invitationId?: string) =>
  invoke<InvitationCodeIssuedView>("account_create_invitation_code", {
    request: invitationId ? { invitationId } : null,
  });

export const listAccountInvitations = (request?: {
  page?: number;
  shows?: number;
  status?: AccountInvitation["status"];
}) => invoke<AccountPage<AccountInvitation>>("account_list_invitations", { request: request ?? null });

export const createInvitation = (request: { inviteeUserId: string }) =>
  invoke<AccountMutationResult>("account_create_invitation", { request });

export const revokeInvitation = (request: { invitationId: string; expectedVersion: number }) =>
  invoke<AccountMutationResult>("account_revoke_invitation", { request });

export const setMembershipStatus = (request: {
  userId: string;
  expectedVersion: number;
  status: AccountStatus;
}) => invoke<AccountMutationResult>("account_set_membership_status", { request });

export const listAccountDevices = (request?: { page?: number; shows?: number }) =>
  invoke<AccountDevicesPage>("account_list_devices", { request: request ?? null });

export const revokeAccountDevice = (request: { deviceId: string; expectedVersion: number }) =>
  invoke<AccountMutationResult>("account_revoke_device", { request });

export const restoreAccountDevice = (request: { deviceId: string; expectedVersion: number }) =>
  invoke<AccountMutationResult>("account_restore_device", { request });

export const checkAccountOperationResult = (operationId: string) =>
  invoke<AccountMutationResult>("account_check_operation_result", {
    request: { operationId },
  });
